import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { advanced, scanFile } from "./fixture.js";
import { MAX_PROJECT_BYTES, parseProject, projectVersion } from "../src/project.js";
import { ASSETS } from "../src/asset-catalog.mjs";

const examplePath = new URL("../public/examples/production-game.agc", import.meta.url);
const parseSaved = project => parseProject(JSON.stringify(project));

async function exportProject(page) {
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save Project" }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe("scene.agc");
  const savedPath = test.info().outputPath("scene.agc");
  await download.saveAs(savedPath);
  return JSON.parse(await readFile(savedPath, "utf8"));
}
async function openProject(page, project) {
  await page.locator("#projectInput").setInputFiles({
    name: "scene.agc", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)),
  });
  // Wait for the settings read before selecting the matching scan.
  await expect(page.locator("#loadingOverlay")).toBeHidden();
}
async function edit(page, vector, axis, value) {
  const input = page.locator(`[data-vector="${vector}"][data-axis="${axis}"]`);
  await input.fill(String(value));
  await input.press("Tab");
}

test("export and reopen a complete editor scene with scan, transforms, colliders and reset state", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.locator("#fileInput").setInputFiles(scanFile());
  await expect(page.locator("#objectCount")).toHaveText("1");
  await advanced(page, 'objectPanel');
  await page.locator("#objectName").fill("My scan");
  await page.locator("#objectName").press("Tab");
  for (const [vector, values] of Object.entries({ position: [2, 4, -1], rotation: [15, 32, -20], scale: [1.4, 0.8, 2] }))
    for (const [index, axis] of ["x", "y", "z"].entries()) await edit(page, vector, axis, values[index]);
  await page.locator("#colliderShape").selectOption("compound");
  await page.locator('[data-body="dynamic"]').click();
  await page.locator("#colliderToggle").click();
  await page.locator("#addBoxBtn").click();
  await edit(page, "position", "x", -3);
  await page.locator(".object-chip").first().click();
  await page.locator('[data-tool="rotate"]').click();
  const saved = await exportProject(page);
  expect(saved.format).toBe("agc-project");
  expect(saved.version).toBe(5);
  expect(saved.objects).toHaveLength(2);
  expect(saved.objects[0].source).toEqual({ fileName: "generated-scan.glb", byteLength: scanFile().buffer.length, sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
  expect(JSON.stringify(saved)).not.toMatch(/(?:\/home\/|C:\\|blob:|data:)/);
  await expect(page.locator("#projectStatus")).toContainText("Keep the original GLB");
  await page.reload();
  await openProject(page, saved);
  await expect(page.locator("#chooseProjectScan")).toBeVisible();
  await expect(page.locator("#projectStatus")).toContainText("scan is not embedded");
  await page.locator("#projectScanInput").setInputFiles(scanFile());
  await expect(page.locator("#projectStatus")).toContainText("Project opened");
  await expect(page.locator("#objectName")).toHaveValue("My scan");
  await expect(page.locator("#colliderShape")).toHaveValue("compound");
  await expect(page.locator('[data-body="dynamic"]')).toHaveClass(/selected/);
  await expect(page.locator("#colliderToggle")).toHaveClass(/on/);
  for (const [vector, values] of Object.entries({ position: [2, 4, -1], rotation: [15, 32, -20], scale: [1.4, 0.8, 2] }))
    for (const [index, axis] of ["x", "y", "z"].entries())
      await expect(page.locator(`[data-vector="${vector}"][data-axis="${axis}"]`)).toHaveValue(String(values[index]));
  const reopened = await exportProject(page);
  expect(reopened.objects).toEqual(saved.objects);
  expect(reopened.editor.selectedId).toBe(saved.editor.selectedId);
  expect(reopened.editor.tool).toBe("rotate");
  for (const key of ["position", "target"])
    reopened.editor.camera[key].forEach((n, i) => expect(n).toBeCloseTo(saved.editor.camera[key][i], 6));
  const overlay = await page.evaluate(() => {
    const e = window.agcDebug.selected;
    return { actual: e.overlay.position.toArray(), expected: e.root.localToWorld(e.localCollider.center.clone()).toArray(), visible: e.overlay.visible };
  });
  expect(overlay.actual).toEqual(overlay.expected);
  expect(overlay.visible).toBe(true);
  await page.locator("#testBtn").click();
  expect(await page.evaluate(() => window.agcDebug.selected.body.shapes.length)).toBe(3);
  await page.waitForTimeout(250);
  const duringPhysics = await exportProject(page);
  expect(duringPhysics.objects[0].transform).toEqual(saved.objects[0].transform);
  expect(duringPhysics.objects[0].initial).toEqual(saved.objects[0].initial);
  await page.locator("#resetTestBanner").click();
  await expect(page.locator('[data-vector="position"][data-axis="y"]')).toHaveValue("4");
  // Stopping physics restores the edited pose. Reset Transform still uses the import baseline.
  await page.locator("#resetTransformBtn").click();
  const reset = await exportProject(page);
  expect(reset.objects[0].transform).toEqual(saved.objects[0].initial);
  expect(errors).toEqual([]);
});

test("primitive and empty projects open without a scan; malformed projects preserve current scene", async ({ page }) => {
  await page.goto("/");
  const empty = await exportProject(page);
  await page.locator("#addBoxBtn").click();
  await advanced(page, 'objectPanel');
  await edit(page, "position", "y", 3);
  const original = await exportProject(page);
  const invalid = [
    ["not json", "not valid JSON"],
    [JSON.stringify({ ...original, version: 99 }), "Unsupported AGC project version"],
    [JSON.stringify({ ...original, objects: [{}] }), "object IDs"],
    [JSON.stringify({ ...original, objects: [{ ...original.objects[0], id: "" }] }), "object IDs"],
    [JSON.stringify({ ...original, objects: [{ ...original.objects[0], color: ["#123456"] }] }), "primitive color"],
    [JSON.stringify({ ...original, editor: { ...original.editor, selectedId: "missing" } }), "selected object"],
    [JSON.stringify({ ...original, editor: { ...original.editor, camera: { ...original.editor.camera, near: Number.MIN_VALUE } } }), "camera clipping planes"],
    [JSON.stringify({ ...original, objects: [{ ...original.objects[0], transform: { ...original.objects[0].transform, scale: [0, 1, 1] } }] }), "scale"],
    [JSON.stringify({ ...original, objects: [{ ...original.objects[0], collider: "mesh" }] }), "collider shape"],
  ];
  for (const [text, error] of invalid) {
    await page.locator("#projectInput").setInputFiles({ name: "bad.agc", mimeType: "application/json", buffer: Buffer.from(text) });
    await expect(page.locator("#projectStatus")).toContainText(error);
    await expect(page.locator("#objectCount")).toHaveText("1");
    expect(await page.evaluate(() => window.agcDebug.selected?.id)).toBe(original.objects[0].id);
  }
  // One complete round-trip avoids triggering the browser's rapid download limit.
  expect((await exportProject(page)).objects).toEqual(original.objects);
  await openProject(page, empty);
  await expect(page.locator("#objectCount")).toHaveText("0");
  await openProject(page, original);
  await expect(page.locator("#objectCount")).toHaveText("1");
  await expect(page.locator("#chooseProjectScan")).toBeHidden();
  expect((await exportProject(page)).objects).toEqual(original.objects);
});

test("wrong, modified or corrupt scans leave existing scene intact; opening can be cancelled", async ({ page }) => {
  await page.goto("/");
  await page.locator("#fileInput").setInputFiles(scanFile());
  await expect(page.locator("#objectCount")).toHaveText("1");
  const saved = await exportProject(page);
  await page.reload();
  await page.locator("#addBoxBtn").click();
  const invalidChecksum = structuredClone(saved);
  invalidChecksum.objects[0].source.sha256 = [invalidChecksum.objects[0].source.sha256];
  await openProject(page, invalidChecksum);
  await expect(page.locator("#projectStatus")).toContainText("scan checksum");
  await expect(page.locator("#chooseProjectScan")).toBeHidden();
  await expect(page.locator("#objectName")).toHaveValue("Test box 1");
  await openProject(page, saved);
  await page.locator("#projectScanInput").setInputFiles({ ...scanFile(), name: "wrong.glb" });
  await expect(page.locator("#projectStatus")).toContainText("Choose generated-scan.glb");
  const changed = scanFile();
  changed.buffer[changed.buffer.length - 1] ^= 1;
  await page.locator("#projectScanInput").setInputFiles(changed);
  await expect(page.locator("#projectStatus")).toContainText("checksum does not match");
  await expect(page.locator("#objectName")).toHaveValue("Test box 1");
  await page.locator("#cancelProject").click();
  await expect(page.locator("#chooseProjectScan")).toBeHidden();
  const corrupt = structuredClone(saved);
  corrupt.objects[0].source.sha256 = null;
  await openProject(page, corrupt);
  await page.locator("#projectScanInput").setInputFiles({ ...scanFile(), buffer: Buffer.alloc(scanFile().buffer.length) });
  await expect(page.locator("#projectStatus")).toContainText("complete binary GLB");
  await expect(page.locator("#objectName")).toHaveValue("Test box 1");
  await expect(page.locator("#unsavedDialog")).toBeHidden();
  await page.locator("#projectScanInput").setInputFiles(scanFile());
  await page.locator("#discardChange").click();
  await expect(page.locator("#projectStatus")).toContainText("Project opened");
  await expect(page.locator("#objectName")).toHaveValue("generated-scan");
});

test("a scan name incompatible with the project format leaves the existing scan intact", async ({ page }) => {
  await page.goto("/");
  await page.locator("#fileInput").setInputFiles(scanFile());
  await expect(page.locator("#objectCount")).toHaveText("1");
  const previous = await exportProject(page);
  await page.locator("#fileInput").setInputFiles({ ...scanFile(), name: "12:34.glb" });
  await expect(page.locator("#toast")).toContainText("Rename the scan");
  expect((await exportProject(page)).objects).toEqual(previous.objects);
});

test("metadata-only projects remain usable without Web Crypto and show the verification limit", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(crypto, "subtle", { value: undefined });
    Object.defineProperty(crypto, "randomUUID", { value: undefined });
  });
  await page.goto("/");
  await page.locator("#fileInput").setInputFiles(scanFile());
  await expect(page.locator("#objectCount")).toHaveText("1");
  const saved = await exportProject(page);
  expect(saved.objects[0].source.sha256).toBeNull();
  await openProject(page, saved);
  await expect(page.locator("#projectStatus")).toContainText("has no checksum");
  await page.locator("#projectScanInput").setInputFiles(scanFile());
  await expect(page.locator("#projectStatus")).toContainText("Project opened");
  saved.objects[0].source.sha256 = "a".repeat(64);
  await openProject(page, saved);
  await page.locator("#projectScanInput").setInputFiles(scanFile());
  await expect(page.locator("#projectStatus")).toContainText("requires HTTPS or localhost");
});

