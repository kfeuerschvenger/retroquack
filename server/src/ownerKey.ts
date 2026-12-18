import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * The hash that the database keeps of the ownership key of a note. The key is 192 random bits made in the browser of the author, so it cannot be guessed or found in a list of likely keys, and a fast hash is enough: a slow one, as the team key needs, would only make every request that carries a key cost time. The salt of a slow hash defends against guessable secrets, and this one is not.
 */
export function hashOwnerKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/** Whether a key is the one behind a stored hash, in a time that does not depend on how much of it is right. */
export function matchesOwnerKey(key: string, storedHash: string): boolean {
  const left = Buffer.from(hashOwnerKey(key), 'hex');
  const right = Buffer.from(storedHash, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}
