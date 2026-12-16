/**
 * Fills the office with simulated people who walk, change direction and react, and measures what each of them receives.
 *
 * usage: npm run load --workspace server -- [--url http://localhost:2567] [--people 25] [--seconds 30]
 *
 * The team key is read from TEAM_KEY, and it is the one of the development server by default.
 */
import { parseArgs } from 'node:util';
import { Client, type Room } from '@colyseus/sdk';
import {
  DEFAULT_LOOK, EMOTES, Floor, FLOOR_BOUNDS, MOVE_INTERVAL_MS, OBSTACLES, OfficeRoomState, randomLook, ROOM_NAME, WALK_SPEED,
  type Point, type ServerMessages,
} from '@retroquack/shared';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:2567' },
    people: { type: 'string', default: '25' },
    seconds: { type: 'string', default: '30' },
  },
});
const people = Number(values.people);
const seconds = Number(values.seconds);
const key = process.env.TEAM_KEY ?? 'cuac';
const floor = new Floor(FLOOR_BOUNDS, OBSTACLES);

/** Chance of a reaction in each step, which is about one every ten seconds. */
const EMOTE_CHANCE = MOVE_INTERVAL_MS / 10_000;

const pick = <T>(options: readonly T[]): T => options[Math.floor(Math.random() * options.length)];

/** The measures of the whole test. */
const delays: number[] = [];
const gaps: number[] = [];
let corrections = 0;
let drops = 0;
let bytes = 0;

/** When each person sent each position, so that the others can tell how long it took to reach them. */
const sentAt = new Map<string, number>();
const stamp = (id: string, { x, y }: Point) => `${id}:${Math.fround(x)}:${Math.fround(y)}`;

class Walker {
  readonly room: Room<unknown, OfficeRoomState>;
  private position: Point;
  private path: Point[] = [];
  private readonly seen = new Map<string, string>();
  private lastUpdate = 0;
  private measuring = false;

  constructor(room: Room<unknown, OfficeRoomState>) {
    this.room = room;
    const { x, y } = room.state.people.get(room.sessionId)!;
    this.position = { x, y };
    room.onMessage('correct', (point: ServerMessages['correct']) => {
      corrections += 1;
      this.position = point;
      this.path = [];
    });
    room.onMessage('emote', () => {});
    room.onMessage('duck', () => {});
    room.onDrop(() => (drops += 1));
    room.onStateChange(() => this.measure());
    countBytes(room, () => this.measuring);
  }

  startMeasuring(): void {
    this.measuring = true;
  }

  step(): void {
    if (Math.random() < EMOTE_CHANCE) this.room.send('emote', { emote: pick(EMOTES) });
    let left = (WALK_SPEED * MOVE_INTERVAL_MS) / 1000;
    if (this.path.length === 0) {
      const { left: west, right, top, bottom } = FLOOR_BOUNDS;
      this.path = floor.findPath(this.position, { x: west + Math.random() * (right - west), y: top + Math.random() * (bottom - top) });
    }
    while (left > 0 && this.path.length > 0) {
      const target = this.path[0];
      const distance = Math.hypot(target.x - this.position.x, target.y - this.position.y);
      if (distance <= left) {
        this.position = target;
        this.path.shift();
      } else {
        const part = left / distance;
        this.position = { x: this.position.x + (target.x - this.position.x) * part, y: this.position.y + (target.y - this.position.y) * part };
      }
      left -= distance;
    }
    sentAt.set(stamp(this.room.sessionId, this.position), performance.now());
    this.room.send('move', this.position);
  }

  /** Notes how late each new position of the others arrived, and how regular the updates are. */
  private measure(): void {
    const now = performance.now();
    if (this.measuring && this.lastUpdate) gaps.push(now - this.lastUpdate);
    this.lastUpdate = now;
    this.room.state.people.forEach((person, id) => {
      const current = stamp(id, person);
      if (id === this.room.sessionId || this.seen.get(id) === current) return;
      this.seen.set(id, current);
      const sent = sentAt.get(current);
      if (this.measuring && sent) delays.push(now - sent);
    });
  }
}

/** Counts what arrives through the socket, before it is decoded. */
function countBytes(room: Room<unknown, OfficeRoomState>, active: () => boolean): void {
  const { events } = room.connection;
  const original = events.onmessage;
  events.onmessage = (event: MessageEvent) => {
    if (active()) bytes += (event.data as ArrayBuffer).byteLength;
    original?.(event);
  };
}

const percentile = (list: number[], share: number): string => {
  const sorted = list.toSorted((a, b) => a - b);
  return sorted.length ? `${Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))])} ms` : 'no data';
};

const walkers: Walker[] = [];
for (let index = 0; index < people; index += 1) {
  const character = { name: `Walker ${index + 1}`, look: randomLook(DEFAULT_LOOK) };
  const room = (await new Client(values.url).join(ROOM_NAME, { key, character }, OfficeRoomState)) as unknown as Room<unknown, OfficeRoomState>;
  if (!room.state.people?.has(room.sessionId)) await new Promise<void>((resolve) => room.onStateChange.once(() => resolve()));
  walkers.push(new Walker(room));
}
console.log(`${walkers.length} people are in. Walking for ${seconds} seconds.`);

const timers = walkers.map((walker) => setInterval(() => walker.step(), MOVE_INTERVAL_MS));
// The first seconds include the entry of everybody, which is not how the office behaves the rest of the time.
await new Promise((resolve) => setTimeout(resolve, 2000));
walkers.forEach((walker) => walker.startMeasuring());
await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
timers.forEach((timer) => clearInterval(timer));

console.table({
  'delay until the others see a step, median': percentile(delays, 0.5),
  'delay until the others see a step, 95%': percentile(delays, 0.95),
  'delay until the others see a step, 99%': percentile(delays, 0.99),
  'time between updates, median': percentile(gaps, 0.5),
  'time between updates, 99%': percentile(gaps, 0.99),
  'received by each person': `${(bytes / people / seconds / 1024).toFixed(1)} KB/s`,
  'sent by the server': `${((bytes * 8) / seconds / 1e6).toFixed(2)} Mbit/s`,
  'corrected steps': corrections,
  'lost connections': drops,
});
await Promise.all(walkers.map((walker) => walker.room.leave()));
process.exit(drops > 0 ? 1 : 0);