test("reopening a metadata-only project with Web Crypto records a checksum for the next save and export", async ({ page }) => {
  const project = JSON.parse(await readFile(examplePath, "utf8"));
  const source = project.objects.find(o => o.kind === "model").source;
  const checksum = source.sha256;
  source.sha256 = null;
  await page.goto("/");
  await openProject(page, project);
  await expect(page.locator("#projectStatus")).toContainText("has no checksum");
  await page.locator("#projectScanInput").setInputFiles({
    name: source.fileName, mimeType: "model/gltf-binary",
    buffer: await readFile(new URL("../public/examples/generated-scan.glb", import.meta.url)),
  });
  await expect(page.locator("#projectStatus")).toContainText("Project opened");
  const saved = await exportProject(page);
  expect(saved.objects.find(o => o.kind === "model").source.sha256).toBe(checksum);
});

test("an oversized scale edit keeps the last valid pose and the saved project can reopen", async ({ page }) => {
  await page.goto("/");
  await page.locator("#fileInput").setInputFiles(scanFile());
  await expect(page.locator("#objectCount")).toHaveText("1");
  await advanced(page, 'objectPanel');
  await edit(page, "scale", "y", 2);
  // This is a valid numeric scale, but the resulting mesh is 12,000 units high.
  await edit(page, "scale", "y", 6000);
  const scaleY = page.locator('[data-vector="scale"][data-axis="y"]');
  await expect(scaleY).toHaveValue("2");
  const saved = await exportProject(page);
  expect(saved.objects[0].transform.scale).toEqual([1, 2, 1]);
  await page.reload();
  await openProject(page, saved);
  await page.locator("#projectScanInput").setInputFiles(scanFile());
  await expect(page.locator("#projectStatus")).toContainText("Project opened");
  await expect(scaleY).toHaveValue("2");
});

