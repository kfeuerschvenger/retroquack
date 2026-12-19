import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** `data/` at the root of the repository, which Git ignores. In the image it is /app/data, the same place. */
const DEFAULT_DATA_DIR = fileURLToPath(new URL('../../../data/', import.meta.url));

/** The folder for everything that must survive a redeploy: the database, and the images in a folder beside it. */
export function dataDir(environment: NodeJS.ProcessEnv = process.env): string {
  return resolve(environment.DATA_DIR?.trim() || DEFAULT_DATA_DIR);
}

export function databasePath(directory: string): string {
  return join(directory, 'retroquack.db');
}
