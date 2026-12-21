/** How long a request waits for its answer before it gives up. */
export const ANSWER_TIMEOUT_MS = 10_000;

interface Request<A> {
  /** Starts listening for the answer, and returns what stops listening. `settle` takes the first answer that is the one asked for. */
  listen: (settle: (answer: A) => void) => () => void;
  /** Sends the question. It runs after the listener is in place, so that an answer can never come first. */
  send: () => void;
  /** The answer to give when nothing arrives in time. */
  silence: () => A;
  ms?: number;
}

/**
 * Sends a question and waits for its answer. The listener and the timer are always released once one of them settles, and without an answer in time the promise resolves to `silence()`, so a caller never waits for ever and never has to catch.
 */
export function request<A>({ listen, send, silence, ms = ANSWER_TIMEOUT_MS }: Request<A>): Promise<A> {
  return new Promise((resolve) => {
    const finish = (answer: A) => {
      clearTimeout(timer);
      stop();
      resolve(answer);
    };
    const stop = listen(finish);
    const timer = setTimeout(() => finish(silence()), ms);
    send();
  });
}

/** Timers that give up on an answer, one for each thing that is waited for. Starting one again for the same key replaces it. */
export class Deadlines {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  /** Runs `onTimeout` after `ms` unless the key is cleared first. */
  start(key: string, onTimeout: () => void, ms: number = ANSWER_TIMEOUT_MS): void {
    this.clear(key);
    this.timers.set(key, setTimeout(onTimeout, ms));
  }

  clear(key: string): void {
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
  }
}
