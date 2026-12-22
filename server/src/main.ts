import { hashKey, isKeyHash } from './teamKey.ts';
import { createOfficeDeps, startServer, sweepQuietly } from './createServer.ts';
import { log } from './log.ts';
import { createImages, imagesPath } from './images/index.ts';
import { databasePath, dataDir } from './storage/dataDir.ts';
import { openStorage } from './storage/Storage.ts';

const DEFAULT_PORT = 2567;
const DEVELOPMENT = process.argv.includes('--development');

/** Reads the hash of a key. Only a server that was started for development may run without one. */
async function readKeyHash(variable: string, label: string, developmentKey: string, command: string): Promise<string> {
  const hash = process.env[variable];
  if (isKeyHash(hash)) {return hash;}
  if (hash || !DEVELOPMENT) {
    log.error(`${variable} is missing or malformed. Create it with: ${command}`);
    process.exit(1);
  }
  log.warn(`No ${variable}, so the ${label} key of this development server is "${developmentKey}".`);
  return hashKey(developmentKey);
}

const addressHeader = process.env.CLIENT_IP_HEADER;
if (!addressHeader && !DEVELOPMENT) {
  log.warn('No CLIENT_IP_HEADER, so failed keys, of the team and of the facilitator, are counted for everybody together, and one person can block the rest.');
}

const team = await readKeyHash('TEAM_KEY_HASH', 'team', 'cuac', 'npm run hash-key --workspace server');
const facilitator = await readKeyHash('FACILITATOR_KEY_HASH', 'facilitator', 'pato', 'npm run hash-facilitator-key --workspace server');
const directory = dataDir();
const storage = openStorage(databasePath(directory));
const images = createImages(imagesPath(directory), { pool: { workers: Number(process.env.IMAGE_WORKERS) || 1 } });
log.info(`The data lives in ${directory}`);
// Images that nobody shows, left by a note that was never saved or by a retro that was deleted while the server was down.
sweepQuietly(images, storage);

const port = Number(process.env.PORT ?? DEFAULT_PORT);
const keys = { team, facilitator };
const server = await startServer(port, keys, storage, images, createOfficeDeps(keys, storage, images, addressHeader));
log.info(`RetroQuack is listening on port ${port}`);

// Colyseus stops on SIGTERM, which is what Docker sends. The workers stop first and the database closes after the room, so no write is cut in half.
server.onShutdown(async () => {
  await images.close();
  storage.close();
});
