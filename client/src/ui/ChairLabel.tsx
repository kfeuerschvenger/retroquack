import type { ChairId } from '@retroquack/shared';
import { useSyncExternalStore } from 'react';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { useRiddenChair, useRider } from '../net/useChaos.ts';
import { useCountdown } from '../net/useRetro.ts';
import { chairAction, chairRefusal } from '../objects/chair.ts';
import { ObjectLabel } from './ObjectLabel.tsx';
import { useOffice, useRoom } from './OfficeContext.tsx';

/** The label of one rolling chair, which tells whether it is free, who has it and the wait to get on again. It is not a live region. */
export function ChairLabel({ bridge, chair }: Readonly<{ bridge: OfficeBridge; chair: ChairId }>) {
  const { session } = useOffice();
  const { focus } = useRoom();
  const rider = useRider(session, chair);
  const ridden = useRiddenChair(session);
  const waitEndsAt = useSyncExternalStore(session.rideWait.subscribe, session.rideWait.get);
  useCountdown(waitEndsAt > session.serverNow() ? waitEndsAt : 0, session.serverNow);
  const use = { focus, rider, me: session.id, elsewhere: ridden !== '' && ridden !== chair, waitEndsAt };
  return <ObjectLabel bridge={bridge} id={chair} action={chairAction(use)} refusal={chairRefusal(use, session.serverNow())} />;
}
