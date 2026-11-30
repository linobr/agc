import { test, expect } from '@playwright/test';

async function watchWorkers(page) {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.scanWorkerStats = { started: 0, stopped: 0, finished: 0 };
    window.Worker = class extends NativeWorker {
      constructor(url, options) {
        super(url, options);
        window.scanWorkerStats.started++;
        this.addEventListener('message', ({ data }) => {
          if (data.type === 'result') window.scanWorkerStats.finished++;
        });
      }
      terminate() {
        window.scanWorkerStats.stopped++;
        super.terminate();
      }
    };
  });
}

test('Worker analysis preserves indexed, normalized interleaved geometry and returns the same report', async ({ page }) => {
  await watchWorkers(page);
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { THREE } = window.agcDebug;
    const { analyzeScanInWorker } = await import('/agc/src/scan-analysis.js');
    const { analyzeScan } = await import('/agc/src/scan-cleanup.js');
    const root = new THREE.Group();
    root.position.set(2, 3, 4);
    const array = new Int16Array([
      0, 0, 0, 0, 0, 32767,
      32767, 0, 0, 0, 0, 32767,
      0, 32767, 0, 0, 0, 32767,
    ]);
    const packed = new THREE.InterleavedBuffer(array, 6);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(packed, 3, 0, true));
    geometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(packed, 3, 3, true));
    geometry.setIndex([0, 1, 2]);
    root.add(new THREE.Mesh(geometry));
    const second = new THREE.Mesh(geometry);
    second.position.set(-1, 4, 5);
    second.userData.agcMissingNormals = true;
    root.add(second);

    const read = ({ records, main, ...summary }) => ({
      ...summary,
      main: main.id,
      records: records.map(record => ({
        meshUsesSourceGeometry: record.mesh.geometry === geometry && record.geometry === geometry,
        matrix: record.matrix.toArray(),
        components: record.components.map(part => part.id),
        labels: Array.from(record.labels),
        badNormals: record.badNormals,
      })),
    });
    const messages = [];
    const worker = read(await analyzeScanInWorker(root, message => messages.push(message)));
    const local = read(await analyzeScan(root));
    return { worker, local, messages, geometryBytes: array.byteLength, indexBytes: geometry.index.array.byteLength, stats: window.scanWorkerStats };
  });
  expect(result.worker).toEqual(result.local);
  expect(result.worker.records.every(record => record.meshUsesSourceGeometry)).toBe(true);
  expect(result.geometryBytes).toBe(36);
  expect(result.indexBytes).toBe(6);
  expect(result.messages).toContain('Checking scan bounds…');
  expect(result.stats).toEqual({ started: 1, stopped: 1, finished: 1 });
});

test('Aborting live analysis terminates the Worker and offline players analyze without one', async ({ page }) => {
  await watchWorkers(page);
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { THREE } = window.agcDebug;
    const { analyzeScanInWorker } = await import('/agc/src/scan-analysis.js');
    const root = new THREE.Group();
    const geometry = new THREE.PlaneGeometry(8, 8, 120, 120);
    root.add(new THREE.Mesh(geometry));
    const controller = new AbortController();
    let error;
    try {
      await analyzeScanInWorker(root, () => controller.abort(), controller.signal);
    } catch (cause) {
      error = cause.name;
    }

    const offline = document.createElement('script');
    offline.id = 'agcOfflineGame';
    offline.type = 'application/json';
    document.body.appendChild(offline);
    const report = await analyzeScanInWorker(root);
    return { error, triangles: report.triangles, stats: window.scanWorkerStats };
  });
  expect(result.error).toBe('AbortError');
  expect(result.triangles).toBe(28800);
  expect(result.stats).toEqual({ started: 1, stopped: 1, finished: 0 });
});
