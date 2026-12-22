import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify<string, Buffer, number, Buffer>(scrypt);
const LENGTH = 32;
const SALT_BYTES = 16;

/** Turns a key into the text that goes into TEAM_KEY_HASH. */
export async function hashKey(key: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await derive(key, salt, LENGTH);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

/** Compares a key with its hash, in a time that does not depend on how much of it is right. */
export async function matchesKey(key: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derive(key, salt, LENGTH), hash);
}

export function isKeyHash(text: string | undefined): text is string {
  return /^[0-9a-f]{32}:[0-9a-f]{64}$/.test(text ?? '');
}
