import { z } from 'zod';

/** An image is named by the SHA-256 of the WebP file that the server made from it, in lowercase hexadecimal. */
export const IMAGE_HASH_PATTERN = /^[a-f0-9]{64}$/;

export function isImageHash(value: unknown): value is string {
  return typeof value === 'string' && IMAGE_HASH_PATTERN.test(value);
}

/** The address of a stored image. It is relative, so it works behind any host and through the development proxy. */
export function imagePath(hash: string): string {
  return `/images/${hash}.webp`;
}

/** The longest description of an image that a note may carry, in characters. */
export const IMAGE_ALT_MAX = 120;
/** How many images a note and a whole board may hold. */
export const IMAGES_PER_NOTE = 1;
export const IMAGES_PER_BOARD = 40;

const IMAGE_MAX_MIB = 12;
/** The size that an original may have. The server counts it while the bytes arrive, and the client checks it before it sends. */
export const IMAGE_MAX_BYTES = IMAGE_MAX_MIB * 1024 * 1024;

/**
 * The only hosts that the server fetches a GIF from, by exact name and over https. Anything else is refused, which is what keeps a visitor from making the server reach the private network. These are the hosts that serve the files themselves, and not the pages that show them.
 */
export const GIF_HOSTS: readonly string[] = ['media.giphy.com', 'media0.giphy.com', 'media1.giphy.com', 'media2.giphy.com', 'media3.giphy.com', 'media4.giphy.com', 'i.giphy.com', 'media.tenor.com', 'c.tenor.com'];

/** Why the server did not accept an image. */
export const IMAGE_ERRORS = ['unauthorized', 'rateLimited', 'busy', 'tooLarge', 'unsupported', 'corrupt', 'tooManyFrames', 'tooSlow', 'notAllowed', 'unreachable', 'full', 'failed'] as const;
export type ImageError = (typeof IMAGE_ERRORS)[number];

/** What the server answers when it kept an image. */
export const imageStoredSchema = z.strictObject({ hash: z.string().regex(IMAGE_HASH_PATTERN), animated: z.boolean(), width: z.number().int().positive(), height: z.number().int().positive() });
export type ImageStored = z.infer<typeof imageStoredSchema>;

/** The longest link that the server accepts, in characters. */
const IMAGE_LINK_MAX = 2000;

/** What a client sends to have the server fetch a GIF from a link. */
export const imageLinkSchema = z.strictObject({ url: z.string().min(1).max(IMAGE_LINK_MAX) });

/** Where images are sent to and read from. */
export const IMAGES_ROUTE = '/images';
export const TICKET_HEADER = 'x-upload-ticket';
