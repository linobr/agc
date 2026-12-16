// Replay the same cardinal inputs as the crossing check. The walk controller
// still owns position, collisions and gravity, including during a turn.
export function bridgeGuide(waypoints, returning = false, portal = null) {
  if (!Array.isArray(waypoints) || waypoints.length < 2 || waypoints.length > 4 ||
      !waypoints.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)))
    throw new Error('Preview a walkable connection before following its route.');

  // Through a paired portal the verified walk is a straight line. Keep
  // walking in the same direction and let collision handling do the crossing.
  const path = portal ? [waypoints[0], waypoints.at(-1)] : waypoints;
  const points = path.map(([x, y, z]) => ({ x, y, z }));
  const expectedExit = portal && (returning ? portal.inside : portal.outside);
  let crossed = false;
  // Contact with a wall can nudge the player sideways through a doorway.
  // On the way back aim for the previous intended coordinate on this axis,
  // just as the reverse simulation did, not the incidental sideways drift.
  const last = { ...points[0] };
  const legs = points.slice(1).map((point, i) => {
    const from = points[i];
    const axis = Math.abs(point.x - from.x) > Math.abs(point.z - from.z) ? 'x' : 'z';
    const target = returning ? last[axis] : point[axis];
    if (Math.abs(point[axis] - last[axis]) < .01 || Math.abs(point[axis] - last[axis]) > (portal ? 128 : 64))
      throw new Error('The route has changed. Preview the connection again.');
    last[axis] = point[axis];
    return { axis, target };
  });
  if (returning) {
    legs.reverse();
    points.reverse();
  }

  const stop = () => { throw new Error('The route is blocked or you left the path. Walk manually or restart Walk Test.'); };
  let initial, index = 0, sign = 0, allowance, settle = 60, done = false;
  return player => {
    if (done) return null;
    const { position, grounded, respawnVersion, launchVersion, portalVersion } = player;
    initial ??= { player, respawnVersion, launchVersion, portalVersion };
    if (player !== initial.player || respawnVersion !== initial.respawnVersion ||
        launchVersion !== initial.launchVersion) stop();
    if (portalVersion !== initial.portalVersion) {
      if (!expectedExit || crossed || portalVersion !== initial.portalVersion + 1 ||
          player.lastPortal !== expectedExit) stop();
      crossed = true;
      initial.portalVersion = portalVersion;
    }

    for (;;) {
      const leg = legs[index];
      if (!sign) {
        const point = points[index];
        if (Math.hypot(position.x - point.x, position.z - point.z) > .3) stop();
        if (!grounded) {
          if (--settle < 0) stop();
          return { x: 0, z: 0 };
        }
        if (Math.abs(position.y - point.y) > .3) stop();
        if (!leg) {
          if (expectedExit && !crossed) stop();
          done = true;
          return null;
        }
        const distance = leg.target - position[leg.axis];
        sign = Math.sign(distance);
        // WalkPlayer covers 3 m/s in 120 fixed steps. Keep the same
        // allowance for slopes and contact adjustments as the planner.
        const skip = portal ? Math.abs(portal.outside[leg.axis] - portal.inside[leg.axis]) : 0;
        allowance = Math.ceil((Math.abs(distance) - skip) / .025) + 80;
      }
      if ((leg.target - position[leg.axis]) * sign < .0125) {
        index++;
        sign = 0;
        settle = 8;
        continue;
      }
      if (--allowance < 0) stop();
      return leg.axis === 'x' ? { x: sign, z: 0 } : { x: 0, z: sign };
    }
  };
}
