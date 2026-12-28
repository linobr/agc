// The request is the contract. A planner may propose a different implementation,
// but it cannot certify the result or provide executable logic.
const shrink = /\b(?:shrink\w*|smaller|shrunk|lose[st]?|reduc\w*|decreas\w*|(?:less|weniger) (?:usable |begehbare )?(?:ground|area|surface|flache|boden)|schrumpf\w*|kleiner\w*|verkleiner\w*|verlier\w*|reduzier\w*)\b/;
const jumps = /\b(?:jumps?|jumping|leaps?|landings?|landung(?:en)?|land(?:e|en)?(?= (?:sicher |safely )?\d+)|take ?offs?|sprung|sprunge[n]?|spruenge[n]?|absprung|absprunge|spring\w*|hupf\w*)\b/;
const breakage = /\b(?:collaps\w*|break\w*|fall\w* (?:away|down|apart|behind|into)|vanish\w*|disappear\w*|einsturz\w*|sturz\w*|wegbrech\w*|brich\w*|zerbr\w*|verschwind\w*|einbrech\w*)\b/;
const boards = /\b(?:planks?|boards?|timbers?|[a-z]*(?:planken?|brett|brettern?|bohlen?))\b/;
const words=new Map();
for (const line of ['one two three four five six seven eight nine ten eleven twelve',
  'ein zwei drei vier funf sechs sieben acht neun zehn elf zwolf'])
  line.split(' ').forEach((word,i)=>words.set(word,i+1));
for(const [n,list] of [[15,['fifteen','funfzehn']],[20,['twenty','zwanzig']],[30,['thirty','dreissig']]])
  for(const word of list) words.set(word,n);
const number = value => value.replace(/\b(\w+)mal\b/g,(all,n)=>words.has(n)?n+' mal':all)
  .replace(/\b[a-z]+\b/g,word=>words.get(word)??word);

// Search within the noun phrase, keeping inflected adjectives and material
// names open-ended. Don't borrow a number across a clause, unit or prop.
const boundary=/^(?:and|or|with|for|of|on|by|the|a|an|at|over|across|under|to|from|near|between|beside|along|per|each|are|is|whose|their|und|oder|von|aus|bis|mit|fur|die|dem|den|der|des|dessen|deren|auf|neben|uber|unter|an|am|pro|je|jede[nmr]?|stehen|sind|ist)$/;
const otherUnit=/^(?:laternen?|lampen?|lichter|pfosten|m|cm|meters?|metres?|feet|seconds?|sekunden|lanterns?|lamps?|posts?|lights?|torches)$/;
const indefinite=/^(?:few|some|several|einige|mehrere|paar|viele|keine|no|hundred|thousand|[a-z]*(?:hundert|tausend|unddreissig|vierzig|funfzig|sechzig|siebzig|achtzig|neunzig)|forty|fifty|sixty|seventy|eighty|ninety)$/;
const quantities=new Map(words);
for(const line of ['thirteen fourteen fifteen sixteen seventeen eighteen nineteen',
  'dreizehn vierzehn funfzehn sechzehn siebzehn achtzehn neunzehn'])
  line.split(' ').forEach((w,i)=>quantities.set(w,13+i));
for (const [w,n] of [['null',0],['zero',0],['fuenf',5],['zwoelf',12],['fuenfzehn',15],['dozen',12],['dutzend',12]])
  quantities.set(w,n);
