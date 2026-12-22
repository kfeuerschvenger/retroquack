import { CHANGELOG, hasUnseen } from '@retroquack/shared';
import { useCallback, useRef, useState } from 'react';
import { recallSeenVersion, rememberSeenVersion } from '../net/seenVersion.ts';

/** What the news board needs to know about what this browser has read. */
export interface News {
  /** Whether the newest version is newer than the last one the board showed. */
  unseen: boolean;
  /** The last version shown before the board was opened, which tells the window what is new. Null when there was none. */
  since: string | null;
  /** Records that the board is showing the newest version. */
  markSeen: () => void;
}

export function useNews(): News {
  const [seen, setSeen] = useState(recallSeenVersion);
  const [since, setSince] = useState<string | null>(seen);
  const latest = useRef(seen);

  const markSeen = useCallback(() => {
    const [newestEntry] = CHANGELOG;
    if (!newestEntry || !hasUnseen(CHANGELOG, latest.current)) {return;}
    const newest = newestEntry.version;
    setSince(latest.current);
    latest.current = newest;
    rememberSeenVersion(newest);
    setSeen(newest);
  }, []);

  return { unseen: hasUnseen(CHANGELOG, seen), since, markSeen };
}
