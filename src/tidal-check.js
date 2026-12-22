import {radiusAt,segments} from './surface-rules.js';

// Validate buffers, not screenshots or the draft's description. Visual
// repairs share the same allowance as gameplay repairs and never edit a goal.
export function auditTide({group,rule,boards,quality},history=[]) {
  const issue=message=>{throw Error('Open · '+message+' Draft unchanged.');};
  const fix=(message,apply)=>{
    if(history.length>=2) issue(message);
    apply();
    history.push(message);
  };
  const sources=new Set();
  const unique=name=>{
    if(sources.has(name)) issue('Duplicate '+name);
    sources.add(name);
  };
  const lampOwners=new Set();
  group.traverse(o=>{
    if (['Tidal water','Coastal sky','Tidal lighthouse','Beacon halo'].includes(o.name)) unique(o.name);
    if (o.name==='Guide lamp') {
      if (![...boards.values()].includes(o.parent)) issue('Unattached guide lamp.');
      if (lampOwners.has(o.parent)) issue('Duplicate guide lamp.');
      lampOwners.add(o.parent);
      if (Math.abs(o.position.x)<.78 || Math.abs(o.position.z)>.26)
        fix('Guide lamp moved clear of the route.',()=>o.position.set(1.033,.1,0));
    }
    if (o.isPointLight) {
      unique(o.getWorldPosition(o.position.clone()).toArray().join(','));
      if (o.intensity>3) fix('Limited a local light.',()=>{o.intensity=3;});
    }
    if (o.isMesh && !o.material) issue('Missing material.');
    if (o.material) for (const t of [o.material.map,o.material.normalMap,o.material.roughnessMap])
      if(t && !(t.image?.width && t.image?.height && t.image?.data?.length)) issue('Incomplete local texture.');
  });
  if(!sources.has('Tidal water')||!sources.has('Coastal sky')) issue('Missing water or sky.');
  if(rule.kind==='shrink') {
    const turf=group.getObjectByName('Tidal turf')?.geometry;
    const p=turf?.attributes.position;
    if(!p || p.count!==3*segments*(1+2*rule.count)) issue('Missing ground surface.');
    // Compare each ring to the exact vertices that generated the collision mesh.
    for(let i=0;i<rule.count+1;i++){
      const start=i===rule.count?0:3*segments*(1+2*(rule.count-i-1));
      for(let j=0;j<segments;j++){
        const k=start+j*(i===rule.count?3:6),a=2*Math.PI*j/segments,r=radiusAt(rule,i);
        if(Math.hypot(p.getX(k)-r*Math.cos(a),p.getY(k),p.getZ(k)-r*Math.sin(a))>.0001)
          issue('The visible edge differs from the supporting ground.');
      }
    }
  } else for(const part of boards.values()) {
    const slab=part.getObjectByName('Worn timber');
    if (!slab?.material.map) issue('Missing wooden surface.');
  }
  return true;
}
