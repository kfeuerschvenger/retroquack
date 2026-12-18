import { vi } from 'vitest';

/** The longest a room test waits for something the server has to send, which is several round trips when the machine is busy. */
const WAIT_TIMEOUT_MS = 5000;
const waitForOnce = vi.waitFor.bind(vi);

// vi.waitFor gives up after one second unless told otherwise, which is shorter than the setup of a room test under load.
vi.waitFor = ((callback, options) => waitForOnce(callback, typeof options === 'number' ? options : { timeout: WAIT_TIMEOUT_MS, ...options })) as typeof vi.waitFor;
