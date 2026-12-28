import { Box3, Vector3 } from 'three';
import { GameSession } from './gameplay.js';
import { WalkPlayer, outsideIslandReach } from './walk.js';
import { pickupSummary, boardName, boardLength, radiusAt, surfaceFrom } from './surface-rules.js';

// Each round owns its disabled triangles. The source mesh, transforms and
// serialized project never contain holes from an earlier playthrough.
export function startSurface(rule, walk, entries, game) {
  const island=rule.kind==='shrink';
  const goal=game.definitions.find(o=>o.type==='goal');
  if (!goal?.enabled) throw Error('Open · Restore the finish goal.');
  const bands=[], boards=new Map();
  if (island) {
    // Only a verified island can opt in. Keep the original IDs and the
    // collected Set, including any surplus crystals collected before landing.
    if(rule.choice) {
      const {total,needed}=rule.choice;
      if(rule.members) game.crystalSlots=crystalSlots(rule,game.definitions);
      else if(!goal.requireAll || game.requiredItems.length!==total ||
         game.requiredItems.some(o=>o.shape || o.scanCopy || !o.enabled))
        throw Error('Restore the group of '+total+' active crystals. Any '+needed+' are needed. Check the goal and bonus flags.');
      game.crystalTarget=needed;
    }
    for (const t of walk.triangles) if(t.isScan) {
      const r=Math.max(...[t.a,t.b,t.c].map(v=>Math.hypot(v.x,v.z)));
      let index=0;
      while (index<=rule.count && Math.abs(radiusAt(rule,index)-r)>.0001) index++;
      if(index>rule.count) throw Error('Open · Island boundary changed. Restore the original surface.');
      (bands[index]??=[]).push(t);
    }
  } else {
    for(let i=0;i<rule.count;i++) {
      const board=entries.find(o=>o.kind==='primitive' && o.name===boardName(i));
      if (!board) throw Error('Open · Missing '+boardName(i)+'.');
      boards.set(board.id,walk.triangles.filter(t=>t.surfaceId===board.id));
    }
  }
  // Feet can be grounded exactly on a seam of the radial fan, yet the
  // centre ray misses both faces by floating-point noise. Probe both sides
  // within a fraction of a micrometre, only on this island's active mesh.
  const support=p=>{
    const hit=walk.support(p,.06,.09)?.triangle;
    if(hit || !island) return hit;
    for(const sign of [1,-1]) {
      const q=p.clone();
      q.x+=sign*1e-7;
      q.z+=sign*5e-8;
      const face=walk.support(q,.06,.09)?.triangle;
      if(face?.isScan) return face;
    }
  };
  const released=new Set();
  const run={
    rule, island, released, goalId:goal.id,
    reset() {
      this.round=(this.round||0)+1;
      walk.detached.clear();
      released.clear();
      this.jumps=this.landed=0;
      this.down=this.lost=false;
      this.last=null;
      if (island) game.enabled.set(goal.id,false);
    },
    step(player,dt,x,z,pressed,sprinting=false) {
      if (game.won || this.lost) return;
      const prior=pressed && !this.down && player.grounded && support(player.position);
      const takeoff=!!prior &&
        (!island || this.jumps===this.landed && this.jumps<rule.count);
      this.down=pressed;
      player.step(dt,x,z,takeoff,sprinting);
      if (island && takeoff && player.velocity.y>0 && !player.grounded) {
        if (rule.value) for(const t of bands[this.jumps] || []) walk.detached.add(t);
        this.jumps++;
      }
      const foot=player.grounded && support(player.position);
      if (island) {
        // The capsule can catch the side of a neighbouring radial face and
        // acquire upward speed while walking on a flat, supported triangle.
        // Cancel that impulse at contact only. Never grant midair support.
        if (foot?.isScan && foot.walkNormal.y>.999999 && !player.climb &&
            Math.abs(player.position.y-foot.a.y)<.001 && player.velocity.y>0)
          player.velocity.y=0;
        if (this.jumps>this.landed && foot?.isScan && player.velocity.y<=.01) {
          this.landed=this.jumps;
        }
        // The last pickup can happen after the last jump. Only finish on land.
        game.enabled.set(goal.id,this.landed===rule.count && !!foot?.isScan);
      } else {
        const id=foot?.surfaceId;
        if (rule.value && this.last && this.last!==id) {
          for (const t of boards.get(this.last)) walk.detached.add(t);
          released.add(this.last);
        }
        this.last=boards.has(id) ? id : null;
      }
      if(player.position.y<walk.spawn.y-3) this.lost=true;
    },
  };
  run.reset();
  return run;
}

