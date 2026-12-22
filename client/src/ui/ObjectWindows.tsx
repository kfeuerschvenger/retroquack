import { lazy, Suspense, useCallback, useEffect, useState, useSyncExternalStore, type ComponentType, type LazyExoticComponent } from 'react';
import { prefetching } from '../net/staleChunks.ts';
import { WINDOW_IDS, type WindowId } from '../objects/registry.ts';
import { es } from './es.ts';
import { OfficeBoundary } from './OfficeBoundary.tsx';
import { useOffice } from './OfficeContext.tsx';
import { WINDOWS, type WindowSlot } from './windows.ts';

const LAZY = Object.fromEntries(WINDOW_IDS.map((id) => [id, lazy(WINDOWS[id])])) as Record<WindowId, LazyExoticComponent<ComponentType<WindowSlot>>>;

/** The longest the browser may wait to be idle before the windows are downloaded anyway, in milliseconds. */
const IDLE_TIMEOUT_MS = 4000;
/** How long to wait before downloading the windows in a browser that cannot tell when it is idle, in milliseconds. */
const FALLBACK_DELAY_MS = 400;

/** Downloads the windows once the browser has nothing else to do, so that the first one to open does not wait for its file. */
function preload(): () => void {
  const start = () => {
    for (const id of WINDOW_IDS) {void prefetching(WINDOWS[id]).catch(() => {});}
  };
  if (typeof requestIdleCallback === 'function') {
    const idle = requestIdleCallback(start, { timeout: IDLE_TIMEOUT_MS });
    return () => cancelIdleCallback(idle);
  }
  const timer = setTimeout(start, FALLBACK_DELAY_MS);
  return () => clearTimeout(timer);
}

/** What shows while the file of a window is on its way. The office is held meanwhile, so Escape lets it go. */
function Opening({ onCancel }: Readonly<{ onCancel: () => void }>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onCancel();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <output className="window-opening">{es.windowLoading}</output>
  );
}

/** One window of the registry, with the notice that holds the page up if its file cannot be had. */
function WindowHost({ id, open }: Readonly<{ id: WindowId; open: boolean }>) {
  const { bridge, windows } = useOffice();
  const Window = LAZY[id];
  const filed = useCallback(() => bridge.emit('filed', id), [bridge, id]);
  return (
    // A window whose file cannot be had closes, which lets the office move again, and says so, instead of taking the page down with it.
    <OfficeBoundary message={es.windowFailed} className="window-failed" onError={windows.close}>
      {/* Each window waits for its own file, so that one that is slow never hides another. */}
      <Suspense fallback={open ? <Opening onCancel={windows.close} /> : null}>
        <Window open={open} from={bridge.getState().objects[id]} onClose={windows.close} onFiled={filed} />
      </Suspense>
    </OfficeBoundary>
  );
}

/**
 * Shows the window that is open, out of the registry. A window is put in the page when it is first opened, and stays, so that it can fly back into its object when it closes and keeps what it holds, such as the page of the archive that was being read.
 */
export function ObjectWindows() {
  const { windows } = useOffice();
  const open = useSyncExternalStore(windows.subscribe, windows.getSnapshot);
  const [shown, setShown] = useState<readonly WindowId[]>([]);
  if (open && !shown.includes(open)) {setShown([...shown, open]);}
  useEffect(preload, []);

  return (
    <>
      {shown.map((id) => (
        <WindowHost key={id} id={id} open={open === id} />
      ))}
    </>
  );
}
