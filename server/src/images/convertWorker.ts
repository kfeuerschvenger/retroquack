import { parentPort } from 'node:worker_threads';
import { convertImage, type Converted } from './convert.ts';
import { ImageFailure, type ImageFailureCode } from './failure.ts';

/** What the pool sends to the worker: the bytes of one original. */
export interface WorkerRequest {
  input: Uint8Array;
}

/** What the worker answers. */
export type WorkerReply = ({ ok: true } & Converted) | { ok: false; code: ImageFailureCode };

if (!parentPort) {throw new Error('This file runs as a worker of the image pool');}
const port = parentPort;

// A worker converts one image at a time, because the pool sends the next one only after the answer.
port.on('message', (request: WorkerRequest) => {
  convertImage(request.input).then(
    (converted) => port.postMessage({ ok: true, ...converted } satisfies WorkerReply),
    (error: unknown) => port.postMessage({ ok: false, code: error instanceof ImageFailure ? error.code : 'failed' } satisfies WorkerReply),
  );
});
