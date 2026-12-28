import { advanceEnemy, enemyState, enemyTouches, ENEMY_SIZE } from './enemies.js';

// Deliberately finite vocabulary. Actions change state but never emit events.
export const GAME_TYPES = ['trigger', 'goal', 'collectible', 'enemy', 'checkpoint', 'launchpad'];
export const COLLECTIBLE_SHAPES = Object.freeze({ coin: 'Coin', star: 'Star', chest: 'Treasure chest' });
export const ACTION_TYPES = ['showMessage', 'activate', 'deactivate', 'completeObjective', 'finishGame'];
export const GAME_LIMITS = { objects: 100, enemies: 8, scanCopies: 6, rules: 8, name: 100, message: 500, objective: 100 };
const check = (ok, message) => { if (!ok) throw new Error(`Invalid AGC project: gameplay ${message}.`); };
function keys(value, allowed) {
  check(value && typeof value === 'object' && !Array.isArray(value), 'expected an object');
  check(Object.keys(value).every(k => allowed.includes(k)), 'unknown field (code and runtime fields are not allowed)');
}
const string = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
export function validateGameplay(definitions, sceneIds = new Set()) {
  check(Array.isArray(definitions) && definitions.length <= GAME_LIMITS.objects, 'must contain at most 100 objects');
  check(definitions.filter(o => o?.type === 'enemy').length <= GAME_LIMITS.enemies, 'at most eight enemies');
  check(definitions.filter(o => o?.scanCopy).length <= GAME_LIMITS.scanCopies, 'at most six scan copies');
  const ids = new Set(sceneIds), gameplayIds = new Set();
  for (const o of definitions) {
    const fields = o?.type === 'enemy' ? ['behavior','speed','radius','axis']
      : o?.type === 'launchpad' ? ['surface'] : o?.type === 'goal' ? ['requireAll', 'requireCheckpoints']
      : o?.type === 'trigger' ? ['gate','checkpointGate'] : o?.type === 'collectible' ? ['shape','optional'] : [];
    if (o?.type === 'collectible' || o?.type === 'launchpad') fields.push('scanCopy');
    keys(o, ['id','name','type','position','size','enabled','rules', ...fields]);
    if (Object.hasOwn(o, 'scanCopy')) {
      keys(o.scanCopy, ['frame','mask','speed']);
      const { frame, mask, speed } = o.scanCopy;
      check(!Object.hasOwn(o,'shape') && (o.type !== 'launchpad' || o.surface === true), 'scan copy needs a surface pad or an unshaped collectible');
      check(Array.isArray(frame) && frame.length === 12 &&
        frame.every(v => Number.isFinite(v) && Math.abs(v) <= 1e12), 'scan copy frame');
      const [a,b,c,,d,e,f,,g,h,i] = frame;
      check(Math.abs(a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g)) > 1e-24, 'scan copy orientation');
      check(Number.isFinite(speed) && speed >= -4 && speed <= 4, 'scan copy speed');
      if (Object.hasOwn(o.scanCopy,'mask')) {
        check(typeof mask === 'string' && /^[0-9a-f]{2304}$/.test(mask) &&
          (parseInt(mask[1164],16)&1) === 1, 'scan copy selection');
      }
    }
    check(string(o.id,100) && !ids.has(o.id), 'object IDs must be unique'); ids.add(o.id); gameplayIds.add(o.id);
    check(string(o.name,GAME_LIMITS.name), 'name'); check(GAME_TYPES.includes(o.type), 'object type');
    check(typeof o.enabled === 'boolean', 'enabled flag');
    for (const [key,min,max] of [['position',-1e6,1e6],['size',0.1,100]])
      check(Array.isArray(o[key]) && o[key].length === 3 && o[key].every(n => typeof n === 'number' && Number.isFinite(n) && n>=min && n<=max), key);
    check(Array.isArray(o.rules) && o.rules.length <= GAME_LIMITS.rules, 'at most eight rules per object');
    if (o.type === 'collectible' && Object.hasOwn(o, 'shape'))
      check(typeof o.shape === 'string' && Object.hasOwn(COLLECTIBLE_SHAPES, o.shape), 'collectible shape');
    if (Object.hasOwn(o,'optional')) check(typeof o.optional === 'boolean', 'optional pickup');
    if (Object.hasOwn(o,'checkpointGate')) check(o.gate && typeof o.checkpointGate === 'boolean', 'checkpoint gate');
    if (o.type === 'goal') {
      check(typeof o.requireAll === 'boolean', 'goal requireAll flag');
      check(!Object.hasOwn(o, 'requireCheckpoints') || typeof o.requireCheckpoints === 'boolean', 'goal requireCheckpoints flag');
      check(o.rules.length === 0, 'goals use the built-in win condition');
    }
    if (o.type === 'trigger' && Object.hasOwn(o, 'gate')) {
      check(typeof o.gate === 'boolean', 'gate flag');
      check(!o.gate || !o.rules.length, 'gates open automatically once all items are collected');
    }
    if (o.type === 'launchpad') {
      check(!o.rules.length, 'jump pads use built-in launch behavior');
      check(!Object.hasOwn(o, 'surface') || typeof o.surface === 'boolean', 'jump pad surface');
    }
    if (o.type === 'checkpoint') check(!o.rules.length, 'checkpoints use built-in respawn behavior');
    if (o.type === 'enemy') {
      check(o.rules.length === 0, 'enemies cannot have rules');
      check(ENEMY_SIZE.every((n, i) => o.size[i] === n), 'enemy size must be 0.7 × 1.2 × 0.7 m');
      check(['patrol','guard','chase'].includes(o.behavior), 'enemy behavior');
      check(['x','z'].includes(o.axis), 'enemy patrol axis');
      check(Number.isFinite(o.speed) && o.speed >= 0.1 && o.speed <= 4, 'enemy speed must be 0.1–4 m/s');
      check(Number.isFinite(o.radius) && o.radius >= 0.25 && o.radius <= 20, 'enemy radius must be 0.25–20 m');
    }
  }
  for (const o of definitions) for (const rule of o.rules) {
    keys(rule,['event','action']);
    check((o.type === 'trigger' ? ['enter','leave'] : o.type === 'collectible' ? ['collected'] : []).includes(rule.event), 'event type');
    const a = rule.action;
    check(a && ACTION_TYPES.includes(a.type), 'action type');
    keys(a, a.type === 'showMessage' ? ['type','text'] : a.type === 'completeObjective' ? ['type','objective'] : ['activate','deactivate'].includes(a.type) ? ['type','targetId'] : ['type']);
    if (a.type === 'showMessage') check(string(a.text,GAME_LIMITS.message), 'message (1–500 characters)');
    if (a.type === 'completeObjective') check(string(a.objective,GAME_LIMITS.objective), 'objective (1–100 characters)');
    if (['activate','deactivate'].includes(a.type)) check(gameplayIds.has(a.targetId), 'action target ID must reference a gameplay object');
  }
  return definitions;
}
function overlapsFootprint(o, p) {
  return Math.abs(p.x-o.position[0]) <= o.size[0]/2+0.3 &&
    Math.abs(p.z-o.position[2]) <= o.size[2]/2+0.3;
}
function touching(o, p) {
  return overlapsFootprint(o, p) &&
    p.y <= o.position[1]+o.size[1]/2 && p.y+1.8 >= o.position[1]-o.size[1]/2;
}
export class GameSession {
  constructor(definitions, clock = () => performance.now()) {
    validateGameplay(definitions);
    this.definitions = structuredClone(definitions);
    this.gates = this.definitions.filter(o => o.gate);
    this.checkpoints = this.definitions.filter(o => o.type === 'checkpoint');
    this.checkpointGoals = this.definitions.filter(o => o.requireCheckpoints);
    this.requiredItems = this.definitions.filter(o => o.type==='collectible' && !o.optional);
    this.clock = clock;
    this.restart();
  }
  restart() {
    this.enabled = new Map(this.definitions.map(o => [o.id,o.enabled]));
    this.inside = new Map(); this.collected = new Set(); this.objectives = new Set();
    this.total = this.definitions.filter(o => o.type === 'collectible').length;
    this.enemies = new Map(this.definitions.filter(o => o.type === 'enemy').map(o => [o.id, enemyState(o)]));
    this.grace = 0; this.respawnPoint = null;
    this.checkpoint = null; this.checkpointId = null; this.fell = false;
    this.visited = new Set(); this.checkpointLocked = false; this.gateBlocked = false;
    this.unsafeFoot = null;
    this.spawnGoals = new Set(); this.mustReenter = false;
    this.ruleMessage = ''; this.goalLocked = false;
    this.won = false; this.finishedBy = null; this.elapsed = 0; this.started = this.clock();
    this.pausedAt = null;
  }
  get paused() { return this.pausedAt !== null; }
  get hasRequiredItems() {
    if(this.crystalTarget) return this.requiredCount>=this.crystalTarget;
    return this.requiredItems.every(o => this.collected.has(o.id));
  }
  gateOpen(gate) {
    return this.hasRequiredItems && (!gate.checkpointGate ||
      (this.checkpointProgress.total>0 && !this.nextCheckpoint));
  }
  get requiresCheckpoints() { return this.checkpointGoals.some(o => this.enabled.get(o.id)); }
  get nextCheckpoint() {
    return this.checkpoints.find(o => this.enabled.get(o.id) && !this.visited.has(o.id));
  }
  get checkpointProgress() {
    let count = 0, total = 0;
    for (const o of this.checkpoints) if (this.enabled.get(o.id)) {
      total++;
      if (this.visited.has(o.id)) count++;
    }
    return { count, total };
  }
  isGoalLocked(o) {
    return (o.requireAll && !this.hasRequiredItems) || !!(o.requireCheckpoints && this.nextCheckpoint);
  }
  time() { return Math.max(0, ((this.pausedAt ?? this.clock()) - this.started) / 1000); }
  setPaused(value) {
    if (this.won || this.paused === value) return;
    if (value) this.pausedAt = this.clock();
    else {
      this.started += this.clock() - this.pausedAt;
      this.pausedAt = null;
    }
  }
  get requiredCount() {
    if(this.crystalSlots) {
      const found=s=>!!s.item && this.collected.has(s.id);
      return Number(this.crystalSlots.some(s=>s.fixed && found(s)))+
        Number(this.crystalSlots.some(s=>!s.fixed && found(s)));
    }
    return this.requiredItems.reduce((n,o)=>n+Number(this.collected.has(o.id)),0);
  }
  get requiredScore() {
    const target=this.crystalTarget ?? this.requiredItems.length;
    return Math.min(target,this.requiredCount)+'/'+target;
  }
  get showingGoalHint() { return this.goalLocked && !this.grace && !this.won && !this.mustReenter; }
  get message() {
    if (this.grace && !this.won && this.checkpoint)
      return (this.fell ? 'You fell!' : 'Caught!') + ' Back at the checkpoint. Progress kept.';
    if (this.grace && !this.won) return 'Caught! Back at the start. Progress kept.';
    if (this.mustReenter && !this.won) return 'Leave the goal and step back in to finish.';
    if (this.checkpointLocked && !this.won && this.nextCheckpoint) {
      const { count, total } = this.checkpointProgress;
      return `Reach ${this.nextCheckpoint.name} next (${count}/${total} checkpoints).`;
    }
    if (this.gateBlocked && !this.won && this.nextCheckpoint && this.gates.some(o=>o.checkpointGate))
      return 'Reach '+this.nextCheckpoint.name+' to open the gate.';
    if (this.gateBlocked && !this.won && !this.hasRequiredItems)
      return `Collect all ${this.total>this.requiredItems.length?'required ':''}items to open the gate (${this.requiredScore}).`;
    if (this.showingGoalHint) return `Collect all ${this.total>this.requiredItems.length?'required ':''}items first (${this.requiredScore}).`;
    return this.ruleMessage;
  }
  finish(sourceId) { this.won = true; this.finishedBy = sourceId; this.elapsed = this.time(); }
  act(a, sourceId) {
    switch(a.type) {
      case 'showMessage': this.ruleMessage = a.text; break;
      case 'activate': this.enabled.set(a.targetId,true); break;
      case 'deactivate': this.enabled.set(a.targetId,false); break;
      case 'completeObjective': this.objectives.add(a.objective); break;
      case 'finishGame': this.finish(sourceId); break;
    }
  }
  returnToSpawn(spawn, fell = false) {
    this.fell = fell;
    this.respawnPoint = { x: spawn.x, z: spawn.z };
    this.grace = 2;
    this.ruleMessage = '';
    this.inside.clear();
    // A return goal can also be a trigger with a Finish game rule.
    this.spawnGoals.clear();
    for (const o of this.definitions) {
      const finishOnEnter = o.type === 'trigger' && o.rules.some(rule =>
        rule.event === 'enter' && rule.action.type === 'finishGame');
      if ((o.type === 'goal' || finishOnEnter) && overlapsFootprint(o, spawn)) this.spawnGoals.add(o.id);
    }
  }
  tick(position, dt = 1 / 120, walkData = null, grounded = true) {
    if (this.won || this.paused) return;
    this.goalLocked = false; this.checkpointLocked = false; this.mustReenter = false;
    this.elapsed = this.time();
    dt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 10)) : 0;
    this.grace = Math.max(0, this.grace - dt);
    if (this.enemies.size) {
      let contact = false;
      for (const o of this.definitions) if (o.type === 'enemy' && this.enabled.get(o.id)) {
        const state = this.enemies.get(o.id);
        advanceEnemy(o, state, position, dt, walkData);
        contact ||= enemyTouches(state.position, position, walkData);
      }
      // A patrol crossing the spawn cannot repeatedly catch an idle player.
      // Only rearm once the player has moved away and is clear of all enemies.
      if (this.respawnPoint && !contact && Math.hypot(position.x - this.respawnPoint.x, position.z - this.respawnPoint.z) > 0.65)
        this.respawnPoint = null;
      if (contact && !this.grace && !this.respawnPoint) {
        this.returnToSpawn(this.checkpoint || walkData?.spawn || position);
        return 'caught';
      }
    }
    const events = [], active = new Map(this.enabled);
    // A rule may enable the finish later. Keep the authored order from the start.
    const ordered = this.checkpointGoals.length > 0;
    const next = ordered && this.nextCheckpoint;
    // All contacts are sampled before actions. Enabling an occupied zone does not synthesize enter.
    for (const o of this.definitions) {
      if (o.type === 'enemy' || o.type === 'launchpad' || o.gate) continue;
      const inside = touching(o,position), wasInside = this.inside.get(o.id) || false;
      if (o.type === 'checkpoint') {
        // Store the player's actual supported foot position. Never teleport
        // to an authored marker that might be in a wall or over a void.
        const touchingGround = inside && grounded && active.get(o.id);
        if (ordered && touchingGround && next !== o) {
          if (!this.visited.has(o.id)) this.checkpointLocked = true;
          continue;
        }
        if (touchingGround && !wasInside && this.checkpointId !== o.id) {
          // Recheck when moving from an unsafe edge onto solid ground.
          if (this.unsafeFoot?.equals(position)) continue;
          if (!walkData?.validateSpawn?.(position).valid) {
            this.unsafeFoot = position.clone();
            continue;
          }
          this.checkpoint = position.clone();
          this.checkpointId = o.id;
          this.visited.add(o.id);
        }
        this.inside.set(o.id, touchingGround);
        continue;
      }
      this.inside.set(o.id,inside);
      // A respawn starts above the floor. Dropping onto a low pad is still
      // the same arrival, even if the first airborne tick missed its volume.
      if (!inside && this.spawnGoals.has(o.id) && (grounded || !overlapsFootprint(o, position)))
        this.spawnGoals.delete(o.id);
      if (!active.get(o.id)) continue;
      if (o.type === 'collectible' && inside && !this.collected.has(o.id)) {
        this.collected.add(o.id); this.enabled.set(o.id,false); events.push([o,'collected']);
      } else if (o.type === 'trigger') {
        // Defer the whole entry event, including any one-shot activation rules.
        if (inside && this.spawnGoals.has(o.id)) this.mustReenter = true;
        else if (inside && !wasInside) events.push([o,'enter']);
        if (!inside && wasInside) events.push([o,'leave']);
      }
    }
    for (const [o,event] of events) {
      for (const rule of o.rules) {
        if (this.won) break;
        if (rule.event === event) this.act(rule.action, o.id);
      }
    }
    // Check goals after pickups/actions so a final pickup inside a goal can unlock it.
    for (const o of this.definitions) if (!this.won && o.type === 'goal' && this.enabled.get(o.id) && this.inside.get(o.id)) {
      if (this.isGoalLocked(o)) {
        this.goalLocked = true;
        if (o.requireCheckpoints && this.nextCheckpoint) this.checkpointLocked = true;
      }
      else if (this.spawnGoals.has(o.id)) this.mustReenter = true;
      else this.finish(o.id);
    }
    if (this.goalLocked && !this.won) this.ruleMessage = '';
  }
}

