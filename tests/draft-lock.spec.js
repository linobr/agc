import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { advanced } from './fixture.js';

const key = 'agc.lastDownload.v1';
const copies = page => page.evaluate(prefix => Object.fromEntries(Object.keys(localStorage)
  .filter(k => k === prefix || k.startsWith(prefix + '.')).map(k => [k, localStorage[k]])), key);
const guarded = page => page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })));

async function seven(page) {
  await page.goto('./');
  await page.click('#addBoxBtn');
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  await page.evaluate(prefix => {
    const { project } = JSON.parse(localStorage[Object.keys(localStorage).find(k => k.startsWith('agc.draft.'))]);
    for (let i = 0; i < 7; i++) {
      project.objects[0].name = 'Seed ' + i;
      // Include the legacy, unsuffixed copy in the eight-slot limit.
      localStorage.setItem(i ? prefix + '.' + i : prefix, JSON.stringify({ project, time: i, owner: 'seed-' + i }));
    }
  }, key);
  const initial = await copies(page);
  expect(Object.keys(initial)).toHaveLength(7);
  return initial;
}

// Hold the real same-origin lock. Both clicks can now finish their downloads
// before either recovery writer gets to count or allocate a slot.
async function hold(page) {
  await page.evaluate(name => new Promise((ready, reject) => {
    navigator.locks.request(name, () => new Promise(resolve => {
      window.releaseTestLock = resolve;
      ready();
    })).catch(reject);
  }), key);
}
const release = page => page.evaluate(async name => {
  window.releaseTestLock();
  await navigator.locks.request(name, () => {}); // barrier after all queued writers
}, key);

async function download(page) {
  const pending = page.waitForEvent('download');
  await page.click('#exportBtn');
  const file = await pending;
  expect(file.suggestedFilename()).toBe('scene.agc');
  return JSON.parse(await readFile(await file.path(), 'utf8'));
}

test('two editors contend for the last backup slot without losing either project', async ({ page, context }) => {
  const initial = await seven(page);
  const second = await context.newPage();
  await second.goto('./');
  await second.click('#addBoxBtn');
  await second.click('#addBoxBtn');
  await expect(second.locator('#draftsBtn')).toHaveText('Draft saved');
  await hold(page);
  const tabs = [page, second];
  const files = await Promise.all(tabs.map(download));
  expect(files.map(f => f.objects.length)).toEqual([1, 2]);
  for (const tab of tabs) {
    await expect(tab.locator('#projectStatus')).toContainText('Saving local backup');
    expect(await copies(tab)).toEqual(initial);
  }
  await release(page);
  const saved = await copies(page);
  expect(saved).toMatchObject(initial);
  expect(Object.keys(saved)).toHaveLength(8);
  const added = JSON.parse(saved[Object.keys(saved).find(k => !(k in initial))]);
  const i = files.findIndex(f => f.objects[0].id === added.project.objects[0].id);
  expect(i).toBeGreaterThanOrEqual(0);
  expect(added.project).toEqual(files[i]);
  const winner = tabs[i], other = tabs[1 - i];
  await expect(winner.locator('#projectStatus')).toContainText('Local backup saved.');
  await expect(other.locator('#projectStatus')).toContainText('All 8 slots are full');
  await expect(winner.locator('#saveState')).toHaveText('LOCAL');
  await expect(other.locator('#saveState')).toHaveText('EDITED');
  expect(await guarded(winner)).toBe(false);
  expect(await guarded(other)).toBe(true);
  expect(await copies(second)).toEqual(saved);
  const drafts = await other.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('agc.draft.'))
    .map(k => JSON.parse(localStorage[k]).project));
  expect(drafts).toEqual([files[1 - i]]);
  let warning;
  other.once('dialog', dialog => { warning = dialog.message(); return dialog.dismiss(); });
  await other.click('#newSceneBtn');
  expect(warning).toContain('Discard unsaved changes');
  await expect(other.locator('#objectCount')).toHaveText(String(files[1 - i].objects.length));
  console.log('Two downloads, 7 unchanged + 1 backup. Saved tab', i + 1, 'guarded tab', 2 - i);
});

