import { parentPort } from 'node:worker_threads';

// A worker of a server that runs under `node --watch`: before it does anything of its own, Node tells the thread that started it about every module that it loads. This stands in for that, so that the pool can be tested without a watching process.
parentPort?.postMessage({ 'watch:import': ['file:///src/images/convertWorker.ts'] });
await import('./convertWorker.ts');
parentPort?.postMessage({ 'watch:import': ['node:crypto'] });
