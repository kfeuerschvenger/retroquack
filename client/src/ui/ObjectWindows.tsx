import { lazy, Suspense, useEffect, useState, useSyncExternalStore, type ComponentType, type LazyExoticComponent } from 'react';
import { prefetching } from '../net/staleChunks.ts';
import { WINDOW_IDS, type WindowId } from '../objects/registry.ts';
import { es } from './es.ts';
import { OfficeBoundary } from './OfficeBoundary.tsx';
import { useOffice } from './OfficeContext.tsx';
import { WINDOWS, type WindowSlot } from './windows.ts';

const LAZY = Object.fromEntries(WINDOW_IDS.map((id) => [id, lazy(WINDOWS[id])])) as Record<WindowId, LazyExoticComponent<ComponentType<WindowSlot>>>;

/** Downloads the windows once the browser has nothing else to do, so that the first one to open does not wait for its file. */
function preload(): () => void {
  const start = () => WINDOW_IDS.forEach((id) => void prefetching(WINDOWS[id]).catch(() => {}));
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(start, { timeout: 4000 });
    return () => cancelIdleCallback(handle);
  }
  const handle = setTimeout(start, 400);
  return () => clearTimeout(handle);
}

/** What shows while the file of a window is on its way. The office is held meanwhile, so Escape lets it go. */
function Opening({ onCancel }: { onCancel: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onCancel();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <p role="status" className="window-opening">
      {es.windowLoading}
    </p>
  );
}

/**
 * Shows the window that is open, out of the registry. A window is put in the page when it is first opened, and stays, so that it can fly back into its object when it closes and keeps what it holds, such as the page of the archive that was being read.
 */
export function ObjectWindows() {
  const { bridge, windows } = useOffice();
  const open = useSyncExternalStore(windows.subscribe, windows.getSnapshot);
  const [shown, setShown] = useState<readonly WindowId[]>([]);
  if (open && !shown.includes(open)) setShown([...shown, open]);
  useEffect(preload, []);

  return (
    <>
      {shown.map((id) => {
        const Window = LAZY[id];
        return (
          // A window whose file cannot be had closes, which lets the office move again, and says so, instead of taking the page down with it.
          <OfficeBoundary key={id} message={es.windowFailed} className="window-failed" onError={windows.close}>
            {/* Each window waits for its own file, so that one that is slow never hides another. */}
            <Suspense fallback={open === id ? <Opening onCancel={windows.close} /> : null}>
              <Window open={open === id} from={bridge.getState().objects[id]} onClose={windows.close} onFiled={() => bridge.emit('filed', id)} />
            </Suspense>
          </OfficeBoundary>
        );
      })}
    </>
  );
}
