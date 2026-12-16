import './library.css';
import { queryLibrary, searchLibrary } from './library-query.js';
import { ALL_MODELS, LIBRARY, ASSETS } from './asset-catalog.mjs';
import { normalizeRequest } from './prompt-language.js';

const $ = id => document.getElementById(id);

// Filter whole collections before paging. These labels describe the
// approved catalog, and never decide which model a free-form prompt uses.
const packs = new Map(), labels = new Map();
const titleCase = slug => slug.split('-').map(s => s.charAt(0).toUpperCase() + s.slice(1)).join(' ');
for (const entry of ALL_MODELS) {
  const folder = entry.online ? entry.provider || 'kenney' : entry.file.split('/')[0];
  const kenney = folder === 'kenney';
  const key = kenney ? entry.page.split('/').at(-1)
    : folder === 'tevy' ? 'tevy-' + (entry.category || 'essentials') : folder;
  const provider = kenney ? 'Kenney' : folder === 'tevy' ? 'tevy' : 'Grab3D';
  const name = kenney ? titleCase(key) : entry.category ? titleCase(entry.category) : folder === 'tevy' ? 'Essentials' : folder === 'library' ? 'Original' : titleCase(folder);
  if (!packs.has(key)) packs.set(key, { provider, name, online: !!entry.online, models: [] });
  packs.get(key).models.push(entry);
}
for (const { provider, name, models } of packs.values()) {
  const occurrences = new Map();
  for (const entry of models) {
    const variant = (occurrences.get(entry.name) || 0) + 1;
    occurrences.set(entry.name, variant);
    labels.set(entry, provider + ' · ' + name + (variant > 1 ? ' #' + variant : ''));
  }
}

function collectionOptions(select, includeOnline) {
  const previous = select.value;
  const source = includeOnline ? ALL_MODELS : LIBRARY;
  const collections = new Map([['', source]]);
  select.replaceChildren(new Option('All collections', ''));
  if (includeOnline) {
    collections.set('online', source.filter(entry => entry.online));
    select.append(new Option('Online only', 'online'));
  }
  for (const provider of new Set([...packs.values()].map(pack => pack.provider))) {
    const group = document.createElement('optgroup');
    group.label = provider;
    const list = [...packs].filter(([, pack]) => pack.provider === provider && (includeOnline || !pack.online));
    // Preserve search tie-breaking order even when the menu is alphabetized.
    const members = new Set(list.flatMap(([, pack]) => pack.models));
    collections.set(provider, Object.freeze(source.filter(entry => members.has(entry))));
    list.sort((a, b) => a[1].name.localeCompare(b[1].name, 'en'));
    group.append(new Option('All ' + provider, provider));
    for (const [key, pack] of list) {
      collections.set(key, Object.freeze(pack.models));
      group.append(new Option(pack.name + (pack.online ? ' · Online' : ''), key));
    }
    select.append(group);
  }
  if (collections.has(previous)) select.value = previous;
  return collections;
}

// Thumbnails are optional. Only the current page can request images and
// changing a filter cancels the remaining transfers. Do not send the query.
async function fetchPicture(entry, image, signal) {
  const url = new URL('preview.webp', entry.source);
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
  });
  if (!response.ok || !response.body || response.headers.get('content-type')?.split(';')[0] !== 'image/webp')
    throw Error('Preview unavailable');
  const parts = [], reader = response.body.getReader();
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > 512 * 1024) throw Error('Preview too large');
      parts.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  signal.throwIfAborted();
  const local = URL.createObjectURL(new Blob(parts, { type: 'image/webp' }));
  try {
    image.loading = 'eager';
    image.src = local;
    await image.decode();
  } catch (error) {
    image.src = import.meta.env.BASE_URL + entry.thumb;
    throw error;
  } finally {
    URL.revokeObjectURL(local);
  }
}

function modelButton(entry) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.model = entry.id;
  const pack = labels.get(entry) + (entry.online ? ' · Online download' : '');
  button.title = entry.name + ' · ' + pack + ' · CC0';
  if (entry.online) button.title += ' · ' + Math.ceil(entry.bytes / 1024) + ' KiB';
  button.setAttribute('aria-label', entry.name + ', ' + pack);
  const image = new Image();
  image.alt = '';
  image.src = import.meta.env.BASE_URL + entry.thumb;
  image.loading = 'lazy';
  image.decoding = 'async';
  const name = document.createElement('span');
  name.textContent = entry.name;
  name.dataset.pack = labels.get(entry);
  button.append(image, name);
  if (entry.online) {
    const badge = document.createElement('small');
    badge.textContent = entry.provider === 'tevy' ? '↓ ' + Math.ceil(entry.bytes / 1024) + ' KiB' : '↓ Online';
    button.append(badge);
  }
  return button;
}

