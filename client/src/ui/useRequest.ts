import { useCallback, useRef, useState } from 'react';
import { refusalKey, type Problems } from './refusal.ts';

/** What a request answers: that it worked, or why it was refused, with a code of the protocol or the reason of a feature. */
export type Answer = { ok: true } | { ok: false; code: number } | { ok: false; reason: string };

/**
 * A request of the interface: whether it is on its way, and why it was refused. `run` keeps a second click out while one is pending, and resolves to whether the request worked. The refusal is read against the copy of the window, so what the person sees is always a line that exists.
 */
export function useRequest<P extends Problems>(problems: P) {
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<keyof P | null>(null);
  // Two clicks in the same moment see the same render, so the guard cannot live in the state alone.
  const busy = useRef(false);

  const run = useCallback(
    async (request: () => Promise<Answer>): Promise<boolean> => {
      if (busy.current) {return false;}
      busy.current = true;
      setPending(true);
      setProblem(null);
      try {
        const answer = await request();
        if (!answer.ok) {setProblem('code' in answer ? refusalKey(answer.code, problems) : (answer.reason as keyof P));}
        return answer.ok;
      } finally {
        busy.current = false;
        setPending(false);
      }
    },
    [problems],
  );

  /** Shows a problem that was found before asking, such as a field that is empty. */
  const fail = useCallback((next: keyof P | null) => setProblem(next), []);

  return { run, pending, problem, message: problem === null ? null : problems[problem], fail };
}
