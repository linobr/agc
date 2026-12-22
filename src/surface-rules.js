// The request is the contract. A planner may propose a different implementation,
// but it cannot certify the result or provide executable logic.
const shrink = /\b(?:shrink\w*|smaller|shrunk|lose[st]?|reduc\w*|decreas\w*|schrumpf\w*|kleiner\w*|verkleiner\w*|verlier\w*|reduzier\w*)\b/;
const jumps = /\b(?:jumps?|jumping|leaps?|take ?offs?|sprung|sprunge[n]?|spruenge[n]?|absprung|absprunge|spring\w*|hupf\w*)\b/;
const breakage = /\b(?:collaps\w*|break\w*|fall\w* (?:away|down|apart|behind|into)|vanish\w*|disappear\w*|einsturz\w*|sturz\w*|wegbrech\w*|brich\w*|zerbr\w*|verschwind\w*|einbrech\w*)\b/;
const boards = /\b(?:planks?|boards?|timbers?|planke[n]?|brett\w*|bohle[n]?)\b/;
const words=new Map();
for (const line of ['one two three four five six seven eight nine ten eleven twelve',
  'ein zwei drei vier funf sechs sieben acht neun zehn elf zwolf'])
  line.split(' ').forEach((word,i)=>words.set(word,i+1));
for(const [n,list] of [[15,['fifteen','funfzehn']],[20,['twenty','zwanzig']],[30,['thirty','dreissig']]])
  for(const word of list) words.set(word,n);
const number = value => value.replace(/\b(\w+)mal\b/g,(all,n)=>words.has(n)?n+' mal':all)
  .replace(/\b[a-z]+\b/g,word=>words.get(word)??word);

export function readSurface(text) {
  const s=number(text);
  if(shrink.test(s) && jumps.test(s) && /\b(?:island\w*|land|ground|floor|surface|platform|area|\w*insel\w*|boden|flache|plattform)\b/.test(s)) {
    const percent=s.match(/(\d+(?:[.,]\d+)?)\s*(?:percent|per cent|prozent|%)/);
    const count=s.match(/\b(\d+)\s+(?:(?:safe|successful|more|sichere[nr]?|erfolgreiche[nr]?) )?(?:jumps?|landings?|leaps?|spru?nge?n?|landungen)\b/) ||
      s.match(/\b(?:jump|land|spring\w*|hupf\w*)\s+(\d+)\s*(?:times|mal)\b/);
    return {kind:'shrink', value:percent && Number(percent[1].replace(',','.')), count:count && Number(count[1])};
  }
  if(boards.test(s) && breakage.test(s)) {
    const count=s.match(/\b(\d+) (?:wooden |holz)?(?:planks?|boards?|planken|bretter)\b/);
    return {kind:'boards',value:1,count:count && Number(count[1])};
  }
}

