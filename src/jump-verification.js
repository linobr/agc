import { GameSession } from './gameplay.js';
import { WalkPlayer } from './walk.js';

function playRound(walk, definitions, dx, dz, delay, budget) {
  const player = new WalkPlayer(walk, definitions);
  const session = new GameSession(definitions, () => 0);
  // Start exactly like Game Test. A respawn grants two seconds of immunity
  // and would hide contact with an enemy on the way to the pad.
  let picked = -1;
  // Use the same fixed time step as Game Test. Do not accept a pickup
  // collected from adjacent high ground before the pad actually fires.
  for(let i=0;i<700 && budget.steps>0;i++) {
    budget.steps--;
    const dir = i<48 ? 0 : picked<0 || i<picked+delay ? 1 : -1;
    player.step(1/120,dir*dx,dir*dz);
    if (budget.contacts !== undefined && budget.contacts <= 0) return false;
    if (session.tick(player.position,1/120,walk,player.grounded) === 'caught') return false;
    if (budget.contacts !== undefined && budget.contacts <= 0) return false;
    if (player.respawnVersion!==1 || player.launchVersion>1) return false;
    if (picked<0 && session.collected.size) {
      if (!player.launchVersion || player.grounded) return false;
      picked=i;
    }
    if (picked<0 && (i>290 || player.launchVersion && player.grounded)) return false;
    if (session.won) return picked>=0 && player.launchVersion===1;
  }
  return false;
}

// Test both an immediate turn and a short reaction delay with the live
// controller. The generator shares its step budget across all candidate sites.
export function verifyJumpRoundTrip(walk, definitions, dx, dz, budget) {
  return [0,36].every(delay => playRound(walk, definitions, dx, dz, delay, budget));
}

const checks = new WeakMap();
const same = (a,b) => Math.abs(a-b) < 1e-5;

// Keep one pad, airborne pickup and return goal. Simulate any extra enemies
// and checkpoints too, so a guard blocking the run invalidates the proof.
// No project flag, label or object name is trusted as evidence of playability.
export function verifiedJumpPickup(walk, definitions, pickup) {
  if (pickup.type !== 'collectible' || !definitions.includes(pickup) ||
      definitions.filter(o => o.type !== 'enemy' && o.type !== 'checkpoint').length !== 3 ||
      definitions.some(o => !o.enabled || o.rules.length) ||
      walk.portals?.length || walk.bridgePath || !walk.nearby || !walk.spawn?.clone) return false;
  const pad = definitions.find(o => o.type === 'launchpad');
  const goal = definitions.find(o => o.type === 'goal');
  if (!pad?.surface || !goal?.requireAll) return false;
  const { spawn } = walk;
  const [x,,z] = pad.position;
  const dx = same(x,spawn.x) ? 0 : Math.sign(x-spawn.x);
  const dz = same(z,spawn.z) ? 0 : Math.sign(z-spawn.z);
  // The generator always starts a straight run along one movement axis.
  if (Math.abs(dx)+Math.abs(dz) !== 1 ||
      !same(x,pickup.position[0]) || !same(z,pickup.position[2]) ||
      !same(spawn.x,goal.position[0]) || !same(spawn.z,goal.position[2])) return false;

  // Rebuilt walk surfaces have a new identity. The spawn, pad, item or goal
  // can also change in place, so include their current values in the key.
  const key = JSON.stringify([spawn, walk.slopeCos, walk.stepHeight, definitions]);
  const previous = checks.get(walk);
  if (previous?.key === key && previous.nearby === walk.nearby) return previous.won;
  const budget = { steps:1400, contacts:650000 };
  const trial = { ...walk, nearby(point) {
    const triangles = walk.nearby(point);
    budget.contacts -= triangles.length;
    return triangles;
  } };
  const won = verifyJumpRoundTrip(trial, definitions, dx, dz, budget);
  checks.set(walk, { key, nearby:walk.nearby, won });
  return won;
}
