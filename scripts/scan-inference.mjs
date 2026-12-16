// Only ever launched by scan-vision.mjs. All input travels over private IPC.
process.once('disconnect', () => process.exit(0));
process.once('message', async payload => {
  try {
    if (payload.texture) {
      const { enhanceImage } = await import('./vision/texture.mjs');
      return process.send(await enhanceImage(payload.texture,payload.format));
    }
    const { detect } = await import('./vision/engine.mjs');
    const results = await detect(payload);
    process.send(results);
  } catch { process.send(null); }
});
