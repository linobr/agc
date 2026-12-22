import { Box3, Vector3 } from 'three';
import { GameSession } from './gameplay.js';
import { WalkPlayer } from './walk.js';
import { boardName, boardLength, radiusAt, surfaceFrom } from './surface-rules.js';

// Each round owns its disabled triangles. The source mesh, transforms and
// serialized project never contain holes from an earlier playthrough.
export function startSurface(rule, walk, entries, game) {
  const island=rule.kind==='shrink';
  const goal=game.definitions.find(o=>o.type==='goal');
  if (!goal?.enabled) throw Error('Open · Restore the finish goal.');
  const bands=[], boards=new Map();
  if (island) {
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
  const released=new Set();
  const run={
    rule, island, released,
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
      const prior=walk.support(player.position,.06,.09)?.triangle;
      const takeoff=pressed && !this.down && player.grounded && !!prior &&
        (!island || this.jumps===this.landed && this.jumps<rule.count);
      this.down=pressed;
      player.step(dt,x,z,takeoff,sprinting);
      if (island && takeoff && player.velocity.y>0 && !player.grounded) {
        if (rule.value) for(const t of bands[this.jumps] || []) walk.detached.add(t);
        this.jumps++;
      }
      const foot=player.grounded && walk.support(player.position,.06,.09)?.triangle;
      if (island) {
        if (this.jumps>this.landed && foot?.isScan && player.velocity.y<=.01) {
          this.landed=this.jumps;
          if (this.landed===rule.count) game.enabled.set(goal.id,true);
        }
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
export function proveSurface(walk,project,expected) {
  const rule=surfaceFrom(project.objects.find(o=>o.kind==='model')?.source.fileName);
  check(rule && rule.kind===expected.kind,'Missing floor mechanic.');
  check(rule.value || expected.value,'Open · The floor rule is missing.');
  check(project.gameplay.length===1 && project.gameplay[0].type==='goal','Only the requested goal may decide this game.');
  check(!!walk.spawn && walk.validateSpawn(walk.spawn).valid,'No safe supported spawn.');
  const goal=project.gameplay[0];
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
        check(won()===(i===expected.count),'Landing '+i+' · '+(game.won?'early win':'win missing')+'.','count');
        if(!game.won) {for(let n=0;n<12;n++) step(0,0,true);step();}
        check(run.jumps===i && run.landed===i,'Held input repeated a jump.');
      }
      restart();
      for(let i=0;i<380 && !run.lost;i++) step(1,0,i===185);
      check(run.lost && !game.won,'A missed landing must lose the round.');
      restart();
      check(Math.abs(supportArea(walk)-100)<.001,'Restart did not restore 100 m².');
      return areas.map(fmt).join(' → ')+' m² · '+expected.count+(expected.de ?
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
      !['value','count'].includes(key) || candidate[key]===required[key]) return false;
  history.push(error.message);
  candidate[key]=required[key];
  return true;
}
