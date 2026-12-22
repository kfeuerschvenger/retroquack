import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';

/** The folders of `public/assets` whose files keep their name in the build. Each one gets a version in the address of every file. */
const VERSIONED_FOLDERS = ['office', 'lpc'] as const;

/** Text that a browser accepts compressed. Images and fonts are left out: they are compressed already, and a second pass only costs time. */
const COMPRESSIBLE = /\.(js|mjs|css|html|svg|json|webmanifest|txt|xml|map)$/;
/** Below this size the headers cost more than the bytes that compression saves. */
const MIN_BYTES = 256;

/** Every file under a folder, in an order that does not depend on the machine. */
function filesUnder(folder: string): string[] {
  if (!existsSync(folder)) {return [];}
  return readdirSync(folder, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? filesUnder(join(folder, entry.name)) : [join(folder, entry.name)]))
    .sort((a, b) => (a < b ? -1 : Number(a > b)));
}

/** A short name for the content of a folder: it changes when a file is added, removed, renamed or edited, and only then. */
export function folderVersion(folder: string): string {
  const hash = createHash('sha256');
  for (const file of filesUnder(folder)) {
    hash.update(relative(folder, file).replaceAll('\\', '/'));
    hash.update('\0');
    hash.update(readFileSync(file));
  }
  return hash.digest('hex').slice(0, 10);
}

/** The version of each folder of sprites, by folder name. */
export function assetVersions(assets: string): Record<string, string> {
  return Object.fromEntries(VERSIONED_FOLDERS.map((name) => [name, folderVersion(join(assets, name))]));
}

/** Adds the version to the addresses of the sprites that a style names. */
export function versionedStyle(css: string, versions: Record<string, string>): string {
  return css.replace(/\/assets\/(office|lpc)\/([\w.-]+\.png)(?![\w?])/g, (_whole, folder: string, file: string) => `/assets/${folder}/${file}?v=${versions[folder]}`);
}

/** Writes a `.br` and a `.gz` next to each text file of a folder, when they are smaller than the file. Returns the files that got a copy. */
export function precompressTree(folder: string): string[] {
  const done: string[] = [];
  for (const file of filesUnder(folder)) {
    if (!COMPRESSIBLE.test(file) || statSync(file).size < MIN_BYTES) {continue;}
    const bytes = readFileSync(file);
    const brotli = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } });
    const gzip = gzipSync(bytes, { level: 9 });
    if (brotli.length < bytes.length) {writeFileSync(`${file}.br`, brotli);}
    if (gzip.length < bytes.length) {writeFileSync(`${file}.gz`, gzip);}
    done.push(file);
  }
  return done;
}

/**
 * Gives the sprites a version in their address, so that a browser keeps them without asking, and writes a compressed copy of each text file of the build, so that the server picks a file instead of compressing on every request.
 */
export function retroquackAssets(): Plugin {
  let versions: Record<string, string> = {};
  let outDir = '';
  return {
    name: 'retroquack-assets',
    config(config) {
      const root = config.root ?? process.cwd();
      versions = assetVersions(join(root, 'public', 'assets'));
      return { define: { __ASSET_VERSIONS__: JSON.stringify(versions) } };
    },
    configResolved(resolved) {
      // The development server and the tests write no build, so there is nothing to compress.
      outDir = resolved.command === 'build' ? resolve(resolved.root, resolved.build.outDir) : '';
    },
    transform: {
      order: 'pre',
      handler(code, id) {
        return id.split('?')[0].endsWith('.css') ? { code: versionedStyle(code, versions), map: null } : null;
      },
    },
    closeBundle: {
      order: 'post',
      handler() {
        if (outDir) {precompressTree(outDir);}
      },
    },
  };
}
