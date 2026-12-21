import { type AuthContext, ServerError } from '@colyseus/core';
import { entrySchema, REFUSAL } from '@retroquack/shared';
import type { OfficeDeps } from './OfficeDeps.ts';
import { matchesKey } from './teamKey.ts';

/** The address of everybody when no header tells them apart. */
export const SHARED_ADDRESS = 'everybody';

/** A proxy appends what it knows at the end of the header, after anything that the client wrote. */
function addressOf({ headers }: AuthContext, addressHeader: string | undefined): string {
  const value = addressHeader && headers.get(addressHeader);
  return (value && value.split(',').at(-1)?.trim()) || SHARED_ADDRESS;
}

/** Runs before a place is reserved, so a wrong key never reaches the room. It answers with the address that the person keeps, to count the failed facilitator keys that they send later. */
export async function authenticate(deps: Pick<OfficeDeps, 'keyHash' | 'limiter' | 'addressHeader'>, options: unknown, context: AuthContext): Promise<{ address: string }> {
  const entry = entrySchema.safeParse(options);
  if (!entry.success) throw new ServerError(REFUSAL.invalid, 'invalid entry');
  const { limiter } = deps;
  const address = addressOf(context, deps.addressHeader);
  if (!limiter.start(address)) throw new ServerError(REFUSAL.tooManyAttempts, 'too many attempts');
  let success = false;
  try {
    success = await matchesKey(entry.data.key, deps.keyHash);
  } finally {
    limiter.finish(address, success);
  }
  if (!success) throw new ServerError(REFUSAL.wrongKey, 'wrong key');
  return { address };
}
