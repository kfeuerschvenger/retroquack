import { join } from 'node:path';
import { log } from '../log.ts';
import { ConversionPool, type PoolOptions } from './ConversionPool.ts';
import { ImageService } from './ImageService.ts';
import { ImageStore } from './ImageStore.ts';
import { LinkSource, UploadSource, type LinkOptions } from './sources.ts';
import { LIMITS } from './limits.ts';
import { sweepImages, type ImageReferences } from './sweep.ts';
import { UploadTickets } from './UploadTickets.ts';

/** Everything that the images need, built together. */
export interface Images {
  store: ImageStore;
  pool: ConversionPool;
  service: ImageService;
  tickets: UploadTickets;
  upload: UploadSource;
  link: LinkSource;
  /** Tells the store which images the notes show, which lets it make room without removing one of them, and starts the periodic sweep. Calling it again replaces the earlier one. */
  watch(references: ImageReferences): void;
  close(): Promise<void>;
}

export interface ImageOptions {
  pool?: PoolOptions;
  link?: LinkOptions;
  maxStoredBytes?: number;
  sweepIntervalMs?: number;
}

/** The folder of images inside the data folder, which the volume of the container holds, so that a backup of the volume holds the images. */
export function imagesPath(dataDirectory: string): string {
  return join(dataDirectory, 'images');
}

export function createImages(directory: string, options: ImageOptions = {}): Images {
  const store = new ImageStore(directory, options.maxStoredBytes);
  const pool = new ConversionPool(options.pool);
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    store,
    pool,
    service: new ImageService(pool, store),
    tickets: new UploadTickets(),
    upload: new UploadSource(),
    link: new LinkSource(options.link),
    watch: (references) => {
      store.useReferences(() => references.imageHashes());
      clearInterval(timer);
      // The timer never keeps the process alive, and it stops with the images.
      timer = setInterval(() => {
        try {
          const removed = sweepImages(store, references);
          if (removed > 0) {log.info(`Removed ${removed} images that no note shows`);}
        } catch (error) {
          log.error('The images could not be swept', error);
        }
      }, options.sweepIntervalMs ?? LIMITS.sweepIntervalMs);
      timer.unref();
    },
    close: () => {
      clearInterval(timer);
      return pool.close();
    },
  };
}