test('edits while waiting stay guarded and only the same project can replace its full-list slot', async ({ page }) => {
  const initial = await seven(page);
  await hold(page);
  const first = await download(page);
  await page.click('#addBoxBtn');
  await release(page);
  const saved = await copies(page);
  expect(saved).toMatchObject(initial);
  expect(Object.keys(saved)).toHaveLength(8);
  const slot = Object.keys(saved).find(k => !(k in initial));
  expect(JSON.parse(saved[slot]).project).toEqual(first);
  await expect(page.locator('#saveState')).toHaveText('EDITED');
  expect(await guarded(page)).toBe(true);
  const revised = await download(page);
  await expect(page.locator('#projectStatus')).toContainText('Local backup saved.');
  await expect(page.locator('#saveState')).toHaveText('LOCAL');
  const replaced = await copies(page);
  expect(Object.keys(replaced).sort()).toEqual(Object.keys(saved).sort());
  expect(replaced).toMatchObject(initial);
  expect(JSON.parse(replaced[slot]).project).toEqual(revised);
  expect(revised.objects).toHaveLength(2);
  expect(await guarded(page)).toBe(false);
  await page.reload();
  await page.click('#draftsBtn');
  await expect(page.getByRole('button', {name:'Recover copy'})).toHaveCount(8);
  await page.locator('#draftList > div').filter({hasText:'Test box 1'}).getByText('Recover copy').click();
  await expect(page.locator('#objectCount')).toHaveText('2');
});

test('reload before the queued backup completes preserves the newer draft', async ({ page, context }) => {
  const initial = await seven(page);
  const other = await context.newPage();
  await other.goto('./');
  await hold(other);
  await download(page);
  await page.click('#addBoxBtn');
  await expect(page.locator('#projectStatus')).toContainText('Saving local backup');
  page.once('dialog', dialog => dialog.accept());
  await page.reload();
  await release(other);
  expect(await copies(page)).toEqual(initial);
  await page.click('#recoverDraft');
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.locator('#objectCount')).toHaveText('2');
  expect(await guarded(page)).toBe(true);
});

for (const mode of ['missing', 'rejected']) {
  test('a ' + mode + ' lock preserves the file, current draft and guard', async ({ page }) => {
    const initial = await seven(page);
    await page.evaluate(mode => Object.defineProperty(navigator, 'locks', {
      value: mode === 'missing' ? undefined : { request: () => Promise.reject(new DOMException('Denied')) }
    }), mode);
    const file = await download(page);
    expect(file.objects).toHaveLength(1);
    await expect(page.locator('#projectStatus')).toContainText('No local backup was made.');
    await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
    await expect(page.locator('#saveState')).toHaveText('EDITED');
    expect(await copies(page)).toEqual(initial);
    expect(await guarded(page)).toBe(true);
  });
}

test('a queued backup cannot mark a different scene as saved', async ({ page }) => {
  const initial = await seven(page);
  await hold(page);
  await download(page);
  page.once('dialog', dialog => dialog.accept());
  await page.click('#newSceneBtn');
  await expect(page.locator('#objectCount')).toHaveText('0');
  await page.click('#addBoxBtn');
  await page.click('#addBoxBtn');
  await release(page);
  await expect(page.locator('#projectStatus')).toContainText('New scene.');
  expect(await copies(page)).toEqual(initial);
  expect(await guarded(page)).toBe(true);
  await expect(page.locator('#saveState')).toHaveText('EDITED');
  await expect(page.locator('#objectCount')).toHaveText('2');
});

test('turning drafts off in another tab cancels a queued backup', async ({ page, context }) => {
  await page.goto('./');
  await page.click('#addBoxBtn');
  const other = await context.newPage();
  await other.goto('./');
  await hold(other);
  await download(page);
  await other.click('#draftsBtn');
  await other.locator('#draftsEnabled').uncheck();
  await release(other);
  await expect(page.locator('#projectStatus')).toContainText('Drafts are off.');
  await expect(page.locator('#draftsBtn')).toHaveText('Drafts off');
  expect(await copies(page)).toEqual({});
  expect(await guarded(page)).toBe(true);
});

async function nameBox(page, name) {
  await advanced(page, 'objectPanel');
  const input = page.locator('#objectName');
  await input.fill(name);
  await input.blur();
  await expect(page.locator('#projectName')).toHaveText(name);
}

async function seedCopy(page) {
  await page.goto('./');
  await page.click('#addBoxBtn');
  await nameBox(page, 'Shared base');
  const file = await download(page);
  await expect(page.locator('#projectStatus')).toContainText('Local backup saved.');
  const initial = await copies(page);
  expect(Object.values(initial).map(raw => JSON.parse(raw).project)).toEqual([file]);
  return { file, slot: Object.keys(initial)[0], initial };
}

