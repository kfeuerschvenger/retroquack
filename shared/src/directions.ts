/** Directions in the row order of every character and duck sheet. */
export const DIRECTIONS = ['up', 'left', 'down', 'right'] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** The direction that best matches a movement. The current one wins ties, so diagonals do not flicker. */
export function facing(dx: number, dy: number, current: Direction): Direction {
  if (dx === 0 && dy === 0) return current;
  const horizontal = dx < 0 ? 'left' : 'right';
  const vertical = dy < 0 ? 'up' : 'down';
  const isDiagonal = Math.abs(Math.abs(dx) - Math.abs(dy)) < 0.2 * Math.hypot(dx, dy);
  if (isDiagonal && (current === horizontal || current === vertical)) return current;
  return Math.abs(dx) > Math.abs(dy) ? horizontal : vertical;
}
