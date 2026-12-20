import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, Color, DoubleSide } from 'three';

// A single non-colliding backdrop below the playable banks. The open
// channel remains a real fall in both the editor and the offline player.
export function riverScene(layout, source) {
  const sand=source.includes('-desert-'), snow=source.includes('-mountain-');
  const positions=[], colors=[], tint=new Color();
  function tri(a,b,c,hex,light=1) {
    positions.push(...a,...b,...c);
    tint.setHex(hex).multiplyScalar(light);
    for(let j=0;j<3;j++) colors.push(tint.r,tint.g,tint.b);
  }
  const water=-2.2;
  const {entry,exit}=layout;
  for(let j=0;j<16;j++) {
    const z=entry+2-j*.75;
    const a=[-45,water,z], b=[45,water,z], c=[45,water,z-.75], d=[-45,water,z-.75];
    tri(a,b,c,0x196e90,.78+(j%5)*.056);
    tri(c,d,a,0x186588,1+(j%3)*.045);
    for(let k=0;k<10;k++) {
      const x=-16+k*3.3+((j*7+k)%9)*.32;
      tri([x,water+.02,z],[x+.38,water+.02,z-.1],[x+1.4,water+.02,z-.01],0x6dc5cb);
    }
  }
  // Faceted banks, darker at the waterline.
  for(const z of [entry,exit]) {
    for(let i=-7;i<7;i++) {
      const out=z===entry?-.23:.23;
      const a=[i,0,z], b=[i+1,0,z], c=[i+1,-2.4,z+out], d=[i,-2.4,z+out];
      tri(a,b,d,sand?0xad5e3c:0x625649,.85+Math.abs(i%4)*.08);
      tri(b,c,d,sand?0x7e4332:0x43424a);
    }
  }
  function peak(x,y,z,r,h,color) {
    const point=i=>[x+r*Math.cos(i*Math.PI/4),y,z+r*Math.sin(i*Math.PI/4)];
    for(let i=0;i<8;i++) tri(point(i),point(i+1),[x,y+h,z],color,.82+i%3*.09);
  }
  for(let i=0;i<25;i++) {
    const a=i*2*Math.PI/25, r=24+i%4;
    const x=Math.cos(a)*r,z=-16+Math.sin(a)*r;
    peak(x,-4,z,8+i%3,6+(i*13)%6,sand?0xd47e46:snow?0x91aabb:0x669689);
  }
  if(source.includes('-forest-')) {
    for(const side of [-1,1]) for(let i=0;i<32;i++) {
      const x=side*(8+(i*7)%6), z=1-i*1.18;
      if(z<entry+1 && z>exit-1) continue;
      const h=3+((i*29+side)%11)*.29;
      peak(x,-2,z,2.1,h,0x205446);
      peak(x,h*.4-1,z,1.45,h*.75,0x347e5a);
    }
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return new Mesh(geometry,new MeshStandardMaterial({vertexColors:true,side:DoubleSide,flatShading:true}));
}
