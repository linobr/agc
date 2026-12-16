import { MathUtils, Vector3 } from 'three';
import { validateGameplay, GAME_LIMITS } from './gameplay.js';
import { verifyJumpRoundTrip } from './jump-verification.js';
import { availableName } from './prompt-intent.js';
import { containsKey } from './prompt-plan.mjs';
import { createLaunchpad } from './launchpad.js';
import { sceneryHitsObject } from './scenery-clearance.js';

export const itemActions = {
  launchpad:'Jump pad', challenge:'Jump challenge', collectible:'Collectible', checkpoint:'Checkpoint', goal:'Finish goal',
};

export function scanCommand(text) {
  const s = text.trim().toLowerCase().replace(/[.!]+$/, '').replace(/\s+/g,' ');
  if (!s || containsKey(text) || s.includes('?')) return;
  if (/^(?:(?:please )?(?:enhance|smooth|improve) (?:my |this |the )?(?:3d )?scan|scan (?:glätten|glaetten|verbessern))$/.test(s)) return {enhance:true};
  if (/^(?:scan (?:the |my )?(?:objects|items)|(?:find|detect|identify|recognize) (?:all )?(?:objects|items)(?: in (?:my|this|the) scan)?|(?:objekte|gegenstände) erkennen)$/.test(s)) return { query:'' };
  // Require a reference to the scan or a visible surface, so a request
  // about a decoration in the editor still goes to the object tools.
  const find = s.match(/^(?:find|locate|identify|detect|look for|finde|suche) (?:a |the |my |an |den |die |das )?(.{1,80}?) (?:in|on|im) (?:my |this |the |meinem )?(?:3d )?scan$/);
  const role = s.match(/^(?:turn|make|use) (?:the |my )?(.{1,120}?) (?:into |as )?(?:a |an )?(collectible|jump pad|checkpoint|finish goal|jump challenge)$/);
  const german = s.match(/^(?:mache? (?:aus )?|nutze |verwende )(?:dem |der |die |das |den |meinen )?(.{1,120}?) (?:zu |als )?(?:ein |einen |einem )?(sprungfeld|sammelobjekt|checkpoint|ziel|sprungaufgabe)$/);
  const many = s.match(/^(?:turn|make|use) all (?:the )?(.{1,80}?) in (?:my|the|this) scan (?:into |as )?collectibles$/);
  if (!find && !role && !german && !many) return;
  const target = find || role || german || many;
  const subject=target[1];
  if (/\b(?:and|then|und|dann|or|without|oder|not|nicht|except|ohne)\b|[;,]/.test(subject)) return;
  const query=scanObjectName(subject);
  if (!query || query.length>80 || (!find && !many && query===subject)) return;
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
function* triggerSites(walk, {point,normal}, explore) {
  const direct = standing(walk,point);
  const nearStart = site => !walk.activeRegion || site.region===walk.activeRegion.id;
  const byDistance = (a,b)=>distance(a.foot,walk.spawn)-distance(b.foot,walk.spawn);
  if (direct && nearStart(direct)) {
    yield direct;
    if (!explore) return;
  }
  const sites = [];
  for (const radius of [.45,.8,1.15]) {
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
    if (explore) {
      // A nearby floor sample can be safe to stand on but fail the jump.
      // Try the other directions at this distance before moving further.
      yield* sites.sort(byDistance);
      sites.length=0;
    } else if (sites.some(s=>distance(s.foot,walk.spawn)>=1.25)) break;
  }
  if (!explore && !sites.length && direct) yield direct;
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
    const note=offset>.15 ? ' Trigger moved to open ground '+offset.toFixed(2)+' m from the marked point.' : '';
    if (jumping) {
      const next=challenge(state,base,label,budget);
      if (next) return {...next,summary:next.summary+note};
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
    const next=definitions.concat(obj);
    validateGameplay(next);
    const changesGuide=action==='goal'||action==='collectible';
    return {definitions:next,route:changesGuide?null:state.route,starter:null,
      summary:'Add a '+itemActions[action].toLowerCase()+' at '+label+'.'+note+
        (action==='collectible'?' Collect the gem marker. The scan stays visible.':'')+
        (changesGuide&&state.route?' This clears the previous route guide.':'')};
  }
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
