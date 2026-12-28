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
    // In a win condition the double negative makes a pickup mandatory.
    .replace(/\b(?:kein(?:en)? sieg ohne|no (?:win|victory) without|(?:cannot|can['’]t) win without)\b/g,'required')
    .replace(/\bpflicht(kristall\w*|muenze\w*|munze\w*|stern\w*|truhe\w*|sammelobjekt\w*)\b/g,'pflicht $1')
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
  light: /\b(?:lights?|licht(?:er|ern)?)\b(?! (?:rain|fog|blue|green|grey|gray|sources?|bulbs?)\b)/g,
  star: /\b(?:stars?|stern(?:e|en)?)\b/g,
  chest: /\b(?:(?:treasure )?chests?|(?:schatz)?truhen?)\b/g,
  pickup: /\b(?:pflichtobjekt(?:e|en)?|fundstuck(?:e|en)?|(?:mandatory|required|optional|bonus) items?|collectibles?|pickups?|sammelobjekt(?:e|en)?|sammlerstuck(?:e|en)?|gegenstande)\b/g,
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
const types = ['gem', 'star', 'coin', 'chest'];
const plural = /(?:s|en|e|er)$/;
const single = /^(?:tree|stone|flagge|bridge|gate|lighthouse|obstacle|barrier|chaser|hindernis|wache|palme|tanne|kiefer|hurde|barriere|felsen|wachter|waechter|gegner|verfolger)$/;
const modifier = /^(?:required|mandatory|pflicht|gefordert\w*|erforderlich\w*|notwendig\w*|optional\w*|bonus|freiwillig\w*|gleich\w*|identisch\w*|identical|matching|extra|additional|more|weitere\w*|zusatzliche\w*|small|little|big|large|tall|high|low|glowing|shiny|hidden|floating|red|blue|green|yellow|purple|gold(?:en)?|silver|wooden|moving|(?:klein|gross|hoch|hoh|niedrig|rot|blau|grue?n|gelb|golden|leuchtend|versteckt|schwebend|beweglich)e[nrms]?)$/;
const singular = /^(?:a|an|ein|eine|einen|einer|einem|eines)$/;
const quantity = word => /^\d+$/.test(word) ? Number(word) : numbers.get(word);

function count(text, pattern) {
  let result;
  for (const match of text.matchAll(pattern)) {
    const before = prefix(text, match.index);
    // Lights are usually scenery. Count them only as a search or pickup objective.
    if (pattern === nouns.light && !/\b(?:finde?n?|suche?|sammle?|sammel\w*|collect\w*|gather\w*|pick up|look for)(?: \w+){0,4}$/.test(before)) continue;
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
// Keep the role with its noun phrase. Group by role as well as shape so
// that two mentions may be a requirement and a bonus, or a single reminder.
const bonusWord=/\b(?:optional\w*|bonus|freiwillig\w*|nicht erforderlich|not required)\b/;
const requiredWord=/\b(?:required|mandatory|pflicht|gefordert\w*|erforderlich\w*|notwendig\w*)\b/;
const alternatives=new RegExp('\\b'+numeral+' (?:or|oder|bis|to) '+numeral+'\\b');
const subset=new RegExp('^(?:(?:nur|only|davon|including) )?('+numeral+') (?:(?:of them|davon) )?(?:is |are |ist |sind |as |als )?(?:a |ein )?'+
  '(optional\\w*|bonus|freiwillig\\w*|required|mandatory|pflicht|erforderlich\\w*)$');
// A breakdown specifies roles within the total, never extra copies.
function breakdown(parts,start,total) {
  let required,bonus;
  for(const part of parts.slice(start,start+2)) {
    const match=part.match(subset);
    if(!match) break;
    const n=quantity(match[1]);
    if(bonusWord.test(match[2])) bonus=n;
    else required=n;
  }
  if(required==null && bonus==null) return;
  required??=total-bonus;
  bonus??=total-required;
  return {required,bonus,unclear:required<0 || bonus<0 || required+bonus!==total};
}
const role='(?:required|mandatory|pflicht|optional\\w*|freiwillig\\w*|bonus)';
const totalWord=/\b(?:insgesamt|gesamt|in total|total of|in all)\b/;
const sharesNoun=new RegExp('\\b('+numeral+' '+role+') (?:and|und) ('+numeral+' '+role+' ([a-z]+))\\b','g');

function pickupGroups(text,values,fork=false,namedGroup=false) {
  const required={}, extra={}, beside=new Set();
  const parts=text.replace(sharesNoun,'$1 $3, $2')
    .replace(/(\d)[.,](?=\d)/g,'$1decimal')
    .replace(/\b(?:the|der|die|das) (?:second|zweite|other|andere) (?:is|ist) (optional\w*|bonus|freiwillig\w*)\b/g,'one $1')
    .split(/[.!?,;()]|\b(?:and|und|but|aber|plus|sowie)\b/).map(part=>part.trim()).filter(Boolean);
  let unclear=false;
  for(const shape of [...pickupTypes,'pickup']) {
    if(values[shape]===undefined) continue;
    // Generic words can refer to the same named objects.
    if(shape==='pickup' && types.some(k=>values[k])) {
      if(values.pickup===0 && /\b(?:no|without|ohne|kein\w*) (?:collectibles|pickups|fundstucke|sammelobjekte)\b/.test(text)) unclear=true;
      continue;
    }
    const key=shape==='pickup'?'gem':shape;
    let needed=0, bonus=0, mandatory=false, excluded=false, declaredTotal;
    for(const [i,part] of parts.entries()) {
      // A named member is not another pickup. Keep its noun in the
      // surrounding text so its role cannot leak into the next bonus.
      const n=count(namedGroup && shape==='gem'?part.replace(memberNames,' '):part,nouns[shape]);
      if(n==null) continue;
      // A statement about non-substitution is not another object request.
      if(/\b(?:ersetz\w*|replace\w*|substitut\w*)\b/.test(part) &&
          (negative.test(part) || /\b(?:cannot|can['’]t|weder)\b/.test(part))) continue;
      if(/\b(?:no (?:win|victory) with|kein sieg (?:bei|mit))\b/.test(part)) continue;
      if(!n) {excluded=true;continue;}
      const side=fork && /\b(?:off the (?:trail|path)|abseits|seitlich\w*)\b/.test(part);
      const explicit=requiredWord.test(part.replace(/\b(?:not required|nicht erforderlich)\b/g,''));
      const must=explicit || /\b(?:must|muss|samm\w*|einsamm\w*|collect|pick up)\b/.test(part);
      const optional=bonusWord.test(part);
      const next=parts[i+1];
      const split=breakdown(parts,i+1,n);
      const before=prefix(part,part.search(nouns[shape]));
      const prior=parts[i-1] || '';
      const strayRole=/(?:^| )(?:required|mandatory|pflicht|optional|bonus)$/.test(prior)
        && !types.some(k=>prior.search(nouns[k])>=0);
      if (alternatives.test(part) || (explicit && optional) ||
          (strayRole && (optional && requiredWord.test(prior) || explicit && bonusWord.test(prior))) ||
          /\b(?:or|oder|minus|several|some|einige|mehrere|either|\d+decimal\d+)\b/.test(before)) unclear=true;
      // "A star. The star is optional." describes one object twice.
      const reminder=/^(?:the|der|die|das|dieser?|dieses) /.test(part);
      const additional=/\b(?:another|more|weitere\w*|additional|zusatzliche\w*)\b/.test(before);
      if(reminder && (needed || bonus) && !additional) {
        if((optional && mandatory) || (explicit && bonus)) unclear=true;
        if(optional && !bonus) {bonus=needed;needed=0;}
        mandatory ||= explicit;
        continue;
      }
      if(next && /^(?:one|ein\w*) (?:more|weiter\w*) (?:as |als )?(?:a |ein )?(?:bonus|optional)$/.test(next)) {
        if (optional) unclear=true;
        bonus++;
      }
      mandatory ||= explicit;
      if(!fork && totalWord.test(part) && !optional && !explicit) {
        if(declaredTotal!=null && declaredTotal!==n) unclear=true;
        declaredTotal=n;
        if(!split) continue;
      }
      if(split) {
        if(split.unclear || (explicit && split.bonus) || (optional && split.required)) unclear=true;
        needed=Math.max(needed,split.required);
        bonus=Math.max(bonus,split.bonus);
      } else {
        const isBonus=optional || side && !must;
        const previous=isBonus ? bonus : needed;
        const amount=before.split(' ').reverse().find(word=>!modifier.test(word));
        if(previous && previous!==n && !additional && quantity(amount)!=null) unclear=true;
        const total=additional ? previous+n : Math.max(previous,n);
        if(isBonus) bonus=total;
        else needed=total;
      }
      if(side && needed && !optional) beside.add(key);
    }
    if(declaredTotal!=null) {
      if(!needed) needed=declaredTotal-bonus;
      else if(!bonus) bonus=declaredTotal-needed;
      if(needed<0 || bonus<0 || needed+bonus!==declaredTotal) unclear=true;
    }
    if(excluded && (needed || bonus)) unclear=true;
    if(!needed && !bonus && values.substitute) needed=values[shape];
    required[key]=needed;
    if(bonus) extra[key]=bonus;
  }
  return {required,extra,beside,unclear};
}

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

const pickupTypes = ['gem','star','coin','chest','light'];
const dockReturn = /\b(?:(?:return|(?:go|head|run|walk) back) to (?:the |a |your )?(?:pier|dock|jetty)|(?:zurue?ck (?:zum|an den) (?:holz|anlege)?steg|(?:zum|an den) (?:holz|anlege)?steg zurue?ck))\b/;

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
  if (values.pickup === undefined && pickupTypes.every(key => values[key] === undefined)) {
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

// Short replies are scoped to one unresolved field. They are never appended
// to a prompt or interpreted as a new command by a provider.
const amountChoice=new RegExp('\\b('+numeral+') (?:or|oder) ('+numeral+') (?:(?:'+role+'|gefordert\\w*) )?([a-z]+)\\b','g');
const percentToken=/\b(\d+)\s*(?:%|percent\b|per cent\b|prozent\b)/g;
function shapeOf(word) {
  return types.find(key=>word.search(nouns[key])===0);
}

// Track the source spans of claims about the *same* property. The editor
// keeps the literal prompt. Only the local rule parser sees resolved spans.
const correction=/\b(?:korrektur|korrigiere|stattdessen|richtigerweise|correction|corrected|actually|instead(?! of))\b/;
const rateClaim=new RegExp('\\b(\\d+(?:[.,]\\d+)?|'+numeral+')\\s*(?:%|percent\\b|per cent\\b|prozent\\b)','g');
const residue=/\b(?:bleib\w*|verbleib\w*|restflache|remain\w*|left)\b/;
const afterJumps=new RegExp('\\b(?:nach|after) ('+numeral+') (?:sprungen|jumps?)\\b');
const landingClaim=new RegExp('\\b('+numeral+') (?:safe |sichere[nr]? |successful |erfolgreiche[nr]? )?(?:landungen|landings?|sprunge|jumps?)\\b','g');

// “Three instead of two crystals” names the replacement first. Keep that
// direction explicit before collecting source spans, including percentage units.
const instead=new RegExp('\\b('+numeral+') *(%|prozent|percent)? (?:statt|instead of) '+numeral+' *(%|prozent|percent)?(?= |[.!?,;]|$)','g');
const reverseInstead=new RegExp('\\b(?:statt|instead of) '+numeral+' *(?:%|prozent|percent)? (?:jetzt|nun|use|now) ('+numeral+')\\b','g');
const repeatedJump=/\b(?:lande\w*|land|spring\w*|jump) (?:sicher |safely )?(\d+|[a-z]+)(?: ?mal| times)\b/g;
const itemName=types.map(k=>nouns[k].source).join('|');
const freeChoice=new RegExp('\\b'+numeral+' (?:von|of|out of) '+numeral+' (?:'+itemName+')');
const quotaText=new RegExp('\\b(?:beliebig\\w* |any )?('+numeral+') (?:von|of|out of) (?:den |the )?('+numeral+') '+nouns.gem.source,'g');
const quotaRef=new RegExp('\\b(?:sammle|sammel\\w*|collect|gather|pick up) (?:beliebig\\w* |any )?('+numeral+') (?:davon|of them)\\b','g');
const crystalCount=new RegExp('\\b('+numeral+') (?:gleich\\w* |golden\\w* )?'+nouns.gem.source,'g');
const fixedCrystal=/\b(?:pflicht kristall\w*|(?:kristall\w*|crystals?|gems?) (?:[a-h1-8] )?(?:ist |sind |is |are )?(?:pflicht\w*|erforderlich\w*|required|mandatory|muss|must)|(?:erste\w*|zweite\w*|dritte\w*|bestimmt\w*|first|second|third|required|mandatory) (?:kristall\w*|crystals?|gems?))\b/;
const namedMember=/\b(?:(?:darunter|inklusive|einschliesslich|zwingend|unbedingt|pflicht ist|including|must collect) (?:d\w+ |the )?(?:kristall\w*|crystal|gem)|(?:erste\w*|zweite\w*|dritte\w*|first|second|third|davon) (?:ist|sind|is|are) (?:pflicht|fest|freiwillig|optional|required)|davon (?:pflicht|freiwillig|optional)|fest vorgegeben)\b/;

// A named pair of alternatives is a different contract from "any two".
// Keep the other island clauses untouched when asking which slot is fixed.
const crystalSlot=/\b(?:kristall|crystal|gem) ([a-h])\b/;
const memberNames=new RegExp(crystalSlot,'g');
const gemAmount=new RegExp('\\b'+numeral+' (?:(?:'+role+'|gleich\\w*|golden\\w*) )?'+nouns.gem.source);
const mustPick=/\b(?:muss(?:t|en)?|must)\b/;
const pickupVerb=/\b(?:sammeln|einsammeln|holen|finden|collect|pick up|gather)\b/;
const canSkip=/\b(?:auslassen|skip|omit)\b/;
const cannotOmit=/\b(?:darf nicht fehlen|must not be missing)\b/;
const forbiddenPick=/\b(?:verboten|forbidden|(?:darf(?:st)?|durfen|durft)\b[^.!?,;]*\bnicht|(?:must|may|can) not|cannot)\b/;
const eitherSlot=/\b(?:[a-h]) (?:oder|or) (?:(?:kristall|crystal|gem) )?[a-h]\b/;
const mixedSlots=/\b(?:kristall|crystal|gem) ([abc])(?: ist pflicht| is required)?(?:,? (?:und|and|plus|sowie)|[.;,]) (?:sammle |collect )?(?:zusatzlich |also |another )?(?:(?:ein(?:en|er)? |one |1 )?(?:beliebig\w* |any )?(?:von |aus |of |from )?|either )(?:(?:kristall|crystal|gem) )?([abc]) (?:oder|or) (?:(?:kristall|crystal|gem) )?([abc])\b/;
function namedRule(slot,de) {
  return (de?'kristall ':'crystal ')+slot+(de?' und ':' and ')+[...'abc'].filter(k=>k!==slot).join(de?' oder ':' or ');
}

// Read both sides of a quota. Keep coordinated names in the same claim
// so "must collect B and C" can never silently bind only the first slot.
function crystalRoles(text,quotas) {
  const roles=[];
  const breaks=[...text.matchAll(/[.!?,;]|\b(?:und|and|aber|but)\b/g),...quotas]
    .sort((a,b)=>a.index-b.index);
  let start=0,paired=false;
  for(const part of [...breaks,{index:text.length,0:''}]) {
    const end=part.index,phrase=text.slice(start,end);
    if(/^(und|and)$/.test(part[0]) && /\b(?:kristall|crystal|gem) [a-h] $/.test(phrase) &&
        /^ (?:(?:den |the )?(?:kristall|crystal|gem) )?[a-h]\b/.test(text.slice(end+part[0].length))) {
      paired=true;
      continue;
    }
    const slots=[...phrase.matchAll(memberNames)];
    const alternative=eitherSlot.test(phrase);
    const required=cannotOmit.test(phrase);
    const forbidden=slots.length && !required && forbiddenPick.test(phrase);
    const denied=!forbidden && !required && (negative.test(phrase) || bonusWord.test(phrase) || canSkip.test(phrase));
    const obligation=slots.length && mustPick.test(phrase);
    const known=fixedCrystal.test(phrase) || namedMember.test(phrase) ||
      slots.length && (required || (obligation || /\b(?:unbedingt|zwingend)\b/.test(phrase)) && pickupVerb.test(phrase));
    if(known || slots.length) {
      const slot=slots.length===1 && !paired && !alternative && !forbidden && (known || denied) ? slots[0][1] : undefined;
      roles.push({start,end,slot,denied,forbidden,multiple:paired || slots.length>1 && !alternative});
    }
    start=end+part[0].length;
    paired=false;
  }
  return roles;
}

// Bind the quota to a crystal group, never to the sum of all collectibles.
// Corrections replace only the disputed words in the local parsing copy.
function crystalRequest(text,current,de,prior) {
  const say=(a,b)=>de?a:b;
  const direct=[...text.matchAll(quotaText)];
  const references=[...text.matchAll(quotaRef)];
  const all=[...direct,...references];
  const counts=[...text.matchAll(crystalCount)];
  const total=quantity(direct[0]?.[2] ?? counts[0]?.[1]) ?? current;
  const pending=(key,label,hint,resolve,summary)=>({ask:{key,label,hint,resolve:reply=>{
    if(reply.length>70 || /[-−]\s*\d/.test(reply)) return;
    return resolve(normalize(reply).replace(/[.!]$/,''));
  },summary}});
  function chooseSlot(slots,cleared) {
    const letters=slots.map(s=>s.toUpperCase());
    const label=say('Welcher Kristall ist Pflicht, ','Which crystal is required, ')+letters.join(say(' oder ',' or '))+'?';
    const question=pending('membership',label,letters.join(' / '),reply=>{
      if(slots.includes(reply)) return cleared+'. '+namedRule(reply,de);
    },s=>s.match(mixedSlots)[1].toUpperCase());
    question.ask.context=say('Du brauchst weiterhin zwei von drei Kristallen.','You still need two of the three crystals.');
    return question;
  }
  // A disputed slot on an established group differs from the alternatives
  // in "A and either B or C". Keep unrelated clauses for the next check.
  if(prior?.needed===2 && prior.total===3 && current===3 && !all.length && !counts.length) {
    const disputed=text.match(/\b(?:kristall|crystal|gem) ([abc]) (?:oder|or) (?:(?:kristall|crystal|gem) )?([abc]) (?:ist pflicht|is required|is mandatory)\b/);
    if(disputed && disputed[1]!==disputed[2] && !negative.test(prefix(text,disputed.index))) {
      const rest=text.replace(disputed[0],' ');
      if(!crystalSlot.test(rest) && !fixedCrystal.test(rest) && !eitherSlot.test(rest))
        return chooseSlot(disputed.slice(1),rest);
    }
  }
  if(crystalSlot.test(text) && eitherSlot.test(text) && (!all.length || mixedSlots.test(text))) {
    const m=text.match(mixedSlots);
    const rest=m && text.replace(m[0],'');
    const conflict=counts.some(c=>quantity(c[1])!==3) || all.length;
    if(!conflict && m && new Set(m.slice(1)).size===3 && !fixedCrystal.test(rest) &&
        !crystalSlot.test(rest) && !eitherSlot.test(rest) && !negative.test(prefix(text,m.index)))
      return {total:3,needed:2,fixed:m[1].toUpperCase()};
    // Replace only the disputed role phrases. Multiple conflicting mentions
    // must not re-open the same question after an explicit answer.
    const uncertain=/\b(?:kristall|crystal|gem) [a-h] (?:und|and|plus) (?:[a-z]+ ){0,6}[a-h] (?:oder|or) (?:(?:kristall|crystal|gem) )?[a-h]\b/;
    const named=/\b(?:kristall|crystal|gem) [a-h] (?:ist pflicht|is required|is mandatory)\b/;
    const clauses=new RegExp([mixedSlots,uncertain,named].map(re=>re.source).join('|'),'g');
    const cleared=text.replace(clauses,' ');
    if(conflict || eitherSlot.test(cleared) || crystalSlot.test(cleared) || negative.test(text))
      return {error:say('Bitte eine Pflicht und zwei Alternativen unter A, B und C angeben.',
        'Choose one required crystal and two alternatives among A, B and C.')};
    return pending('membership',say('Welcher Kristall ist Pflicht? Einer der beiden anderen genügt zusätzlich.',
      'Which crystal is required? Collect either of the other two as well.'),'A / B / C',
      reply=>/^[abc]$/.test(reply)?cleared+'. '+namedRule(reply,de):undefined,
      s=>s.match(mixedSlots)[1].toUpperCase());
  }
  // A role-only edit refers to the saved group. Never infer a replacement
  // inventory from the singular noun in “crystal B is required”.
  const inherited=!all.length && current!=null && (crystalSlot.test(text) ||
    prior && !gemAmount.test(text) && (fixedCrystal.test(text) || namedMember.test(text)));
  if(inherited && (!prior || prior.total!==current || current!==total))
    return {error:say('Bitte erst die Kristallgruppe und Sammelmenge klären. Die Insel bleibt erhalten.',
      'Check the crystal group and target count first. Your island is unchanged.')};
  if(!inherited && (!all.length || !direct.length && !counts.length && !current)) return;
  const needed=inherited ? prior.needed : quantity(all[0][1]);
  if(total<1 || total>8) return {error:say('Bitte 1–8 Kristalle platzieren.','Place 1–8 crystals.')};
  const spans=all.map(m=>{
    const pos=m.index+m[0].search(new RegExp('\\b'+m[1]+'\\b'));
    const sign=text.slice(0,pos).match(/(?:\bminus |\b\d+[.,])$/);
    return {start:sign?sign.index:pos,end:pos+m[1].length,invalid:!!sign};
  }).sort((a,b)=>a.start-b.start);
  if(spans.some(s=>s.invalid) || all.some(m=>quantity(m[1])!==needed) || needed<1 || needed>total) {
    const label=say('Wie viele der '+total+' Kristalle sammeln?', 'How many of the '+total+' crystals?');
    return pending('quota',label,'1–'+total,reply=>{
      const n=quantity(reply.match(/^(\w+)(?: (?:kristalle?|crystals?|gems?))?$/)?.[1]);
      if(n>=1 && n<=total) return replaceClaims(text,spans,n);
    },s=>s.slice(spans[0].start).match(/^\d+/)[0]+say(' von ',' of ')+total);
  }
  const any=all.some(m=>/\b(?:beliebig\w*|any)\b/.test(m[0]));
  const fixed=crystalRoles(text,all);
  const duty=fixed.find(m=>!m.denied);
  if(duty) {
    if(fixed.some(({start,end})=>start===end ||
        /[%]|\b(?:sprung\w*|landung\w*|jumps?|landings?|stern\w*|stars?|coins?|munzen?)\b/.test(text.slice(start,end))))
      return {error:say('Bitte die feste Kristallvorgabe getrennt von den anderen Regeln angeben.',
        'Describe the fixed crystal separately from the other rules.')};
    const mixed=total===3 && needed===2;
    // "Two of three" states a count. Only "any two" promises unrestricted choice.
    const slot=duty.slot;
    if(mixed && slot && 'abc'.includes(slot) && !any && fixed.every(m=>m.denied?m.slot!==slot:m.slot===slot))
      return {needed,total,fixed:slot.toUpperCase()};
    // Two separate, conflicting assignments on an existing 2-of-3 island
    // leave the quota intact. Resolve just the disputed slots, not the group.
    if(inherited && mixed && fixed.every(m=>m.slot && 'abc'.includes(m.slot) && !m.denied)) {
      return chooseSlot([...new Set(fixed.map(m=>m.slot))],replaceClaims(text,fixed,' '));
    }
    const reason=fixed.some(m=>m.forbidden) ? say('Sammelverbot ungeklärt. ','Collection ban unresolved. ') :
      fixed.some(m=>m.multiple) ? say('Zwei feste Rollen sind hier nicht möglich. ','Two fixed roles are unavailable here. ') : '';
    const label=reason+(mixed ? say('Freie Wahl, alle oder ein Pflichtkristall plus einer der übrigen?',
      'Free choice, all, or one required crystal plus either other one?') :
      say('Freie Wahl ohne feste Pflicht oder alle Kristalle?', 'Free choice without fixed items or all crystals?'));
    return pending('membership',label,say('frei / alle','any / all')+(mixed?' / A / B / C':''),reply=>{
      const cleared=replaceClaims(text,fixed,' ')+(inherited ?
        '. '+needed+(de?' von ':' of ')+total+(de?' kristallen':' crystals') : '');
      if(mixed && /^[abc]$/.test(reply))
        return cleared.replace(quotaText,namedRule(reply,de)).replace(quotaRef,namedRule(reply,de));
      const free=/^(?:frei|freie wahl|beliebig|any|free)$/.test(reply);
      if(!free && !/^(?:alle|all)$/.test(reply)) return;
      if(free && prior?.fixed && !any) {
        const choice=(de?'beliebige ':'any ')+needed+(de?' von ':' of ')+total+(de?' kristallen':' crystals');
        return cleared.replace(quotaText,choice).replace(quotaRef,choice);
      }
      const mandatory=total+(de?' Pflichtkristalle':' required crystals');
      return free?cleared:cleared.replace(quotaText,mandatory).replace(quotaRef,mandatory);
    },s=>s.match(mixedSlots)?.[1].toUpperCase() || (s.match(quotaText)||s.match(quotaRef)?say('Freie Wahl','Free choice'):say('Alle','All')));
  }
  // Repeating the same count is not a request to drop the saved role.
  if(prior?.fixed && prior.total===total && prior.needed===needed && !any &&
      !fixed.some(m=>m.slot?.toUpperCase()===prior.fixed)) return prior;
  return {needed,total};
}

const shortCorrection=new RegExp('\\b('+numeral+' (?:(?:'+role+') )?(?:'+itemName+')(?: (?:ist|sind|are|is) '+role+')?)[.,;] (?:korrektur|correction):? ('+numeral+')(?=[.!?,;]|$)','g');
function islandText(text) {
  return text.replace(instead,(_,n,unit,oldUnit)=>'korrektur '+n+(unit||oldUnit?' %':''))
    .replace(reverseInstead,'korrektur $1')
    .replace(/\b(?:korrektur|correction):? korrektur /g,'korrektur ')
    // A bare correction is local to the immediately preceding counted noun.
    .replace(shortCorrection,(_,phrase,n)=>'korrektur '+n+phrase.slice(phrase.indexOf(' ')))
    .replace(repeatedJump,(all,n)=>quantity(n)==null?all:quantity(n)+' landings')
    .replace(/\bsammle davon (\w+) beliebige\b/g,'sammle beliebige $1 davon')
    .replace(/\bdavon (?:sind|ist) /g,'davon ');
}

function replaceClaims(text,spans,value) {
  let result='',offset=0;
  for(const {start,end} of spans) {
    result+=text.slice(offset,start)+value;
    offset=end;
  }
  return result+text.slice(offset);
}

function islandClaims(text) {
  const fields=new Map(), changes=[], remaining=[];
  function claim(key,name,start,token,context,choice) {
    const value=quantity(token) ?? Number(token.replace(',','.'));
    if(!Number.isFinite(value)) return;
    if(!fields.has(key)) fields.set(key,{key,name,spans:[],choices:new Set()});
    const field=fields.get(key);
    // A correction supersedes earlier values of this field only. A later
    // independent assertion must still agree with the correction.
    const previous=field.spans.at(-1);
    // In “instead of two gems use three gems”, the first number is the
    // old value. Do not carry the marker into a later sentence or option.
    const replaces=previous && /\b(?:statt|instead of) $/.test(text.slice(0,previous.start)) &&
      !/[.!?;]|\b(?:or|oder)\b/.test(text.slice(previous.end,start));
    if(replaces || previous && correction.test(context.slice(previous.end-start))) field.choices.clear();
    field.choices.add(value);
    if(choice) field.choices.add(quantity(choice[2]));
    const length=choice ? choice[0].match(/^\S+ (?:or|oder) \S+/)[0].length : token.length;
    field.spans.push({start,end:start+length,value:choice?null:value});
  }
  // Keep nouns and role qualifiers scoped to their own clause. Additions
  // and breakdowns such as “three, one optional” use pickupGroups below.
  for(const m of text.matchAll(/[^.!?,;()]+/g)) {
    let offset=0;
    for(const part of m[0].split(/\b(?:and|und|but|aber|plus|sowie)\b/)) {
      const local=m[0].indexOf(part,offset);
      const start=m.index+local;
      offset=local+part.length;
      if(!part || /\b(?:another|more|additional|extra|weitere\w*|zusatzliche\w*|davon|of them|minus)\b/.test(part) ||
         negative.test(part)) continue;
      if(/\b(?:or|oder)\b/.test(part)) {
        for(const m of part.matchAll(amountChoice)) {
          const shape=shapeOf(m[3]);
          if(shape) claim((bonusWord.test(part)?'bonus:':'')+shape,m[3],start+m.index,m[1],part.slice(0,m.index),m);
        }
        continue;
      }
      for(const shape of types) {
        for(const noun of part.matchAll(nouns[shape])) {
          const before=part.slice(0,noun.index).trimEnd();
          const token=before.split(' ').reverse().find(w=>!modifier.test(w));
          if(quantity(token)==null || singular.test(token) && !requiredWord.test(part) && !bonusWord.test(part)) continue;
          const bonus=bonusWord.test(part);
          const total=!bonus && !requiredWord.test(part) &&
            (totalWord.test(part) || /^[.,;] *davon\b/.test(text.slice(start+part.length,start+part.length+16)));
          const pos=(' '+before+' ').lastIndexOf(' '+token+' ');
          const key=(bonus?'bonus:':total?'total:':'')+shape;
          claim(key,noun[0],start+pos,token,before.slice(0,pos));
        }
      }
      if(!(afterJumps.test(part) && residue.test(part))) {
        for(const landing of part.matchAll(landingClaim))
          claim('landings','',start+landing.index,landing[1],part.slice(0,landing.index));
      }
    }
  }
  for(const rate of text.matchAll(rateClaim)) {
    const before=text.slice(Math.max(0,rate.index-100),rate.index).split(/[.!?;,]|\b(?:und|and)\b/).pop();
    const end=rate.index+rate[0].length;
    const after=text.slice(end,end+100).split(/[.!?;,]|\b(?:und|and)\b/)[0];
    const clause=before+' '+after;
    // A remaining fraction is not the loss rate. Nor is a lighting setting.
    const rest=residue.test(clause) &&
      !/\b(?:schrumpf\w*|verlier\w*|verlust|shrink\w*|lose\w*|loss)\b/.test(clause);
    const setting=/\b(?:helligkeit|lautstarke|brightness|volume|deckkraft|licht|light)(?: (?:auf|at|to|steigt um|sinkt um|increases by|decreases by))? $/.test(before) ||
      /^ (?:mehr |more )?(?:helligkeit|lautstarke|brightness|volume|deckkraft|licht|light|heller|brighter)\b/.test(after);
    if(rest || setting) {
      if(rest) {
        // “After three jumps 51.2% remains” measures an intermediate area.
        // It does not change the number of landings needed for victory.
        const at=before.match(afterJumps);
        const step=at?quantity(at[1]):/\b(?:pro sprung|jedem sprung|each jump|per jump)\b/.test(clause)?1:null;
        if(at) changes.push({start:rate.index-before.length+at.index,end:rate.index-before.length+at.index+at[0].length,value:''});
        remaining.push({value:quantity(rate[1])??Number(rate[1].replace(',','.')),step});
      }
      changes.push({start:rate.index,end,value:''});
      continue;
    }
    const alternative=before.match(/\b(\d+) (?:oder|or) $/);
    if(alternative) claim('percent','',rate.index-alternative[0].length,alternative[1],before.slice(0,alternative.index));
    claim('percent','',rate.index,rate[1],before);
  }
  const open=[];
  for(const {key,name,spans,choices} of fields.values()) {
    if(choices.size>1) open.push({key,name,spans,choices:[...choices]});
    else for(const span of spans) {
      const [value]=choices;
      if(span.value!==value) changes.push({...span,value});
    }
  }
  // Pin down object quantities and landing count before testing space.
  open.sort((a,b)=>Number(a.key==='percent')-Number(b.key==='percent'));
  for(const {start,end,value} of changes.sort((a,b)=>b.start-a.start))
    text=text.slice(0,start)+value+text.slice(end);
  return {text,open,remaining,rates:fields.get('percent')?.spans};
}

// Only a whole, bounded count edit can bypass the general command parser.
const countEdit=new RegExp('^(?:(?:bitte|please) )?(?:(?:nur|only|just) )?('+numeral+') (?:'+role+' )?([a-z]+)$');
const setCount=new RegExp('^(?:andere|setze|set|change) (?:nur |only )?(?:(?:die )?anzahl (?:der |an )?|(?:the )?(?:number of )?)([a-z]+) (?:count )?(?:auf|to) ('+numeral+')$');
function countPhrase(text) {
  const s=text.replace(/[.!]$/,'').trim();
  const change=s.match(setCount);
  if(change && shapeOf(change[1])) return change[2]+' '+change[1];
  const count=s.match(countEdit);
  if(count && shapeOf(count[2]) && !singular.test(count[1])) return s;
}

export function islandChange(text,existing=false) {
  if(/[-−]\s*\d/.test(text)) return;
  const s=normalize(text).replace(/[.!]$/,'').trim().replace(/^(?:korrektur|correction):? /,'');
  if(existing && crystalSlot.test(s) && !readSurface(s) &&
      (fixedCrystal.test(s) || requiredWord.test(s) || mustPick.test(s) || cannotOmit.test(s) || canSkip.test(s) || forbiddenPick.test(s) || bonusWord.test(s))) return 'goals';
  if(existing && !readSurface(s) && (s.search(quotaText)>=0 || islandText(s).search(quotaRef)>=0 || crystalSlot.test(s) && eitherSlot.test(s))) return 'goals';
  const range=[...s.matchAll(amountChoice)];
  if((range.length===1 && range[0][0]===s && shapeOf(range[0][3])) || countPhrase(s)) return 'quantity';
  // A brief about pickups and landing conditions on the current island is an
  // edit. An explicit new world or a separate design stays on the normal path.
  if(existing && readSurface(s)?.kind==='shrink' &&
      (types.some(k=>s.search(nouns[k])!==-1) || correction.test(s) || [...s.matchAll(rateClaim)].length>1) &&
      !/\b(?:neu\w*|new|create|build|erstelle?|baue?|replace|ersetze?|design)\b/.test(s)) return 'goals';
  // A single change to the loss rate must not recreate a default island.
  const loss=s.match(/^(.*?)\b\d+\s*(?:%|prozent|percent)(?: (?:pro sprung|bei jedem sprung|per jump|on each jump))?$/);
  if(!loss) return;
  const verb=loss[1].trim().replace(/^(?:bitte |please )/,'');
  if(!verb || /^(?:(?:andere|setze|change|set) )?(?:nur |only )?(?:den |die |the )?(?:flachenverlust|schrumpfung|area loss|shrinkage|shrink|schrumpfe)(?: auf| to| um| by)?$/.test(verb) ||
      /^(?:(?:die |meine )?insel schrumpft(?: bei jedem sprung| pro sprung)? um|shrink (?:the |my )?island by|(?:the )?island shrinks by)$/.test(verb))
    return 'percent';
}

// Keep a reference to the exact phrase, so e.g. "two or three" affects
// only its noun and a percentage can never change the landing count.
export function islandQuestion(plan,text) {
  if(!plan.questions.length || plan.surface?.required.kind!=='shrink') return;
  if(plan.surface.ask) return plan.surface.ask;
  const conflict=plan.surface.conflict;
  const key=conflict?.key ?? plan.surface.question;
  if(!key || !conflict && plan.questions.length!==1) return;
  const s=islandText(normalize(text)),de=plan.language==='de',percent=key==='percent',landings=key==='landings';
  const join=de?' oder ':' or ';
  let spans=conflict?.spans,pair=conflict?.choices,word=conflict?.name,bonus=key.startsWith('bonus:');
  if(!conflict && percent) {
    spans=islandClaims(s).rates;
    if(!spans?.length) return;
  } else if(!conflict) {
    const matches=[...s.matchAll(amountChoice)];
    // A standalone quantity edit on an existing island has no floor brief.
    if(matches.length!==1 || !shapeOf(matches[0][3])) return;
    const [part]=matches;
    word=part[3];
    bonus=bonusWord.test(part[0]);
    pair=[quantity(part[1]),quantity(part[2])];
    spans=[{start:part.index,end:part.index+part[0].match(/^\S+ (?:or|oder) \S+/)[0].length}];
  }
  const shape=word && shapeOf(word);
  const noun=percent?'%':landings?(de?'Landungen':'landings'):
    (de?word[0].toUpperCase()+word.slice(1):word)+(bonus?' (Bonus)':key.startsWith('total:')?(de?' insgesamt':' total'):'');
  const label=percent ? (pair?pair.join(join)+(de?' % pro Sprung?':'% per jump?'):
    (de?'Flächenverlust pro Sprung (%)':'Ground lost per jump (%)')) : pair.join(join)+' '+noun+'?';
  const hint=pair?pair.join(join):(de?'z. B. 20 %':'e.g. 20%');
  function resolve(answer) {
    if(answer.length>100 || /[-−]\s*\d/.test(answer)) return;
    const reply=normalize(answer).replace(/[.!]$/,'').trim()
      .replace(/^(?:bitte |please )/,'').replace(/ (?:bitte|please)$/,'');
    const parsed=percent ? reply.match(/^(\d+|[a-z]+)\s*(?:%|percent|prozent)?$/) : reply.match(/^(\w+)(?: ([a-z]+))?$/);
    if(!parsed || parsed[2] && (landings ? !/^(?:landungen|landings?)$/.test(parsed[2]) : shapeOf(parsed[2])!==shape)) return;
    const n=quantity(parsed[1]);
    if(!Number.isInteger(n) || n<1 || n>(percent?90:landings?12:8) || pair && !pair.includes(n)) return;
    return replaceClaims(s,spans,n);
  }
  const summary=corrected=>corrected.slice(spans[0].start).match(/^\d+/)[0]+' '+noun;
  return {label,hint,key:conflict?.key || (shape ? (bonus?'bonus:':'')+shape : key),summary,resolve};
}

// Inherit roles and counts from the project, never from the previous sentence.
// An optional-only mention supplies a zero required count in pickupGroups.
// Do not let it erase the existing required objects of the same shape.
function islandGroups(definitions,change) {
  const groups={required:{},extra:{},unclear:change?.unclear};
  for(const item of definitions.filter(o=>o.type==='collectible')) {
    const group=item.optional?groups.extra:groups.required, shape=item.shape||'gem';
    group[shape]=(group[shape]||0)+1;
  }
  if(change) {
    for(const [shape,n] of Object.entries(change.required)) {
      if(n || !change.extra[shape]) groups.required[shape]=n;
    }
    Object.assign(groups.extra,change.extra);
  }
  return groups;
}

export function reviseIsland(text,kind,state,de) {
  const {surface,definitions}=state;
  if(surface?.kind!=='shrink') throw Error('Open the shrinking island again.');
  if(kind==='goals') return parseBrief(text,'',state);
  const plan={world:'island',language:de?'de':'en',order:[],approximated:[],open:[],questions:[]};
  const say=(a,b)=>de?a:b;
  const rule={...surface};
  const input=normalize(text).replace(/^(?:korrektur|correction):? /,'');
  let change;
  if(kind==='quantity') {
    const phrase=countPhrase(input) || input;
    change=pickupGroups(phrase,read(phrase));
    if(rule.choice && change.required.gem) {
      if(fixedCrystal.test(phrase)) delete rule.choice;
      else rule.choice={...rule.choice,total:change.required.gem};
    }
    if(!Object.keys(change.required).length) throw Error(say('Menge unklar.','Unclear amount.'));
  } else {
    const percent=[...input.matchAll(percentToken)];
    if(kind!=='percent' || percent.length!==1) throw Error(say('Flächenverlust unklar.','Unclear area loss.'));
    rule.value=Number(percent[0][1]);
  }
  plan.surface=surfacePlan('','',plan,say,islandGroups(definitions,change),null,rule);
  plan.surface.revision=kind;
  return plan;
}

export function parseBrief(text, hint = '', currentIsland) {
  const input = checked(text);
  const german = /\b(?:lichter|steg|erstelle?|mache?|baue?|gestalte?|ich|das|der|ein\w*|und|mit|fur|auf|im|spiel\w*|insel\w*|wald\w*|brue?ck\w*|sonnenuntergang|nacht|ziel|zeit\w*|samm\w*|kristall\w*|mue?nzen?|hindernis\w*|parcours|regen|nebel|baume|leuchtturm|tor|sprung|berg\w*|wue?ste\w*)\b/.test(input);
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
  let floorText=/(?:^|\s)[−-]\d/.test(text) ?
    normalize(text.replace(/(^|\s)[−-](?=\d)/g,'$1minus ')) : input;
  const hintText=validHint?normalize(hint):'';
  const island=readSurface(floorText)?.kind==='shrink' || currentIsland?.surface.kind==='shrink';
  const existing=currentIsland && (islandGroups(currentIsland.definitions).required.gem ?? 0);
  const quota=island && crystalRequest(islandText(floorText),existing,german,currentIsland?.surface.choice);
  if(quota?.ask || quota?.error) {
    const surface={required:{kind:'shrink'},candidate:null,history:[],ask:quota.ask};
    questions.push(quota.error || quota.ask.context || quota.ask.label+' '+quota.ask.hint);
    return {language:german?'de':'en',world:'island',surface,order:[],questions,approximated,open};
  }
  const claims=island ? islandClaims(islandText(floorText)) : null;
  if(claims?.open.length) {
    // A disputed rule has no playable candidate. Re-parse the entire
    // corrected brief, including placement and optional roles, on every reply.
    const surface={required:{kind:'shrink'},candidate:null,history:[],conflict:claims.open[0]};
    for(const {key,name,choices} of claims.open) {
      const values=choices.join(' / ');
      if(key==='percent') questions.push(say('Offen · Bitte einen Flächenverlust pro Sprung wählen','Open · Choose one rate of area loss per jump')+' ('+values+' %).');
      else if(key==='landings') questions.push(say('Offen · Sichere Landungen','Open · Safe landings')+' ('+values+').');
      else questions.push((key.startsWith('total:')?say('Offen · Gesamtzahl','Open · Total count'):
        key.startsWith('bonus:')?say('Offen · Bonus','Open · Bonus'):say('Offen · Pflichtmenge','Open · Required count'))+
        ' ('+values+' '+(german?name[0].toUpperCase()+name.slice(1):name)+'). '+say('Maximal 8 insgesamt.','Use up to 8 in total.'));
    }
    return {language:german?'de':'en',world:'island',surface,order:[],questions,approximated,open};
  }
  if(claims) floorText=claims.text;
  const changes=pickupGroups(floorText,local,false,!!quota);
  if(quota) changes.required.gem=quota.total;
  let revision;
  if(currentIsland) {
    const requested=readSurface(floorText) || ((quota || fixedCrystal.test(floorText)) && currentIsland.surface);
    if(requested?.kind!=='shrink') throw Error(say('Inselregel unklar.','Unclear island rule.'));
    revision={...currentIsland.surface,value:requested.value??currentIsland.surface.value,
      count:requested.count??currentIsland.surface.count};
    if(!quota && !gemAmount.test(floorText) && existing) delete changes.required.gem;
    else if(!quota && fixedCrystal.test(floorText)) delete revision.choice;
  }
  if(quota) revision={...(revision || readSurface(floorText)),choice:quota};
  if(revision?.choice && changes.required.gem && !quota)
    revision.choice={...revision.choice,total:changes.required.gem};
  const surface=surfacePlan(floorText,hintText,{approximated,open,questions},say,
    currentIsland?islandGroups(currentIsland.definitions,changes):changes,pickupGroups(hintText,suggestion),revision);
  if (surface) {
    if(currentIsland) surface.revision='goals';
    if(claims && !quota && freeChoice.test(floorText)) {
      surface.candidate=null;
      questions.push(say('Offen · Freie Auswahl gilt nur für Kristalle. Andere Objekte bitte als Pflicht oder Bonus angeben.',
        'Open · Free choice only applies to crystals. Mark other items as required or bonus.'));
    }
    if(claims?.remaining.length && !questions.length) {
      const {value,count}=surface.required;
      for(const rest of claims.remaining) {
        const actual=100*(1-value/100)**(rest.step??count);
        if(rest.step>count || Math.abs(actual-rest.value)>.005) {
          surface.candidate=null;
          questions.push(say('Offen · Die angegebene Restfläche passt nicht zum Flächenverlust.','Open · The remaining area does not match the loss rate.'));
          break;
        }
      }
    }
    for (const [pattern,de,en] of unsupported) {
      const match=input.match(pattern);
      if (match && !negative.test(prefix(input,match.index))) open.push(say(de,en));
    }
    if (local.paths)
      questions.push(say('Offen · Gabelung und beweglicher Boden brauchen getrennte Spiele.',
        'Open · Use separate games for a fork and a changing floor.'));
    if (surface.required.pickups && local.substitute && !quota)
      approximated.push(say('Ein Kristall ersetzt das beschriebene Sammelobjekt.', 'A crystal stands in for the requested pickup.'));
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
  const source = pickupTypes.some(key => local[key] !== undefined) || local.pickup !== undefined ? local : suggestion;
  const sequenceText=source===local?input:validHint?normalize(hint):'';
  const {extra,beside,required,unclear}=fork ? pickupGroups(sequenceText,source,true) : {extra:{},beside:new Set()};
  if (fork) {
    if (unclear && source===local) questions.push(say('Offen · Wie viele Fundstücke sind Pflicht und wie viele Bonus?',
      'Open · How many pickups are required and how many are bonuses?'));
    Object.assign(source,required);
  }
  const selected = pickupTypes.filter(key => source[key] > 0)
    .sort((a,b)=>sequenceText.search(nouns[a])-sequenceText.search(nouns[b]));
  const item = selected[0] ?? 'gem';
  const total = selected.reduce((sum, key) => sum + source[key], 0);
  let requested = total || (Object.keys(extra).length ? 0 : source.pickup);
  if (pickupTypes.some(key => source[key] === 0) && !total) requested = 0;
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
      for (const shape of pickupTypes) {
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
  const home = input.match(dockReturn);
  const wantsDock = home && !negative.test(prefix(input,home.index));
  const returnDock = wantsDock && !bridge && !lighthouse && !checkpoints && !jumps && !obstacles && !enemies &&
    collectibles > 0 && collectibles <= 5;
  if (wantsDock && !returnDock)
    open.push(say('Rückkehr zum Steg nur bei einer einfachen Suche mit 1–5 Fundstücken. Das Ziel liegt am Wegende.',
      'Returning to the dock needs a simple hunt with 1–5 pickups. The finish is at the end of the trail.'));
  if (shapes.includes('light'))
    approximated.push(say('Goldene Sterne markieren die Lichter.', 'Gold stars mark the lights.'));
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
    ...(returnDock && {returnDock:true}), firstPerson:!!get('firstPerson'),...(fork && {fork,bonus,approach}),...(beside.size && {beside:[...beside]}),collectibles:shapes.length, item, shapes, checkpoints, order, seconds, gate, bridge, lighthouse, trees, palms, rocks,
    enemies, obstacles, jumps, approximated, open, questions };
}
