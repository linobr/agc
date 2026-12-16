// Only fixed labels, counts and bounded settings. An imported project
// cannot insert its names, file paths or text into the shared summary.
export function gameSummary({ definitions, scenery, walk, timeLimit, presentation }) {
  const active = definitions.filter(item => item.enabled);
  const parts = [];
  function count(n, label, plural = label + 's') {
    if (n) parts.push(n + ' ' + (n === 1 ? label : plural));
  }
  for (const [type, label] of [['goal','goal'], ['collectible','pickup'], ['launchpad','jump pad'],
    ['checkpoint','checkpoint'], ['trigger','trigger']])
    count(active.filter(o => o.type === type).length, label);
  for (const role of ['guard', 'patrol', 'chase'])
    count(active.filter(o => o.type === 'enemy' && o.behavior === role).length, role === 'chase' ? 'chaser' : role);
  if (!parts.length) parts.push('no active gameplay objects');
  count(active.filter(o => o.scanCopy).length, 'scan copy', 'scan copies');
  count(scenery.length, 'decoration');
  if (walk?.bridgePath?.length) parts.push('walkable bridge');
  if (walk?.portals?.length) parts.push('portals');
  if (Number.isInteger(timeLimit) && timeLimit > 0 && timeLimit <= 600) parts.push(timeLimit + ' s timer');
  if (presentation?.lighting === 'moonlight') parts.push('night');
  if (active.some(o => o.type === 'goal' && o.requireAll)) parts.push('collect all pickups to finish');
  return parts.join(', ') + '.';
}
