import { hashKey, isKeyHash } from './teamKey.ts';
import { startServer } from './createServer.ts';
import { OfficeRoom } from './OfficeRoom.ts';

const DEFAULT_PORT = 2567;
const DEVELOPMENT_KEY = 'cuac';

/** Reads the hash of the team key. Only a server that was started for development may run without one. */
async function readKeyHash(): Promise<string> {
  const hash = process.env.TEAM_KEY_HASH;
  if (isKeyHash(hash)) return hash;
  if (hash || !process.argv.includes('--development')) {
    console.error('TEAM_KEY_HASH is missing or malformed. Create it with: npm run hash-key --workspace server');
    process.exit(1);
  }
  console.warn(`No TEAM_KEY_HASH, so the team key of this development server is "${DEVELOPMENT_KEY}".`);
  return hashKey(DEVELOPMENT_KEY);
}

OfficeRoom.addressHeader = process.env.CLIENT_IP_HEADER;
if (!OfficeRoom.addressHeader && !process.argv.includes('--development')) {
  console.warn('No CLIENT_IP_HEADER, so failed keys are counted for everybody together, and one person can block the entry of the rest.');
}

const port = Number(process.env.PORT ?? DEFAULT_PORT);
await startServer(port, await readKeyHash());
console.log(`RetroQuack is listening on port ${port}`);
