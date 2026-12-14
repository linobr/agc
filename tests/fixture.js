// Small, self-contained GLB with a 1 × 2 × 1 box. No private files required.
export function scanFile(customPositions, customIndices) {
  const positions = new Float32Array(customPositions || [
    -0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 2, -0.5, -0.5, 2, -0.5,
    -0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 2, 0.5, -0.5, 2, 0.5,
  ]);
  const indices = new Uint16Array(customIndices || [
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4,
    3, 7, 6, 3, 6, 2, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3,
  ]);
  const binary = Buffer.concat([Buffer.from(positions.buffer), Buffer.from(indices.buffer)]);
  const json = JSON.stringify({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: binary.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: positions.length / 3, type: "VEC3", min: [0,1,2].map(a => Math.min(...Array.from(positions).filter((_,i) => i%3===a))), max: [0,1,2].map(a => Math.max(...Array.from(positions).filter((_,i) => i%3===a))) },
      { bufferView: 1, componentType: 5123, count: indices.length, type: "SCALAR" }],
  });
  const chunk = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4, " "));
  const binaryPadding = Buffer.alloc((4 - binary.length % 4) % 4);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + chunk.length + binary.length + binaryPadding.length, 8);
  header.writeUInt32LE(chunk.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binary.length + binaryPadding.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  return { name: "generated-scan.glb", mimeType: "model/gltf-binary", buffer: Buffer.concat([header, chunk, binHeader, binary, binaryPadding]) };
}

// Floor at y=2 (deliberately above the editor floor), wall across x=0.
export function roomFile() {
  return scanFile([-6,2,-6, -6,2,6, 6,2,6, 6,2,-6,
    0,2,-6, 0,5,-6, 0,5,6, 0,2,6], [0,1,2,0,2,3,4,5,6,4,6,7]);
}

export function stepFile(height = 0.15) {
  const positions = [-6,0,-4,-6,0,4,6,0,4,6,0,-4,
    0,0,-3,3,0,-3,3,height,-3,0,height,-3,0,0,3,3,0,3,3,height,3,0,height,3];
  const box = [0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,3,7,6,3,6,2,1,2,6,1,6,5,0,4,7,0,7,3];
  return scanFile(positions,[0,1,2,0,2,3,...box.map(i=>i+4)]);
}

// Navigate through the same inspector controls available to an editor user.
export async function advanced(page, panel) {
  const tools = page.locator('#advancedTools');
  if (await tools.isHidden()) await page.locator('#advancedTab').click();
  await tools.locator(`[data-panel="${panel}"]`).click();
}

// Presets and modes share the composer's plus menu. A mode leaves it open
// for a preset, while choosing a preset returns focus to the prompt.
export async function openPromptMenu(page) {
  await page.locator('#gamePrompt').waitFor();
  const menu = page.locator('#promptMenu');
  if (await menu.isHidden()) await page.locator('#promptPlus').click();
  await menu.waitFor();
}