test("oversized settings and invalid transformed geometry are rejected before replacing the scene", async ({ page }) => {
  await page.goto("/");
  await page.locator("#addBoxBtn").click();
  const saved = await exportProject(page);
  await page.locator("#projectInput").setInputFiles({ name: "large.agc", mimeType: "application/json", buffer: Buffer.alloc(2 * 1024 * 1024 + 1) });
  await expect(page.locator("#projectStatus")).toContainText("2 MB");
  const oversized = structuredClone(saved);
  oversized.objects[0].transform.scale = [10000, 10000, 10000];
  oversized.objects[0].transform.quaternion = [0, Math.sin(Math.PI / 8), 0, Math.cos(Math.PI / 8)];
  await openProject(page, oversized);
  await expect(page.locator("#projectStatus")).toContainText("dimensions are invalid");
  expect((await exportProject(page)).objects).toEqual(saved.objects);
});

test("parser ignores unknown scene fields and bounds UTF-8 settings before migration", async () => {
  const original = parseProject(await readFile(examplePath, "utf8"));
  const extended = structuredClone(original);
  extended.extra = { extension: true };
  extended.objects[0].source.extra = "exporter information";
  extended.objects[0].transform.extra = 42;
  extended.editor.camera.extra = true;
  expect(parseProject(JSON.stringify(extended))).toEqual(original);

  const overByteLimit = JSON.stringify({ ...original, extra: "é".repeat(MAX_PROJECT_BYTES / 2) });
  expect(overByteLimit.length).toBeLessThan(MAX_PROJECT_BYTES);
  expect(() => parseProject(overByteLimit)).toThrow("2 MB");
});

