import { REFUSAL } from '@retroquack/shared';

/** The tables of copy that a refusal can be read against. Each has the line for a server that could not be reached. */
export interface Problems {
  unavailable: string;
}

/**
 * The key of the line of copy that tells what a refusal code means. It is the one table of codes for the whole interface: each window passes its own copy, and a code that the copy has no line for is something the person cannot act on, so it reads as `unavailable`. The codes `taken` and `conflict` are both 409, and the line that the copy has says which one it meant.
 */
export function refusalKey<P extends Problems>(code: number, problems: P): keyof P {
  for (const [name, value] of Object.entries(REFUSAL)) {
    if (value === code && name !== 'unavailable' && name in problems) {return name as keyof P;}
  }
  return 'unavailable';
}
