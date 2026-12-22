import { Group, Mesh, MeshStandardMaterial, CylinderGeometry, PlaneGeometry,
  BufferGeometry, Float32BufferAttribute, LineSegments, LineBasicMaterial } from 'three';
import { radiusAt, segments, boardName } from './surface-rules.js';

// Visuals consume the simulation's state. No decorative mesh supplies a floor.
export function surfaceView(run,objects,scene,camera) {
  const {island,rule}=run;
  const layer=new Group();
  const water=new Mesh(new PlaneGeometry(260,260),new MeshStandardMaterial({color:0x147da4,roughness:.85}));
  water.rotation.x=-Math.PI/2;
  water.position.y=-1.4;
  layer.add(water);
  const points=[];
  for(let i=1;i<=460;i++) {
    const x=25*Math.sin(i*91.3), z=23*Math.cos(i*37.8)-6;
    points.push(x,0,z,x+.1+(i%13)*.041,0,z+.026);
  }
  const foam=new LineSegments(new BufferGeometry().setAttribute('position',new Float32BufferAttribute(points,3)),
    new LineBasicMaterial({color:0xb4fff4,transparent:true,opacity:.58}));
  foam.position.y=-1.37;
  layer.add(foam);
  const bands=[],boards=[];
  let cliff;
  if (island) {
    cliff=new Mesh(new CylinderGeometry(1,.88,1.6,segments,1,true),
      new MeshStandardMaterial({color:0xac653c,flatShading:true}));
    cliff.position.y=-.8;
    layer.add(cliff);
    objects.find(o=>o.kind==='model').root.traverse(o=>{
      if(o.isMesh) bands.push({geometry:o.geometry,...o.geometry.drawRange});
    });
  } else {
    for (let i=0;i<rule.count;i++) {
      const {root,id}=objects.find(o=>o.kind==='primitive' && o.name===boardName(i));
      boards.push({root,id,visible:root.visible});
    }
  }
  scene.add(layer);
  let clock=0;
  return {
    update(dt,overhead) {
      clock+=dt;
      foam.position.x=Math.sin(clock*.55)*.65;
      if (island) {
        const left=rule.count-run.jumps;
        for (const band of bands) band.geometry.setDrawRange(0,segments*(1+2*left)*3);
        const r=radiusAt(rule,run.jumps);
        cliff.scale.set(r,1,r);
        // Fixed framing keeps the shrinking edge comparable on every jump.
        if (!overhead) return;
        const k=Math.max(1,1/camera.aspect);
        camera.position.set(0,16*k,10*k);
        camera.lookAt(0,0,0);
      } else for (const board of boards) board.root.visible=!run.released.has(board.id);
    },
    dispose(clean) {
      for (const {geometry,start,count} of bands) geometry.setDrawRange(start,count);
      for (const {root,visible} of boards) root.visible=visible;
      scene.remove(layer);
      clean(layer);
    },
  };
}
