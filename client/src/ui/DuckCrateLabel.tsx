import { useSyncExternalStore } from 'react';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { useGoose } from '../net/useChaos.ts';
import { useCountdown } from '../net/useRetro.ts';
import { releaseRefusal } from '../objects/duckCrate.ts';
import { ObjectLabel } from './ObjectLabel.tsx';
import { useOffice, useRoom } from './OfficeContext.tsx';

/** The label of the duck crate, which says why it releases nothing and counts down the wait of this person. It is apart so that the countdown draws nothing else again. */
export function DuckCrateLabel({ bridge }: Readonly<{ bridge: OfficeBridge }>) {
  const { session } = useOffice();
  const { focus, retro } = useRoom();
  const goose = useGoose(session);
  const waitEndsAt = useSyncExternalStore(session.duckWait.subscribe, session.duckWait.get);
  // The countdown only ticks while there is a wait left to count.
  useCountdown(waitEndsAt > session.serverNow() ? waitEndsAt : 0, session.serverNow);
  const refusal = releaseRefusal({ focus, goose, phase: retro.phase ?? '', waitEndsAt }, session.serverNow());
  return <ObjectLabel bridge={bridge} id="duckCrate" refusal={refusal} />;
}
