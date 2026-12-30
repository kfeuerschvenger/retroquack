import { CHAIRS } from '@retroquack/shared';
import { vi } from 'vitest';

type Listener = (payload: never) => void;

/** A person as the shared state holds them, with the fields that the interface reads. */
export interface FakePerson {
  name: string;
  online: boolean;
  x: number;
  y: number;
}

export const ME: FakePerson = { name: 'Ana', online: true, x: 0, y: 0 };

/**
 * The part of a Colyseus room that the session uses, driven by hand in tests: what the server sends is `emit`, what the session sends is `sent`, and the shared state is a plain object that a test changes before it calls `changeState`.
 */
export class FakeRoom {
  sessionId = 'me';
  state = {
    people: new Map<string, FakePerson>([['me', { ...ME }]]),
    facilitator: '',
    goose: { present: false, x: 0, y: 0 },
    chaos: { focus: false, event: '', eventEndsAt: 0, restEndsAt: 0 },
    chairs: new Map(CHAIRS.map(({ id }) => [id, { rider: '', x: 0, y: 0 }])),
    retro: { id: '', title: '', subtitle: '', titleDoc: '', subtitleDoc: '', sprint: 0, nextSprint: 1, phase: '', timerEndsAt: 0, readyCount: 0, moreCount: 0, expanded: '', vote: '' },
  };
  reconnection = { minUptime: 5000 };
  readonly sent: { type: string; payload: unknown }[] = [];
  readonly leave = vi.fn(() => Promise.resolve());
  private readonly handlers = new Map<string, Set<Listener>>();
  private readonly stateListeners = new Set<() => void>();
  private readonly onceListeners = new Set<() => void>();
  private readonly lifecycle = { drop: new Set<() => void>(), reconnect: new Set<() => void>(), leave: new Set<() => void>() };

  send = (type: string, payload: unknown): void => void this.sent.push({ type, payload });

  onMessage = (type: string, listener: Listener): (() => void) => {
    const set = this.handlers.get(type) ?? new Set();
    set.add(listener);
    this.handlers.set(type, set);
    return () => void set.delete(listener);
  };

  onStateChange = Object.assign(
    (listener: () => void) => void this.stateListeners.add(listener),
    {
      once: (listener: () => void) => void this.onceListeners.add(listener),
      remove: (listener: () => void) => void this.stateListeners.delete(listener),
    },
  );

  onDrop = (listener: () => void) => void this.lifecycle.drop.add(listener);
  onReconnect = (listener: () => void) => void this.lifecycle.reconnect.add(listener);
  onLeave = (listener: () => void) => void this.lifecycle.leave.add(listener);

  /** What the server sends to this client. */
  emit(type: string, payload: unknown): void {
    for (const listener of this.handlers.get(type) ?? []) {
      listener(payload as never);
    }
  }

  /** How many listeners hear a type of message. */
  listening(type: string): number {
    return this.handlers.get(type)?.size ?? 0;
  }

  /** Tells every listener that the shared state changed. */
  changeState(): void {
    for (const listener of this.stateListeners) {
      listener();
    }
    const once = [...this.onceListeners];
    this.onceListeners.clear();
    for (const listener of once) {
      listener();
    }
  }

  trigger(event: 'drop' | 'reconnect' | 'leave'): void {
    for (const listener of this.lifecycle[event]) {
      listener();
    }
  }

  /** What was sent of one kind. */
  sentOf(type: string): unknown[] {
    return this.sent.filter((message) => message.type === type).map(({ payload }) => payload);
  }
}
