import { CHAOS_EVENT_MS, DUCK_RAIN_SETTLE_MS } from '@retroquack/shared';

/** How long one duck takes to fall, and then to bounce once. */
const FALL_MS = 500;
const BOUNCE_MS = 250;
const BOUNCE_HEIGHT = 10;
/** The time from the start of a fall until what fell is at rest. */
export const DROP_MS = FALL_MS + BOUNCE_MS;
/** The time between one duck of a rain and the next. With the fall and the bounce, the last of ten lands before they start to wander. */
const STAGGER_MS = 80;
/** How long a duck takes to fade in with reduced motion, and to fade out when it leaves. */
const FADE_IN_MS = 600;
export const LEAVE_MS = 300;
/** How far over the top of the view a fall starts, and the shortest fall, for a spot that is over the view. */
const OVER_VIEW = 40;
const MIN_DROP = 120;

/** How a rain duck shows up, and the time of the browser at which it starts to. */
export interface Arrival {
  since: number;
  style: 'fall' | 'fade';
}

/** What a flock needs to know to show the ducks that are new to it. */
export interface Arrivals {
  /** Whether a rain started just now, as opposed to ducks that were on the floor when this person came in. */
  falling: boolean;
  reducedMotion: boolean;
}

/** How high over its spot a duck is, and how opaque. */
export interface Pose {
  lift: number;
  alpha: number;
}

const RESTING: Pose = { lift: 0, alpha: 1 };

/** Whether the ducks of a rain are still on their way down, by the clock of the server. A person who comes in later finds them on the floor, as does one whose browser does not know that clock yet, since its own may be far off. */
export function rainIsFalling(chaos: { event: string; eventEndsAt: number } | undefined, clock: { clockSynced: boolean; serverNow: () => number }): boolean {
  return clock.clockSynced && chaos?.event === 'duckRain' && clock.serverNow() - (chaos.eventEndsAt - CHAOS_EVENT_MS) < DUCK_RAIN_SETTLE_MS;
}

export const fallDelay = (index: number): number => index * STAGGER_MS;

/** How far a duck falls to reach a spot, from over the top of what the camera shows. */
export const dropHeight = (spotY: number, viewTop: number): number => Math.max(MIN_DROP, spotY - viewTop + OVER_VIEW);

/** A duck picks up speed as it falls and bounces once. With reduced motion it only fades in where it lands. */
export function arrivalPose(arrival: Arrival | null, time: number, drop: number): Pose {
  if (!arrival) {return RESTING;}
  const age = time - arrival.since;
  if (age < 0) {return { lift: 0, alpha: 0 };}
  if (arrival.style === 'fade') {return { lift: 0, alpha: Math.min(1, age / FADE_IN_MS) };}
  if (age < FALL_MS) {return { lift: Math.round(drop * (1 - (age / FALL_MS) ** 2)), alpha: 1 };}
  const bounce = Math.min(1, (age - FALL_MS) / BOUNCE_MS);
  return { lift: Math.round(BOUNCE_HEIGHT * Math.sin(bounce * Math.PI)), alpha: 1 };
}

/** Whether a rain duck comes down between two moments of the browser. A gap longer than the fall is a hidden tab, where nobody saw it. */
export function landsBetween(arrival: Arrival | null, from: number, to: number): boolean {
  if (arrival?.style !== 'fall' || to - from >= FALL_MS) {return false;}
  const landing = arrival.since + FALL_MS;
  return from < landing && to >= landing;
}

/** How opaque a duck that left at a time still is. Without a time it has not left. */
export const leaveAlpha = (leftAt: number | null, time: number): number => (leftAt === null ? 1 : Math.max(0, 1 - (time - leftAt) / LEAVE_MS));
