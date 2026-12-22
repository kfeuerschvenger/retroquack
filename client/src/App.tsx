import { useCallback, useEffect, useState } from 'react';
import { EntryScreen } from './editor/EntryScreen.tsx';
import { prefetching } from './net/staleChunks.ts';
import { recallEntry, rememberEntry, type Entry } from './net/remembered.ts';
import { enterOffice, type OfficeSession, type Problem } from './net/session.ts';
import { loadOffice } from './officeLoader.ts';
import { SharedOffice } from './SharedOffice.tsx';

/** The longest that the engine waits for the browser to be idle before it starts downloading. */
const PREFETCH_IDLE_TIMEOUT_MS = 2000;

/** How long the engine waits to start downloading in a browser that cannot say when it is idle. */
const PREFETCH_FALLBACK_DELAY_MS = 200;

/** The entry screen, and then the office. */
export function App() {
  const [entry, setEntry] = useState(recallEntry);
  const [session, setSession] = useState<OfficeSession | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  // The engine downloads while the person types the key and dresses the character. It starts once the entry screen is on show and the browser has nothing else to do, so it never delays that screen.
  useEffect(() => {
    const start = () => void prefetching(loadOffice).catch(() => {});
    if (typeof requestIdleCallback === 'function') {
      const idle = requestIdleCallback(start, { timeout: PREFETCH_IDLE_TIMEOUT_MS });
      return () => cancelIdleCallback(idle);
    }
    const timer = setTimeout(start, PREFETCH_FALLBACK_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  const remember = useCallback((next: Entry) => {
    rememberEntry(next);
    setEntry(next);
  }, []);
  const enter = useCallback(
    async (next: Entry) => {
      const entered = await enterOffice(next.key, next.character);
      remember(next);
      setProblem(null);
      setSession(entered);
    },
    [remember],
  );
  const changeCharacter = useCallback((character: Entry['character']) => remember({ ...entry, character }), [entry, remember]);
  const leave = useCallback(() => {
    setProblem('lost');
    setSession(null);
  }, []);

  if (!session) {
    return <EntryScreen initial={entry} problem={problem} onEnter={enter} />;
  }
  return <SharedOffice key={session.id} session={session} character={entry.character} onCharacter={changeCharacter} onLost={leave} />;
}
