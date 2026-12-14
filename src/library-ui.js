import { ASSETS } from './asset-catalog.mjs';
import { normalizeRequest } from './prompt-language.js';

const $ = id => document.getElementById(id);
const fold = text => text.toLowerCase().trim().replaceAll('-', ' ').normalize('NFD').replace(/\p{M}/gu, '');

// Search only the shipped catalog. Category words are suggestions, never
// substitutes for an explicit name in a multi-part request.
function matches(query) {
  const words = fold(query).split(/\s+/);
  return ASSETS.filter(entry => {
    const text = fold(entry.aliases.join(' ') + ' ' + (entry.tags || ''));
    return words.every(word => text.includes(word));
  });
}

function modelButton(entry) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.model = entry.id;
  const image = new Image();
  image.alt = '';
  image.src = import.meta.env.BASE_URL + entry.thumb;
  image.loading = 'lazy';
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
  let opener;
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
    const entries = matches(search.value);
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
    search.value = '';
    render();
    dialog.showModal();
  };
  $('closeLibrary').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (document.activeElement === document.body) opener?.focus({ preventScroll: true });
  };
  search.oninput = render;
  use.onclick = () => {
    if (use.disabled) return;
    const text = combined();
    dialog.close();
    insert(text, !!field().value.trim());
  };
  replace.onclick = () => {
    if (replace.disabled) return;
    dialog.close();
    insert(promptFor([...selected]));
  };
  let previous = '';
  return {
    close() { dialog.close(); },
    suggest(text) {
      if (text === previous) return;
      previous = text;
      const name = normalizeRequest(text).match(/^(?:(?:add|build|place|put|make|baue?|platziere?|füge?) )?(?:(?:one|an?|ein(?:en|e)?) )?([\p{L}]{3,})(?: ein| hinzu)?$/u)?.[1];
      const choices = name && !ASSETS.some(o => o.aliases.includes(name)) ? matches(name).slice(0, 3) : [];
      suggestions.hidden = !choices.length;
      suggestions.replaceChildren(...choices.map(entry => {
        const button = modelButton(entry);
        button.onclick = () => insert(promptFor([entry]));
        return button;
      }));
    },
  };
}
