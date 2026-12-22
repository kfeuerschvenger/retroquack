import { countZones, zoneAt } from '@retroquack/shared';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { OfficeSession } from './session.ts';

/** How many people stand in each zone right now, and the zone that this person stands in, or -1. */
export interface ZoneStanding {
  counts: number[];
  mine: number;
}

const NOBODY: ZoneStanding = { counts: [], mine: -1 };

function standing(session: OfficeSession, options: number): ZoneStanding {
  if (options === 0) {return NOBODY;}
  const places: { x: number; y: number }[] = [];
  for (const [, person] of session.state.people) {
    if (person.online) {
      places.push({ x: person.x, y: person.y });
    }
  }
  const me = session.state.people.get(session.id);
  return { counts: countZones(options, places), mine: me ? zoneAt(options, me) : -1 };
}

/** Who stands in each zone of a vote in zone mode, kept up to date as people walk. It is the same count that the server makes when the vote ends. With no options it is empty and does nothing. */
export function useZoneStanding(session: OfficeSession, options: number): ZoneStanding {
  const [current, setCurrent] = useState(() => standing(session, options));
  useEffect(() => {
    const refresh = () => {
      const next = standing(session, options);
      setCurrent((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next));
    };
    refresh();
    return session.onState(refresh);
  }, [session, options]);
  return current;
}

/** Whether this browser already answered the anonymous vote with this id. */
export function useVoted(session: OfficeSession, voteId: string | null): boolean {
  const voted = useSyncExternalStore(session.subscribeVoted, session.getVoted);
  return voteId !== null && voted === voteId;
}

/** The constants of the 32 bit FNV-1a hash that spreads the people of a zone. */
const FNV_OFFSET_BASIS = 2166136261;
const FNV_PRIME = 16777619;

/** Two numbers in [0, 1) that come from a session id, so that the people who walk to one zone settle in different places of it instead of one on top of another. */
export function spreadSeed(id: string): [number, number] {
  let hash = FNV_OFFSET_BASIS;
  for (const char of id) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), FNV_PRIME) >>> 0;
  }
  return [(hash & 0xffff) / 0x10000, ((hash >>> 16) & 0xffff) / 0x10000];
}
