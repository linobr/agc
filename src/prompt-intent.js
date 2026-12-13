import { checkPlan, unsupported } from './prompt-plan.mjs';
import { normalizeRequest, normalizeGameRequest, collectionObjective } from './prompt-language.js';
import { normalizeEnemyEdit } from './english-edits.js';

const numbers = new Map(Object.entries({
  a: 1, an: 1, ein: 1, eine: 1, einen: 1, einer: 1, einem: 1, eins: 1, one: 1,
  two: 2, zwei: 2, three: 3, drei: 3, four: 4, vier: 4, five: 5, funf: 5,
}));
const ordinals = ['first','second','third','fourth','fifth','sixth','seventh','eighth'];
const german = ['erst','zweit','dritt','viert','funft','sechst','siebt','acht'];
const gem = /^(?:gems?|crystals?|collectibles?|diamonds?|diamanten?|sammlerstuck(?:e|en)?|sammelobjekt(?:e|en)?|kristall(?:e|en)?|edelstein(?:e|en)?|munzen?|coins?|stars?|stern(?:e|en)?|chests?|(?:schatz)?truhen?)$/;
const enemy = /^(?:enem(?:y|ies)|guards?|sentr(?:y|ies)|patrols?|chasers?|pursuers?|(?:gegner|wachter|verfolger)(?:n|in|innen)?|wachen?|feinde?n?|patrouillen?)$/;
const roleOf = noun => /^(guard|sentr|wach)/.test(noun) ? 'guard'
  : /^(chaser|pursuer|verfolger)/.test(noun) ? 'chase' : /^patro/.test(noun) ? 'patrol' : null;
const shapeOf = noun => /^(?:munz|coin)/.test(noun) ? 'coin'
  : /^(?:star|stern)/.test(noun) ? 'star' : /(?:chest|truhe)/.test(noun) ? 'chest' : null;
const scopeError = 'To change every enemy, say “all enemies”. For one, try “the second enemy” or select it in Gameplay.';
const listHelp = 'List each group with a count, like “Add a guard and two chasers”. Make other changes separately.';
const speed = /^(?:slow(?:er|ly)?|fast(?:er)?|quick(?:er|ly)?|(?:normal|schnell|langsam)(?:e[nrms]?)?)$/;
const paceOf = word => /^(?:slow|langsam)/.test(word) ? 'slow' : /^normal/.test(word) ? 'normal' : 'fast';
const create = /^(?:create|make|build|design|give|erstelle?|baue?|mache?|entwirf|gib) (?:mir |me )?/;

// A provider may choose the theme's game composition when the request leaves
// it open. Match a whole brief, never a substring of an unrecognized edit.
function openBrief(text) {
  const phrase = text.replace(create, '').replace(/^(?:a|an|ein|eine) /, '');
  const audience = / (?:for (?:me|(?:my )?(?:friends|family|kids|children))|fur (?:mich|(?:meine )?(?:freunde|familie|kinder)))$/;
  const subject = phrase.replace(audience, '');
  const title = /(?:^| )(?:treasure hunt|collection game|collecting game|adventure(?: game)?|quest|game|schatzsuche|sammelspiel|abenteuer(?:spiel)?|spiel|runde)$/;
  if (!title.test(subject)) return false;
  const description = subject.replace(title, '');
  // Plain “create a game” and counted groups use the regular defaults.
  if (!description) return subject !== phrase || !/^(?:treasure hunt|game|schatzsuche|spiel|runde)$/.test(subject);
  const words = description.split(' ');
  return words.length <= 3 && words.every(word =>
    /^(?:fun|exciting|adventurous|relaxing|challenging|friendly|mysterious|spooky|playful|easy|simple|hard|short|little|(?:spannend|lustig|knifflig|einfach|schwierig|entspannt|leicht|geheimnisvoll|kurz|klein|gruselig|abenteuerlich)e[sr]?)$/.test(word));
}