export function pickupHint(object, count = 0, total = 1) {
  const name = object.scanCopy ? 'scan item' : COLLECTIBLE_SHAPES[object.shape]?.toLowerCase();
  return total === 1 ? `collect the ${name || 'gold gem'}` : `collect ${name || 'gem'} ${count + 1} of ${total}`;
}

// A compass for a single pickup and its return goal. Derive the direction from
// live coordinates so moving the player or reopening an export cannot stale it.
export function simpleGameHint(session, player) {
  if (session.won || session.total !== 1 ||
      session.definitions.filter(o => o.type !== 'enemy' && o.type !== 'checkpoint' && o.type !== 'launchpad').length !== 2) return '';
  const goal = session.definitions.find(o => o.type === 'goal');
  if (!goal?.requireAll || !session.enabled.get(goal.id)) return '';
  const returning = session.collected.size > 0;
  if (returning && goal.requireCheckpoints && session.nextCheckpoint) return '';
  const target = returning ? goal : session.definitions.find(o => o.type === 'collectible');
  if (!session.enabled.get(target.id)) return '';
  const dx = target.position[0] - player.x, dz = target.position[2] - player.z;
  if (Math.hypot(dx,dz) < 0.1) return '';
  const key = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'D →' : 'A ←') : (dz > 0 ? 'S ↓' : 'W ↑');
  return returning ? `Press ${key} to return to the green goal.` : `Press ${key} to ${pickupHint(target)}.`;
}