// Only the three bound IDs participate. A deleted spare does not make the
// remaining pair unwinnable, and renaming or sorting never reassigns a role.
function crystalSlots(rule,definitions) {
  return rule.members.map((id,i)=>{
    const key='ABC'[i];
    const item=definitions.find(o=>o.id===id && o.enabled && o.type==='collectible' &&
      !o.shape && !o.scanCopy && !o.optional);
    return {key,id,item,fixed:key===rule.choice.fixed};
  });
}

// Run the same controller, contacts, detached triangles and goal as in play.
// A failed spoke is *not* a proof of impossibility. Only use the flight
// envelope on the plain generated disc without other surfaces or impulses.
export function crystalRoutes(walk,project,rule) {
  const defs=project.gameplay, slots=crystalSlots(rule,defs);
  const goal=defs.find(o=>o.type==='goal'),fixed=slots.find(s=>s.fixed);
  const others=slots.filter(s=>!s.fixed);
  const fail=(state,message,target)=>({state,failure:message,target});
  const missing=slots.filter(s=>!s.item);
  if(!goal?.enabled) return fail('missing','Missing finish · Restore the active landing goal.',goal?.id);
  if(!fixed.item || others.every(s=>!s.item))
    return fail('missing','Missing crystal · Restore '+(!fixed.item?fixed.key:others.map(s=>s.key).join(' or '))+' with its original ID and role.',missing[0].id);
  if(!goal.requireAll || goal.requireCheckpoints || defs.some(o=>o!==goal &&
     (o.type!=='collectible' || o.rules.length || !o.optional && !rule.members.includes(o.id))))
    return fail('unknown','Route unverified · Check the goal, crystal roles and extra actions.',goal.id);
  if(!walk.spawn || !walk.validateSpawn(walk.spawn).valid)
    return fail('unknown','Route unverified · Check the island start.');
  const radius=radiusAt(rule,0);
  const flat=walk.spawn.y>=0 && walk.spawn.y<.1 && !walk.portals?.length &&
    walk.triangles.every(t=>t.isScan && [t.a,t.b,t.c].every(v=>Math.abs(v.y)<.0001 && Math.hypot(v.x,v.z)<=radius+.0001));
  const beyond=item=>flat && outsideIslandReach(item,walk.spawn.y,radius);
  if(beyond(goal)) return fail('impossible','Impossible · Finish outside the island and jump range.',goal.id);
  const far=slots.filter(s=>s.item && beyond(s.item));
  const names=list=>list.map(s=>s.key).join(' / ');
  const choices=others.filter(s=>s.item && !far.includes(s));
  if(far.includes(fixed) || !choices.length) {
    const blocked=far.includes(fixed)?[fixed]:far;
    return fail('impossible','Impossible · Crystal '+names(blocked)+' outside the initial island and jump range.'+
      (missing.length?' Missing · '+names(missing)+'.':''),blocked[0].id);
  }
  const game=new GameSession(defs), player=new WalkPlayer(walk,defs);
  const run=startSurface(rule,walk,project.objects,game);
  const contacts=new Set(), routes=[], unproven=[];
  let ticks,bad;
  function step(x=0,z=0,jump=false,sprint=false) {
    if(bad || game.won) return;
    run.step(player,1/120,x,z,jump,sprint);
    ticks++;
    bad=run.lost || (project.timeLimit && ticks>=120*project.timeLimit);
    if(!bad) game.tick(player.position,1/120,walk,player.grounded);
  }
  function travel([x,,z],id) {
    for(let i=0;i<500 && !bad && !game.won;i++) {
      if(id && game.collected.has(id)) return true;
      const dx=x-player.position.x,dz=z-player.position.z,d=Math.hypot(dx,dz);
      if(d<.025) break;
      step(dx/d,dz/d);
    }
    return !bad && (!id || game.collected.has(id));
  }
  // One out-and-back jump on the full disc. The controller decides both
  // contact and landing. A touch on the way down into the sea proves nothing.
  function turnJump(slot,edge) {
    const [x,,z]=slot.item.position, distance=Math.hypot(x,z);
    if(!distance || game.collected.has(slot.id)) return;
    const dx=x/distance, dz=z/distance;
    const launch=Math.min(radius*edge,distance*.8);
    if(!travel([dx*launch,0,dz*launch]) || !player.grounded || game.collected.has(slot.id)) return;
    const start=ticks;
    let turn;
    for(let i=0;i<150 && !bad && !game.won;i++) {
      const sign=turn?-1:1;
      step(dx*sign,dz*sign,i===0,true);
      if(player.grounded) break;
      if(!turn && game.collected.has(slot.id)) turn=ticks-start;
    }
    if(!turn || bad || !player.grounded || run.landed!==1) return;
    return {slot:slot.key,launchTick:start,turnAfter:turn,airTicks:ticks-start};
  }
  function attempt(pair,early,edge=0) {
    game.restart(); run.reset(); player.respawn(); ticks=0; bad=false;
    const version=player.respawnVersion;
    for(let t=0;t<120 && !player.grounded;t++) step();
    if(!player.grounded || !travel([0,0,0])) return;
    const visit=s=>travel(s.item.position,s.id) && travel([0,0,0]);
    const jump=edge && turnJump(pair[0],edge);
    if(edge && !jump) return;
    if(!pair.slice(0,early).every(visit)) return;
    for(let i=run.landed+1;i<=rule.count;i++) {
      step();
      step(0,0,true);
      if(run.jumps!==i) return;
      for(let t=0;t<150 && !player.grounded && !bad;t++) step();
      if(bad || run.landed!==i) return;
    }
    const last=game.won?'landing':game.hasRequiredItems?'finish':'pickup';
    if(!pair.slice(early).every(visit)) return;
    if(!game.won) travel(goal.position);
    if(!game.won || game.finishedBy!==goal.id || !player.grounded || version!==player.respawnVersion ||
       !pair.every(s=>game.collected.has(s.id))) return;
    contacts.add(goal.id);
    for(const id of game.collected) contacts.add(id);
    return {pair:pair.map(s=>s.key).join(''),last,ticks,...(jump && {jump})};
  }
  try {
    for(const other of choices) {
      const pair=[fixed,other];
      const tries=[attempt(pair,2),attempt([other,fixed],0)].filter(Boolean);
      if(!tries.length) {
        const reverse=[other,fixed];
        let split=attempt(pair,1) || attempt(reverse,1);
        // Only after ordinary routes fail. Two takeoff radii, either ID
        // first, at most four extra runs per pair. No partial run unlocks it.
        if(!split && flat) for(const edge of [.94,.985]) {
          split=attempt(pair,2,edge) || attempt(reverse,2,edge);
          if(split) break;
        }
        if(split) tries.push(split);
        else unproven.push(other);
      }
      routes.push(...tries);
    }
  } finally { run.reset(); }
  if(!routes.length) {
    const suspect=[fixed,...choices].filter(({item:{position:[x,y,z]}})=>
      Math.hypot(x,z)>radiusAt(rule,0) || y<0 || y>1.8);
    const check=suspect.length?suspect:[fixed,...choices];
    const result=fail('unknown','Route unverified · Check crystal '+names(check)+' and the finish. Try Game Test. Export needs a verified route.',check[0].id);
    return {...result,canTest:true};
  }
  const best=routes.find(route=>!route.jump) || routes[0];
  const hint=best.jump ? 'Sprint jump to '+best.jump.slot+' first. Turn back in midair.' : '';
  const detail=['Route verified · '+best.pair,hint,missing.length && 'Missing · '+names(missing),
    far.length && 'Out of reach · '+names(far),unproven.length && 'Unverified · '+names(unproven)].filter(Boolean).join(' · ');
  return {surface:true,state:'verified',routes,contacts,detail,hint};
}

