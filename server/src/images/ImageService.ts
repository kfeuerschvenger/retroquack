import type { ImageStored } from '@retroquack/shared';
import type { ConversionPool } from './ConversionPool.ts';
import { ImageFailure } from './failure.ts';
import type { ImageStore } from './ImageStore.ts';
import { LIMITS } from './limits.ts';
import type { ImageSource } from './sources.ts';

/**
 * Takes an image from a source, converts it in the pool, and keeps it in the store. It is the one path that an image takes, whichever source it came from. It holds no record of who asked, and of what it keeps it only returns the hash.
 */
export class ImageService {
  private readonly pool: ConversionPool;
  private readonly store: ImageStore;
  private pending = 0;

  constructor(pool: ConversionPool, store: ImageStore) {
    this.pool = pool;
    this.store = store;
  }

  /** How many images are in flight: being read, waiting or converting. */
  get inFlight(): number {
    return this.pending;
  }

  /** Whether another image would be refused at once. The route asks before it reads any byte. */
  get busy(): boolean {
    return this.pending >= LIMITS.maxPending;
  }

  async ingest<Input>(source: ImageSource<Input>, input: Input): Promise<ImageStored> {
    if (this.busy) {throw new ImageFailure('busy', 'too many images in flight');}
    this.pending += 1;
    try {
      const original = await source.read(input);
      const converted = await this.pool.convert(original);
      await this.store.save(converted.hash, converted.data);
      return { hash: converted.hash, animated: converted.animated, width: converted.width, height: converted.height };
    } finally {
      this.pending -= 1;
    }
  }
}
