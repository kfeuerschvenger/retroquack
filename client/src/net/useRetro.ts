import { isPhase, isRegion, readDocument, readVote, type MarksUpdate, type OfficeRoomState, type Phase, type ReadyMark, type Region, type RichDocument, type VoteView } from '@retroquack/shared';
import { useEffect, useReducer, useState } from 'react';
import type { OfficeSession } from './session.ts';

/** The names behind the counts of private writing. Only the facilitator is ever sent them. */
export interface MarkNames {
  ready: string[];
  more: string[];
  /** The people who are online and have not said anything. */
  waiting: string[];
}

/** The open retro as the interface needs it. Without one, `phase` is null. */
export interface RetroView {
  id: string;
  title: string;
  subtitle: string;
  /** The formatted title and subtitle, or null when the room has none that this browser can read. Then the plain text is shown. */
  titleDoc: RichDocument | null;
  subtitleDoc: RichDocument | null;
  sprint: number;
  /** The sprint that a new retro suggests. */
  nextSprint: number;
  phase: Phase | null;
  /** When the timer ends, in server time, or 0 without a timer. */
  timerEndsAt: number;
  /** How many people who are online said that they are ready, and how many said that they need more time. */
  readyCount: number;
  moreCount: number;
  /** The region that the facilitator expanded for everybody, or null when none is. */
  expanded: Region | null;
  /** The vote that is open or whose results are on show, or null when there is none. */
  vote: VoteView | null;
  /** What this person said themselves, or null while they have not said anything. */
  mine: ReadyMark | null;
  /** Who said what, for the facilitator. Everybody else gets null. */
  names: MarkNames | null;
}

/** The document that the room holds as JSON text, or null when it is empty or is not a document that titles accept. */
function readStored(json: string): RichDocument | null {
  if (json === '') {return null;}
  try {
    return readDocument(JSON.parse(json), 'title');
  } catch {
    return null;
  }
}

/** What the room said about the marks when it has said nothing yet. */
const NO_MARKS: MarksUpdate = { mine: null };

export function readRetro(state: OfficeRoomState, marks: MarksUpdate = NO_MARKS): RetroView {
  const { retro } = state;
  const online = new Map<string, string>();
  for (const [id, person] of state.people) {
    if (person.online) {
      online.set(id, person.name);
    }
  }
  const named = (ids: string[]) =>
    ids
      .flatMap((id) => {
        const name = online.get(id);
        return name === undefined ? [] : [name];
      })
      .sort((a, b) => a.localeCompare(b));
  let names: MarkNames | null = null;
  if (marks.ready && marks.more) {
    const answered = new Set([...marks.ready, ...marks.more]);
    names = { ready: named(marks.ready), more: named(marks.more), waiting: named([...online.keys()].filter((id) => !answered.has(id))) };
  }
  return {
    id: retro.id,
    title: retro.title,
    subtitle: retro.subtitle,
    titleDoc: readStored(retro.titleDoc),
    subtitleDoc: readStored(retro.subtitleDoc),
    sprint: retro.sprint,
    nextSprint: retro.nextSprint,
    phase: isPhase(retro.phase) ? retro.phase : null,
    timerEndsAt: retro.timerEndsAt,
    readyCount: retro.readyCount,
    moreCount: retro.moreCount,
    expanded: isRegion(retro.expanded) ? retro.expanded : null,
    vote: readVote(retro.vote ?? ''),
    mine: marks.mine,
    names,
  };
}

/** The retro, kept up to date. Like the roster, it renders again only when something about it is different. */
export function useRetro(session: OfficeSession): RetroView {
  const [retro, setRetro] = useState(() => readRetro(session.state, session.marks));
  useEffect(() => {
    const refresh = () => {
      const next = readRetro(session.state, session.marks);
      setRetro((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    };
    refresh();
    const stopState = session.onState(refresh);
    const stopMarks = session.onMarks(refresh);
    return () => {
      stopState();
      stopMarks();
    };
  }, [session]);
  return retro;
}

const TICK_MS = 250;

/** The milliseconds left until `endsAt`, negative once it passed, or null without a timer. It counts by the clock of the server. */
export function useCountdown(endsAt: number, now: () => number): number | null {
  const [, tick] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (endsAt === 0) {
      return undefined;
    }
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, [endsAt]);
  return endsAt === 0 ? null : endsAt - now();
}

/** Minutes and seconds of a duration in milliseconds, rounding up so that the last second shows 00:01. */
export function formatClock(milliseconds: number): string {
  const total = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}