const quantity=w=>/^\d+(?:[.,]\d+)?$/.test(w)?Number(w.replace(',','.')):quantities.get(w);
function plankCount(text) {
  const tokens=text.replace(/\btwenty (one|two|three|four|five|six|seven|eight|nine)\b/g,(_,w)=>20+words.get(w))
    .replace(/\b(ein|zwei|drei|vier|funf|fuenf|sechs|sieben|acht|neun)undzwanzig\b/g,(_,w)=>20+quantities.get(w))
    .match(/\d+(?:[.,]\d+)?|[a-z]+|[^\s]/g) || [];
  const counts=new Set();
  let unclear=false;
  for(let i=0;i<tokens.length;i++) {
    if(!boards.test(tokens[i])) continue;
    let j=i-1;
    while(j>=0 && quantity(tokens[j])==null && !indefinite.test(tokens[j])) {
      const word=tokens[j];
      // “aged and weathered” is one description, “eight and ten” is not.
      if(j<i-1 && /^(?:,|und|and)$/.test(word) && /^[a-z]+$/.test(tokens[j-1])) {j--;continue;}
      if(!/^[a-z]+$/.test(word) || boundary.test(word) || otherUnit.test(word) || boards.test(word)) break;
      j--;
    }
    if(indefinite.test(tokens[j])) unclear=true;
    const label=tokens[i+1]==='count'?i+2:i+1;
    if((tokens[label]===':' || tokens[label]==='=') && quantity(tokens[label+1])!=null) {
      if(quantity(tokens[j])!=null) counts.add(quantity(tokens[j]));
      j=label+1;
    }
    const n=quantity(tokens[j]);
    if(n==null) continue;
    counts.add(n);
    const join=/^(?:or|oder|bis|to|and|und|,)$/.test(tokens[j-1]);
    const other=quantity(tokens[j-(join?2:1)]);
    if(other!=null) counts.add(other);
    const end=Math.max(j,i);
    if(/^(?:or|oder|bis|to)$/.test(tokens[end+1]) && quantity(tokens[end+2])!=null &&
        !otherUnit.test(tokens[end+3])) counts.add(quantity(tokens[end+2]));
    if(/^(?:minus|mindestens|hochstens|least|most|about|around|ungefahr|etwa|circa|ca|than|als)$/.test(tokens[j-1]))
      unclear=true;
  }
  if(unclear || counts.size>1) return {count:null,unclear:true};
  return {count:counts.size?[...counts][0]:null};
}

export function readSurface(text) {
  const s=number(text);
  if(shrink.test(s) && jumps.test(s) && /\b(?:island\w*|land|ground|floor|surface|platform|area|\w*insel\w*|boden|flache|plattform)\b/.test(s)) {
    const percent=s.match(/(\d+(?:[.,]\d+)?)\s*(?:percent|per cent|prozent|%)/);
    const count=s.match(/\b(\d+)\s+(?:(?:safe|successful|more|sichere[nr]?|erfolgreiche[nr]?) )?(?:jumps?|landings?|leaps?|spru?nge?n?|landungen)\b/) ||
      s.match(/\b(?:jump|land|spring\w*|lande\w*|hupf\w*)\s+(?:(?:safely|sicher)\s+)?(\d+)\s*(?:times|mal)\b/);
    return {kind:'shrink', value:percent && Number(percent[1].replace(',','.')), count:count && Number(count[1])};
  }
  if(boards.test(s) && breakage.test(s)) {
    return {kind:'boards',value:1,...plankCount(text)};
  }
}

export function crystalSummary(choice,de=false) {
  if (!choice.fixed) return de?'Beliebige '+choice.needed+' von '+choice.total+' Kristallen':
    'Any '+choice.needed+' of '+choice.total+' crystals';
  const other=[...'ABC'].filter(k=>k!==choice.fixed);
  return (de?'Pflicht · Kristall ':'Required · Crystal ')+choice.fixed+
    (de?' + Wahl · ':' + Choice · ')+other.join(de?' oder ':' or ');
}
export function pickupSummary(items,de=false,choice) {
  const names=de ? {gem:'Kristall',star:'Stern',coin:'Münze',chest:'Truhe'} :
    {gem:'Crystal',star:'Star',coin:'Coin',chest:'Chest'};
  const summary=[];
  for(const optional of [false,true]) {
    const amounts=new Map();
    for(const item of items) if(!!item.optional===optional) {
      const shape=item.shape || 'gem';
      amounts.set(shape,(amounts.get(shape)||0)+1);
    }
    if(!optional && choice) {
      summary.push(crystalSummary(choice,de));
      amounts.delete('gem');
    }
    const labels=[...amounts].map(([key,n])=>(n>1?n+' × ':'')+names[key]);
    if(labels.length) summary.push(optional ? 'Bonus ◯ '+labels.join(', ') :
      labels.join(', ')+(de?' erforderlich':' required'));
  }
  return summary.join(' · ');
}

