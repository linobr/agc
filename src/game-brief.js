import { coastPreferences } from './coastal-request.js';
import { surfacePlan, readSurface } from './surface-rules.js';
import { crossing } from './route-layout.js';
// Read a whole design before choosing defaults. The optional provider supplies
// vocabulary only. Neither source can supply actions, IDs, positions or code.
const numbers = new Map();
for (const [n, words] of [
  'zero null', 'a an one ein eine einer einem einen eines eins', 'two zwei', 'three drei',
  'four vier', 'five funf fuenf', 'six sechs', 'seven sieben', 'eight acht', 'nine neun',
  'ten zehn', 'eleven elf', 'twelve zwolf zwoelf dozen dutzend', 'thirteen dreizehn',
  'fourteen vierzehn', 'fifteen funfzehn', 'sixteen sechzehn', 'seventeen siebzehn',
  'eighteen achtzehn', 'nineteen neunzehn', 'twenty zwanzig',
].entries()) for (const word of words.split(' ')) numbers.set(word, n);
for (const [n, words] of [[30, 'thirty dreissig'], [45, 'fortyfive funfundvierzig'],
  [60, 'sixty sechzig'], [90, 'ninety neunzig'], [100, 'hundred hundert'], [120, 'hundertzwanzig']]) {
  for (const word of words.split(' ')) numbers.set(word, n);
}

function normalize(text) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss')
    .replace(/\b(?:iland|isand|islnad)(s?)\b/g,'island$1')
    .replace(/\b(?:brige|brigde)(s?)\b/g,'bridge$1')
    .replace(/\b(?:checkpont|chekpoint)(s?)\b/g,'checkpoint$1')
    .replace(/\b(?:kristal|kristale|kristalen)\b/g,'kristalle')
    .replace(/\bbonus(kristall\w*|muenze\w*|munze\w*|stern\w*|truhe\w*)\b/g,'bonus $1')
    .replace(/[-‐‑–—/]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\bpalm (trees?)\b/g, 'palm$1').replace(/\bcheck (points?)\b/g, 'check$1')
    .replace(/\b(?:forty five|one hundred (?:and )?twenty)\b/g, m => m.startsWith('forty') ? '45' : '120');
}

export function overShortLimit(text) {
  return text.length>800 || (text.length>400 && [...text].length>400);
}

export function overBriefLimit(text) {
  return text.length>16000 || (text.length>8000 && [...text].length>8000);
}
function checked(text) {
  if (typeof text !== 'string' || !text.trim() || overBriefLimit(text))
    throw new RangeError('Bitte 1–8000 Zeichen eingeben. Please enter 1–8000 characters.');
  return normalize(text);
}

const negative = /\b(?:not|no|never|without|neither|nor|remove|nicht|ohne|kein(?:e[nmrs]?)?|weder|entferne?)\b/;
const separator = /[.,!?;:]|\b(?:and|und|but|aber|with|mit|then|dann|after|nach|at|bei|in|for|fur|on|auf|before|vor|until|bis|of|von)\b/;
function prefix(text, index) {
  return text.slice(Math.max(0, index - 80), index).split(separator).at(-1).trim();
}

const settings = {
  mood: {
    cycle: /\b(?:day (?:and |& )?night|tag (?:und |& )?nacht) ?(?:cycle|zyklus|wechsel)\b/,
    sunset: /\b(?:sunset|sundown|dusk|twilight|evening|sonnenuntergang\w*|abend(?:rot|dammerung|stimmung)?|dammerung)\b/,
    night: /\b(?:night(?:time|fall)?|midnight|moonlight|nachts?|nacht(?:szen\w*|stimmung|modus)|dunkel|mitternacht|mondlicht)\b/,
    day: /\b(?:day(?:light|time)?|morning|midday|noon|tag(?:s|eslicht|uber)?|morgen|mittag|hell)\b/,
  },
  weather: {
    rain: /\b(?:rain(?:y|ing)?|regen(?:wetter|schauer)?|regne[nt]|regnerisch\w*)\b/,
    mist: /\b(?:mist(?:y)?|fog(?:gy)?|(?:see|kuesten|kusten)?nebel\w*|neblig\w*)\b/,
    clear: /\b(?:clear (?:sky|skies|weather)|sunny|sonnig\w*|klar\w* (?:himmel|wetter)|wetter (?:auf )?klar|weather (?:to )?clear)\b/,
  },
};