const route = [[-3, 0.04, 0], [-3, 0.04, -2]];
const enemy = {
  id: "sentry", name: "Sentry", type: "enemy", position: [1, 0.6, 0], size: [0.7, 1.2, 0.7],
  enabled: true, behavior: "patrol", speed: 1.2, radius: 1.5, axis: "x", rules: [],
};

test("project versions 1–5 round-trip as v5 and cannot silently discard enemies or routes", async () => {
  const project = JSON.parse(await readFile(examplePath, "utf8"));
  for (const version of [1, 2, 3, 4, 5]) {
    const legacy = { ...project, version };
    if (version === 1) delete legacy.walk;
    if (version < 3) delete legacy.gameplay;
    const migrated = parseSaved(legacy);
    expect(migrated.version).toBe(5);
    expect(migrated).not.toHaveProperty("route");
    expect(parseSaved(migrated)).toEqual(migrated);
    expect(() => parseSaved({ ...legacy, gameplay: [enemy] })).toThrow("require version 6");
    expect(() => parseSaved({ ...legacy, route })).toThrow("require version 6");
  }
  expect(() => parseSaved({ ...project, version: 15, route })).toThrow("need version 15");
  expect(() => parseSaved({ ...project, version: 16, route })).toThrow("embedded items need version 16");
  expect(() => parseSaved({ ...project, version: 17, route })).toThrow("version 17 requires a unique item model table");
  for (const version of ["6", 6.5, 18, null]) {
    expect(() => parseSaved({ ...project, version, route })).toThrow("Unsupported AGC project version");
  }
  expect(() => parseSaved({ ...project, version: 13 })).toThrow("requires a scan copy");
  expect(() => parseSaved({ ...project, version: 10 })).toThrow("requires a jump pad");
  expect(() => parseSaved({ ...project, version: 11 })).toThrow("requires a library asset");
  expect(() => parseSaved({ ...project, version: 6 })).toThrow("requires an enemy or a route");
  expect(() => parseSaved({ ...project, version: 8, route })).toThrow("requires a checkpoint or time limit");
});