// All pickups must fit at once, with a clear route from the centre on
// the smallest disc. Opposite pairs make the first four touch-friendly.
const directions=[[1,0],[-1,0],[0,-1],[0,1],[1,-1],[-1,1],[-1,-1],[1,1]];
export function pickupPositions(rule,allSlots=false) {
  const count=rule.pickups?.length || 0;
  const r=radiusAt(rule,rule.count);
  const distance=count===1 ? Math.min(2,r*.62) : Math.min(2.5,r*.68);
  return directions.slice(0,allSlots?directions.length:count).map(([x,z])=>{
    const k=distance/Math.hypot(x,z);
    return [x*k,z*k];
  });
}
function listPickups(groups) {
  if (!groups || groups.unclear) return;
  const items=[];
  for (const optional of [false,true]) {
    for (const [shape,n] of Object.entries(optional?groups.extra:groups.required)) {
      if (!Number.isInteger(n) || n<0 || n>directions.length-items.length) return;
      for(let i=0;i<n;i++) items.push({shape,optional});
    }
  }
  return items;
}

export function surfacePlan(text, hint, issues, say, pickup, proposed, revision) {
  const original=revision ?? readSurface(text), idea=readSurface(hint);
  let question;
  const rule=original || idea;
  if(!rule) return;
  const island=rule.kind==='shrink';
  const matching=idea?.kind===rule.kind ? idea : null;
  if(island && rule.choice?.fixed && rule.choice.total!==3) {
    issues.questions.push(say('Für die Wahl mit Pflichtkristall sind A, B und C nötig. Welche Regel soll gelten?',
      'This mixed goal needs A, B and C. Which rule should apply?'));
    return {required:rule,candidate:null,history:[]};
  }
  if(island && rule.choice && rule.choice.needed>rule.choice.total) {
    issues.questions.push(say('Die neue Gruppe ist kleiner als die geforderte Menge. Bitte beide Zahlen angeben.',
      'The new group is smaller than the target. Specify both numbers.'));
    return {required:rule,candidate:null,history:[]};
  }
  // Even a brief that relies on a suggestion for the collapse mechanic
  // can name an explicit number of boards. Keep that contract independent.
  const requested=!island && !original ? plankCount(text) : rule;
  const count=island ? rule.count ?? matching?.count ?? 3 : requested.count ?? 12;
  const value=rule.value ?? matching?.value ?? 20;
  const required={kind:rule.kind,value,count};
  if(island && rule.choice) required.choice=rule.choice;
  if (/\b(?:never|not|without|nicht|ohne|kein\w*)\b[^.!?]{0,35}\b(?:shrink|collapse|break|schrumpf\w*|einsturz\w*)/.test(text) ||
      original?.kind==='shrink' && boards.test(text) && breakage.test(text) ||
      /\b(?:schrumpf\w*|collaps\w*|shrink\w*|einsturz\w*|sturzt)\b[^.!?]{0,12}\b(?:nicht|never)\b/.test(text))
    issues.questions.push(say('Offen · Welche Bodenregel soll gelten?', 'Open · Which floor rule should apply?'));
  // With pickups the spacing check below explains the stricter minimum.
  // Ask only once so a single new percentage can resolve even a tiny disc.
  const items=listPickups(pickup);
  const checkSpacing=items?.length && !pickup?.unclear;
  if (island && (!Number.isInteger(value) || value<1 || value>90 || count<1 || count>12 ||
      !checkSpacing && !pickup?.unclear && 100*(1-value/100)**count<1-1e-9))
    issues.questions.push(say('Offen · 1–12 Sprünge, 1–90 ganze Prozent und mindestens 1 m² Restfläche nötig.',
      'Open · Use 1–12 jumps, a whole 1–90 percent and at least 1 m² left.'));
  if (!island && (requested.unclear || !Number.isInteger(count) || count<6 || count>30)) {
    issues.questions.push(say('Offen · Wie viele Planken soll der Steg haben? Bitte eine ganze Zahl von 6 bis 30 angeben.',
      'Open · How many planks should the bridge have? Specify one whole number from 6 to 30.'));
    return {required:{...required,count:requested.count},candidate:null,history:[]};
  }
  if (!island && requested.count==null)
    issues.approximated.push(say('Keine Plankenzahl angegeben. Vorgabe 12 Planken.', 'No plank count specified. Default is 12 planks.'));
  if (island && /\b(?:seconds?|sekunden?|minutes?|minuten?|radius|diameter|durchmesser|after (?:each |every )?landing|bei jeder landung|nach jeder landung|lighthouse|leuchtturm)\b/.test(text))
    issues.questions.push(say('Offen · Nur Flächenverlust beim Absprung und sichere Landungen prüfbar.', 'Open · Only area loss on takeoff and safe landings can be verified.'));
  if (!island && /\b(?:seconds?|sekunden?|on contact|beim betreten|countdown|step on|as i land|minute[n]?|after a delay)\b/.test(text))
    issues.questions.push(say('Offen · Einsturz beim Verlassen, andere Auslöser sind ungeprüft.', 'Open · Only collapse on departure is verified.'));
  // A negated optional goal must not block an otherwise complete brief.
  // Scope negation to that noun phrase, never the next clause.
  const positive=text.replace(/\b(?:keine?\w*|ohne|no|without)(?: (?:extra|weitere\w*|zusatzlich\w*|additional|any|a|eine\w*))? (?:sammel\w+|collectibles?|collecting|collection (?:quest|task)|pickups?|gegner|enemies|checkpoints?|kontrollpunkte?)\b/g,'');
  if (!items || items.length || /\b(?:collect\w*|gather\w*|pick up|samm\w*|einsamm\w*)\b/.test(positive)) {
    if (!island)
      issues.questions.push(say('Offen · Sammelziele auf einstürzenden Planken sind nicht geprüft.',
        'Open · Pickups on collapsing planks are not verified.'));
    else if (pickup?.unclear || !items?.length) {
      question='quantity';
      issues.questions.push(pickup?.unclear && radiusAt(required,count)<1.2 ?
        say('Offen · Wähle zuerst die Anzahl. Danach prüfe ich, ob nach '+count+' Landungen mit je '+value+' % Flächenverlust noch Platz für alle Fundstücke bleibt.',
          'Open · Choose the amount first. I’ll check that all pickups fit after '+count+' landings at '+value+'% ground loss per jump.') :
        say('Offen · Wie viele Kristalle, Sterne, Münzen oder Truhen sind Pflicht und wie viele Bonus? Maximal 8 insgesamt.',
          'Open · How many crystals, stars, coins or chests are required and how many are bonuses? Use up to 8 in total.'));
    } else {
      const positions=pickupPositions({...required,pickups:items});
      // Leave two separate contact widths, including the player's radius.
      if (radiusAt(required,count)<1.2 || positions.some(([x,z],i)=>positions.slice(0,i)
        .some(([u,v])=>Math.max(Math.abs(x-u),Math.abs(z-v))<1.2))) {
        question='percent';
        const area=Number((100*(1-value/100)**count).toFixed(2));
        issues.questions.push(say(
          'Offen · Zu wenig Restfläche für '+items.length+' getrennte Fundstücke. Bei '+value+' % pro Sprung bleiben nach '+count+' Sprüngen '+area+' m². Wähle weniger Flächenverlust oder weniger Fundstücke.',
          'Open · Not enough final ground for '+items.length+' separate pickups. Losing '+value+'% per jump leaves '+area+' m² after '+count+' jumps. Reduce area loss or the number of pickups.'));
      } else required.pickups=items;
    }
  }
  if (/\b(?:double jump|doppelsprung|checkpoints?|kontrollpunkt\w*|gegner|enem\w*|guards?|wach\w*|gate|tor|portal)\b/.test(positive))
    issues.questions.push(say('Offen · Zusatzregeln wie Kontrollpunkte, Gegner oder Tore sind mit der Bodenregel nicht geprüft.',
      'Open · Extra rules such as checkpoints, enemies or gates are not verified with this floor rule.'));
  if(!original) issues.approximated.push(say('Bodenregel aus dem Vorschlag übernommen.','Floor mechanic inferred from the proposal.'));
  if(island && (rule.count==null || rule.value==null))
    issues.approximated.push(say('Vorgabe für fehlende Angaben','Defaults for missing details')+' · '+value+'% · '+count+' jumps');
  // An omitted mechanism is represented by a static surface. Test it first.
  const candidate=hint ? {kind:rule.kind,value:matching?.value ?? 0,
    count:matching?.count ?? count} : {...required};
  // The quota belongs to the user's contract. A proposal may supply the
  // pickups, but cannot silently replace "any two" with "all three".
  if(required.choice) candidate.choice=required.choice;
  if (hint && required.pickups) candidate.pickups=listPickups(proposed) || [];
  if (!Number.isInteger(candidate.value) || candidate.value<0 || candidate.value>90) candidate.value=0;
  if (!Number.isInteger(candidate.count) || candidate.count<(island?1:6) || candidate.count>(island?12:30)) candidate.count=count;
  if (island && 100*(1-candidate.value/100)**candidate.count<1-1e-9) candidate.value=0;
  // A count from a weak proposal must not make the first repair invalid.
  if (island && 100*(1-value/100)**candidate.count<1-1e-9) candidate.count=count;
  return {required,candidate,history:[],...(question && {question})};
}

