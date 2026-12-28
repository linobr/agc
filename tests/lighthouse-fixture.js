// One Y-up mesh in metres. A level plinth supports a striped, tapered tower.
// Each band shares its perimeter with the next, including the lantern and roof.
export function lighthouseFixture() {
  const red=0xe63728, white=0xfff0d4, iron=0x203448, gold=0xffce44;
  const position=[], colour=[];
  const linear=byte=>Math.round(255*((byte+.055*255)/(1.055*255))**2.4);
  function triangle(a,b,c,tint) {
    for(const point of [a,b,c]) {
      position.push(...point);
      colour.push(linear(tint>>16),linear((tint>>8)&255),linear(tint&255),255);
    }
  }
  triangle([-2,0,2],[2,0,2],[2,0,-2],0x56827d);
  triangle([-2,0,2],[2,0,-2],[-2,0,-2],0x56827d);

  const sides=16;
  function ring(y,r) {
    return Array.from({length:sides},(_,i)=>{
      const angle=i*2*Math.PI/sides;
      return [r*Math.sin(angle),y,r*Math.cos(angle)];
    });
  }
  let lower=ring(0,.35);
  function band(y,r,tint) {
    const upper=ring(y,r);
    for(let i=0;i<sides;i++) {
      const j=(i+1)%sides, face=typeof tint==='function'?tint(i):tint;
      triangle(lower[i],lower[j],upper[i],face);
      if(r) triangle(lower[j],upper[j],upper[i],face);
    }
    lower=upper;
  }
  band(.09,.34,iron);
  band(.14,.29,white);
  band(.38,.27,i=>i===0?iron:white);
  band(.6,.25,red);
  band(.69,.24,white);
  band(.8,.23,i=>i%4===0?iron:white);
  band(.88,.22,white);
  band(1.1,.2,red);
  band(1.19,.19,white);
  band(1.24,.32,iron);
  band(1.3,.32,iron);
  band(1.32,.175,red);
  band(1.36,.175,iron);
  band(1.61,.175,i=>i%4===2?iron:gold);
  band(1.63,.24,iron);
  band(1.78,.035,red);
  band(1.84,0,iron);

  // Non-indexed hard edges and linear RGB bytes, no external resources.
  const xyz=Buffer.from(new Float32Array(position).buffer);
  const rgba=Buffer.from(colour);
  const count=position.length/3, size=xyz.length+rgba.length;
  const text=JSON.stringify({
    asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0,COLOR_0:1}}]}],
    buffers:[{byteLength:size}],
    bufferViews:[{buffer:0,byteLength:xyz.length},{buffer:0,byteOffset:xyz.length,byteLength:rgba.length}],
    accessors:[
      {bufferView:0,componentType:5126,count,type:'VEC3',min:[-2,0,-2],max:[2,Math.fround(1.84),2]},
      {bufferView:1,componentType:5121,count,type:'VEC4',normalized:true},
    ],
  });
  const json=Buffer.from(text.padEnd(Math.ceil(text.length/4)*4));
  const words=(...values)=>Buffer.from(new Uint32Array(values).buffer);
  const buffer=Buffer.concat([words(0x46546c67,2,28+json.length+size,json.length,0x4e4f534a),
    json,words(size,0x004e4942),xyz,rgba]);
  return {name:'lighthouse.glb',mimeType:'model/gltf-binary',buffer};
}
