import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runtimePath } from '../scripts/vision/ready.mjs';
import { enhanceGLB } from '../scripts/vision/texture-glb.mjs';
import { enhanceImage, textureReady } from '../scripts/vision/texture.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const words = values => Buffer.from(new Uint32Array(values).buffer);
const align = (bytes, value) => Buffer.concat([bytes, Buffer.alloc((4-bytes.length%4)%4, value)]);

function triangle(image = png, mimeType = 'image/png', edit = () => {}) {
  const geometry = Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0,0,0,1,0,0,1]).buffer);
  const bin = align(Buffer.concat([geometry, image]),0);
  const doc = {
    asset:{version:'2.0'}, scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0,TEXCOORD_0:1}, material:0}]}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]},
      {bufferView:1,componentType:5126,count:3,type:'VEC2'}],
    bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:24},
      {buffer:0,byteOffset:60,byteLength:image.length}],
    images:[{bufferView:2,mimeType}], textures:[{source:0,sampler:0}], samplers:[{wrapS:33071}],
    materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0}}, occlusionTexture:{index:0}},
      {pbrMetallicRoughness:{baseColorTexture:{index:0}}}],
    buffers:[{byteLength:60+image.length}],
  };
  edit(doc);
  const json = align(Buffer.from(JSON.stringify(doc)),32);
  return Buffer.concat([words([0x46546c67,2,28+json.length+bin.length,json.length,0x4e4f534a]),
    json, words([bin.length,0x004e4942]), bin]);
}

function unpack(value) {
  const bytes = Buffer.from(value);
  const end = 20 + bytes.readUInt32LE(12);
  expect(bytes.readUInt32LE(8)).toBe(bytes.length);
  expect(bytes.readUInt32LE(end)).toBe(bytes.length-end-8);
  const doc = JSON.parse(bytes.subarray(20,end));
  const bin = bytes.subarray(end+8);
  const {byteOffset,byteLength} = doc.bufferViews.at(-1);
  expect(byteOffset%4).toBe(0);
  return {doc,bin,image:bin.subarray(byteOffset,byteOffset+byteLength)};
}

test('enhancement reuses one colour image, leaves shared non-colour channels and geometry untouched', async () => {
  const input = triangle(), original = Buffer.from(input);
  let calls = 0;
  const result = await enhanceGLB(input, (data, format) => {
    expect(format).toBe('png');
    expect(Buffer.from(data).equals(png)).toBe(true);
    calls++;
    return png;
  });
  expect(calls).toBe(1);
  const before = unpack(original), {doc,bin,image} = unpack(result);
  expect(input.equals(original)).toBe(true);
  expect(bin.subarray(0,before.bin.length).equals(before.bin)).toBe(true);
  expect(doc.meshes).toEqual(before.doc.meshes);
  expect(doc.accessors).toEqual(before.doc.accessors);
  expect(image.equals(png)).toBe(true);
  expect(doc.textures).toEqual([{source:0,sampler:0},{source:1,sampler:0}]);
  expect(doc.materials.map(m => m.pbrMetallicRoughness.baseColorTexture.index)).toEqual([1,1]);
  expect(doc.materials[0].occlusionTexture.index).toBe(0);
});

test('browser typed array views preserve offsets, UTF-8 names, image boundaries and binary padding', async () => {
  const name = 'Café auf der Insel 🌳';
  const glb = triangle(png, 'image/png', d => { d.nodes[0].name = name; });
  const wrapped = new Uint8Array(glb.length + 23).fill(0x99);
  wrapped.set(glb,9);
  const input = wrapped.subarray(9,9+glb.length);
  const result = await enhanceGLB(input, async (data,format) => {
    expect(data.constructor).toBe(Uint8Array);
    expect(format).toBe('png');
    expect(Buffer.from(await new Response(data).arrayBuffer()).equals(png)).toBe(true);
    return Uint8Array.from(png);
  });
  expect(result.constructor).toBe(Uint8Array);
  expect(result.buffer.byteLength).toBe(result.byteLength);
  const {doc,image} = unpack(result);
  expect(doc.nodes[0].name).toBe(name);
  expect(image.equals(png)).toBe(true);
  expect(Buffer.from(input).equals(glb)).toBe(true);
  for (const bad of [new Uint8Array(), Uint8Array.of(255,216,255), '<html>', png.buffer]) {
    await expect(enhanceGLB(input, () => bad)).rejects.toThrow(/unexpected format/);
  }
});

test('worker import is inert without a runtime and validates image types before loading optional modules', async ({}, info) => {
  const previous = process.env.AGC_VISION_HOME;
  try {
    process.env.AGC_VISION_HOME = info.outputPath('absent');
    expect(textureReady()).toBe(false);
    for (const [data,format] of [[png,'jpeg'],[png,'svg'],[triangle(),'png'],['https://example.org','png']]) {
      await expect(enhanceImage(data,format)).rejects.toThrow(/JPEG or PNG/);
    }
    await expect(enhanceImage(png,'png')).rejects.toThrow(/setup.mjs/);
  } finally {
    if (previous === undefined) delete process.env.AGC_VISION_HOME;
    else process.env.AGC_VISION_HOME = previous;
  }
});

