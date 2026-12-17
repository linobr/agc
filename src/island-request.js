import { parseBuildRequest } from './build-intent.mjs';
import { normalizeRequest } from './prompt-language.js';

const add = /^(?:add|put|place|spawn|insert|give|build|create|make|generate|fue?ge?|setze?|platziere?|gib|baue?|erstelle?|mache?) (?:me |mir )?(?:please |bitte )?(?:noch )?/;
const big = /\b(?:large|larger|big|bigger|huge|giant|(?:groe?ss|riesig)(?:er)?e?)\b/;
const sides = {
  left: 'left', links: 'left', right: 'right', rechts: 'right',
  front: 'front', ahead: 'front', vor: 'front', vorne: 'front',
  back: 'back', behind: 'back', hinter: 'back', hinten: 'back',
};
// Only the current map is a supported reference. Other targets must remain
// in the prompt so the whole request fails to match.
const home = /\b(next to|beside|(?:to the )?(?:left|right) of|in front of|behind|neben|(?:links|rechts) von|vor|hinter) (?:(?:(?:the|my|our|this) )?(?:current |existing |original |main |first )?(?:object|scan|map|scene|world|island|one)|(?:(?:de[mnr]|die|das|meine[mnr]?|diese[mnr]?) )?(?:(?:aktuell|jetzig|bestehend|vorhanden|erst)e[mnr]? )?(?:objekt|scan|karte|map|welt|insel|szene)|(?:die|der) (?:jetzig|aktuell|erst)e[nr]?)\b/g;

export function islandRequest(text, sceneName) {
  if (typeof text !== 'string' || text.length > 400 || /[\p{Cc}\p{Cf}]/u.test(text)) return null;
  const input = text.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss')
    .replace(/^(?:bitte,? )?koe?nntest du /, 'kannst du ');
  if (input.includes('?') && !/^(?:(?:please|bitte),? )?(?:(?:can|could|would|will) you|kannst du) /.test(input)) return null;
  let s = normalizeRequest(input)
    .replace(/\bcurrend\b/g, 'current').replace(/\bschould\b/g, 'should')
    .replace(/(?<!\bthe )\b(?:right|directly) next to\b/g, 'next to').replace(/\bdirekt neben\b/g, 'neben')
    .replace(/ (?:hinzu|ein|hinzufue?gen|einfue?gen|erstellen|bauen)$/, '');

  // Keep normal connected builds (including mixed edits) on their own path.
  if (/\b(?:bridge|footbridge|walkway|brue?cke)\b/.test(s)) {
    // Size must describe the destination, never the bridge or the origin.
    const size = s.match(big);
    if (!size || !/^ (?:(?:walkable|playable|floating|new|second|additional|begehbare|bespielbare|schwebende|neue|zweite|weitere) )*(?:island|isle|insel)\b/.test(s.slice(size.index + size[0].length)) ||
        /\b(?:my|our|this|current|existing|original|main|meiner?|dieser?|jetzigen?|aktuellen?) $/.test(s.slice(0, size.index))) return null;
    const route = parseBuildRequest(s.replace(big, ''), sceneName);
    if (route?.kind === 'island') return { mode: 'world', large: true, direction: route.direction };
    return null;
  }
  let direction = 'auto', located = false;
  s = s.replace(home, (part, relation) => {
    if (located) return part;
    located = true;
    return relation.match(/\b(?:left|right|front|behind|links|rechts|vor|hinter)\b/)?.[0] || '';
  }).replace(/\b(?:(?:on|to|in|at) the |auf der |nach )?(left|right|front|back|ahead|behind|links|rechts|vorne|hinten|vor|hinter)(?: side| seite)?\b/g,
    (part, side) => {
      if (direction !== 'auto') return part;
      direction = sides[side];
      return '';
    }).replace(/ +/g, ' ').trim();

  // Keep pronoun edits distinguishable so the editor can require an island
  // selection and leave ordinary edits to other decorations untouched.
  s = s.replace(/^(?:enlarge|vergroe?ssere?) (.+)$/, 'make $1 big')
    .replace(/^((?:(?:the|my) )?island|it) (?:should|must|to) be /, 'make $1 ')
    .replace(/^((?:die|meine) insel|sie) (?:soll|sollte) /, 'make $1 ')
    .replace(/^(?:turn|convert) (.+) into a second world$/, 'make $1 walkable')
    .replace(/^mache? aus (?:der|meiner) insel eine zweite welt$/, 'make die insel walkable')
    .replace(/^mache? (?:daraus|aus ihr) eine zweite welt$/, 'make sie walkable');
  const edit = s.match(/^(?:make|mache?) ((?:(?:the|my) )?island|it|(?:die|meine) insel|sie) (.+)$/);
  const description = edit ? edit[2].replace(/ (?:sein|werden)$/, '') : s.replace(add, '')
    .replace(/^(?:mir )?(?:a|an|one|eine|1) /, '')
    .replace(/ (?:as (?:a )?(?:decoration|scenery)|als (?:deko|dekoration))$/, ' decorative');
  const options = description.replace(big, 'big')
    .replace(/\b(?:small|smaller|little|tiny|klein(?:e|er)?|winzige?)\b/, 'small')
    .replace(/\b(?:walkable|playable|accessible|(?:begeh|betret|bespiel)bare?)\b/, 'walkable')
    .replace(/\b(?:decorative|decoration|deko(?:ration)?|dekorative?)\b/, 'decorative')
    .replace(/\b(?:isle|insel)\b/, 'island').replace(/\bwelt\b/, 'world');
  const subject = options.match(/^((?:(?:another|second|new|additional|floating|neue|zweite|weitere|schwebende|big|small|walkable|decorative) )*)(island|world)(?: decorative)?$/);
  if (edit ? !/^(?:big|walkable)(?: (?:and|und) (?:big|walkable))?$/.test(options) : !subject) return null;
  if (subject?.[2] === 'world' && !/\b(?:another|second|new|additional|neue|zweite|weitere)\b/.test(subject[1])) return null;
  const small = options.includes('small'), large = options.includes('big');
  const decorative = options.includes('decorative'), walkable = options.includes('walkable') || subject?.[2] === 'world';
  if ((large && small) || (walkable && decorative)) return null;
  const mode = edit ? 'upgrade' : decorative ? 'decoration' : large || walkable ? 'world' : 'choice';
  const implicit = edit && (edit[1] === 'it' || edit[1] === 'sie');
  return { mode, large: large || (!small && !decorative), direction, ...(implicit && { implicit: true }) };
}
