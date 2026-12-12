// Rebuild the public example with "node scripts/build-island.js".
// Everything is modelled here, in metres. No scans or external assets are used.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { DEFAULT_CLEANUP, DEFAULT_PRESENTATION } from '../src/scan-cleanup.js';
import { DEFAULT_WALK, parseProject } from '../src/project.js';

const parts = [];
function add(geometry, color, x, y, z, yaw = 0) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  g.rotateY(yaw).translate(x, y, z);
  g.computeVertexNormals();
  const tint = new THREE.Color(color);
  const colors = new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
  for (let i = 0; i < colors.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
  g.setAttribute('color', colors);
  parts.push(g);
}
const box = (x,y,z,w,h,d,color,yaw) => add(new THREE.BoxGeometry(w,h,d),color,x,y,z,yaw);
const column = (x,y,z,top,base,h,color,n = 10) =>
  add(new THREE.CylinderGeometry(top,base,h,n),color,x,y,z);
const stone = (x,y,z,s,color) =>
  add(new THREE.DodecahedronGeometry(s).scale(1,0.76,0.86),color,x,y,z,x);

// Two chamfered banks, a shallow channel and a short wooden footbridge.
function bank(side, width, inner, outer, base, height, color) {
  const shape = new THREE.Shape();
  const w = width/2, v = outer - 1.7;
  shape.moveTo(-w,inner);
  for (const [x,y] of [[w,inner],[w,v],[w-1.7,outer],[1-w+0.7,outer],[-w,v]]) shape.lineTo(x,y);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false}).rotateX(-Math.PI/2);
  add(g,color,0,base,0,side > 0 ? Math.PI : 0);
}
for (const side of [-1,1]) {
  bank(side,10.4,0.85,5.65,0,0.75,0x3c5259);
  bank(side,11,0.95,5.96,0.72,0.91,0x986849);
  bank(side,11.18,1.04,6.08,1.51,0.30,0x44794a);
  bank(side,11.3,1.03,6.15,1.79,0.21,0x90bf54);
  // Match the bridge deck edges exactly so both banks share one route.
  add(new THREE.PlaneGeometry(2.1,3.78).rotateX(-Math.PI/2),0xd7b77a,0,2.012,side*3.195);
}
box(0,0.78,0,10.85,1.54,2.21,0x158e9a);
box(0,1.56,0,11.04,0.14,2.21,0x28ced1);
for (const side of [-1,1]) {
  for (let i = 0; i < 9; i++) {
    box(side*(1.55+i*0.43),1.633,Math.sin(i*5)*0.76,0.28+i%3*0.13,0.01,0.066,0x91f4e8);
    box(side*5.51,1.1,0.22*(i-4),0.11,1+Math.sin(i)*0.34,0.23,i%2 ? 0x55deed : 0x29b7ce);
  }
  for (const z of [-1.32,1.32]) {
    box(side*1.07,2.19,z,0.19,1.15,0.19,0x754330);
    box(side*1.07,2.75,z,0.24,0.11,0.24,0xe5b474);
  }
  box(side*1.07,2.6,0,0.12,0.16,2.64,0xb77841);
  box(side*1.07,2.28,0,0.1,0.09,2.64,0x986039);
}
box(0,1.88,0,2.1,0.24,2.61,0x874a28);
for(let i=0;i<9;i++)
  add(new THREE.PlaneGeometry(2.1,0.29).rotateX(-Math.PI/2),i%2 ? 0xd19a55 : 0xca8542,0,2.012,(i-4)*0.29);

