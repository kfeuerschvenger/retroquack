import { useCallback, useEffect, useState } from 'react';
import { EntryScreen } from './editor/EntryScreen.tsx';
import { prefetching } from './net/staleChunks.ts';
import { recallEntry, rememberEntry, type Entry } from './net/remembered.ts';
import { enterOffice, type OfficeSession, type Problem } from './net/session.ts';
import { loadOffice } from './officeLoader.ts';
import { SharedOffice } from './SharedOffice.tsx';

/** The entry screen, and then the office. */
export function App() {
  const [entry, setEntry] = useState(recallEntry);
  const [session, setSession] = useState<OfficeSession | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  // The engine downloads while the person types the key and dresses the character. It starts once the entry screen is on show and the browser has nothing else to do, so it never delays that screen.
  useEffect(() => {
    const start = () => void prefetching(loadOffice).catch(() => {});
    if (typeof requestIdleCallback === 'function') {
      const handle = requestIdleCallback(start, { timeout: 2000 });
      return () => cancelIdleCallback(handle);
    }
    const handle = setTimeout(start, 200);
    return () => clearTimeout(handle);
  }, []);

  const remember = (next: Entry) => {
    rememberEntry(next);
    setEntry(next);
  };
  const enter = async (next: Entry) => {
    const entered = await enterOffice(next.key, next.character);
    remember(next);
    setProblem(null);
    setSession(entered);
  };
  const leave = useCallback(() => {
    setProblem('lost');
    setSession(null);
  }, []);

  if (!session) return <EntryScreen initial={entry} problem={problem} onEnter={enter} />;
  return <SharedOffice key={session.id} session={session} character={entry.character} onCharacter={(character) => remember({ ...entry, character })} onLost={leave} />;
}
