// Only blocked chasers search. Anchor the local grid at the enemy so even
// a sentry standing against a wall can start a detour.
const cell = .4;
const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const maxNodes = 160;

// Keep only turns. The nearest turn is at the end of the stack.
function turns(node) {
  const route = [];
  let direction;
  for (; node.parent; node = node.parent) {
    if (direction !== node.direction) route.push(node.point);
    direction = node.direction;
  }
  return route;
}

// Bounded weighted best-first search. A small preference for continuing
// straight avoids a staircase of right-angle turns on an open deck.
// Yield before each support test so dense scans cannot block a whole tick.
function* search(start, goal, walk, enemy, onGround) {
  const open = [{ point: start, x: 0, z: 0, cost: 0, score: 0 }];
  const visited = new Set(['0,0']);
  const [homeX, , homeZ] = enemy.position;
  for (let i = 0; open.length && i < maxNodes; i++) {
    let best = 0;
    for (let j = 1; j < open.length; j++) if (open[j].score < open[best].score) best = j;
    const [current] = open.splice(best, 1);
    for (const direction of directions) {
      const [dx, dz] = direction;
      const x = current.x + dx, z = current.z + dz, key = x + ',' + z;
      if (visited.has(key)) continue;
      const point = current.point.clone();
      const endX = point.x + dx * cell, endZ = point.z + dz * cell;
      if (Math.hypot(endX - homeX, endZ - homeZ) > enemy.radius + 1e-6) continue;
      // Match the runtime's maximum 20 cm stride, including across seams.
      point.x += dx * cell / 2;
      point.z += dz * cell / 2;
      yield;
      if (!onGround(point, walk)) continue;
      point.x = endX;
      point.z = endZ;
      yield;
      if (!onGround(point, walk)) continue;
      visited.add(key);
      const cost = current.cost + cell + (current.direction === direction ? 0 : .08);
      const remaining = Math.abs(goal.x - point.x) + Math.abs(goal.z - point.z);
      const next = { x, z, point, direction, parent: current, cost, score: cost + 1.35 * remaining };
      if (Math.hypot(point.x - goal.x, point.z - goal.z) < .3) return turns(next);
      open.push(next);
    }
  }
  return [];
}

export function startDetour(position, target, chasing, walk, enemy, onGround) {
  const goal = { x: target.x, z: target.z };
  return {
    goal, chasing, walk, search: search(position.clone(), goal, walk, enemy, onGround),
    probesPerSecond: walk.triangles?.length > 10000 ? 120 : 480, credit: 0,
  };
}

export function advanceDetour(nav, dt) {
  nav.credit += dt * nav.probesPerSecond;
  while (nav.credit >= 1) {
    nav.credit--;
    const step = nav.search.next();
    if (step.done) {
      nav.search = null;
      nav.route = step.value;
      return;
    }
  }
}

export function detourTarget(state, goal, chasing, walk) {
  const nav = state.detour;
  if (!nav) return goal;
  const blocked = nav.route?.length === 0;
  if (nav.chasing !== chasing || nav.walk !== walk ||
      Math.hypot(nav.goal.x - goal.x, nav.goal.z - goal.z) > (blocked ? .25 : 1.5)) {
    state.detour = null;
    return goal;
  }
  // Don't keep restarting an unsuccessful search for a stationary target.
  if (nav.search || blocked) return null;
  const next = nav.route.at(-1);
  if (Math.hypot(next.x - state.position.x, next.z - state.position.z) > 1e-6) return next;
  nav.route.pop();
  if (nav.route.length) return nav.route.at(-1);
  state.detour = null;
  return goal;
}
