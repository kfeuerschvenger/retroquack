import { createInterface } from 'node:readline/promises';
import { hashKey } from '../src/teamKey.ts';

// `--facilitator` creates the hash of the facilitator key instead of the one of the team.
const facilitator = process.argv.includes('--facilitator');
const label = facilitator ? 'Facilitator' : 'Team';
const variable = facilitator ? 'FACILITATOR_KEY_HASH' : 'TEAM_KEY_HASH';

// The key is asked for instead of taken as an argument, which would leave it in the history of the terminal.
const terminal = createInterface({ input: process.stdin, output: process.stderr });
const key = (await terminal.question(`${label} key: `)).trim();
terminal.close();
if (key.length < 6) {
  console.error('The key needs at least 6 characters.');
  process.exit(1);
}
console.log(`${variable}=${await hashKey(key)}`);