function promptFor(entries) {
  const names = entries.map(({ name }) => (/^[aeiou]/i.test(name) ? 'an ' : 'a ') + name.toLowerCase());
  return 'Add ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0]);
}

// A nonempty composer always keeps its draft unless Replace is chosen.
export function appendModels(original, prompt) {
  if (!original.trim()) return prompt;
  const text = original.trimEnd();
  if (/^(?:add|place|put|build|create)\b/i.test(text) && !/[.!?]$/.test(text))
    return text + ' and ' + prompt.slice(4);
  return text + (/[.!?]$/.test(text) ? ' ' : '. ') + prompt;
}

export function initLibrary({ open, insert, field }) {
  const dialog = $('modelLibrary'), search = $('librarySearch'), cards = $('modelCards');
  const use = $('insertModels'), suggestions = $('modelSuggestions');
  const selected = new Set();
  const filter = $('libraryCollection'), includeOnline = $('libraryOnline');
  let collections;
  const picks = $('libraryPicks'), tray = $('libraryTray');
  const replace = $('replaceModels'), note = $('libraryNote');
  const limit = 8;
  function combined() {
    return appendModels(field().value, promptFor([...selected]));
  }
  let opener, offset = 0, pinned, draftModels;
  const pageSize = 24;
  function commit(text, append = false) {
    // A model explicitly selected from the list must retain its exact ID,
    // including when two packs use the same name.
    const base = append ? draftModels : { groups: [], missing: [] };
    const chosen = [...selected].map(entry => ({
      kind: 'asset', assetId: entry.id, count: 1, scale: 1, color: null, parts: [], placement: 'auto',
    }));
    pinned = base && { pinned: true, text: text.trim(), missing: base.missing, groups: base.groups.concat(chosen) };
    insert(text, append);
  }
  function showPicks() {
    tray.hidden = selected.size === 0;
    $('libraryTotal').textContent = selected.size + ' of ' + limit;
    picks.replaceChildren(...[...selected].map((entry, index) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.title = 'Remove ' + entry.name + ', ' + labels.get(entry) + (entry.online ? ' · Online download' : '');
      chip.setAttribute('aria-label', chip.title);
      const thumb = new Image();
      thumb.alt = '';
      thumb.src = import.meta.env.BASE_URL + entry.thumb;
      chip.append(thumb, (entry.online ? '↓ ' : '') + entry.name);
      chip.onclick = () => {
        selected.delete(entry);
        update();
        (picks.children[index] || picks.lastChild || search).focus();
      };
      return chip;
    }));
  }
  function update() {
    const draft = !!field().value.trim();
    const over = selected.size && combined().length > field().maxLength;
    const tooMany = draftModels && selected.size + draftModels.groups.reduce((n, g) => n + g.count, 0) > limit;
    const needsDownload = [...selected].some(entry => entry.online);
    const incompatible = needsDownload && draft && !draftModels;
    replace.hidden = !draft;
    replace.disabled = !selected.size;
    use.disabled = !selected.size || !!over || !!tooMany || incompatible;
    use.textContent = (draft ? 'Add to prompt' : 'Use in prompt') + (selected.size ? ' (' + selected.size + ')' : '');
    const full = selected.size === limit;
    note.textContent = incompatible ? 'Choose Replace draft to keep the selected models, or cancel to keep your text.' :
      over ? 'Shorten your draft first.' :
      tooMany ? 'This would exceed eight models. Select fewer or replace the draft.' :
      full ? '8 selected · Deselect one to add another.' :
      needsDownload ? 'Preview asks before downloading from GitHub or tevy.dev.' : '';
    note.hidden = !note.textContent;
    $('libraryCredit').hidden = !note.hidden;
    showPicks();
    const ids = new Set([...selected].map(entry => entry.id));
    for (const card of cards.children) {
      const active = ids.has(card.dataset.model);
      card.setAttribute('aria-pressed', String(active));
      card.disabled = full && !active;
    }
  }
  const pictures = $('libraryPictures');
  let pictureRequest;
  function offerPictures(entries) {
    pictureRequest?.abort();
    const online = entries.filter(e => e.provider === 'tevy');
    pictures.hidden = !online.length;
    $('libraryOnlineHint').hidden = !!online.length;
    pictures.disabled = false;
    pictures.textContent = 'Load tevy.dev previews';
    pictures.onclick = async () => {
      pictures.disabled = true;
      pictures.textContent = 'Loading previews…';
      pictureRequest = new AbortController();
      const { signal } = pictureRequest;
      let failed = 0;
      const queue = [...online];
      async function load() {
        while (!signal.aborted && queue.length) {
          const entry = queue.shift();
          const image = cards.querySelector('[data-model="' + entry.id + '"] img');
          try { await fetchPicture(entry, image, signal); }
          catch { failed++; }
        }
      }
      await Promise.all([load(), load(), load()]);
      if (signal.aborted) return;
      pictures.disabled = !failed;
      pictures.textContent = failed ? 'Retry tevy.dev previews' : 'Previews loaded';
    };
  }
  function render() {
    const source = collections.get(filter.value);
    const results = searchLibrary(search.value, source, source.length);
    const entries = results.slice(offset, offset + pageSize);
    offerPictures(entries);
    $('libraryBack').disabled = offset === 0;
    $('libraryNext').disabled = offset + pageSize >= results.length;
    $('libraryCount').textContent = (results.length ? (offset + 1) + '–' + (offset + entries.length) + ' of ' : '') +
      results.length + (results.length === 1 ? ' model' : ' models');
    search.placeholder = 'Search ' + source.length + ' models';
    cards.replaceChildren(...entries.map(entry => {
      const button = modelButton(entry);
      button.onclick = () => {
        if (!selected.delete(entry)) selected.add(entry);
        update();
        if (selected.has(entry)) picks.scrollLeft = picks.scrollWidth;
        button.scrollIntoView({ block: 'nearest' });
      };
      return button;
    }));
    update();
    cards.scrollTop = 0;
    $('libraryEmpty').hidden = !!entries.length;
  }
  $('openLibrary').onclick = () => {
    opener = $('welcomeGuide').hidden ? $('promptPlus') : $('ideaPlus');
    open();
    // Keep exact variants across picker visits. Online models always need
    // an exact ID for confirmation and download before preview.
    const draft = field().value.trim();
    try { draftModels = pinned?.text === draft ? pinned : queryLibrary(draft, LIBRARY); }
    catch { draftModels = null; }
    selected.clear();
    resetFilters();
    dialog.showModal();
  };
  $('closeLibrary').onclick = () => dialog.close();
  dialog.onclose = () => {
    pictureRequest?.abort();
    if (document.activeElement === document.body) opener?.focus({ preventScroll: true });
  };
  search.oninput = filter.onchange = () => { offset = 0; render(); };
  includeOnline.onchange = () => {
    collections = collectionOptions(filter, includeOnline.checked);
    offset = 0;
    render();
  };
  function resetFilters() {
    search.value = filter.value = '';
    includeOnline.checked = false;
    includeOnline.onchange();
  }
  $('libraryReset').onclick = () => {
    resetFilters();
    search.focus();
  };
  $('libraryClear').onclick = () => {
    selected.clear();
    update();
    search.focus();
  };
  $('libraryBack').onclick = () => { offset -= pageSize; render(); };
  $('libraryNext').onclick = () => { offset += pageSize; render(); };
  use.onclick = () => {
    if (use.disabled) return;
    const text = combined();
    dialog.close();
    commit(text, !!field().value.trim());
  };
  replace.onclick = () => {
    if (replace.disabled) return;
    dialog.close();
    commit(promptFor([...selected]));
  };
  let previous = '';
  return {
    close(keepDraft) { dialog.close(); if (!keepDraft) pinned = null; },
    selection(text) {
      if (pinned?.text === text) return pinned;
      pinned = null;
    },
    suggest(text) {
      if (text === previous) return;
      previous = text;
      const name = normalizeRequest(text).match(/^(?:(?:add|build|place|put|make|baue?|platziere?|füge?) )?(?:(?:one|an?|ein(?:en|e)?) )?([\p{L}]{3,}(?:[ -][\p{L}]{2,}){0,3}?)(?: ein| hinzu)?$/u)?.[1];
      const simple = name && !/\b(and|und|with|mit|or|oder|then|near|on|beside|next|by|at|to|auf|neben)\b/.test(name);
      const choices = simple && !ASSETS.some(o => o.aliases.includes(name)) ? searchLibrary(name, LIBRARY, 3) : [];
      suggestions.hidden = !choices.length;
      suggestions.replaceChildren(...choices.map(entry => {
        const button = modelButton(entry);
        button.onclick = () => {
          selected.clear();
          selected.add(entry);
          commit(promptFor([entry]));
        };
        return button;
      }));
    },
  };
}