// As with earlier terrain recipes, only a validated, versioned name can
// regenerate a local project. No scripts, arbitrary paths or model IDs.
// Bind A/B/C to the original local IDs. Names, coordinates and list order
// remain editable. A later replacement must never inherit a deleted role.
const memberId=/^[a-zA-Z0-9-]{1,64}$/;
export function surfaceName({kind,value,count,choice,members}) {
  const group=choice?'-pick-'+choice.needed+'-of-'+choice.total:'';
  const slots=choice?.fixed?'-must-'+choice.fixed+'_'+members.join('_'):'';
  const name='agc-v6-'+kind+'-'+value+'-'+count+group+slots+'.glb';
  if(slots && !surfaceFrom(name)) throw Error('Cannot bind the three crystal IDs. Keep this project and review its items.');
  return name;
}
export function surfaceFrom(name) {
  const match=/^agc-v6-(shrink|boards)-(\d{1,2})-(\d{1,2})(?:-pick-([1-8])-of-([1-8])(?:-must-([ABC])_([a-zA-Z0-9_-]{5,194}))?)?\.glb$/.exec(name);
  if (!match) return;
  const kind=match[1], value=Number(match[2]), count=Number(match[3]);
  if (kind==='shrink' ? count<1 || count>12 || value>90 || 100*(1-value/100)**count<1-1e-9 :
      count<6 || count>30 || value>1) return;
  if(match[4]) {
    const needed=Number(match[4]),total=Number(match[5]);
    if(kind!=='shrink' || needed>total) return;
    if(match[6]) {
      const members=match[7].split('_');
      if(total!==3 || needed!==2 || members.length!==3 || new Set(members).size!==3 ||
          !members.every(id=>memberId.test(id))) return;
      return {kind,value,count,choice:{needed,total,fixed:match[6]},members};
    }
    return {kind,value,count,choice:{needed,total}};
  }
  return {kind,value,count};
}

