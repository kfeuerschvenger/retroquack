/** How long each picture of a strike stays, and how many times the pictures play. */
export const STRIKE_FRAME_MS = 120;
const STRIKE_ROUNDS = 4;

/** The pictures that a strike shows, in order, ending with the still one. With reduced motion there are none. */
export function strikeSequence(sprites: { closed: string; strike?: readonly string[] }, reducedMotion: boolean): string[] {
  const frames = sprites.strike ?? [];
  if (reducedMotion || frames.length === 0) {return [];}
  return [...Array.from({ length: STRIKE_ROUNDS }, () => frames).flat(), sprites.closed];
}