function pine(x,z,s) {
  column(x,2+0.44*s,z,0.14*s,0.20*s,0.88*s,0x663e2b,6);
  for(const [i,color] of [0x105344,0x117359,0x2a9468].entries()) {
    column(x,2+(1.24+0.61*i)*s,z,0,(0.99-0.14*i)*s,1.58*s,color,8);
  }
}
for(const tree of [
  [-4.1,-2.4,1.08],[-3.2,-4.24,1.52],[-1.55,-4.95,0.84],[1.46,-5.02,0.54],
  [4.44,-2,0.7],[-2.75,2.38,0.96],[-4.42,3.57,0.66],[4.23,2.04,1.03],[3.1,3,0.62],
]) pine(...tree);
for(const [x,z,s] of [[-4,-1.55,0.6],[4,-1.65,0.48],[3,1.68,0.55],[-3.62,4.18,0.63],
  [2.73,4.78,0.51],[-1.84,-3.5,0.32],[4.12,-3.84,0.7],[-4.6,2.2,0.47]]) {
  stone(x,2.08,z,s,0x647876);
  stone(x-0.44,2.08,z+0.22,s*0.65,0x9da695);
}
for (let i=0;i<40;i++) {
  const x = (i%2 ? 1:-1)*(1.4+((i*31)%27)*0.11);
  const z = (i%4<2 ? 1:-1)*(1.5+((i*13)%31)*0.124);
  column(x,2.13,z,0,0.14,0.32,i%3 ? 0x5f983d : 0xe5b634,5);
  column(x+0.14,2.09,z+0.06,0,0.11,0.22,0x438740,5);
}

// A striped lighthouse with a lookout deck, lantern and pennant.
const coral = 0xe84d31, cream = 0xffecc4, slate = 0x173443;
column(2.72,2.15,-3.66,1.18,1.35,0.3,slate);
for(let i=0;i<5;i++)
  column(2.72,2.72+i*0.84,-3.66,1.02-(i+1)*0.08,1.02-i*0.08,0.84,i%2 ? coral : cream);
box(2.72,2.78,-2.7,0.57,1.22,0.19,slate);
for(let i=0;i<3;i++) box(2.72,4.1+i*0.86,-2.81-i*0.08,0.26,0.38,0.1,slate);
column(2.72,6.56,-3.66,0.98,0.84,0.24,slate);
column(2.72,7.1,-3.66,0.54,0.54,0.98,0xffb836);
for(let i=0;i<6;i++) box(2.72+Math.sin(i*Math.PI/3)*0.55,7.12,-3.66+Math.cos(i*Math.PI/3)*0.55,0.078,1,0.078,slate);
column(2.72,7.86,-3.66,0.1,0.86,0.66,coral);
column(2.72,8.51,-3.66,0.042,0.048,1.1,slate);
box(3.22,8.82,-3.66,1,0.48,0.045,coral);

// Use Three's binary exporter on Node, where Blob lacks a FileReader wrapper.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
const island = new THREE.Mesh(mergeGeometries(parts),new THREE.MeshStandardMaterial({vertexColors:true}));
const bytes = Buffer.from(await new GLTFExporter().parseAsync(island,{binary:true}));
const pose = {position:[0,0,0],quaternion:[0,0,0,1],scale:[1,1,1]};
const project = {
  format:'agc-project', version:5, presentation:DEFAULT_PRESENTATION,
  gameplay:[
    { id:'beacon', type:'collectible', name:'Sun crystal', enabled:true,
      position:[0,2.94,-2.7], size:[0.8,1.1,0.8],
      rules:[] },
    { id:'home', type:'goal', name:'Bridge entrance', enabled:true,
      position:[0,3.02,2.7], size:[2,2,1.7], requireAll:true, rules:[] },
  ],
  walk:{ ...DEFAULT_WALK, spawnMode:'manual', spawn:[0,2.05,2.7] },
  objects:[{ id:'island', name:'Pine Island', kind:'model', bodyType:'static', collider:'box',
    transform:pose, initial:pose, cleanup:DEFAULT_CLEANUP,
    source:{fileName:'pine-island.glb',byteLength:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')} }],
  editor:{selectedId:null,tool:'select',collidersVisible:false,
    camera:{position:[11,14,17],target:[0,3.15,0],near:0.025,far:500}},
};
const text = JSON.stringify(project,null,2) + '\n';
parseProject(text);
const target = name => new URL('../public/examples/' + name,import.meta.url);
await writeFile(target('pine-island.glb'),bytes);
await writeFile(target('pine-island.agc'),text);
console.log('Pine Island:', bytes.length, 'bytes,', island.geometry.attributes.position.count / 3, 'triangles');
