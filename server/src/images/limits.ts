const MIB = 1024 * 1024;
const MAX_INPUT_MIB = 12;
const MAX_OUTPUT_MIB = 5;

/**
 * Every limit of the image pipeline in one place. It has no imports, because the conversion worker loads it too, and a worker should load nothing it does not need.
 *
 * The numbers are sized for a device with 2 GB of memory that also runs the office: a decoded frame takes four bytes a pixel, so the pixel limits are what bound the memory of a conversion.
 */
export const LIMITS = {
  /** An original is refused above this size, counted while it streams in. It is the same number as `IMAGE_MAX_BYTES` of the shared package, which the client checks before it sends. */
  maxInputBytes: MAX_INPUT_MIB * MIB,
  /** The longest side of what is stored. */
  maxSide: 1200,
  /** A still image is refused above this many pixels, before it is decoded (a 6000 by 4000 photo is 24 million). */
  maxStillPixels: 24_000_000,
  /** An animation is refused above this many pixels in all its frames together (a 480 by 270 GIF may have 300 frames). */
  maxAnimatedPixels: 40_000_000,
  maxFrames: 300,
  /** The largest file that is stored. A conversion that ends above it is tried again with less quality, and refused if it is still above. */
  maxOutputBytes: MAX_OUTPUT_MIB * MIB,
  /** One conversion may take this long. Past it the worker is stopped and its job is refused. */
  conversionTimeoutMs: 35_000,
  /** The longest that a request waits for its answer, queue included. The proxy gives up at 60 seconds, so the server answers before it does. */
  requestDeadlineMs: 50_000,
  /** How many conversions may wait behind the ones that run. Past it a new image is refused at once. */
  queueLimit: 4,
  /** How many images may be in flight at all, counting the ones that are still being read. It bounds the memory of the bodies that are held. */
  maxPending: 6,
  /** How long an uploaded body may take to arrive, and how long a whole fetch of a link with its redirects may take. */
  readTimeoutMs: 30_000,
  linkTimeoutMs: 15_000,
  /** A worker that has nothing to do for this long is stopped, so that an office that has not used images in a while holds no memory for them. */
  workerIdleMs: 60_000,
  /** How much the stored images may weigh together. */
  maxStoredBytes: 1024 * 1024 * 1024,
  redirects: 3,
  /** Images that nothing references are removed after this long, so that a draft written over a long session, or a restart, does not lose the image that it was uploaded for. */
  orphanGraceMs: 24 * 60 * 60 * 1000,
  /** When the folder is full, images that nothing references and that are older than this are removed, the oldest first, to make room. */
  evictGraceMs: 60 * 60 * 1000,
  /** How often the folder is swept while the server runs. */
  sweepIntervalMs: 10 * 60 * 1000,
  /** How many bytes one address may add to the folder in an hour. */
  perAddressBytesPerHour: 100 * 1024 * 1024,
  /** How many images one ticket, and one address, may send in a minute. */
  perTicketPerMinute: 8,
  perAddressPerMinute: 30,
} as const;
