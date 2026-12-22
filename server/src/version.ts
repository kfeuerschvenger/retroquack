import { readFileSync } from 'node:fs';

/** The version of the root package.json, which the image keeps beside the server as /app/package.json. */
export const APP_VERSION: string = readVersion();

function readVersion(): string {
  const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version?: unknown };
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {throw new Error('The root package.json has no valid version');}
  return version;
}
