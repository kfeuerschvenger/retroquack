import { CHAOS_BEACON_MS, CHAOS_EVENT_MS, isChaosEvent, type ChaosEvent } from '@retroquack/shared';

/** The event that runs now, and how long ago it began. */
export interface EventView {
  event: ChaosEvent;
  elapsedMs: number;
}

/** How long the disco keeps its colours, which is two changes a second, under the three flashes that are the limit. */
const DISCO_STEP_MS = 500;
/** How much the beam of a headlamp flickers, as a share of its size, and how many times a second. */
const LAMP_FLICKER = 0.03;
const LAMP_FLICKERS_PER_SECOND = 1.5;
/** How long the beacon takes to come down, and to go back up, and how long one turn of its beams takes. One turn a second with two beams passes each place twice a second. */
const BEACON_TRAVEL_MS = 500;
const BEACON_TURN_MS = 1000;
/** How high everybody floats in low gravity, how far they bob around that height and how long one bob takes. */
const FLOAT_HEIGHT = 10;
const BOB_HEIGHT = 4;
const BOB_PERIOD_MS = 1800;

const MS_PER_SECOND = 1000;
const TURN = Math.PI * 2;

/** When the event itself starts, after the beacon, by the clock of the server. */
const startOf = (eventEndsAt: number): number => eventEndsAt - CHAOS_EVENT_MS;

/** What to show of the event at a time of the server, or null while there is none or the beacon still announces it. It depends on nothing else, so that somebody who enters in the middle of an event sees it at the same moment as everybody. */
export function eventView(chaos: { event: string; eventEndsAt: number } | undefined, now: number): EventView | null {
  if (!chaos || !isChaosEvent(chaos.event) || now >= chaos.eventEndsAt || now < startOf(chaos.eventEndsAt)) {return null;}
  return { event: chaos.event, elapsedMs: now - startOf(chaos.eventEndsAt) };
}

/** How long the beacon has been announcing an event, or null when it does not. */
export function beaconElapsed(chaos: { event: string; eventEndsAt: number } | undefined, now: number): number | null {
  if (!chaos || !isChaosEvent(chaos.event) || now >= startOf(chaos.eventEndsAt)) {return null;}
  // A clock that runs early never counts back.
  return Math.max(0, now - (startOf(chaos.eventEndsAt) - CHAOS_BEACON_MS));
}

/** How far the beacon is out of the ceiling, from 0 to 1. With reduced motion it is simply down. */
export function beaconDrop(elapsedMs: number, reducedMotion: boolean): number {
  if (reducedMotion) {return 1;}
  return Math.max(0, Math.min(1, elapsedMs / BEACON_TRAVEL_MS, (CHAOS_BEACON_MS - elapsedMs) / BEACON_TRAVEL_MS));
}

/** The angle of the first beam of the beacon, in radians. With reduced motion there are no beams. */
export function beaconAngle(elapsedMs: number, reducedMotion: boolean): number | null {
  return reducedMotion ? null : ((elapsedMs % BEACON_TURN_MS) / BEACON_TURN_MS) * TURN;
}

/** Which colours of the disco show, counted from the start of the event. */
export function discoStep({ elapsedMs }: EventView): number {
  return Math.floor(elapsedMs / DISCO_STEP_MS);
}

/** The size of each beam of light in a blackout, as a share of its still size. It flickers between three sizes, so that the dark is drawn again a few times a second and not on every frame. With reduced motion it does not flicker. */
export function lampScale({ elapsedMs }: EventView, reducedMotion: boolean): number {
  if (reducedMotion) {return 1;}
  return 1 + LAMP_FLICKER * Math.round(Math.sin((elapsedMs / MS_PER_SECOND) * LAMP_FLICKERS_PER_SECOND * TURN));
}

/** How far over the floor characters and ducks are drawn. With reduced motion they float at one height. */
export function floatHeight(view: EventView | null, reducedMotion: boolean): number {
  if (view?.event !== 'lowGravity') {return 0;}
  if (reducedMotion) {return FLOAT_HEIGHT;}
  return FLOAT_HEIGHT + Math.round(BOB_HEIGHT * Math.sin((view.elapsedMs / BOB_PERIOD_MS) * TURN));
}