test('bad GLB, external resources and unsafe image ranges fail before invoking a decoder', async () => {
  let calls = 0;
  for (const bytes of [triangle().subarray(0,52), triangle(png, 'image/jpeg'),
    ...[
      d => d.images[0].uri = 'https://example.invalid/image.jpg',
      d => d.buffers[0].uri = 'file:///any',
      d => d.bufferViews[2].byteLength++,
      d => d.bufferViews[2].byteOffset = -1,
      d => d.textures[0].extensions = {KHR_texture_basisu:{source:0}},
      d => {
        d.textures.push({source:1});
        d.materials[1].pbrMetallicRoughness.baseColorTexture.index = 1;
      },
      d => d.materials = [],
      d => d.materials = Array.from({length:9}, (_,i) => {
        d.textures[i] = {source:i};
        return {pbrMetallicRoughness:{baseColorTexture:{index:i}}};
      }),
    ].map(edit => triangle(png, 'image/png', edit))]) {
    await expect(enhanceGLB(bytes, () => { calls++; return png; })).rejects.toThrow();
  }
  expect(calls).toBe(0);
});

test('model setup rejects a same-size corrupt weight file offline and preserves it', async ({}, info) => {
  const cli = fileURLToPath(new URL('../scripts/vision/texture.mjs', import.meta.url));
  const offline = info.outputPath('reject-network.mjs'), path = info.outputPath('super-resolution-10.onnx');
  const data = Buffer.alloc(240078);
  await writeFile(path, data);
  await writeFile(offline, 'globalThis.fetch = async () => { throw Error("Unexpected network access"); };');
  const result = spawnSync(process.execPath, ['--import',offline,cli,'--install'], {
    encoding:'utf8', timeout:10000, env:{...process.env,AGC_VISION_HOME:info.outputDir},
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('SHA-256');
  expect((await readFile(path)).equals(data)).toBe(true);
});

// Optional local smoke test after explicit setup. CI never downloads any assets.
test('offline ESPCN CLI enhances native and doubled PNG and JPEG maps without replacing files', async ({}, info) => {
  test.skip(process.env.AGC_TEST_TEXTURE !== '1', 'Needs the local model and runtime');
  const sharp = createRequire(join(runtimePath(),'package.json'))('sharp');
  const cli = fileURLToPath(new URL('../scripts/vision/texture.mjs', import.meta.url));
  const offline = info.outputPath('offline.mjs');
  await writeFile(offline, 'globalThis.fetch = async () => { throw Error("Unexpected network access"); };');
  const run = (...args) => spawnSync(process.execPath, ['--import',offline,cli,...args], {encoding:'utf8',timeout:15000});
  const worker = info.outputPath('isolated.mjs');
  await writeFile(worker, [
    "import { readFile } from 'node:fs/promises';",
    "import { enhanceImage, textureReady } from " + JSON.stringify(new URL('../scripts/vision/texture.mjs',import.meta.url).href) + ";",
    "if (!textureReady()) throw Error('Expected an installed runtime');",
    "const output = await enhanceImage(await readFile(process.argv[2]),process.argv[3]);",
    "if (!Buffer.isBuffer(output)) throw Error('Expected binary result');",
    "process.stdout.write(output);",
  ].join('\n'));
  const atlas = await sharp({create:{width:8192,height:211,channels:4,background:'#38343999'}}).png().toBuffer();
  const source = info.outputPath('large.glb'), target = info.outputPath('large-result.glb');
  await writeFile(source, triangle(atlas));
  const native = run(source,target);
  expect(native.status,native.stderr).toBe(0);
  const texture = sharp(unpack(await readFile(target)).image);
  expect(await texture.metadata()).toMatchObject({width:8192,height:211,format:'png'});
  expect((await texture.raw().toBuffer()).every((v,i) => i%4 !== 3 || v === 153)).toBe(true);
  const width = 235, height = 217;
  const data = Buffer.from(Uint8Array.from({length:width*height*4}, (_,i) => {
    const x = (i>>2)%width, y = Math.floor((i>>2)/width);
    return [x, y, ((x+y)%27)*9, Math.min(255,x*3)][i%4];
  }));
  for (const format of ['png','jpeg']) {
    const image = await sharp(data,{raw:{width,height,channels:4}}).toFormat(format).toBuffer();
    const bytes = triangle(image,'image/'+format);
    const input = info.outputPath(format+' source.glb'), output = info.outputPath(format+' result.glb');
    await writeFile(input, bytes);
    const result = run(input,output);
    expect(result.status,result.stderr).toBe(0);
    const enhanced = await readFile(output);
    const before = unpack(bytes), after = unpack(enhanced);
    expect(after.bin.subarray(0,before.bin.length).equals(before.bin)).toBe(true);
    expect(after.doc.materials[0].occlusionTexture.index).toBe(0);
    const imageFile = info.outputPath('map.'+format);
    await writeFile(imageFile,image);
    const direct = spawnSync(process.execPath, ['--import',offline,worker,imageFile,format], {
      timeout:15000, maxBuffer:2*1024*1024,
    });
    expect(direct.status,direct.stderr.toString()).toBe(0);
    expect(direct.stdout.equals(after.image)).toBe(true);
    const texture = sharp(after.image);
    expect(await texture.metadata()).toMatchObject({width:width*2,height:height*2,format});
    if (format === 'png') {
      const predicted = await texture.raw().toBuffer();
      const cubic = await sharp(image).resize(width*2,height*2,{kernel:'cubic'}).raw().toBuffer();
      expect(predicted.equals(cubic)).toBe(false);
      expect(predicted.every((v,i) => i%4 !== 3 || v === cubic[i])).toBe(true);
    }
    expect(run(input,output).status).toBe(1);
    expect(run(input,input).status).toBe(1);
    expect((await readFile(input)).equals(bytes)).toBe(true);
    expect((await readFile(output)).equals(enhanced)).toBe(true);
  }
});
