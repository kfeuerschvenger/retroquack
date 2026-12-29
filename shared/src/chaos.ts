/** The events of the red button. The server picks one of these, so an event that is added here joins the pick. */
export const CHAOS_EVENTS = ['disco', 'blackout', 'lowGravity', 'duckRain'] as const;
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

/** How many ducks fall in a duck rain. They do not count toward the cap. */
export const DUCK_RAIN_COUNT = 10;
/** How long a rain duck stays where it landed before it wanders, which covers its whole fall in every browser. */
export const DUCK_RAIN_SETTLE_MS = 1500;

/** How often one connection may drink a cup of coffee. */
export const COFFEE_INTERVAL_MS = 5000;
/** How long coffee lasts after the last cup. Then the count starts again. */
export const COFFEE_LASTS_MS = 45_000;
/** The most cups that count. The last one makes the character shake. */
export const COFFEE_MAX_CUPS = 3;
const FIRST_CUP_SPEED = 1.25;
const MORE_CUPS_SPEED = 1.5;
/** The walking speed, as a factor of the usual one, by the number of cups. */
const COFFEE_SPEEDS = [1, FIRST_CUP_SPEED, MORE_CUPS_SPEED, MORE_CUPS_SPEED] as const;

export const coffeeSpeed = (cups: number): number => COFFEE_SPEEDS[Math.min(cups, COFFEE_MAX_CUPS)] ?? 1;

export const coffeeShakes = (cups: number): boolean => cups >= COFFEE_MAX_CUPS;

export function isChaosEvent(value: string): value is ChaosEvent {
  return (CHAOS_EVENTS as readonly string[]).includes(value);
}
