import { createInterface } from 'node:readline/promises';
import { hashKey } from '../src/teamKey.ts';

// The key is asked for instead of taken as an argument, which would leave it in the history of the terminal.
const terminal = createInterface({ input: process.stdin, output: process.stderr });
const key = (await terminal.question('Team key: ')).trim();
terminal.close();
if (key.length < 6) {
  console.error('The key needs at least 6 characters.');
  process.exit(1);
}
console.log(`TEAM_KEY_HASH=${await hashKey(key)}`);
