import { useSyncExternalStore } from 'react';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { useCups } from '../net/useChaos.ts';
import { useCountdown } from '../net/useRetro.ts';
import { coffeeRefusal, coffeeWords } from '../objects/coffee.ts';
import { ObjectLabel } from './ObjectLabel.tsx';
import { useOffice, useRoom } from './OfficeContext.tsx';

/** The label of the coffee machine, which tells the cups that work and counts down the wait for the next one. It is not a live region, so that no cup is announced. */
export function CoffeeLabel({ bridge }: Readonly<{ bridge: OfficeBridge }>) {
  const { session } = useOffice();
  const { focus } = useRoom();
  const cups = useCups(session);
  const waitEndsAt = useSyncExternalStore(session.coffeeWait.subscribe, session.coffeeWait.get);
  useCountdown(waitEndsAt > session.serverNow() ? waitEndsAt : 0, session.serverNow);
  const { action, refusal } = coffeeWords(cups, coffeeRefusal({ focus, waitEndsAt }, session.serverNow()));
  return <ObjectLabel bridge={bridge} id="coffee" action={action} refusal={refusal} />;
}