test("v11 library references round-trip alongside v10 pads and v9 decorations", async () => {
  const base = parseProject(await readFile(examplePath, "utf8"));
  const tree = { id: 'tree', kind: 'tree', position: [2, 0, 2], color: null, scale: 1, yaw: 0, parts: [] };
  const asset = { ...tree, id: 'placed', kind: 'asset', assetId: ASSETS[0].id, scale: .5, yaw: 1 };
  const second = { ...asset, id: 'second', scale: 2, color: '#abcDEF', position: [-2, 0, 1] };
  const pad = { id: 'pad', name: 'Jump pad', type: 'launchpad', enabled: true, rules: [],
    size: [1.6, .24, 1.6], position: [1, .12, -2] };
  const withPad = [...base.gameplay, pad];
  for (const [version, gameplay, scenery] of [
    [11, withPad, [asset, second, tree]], [11, base.gameplay, [asset]],
    [10, withPad, [tree]], [9, base.gameplay, [tree]],
  ]) {
    expect(projectVersion(gameplay, null, base.presentation, null, scenery)).toBe(version);
    const saved = { ...base, version, gameplay, scenery };
    expect(parseSaved(saved)).toEqual(saved);
  }
  for (const version of [1, 5, 8, 9, 10])
    expect(() => parseSaved({ ...base, version, scenery: [asset] })).toThrow('assets require version 11');
  expect(() => parseSaved({ ...base, version: 11, scenery: [tree] })).toThrow('requires a library asset');
  const saved = { ...base, version: 11 };
  for (const invalid of [
    { assetId: undefined }, { assetId: 'unknown-v1' }, { assetId: '__proto__' },
    { assetId: 'https://example.invalid/asset.glb' }, { assetId: ASSETS[0].file }, { file: ASSETS[0].file },
    { parts: [{}] }, { color: 'green' }, { color: 42 }, { scale: '1' }, { scale: .49 }, { scale: 2.01 },
    { kind: 'tree' }, { position: [1, 2] }, { yaw: 7 }, { id: tree.id },
  ]) {
    expect(() => parseSaved({ ...saved, scenery: [asset, { ...second, ...invalid }, tree] })).toThrow();
  }
});

test("project version 6 is selected only for an enemy or a non-empty route", async () => {
  const project = parseProject(await readFile(examplePath, "utf8"));
  for (const absent of [undefined, null, []]) expect(projectVersion(project.gameplay, absent)).toBe(5);
  expect(projectVersion([enemy])).toBe(6);
  expect(projectVersion(project.gameplay, route)).toBe(6);
  const longest = Array.from({ length: 128 }, (_, i) => [-1e6, 1e6, i]);
  for (const points of [route, longest]) {
    const saved = { ...project, version: 6, route: points };
    expect(parseSaved(saved)).toEqual(saved);
  }
});

test("v6 enemies round-trip with and without routes and keep strict gameplay validation", async () => {
  const scene = parseProject(await readFile(examplePath, "utf8"));
  const project = { ...scene, version: 6, gameplay: [enemy] };
  const reopened = parseSaved(project);
  expect(reopened).toEqual(project);
  expect(reopened).not.toHaveProperty("route");
  const combined = { ...project, gameplay: [...scene.gameplay, enemy], route };
  expect(parseSaved(combined)).toEqual(combined);
  expect(() => parseSaved({ ...combined, route: [] })).toThrow("route");
  for (const invalid of [{ behavior: "unknown" }, { speed: "1" }, { rules: [{}] }, { elapsed: 0 }]) {
    expect(() => parseSaved({ ...project, gameplay: [{ ...enemy, ...invalid }] })).toThrow("gameplay");
  }
});

test("v6 route validation rejects invalid positions and missing game objectives", async () => {
  const project = { ...parseProject(await readFile(examplePath, "utf8")), version: 6, route };
  const invalid = [
    null, {}, [], [route[0]], Array(129).fill(route[0]),
    ...[null, [0, 0], [0, 0, 0, 0], ["0", 0, 0], [0, null, 0], [0, 0, 1e6 + 1]].map(p => [route[0], p]),
  ];
  for (const points of invalid) expect(() => parseSaved({ ...project, route: points })).toThrow("route");
  for (const type of ["collectible", "goal"]) {
    const gameplay = project.gameplay.filter(o => o.type !== type);
    expect(() => parseSaved({ ...project, gameplay })).toThrow("route requires");
  }
  project.gameplay.find(o => o.type === "goal").requireAll = false;
  expect(() => parseSaved(project)).toThrow("route requires");
});
