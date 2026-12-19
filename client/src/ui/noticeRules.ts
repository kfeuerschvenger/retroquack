/**
 * Whether somebody is told about the note on show. Everybody but the facilitator is, the writer of the note included: a notice that skipped the writer would show who wrote it to anybody who watched who was left out.
 */
export function needsSpotlightNotice(spotlit: unknown, facilitating: boolean): boolean {
  return Boolean(spotlit) && !facilitating;
}
