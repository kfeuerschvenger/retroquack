import type { Character } from '@retroquack/shared';
import { createContext, useContext, useEffect } from 'react';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import type { OfficeSession } from '../net/session.ts';
import type { RetroView } from '../net/useRetro.ts';
import type { Roster } from '../net/useRoster.ts';
import type { ZoneStanding } from '../net/useVote.ts';
import type { Hints } from './useHints.ts';
import type { News } from './useNews.ts';
import type { WindowStore } from './windowStore.ts';

/** What every part of the interface may reach. It is made of things that rarely change, so a part that reads it is not drawn again for the movements of the office. */
export interface OfficeContextValue {
  session: OfficeSession;
  bridge: OfficeBridge;
  windows: WindowStore;
  /** The character of this person, and the way to change it. */
  character: Character;
  onCharacter: (character: Character) => void;
  news: News;
  hints: Hints;
}

/** What the room says about the retro and the people, which changes with the shared state. */
export interface RoomContextValue {
  retro: RetroView;
  roster: Roster;
  /** Whether this person holds the role of facilitator. */
  facilitating: boolean;
  /** Whether focus mode is on. */
  focus: boolean;
  /** Whether the connection is up and its state is current. */
  online: boolean;
  /** How many people are in the office. */
  present: number;
  /** Who stands in each zone of a vote in zone mode. */
  standing: ZoneStanding;
  /** Whether this browser answered the vote on show. */
  voted: boolean;
}

export const OfficeContext = createContext<OfficeContextValue | null>(null);
export const RoomContext = createContext<RoomContextValue | null>(null);

function required<T>(value: T | null, name: string): T {
  if (value === null) {throw new Error(`${name} is read outside the office`);}
  return value;
}

export const useOffice = (): OfficeContextValue => required(useContext(OfficeContext), 'The office');
export const useRoom = (): RoomContextValue => required(useContext(RoomContext), 'The room');

/** Keeps the office from moving while `active` is true, and lets go when it is not or when the part that holds it goes away. */
export function useInputLock(active: boolean): void {
  const { bridge } = useOffice();
  useEffect(() => (active ? bridge.holdInput() : undefined), [bridge, active]);
}
