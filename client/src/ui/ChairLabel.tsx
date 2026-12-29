import { useSyncExternalStore } from 'react';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { useRider } from '../net/useChaos.ts';
import { useCountdown } from '../net/useRetro.ts';
import { chairAction, chairRefusal } from '../objects/chair.ts';
import { ObjectLabel } from './ObjectLabel.tsx';
import { useOffice, useRoom } from './OfficeContext.tsx';

/** The label of the rolling chair, which tells whether it is free, who has it and the wait to get on again. It is not a live region. */
export function ChairLabel({ bridge }: Readonly<{ bridge: OfficeBridge }>) {
  const { session } = useOffice();
  const { focus } = useRoom();
  const rider = useRider(session);
  const waitEndsAt = useSyncExternalStore(session.rideWait.subscribe, session.rideWait.get);
  useCountdown(waitEndsAt > session.serverNow() ? waitEndsAt : 0, session.serverNow);
  const use = { focus, rider, me: session.id, waitEndsAt };
  return <ObjectLabel bridge={bridge} id="chair" action={chairAction(use)} refusal={chairRefusal(use, session.serverNow())} />;
}
