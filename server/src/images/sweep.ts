import { LIMITS } from './limits.ts';
import type { ImageStore } from './ImageStore.ts';

/** What the sweep needs to know of the notes: the hash of every image that any note of any retro shows. */
export interface ImageReferences {
  imageHashes(): Set<string>;
}

/**
 * Removes the images that no note shows. Images are not tracked in the database: the note document is the only record of which image a note has, so there is no second list that could disagree with it, and the sweep derives what is in use from the notes themselves.
 *
 * An image that was just uploaded has no note yet, so a file is removed only when it is not referenced and nobody has written or asked for it for `graceMs`. A repeated upload renews the time of the file. It runs when the server starts and when a retro is closed: both are quiet moments, and a retro is the only time that notes are deleted in numbers. Past boards keep their images, because their notes still show them.
 *
 * It answers how many files it removed.
 */
export function sweepImages(store: ImageStore, notes: ImageReferences, graceMs: number = LIMITS.orphanGraceMs, now = Date.now()): number {
  const used = notes.imageHashes();
  let removed = 0;
  for (const image of store.list()) {
    if (used.has(image.hash) || now - image.touchedAt < graceMs) {continue;}
    if (store.remove(image.hash)) {removed += 1;}
  }
  return removed;
}
