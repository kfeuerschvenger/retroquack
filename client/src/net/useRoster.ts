import { useEffect, useState } from 'react';
import type { OfficeSession } from './session.ts';

export interface Roster {
  /** The session id of whoever holds the role of facilitator, or an empty text. */
  facilitator: string;
  /** Everybody in the office, in alphabetical order. */
  people: { id: string; name: string; online: boolean }[];
}

/** Reads who is in the office and who facilitates. */
export function readRoster(session: OfficeSession): Roster {
  const people: Roster['people'] = [];
  for (const [id, person] of session.state.people) {
    people.push({ id, name: person.name, online: person.online });
  }
  people.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { facilitator: session.facilitator, people };
}

/** The roster, kept up to date. The state changes with every step that anybody takes, so the interface only renders again when the roster itself is different. */
export function useRoster(session: OfficeSession): Roster {
  const [roster, setRoster] = useState(() => readRoster(session));
  useEffect(() => {
    const refresh = () => {
      const next = readRoster(session);
      setRoster((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    };
    refresh();
    return session.onState(refresh);
  }, [session]);
  return roster;
}