// Measure active support faces returned by the collision grid, not the
// recipe, visible mesh, counters or HUD. Probe removed ground separately.
export function supportArea(walk) {
  const bounds=new Box3(new Vector3(-7,-.05,-7),new Vector3(7,.05,7));
  return walk.trianglesIn(bounds,true).reduce((area,t)=>area+
    (t.walkNormal.y>=walk.slopeCos ? t.getArea()*t.walkNormal.y : 0),0);
}
export class SurfaceMismatch extends Error {
  constructor(message,field) { super(message); this.field=field; }
}
const check=(ok,message,field)=>{if(!ok) throw new SurfaceMismatch(message,field);};
const fmt=n=>Number(n.toFixed(4));

// Same 120 Hz player and GameSession as the live editor and standalone HTML.
// The expected contract is never derived from the candidate during generation.
export function proveSurface(walk,project,expected,onVerifiedPairs) {
  const rule=surfaceFrom(project.objects.find(o=>o.kind==='model')?.source.fileName);
  check(rule && rule.kind===expected.kind,'Missing floor mechanic.');
  check(rule.value || expected.value,'Open · The floor rule is missing.');
  check(rule.choice?.total===expected.choice?.total && rule.choice?.needed===expected.choice?.needed &&
    rule.choice?.fixed===expected.choice?.fixed,
    'Crystal group or target does not match the request.');
  const goal=project.gameplay.find(o=>o.type==='goal');
  const items=project.gameplay.filter(o=>o.type==='collectible');
  const required=items.filter(o=>!o.optional), bonuses=items.filter(o=>o.optional);
  const wanted=expected.pickups || [];
  const roles=list=>list.map(o=>(o.optional?'bonus:':'required:')+(o.shape||'gem')).sort().join(',');
  check(goal,'Only the requested goal may decide this game.');
  check(project.gameplay.length===items.length+1,'Only the requested goal and pickups may decide this game.');
  check(roles(wanted)===roles(items) && goal.requireAll===!!required.length,expected.de ?
    'Das Pflichtobjekt fehlt oder die Zuordnung stimmt nicht. '+pickupSummary(wanted,true,expected.choice) :
    'The required pickup or bonus allocation is wrong. '+pickupSummary(wanted,false,expected.choice),'pickups');
  check((!items.length || rule.kind==='shrink') && items.every(o=>o.enabled && !o.rules.length && !o.scanCopy),
    'Use active island pickups without additional actions. A required pickup cannot bypass the landings.');
  check(!!walk.spawn && walk.validateSpawn(walk.spawn).valid,'No safe supported spawn.');
  if(rule.members) {
    check(rule.value===expected.value,'Incorrect area loss.','value');
    check(rule.count===expected.count,'Incorrect landings.','count');
    const outcome=crystalRoutes(walk,project,rule);
    check(!outcome.failure,outcome.failure);
    const pairs=[...new Set(outcome.routes.map(r=>r.pair.split('').sort().join('+')))];
    const both=['landing','pickup'].every(last=>outcome.routes.some(route=>route.last===last));
    onVerifiedPairs?.(pairs);
    return [pickupSummary(items,expected.de,rule.choice),pairs.join(' / '),
      both && (expected.de?'beide Reihenfolgen ✓':'both orders ✓'),
      expected.count+(expected.de?' sichere Landungen':' safe landings')].filter(Boolean).join(' · ');
  }
  let ticks=0;
  const game=new GameSession(project.gameplay,()=>ticks*1000/120);
  const player=new WalkPlayer(walk,project.gameplay);
  const run=startSurface(rule,walk,project.objects,game);
  const step=(x=0,z=0,jump=false)=>{
    ticks++;
    run.step(player,1/120,x,z,jump);
    if (!run.lost) game.tick(player.position,1/120,walk,player.grounded);
    check(player.respawnVersion===round,'Unexpected respawn.');
    check(!project.timeLimit || ticks<120*project.timeLimit,'Time limit too short.');
  };
  let round=player.respawnVersion;
  const settle=()=>{
    for(let i=0;i<120 && !player.grounded;i++) step();
    check(player.grounded && !game.won,'Unsafe start or premature win.');
  };
  const restart=()=>{
    game.restart();run.reset();player.respawn();round=player.respawnVersion;ticks=0;
    settle();
    check(!game.collected.size,'Restart must clear the pickup. Move it away from the start.');
    check(!run.jumps && !run.landed && !run.released.size && !walk.detached.size,'Restart did not restore the floor.');
  };
  const won=()=>game.won && game.finishedBy===goal.id && player.grounded;
  const floor=(x,z)=>walk.support(new Vector3(x,.04,z),.05,.1);
  try {
    settle();
    if (run.island) {
      const areas=[supportArea(walk)];
      check(Math.abs(areas[0]-100)<.001,'Expected 100 m² of starting ground.');
      for(let i=1;i<=expected.count;i++) {
        const want=100*(1-expected.value/100)**i;
        const old=areas.at(-1);
        step(0,0,true);
        const actual=supportArea(walk);
        areas.push(actual);
        check(Math.abs(actual-want)<.001,'Jump '+i+' · '+fmt(actual)+' m², expected '+fmt(want)+' m².','value');
        check(!player.grounded && !game.won,'Victory before landing '+i+'.','count');
        // A strip supported one step ago must now be entirely over water.
        const removed=radiusAt(expected,i-1)*(.5+.5*Math.sqrt(want/old));
        check(!floor(removed,0) && floor(0,0),'Detached edge still supports the player.');
        for(let n=0;n<150 && !player.grounded;n++) {
          step(0,0,n===42 || n<15 || n>62);
          if(!player.grounded) check(!game.won,'Midair victory.','count');
        }
        check(player.grounded && !run.lost && Math.abs(supportArea(walk)-want)<.001,'Unverified landing or repeated jump.');
        if (required.length) {
          check(!game.won && !game.collected.size,'A landing alone must not award the pickup or win.');
          check(game.enabled.get(goal.id)===(i===expected.count),'Wrong landing count before pickup.','count');
        } else check(won()===(i===expected.count),'Landing '+i+' · '+(game.won?'early win':'win missing')+'.','count');
        if(!game.won) {for(let n=0;n<12;n++) step(0,0,true);step();}
        check(run.jumps===i && run.landed===i,'Held input repeated a jump.');
      }
      if (items.length) {
        // Even the bonus must still have solid ground at the final size.
        for(const {position:[x,,z],name} of items)
          check(floor(x,z)?.triangle.isScan,'Move '+name+' onto the final island.');

        // Walk each spoke with the real controller. Reject overlaps, accidental
        // pickups and shortcuts, including a second pass over the same ID.
        const visit=item=>{
          const target=item.position;
          const previous=game.collected.size;
          const fresh=!game.collected.has(item.id);
          const reach=([x,,z])=>{
            for(let i=0;i<500 && !game.won && !run.lost;i++) {
              const dx=x-player.position.x,dz=z-player.position.z,d=Math.hypot(dx,dz);
              if(d<.025) return;
              step(dx/d,dz/d);
            }
            check(won(),'Cannot reach '+item.name+' and return safely.');
          };
          reach(target);
          if(!game.won) reach(walk.spawn.toArray());
          check(player.grounded && game.collected.has(item.id) && game.collected.size===previous+Number(fresh),
            'Give '+item.name+' a separate, accessible spot on the final island.');
        };
        const target=rule.choice?.needed ?? required.length;
        if(required.length) {
          // Landings first. Even every bonus together cannot replace a key.
          for(const item of bonuses) {
            visit(item);
            check(!game.won,'A bonus replaced a required pickup.');
          }
          for(const [i,item] of required.slice(0,target).entries()) {
            visit(item);
            if(i===0 && target>1) visit(item);
            check(game.won===(i===target-1),'Wrong finish after '+item.name+'.');
          }
          check(won(),'Final pickup did not unlock the completed landings.');
        }
        const landAll=early=>{
          for(let i=1;i<=expected.count;i++) {
            step();
            step(0,0,true);
            for(let n=0;n<150 && !player.grounded;n++) {
              check(!game.won,'Pickup allowed a midair win.');
              step();
            }
            check(run.landed===i && game.won===(early && i===expected.count),'Wrong victory after pickup.');
          }
        };
        // A win stops motion. Start another round for each remaining batch
        // so every member is reached on the smallest disc, not just the first N.
        for(let offset=target;offset<required.length;offset+=target) {
          restart();
          landAll(false);
          for(let i=0;i<target;i++) {
            visit(required[(offset+i)%required.length]);
            check(won()===(i+1===target),'Wrong finish on the alternative route.');
          }
        }
        // Opposite order, no bonus or spare crystal required.
        restart();
        const early=(required.length?required:bonuses).slice().reverse();
        for(const item of early.slice(0,target || early.length)) {
          visit(item);
          check(!game.won,'Pickup won before a single landing.');
        }
        landAll(true);
        check(won(),'Missing grounded finish with pickups.');
      }
      restart();
      for(let i=0;i<380 && !run.lost;i++) step(1,0,i===185);
      check(run.lost && !game.won,'A missed landing must lose the round.');
      restart();
      check(Math.abs(supportArea(walk)-100)<.001,'Restart did not restore 100 m².');
      const pickupProof=items.length ? pickupSummary(items,expected.de,rule.choice)+(expected.de?' · beide Reihenfolgen ✓ · ':' · both orders ✓ · '):'';
      return pickupProof+areas.map(fmt).join(' → ')+' m² · '+expected.count+(expected.de ?
        ' sichere Landungen · Sturz und Neustart ✓':' safe landings · fall & restart ✓');
    }

    // A complete run only proves this request if the recipe, authored
    // planks and distinct supports agree with the requested quantity.
    check(rule.count===expected.count, expected.de ?
      'Erwartet waren '+expected.count+' Planken, der Entwurf hat '+rule.count+'.' :
      'Expected '+expected.count+' planks, proposal has '+rule.count+'.','count');
    const planks=project.objects.filter(o=>o.kind==='primitive' && /^Breakaway plank [0-9]+$/.test(o.name));
    check(planks.length===expected.count,'Expected '+expected.count+' plank objects.');

    const centers=Array.from({length:expected.count},(_,i)=>-2-(i+.5)*boardLength);
    const ids=centers.map(z=>floor(0,z)?.triangle.surfaceId);
    check(new Set(ids).size===expected.count &&
      ids.every((id,i)=>id && planks.some(o=>o.id===id && o.name===boardName(i))),'Missing plank support.');
    const tower=project.scenery?.find(o=>goal.id==='agc-prop:'+o.id);
    if (expected.lighthouse || tower) check(tower && tower.position[2]===goal.position[2] &&
      tower.position[0]===goal.position[0],'Goal must be at the lighthouse.');
    for(let i=0;i<1500 && !game.won && !run.lost;i++) {
      const was=run.last;
      step(0,-1);
      if (was && was!==run.last)
        check(!floor(0,centers[ids.indexOf(was)]),'A vacated plank still supports the player.','value');
    }
    check(won() && player.position.z < centers.at(-1)-boardLength/2 && run.released.size===ids.length && centers.every(z=>!floor(0,z)),'Missing collapse or wrong finish.');
    restart();
    check(centers.every(z=>floor(0,z)),'Restart did not restore all planks.');
    for(let n=0;n<420 && player.position.z>centers[5];n++) step(0,-1);
    check(run.last===ids[5] && !game.won,'Cannot reach the sixth plank.');
    step(0,1,true);
    check(!player.grounded && !floor(0,centers[5]),'Jumped-off plank stayed solid.','value');
    for(let i=0;i<210 && !run.lost;i++) step(0,1);
    check(run.lost && !game.won,'The return jump must fail.');
    restart();
    return ids.length+(expected.de ? ' Planken · Rücksprung ins Wasser · Neustart und Ziel ✓' :
      ' planks · return jump falls · restart & finish ✓');
  } finally { run.reset(); }
}

// Rebuild only for an identified rule mismatch. Do not turn collision or
// engine failures into a different objective or retry a planner request.
export function repairSurface(surface,error) {
  const {candidate,required,history}=surface;
  const key=error.field;
  if (!(error instanceof SurfaceMismatch) || history.length>=2 ||
      !['value','count','pickups'].includes(key) || candidate[key]===required[key]) return false;
  history.push(error.message);
  candidate[key]=required[key];
  return true;
}
