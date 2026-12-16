import { MathUtils, Vector3 } from 'three';
import { validateGameplay, GAME_LIMITS } from './gameplay.js';
import { verifyJumpRoundTrip } from './jump-verification.js';
import { availableName } from './prompt-intent.js';
import { containsKey } from './prompt-plan.mjs';
import { normalizeRequest } from './prompt-language.js';
import { createLaunchpad } from './launchpad.js';
import { sceneryHitsObject } from './scenery-clearance.js';

export const itemActions = {
  launchpad:'Jump pad', challenge:'Jump challenge', collectible:'Collectible', checkpoint:'Checkpoint', goal:'Finish goal',
};

// Resolve follow-ups against the current scene (including a reopened project).
// A name or a pronoun can refer to multiple copies. Never pick one by order.
export function scanSpinRequest(text) {
  if (!text || text.length > 400 || containsKey(text)) return;
  const s = normalizeRequest(text);
  if (/^(?:why|what|how|when|where|who|is|does|can|will|would|should|wie|warum|wieso|wann|wer|sollte|kann)\b/.test(s)) return;
  const match = s.match(/^(?:make |let )?(?:the |my )?(.{1,100}?) (?:spin|rotate) (faster|slower|twice as fast|in reverse|again)$/)
    || s.match(/^(?:lass |lasse )?(?:den |die |das |der )?(.{1,100}?) (?:soll )?(?:sich )?(schneller|langsamer|doppelt so schnell|rückwärts|wieder) (?:drehen|rotieren)$/);
  const stop = s.match(/^(?:stop (?:the )?(.{1,100}?) (?:from )?(?:spinning|rotating)|stoppe die drehung von (.{1,100}?))$/);
  const name = match?.[1] || stop?.[1] || stop?.[2];
  if (!name || /\b(?:and|then|not|or|don’t|don't|und|dann|nicht|oder)\b|[?!,;.]/.test(name)) return;
  const action = match?.[2] || 'stop';
  return { name, action };
}

export function previewScanSpin({name,action}, {definitions,route,starter}, chosenId) {
  const copies = definitions.filter(o=>o.scanCopy);
  const any = /^(?:it|that|this|es|ihn|sie|copy|scan item|kopie)$/.test(name);
  const exact = copies.filter(o=>o.name.toLowerCase()===name);
  const matches = any ? copies : exact.length ? exact : copies.filter(o=>{
    const label=o.name.toLowerCase().replace(/ \d+$/,'');
    return label===name || label.endsWith(' '+name);
  });
  if (!matches.length) throw Error('No matching scan copy. Make one in Scan items or use its name from Gameplay.');
  const target = matches.length===1 ? matches[0] : matches.find(o=>o.id===chosenId);
  if (!target) {
    const error = Error('Which scan copy should change speed?');
    error.choices = matches.map(o=>({id:o.id,name:o.name,detail:itemActions[o.type]+' · '+o.scanCopy.speed+'×'}));
    throw error;
  }
  const old = target.scanCopy.speed;
  let speed;
  switch (action) {
    case 'faster': case 'schneller': speed = old ? old*1.5 : 1; break;
    case 'twice as fast': case 'doppelt so schnell': speed = old ? old*2 : 1; break;
    case 'slower': case 'langsamer': speed = old/1.5; break;
    case 'in reverse': case 'rückwärts': speed = -old || -1; break;
    case 'again': case 'wieder': speed = old || 1; break;
    case 'stop': speed = 0; break;
    default: throw Error('Choose a spin speed in Gameplay.');
  }
  speed = MathUtils.clamp(Math.round(Math.abs(speed)*10)/10 * Math.sign(speed),-4,4);
  if (speed===old) throw Error(target.name+' is already at '+old+'×. Choose a different spin speed in Gameplay.');
  const next = structuredClone(definitions);
  next.find(o=>o.id===target.id).scanCopy.speed=speed;
  validateGameplay(next);
  return { definitions:next, route, starter, summary:target.name+' · Spin speed '+old+'× → '+speed+'×. The original scan stays unchanged.' };
}

export function scanCommand(text) {
  const s = text.trim().toLowerCase().replace(/[.!]+$/, '').replace(/\s+/g,' ');
  if (!s || s.length>400 || containsKey(text) || s.includes('?')) return;
  if (/^(?:(?:please )?(?:enhance|smooth|improve) (?:my |this |the )?(?:3d )?scan|scan (?:glätten|glaetten|verbessern))$/.test(s)) return {enhance:true};
  if (/^(?:scan (?:the |my )?(?:objects|items)|(?:find|detect|identify|recognize) (?:all )?(?:objects|items)(?: in (?:my|this|the) scan)?|(?:objekte|gegenstände) erkennen)$/.test(s)) return { query:'' };
  // Require a reference to the scan or a visible surface, so a request
  // about a decoration in the editor still goes to the object tools.
  const jump = s.replace(/(?:[.,] |,? and | und )(?:(?:put|add|place) a star (?:above it|over it|overhead)|(?:setz|platzier)e? einen stern darüber)$/,'');
  const spin = jump.match(/^(?:please )?(?:make|let) (?:the |my )?(.{1,120}?) (?:spin|rotate) and (?:launch|catapult|bounce|send) (?:me|the player)(?: straight)?(?: up| upwards?| into the air)?$/)
    || jump.match(/^(?:der|die|das|mein|meine) (.{1,120}?) soll sich drehen und mich (?:nach oben |hoch ?)?(?:katapultieren|schleudern)$/);
  const find = s.match(/^(?:find|locate|identify|detect|look for|finde|suche) (?:a |the |my |an |den |die |das )?(.{1,80}?) (?:in|on|im) (?:my |this |the |meinem )?(?:3d )?scan$/);
  const role = s.match(/^(?:turn|make|use) (?:the |my )?(.{1,120}?) (?:into |as )?(?:a |an )?(collectible|jump pad|checkpoint|finish goal|jump challenge)$/);
  const german = s.match(/^(?:mache? (?:aus )?|nutze |verwende )(?:dem |der |die |das |den |meinen )?(.{1,120}?) (?:zu |als )?(?:ein |einen |einem )?(sprungfeld|sammelobjekt|checkpoint|ziel|sprungaufgabe)$/);
  const many = s.match(/^(?:turn|make|use) all (?:the )?(.{1,80}?) in (?:my|the|this) scan (?:into |as )?collectibles$/);
  if (!find && !role && !german && !many && !spin) return;
  const target = spin || find || role || german || many;
  const subject=target[1];
  if (/\b(?:and|then|und|dann|or|without|oder|not|nicht|except|ohne)\b|[;,.!]/.test(subject)) return;
  const query=scanObjectName(subject);
  if (!query || query.length>80 || (!spin && !find && !many && query===subject)) return;
  if (spin) return { query, action:jump===s?'launchpad':'challenge', copy:true };
  if (many) return { query:/^(?:items|objects)$/.test(query)?'':query, action:'collectible', all:true };
  const roles={sprungfeld:'launchpad',sammelobjekt:'collectible',checkpoint:'checkpoint',ziel:'goal',sprungaufgabe:'challenge'};
  const action=german ? roles[german[2]] : role && Object.keys(itemActions).find(k=>itemActions[k].toLowerCase()===role[2]);
  return { query, action };
}

// A detector needs an object name. The user confirms which instance to use
// in the rendered views, including when the prompt mentions its surroundings.
export function scanObjectName(text) {
  return text.replace(/^(?:scanned |eingescannte[nmrs]? )/i,'')
    .replace(/ (?:in|on|from|im|aus) (?:my |the |this |dem |meinem )?(?:3d )?scan$/i,'')
    .replace(/ (?:on (?:the|my|this)|auf (?:dem|der|meinem|meiner)) [\p{L} -]+$/iu,'').trim();
}

const distance = (p,q) => Math.hypot(p.x-q.x,p.z-q.z);
function standing(walk, point, down = .24) {
  const hit = walk.support(point,.13,down);
  if (!hit?.triangle.regionId) return;
  const base = point.clone();
  base.y = hit.height;
  const foot = base.clone();
  foot.y += .04 + .3 * (1/hit.triangle.walkNormal.y-1);
  const check = walk.validateSpawn(foot);
  return check.valid ? {base,foot,region:check.regionId} : null;
}

function gameObject(label, type, position, size) {
  return { id:MathUtils.generateUUID(), name:label, type, enabled:true, rules:[], position, size };
}

// A thumbnail hit on a tabletop may be out of reach in a 1:1 room.
// Only offer a nearby trigger after checking floor, clearance and line of sight.
function* triggerSites(walk, {point,normal,scanCopy,diameter}, explore) {
  const direct = standing(walk,point);
  const nearStart = site => !walk.activeRegion || site.region===walk.activeRegion.id;
  const byDistance = (a,b)=>distance(a.foot,walk.spawn)-distance(b.foot,walk.spawn);
  if (!scanCopy && direct && nearStart(direct)) {
    yield direct;
    if (!explore) return;
  }
  const sites = [];
  // A copied object belongs on clear ground beside its source. Leave room
  // for a pad even when the player approaches along a diagonal.
  const offsetRadius = scanCopy ? 1.17 + diameter * (scanCopy.mask ? .9 : .5) : 0;
  const radii = scanCopy ? [0,.45,1].map(n => n+offsetRadius) : [.45,.8,1.15];
  for (const radius of radii) {
    for (let i=0;i<12;i++) {
      const theta=i*Math.PI/6;
      const offset = new Vector3(Math.sin(theta)*radius,0,Math.cos(theta)*radius);
      // Stand on the visible side of a door or wall. A fixed horizontal
      // chest ray can hit the door itself and reject every valid approach.
      if (normal && Math.abs(normal.y)<.45 && normal.dot(offset)<=0) continue;
      const site=standing(walk,point.clone().add(offset),2.15);
      if (!site || !nearStart(site) || site.foot.y > point.y+.18) continue;
      const eye = site.foot.clone();
      eye.y+=1.45;
      const ray = point.clone().sub(eye);
      // cameraClearance reserves 16 cm before any visible surface. Leave
      // another 3 cm for the gap between a scan and its collision proxy.
      const length = ray.length()-.19;
      if (length>0 && walk.cameraClearance(eye,ray.normalize(),length)<length) continue;
      sites.push(site);
    }
    if (explore || scanCopy) {
      // A nearby floor sample can be safe to stand on but fail the jump.
      // Try the other directions at this distance before moving further.
      yield* sites.sort(byDistance);
      sites.length=0;
    } else if (sites.some(s=>distance(s.foot,walk.spawn)>=1.25)) break;
  }
  if (!scanCopy && !explore && !sites.length && direct) yield direct;
  yield* sites.sort(byDistance);
}

function challenge(state, base, label, budget) {
  // The same two-sided collision query used by the camera leaves a safety
  // margin under real ceilings. Keep the entire star above a standing player.
  const up = new Vector3(0,1,0);
  const top = 1.7 + state.walk.cameraClearance(base.clone().addScaledVector(up,1.7),up,2.5);
  const size = MathUtils.clamp(top-2.05,.25,1.1);
  if (top-size < 1.96) return;
  const star={...gameObject('Sky star','collectible',[base.x,base.y+top-size/2,base.z],[size,size,size]),shape:'star'};
  if (state.scenery.some(s=>sceneryHitsObject(s,star))) return;
  for (const [x,z,key] of [[0,1,'W'],[0,-1,'S'],[1,0,'A'],[-1,0,'D']]) {
    for (const d of [2.7,2.3,3.4]) {
      if (!budget.starts || !budget.steps) return;
      budget.starts--;
      const start = standing(state.walk,base.clone().add(new Vector3(x*d,0,z*d)),1.45);
      if (!start) continue;
      const spawn = start.foot, walk={...state.walk,spawn};
      let pad;
      // Every candidate start clears the pad's start exclusion zone.
      // A rejected pad therefore rules out this site for all four approaches.
      try { pad=createLaunchpad({...state,walk},base); } catch { return; }
      pad.name=label;
      const goal={...gameObject('Return to start','goal',[spawn.x,spawn.y+.88,spawn.z],[1.55,2,1.55]),requireAll:true};
      const definitions=[pad,star,goal];
      if (state.scenery.some(s=>sceneryHitsObject(s,goal))) continue;
      if (!verifyJumpRoundTrip(walk,definitions,-x,-z,budget)) continue;
      validateGameplay(definitions);
      return {definitions,starter:null,route:null,spawnChange:{spawnMode:'manual',spawn:spawn.toArray()},
        summary:'Move the start near '+label+' and add a jump pad, a star overhead and a return goal. Both directions tested. Hold '+key+' to launch, then turn back.'};
    }
  }
}

export function scanAction(state, pick, action) {
  const {walk,definitions,scenery}=state;
  if (!walk?.spawn) throw Error('Set a valid player start in Advanced → Walk first.');
  if (!Object.hasOwn(itemActions,action)) throw Error('Choose an item action.');
  if (definitions.length>=GAME_LIMITS.objects) throw Error('This game has reached its object limit.');
  if (pick.scanCopy && !['collectible','challenge','launchpad'].includes(action))
    throw Error('Choose Collectible, Jump pad or Jump challenge for a scan copy.');
  if (pick.scanCopy && definitions.filter(o => o.scanCopy).length >= GAME_LIMITS.scanCopies)
    throw Error('This scene already has six scan copies. Choose a marker or remove a copy first.');
  const name = pick.label.trim().slice(0,65) || 'Scanned item';
  if (containsKey(name)) throw Error('Enter a short item name.');
  const label = availableName(definitions,name[0].toUpperCase()+name.slice(1),1);
  const jumping=action==='challenge';
  if (jumping && (definitions.length || walk.bridgePath || walk.portals?.length || state.route?.length))
    throw Error('A jump challenge needs an empty game. Your current game is unchanged. Choose Jump pad to add just the action.');
  // All sites share these bounds, including both immediate and delayed turns.
  const budget={starts:72,steps:8400};
  let reason, foundSite=false;
  for (const {base,foot} of triggerSites(walk,pick,jumping)) {
    foundSite=true;
    const offset=base.distanceTo(pick.point);
    const note=pick.scanCopy ? ' A rotating copy will appear '+offset.toFixed(2)+' m away. The original stays in the scan.' : offset>.15 ? ' Trigger moved to open ground '+offset.toFixed(2)+' m from the marked point.' : '';
    if (jumping) {
      const next=challenge(state,base,label,budget);
      if (next) {
        if (pick.scanCopy) next.definitions[0].scanCopy=pick.scanCopy;
        validateGameplay(next.definitions);
        return {...next,summary:next.summary+note};
      }
      reason='No clear jump and return path here. Try a different point or choose Jump pad.';
      if (!budget.starts || !budget.steps) break;
      continue;
    }
    if (distance(foot,walk.spawn)<1.25 && Math.abs(foot.y-walk.spawn.y)<1.8) continue;
    let obj;
    if (action==='launchpad') {
      try { obj=createLaunchpad(state,base); } catch(error) { reason=error.message;continue; }
      obj.name=label;
    } else {
      const width=action==='collectible' ? .72 : 1.3;
      const height=action==='collectible'?1.1:1.65;
      obj=gameObject(label,action,[base.x,base.y+(action==='collectible' ? .75 : height/2),base.z],[width,height,width]);
      if (action==='goal') obj.requireAll=true;
      if (scenery.some(s=>sceneryHitsObject(s,obj)) || definitions.some(o=>o.type!=='trigger' &&
          o.position.every((v,i)=>Math.abs(v-obj.position[i])<(o.size[i]+obj.size[i])/2+.06))) continue;
    }
    if (pick.scanCopy) obj.scanCopy=pick.scanCopy;
    const next=definitions.concat(obj);
    validateGameplay(next);
    const changesGuide=action==='goal'||action==='collectible';
    return {definitions:next,route:changesGuide?null:state.route,starter:null,
      summary:'Add a '+itemActions[action].toLowerCase()+' at '+label+'.'+note+
        (action==='collectible' && !pick.scanCopy?' Collect the gem marker. The scan stays visible.':'')+
        (changesGuide&&state.route?' This clears the previous route guide.':'')};
  }
  if (!foundSite && pick.scanCopy) throw Error('No clear floor for a separate copy nearby. Try a smaller area or turn off the copy to use a marker.');
  if (!foundSite) throw Error('No clear standing position here. Tap the floor beside the item.');
  throw Error(reason || 'Choose a clear spot away from the player start and other objects.');
}
// Build a single reversible proposal. Each placement sees earlier markers.
// Never apply partial results without explicitly showing the skipped items.
export function scanCollectibles(state,picks) {
  if (!Array.isArray(picks) || picks.length<2 || picks.length>16) throw Error('Check the item selection.');
  const accepted=[], skipped=[];
  let definitions=state.definitions;
  for (const [index,pick] of picks.entries()) {
    const label=(index+1)+'. '+pick.label;
    try {
      const change=scanAction({...state,definitions},pick,'collectible');
      definitions=change.definitions;
      accepted.push(label);
    } catch (error) { skipped.push(label+' ('+error.message+')'); }
  }
  if (!accepted.length) throw Error('No clear collectible placements. Select a single item and adjust the mark.');
  validateGameplay(definitions);
  return {definitions,route:null,starter:null,partial:!!skipped.length,
    summary:'Add '+accepted.length+' collectible marker'+(accepted.length===1?'':'s')+' · '+accepted.join(', ')+'.'+
      (skipped.length?' Skipped '+skipped.join(', '):'')+
      (state.route?' This clears the previous route guide.':'')};
}