async function recover(page, name, discard = false) {
  await page.click('#draftsBtn');
  await page.locator('#draftList > div').filter({ hasText: name })
    .getByRole('button', { name: 'Recover copy' }).click();
  if (discard) await page.click('#discardChange');
  await expect(page.locator('#projectStatus')).toContainText('Draft restored');
  await expect(page.locator('#projectName')).toHaveText(name);
}

async function sharedReload(page) {
  // The browser copies the opener's session storage. Simulate an interrupted
  // first load, before AGC can assign the new tab its independent identity.
  const url = new URL('?interrupted', page.url()).href;
  await page.context().route(url, route => route.fulfill({
    contentType: 'text/html', body: '<title>Interrupted</title>'
  }), { times: 1 });
  const opened = page.waitForEvent('popup');
  await page.evaluate(url => { window.open(url, '_blank'); }, url);
  const second = await opened;
  await expect(second).toHaveTitle('Interrupted');
  await second.reload();
  await expect(second.locator('#draftsBtn')).toBeVisible();
  await recover(second, 'Shared base');
  const owner = p => p.evaluate(() => sessionStorage.getItem('agc.tab.checked.v1'));
  expect(await owner(page)).toBeTruthy();
  expect(await owner(second)).toBe(await owner(page));
  return second;
}

const draftNames = page => page.evaluate(() => Object.keys(localStorage)
  .filter(k => k.startsWith('agc.draft.')).map(k => JSON.parse(localStorage[k]).project.objects[0].name));

for (const order of ['AB', 'BA', 'AB queued']) {
  test('same backup key · ' + order + ' protects the newer copy and the stale draft', async ({ page }) => {
    const { file, slot, initial } = await seedCopy(page);
    const tabs = { A: page, B: await sharedReload(page) };
    const names = { A: 'Alpine A', B: 'Beach B' };
    const [first, late] = [tabs[order[0]], tabs[order[1]]];
    const [earlyName, lateName] = [names[order[0]], names[order[1]]];
    await nameBox(first, earlyName);
    await nameBox(late, lateName);
    const queued = order.endsWith('queued');
    if (queued) await hold(page);
    const a = await download(first);
    if (!queued) await expect(first.locator('#projectStatus')).toContainText('Local backup saved.');
    const before = await copies(page);
    if (queued) expect(before).toEqual(initial);
    else expect(JSON.parse(before[slot]).project).toEqual(a);
    const b = await download(late);
    if (queued) {
      for (const tab of [first, late]) await expect(tab.locator('#projectStatus')).toContainText('Saving local backup');
      await release(page);
    }
    await expect(late.locator('#projectStatus')).not.toContainText('Saving local backup');
    for (const [project, name] of [[a, earlyName], [b, lateName]])
      expect(project.objects).toEqual([{...file.objects[0], name}]);
    const after = await copies(late);
    const views = await Promise.all([first, late].map(p => p.evaluate(() => ({
      state: document.querySelector('#saveState').textContent,
      status: document.querySelector('#projectStatus').textContent,
    }))));
    const drafts = await draftNames(late);
    const guards = await Promise.all([first, late].map(guarded));
    console.log(JSON.stringify({order, files:[earlyName,lateName], sameID:true,
      local:JSON.parse(after[slot]).project.objects[0].name, views, drafts, guards}));
    expect(Object.keys(after)).toEqual([slot]);
    expect(JSON.parse(after[slot]).project).toEqual(a);
    if (!queued) expect(after).toEqual(before);
    expect(views.map(v => v.state)).toEqual(['LOCAL', 'EDITED']);
    expect(views[1].status).toContain('changed in another tab');
    expect(drafts).toEqual([lateName]);
    expect(guards).toEqual([false, true]);
    let warning;
    late.once('dialog', dialog => { warning = dialog.message(); return dialog.dismiss(); });
    await late.click('#newSceneBtn');
    expect(warning).toContain('Discard unsaved changes');
    expect(await download(late)).toEqual(b);
    await expect(late.locator('#projectStatus')).toContainText('changed in another tab');
    expect(await copies(first)).toEqual(after);
    late.once('dialog', dialog => dialog.accept());
    await late.reload();
    expect(await copies(late)).toEqual(after);
    expect(await draftNames(late)).toEqual([lateName]);
    await recover(late, earlyName);
    await nameBox(late, 'Reviewed');
    const reviewed = await download(late);
    await expect(late.locator('#projectStatus')).toContainText('Local backup saved.');
    const current = await copies(late);
    expect(Object.keys(current)).toEqual([slot]);
    expect(JSON.parse(current[slot]).project).toEqual(reviewed);
    expect(reviewed.objects).toEqual([{...file.objects[0], name:'Reviewed'}]);
    expect(await guarded(late)).toBe(false);
    await expect(first.locator('#saveState')).toHaveText('EDITED');
    expect(await guarded(first)).toBe(true);
    expect((await draftNames(late)).sort()).toEqual([earlyName,lateName].sort());
  });
}

