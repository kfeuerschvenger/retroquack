/** The events of the red button. The server picks one of these, so an event that is added here joins the pick. */
export const CHAOS_EVENTS = ['disco', 'blackout', 'lowGravity'] as const;
export type ChaosEvent = (typeof CHAOS_EVENTS)[number];

/** How long the red beacon announces an event, how long the event then lasts, and how long the red button rests for the whole room after it. */
export const CHAOS_BEACON_MS = 3000;
export const CHAOS_EVENT_MS = 20_000;
export const CHAOS_REST_MS = 60_000;

export function isChaosEvent(value: string): value is ChaosEvent {
  return (CHAOS_EVENTS as readonly string[]).includes(value);
}