// Share the same references across enemy edits and pickup rules. A trailing
// number belongs to the visible name, a leading ordinal is a list position.
export function matchesEnemyNumber(object, number) {
  if (object.type !== 'enemy') return false;
  const name = object.name.trim().toLowerCase().replace(/ #(?=\d)/, ' ');
  return name === 'enemy ' + number || name === 'gegner ' + number;
}

// Keep the usual count + 1 unless a deletion or a rename left that label in use.
export function nextEnemyName(definitions) {
  let number = definitions.filter(o => o.type === 'enemy').length + 1;
  while (definitions.some(o => matchesEnemyNumber(o, number))) number++;
  return 'Enemy ' + number;
}

// Keep existing labels stable after deletion, extension or manual renaming.
export function availableName(definitions, label, number, except) {
  const used = new Set(definitions.filter(o => o !== except).map(o => o.name.trim().toLowerCase()));
  while (used.has(label.toLowerCase() + ' ' + number)) number++;
  return label + ' ' + number;
}

export function ordinal(word = '') {
  word = word.replace(/ü/g, 'u');
  if (ordinals.includes(word)) return ordinals.indexOf(word) + 1;
  if (/^(?:1st|2nd|3rd|[4-8]th|[1-8]\.)$/.test(word)) return Number(word[0]);
  if (/e[nmrs]?$/.test(word)) return german.indexOf(word.replace(/e[nmrs]?$/, '')) + 1 || null;
  return null;
}

// Parse existing-object edits independently of creation. Unknown qualifiers
// must never silently widen a reference to a whole group of enemies.
function editIntent(text) {
  const remove = /^(?:remove|delete|clear|entfern(?:e|en)?|losch(?:e|en)?) /;
  const verb = /^(?:change|set|switch|tune|make|let|speed up|slow down|mach(?:e)?|ander(?:e)?|stell(?:e)?|setz(?:e)?|lass(?:e)?|beschleunige?) /;
  const removing = remove.test(text);
  const speedChange = /^(?:speed up |beschleunige? )/.test(text) ? 'fast' : /^slow down /.test(text) ? 'slow' : null;
  let rest = text.replace(removing ? remove : verb, '').replace(/^(?:only|nur) /, '');
  const speedPrefix = /^(?:(?:the )?speed of |(?:die )?geschwindigkeit (?:von )?)/;
  const changingSpeed = speedPrefix.test(rest);
  if (removing && changingSpeed) throw new Error(scopeError);
  rest = rest.replace(speedPrefix, '');
  const tokens = rest.split(' ');
  const allWord = /^(?:alle[nmrs]?|all|every|samtliche[nmrs]?)$/.test(tokens[0]);
  if (allWord) tokens.shift();
  const article = /^(?:the|den|die|der|dem)$/.test(tokens[0]) ? tokens.shift() : null;
  const index = ordinal(tokens[0]);
  if (index) tokens.shift();
  const noun = tokens.shift();
  if (!enemy.test(noun)) {
    if (removing || article || index || allWord || changingSpeed || speedChange) throw new Error(scopeError);
    return null;
  }
  if (!removing && !verb.test(text) && !tokens.length && !article && !index && !allWord) return null;
  const number = /^\d+$/.test(tokens[0]) ? tokens.shift() : null;
  const role = roleOf(noun);
  const all = allWord || !removing && !index && !number &&
    (noun === 'enemies' || noun === 'gegner' && (article === 'die' || changingSpeed && article === 'der'));
  const singular = /^(?:the|den|dem)$/.test(article) && /^(?:enemy|gegner|feind)$/.test(noun);
  if (index && number || all && (index || number) ||
      number && (role || !/^(?:enemy|gegner)$/.test(noun) || !/^[1-9]\d*$/.test(number)) ||
      !index && !number && !role && !all && !singular) throw new Error(scopeError);
  const target = { role, index, number, all };
  if (removing) {
    if (tokens.length) throw new Error(scopeError);
    return { target, plan: { action: 'remove', gems: 0, enemies: 0, behavior: 'patrol', pace: 'normal' } };
  }

  // Destination instructions require manual placement in Gameplay.
  const motion = tokens.includes('move') || tokens.includes('bewegen');
  if (motion && tokens.some(word => /^(?:to|zu|auf|me|mir|mich)$/.test(word)))
    throw new Error('Use Gameplay to position objects manually. For pursuit, try “Make all enemies chase me”.');
  let pace = speedChange || 'keep', behavior = 'keep';
  let relative = !!speedChange;
  for (const word of tokens) {
    if (speed.test(word)) {
      if (pace !== 'keep') throw new Error(scopeError);
      pace = paceOf(word);
      relative = /^(?:faster|quicker|slower|schneller|langsamer)$/.test(word);
      continue;
    }
    if (/^(?:to|be|a|move|me|should|the|speed|auf|zu|einer?|einem|mich|mir|soll(?:en)?|machen|geschwindigkeit|bewegen|sich)$/.test(word)) continue;
    const role = /^(?:chase|chasing|pursue|follow|folg(?:en|t)|verfolg(?:en|t)|jag(?:en|t)|verfolger)$/.test(word) ? 'chase'
      : /^(?:guard|stationary|still|wachter|wache|stehen)$/.test(word) ? 'guard'
      : /^(?:patrol|patrolling|patrouille|patrouillier(?:en|t))$/.test(word) ? 'patrol' : null;
    if (!role || behavior !== 'keep') throw new Error(scopeError);
    behavior = role;
  }
  if ((motion || changingSpeed) && behavior !== 'keep') throw new Error(scopeError);
  if (behavior === 'guard' && pace !== 'keep') throw new Error(unsupported);
  return { target: { ...target, relative }, plan: checkPlan({ action: 'tune', gems: 0, enemies: 0, behavior, pace }) };
}

// Consume the entire request, including single groups. A recognized noun in
// e.g. “move the star” is not enough to justify replacing an existing game.
function creationIntent(text) {
  const add = /^(?:add|place|fuge|fug|erganze|setze|setz|platziere) /;
  const game = /^(?:(?:a|ein|eine) )?(?:(?:new|neues|neue) )?(?:game|spiel|runde|schatzsuche|treasure hunt)(?:(?: with| mit| fur| for) |$)/;
  const additional = /\b(?:more|another|additional|extra|noch|weitere[nrs]?|zusatzliche[nrs]?|hinzu)\b/.test(text);
  let adds = add.test(text) || additional;
  let list = text.replace(add.test(text) ? add : create, '').replace(/ hinzu$/, '');
  const objective = collectionObjective(list);
  if (objective) {
    if (adds || !(openBrief(objective.title) ||
        /^(?:a )?(?:new )?(?:game|treasure hunt)$/.test(objective.title))) throw new Error(listHelp);
    list = 'game with ' + objective.pickups;
  }
  // Keep explicitly counted groups binding even after a descriptive title.
  const title = list.match(/^(.+?) (?:with|mit) (.+)$/);
  if (title && openBrief(title[1])) list = 'game with ' + title[2];
  const newGame = game.test(list);
  if (adds && newGame) throw new Error(listHelp);
  // German relative clauses require a comma, which would otherwise split a group.
  list = list.replace(game, '').replace(/(?: hinzu)?,\s*(?=(?:der|die) mich verfolg(?:t|en)\b)/g, ' ');
  const groups = value => value.split(/\s*,\s*(?:(?:und|and)\s+)?|\s+(?:and|und|plus|with|mit)\s+|\s*\+\s*/);
  const parts = list ? groups(list) : [];
  const pickupEnd = parts.length;
  if (objective?.enemies !== undefined) parts.push(...groups(objective.enemies));
  const pickups = [], opponents = [];
  let gems = 0, enemies = 0;
  for (const [index, part] of parts.entries()) {
    if (!objective && /^(?:a (?:return )?goal|ein ziel)$/.test(part) && gems && index === parts.length - 1) {
      // Requesting an extra goal must never replace the existing game.
      if (additional || adds && !/^setze? /.test(text))
        throw new Error('To extend the route, add just the collectibles. Keep the existing return goal.');
      adds = false;
      continue;
    }
    const clause = part.replace(/^another /, 'one ').replace(/^noch /, '').replace(/^a couple of /, 'two ');
    const relative = clause.match(/ (?:that|who) ((?:chase|follow|pursue)s? (?:me|you|the player)|patrols?|stands? guard)(?: (slowly|quickly|fast))?$| (der|die) mich verfolg(?:t|en)$/);
    const tokens = (relative ? clause.slice(0, relative.index) : clause).split(' ');
    const noun = tokens.pop();
    const quantity = numbers.get(tokens[0]) ?? (/^\d+$/.test(tokens[0]) ? Number(tokens[0]) : null);
    if (quantity !== null) tokens.shift();
    if (quantity === 0 || quantity === null && parts.length > 1) throw new Error(listHelp);
    const count = quantity ?? 1;
    if (/^(?:more|additional|extra|weitere[nrs]?|zusatzliche[nrs]?)$/.test(tokens[0])) tokens.shift();
    if (gem.test(noun)) {
      if (relative || objective && index >= pickupEnd ||
          tokens.length && !(tokens.join(' ') === 'treasure' && /^chests?$/.test(noun))) throw new Error(listHelp);
      gems += count;
      pickups.push({ shape: shapeOf(noun), count });
      continue;
    }
    if (!enemy.test(noun) || objective && index < pickupEnd) throw new Error(listHelp);
    let pace = 'normal', behavior = roleOf(noun);
    if (speed.test(tokens[0])) {
      if (relative?.[2]) throw new Error(listHelp);
      pace = paceOf(tokens.shift());
    } else if (relative?.[2]) pace = paceOf(relative[2]);
    if (!behavior && /^(?:patrolling|chasing|stationary|(?:patrouillierend|verfolgend|stehend)e[nrms]?)$/.test(tokens[0])) {
      const word = tokens.shift();
      behavior = /^patro/.test(word) ? 'patrol' : /^(?:steh|stationary)/.test(word) ? 'guard' : 'chase';
    }
    if (relative) {
      if (behavior) throw new Error(listHelp);
      behavior = relative[1]?.startsWith('patrol') ? 'patrol' : relative[1]?.startsWith('stand') ? 'guard' : 'chase';
    }
    if (tokens.length || behavior === 'guard' && pace !== 'normal') throw new Error(listHelp);
    enemies += count;
    opponents.push({ behavior: behavior || 'patrol', pace, count });
  }
  if (newGame && !gems) gems = enemies ? 1 : 3;
  const plan = checkPlan({ action: gems ? 'create' : 'add', gems, enemies,
    behavior: opponents[0]?.behavior || 'patrol', pace: opponents[0]?.pace || 'normal' });
  return { plan, pickups, opponents, adds };
}

export function interpret(text) {
  const normalized = normalizeGameRequest(normalizeRequest(text).normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/['’]/g, '').replace(/ß/g, 'ss'));
  if (/\b(?:nicht|nie|not|dont|doesnt|kein\w*|no|never|without|ohne|except|excluding|ausser|weder|keinesfalls|stop|aufhor\w*|unless|or|oder|instead|statt)\b/.test(normalized))
    throw new Error(unsupported);
  if (/\b(?:near|beside|next|behind|above|below|neben|hinter|vor|unter|uber|bei|beim|eingang|entrance)\b/.test(normalized))
    throw new Error('Use Gameplay to position objects manually. Prompts place them on the route.');
  if (openBrief(normalized)) return { brief: true };
  if (/\b(?:mazes?|labyrinth|platformer|platforming|parkour)\b/.test(normalized))
    throw new Error('AGC keeps your scan geometry. Try “Create a treasure hunt with two stars” or “Turn this into a timed race”.');
  if (/^(?:move|resize|verschiebe|andere die farbe|mach(?:e)? (?:die|den|das) (?:munze|stern|kristall|schatztruhe))\b/.test(normalized))
    throw new Error('Select the object in Gameplay to edit its position, size or appearance.');
  if (/^lass(?:e)? einen gegner patrouillieren$/.test(normalized)) return creationIntent('add a patrol');
  return editIntent(normalizeEnemyEdit(normalized)) ?? creationIntent(normalized);
}

// Provider schemas enforce ranges, not meaning. Match the requested action,
// counts and roles again before allocating any objects. Legacy model defaults
// for untouched tuning attributes cannot overwrite the authored values.
export function verifyIntent(plan, intent) {
  if (intent.brief) {
    if (plan.action !== 'create') throw new Error('This idea needs a new collection game. No changes were made.');
    return;
  }
  const requested = intent.plan;
  if (['action','gems','enemies','behavior','pace'].some(key =>
    requested[key] !== 'keep' && requested[key] !== plan[key]))
    throw new Error('The proposed edit does not match your request. Try a local preview or split the changes.');
}