test('same backup key · reopening a copy withdraws an earlier pending save', async ({ page }) => {
  const { file, initial } = await seedCopy(page);
  await hold(page);
  await nameBox(page, 'Pending');
  const pending = await download(page);
  expect(pending.objects).toEqual([{ ...file.objects[0], name:'Pending' }]);
  await recover(page, 'Shared base', true);
  await release(page);
  await expect(page.locator('#projectName')).toHaveText('Shared base');
  await expect(page.locator('#projectStatus')).toContainText('Draft restored');
  expect(await copies(page)).toEqual(initial);
  expect(await draftNames(page)).toEqual(['Shared base']);
  expect(await guarded(page)).toBe(true);
});

test('same backup key · an intentional replacement warns the previous editor and keeps its work', async ({ page }) => {
  const { file, slot } = await seedCopy(page);
  const second = await sharedReload(page);
  await nameBox(second, 'Reviewed');
  const saved = await download(second);
  expect(saved.objects).toEqual([{ ...file.objects[0], name: 'Reviewed' }]);
  await expect(second.locator('#projectStatus')).toContainText('Local backup saved.');
  await expect(page.locator('#saveState')).toHaveText('EDITED');
  expect(await guarded(page)).toBe(true);
  const current = await copies(page);
  expect(Object.keys(current)).toEqual([slot]);
  expect(JSON.parse(current[slot]).project).toEqual(saved);
  const previous = await page.locator('#projectStatus').innerText();
  const drafts = await draftNames(page);
  console.log(JSON.stringify({ previous, drafts }));
  expect(previous).toContain('changed in another tab');
  expect(drafts).toEqual(['Shared base']);
  page.once('dialog', dialog => dialog.accept());
  await page.reload();
  await page.click('#recoverDraft');
  await page.getByRole('button', {name:'Restore', exact:true}).click();
  await expect(page.locator('#projectName')).toHaveText('Shared base');
  expect(await copies(page)).toEqual(current);
});

for (const source of ['file', 'another tab’s backup']) {
  test('independent opening · same project from ' + source + ' has distinct save targets', async ({ page, context }) => {
    const { file, initial } = await seedCopy(page);
    const other = await context.newPage();
    await other.goto('./');
    if (source === 'file') {
      for (const tab of [page, other]) {
        await tab.setInputFiles('#projectInput', {
          name: 'scene.agc', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)),
        });
        await expect(tab.locator('#projectStatus')).toContainText('Project opened');
      }
    } else await recover(other, 'Shared base');
    const names = ['Alpine A', 'Beach B'];
    for (const [i, tab] of [page, other].entries()) {
      await nameBox(tab, names[i]);
      const result = await download(tab);
      expect(result.objects).toEqual([{ ...file.objects[0], name: names[i] }]);
      await expect(tab.locator('#projectStatus')).toContainText('Local backup saved.');
    }
    const after = await copies(page);
    if (source === 'file') {
      expect(after).toMatchObject(initial);
      names.push('Shared base');
    }
    expect(Object.values(after).map(raw => JSON.parse(raw).project.objects[0].name).sort()).toEqual(names);
    for (const tab of [page, other]) {
      expect(await guarded(tab)).toBe(false);
      await expect(tab.locator('#saveState')).toHaveText('LOCAL');
    }
    expect(await draftNames(page)).toEqual([]);
    await other.reload();
    expect(await copies(other)).toEqual(after);
  });
}

