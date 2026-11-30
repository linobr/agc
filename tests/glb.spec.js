import { expect, test } from "@playwright/test";
import { localGlbResourceURL, readLocalGlb } from "../src/glb.js";
import { roomFile } from "./fixture.js";

const jsonChunk = 0x4e4f534a;
const asset = { asset: { version: "2.0" } };

function chunk(type, bytes) {
  const padded = Math.ceil(bytes.length / 4) * 4;
  const data = Buffer.alloc(8 + padded, type === jsonChunk ? 0x20 : 0);
  data.writeUInt32LE(padded, 0);
  data.writeUInt32LE(type, 4);
  bytes.copy(data, 8);
  return data;
}

function glb(metadata, ...extraChunks) {
  const chunks = [chunk(jsonChunk, Buffer.from(JSON.stringify(metadata))), ...extraChunks];
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + chunks.reduce((sum, next) => sum + next.length, 0), 8);
  return toArrayBuffer(Buffer.concat([header, ...chunks]));
}

function toArrayBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

test("GLB preflight accepts the sample and skips a harmless unknown chunk", () => {
  expect(readLocalGlb(toArrayBuffer(roomFile().buffer)).meshes).toHaveLength(1);
  expect(readLocalGlb(glb(asset, chunk(0x1234, Buffer.alloc(4))))).toEqual(asset);
});

test("GLB preflight rejects ambiguous or incomplete container chunks", () => {
  const secondJson = chunk(jsonChunk, Buffer.from(JSON.stringify(asset)));
  expect(() => readLocalGlb(glb(asset, secondJson))).toThrow(/JSON chunk/);

  const incomplete = glb(asset);
  new DataView(incomplete).setUint32(12, incomplete.byteLength, true);
  expect(() => readLocalGlb(incomplete)).toThrow(/chunk length/);
});

test("GLB resources stay embedded during preflight and loader URL resolution", () => {
  expect(() => readLocalGlb(glb({ ...asset, images: [{ uri: "texture.png" }] }))).toThrow(/external file/);
  expect(() => localGlbResourceURL("https://example.invalid/texture.png")).toThrow(/external file/);
  expect(localGlbResourceURL("data:image/png;base64,")).toBe("data:image/png;base64,");
  expect(localGlbResourceURL("blob:local-image")).toBe("blob:local-image");
});

test("GLB preflight enforces buffer and allocation bounds before decoding", () => {
  const binary = chunk(0x004e4942, Buffer.alloc(4));
  const outOfRange = { ...asset, buffers: [{ byteLength: 4 }], bufferViews: [{ buffer: 0, byteLength: 5 }] };
  expect(() => readLocalGlb(glb(outOfRange, binary))).toThrow(/buffer view is out of range/);

  const largeAccessor = { ...asset, accessors: [{ count: 5_000_000, componentType: 5126, type: "MAT4" }] };
  expect(() => readLocalGlb(glb(largeAccessor))).toThrow(/accessor size or decoded data limit/);
});

test("GLB preflight rejects a cyclic hierarchy", () => {
  const cyclic = { ...asset, nodes: [{ children: [1] }, { children: [0] }] };
  expect(() => readLocalGlb(glb(cyclic))).toThrow(/hierarchy contains a cycle/);
});