export function surfacePlan(text, hint, issues, say) {
  const original=readSurface(text), idea=readSurface(hint);
  const rule=original || idea;
  if(!rule) return;
  const island=rule.kind==='shrink';
  const matching=idea?.kind===rule.kind ? idea : null;
  const count=rule.count ?? matching?.count ?? (island?3:12);
  const value=rule.value ?? matching?.value ?? 20;
  const required={kind:rule.kind,value,count};
  if (/\b(?:never|not|without|nicht|ohne|kein\w*)\b[^.!?]{0,35}\b(?:shrink|collapse|break|schrumpf\w*|einsturz\w*)/.test(text) ||
      original?.kind==='shrink' && boards.test(text) && breakage.test(text) ||
      /\b(?:schrumpf\w*|collaps\w*|shrink\w*|einsturz\w*|sturzt)\b[^.!?]{0,12}\b(?:nicht|never)\b/.test(text))
    issues.questions.push(say('Offen · Welche Bodenregel soll gelten?', 'Open · Which floor rule should apply?'));
  if (island && (!Number.isInteger(value) || value<1 || value>90 || count<1 || count>12 || 100*(1-value/100)**count<1-1e-9))
    issues.questions.push(say('Offen · 1–12 Sprünge, 1–90 ganze Prozent und mindestens 1 m² Restfläche nötig.',
      'Open · Use 1–12 jumps, a whole 1–90 percent and at least 1 m² left.'));
  if (!island && (count<6 || count>30))
    issues.questions.push(say('Offen · 6–30 Planken für die Rücksprungprüfung nötig.', 'Open · Use 6–30 boards for the jump-back test.'));
  if (island && /\b(?:seconds?|sekunden?|minutes?|minuten?|radius|diameter|durchmesser|after (?:each |every )?landing|bei jeder landung|nach jeder landung|lighthouse|leuchtturm)\b/.test(text))
    issues.questions.push(say('Offen · Nur Flächenverlust beim Absprung und sichere Landungen prüfbar.', 'Open · Only area loss on takeoff and safe landings can be verified.'));
  if (!island && /\b(?:seconds?|sekunden?|on contact|beim betreten|countdown|step on|as i land|minute[n]?|after a delay)\b/.test(text))
    issues.questions.push(say('Offen · Einsturz beim Verlassen, andere Auslöser sind ungeprüft.', 'Open · Only collapse on departure is verified.'));
  // A negated optional goal must not block an otherwise complete brief.
  // Scope negation to that noun phrase, never the next clause.
  const positive=text.replace(/\b(?:keine?\w*|ohne|no|without)(?: (?:extra|weitere\w*|zusatzlich\w*|additional|any|a|eine\w*))? (?:sammel\w+|collectibles?|collection (?:quest|task)|pickups?|gegner|enemies|checkpoints?|kontrollpunkte?)\b/g,'');
  if (/\b(?:double jump|doppelsprung|collect\w*|samm\w*|checkpoints?|kontrollpunkt\w*|gegner|enem\w*|guards?|wach\w*|gate|tor|portal)\b/.test(positive))
    issues.questions.push(say('Offen · Zusätzliche Ziele können noch nicht zusammen mit der Bodenregel geprüft werden.',
      'Open · Extra objectives cannot yet be verified with this floor rule.'));
  if(!original) issues.approximated.push(say('Bodenregel aus dem Vorschlag übernommen.','Floor mechanic inferred from the proposal.'));
  if(island && (rule.count==null || rule.value==null))
    issues.approximated.push(say('Vorgabe für fehlende Angaben','Defaults for missing details')+' · '+value+'% · '+count+' jumps');
  // An omitted mechanism is represented by a static surface. Test it first.
  const candidate=hint ? {kind:rule.kind,value:matching?.value ?? 0,
    count:matching?.count ?? count} : {...required};
  if (!Number.isInteger(candidate.value) || candidate.value<0 || candidate.value>90) candidate.value=0;
  if (candidate.count<(island?1:6) || candidate.count>(island?12:30)) candidate.count=count;
  if (island && 100*(1-candidate.value/100)**candidate.count<1-1e-9) candidate.value=0;
  // A count from a weak proposal must not make the first repair invalid.
  if (island && 100*(1-value/100)**candidate.count<1-1e-9) candidate.count=count;
  return {required,candidate,history:[]};
}

// As with earlier terrain recipes, only a validated, versioned name can
// regenerate a local project. No scripts, arbitrary paths or model IDs.
export function surfaceName({kind,value,count}) {
  return 'agc-v6-'+kind+'-'+value+'-'+count+'.glb';
}
export function surfaceFrom(name) {
  const match=/^agc-v6-(shrink|boards)-(\d{1,2})-(\d{1,2})\.glb$/.exec(name);
  if (!match) return;
  const kind=match[1], value=Number(match[2]), count=Number(match[3]);
  if (kind==='shrink' ? count<1 || count>12 || value>90 || 100*(1-value/100)**count<1-1e-9 :
      count<6 || count>30 || value>1) return;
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
