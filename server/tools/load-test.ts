/**
 * Fills the office with simulated people who walk, change direction and react, and measures what each of them receives.
 *
 * usage: npm run load --workspace server -- [--url http://localhost:2567] [--people 25] [--seconds 30] [--board [--writers 8] [--keep]]
 *
 * The team key is read from TEAM_KEY, and it is the one of the development server by default on this machine. With --board, the first person is the facilitator, who takes the role with FACILITATOR_KEY, and some of the others write, move and edit notes during private writing before the facilitator turns them over. The run needs a retro that waits with no notes, and it deletes what it wrote and discards the retro afterwards unless --keep is given.
 */
import { parseArgs } from 'node:util';
import { readKeys, ToolError } from './lib/office.ts';
import { runLoad } from './lib/loadRun.ts';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:2567' },
    people: { type: 'string', default: '25' },
    seconds: { type: 'string', default: '30' },
    board: { type: 'boolean', default: false },
    writers: { type: 'string', default: '8' },
    keep: { type: 'boolean', default: false },
  },
});

// The first Ctrl+C stops the run and takes its notes away. A second one ends the process at once.
const interruption = new AbortController();
process.once('SIGINT', () => {
  console.error('Stopping, and taking the notes of the run away. Press Ctrl+C again to leave them.');
  interruption.abort();
});

try {
  // Only a board run takes the facilitator role, so only it needs the key.
  const { teamKey, facilitatorKey } = readKeys(values.url, process.env, values.board);
  const report = await runLoad({
    signal: interruption.signal,
    url: values.url,
    teamKey,
    facilitatorKey,
    people: Number(values.people),
    seconds: Number(values.seconds),
    board: values.board,
    writers: Number(values.writers),
    keep: values.keep,
    log: (line) => console.log(line),
  });
  console.table(report.rows);
  process.exit(report.drops > 0 ? 1 : 0);
} catch (error) {
  console.error(error instanceof ToolError ? error.message : error);
  process.exit(1);
}
