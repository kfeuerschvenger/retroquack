import { afterEach, describe, expect, it, vi } from 'vitest';
import { runScript } from '../src/testSetup.ts';

const GIF_FRAMES = '3';
const GIF_WIDTH = '60';
const GIF_HEIGHT = '40';
const SCRIPT_TIMEOUT_MS = 60_000;

afterEach(() => {
  vi.restoreAllMocks();
});

// The script starts an office of its own and shuts it down, which no other server of the process may share.
describe('npm run images:latency', () => {
  it('converts a GIF while it measures the room, and prints what it measured', async () => {
    const outcome = await runScript(() => import('./image-latency.ts'), 'image-latency', [GIF_FRAMES, GIF_WIDTH, GIF_HEIGHT]);
    const text = outcome.printed.join('\n');
    expect(text).toContain(`GIF: ${GIF_FRAMES} frames of ${GIF_WIDTH}x${GIF_HEIGHT}`);
    expect(text).toMatch(/Conversion in the worker \(HTTP \d+\) took \d+ ms/);
    expect(text).toContain('timer lag, idle');
    expect(text).toContain('room round trip, converting');
    expect(text).toContain('the same conversion on the main thread');
    expect(outcome.errors).toEqual([]);
  }, SCRIPT_TIMEOUT_MS);
});
