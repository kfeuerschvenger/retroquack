import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prefetching, watchStaleChunks } from './staleChunks.ts';

const MARK = 'retroquack.chunk-reload';
let stop: () => void;
let reload: ReturnType<typeof vi.fn<() => void>>;

const failure = () => {
  const event = new Event('vite:preloadError', { cancelable: true });
  window.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  sessionStorage.clear();
  reload = vi.fn();
  stop = watchStaleChunks(reload);
});

afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a script that is gone after a deploy', () => {
  it('reloads the page once and keeps the error from reaching the code that asked', () => {
    expect(failure().defaultPrevented).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(MARK)).toBe('1');
    expect(failure().defaultPrevented).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('allows a reload again once the page stayed up for ten seconds', () => {
    vi.useFakeTimers();
    failure();
    window.dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(9_999);
    expect(sessionStorage.getItem(MARK)).toBe('1');
    vi.advanceTimersByTime(1);
    expect(sessionStorage.getItem(MARK)).toBeNull();
    failure();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('stops listening when told to', () => {
    stop();
    failure();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('a download made ahead of need', () => {
  it('does not reload the page while the person types, and leaves the error to the caller', async () => {
    const download = prefetching(async () => {
      failure();
      throw new Error('Failed to fetch dynamically imported module');
    });
    await expect(download).rejects.toThrow('dynamically imported');
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(MARK)).toBeNull();
  });

  it('reloads again for a failure after it ended, which is the office being asked for', async () => {
    await prefetching(async () => undefined);
    expect(failure().defaultPrevented).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('is still quiet while another download of the same kind is running', async () => {
    let finish!: () => void;
    const slow = prefetching(() => new Promise<void>((resolve) => (finish = resolve)));
    await prefetching(async () => undefined);
    failure();
    expect(reload).not.toHaveBeenCalled();
    finish();
    await slow;
  });
});
