import type { OfficeRoomState } from '@retroquack/shared';
import { useCallback, useSyncExternalStore } from 'react';
import type { OfficeSession } from './session.ts';

/** Whether focus mode is on. A room that has not sent its chaos yet is not in focus. */
export const readFocus = (state: OfficeRoomState): boolean => state.chaos?.focus ?? false;

/** Focus mode, kept up to date. It renders again only when it turns on or off. */
export function useFocus(session: OfficeSession): boolean {
  const subscribe = useCallback((listener: () => void) => session.onState(listener), [session]);
  return useSyncExternalStore(subscribe, () => readFocus(session.state));
}
