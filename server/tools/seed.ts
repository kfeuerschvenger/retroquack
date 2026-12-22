/**
 * Fills the open retro of a running office with invented notes, images, stacks, votes and actions, and can walk it all the way to the filing cabinet.
 *
 * usage: npm run seed --workspace server -- [--url http://localhost:2567] [--through writing|reveal|discussion|closing|archive] [--bots 5] [--force]
 *
 * The keys are read from TEAM_KEY and FACILITATOR_KEY, never from the command line. A server on this machine falls back to the keys of the development server. A retro that is closed stays in the filing cabinet for good, so `--through archive` belongs on a throwaway data directory.
 */
import { parseArgs } from 'node:util';
import { PHASE } from '@retroquack/shared';
import { readKeys, ToolError } from './lib/office.ts';
import { describeSeed, runSeed, SEED_STAGES, type SeedStage } from './lib/seedRetro.ts';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:2567' },
    through: { type: 'string', default: PHASE.discussion },
    bots: { type: 'string', default: '5' },
    force: { type: 'boolean', default: false },
  },
});

// The first Ctrl+C leaves the office and gives the facilitator role back, which is what keeps the next run from finding it taken. What was already written stays on the board. A second one ends the process at once.
const interruption = new AbortController();
process.once('SIGINT', () => {
  console.error('Stopping. What was written so far stays on the board.');
  interruption.abort();
});

try {
  if (!SEED_STAGES.includes(values.through as SeedStage)) {throw new ToolError(`--through must be one of ${SEED_STAGES.join(', ')}`);}
  const { teamKey, facilitatorKey } = readKeys(values.url);
  if (!facilitatorKey) {throw new ToolError('Set FACILITATOR_KEY in the environment: the key of the facilitator role at this address.');}
  const summary = await runSeed({ signal: interruption.signal, url: values.url, teamKey, facilitatorKey, through: values.through as SeedStage, bots: Number(values.bots), force: values.force, log: (line) => console.log(line) });
  console.log('');
  for (const line of describeSeed(summary)) {console.log(line);}
  process.exit(0);
} catch (error) {
  console.error(error instanceof ToolError ? error.message : error);
  process.exit(1);
}
