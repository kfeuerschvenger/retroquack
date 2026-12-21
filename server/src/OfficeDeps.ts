import type { AttemptLimiter } from './AttemptLimiter.ts';
import type { FeedbackLimiter } from './FeedbackLimiter.ts';
import type { ImageLookup } from './NoteBoard.ts';
import type { Storage } from './storage/Storage.ts';
import type { UploadTickets } from './images/UploadTickets.ts';

/**
 * Everything that an office needs from outside, in one place. A room is built from one of these, so two offices, or a room in a test, never share a key, a limiter or a database by accident. The keys, the limiters and the address header are read when they are needed, so replacing them takes effect at once. The storage and the image service are handed to the room's services when the room is created, so replacing them only reaches rooms created afterwards.
 */
export interface OfficeDeps {
  /** Where the retros live. Without it the office runs, and nothing is kept. */
  storage: Storage | undefined;
  /** The hash of the team key. */
  keyHash: string;
  /** The hash of the facilitator key. */
  facilitatorKeyHash: string;
  /** Counts the failed team keys of each address. */
  limiter: AttemptLimiter;
  /**
   * Counts failed facilitator keys apart from failed team keys. Whoever knows the team key can try this one, so it has its own budget, and a person who mistypes one key never loses the other. Fewer attempts fit here, because very few people ever need it.
   */
  facilitatorLimiter: AttemptLimiter;
  /** Counts the opinions of each address in a day. The address is kept in memory only. */
  feedbackLimiter: FeedbackLimiter;
  /** The header where the proxy writes the address of the client. Any other header can be invented by the client, so it is never read. */
  addressHeader: string | undefined;
  /** Where images are kept and who may send them. Without them the office has no images, and a note that names one is refused. */
  images: { store: ImageLookup; tickets: UploadTickets } | undefined;
  /** Runs after a retro is closed. */
  afterClose: (() => void) | undefined;
  /** The time, in milliseconds since the epoch. */
  now: () => number;
}
