/** The events of the red button. The server picks one of these, so an event that is added here joins the pick. */
export const CHAOS_EVENTS = ['disco', 'blackout', 'lowGravity'] as const;
export type ChaosEvent = (typeof CHAOS_EVENTS)[number];

/** How long the red beacon announces an event, how long the event then lasts, and how long the red button rests for the whole room after it. */
export const CHAOS_BEACON_MS = 3000;
export const CHAOS_EVENT_MS = 20_000;
export const CHAOS_REST_MS = 60_000;

/** The id of the duck that lives in the office. It never leaves. */
export const RESIDENT_DUCK_ID = 'resident';
/** How many ducks the office holds, the resident one included. A release past this brings the goose. */
export const DUCK_CAP = 5;
/** How long a released duck stays. */
export const DUCK_LIFETIME_MS = 180_000;
/** How often one connection may release a duck. */
export const DUCK_RELEASE_INTERVAL_MS = 10_000;
/** The longest a visit of the goose lasts. Every released duck is gone by its end. */
export const GOOSE_VISIT_MS = 8000;

export function isChaosEvent(value: string): value is ChaosEvent {
  return (CHAOS_EVENTS as readonly string[]).includes(value);
}
