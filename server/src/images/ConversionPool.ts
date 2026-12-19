import { Worker } from 'node:worker_threads';
import type { Converted } from './convert.ts';
import { ImageFailure } from './failure.ts';
import { LIMITS } from './limits.ts';
import type { WorkerReply, WorkerRequest } from './convertWorker.ts';

export interface PoolOptions {
  /** How many conversions run at once. One is right for a small device: a second one would only make the first slower. */
  workers?: number;
  queueLimit?: number;
  timeoutMs?: number;
  idleMs?: number;
  /** The file that a worker runs. It is the conversion unless a test brings its own. */
  workerFile?: URL;
}

interface Job {
  input: Uint8Array;
  resolve: (converted: Converted) => void;
  reject: (error: ImageFailure) => void;
}

interface Slot {
  worker: Worker | null;
  job: Job | null;
  timeout: ReturnType<typeof setTimeout> | undefined;
  idle: ReturnType<typeof setTimeout> | undefined;
}

const WORKER_FILE = new URL('./convertWorker.ts', import.meta.url);

/** Whether a message is an answer of the conversion, which always says whether it worked. */
function isReply(message: unknown): message is WorkerReply {
  return typeof message === 'object' && message !== null && typeof (message as { ok?: unknown }).ok === 'boolean';
}

/**
 * Converts images in worker threads, so that decoding and encoding never run on the thread that serves the room. Workers start when the first image arrives and stop when none has come for a while. A job that takes too long stops its worker, and a worker that dies refuses its job and is replaced by the next one.
 *
 * There is a queue, and it is short: when it is full a new image is refused at once, which is what keeps many uploads from piling up memory.
 */
export class ConversionPool {
  private readonly slots: Slot[];
  private readonly queue: Job[] = [];
  private readonly queueLimit: number;
  private readonly timeoutMs: number;
  private readonly idleMs: number;
  private readonly workerFile: URL;
  private closed = false;

  constructor({ workers = 1, queueLimit = LIMITS.queueLimit, timeoutMs = LIMITS.conversionTimeoutMs, idleMs = LIMITS.workerIdleMs, workerFile = WORKER_FILE }: PoolOptions = {}) {
    this.workerFile = workerFile;
    this.slots = Array.from({ length: workers }, () => ({ worker: null, job: null, timeout: undefined, idle: undefined }));
    this.queueLimit = queueLimit;
    this.timeoutMs = timeoutMs;
    this.idleMs = idleMs;
  }

  /** How many images wait for a worker. */
  get waiting(): number {
    return this.queue.length;
  }

  convert(input: Uint8Array): Promise<Converted> {
    if (this.closed) return Promise.reject(new ImageFailure('busy', 'closed'));
    if (this.queue.length >= this.queueLimit && !this.slots.some((slot) => !slot.job)) return Promise.reject(new ImageFailure('busy', 'queue full'));
    return new Promise((resolve, reject) => {
      this.queue.push({ input, resolve, reject });
      this.pump();
    });
  }

  /** Stops every worker and refuses what is waiting. */
  async close(): Promise<void> {
    this.closed = true;
    for (const job of this.queue.splice(0)) job.reject(new ImageFailure('busy', 'closed'));
    await Promise.all(this.slots.map((slot) => this.stop(slot, new ImageFailure('busy', 'closed'))));
  }

  private pump(): void {
    for (const slot of this.slots) {
      if (slot.job) continue;
      const job = this.queue.shift();
      if (!job) return;
      this.run(slot, job);
    }
  }

  private run(slot: Slot, job: Job): void {
    clearTimeout(slot.idle);
    slot.job = job;
    let worker: Worker;
    try {
      worker = slot.worker ?? this.start(slot);
    } catch {
      slot.job = null;
      job.reject(new ImageFailure('failed', 'no worker'));
      return this.pump();
    }
    slot.timeout = setTimeout(() => void this.stop(slot, new ImageFailure('tooSlow')).then(() => this.pump()), this.timeoutMs);
    // The bytes are copied to the worker, which takes a few milliseconds for the largest original. Moving them is not possible for a buffer that Node took from its shared pool.
    worker.postMessage({ input: job.input } satisfies WorkerRequest);
    // This side lets go of its copy, so that an original is held once while it converts.
    job.input = new Uint8Array(0);
  }

  private start(slot: Slot): Worker {
    const worker = new Worker(this.workerFile,{ resourceLimits: { maxOldGenerationSizeMb: 128 } });
    // An idle worker must not keep the process alive.
    worker.unref();
    // A worker thread also carries messages of Node itself: `node --watch` reports every module that the worker loads as a `watch:import` message. Only an answer of the conversion ends a job.
    worker.on('message', (message: unknown) => {
      if (isReply(message)) this.finish(slot, message);
    });
    worker.on('error', () => void this.stop(slot, new ImageFailure('failed', 'the worker failed')).then(() => this.pump()));
    worker.on('exit', () => {
      if (slot.worker !== worker) return;
      slot.worker = null;
      if (slot.job) void this.stop(slot, new ImageFailure('failed', 'the worker exited')).then(() => this.pump());
    });
    slot.worker = worker;
    return worker;
  }

  private finish(slot: Slot, reply: WorkerReply): void {
    const job = slot.job;
    clearTimeout(slot.timeout);
    slot.job = null;
    if (job) {
      if (reply.ok) {
        // A message arrives as a plain array of bytes, and the rest of the server works with buffers.
        job.resolve({ hash: reply.hash, animated: reply.animated, width: reply.width, height: reply.height, data: Buffer.from(reply.data.buffer, reply.data.byteOffset, reply.data.byteLength) });
      } else {
        job.reject(new ImageFailure(reply.code));
      }
    }
    slot.idle = setTimeout(() => void this.stop(slot, null), this.idleMs);
    slot.idle.unref();
    this.pump();
  }

  /** Stops the worker of a slot, and refuses its job with `failure` when it has one. */
  private async stop(slot: Slot, failure: ImageFailure | null): Promise<void> {
    clearTimeout(slot.timeout);
    clearTimeout(slot.idle);
    const { worker, job } = slot;
    slot.worker = null;
    slot.job = null;
    if (job && failure) job.reject(failure);
    if (worker) await worker.terminate();
  }
}
