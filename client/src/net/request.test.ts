import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANSWER_TIMEOUT_MS, Deadlines, request } from './request.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A source of answers that a test feeds by hand. */
function source() {
  const listeners = new Set<(answer: string) => void>();
  return {
    listeners,
    listen: (settle: (answer: string) => void) => {
      listeners.add(settle);
      return () => void listeners.delete(settle);
    },
    emit: (answer: string) => [...listeners].forEach((listener) => listener(answer)),
  };
}

describe('request', () => {
  it('listens before it sends, so that an answer that comes at once is not lost', async () => {
    const answers = source();
    const promise = request({ listen: answers.listen, send: () => answers.emit('now'), silence: () => 'silence' });
    await expect(promise).resolves.toBe('now');
  });

  it('resolves to the answer and lets go of the listener and the timer', async () => {
    const answers = source();
    const send = vi.fn();
    const promise = request({ listen: answers.listen, send, silence: () => 'silence' });
    expect(send).toHaveBeenCalledOnce();
    expect(answers.listeners.size).toBe(1);
    answers.emit('yes');
    await expect(promise).resolves.toBe('yes');
    expect(answers.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves to the silence once the time is over, and stops listening', async () => {
    const answers = source();
    const promise = request({ listen: answers.listen, send: () => {}, silence: () => 'silence' });
    vi.advanceTimersByTime(ANSWER_TIMEOUT_MS - 1);
    expect(answers.listeners.size).toBe(1);
    vi.advanceTimersByTime(1);
    await expect(promise).resolves.toBe('silence');
    expect(answers.listeners.size).toBe(0);
  });

  it('ignores an answer that arrives after the silence', async () => {
    const answers = source();
    const promise = request({ listen: answers.listen, send: () => {}, silence: () => 'silence', ms: 50 });
    vi.advanceTimersByTime(50);
    answers.emit('late');
    await expect(promise).resolves.toBe('silence');
  });
});

describe('Deadlines', () => {
  it('runs what was left when the time is over, once', () => {
    const deadlines = new Deadlines();
    const onTimeout = vi.fn();
    deadlines.start('list', onTimeout);
    vi.advanceTimersByTime(ANSWER_TIMEOUT_MS * 2);
    expect(onTimeout).toHaveBeenCalledOnce();
  });

  it('keeps one deadline for each key, and a new start replaces the old one', () => {
    const deadlines = new Deadlines();
    const first = vi.fn();
    const second = vi.fn();
    deadlines.start('a', first, 100);
    deadlines.start('a', second, 100);
    vi.advanceTimersByTime(100);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  it('does not run what was cleared', () => {
    const deadlines = new Deadlines();
    const onTimeout = vi.fn();
    deadlines.start('a', onTimeout, 100);
    deadlines.clear('a');
    vi.advanceTimersByTime(1000);
    expect(onTimeout).not.toHaveBeenCalled();
  });
});
