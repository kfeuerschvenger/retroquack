import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { useChaosEvent, useRestEnd } from '../net/useChaos.ts';
import { useCountdown } from '../net/useRetro.ts';
import { redButtonRefusal } from '../objects/redButton.ts';
import { ObjectLabel } from './ObjectLabel.tsx';
import { useOffice, useRoom } from './OfficeContext.tsx';

/** The label of the red button, which counts down its rest and says why it is refused. It is apart so that the countdown draws nothing else again. */
export function RedButtonLabel({ bridge }: Readonly<{ bridge: OfficeBridge }>) {
  const { session } = useOffice();
  const { focus, retro } = useRoom();
  const event = useChaosEvent(session);
  const restEndsAt = useRestEnd(session);
  // The countdown only ticks while there is a rest left to count.
  useCountdown(restEndsAt > session.serverNow() ? restEndsAt : 0, session.serverNow);
  const refusal = redButtonRefusal({ focus, event, restEndsAt, phase: retro.phase ?? '' }, session.serverNow());
  return <ObjectLabel bridge={bridge} id="redButton" refusal={refusal} />;
}