export const segments=32;
export function radiusAt(rule, index) {
  const area=100*(1-rule.value/100)**index;
  return Math.sqrt(2*area/(segments*Math.sin(2*Math.PI/segments)));
}
export const boardLength=.85;
export const boardName=i=>'Breakaway plank '+(i+1);

export function drawSurface(rule, triangle) {
  if (rule.kind==='boards') {
    const a=[-3,0,-2], b=[3,0,-2], c=[3,0,3], d=[-3,0,3];
    triangle(a,d,b,0x61b484,1);
    triangle(b,d,c,0x61b484,.96);
    return;
  }
  const vertex=(r,i)=>[r*Math.cos(i*Math.PI*2/segments),0,r*Math.sin(i*Math.PI*2/segments)];
  // Inner fan first. Each complete outer band occupies 2 * segments faces.
  for(let j=rule.value ? rule.count : 0;j>=0;j--) {
    const r=radiusAt(rule,j), inner=j===rule.count || !rule.value?0:radiusAt(rule,j+1);
    const tint=!inner ? 0x83cc64 : [0xfc764a,0xfab343,0xffda62,0xaed85e][j%4];
    for(let i=0;i<segments;i++) {
      const a=vertex(r,i), b=vertex(r,i+1), c=vertex(inner,i), d=vertex(inner,i+1);
      triangle(a,c,b,tint,i%2?.96:1);
      if(inner) triangle(c,d,b,tint,i%2?.92:.98);
    }
  }
}
