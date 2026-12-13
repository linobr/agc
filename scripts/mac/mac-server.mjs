// An orphaned server must not outlive its Mac app or retain API keys.
// The parent is the sole writer of this pipe. Even a crash closes it.
process.stdin.on('end', () => process.exit(0));
process.stdin.resume();
await import('./agc.mjs');