test('same editor · two queued revisions at capacity keep the last local edit', async ({ page }) => {
  const initial = await seven(page);
  await download(page);
  await expect(page.locator('#projectStatus')).toContainText('Local backup saved.');
  const saved = await copies(page);
  expect(Object.keys(saved)).toHaveLength(8);
  const slot = Object.keys(saved).find(k => !(k in initial));
  await hold(page);
  await nameBox(page, 'First edit');
  const first = await download(page);
  await nameBox(page, 'Second edit');
  const last = await download(page);
  expect(first.objects[0].name).toBe('First edit');
  expect(last.objects[0].name).toBe('Second edit');
  expect(await copies(page)).toEqual(saved);
  await release(page);
  await expect(page.locator('#projectStatus')).toContainText('Local backup saved.');
  const final = await copies(page);
  expect(final).toMatchObject(initial);
  expect(Object.keys(final)).toHaveLength(8);
  expect(JSON.parse(final[slot]).project).toEqual(last);
  expect(await guarded(page)).toBe(false);
});

function failDraft(page) {
  return page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (this === localStorage && name.startsWith('agc.draft.v1.'))
        throw new DOMException('Draft full', 'QuotaExceededError');
      return write.call(this, name, value);
    };
  });
}

for (const timing of ['while queued', 'after release']) {
  test('delayed draft warning · write fails ' + timing, async ({ page, context }) => {
    await page.goto('./');
    await page.click('#addBoxBtn');
    await nameBox(page, 'Downloaded');
    await expect.poll(() => draftNames(page)).toEqual(['Downloaded']);
    const other = await context.newPage();
    await other.goto('./');
    await hold(other);
    const clicked = await download(page);
    if (timing === 'while queued') await failDraft(page);
    await nameBox(page, 'While waiting');
    await expect(page.locator('#projectStatus')).toContainText('Saving local backup');
    await release(other);
    const status = page.locator('#projectStatus');
    if (timing === 'after release') {
      await expect(status).toContainText('Current edits still need saving.');
      await expect.poll(() => draftNames(page)).toEqual(['While waiting']);
      await failDraft(page);
      await nameBox(page, 'Latest');
    }
    await expect(page.locator('#draftsBtn')).toHaveText('Draft unavailable');
    await expect(status).toContainText('Recent edits are not backed up.');
    await expect(status).not.toContainText('Local backup saved.');
    await expect(page.locator('#saveState')).toHaveText('EDITED');
    expect(await guarded(page)).toBe(true);
    expect(Object.values(await copies(page)).map(raw => JSON.parse(raw).project)).toEqual([clicked]);
  });
}

// Emulate a translation at the display boundary after a real editor message.
// Only the visible text changes. No editor state or save result is injected.
for (const variant of ['saved', 'queued', 'instruction', 'error']) {
  test('draft notice identity · ' + variant, async ({ page, context }) => {
    await page.goto('./');
    await page.click('#addBoxBtn');
    const status = page.locator('#projectStatus');
    const delayed = variant === 'queued' || variant === 'error';
    const success = variant === 'saved' || variant === 'queued';
    const other = delayed && await context.newPage();
    if (other) {
      await other.goto('./');
      await hold(other);
    }
    const clicked = await download(page);
    if (other) await expect(status).toContainText('Saving local backup');
    else await expect(status).toContainText('Local backup saved.');
    if (variant === 'queued') {
      await nameBox(page, 'While waiting');
      await release(other);
      await expect(status).toContainText('Current edits still need saving.');
    } else if (!success) {
      await page.setInputFiles('#projectInput', {
        name: 'fixture.agc', mimeType: 'application/json',
        buffer: Buffer.from(variant === 'error' ? '{}' : JSON.stringify(clicked)),
      });
      await expect(status).toContainText(variant === 'error' ? 'Could not open project' : 'Project opened.');
    }
    const original = await status.textContent();
    const display = success ? 'Kopie im Browser gespeichert.' : original + ' Local backup saved.';
    await status.evaluate((node, text) => { node.textContent = text; }, display);
    await expect(status).toHaveText(display);
    await failDraft(page);
    await nameBox(page, 'Latest');
    await page.click('#draftsBtn');
    await page.click('#draftsClose');
    await expect(page.locator('#draftsBtn')).toHaveText('Draft unavailable');
    const beforeRelease = await status.textContent();
    if (variant === 'error') await release(other);
    expect(await guarded(page)).toBe(true);
    expect(Object.values(await copies(page)).map(raw => JSON.parse(raw).project)).toEqual([clicked]);
    const current = await status.textContent();
    console.log(JSON.stringify({variant, original, display, beforeRelease, current}));
    if (success) expect(current).toContain('Recent edits are not backed up.');
    else expect([beforeRelease, current]).toEqual([display, display]);
  });
}
