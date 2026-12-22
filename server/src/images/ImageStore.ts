import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { rename, unlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { IMAGE_HASH_PATTERN } from '@retroquack/shared';
import { ImageFailure } from './failure.ts';
import { LIMITS } from './limits.ts';

const EXTENSION = '.webp';
const FILE = new RegExp(String.raw`^(${IMAGE_HASH_PATTERN.source.slice(1, -1)})\.webp$`);
/** Hashes that are remembered as recent at most before the old ones are dropped from the table. */
const RECENT_TABLE_MAX = 500;
/** A file that was just saved or just answered for is not removed for this long, so that a hash handed to a person is never deleted before their note can name it. */
const RECENT_MS = 2 * 60 * 1000;

export interface StoredImage {
  hash: string;
  bytes: number;
  /** When the file was last written or asked for again, in milliseconds since the epoch. */
  touchedAt: number;
}

/**
 * The folder of images. A file is named by the hash of its content, so an image that arrives twice is one file. A name is checked against a strict pattern before it is turned into a path, so nothing but a hash can ever name a file, and a name with a dot or a slash never reaches the disk.
 *
 * Nothing here knows who sent an image, or which note shows it.
 */
export class ImageStore {
  readonly directory: string;
  private readonly maxBytes: number;
  private readonly recentMs: number;
  private total = 0;
  /** The hashes that were saved or answered for lately, and when. Removal skips them. */
  private readonly recent = new Map<string, number>();
  /** The hashes that a note shows. When the folder is full, only what is not here may be evicted. */
  private references: () => Set<string> = () => new Set();

  constructor(directory: string, maxBytes: number = LIMITS.maxStoredBytes, recentMs: number = RECENT_MS) {
    this.directory = directory;
    this.recentMs = recentMs;
    this.maxBytes = maxBytes;
    mkdirSync(directory, { recursive: true });
    for (const name of readdirSync(directory)) {
      const path = join(directory, name);
      // A file that was being written when the server stopped is not an image.
      if (name.endsWith('.tmp')) {unlinkSync(path);}
      else if (FILE.test(name)) {this.total += statSync(path).size;}
    }
  }

  /** Tells the store how to find out which images a note shows, which is what lets it make room without ever removing one of those. */
  useReferences(references: () => Set<string>): void {
    this.references = references;
  }

  /** Whether `hash` names a stored image. Anything that is not a hash is simply not there. */
  has(hash: string): boolean {
    return IMAGE_HASH_PATTERN.test(hash) && existsSync(this.pathOf(hash));
  }

  /** The path of a stored image, or null for a name that is not a hash. */
  path(hash: string): string | null {
    return IMAGE_HASH_PATTERN.test(hash) ? this.pathOf(hash) : null;
  }

  get bytes(): number {
    return this.total;
  }

  /** The size of a stored image, or 0. */
  sizeOf(hash: string): number {
    try {
      return IMAGE_HASH_PATTERN.test(hash) ? statSync(this.pathOf(hash)).size : 0;
    } catch {
      return 0;
    }
  }

  /** Keeps an image. A second one with the same hash is not written again, and only renews the time that the sweep goes by. */
  async save(hash: string, data: Uint8Array): Promise<void> {
    if (!IMAGE_HASH_PATTERN.test(hash)) {throw new Error('Not a hash');}
    const target = this.pathOf(hash);
    // Marked before anything else: from here a sweep leaves this file alone, so the answer that follows stays true.
    this.markRecent(hash);
    if (existsSync(target)) {
      const now = new Date();
      try {
        await utimes(target, now, now);
        // Another process may have removed it between the check and the touch.
        if (existsSync(target)) {return;}
      } catch {
        // It is gone, so it is written again below.
      }
    }
    if (this.total + data.byteLength > this.maxBytes) {this.makeRoom(data.byteLength);}
    if (this.total + data.byteLength > this.maxBytes) {throw new ImageFailure('full');}
    // The file appears whole or not at all: it is written under another name and renamed.
    const temporary = join(this.directory, `${randomBytes(8).toString('hex')}.tmp`);
    try {
      await writeFile(temporary, data, { flag: 'wx' });
      await rename(temporary, target);
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
    this.total += data.byteLength;
    this.markRecent(hash);
  }

  /** Removes an image, unless it was saved or answered for lately. It says whether the file went. */
  remove(hash: string): boolean {
    const path = this.path(hash);
    if (!path || this.isRecent(hash) || !existsSync(path)) {return false;}
    const { size } = statSync(path);
    unlinkSync(path);
    this.total = Math.max(0, this.total - size);
    return true;
  }

  /**
   * Frees at least `needed` bytes by removing images that no note shows, the oldest first, and only those older than `LIMITS.evictGraceMs`. An image that a note shows is never removed, however full the folder is. It may free less than asked, and then the caller refuses the image.
   */
  makeRoom(needed: number, now = Date.now()): void {
    const used = this.references();
    const candidates = this.list()
      .filter((image) => !used.has(image.hash) && now - image.touchedAt >= LIMITS.evictGraceMs)
      .sort((a, b) => a.touchedAt - b.touchedAt);
    for (const image of candidates) {
      if (this.total + needed <= this.maxBytes) {return;}
      this.remove(image.hash);
    }
  }

  list(): StoredImage[] {
    const images: StoredImage[] = [];
    for (const name of readdirSync(this.directory)) {
      const hash = FILE.exec(name)?.[1];
      if (!hash) {continue;}
      try {
        const { size, mtimeMs } = statSync(join(this.directory, name));
        images.push({ hash, bytes: size, touchedAt: mtimeMs });
      } catch {
        // It was removed while the folder was being read.
      }
    }
    return images;
  }

  private markRecent(hash: string): void {
    const now = Date.now();
    if (this.recent.size > RECENT_TABLE_MAX) {for (const [key, at] of this.recent) {if (now - at >= this.recentMs) {this.recent.delete(key);}}}
    this.recent.set(hash, now);
  }

  private isRecent(hash: string): boolean {
    const at = this.recent.get(hash);
    return at !== undefined && Date.now() - at < this.recentMs;
  }

  private pathOf(hash: string): string {
    return join(this.directory, `${hash}${EXTENSION}`);
  }
}
