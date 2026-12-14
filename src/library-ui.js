import { queryLibrary, searchLibrary } from './library-query.js';
import { LIBRARY, ASSETS } from './asset-catalog.mjs';
import { normalizeRequest } from './prompt-language.js';

const $ = id => document.getElementById(id);

function modelButton(entry) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.model = entry.id;
  const pack = entry.file.startsWith('kenney/') ? 'Kenney · ' + entry.page.split('/').at(-1).replaceAll('-', ' ') : 'Grab3D';
  button.title = entry.name + ' · ' + pack + ' · CC0';
  const image = new Image();
  image.alt = '';
  image.src = import.meta.env.BASE_URL + entry.thumb;
  image.loading = 'lazy';
  image.decoding = 'async';
  const name = document.createElement('span');
  name.textContent = entry.name;
  button.append(image, name);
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
  const replace = $('replaceModels'), note = $('libraryNote');
  const limit = 8;
  function combined() {
    return appendModels(field().value, promptFor([...selected]));
  }
  let opener, offset = 0, pinned;
  const pageSize = 24;
  function commit(text, append = false) {
    // A model explicitly selected from the list must retain its exact ID,
    // including when two packs use the same name.
    const draft = field().value.trim();
    let base = { groups: [], missing: [] };
    if (append) {
      // Preserve the entire draft. Mixed instructions stay with the planner.
      try { base = pinned?.text === draft ? pinned : queryLibrary(draft, LIBRARY); }
      catch { base = null; }
    }
    const picks = [...selected].map(entry => ({
      kind: 'asset', assetId: entry.id, count: 1, scale: 1, color: null, parts: [], placement: 'auto',
    }));
    pinned = base && { pinned: true, text: text.trim(), missing: base.missing, groups: base.groups.concat(picks) };
    insert(text, append);
  }
  function update() {
    const draft = !!field().value.trim();
    const over = selected.size && combined().length > field().maxLength;
    replace.hidden = !draft;
    replace.disabled = !selected.size;
    use.disabled = !selected.size || !!over;
    use.textContent = (draft ? 'Add to prompt' : 'Use in prompt') + (selected.size ? ' (' + selected.size + ')' : '');
    const full = selected.size === limit;
    note.textContent = over ? 'Shorten your draft first.' : full ? '8 selected · Deselect one to add another.' : '';
    note.hidden = !note.textContent;
    $('libraryCredit').hidden = !note.hidden;
    for (const card of cards.children) card.disabled = full && card.getAttribute('aria-pressed') !== 'true';
  }
  function render() {
    const results = searchLibrary(search.value, LIBRARY, LIBRARY.length);
    const entries = results.slice(offset, offset + pageSize);
    $('libraryBack').disabled = offset === 0;
    $('libraryNext').disabled = offset + pageSize >= results.length;
    $('libraryCount').textContent = (results.length ? (offset + 1) + '–' + (offset + entries.length) + ' of ' : '') +
      results.length + ' models';
    $('librarySearch').placeholder = 'Search ' + LIBRARY.length + ' models from Grab3D and Kenney';
    cards.replaceChildren(...entries.map(entry => {
      const button = modelButton(entry);
      button.setAttribute('aria-pressed', String(selected.has(entry)));
      button.onclick = () => {
        if (!selected.delete(entry)) selected.add(entry);
        button.setAttribute('aria-pressed', String(selected.has(entry)));
        update();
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
    selected.clear();
    offset = 0;
    search.value = '';
    render();
    dialog.showModal();
  };
  $('closeLibrary').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (document.activeElement === document.body) opener?.focus({ preventScroll: true });
  };
  search.oninput = () => { offset = 0; render(); };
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
      const name = normalizeRequest(text).match(/^(?:(?:add|build|place|put|make|baue?|platziere?|füge?) )?(?:(?:one|an?|ein(?:en|e)?) )?([\p{L}]{3,})(?: ein| hinzu)?$/u)?.[1];
      const choices = name && !ASSETS.some(o => o.aliases.includes(name)) ? searchLibrary(name, LIBRARY, 3) : [];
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
