// Measures what a long GIF conversion does to the room: the lag of a timer on the thread that serves it, and the round trip of a message to the room.
// Run: npm run images:latency --workspace server -- [frames] [width] [height]
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, type Room } from '@colyseus/sdk';
import { DEFAULT_LOOK, OfficeRoomState, ROOM_NAME, TICKET_HEADER, type ServerMessages } from '@retroquack/shared';
import { startServer } from '../src/createServer.ts';
import { convertImage } from '../src/images/convert.ts';
import { animatedGif } from '../src/images/fixtures.ts';
import { createImages } from '../src/images/index.ts';
import { openStorage } from '../src/storage/Storage.ts';
import { hashKey } from '../src/teamKey.ts';

const [frames = 250, width = 480, height = 270] = process.argv.slice(2).map(Number);
const PORT = 25_690;

const percentile = (values: number[], share: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))] ?? 0;
const summary = (label: string, values: number[]) => `${label}: median ${percentile(values, 0.5).toFixed(1)} ms, p95 ${percentile(values, 0.95).toFixed(1)} ms, max ${Math.max(...values).toFixed(1)} ms (${values.length} samples)`;

/** Runs `work` while sampling a 10 ms timer, and returns how late each tick was. */
async function withTimerLag<T>(work: () => Promise<T>): Promise<{ result: T; lag: number[]; took: number }> {
  const lag: number[] = [];
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    lag.push(Math.max(0, now - last - 10));
    last = now;
  }, 10);
  const started = performance.now();
  const result = await work();
  const took = performance.now() - started;
  clearInterval(timer);
  return { result, lag, took };
}

const directory = mkdtempSync(join(tmpdir(), 'retroquack-latency-'));
const storage = openStorage(':memory:');
const images = createImages(join(directory, 'images'));
const server = await startServer(PORT, { team: await hashKey('x'), facilitator: await hashKey('y') }, storage, images);
try {
  const gif = await animatedGif(width, height, frames, 30);
  console.log(`GIF: ${frames} frames of ${width}x${height}, ${(gif.length / 1024 / 1024).toFixed(1)} MB`);

  const room = (await new Client(`http://localhost:${PORT}`).join(ROOM_NAME, { key: 'x', character: { name: 'Medida', look: DEFAULT_LOOK } }, OfficeRoomState)) as unknown as Room<unknown, OfficeRoomState>;
  const ticket = await new Promise<string>((resolve) => {
    room.onMessage('imageTicket', ({ ticket: value }: ServerMessages['imageTicket']) => resolve(value));
    room.send('requestImageTicket', {});
  });

  /** A message to the room and its answer, over and over until `stop` is true. */
  const roundTrips: number[] = [];
  let measuring = false;
  let sentAt = 0;
  room.onMessage('clock', () => {
    if (measuring) roundTrips.push(performance.now() - sentAt);
  });
  const pinger = setInterval(() => {
    if (!measuring) return;
    sentAt = performance.now();
    room.send('clock', {});
    // The room answers one clock request in half a second at most, per connection.
  }, 520);

  // Without a conversion, for reference. The room limits clock requests, so the samples are spaced.
  measuring = true;
  const quiet = await withTimerLag(() => new Promise<void>((resolve) => setTimeout(resolve, 3000)));
  const quietTrips = roundTrips.splice(0);

  const converting = await withTimerLag(async () => {
    const response = await fetch(`http://localhost:${PORT}/images`, { method: 'POST', headers: { [TICKET_HEADER]: ticket }, body: new Uint8Array(gif) });
    return response.status;
  });
  const busyTrips = roundTrips.splice(0);
  measuring = false;
  clearInterval(pinger);

  console.log(`\nConversion in the worker (HTTP ${converting.result}) took ${Math.round(converting.took)} ms`);
  console.log(summary('  timer lag, idle      ', quiet.lag));
  console.log(summary('  timer lag, converting', converting.lag));
  console.log(summary('  room round trip, idle      ', quietTrips));
  console.log(summary('  room round trip, converting', busyTrips));

  const inline = await withTimerLag(() => convertImage(gif));
  console.log(`\nFor comparison, the same conversion on the main thread took ${Math.round(inline.took)} ms`);
  console.log(summary('  timer lag, converting inline', inline.lag));
  await room.leave();
} finally {
  await server.gracefullyShutdown(false);
  await images.close();
  storage.close();
  rmSync(directory, { recursive: true, force: true });
}
