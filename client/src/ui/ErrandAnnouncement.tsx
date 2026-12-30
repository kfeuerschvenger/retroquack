import { useSyncExternalStore } from 'react';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { declarationOf, type ObjectId } from '../objects/registry.ts';
import { es } from './es.ts';

const nameOf = (id: ObjectId) => declarationOf(id).label.name;

/** Tells a screen reader that using an object started a walk to it, since until the person gets there nothing else answers the press, and why such a walk was refused on the way. */
export function ErrandAnnouncement({ bridge }: Readonly<{ bridge: OfficeBridge }>) {
  const heading = useSyncExternalStore(bridge.subscribe, () => bridge.getState().heading);
  const refusal = useSyncExternalStore(bridge.subscribe, () => bridge.getState().refusal);
  const walking = heading && es.walkingTo(nameOf(heading));
  const refused = refusal && es.refusedOnTheWay(nameOf(refusal.id), refusal.reason);
  return <output className="sr-only">{walking ?? refused}</output>;
}
