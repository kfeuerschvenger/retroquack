import type { OfficeRoomState } from '@retroquack/shared';
import { useCallback, useSyncExternalStore } from 'react';
import type { OfficeSession } from './session.ts';

/** One value of the shared state, kept up to date. It renders again only when the value changes. */
function useShared<T extends string | number | boolean>(session: OfficeSession, read: (state: OfficeRoomState) => T): T {
  const subscribe = useCallback((listener: () => void) => session.onState(listener), [session]);
  return useSyncExternalStore(subscribe, () => read(session.state));
}

const readEvent = (state: OfficeRoomState): string => state.chaos?.event ?? '';
const readGoose = (state: OfficeRoomState): boolean => state.goose?.present ?? false;
const readRest = (state: OfficeRoomState): number => state.chaos?.restEndsAt ?? 0;

/** The cups of coffee of this person that still work. */
export function useCups(session: OfficeSession): number {
  const read = useCallback((state: OfficeRoomState): number => state.people.get(session.id)?.coffee ?? 0, [session]);
  return useShared(session, read);
}

const readRider = (state: OfficeRoomState): string => state.chair?.rider ?? '';

/** The session id of who rides the chair, or an empty text while it is free. */
export const useRider = (session: OfficeSession): string => useShared(session, readRider);

/** The name of the running event, or an empty text without one. */
export const useChaosEvent = (session: OfficeSession): string => useShared(session, readEvent);

/** When the red button stops resting, by the clock of the server, or 0 before its first event. */
export const useRestEnd = (session: OfficeSession): number => useShared(session, readRest);

/** Whether the goose is in. */
export const useGoose = (session: OfficeSession): boolean => useShared(session, readGoose);
