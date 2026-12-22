import { createInterface } from 'node:readline/promises';
import { hashKey } from '../src/teamKey.ts';

const MIN_KEY_LENGTH = 6;

// `--facilitator` creates the hash of the facilitator key instead of the one of the team.
const facilitator = process.argv.includes('--facilitator');
const label = facilitator ? 'Facilitator' : 'Team';
const variable = facilitator ? 'FACILITATOR_KEY_HASH' : 'TEAM_KEY_HASH';

// The key is asked for instead of taken as an argument, which would leave it in the history of the terminal.
const terminal = createInterface({ input: process.stdin, output: process.stderr });
const answer = await terminal.question(`${label} key: `);
const key = answer.trim();
terminal.close();
if (key.length < MIN_KEY_LENGTH) {
  console.error(`The key needs at least ${MIN_KEY_LENGTH} characters.`);
  process.exit(1);
}
console.log(`${variable}=${await hashKey(key)}`);