// Distinguish precipitation from a damp surface. Stopping a shower
// should not silently turn the rain back on through keyword matching.
function rainChange(text) {
  const after=/\b(?:nach (?:dem |einem )?(?:regen|schauer)\w*|after (?:the |a )?(?:rain|shower)\w*|post rain)\b/.test(text);
  const ending=/\b(?:stop\w*|end|turn off|switch off|beende|beenden|ohne|kein\w*|entferne) (?:den |dem |the |it )?(?:regen\w*|rain\w*)\b|\b(?:regen\w*|rain\w*) (?:stop\w*|ends?|off|abschalten|aus|aufhor\w*|hort auf|beenden)\b/.test(text);
  const wood=/\b(?:plank\w*|bretter\w*|holz\w*|steg|deck|boards?|wood\w*|brue?cke|bridge)\b/;
  const wet=wood.test(text) && /\b(?:nass\w*|feucht\w*|damp|wet)\b/.test(text);
  if (!after && !ending && !wet) return;
  if (/\b(?:do not|don't|nicht) (?:stop|end|aufhor\w*|abschalten)\b/.test(text)) return;
  if (ending && !wet) return 'clear';
  if (!ending && !after && /\b(?:rain\w*|regen\w*)\b/.test(text)) return;
  return 'afterRain';
}

// Retain only requested changes. A width instruction must refer to a bridge.
function atmosphere(text) {
  const changes = {};
  for (const [field, options] of Object.entries(settings)) {
    for (const [key, pattern] of Object.entries(options)) {
      const match = text.match(pattern);
      if (!match) continue;
      const before = prefix(text, match.index);
      if (negative.test(before)) {
        if (field === 'weather' && key !== 'clear') changes.weather = 'clear';
        continue;
      }
      if (/\b(?:keep|leave|behalte?|belasse?)\b/.test(before)) continue;
      changes[field] = key;
      break;
    }
  }
  const weather=rainChange(text);
  if (weather) changes.weather=weather;
  return changes;
}

const stoneNames = /\b(?:stepping stones?|trittstein\w*|hopping stones?|jumping stones?|sprungstein\w*)\b/;

// Read the whole distance (including decimal commas) before splitting edits.
// An invalid measurement must never fall back to the default adjustment.
function stoneSpacing(text) {
  const input = normalize(text.replace(/[-−]\s*(?=\d)/g, 'minus '));
  for (const part of input.split(/[.,](?!\d)|[;!?]|\b(?:and|und|but|aber)\b/)) {
    if (!stoneNames.test(part) || negative.test(part) || /\b(?:keep|leave|behalt\w*|bleib\w*|unverandert)\b/.test(part)) continue;
    if (!/\b(?:abstand\w*|lucke\w*|spacing|gaps?|distance|apart|auseinander|naher|closer)\b/.test(part)) continue;
    const edit = {de:/stein/.test(part), only:/\b(?:nur|only|just)\b/.test(part)};
    const smaller = /\b(?:kleiner\w*|verkleiner\w*|verringer\w*|geringer\w*|enger|naher|reduce|decrease|smaller|closer|narrow\w*)\b/.test(part);
    const larger = /\b(?:grosser\w*|vergrosser\w*|erhoh\w*|weiter|increase|larger|f[au]rther|wider|widen)\b/.test(part);
    const direction = Number(larger) - Number(smaller);
    const amount = part.match(/\b(\d+(?:[.,]\d+)?)\s*(cm|centimet(?:er|re)s?|zentimeter|m|met(?:er|re)s?)\b/);
    if (amount && !/\bminus\b/.test(part)) {
      const cm = Number(amount[1].replace(',','.')) * (/^[cz]/.test(amount[2]) ? 1 : 100);
      if (!/\b(?:um|by)\b/.test(part)) return {...edit,cm};
      if (direction) return {...edit,delta:direction*cm};
    }
    if (/\d|\b(?:meters?|metres?|cm|feet|m)\b/.test(part)) return {...edit,cm:null};
    if (direction) return {...edit,delta:direction*15};
    if (/\b(?:change|adjust|alter|andere?|verandere?|anpassen|passe?)\b/.test(part)) return edit;
  }
}

export function parseRevision(text) {
  const input = checked(text);
  const changes = atmosphere(input);
  if (rainChange(input)) changes.rainEdit=true;
  const gap = stoneNames.test(input) && stoneSpacing(text);
  if (gap) changes.stoneGap = gap;
  for (const part of input.split(separator)) {
    const phrase = part.replace(/\b(?:(?:foot|(?:wooden|stone|metal|steel) )?bridge|(?:holz|stein|stahl)?brue?cke)\b/g, 'bridge');
    const width = /\b(?:widen|wider|broaden|breiter\w*|verbreiter\w*|narrow(?:er)?|schmaler\w*|verschmaler\w*|enger)\b/.exec(phrase);
    if (!width || negative.test(phrase)) continue;
    const target = phrase.replace(width[0], 'resize').replace(/\b(?:nur|only|just)\b */g, '');
    if (/\bresize (?:(?:the|my|a|die|meine|eine) )?bridge\b|\bbridge (?:(?:etwas|deutlich|viel|noch|ein wenig|a little|much|slightly) )?resize\b/.test(target))
      changes.width = /^(?:narrow|schmal|verschmal|eng)/.test(width[0]) ? 'narrower' : 'wider';
  }
  const clock=input.match(duration);
  if (noTime.test(input)) changes.seconds=0;
  else if(clock) changes.seconds=quantity(clock[1])*(clock[2].startsWith('min')?60:1);
  // Only replacement instructions can change existing pickups. Counts,
  // IDs, placement, trigger order and goal dependencies stay intact.
  const swap=input.match(/\b(?:replace|turn|change|convert|swap|verwandle|ersetze|tausche|andere)\b[^.!?]{0,48}\b(?:pickups?|collectibles?|coins?|stars?|crystals?|gems?|kristalle?|munzen?|sterne?|sammelobjekte)\b\s+(?:with|for|into|to|in|durch|gegen)\s+(?:gold(?:en)?\w* )?(coins?|stars?|crystals?|gems?|kristalle?|munzen?|sterne?)\b/);
  if (swap&&!negative.test(prefix(input,swap.index))) {
    changes.replace=/^(coin|munz)/.test(swap[1])?'coin':/^(star|stern)/.test(swap[1])?'star':'gem';
    const from=swap[0].match(/\b(pickups?|collectibles?|coins?|stars?|crystals?|gems?|kristalle?|munzen?|sterne?|sammelobjekte)\b/)[0];
    changes.from=/^(coin|munz)/.test(from)?'coin':/^(star|stern)/.test(from)?'star':/^(gem|crystal|kristall)/.test(from)?'gem':'all';
  }
  return changes;
}

const worlds = {
  island: /\b(?:\w*insel\w*|islands?|isle|coast\w*|beach|ocean|kust\w*|strand)\b/,
  forest: /\b(?:\w*wald\w*|forest\w*|woods?|woodland|jungle|dschungel)\b/,
  desert: /\b(?:wue?ste\w*|desert\w*|dunes?|duenen|dunen|sahara)\b/,
  mountain: /\b(?:berg\w*|gebirge|mountains?|alpen|alps|alpine|gipfel|summit)\b/,
};
const nouns = {
  gem: /\b(?:gems?|gemstones?|crystals?|diamonds?|kristall(?:e|en)?|edelstein(?:e|en)?|diamant(?:en)?)\b/g,
  coin: /\b(?:coins?|(?:gold)?mue?nzen?)\b/g,
  star: /\b(?:stars?|stern(?:e|en)?)\b/g,
  chest: /\b(?:(?:treasure )?chests?|(?:schatz)?truhen?)\b/g,
  pickup: /\b(?:collectibles?|pickups?|sammelobjekt(?:e|en)?|sammlerstuck(?:e|en)?|gegenstande)\b/g,
  checkpoints: /\b(?:checkpoints?|flags?|flaggen?|(?:pflicht)?kontrollpunkt(?:e|en)?|zwischenziel(?:e|en)?|speicherpunkt(?:e|en)?)\b/g,
  trees: /\b(?:(?:pine |fir )?trees?|pines|baum|bae?umen?|tannen?|kiefern?)\b/g,
  palms: /\b(?:palms?|palmtrees?|palmen?)\b/g,
  rocks: /\b(?:rocks?|stones?|boulders?|stein(?:e|en)?|fels(?:en)?)\b/g,
  enemies: /\b(?:enem(?:y|ies)|guards?|patrols?|chasers?|gegner\w*|wachen?|wae?chter\w*|verfolger\w*|feind(?:e|en)?)\b/g,
  obstacles: /\b(?:obstacles?|barriers?|hindernis(?:se|sen)?|barrieren?)\b/g,
  jumps: /\b(?:jumps?(?! (?:button|controls?|key|with space))|hurdles?|spruenge?n?|sprung|sprunge[n]?|hurden?|sprunghindernis(?:se|sen)?)\b/g,
  bridge: /\b(?:bridges?|footbridges?|(?:holz)?brue?cken?)\b/g,
  gate: /\b(?:gates?|tore?n?|gatter|schleuse)\b/g,
  lighthouse: /\b(?:lighthouses?|leuchtturm\w*)\b/g,
};
const plural = /(?:s|en|e|er)$/;
const single = /^(?:tree|stone|flagge|bridge|gate|lighthouse|obstacle|barrier|chaser|hindernis|wache|palme|tanne|kiefer|hurde|barriere|felsen|wachter|waechter|gegner|verfolger)$/;
const modifier = /^(?:required|mandatory|notwendig\w*|optional\w*|bonus|freiwillig\w*|extra|additional|more|weitere\w*|zusatzliche\w*|small|little|big|large|tall|high|low|glowing|shiny|hidden|floating|red|blue|green|yellow|purple|gold(?:en)?|silver|wooden|moving|(?:klein|gross|hoch|hoh|niedrig|rot|blau|grue?n|gelb|golden|leuchtend|versteckt|schwebend|beweglich)e[nrms]?)$/;
const singular = /^(?:a|an|ein|eine|einen|einer|einem|eines)$/;
const quantity = word => /^\d+$/.test(word) ? Number(word) : numbers.get(word);

function count(text, pattern) {
  let result;
  for (const match of text.matchAll(pattern)) {
    const before = prefix(text, match.index);
    if (pattern === nouns.jumps && /\b(?:space(?:bar)?(?: to| for)?|tap to|double)$/.test(before)) continue;
    if (negative.test(before)) return 0;
    // A reference such as "the three crystals ... the crystals" must not
    // double the objective. A later explicit count supersedes a bare noun.
    const word = before.split(' ').reverse().find(word => !modifier.test(word));
    const n = quantity(word);
    if (n !== undefined && !singular.test(word)) {
      result = /\b(?:more|additional|extra|weitere\w*|zusatzliche\w*)\b/.test(before) ? (result ?? 0) + n : n;
    } else {
      result ??= singular.test(word) || single.test(match[0]) || !plural.test(match[0]) ? 1 : 3;
    }
  }
  return result;
}

// A written quantity needs a word boundary. "play as" must not read as "a" + "s".
const numeral = '(?:\\d+|(?:' + [...numbers.keys()].join('|') + ')\\b)';
const duration = new RegExp('\\b(' + numeral + ') *(seconds?|secs?|sekunden?|sek|minuten?|mins?|s)\\b');
const otherPickup = new RegExp('\\b(?:collect\\w*|gather\\w*|pick up|sammle|sammel\\w*) (' + numeral + ') ');
const noTime = /\b(?:untimed|(?:without|no|ohne|kein\w*) (?:a |any |einen? )?(?:timer|countdown|time (?:limit|pressure)|zeit(?:limit|druck|begrenzung|messung)))\b/;
const timed = /\b(?:timed|timer|countdown|time (?:trial|limit|challenge|attack)|against (?:the )?clock|zeit(?:limit|druck|parcours|rennen|lauf|spiel|messung)|gegen die (?:zeit|uhr))\b/;
const course = /\b(?:course|race|parkour|time trial|\w*parcours|\w*rennen|zeitlauf|hindernislauf|rennstrecke|wettlauf)\b/;

function pathRequest(text) {
  const choice = /\b(?:fork(?:s|ed|ing)?|split(?:s|ting)?|branch(?:es|ing)?|bifurcat\w*|(?:weg|wege)?gabelung\w*|verzweig\w*|abzweig\w*|alternativweg\w*|shortcut|side (?:route|trail|path)|(?:harder|difficult|alternate|alternative) (?:trail|path|route)|nebenweg\w*|seitenpfad\w*|abkurzung\w*|(?:zwei|two|2|multiple|mehrere|alternative) (?:\w+ )?(?:wegen?|routen|pfaden?|strecken|routes|trails|paths|ways))\b/;
  const bridge = /\b(?:\w*brue?cken?|bridges?|footbridge)\b/;
  const fork = text.match(choice);
  if (fork && negative.test(prefix(text,fork.index))) return false;
  if (!fork && !(stoneNames.test(text) && bridge.test(text))) return;
  const direction = /\b(left|right|links|rechts|linke\w*|rechte\w*)\b/;
  let side;
  for (const clause of text.split(/[,.!?;]|\b(?:and|und|or|oder)\b/)) {
    const word = clause.match(direction)?.[1];
    if (!word || !(bridge.test(clause)||stoneNames.test(clause))) continue;
    side = /^(?:right|recht)/.test(word) === bridge.test(clause) ? 'right' : 'left';
    break;
  }
  return {side};
}

function read(text) {
  const paths = pathRequest(text);
  if (paths) text = text.replace(/\b(?:stepping|hopping|jumping) stones?\b/g, 'steps')
    .replace(/\bjump (?:across|over|on|between|along|from|the)\b/g,'cross');
  const values = atmosphere(text);
  values.paths = paths;
  const view=text.match(/\b(first person|ego(?: perspektive|perspektive)?|ich ?perspektive|third person|chase camera|verfolgerkamera|drittperson\w*)\b/);
  if(view) values.firstPerson=/^(first|ego|ich)/.test(view[0]) !== negative.test(prefix(text,view.index));
  // Also exclude explicitly unwanted themes from the provider and defaults.
  for (const [field, options] of [['world', worlds], ['mood', settings.mood]]) {
    const excluded = new Set();
    for (const [key, pattern] of Object.entries(options)) {
      const match = text.match(pattern);
      if (!match) continue;
      if (negative.test(prefix(text, match.index))) excluded.add(key);
      else if (field === 'world') values.world ??= key;
    }
    if (excluded.size) {
      const order = field === 'world' ? Object.keys(worlds) : ['day', 'night', 'sunset', 'cycle'];
      values[field] ??= order.find(key => !excluded.has(key));
    }
  }
  for (const [key, pattern] of Object.entries(nouns)) values[key] = count(text, pattern);
  if (values.pickup === undefined && values.gem === undefined && values.star === undefined && values.coin === undefined && values.chest === undefined) {
    const other = text.match(otherPickup);
    if (other) {
      values.pickup = quantity(other[1]);
      values.substitute = true;
    }
  }
  if (/\b(?:zwei|2|two) (?:islands|inseln)\b/.test(text)) values.bridge ??= 1;
  if (/\b(?:exit|ausgang|door|tur|tuer)\b[^.!?]{0,65}\b(?:open\w*|offne\w*|unlock\w*|gesperrt|locked|frei)\b|\b(?:open\w*|unlock\w*|offne\w*) (?:the |die |den )?(?:exit|ausgang|door|tur|tuer)\b/.test(text)) values.gate ??= 1;
  const clock = text.match(duration);
  if (clock) values.seconds = quantity(clock[1]) * (clock[2].startsWith('min') ? 60 : 1);
  else if (timed.test(text)) values.seconds = 60;
  if (noTime.test(text)) {
    values.clockConflict = !!clock && values.seconds > 0;
    values.seconds = 0;
  }
  values.course = course.test(text);
  return values;
}

const unsupported = [
  [/\b(?:multiplayer|online|co ?op|pvp|mehrspieler\w*|splitscreen|split screen|zwei spieler|two players)\b/, 'Mehrspieler bleibt offen. Du spielst allein.', 'Multiplayer is open. This is a single-player game.'],
  [/\b(?:fly|flying|flight|flieg\w*|flug\w*|schweb\w*|float|jetpack\w*)\b/, 'Fliegen bleibt offen. Du läufst und springst.', 'Flight is unavailable. You can run and jump.'],
  [/\b(?:swim\w*|schwimm\w*|tauch\w*|driv\w*|fahr\w*|vehicles?|boats?|boote?|autos?)\b/, 'Du legst die Strecke zu Fuss zurück.', 'The route is on foot.'],
  [/\b(?:no|without|ohne|kein\w*) (?:hud|respawn|neustart|restart|reset|zurucksetzen)\b/, 'Anzeige, Rücksetzen nach einem Sturz und Neustart bleiben aktiv.', 'The HUD, fall reset and restart stay enabled.'],
  [/\b(?:top down|side scroller|vogelperspektive|draufsicht)\b/, 'Mit V wechselst du zwischen Ich- und Verfolgeransicht.', 'Press V to switch between first person and chase camera.'],
  [/\b(?:gamepad\w*|controllers?|joysticks?|sprachsteuerung|voice control|motion controls?|vr|gyro\w*|neigung\w*)\b/, 'Sondersteuerung bleibt offen. Verwende WASD und Leertaste oder Touch.', 'Custom controls remain open. Use WASD and Space or touch.'],
  [/\b(?:shoot\w*|battle\w*|fight\w*|combat|weapons?|swords?|boss\w*|kampf\w*|kaempf\w*|schiess\w*|waffen?|schwert\w*|besieg\w*)\b/, 'Kämpfe bleiben offen. Du kannst Gegnern ausweichen.', 'Combat remains open. Avoid enemies on foot.'],
  [/\b(?:craft\w*|dialog\w*|puzzles?|ratsel\w*|raetsel\w*|inventar\w*|inventory|shops?|handel\w*|leveln|xp|wirtschaft|farm\w*)\b/, 'Eigene Rätsel, Dialoge und Gegenstandssysteme bleiben offen.', 'Custom puzzles, dialogue and item systems remain open.'],
  [/\b(?:dragons?|drachen?|einhorn\w*|unicorns?|robots?|roboter\w*|zombies?|aliens?|cats?|dogs?|katzen?|hunde?|dinosaurs?|dinosaurier|castles?|burg\w*|schloss\w*|fox(?:es)?|fuchs\w*|pirat\w*|ritter\w*|knights?|astronaut\w*|spaceships?|raumschiff\w*|npcs?|modelle?|(?:custom|unknown|missing|nonexistent|unavailable|not available) (?:asset|model)\w*|(?:unbekannt|fehlend|erfunden|fantasie)\w* (?:objekt|figur|asset)\w*)\b/, 'Das gewünschte Sondermodell fehlt. Die Figur bewegt sich zu Fuss.', 'The requested custom model is missing. The player moves on foot.'],
  [/\b(?:portal\w*|teleport\w*|moving platforms?|beweglich\w* plattform\w*|double jump|doppelsprung|wall ?run\w*|wandlauf|grappl\w*|zeitreise\w*|time travel|zauber\w*|magic\w*)\b/, 'Spezialmechanik offen. Die Route bleibt zu Fuss und mit einfachen Sprüngen spielbar.', 'Special movement remains open. Follow the route on foot with single jumps.'],
  [/\b(?:snow\w*|schnee\w*|thunder\w*|storm\w*|gewitter\w*|sturm\w*|lava\w*|volcan\w*|vulkan\w*|(?:outer |in )space|space (?:adventure|game)|weltraum|city|stadt\w*|underwater|unterwasser\w*)\b/, 'Die gewünschte Sonderumgebung ist noch offen.', 'The custom environment is still open.'],
  [/\b(?:music|musik\w*|soundtrack\w*|voiceover|sprachausgabe|leaderboard\w*|rangliste\w*|high ?score\w*)\b/, 'Eigene Musik, Sprachausgabe und Ranglisten bleiben offen.', 'Custom music, voice-over and leaderboards remain open.'],
];

export const surfaceRequest = text => !!readSurface(normalize(text));

export function parseBrief(text, hint = '') {
  const input = checked(text);
  const german = /\b(?:erstelle?|mache?|baue?|gestalte?|ich|das|der|ein\w*|und|mit|fur|auf|im|spiel\w*|insel\w*|wald\w*|brue?ck\w*|sonnenuntergang|nacht|ziel|zeit\w*|samm\w*|kristall\w*|mue?nzen?|hindernis\w*|parcours|regen|nebel|baume|leuchtturm|tor|sprung|berg\w*|wue?ste\w*)\b/.test(input);
  const say = (de, en) => german ? de : en;
  const approximated = [], open = [], questions = [];
  const local = read(input);
  const validHint = typeof hint === 'string' && hint.length <= 1200;
  if (!validHint) open.push(say('KI-Vorschlag ungültig oder länger als 1200 Zeichen. Lokal ausgewertet.',
    'AI suggestion invalid or longer than 1200 characters. Used local interpretation.'));
  const suggestion = validHint && hint.trim() ? read(normalize(hint)) : {};
  const get = key => local[key] ?? suggestion[key];

  // The general normalizer splits hyphenated words. Keep a signed
  // quantity distinguishable from a positive count for the floor contract.
  const floorText=/(?:^|\s)[−-]\d/.test(text) ?
    normalize(text.replace(/(^|\s)[−-](?=\d)/g,'$1minus ')) : input;
  const surface=surfacePlan(floorText,validHint?normalize(hint):'',{approximated,open,questions},say);
  if (surface) {
    for (const [pattern,de,en] of unsupported) {
      const match=input.match(pattern);
      if (match && !negative.test(prefix(input,match.index))) open.push(say(de,en));
    }
    const bridge=surface.required.kind==='boards';
    const lighthouse=bridge && /lighthouse|leuchtturm/.test(input);
    if (bridge && /\b(?:metal|stone|steel|stein|stahl)\w*\b/.test(input))
      open.push(say('Die Brücke verwendet Holzplanken.', 'The bridge uses wooden planks.'));
    const coast=coastPreferences(input);
    return {language:german?'de':'en',world:'island',mood:get('mood')??'day',weather:get('weather')??'clear',coast,
      surface,bridge,lighthouse,order:[],approximated,open,questions};
  }

  function limit(value, max, de, en, min = 0) {
    const n = Math.max(min, Math.min(max, value));
    if (n !== value) approximated.push(say(de + ' auf ' + n + ' begrenzt.', en + ' limited to ' + n + '.'));
    return n;
  }

  const choice = get('paths');
  const fork = choice && get('bridge')!==0 ? crossing(choice.side ?? suggestion.paths?.side) : null;
  if (choice && !fork) open.push(say('Die Weggabelung braucht eine Brücke.', 'The fork needs a bridge.'));
  if (fork && !stoneNames.test(input) && /\b(?:nebenweg\w*|seitenpfad\w*|side (?:route|trail|path)|(?:harder|difficult|alternate|alternative) (?:trail|path|route))\b/.test(input))
    approximated.push(say('Der Nebenweg führt mit zwei Sprüngen über Trittsteine.', 'The side path takes two jumps across stepping stones.'));
  const world = get('world') ?? 'island';
  const seconds = get('seconds') ? limit(get('seconds'), 600, 'Zeit in Sekunden', 'Time in seconds', 10) : 0;
  if (local.clockConflict) questions.push(say('Soll es ein Zeitlimit geben oder unbeschränkte Spielzeit?',
    'Should the game have a time limit or unlimited time?'));
  const route = local.course || suggestion.course;
  // The course follows the requested order. A checkpoint is placed once,
  // with its requested number, and must be passed before its successor.
  const sequencePattern = /\b(?:checkpoints?|kontrollpunkte?|flags?|flaggen?|reihenfolge|order)\s*(?:in (?:this |the )?order|in (?:der |dieser )?reihenfolge)?\s*[:#]?\s*(\d+(?:\s*(?:,|→|>|then|dann|und|and|\s)\s*\d+)+)/;
  const localOrder=input.match(sequencePattern);
  const reverse=/\b(?:reverse(?: order)?|backwards|absteigend|ruckwarts|umgekehrter? reihenfolge)\b/.test(input);
  const sequence = localOrder ?? (validHint && !reverse && local.checkpoints!==0
    ? normalize(hint).match(sequencePattern) : null);
  const indices=sequence?.[1].match(/\d+/g).map(Number);
  const explicitCount=/\b(?:\d+|two|three|four|five|six|zwei|drei|vier|funf|sechs) (checkpoints|kontrollpunkte|flags|flaggen)\b/.test(input);
  const inferCount=indices && !explicitCount && (local.checkpoints===undefined || localOrder);
  const checkpoints = limit(inferCount ? indices.length : get('checkpoints') ?? (fork ? 1 : route ? 3 : 0), 6, 'Checkpoints', 'Checkpoints');
  let order=Array.from({length:checkpoints},(_,i)=>i+1);
  if(indices && indices.length===checkpoints && new Set(indices).size===checkpoints && indices.every(n=>n>=1 && n<=checkpoints))
    order=indices;
  else if(localOrder)
    questions.push(say('Welche Reihenfolge? Nenne jede Kontrollpunktnummer genau einmal.', 'Which order? List each checkpoint number once.'));
  else if(reverse) order.reverse();

  // A model cannot change a requested item/count, introduce an impossible
  // dependency against an explicit exclusion, or ask its own blocking question.
  const types = ['gem', 'star', 'coin', 'chest'];
  const source = types.some(key => local[key] !== undefined) || local.pickup !== undefined ? local : suggestion;
  const sequenceText=source===local?input:validHint?normalize(hint):'';
  // Separate groups of the same shape without turning a required pickup
  // into a bonus when the provider paraphrases the request.
  const extra = {};
  if (fork) {
    const clauses=sequenceText.split(/[.!?,;]|\b(?:and|und|but|aber|plus|sowie)\b/);
    for (const shape of types) {
      if (!source[shape]) continue;
      let optional=0, required=0;
      for (const part of clauses) {
        const n=count(part,nouns[shape]);
        if (!n) continue;
        if (/\b(?:optional\w*|bonus|freiwillig\w*|nicht erforderlich|not required|off the (?:trail|path)|abseits|seitlich\w*)\b/.test(part))
          optional=Math.max(optional,n);
        else required=Math.max(required,n);
      }
      if (optional) {
        extra[shape]=optional;
        source[shape]=required;
      }
    }
  }
  const selected = types.filter(key => source[key] > 0)
    .sort((a,b)=>sequenceText.search(nouns[a])-sequenceText.search(nouns[b]));
  const item = selected[0] ?? 'gem';
  const total = selected.reduce((sum, key) => sum + source[key], 0);
  let requested = total || (Object.keys(extra).length ? 0 : source.pickup);
  if (types.some(key => source[key] === 0) && !total) requested = 0;
  if (!fork && source === suggestion && local.gate && requested === 0) requested = undefined;
  const gate = fork ? get('gate')!==0 && !!(checkpoints || requested) : !!(local.gate ?? (requested !== 0 && local.bridge !== 0 && suggestion.gate));
  if (!fork && gate && (local.bridge === 0 || requested === 0)) {
    questions.push(say('Das Tor braucht eine Brücke und Sammelobjekte. Soll ich beides verwenden oder das Tor weglassen?',
      'The gate needs a bridge and pickups. Shall I include both or leave out the gate?'));
  }
  const bridge = !!fork || gate || !!get('bridge');
  const lighthouse = !!get('lighthouse');
  const collection = /\b(?:collect\w*|gather\w*|pick up|treasure hunt|samm\w*|einsamm\w*|schatzsuche)\b/.test(input);
  const goal = /\b(?:finish|reach|ziel\w*|erreich\w*)\b/.test(input);
  const defaults = fork ? 0 : gate || collection || !(route || seconds || checkpoints || goal || lighthouse) ? 3 : 0;
  const collectibles = limit(Math.max(gate && !fork ? 1 : 0, requested ?? defaults), 12, 'Sammelobjekte', 'Pickups');
  const shapes=[];
  for(const kind of selected)
    for(let i=0;i<source[kind] && shapes.length<collectibles;i++) shapes.push(kind);
  while(shapes.length<collectibles) shapes.push(item);
  const bonus = [];
  if (fork) {
    for (const [shape,count] of Object.entries(extra)) {
      const n=limit(count,Math.min(4-bonus.length,12-shapes.length),'Bonusobjekte','Bonus pickups');
      for (let i=0;i<n;i++) {
        bonus.push(shapes.length);
        shapes.push(shape);
      }
    }
    if (gate && !checkpoints && shapes.length===bonus.length)
      questions.push(say('Was öffnet das Tor? Verwende einen Kontrollpunkt oder ein Pflichtobjekt.', 'Add a checkpoint or required pickup to unlock the gate.'));
  }
  // An explicit early task belongs on the shared approach, so choosing
  // either crossing never skips its key. Unqualified tasks follow the merge.
  const approach=[];
  if (fork) {
    const early=/\b(?:before|vor|bevor|ahead of)\b[^.!?;]{0,45}\b(?:\w*gabelung|abzweig\w*|\w*brue?cke|fork|split|bridge|crossing|cross|river|fluss|wege|paths|trails)\b/;
    const parts=sequenceText.split(/[.!?;]|\b(?:then|danach|dann|afterwards|anschliessend)\b/);
    for (const part of parts) {
      if (!early.test(part)) continue;
      for (const shape of types) {
        let needed=count(part,nouns[shape]) ?? 0;
        for(let i=0;i<shapes.length && needed>0;i++) {
          if(shapes[i]!==shape || bonus.includes(i) || approach.includes(i)) continue;
          approach.push(i);
          needed--;
        }
      }
    }
    if(approach.length>3) {
      approach.length=3;
      approximated.push(say('Drei Fundstücke vor der Gabelung, weitere danach.', 'Three pickups before the fork, the rest after it.'));
    }
  }
  const jumps = limit(get('jumps') ?? (/\b(?:parkour|jump and run|sprungparcours|hurdenlauf)\b/.test(input) ? 2 : 0), 4, 'Sprünge', 'Jumps');
  const obstacles = limit(get('obstacles') ?? (/\b(?:hindernisparcours|hindernislauf)\b/.test(input) ? 2 : 0), 4, 'Hindernisse', 'Obstacles');
  const enemies = limit(get('enemies') ?? 0, 3, 'Gegner', 'Enemies');
  const trees = limit(get('trees') ?? (world === 'forest' ? 10 : 0), 10, 'Bäume', 'Trees');
  const palms = limit(get('palms') ?? (world === 'island' ? 2 : 0), 6, 'Palmen', 'Palms');
  const rocks = limit(get('rocks') ?? 2, 6, 'Felsen', 'Rocks');

  if (/\b(?:guards?|chasers?|wache\w*|wae?chter\w*|verfolger\w*)\b/.test(input) && enemies)
    approximated.push(say('Gegner patrouillieren am Weg.', 'Enemies patrol the route.'));
  if (local.substitute || collection && requested === undefined && !/\b(?:treasure hunt|schatzsuche|sammelspiel)\b/.test(input))
    approximated.push(say('Als Sammelobjekte dienen Kristalle.', 'Crystals stand in for the requested pickups.'));
  if (gate && !local.substitute && /\b(?:buttons?|switch(?:es)?|levers?|schalter\w*|hebel\w*|knopf\w*|keys?|schlussel\w*)\b/.test(input))
    approximated.push(say('Sammelobjekte öffnen das Tor.', 'Pickups open the gate.'));
  for (const [pattern, de, en] of unsupported) {
    const match = input.match(pattern);
    if (match && !negative.test(prefix(input, match.index))) open.push(say(de, en));
  }
  if (!fork && !open.length && !get('world') && !get('mood') && !get('weather') && !route && !seconds &&
      !Object.keys(nouns).some(key => get(key) !== undefined) && !goal && !collection) {
    open.push(say('Keine konkrete Spielregel erkannt. Vorgabe ist eine Kristallsuche auf einer Insel.',
      'No specific rule recognised. Defaulting to a crystal hunt on an island.'));
  }

  return { language: german ? 'de' : 'en', world, mood: get('mood') ?? 'day', weather: get('weather') ?? 'clear',
    firstPerson:!!get('firstPerson'),...(fork && {fork,bonus,approach}),collectibles:shapes.length, item, shapes, checkpoints, order, seconds, gate, bridge, lighthouse, trees, palms, rocks,
    enemies, obstacles, jumps, approximated, open, questions };
}
