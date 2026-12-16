import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify<string, Buffer, number, Buffer>(scrypt);
const LENGTH = 32;

/** Turns a key into the text that goes into TEAM_KEY_HASH. */
export async function hashKey(key: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(key, salt, LENGTH)).toString('hex')}`;
}

/** Compares a key with its hash, in a time that does not depend on how much of it is right. */
export async function matchesKey(key: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derive(key, salt, LENGTH), hash);
}

export function isKeyHash(text: string | undefined): text is string {
  return /^[0-9a-f]{32}:[0-9a-f]{64}$/.test(text ?? '');
}
