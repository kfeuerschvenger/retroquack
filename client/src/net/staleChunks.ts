const RELOADED = 'retroquack.chunk-reload';
/** How long the page must stay up before a later deploy may reload it again. */
const SETTLE_MS = 10_000;

/** How many downloads that nobody waits for are running. */
let quiet = 0;

/**
 * Runs a download that is made ahead of need, such as the office while the person types the key. A script that fails there is not a reason to reload the page and lose what was typed: the failure stays with the caller, and the office tries again, and reloads if needed, when it is really asked for.
 */
export async function prefetching<T>(download: () => Promise<T>): Promise<T> {
  quiet += 1;
  try {
    return await download();
  } finally {
    quiet -= 1;
  }
}

/**
 * Reloads the page once when a script of the build cannot be fetched, which is what an open tab sees after a new version replaced the files. The mark lives in the session, so a script that stays broken shows the message of the boundary and does not reload forever. It returns whether it reloaded.
 */
export function reloadOnce(reload: () => void = () => globalThis.location.reload()): boolean {
  try {
    if (sessionStorage.getItem(RELOADED)) {return false;}
    sessionStorage.setItem(RELOADED, '1');
  } catch {
    // Without a session to hold the mark, a reload could repeat, so none is made.
    return false;
  }
  reload();
  return true;
}

/** Starts listening, and returns a function that stops. The mark is cleared once the page has stayed up, so a later deploy gets its own reload. */
export function watchStaleChunks(reload?: () => void): () => void {
  const onError = (event: Event) => {
    if (quiet > 0) {return;}
    if (reloadOnce(reload)) {event.preventDefault();}
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onLoad = () => {
    timer = setTimeout(() => {
      try {
        sessionStorage.removeItem(RELOADED);
      } catch {
        // Nothing to clear.
      }
    }, SETTLE_MS);
  };
  globalThis.addEventListener('vite:preloadError', onError);
  globalThis.addEventListener('load', onLoad);
  return () => {
    globalThis.removeEventListener('vite:preloadError', onError);
    globalThis.removeEventListener('load', onLoad);
    clearTimeout(timer);
  };
}
