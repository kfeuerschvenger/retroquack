import { Dialog } from 'radix-ui';
import type { ReactNode } from 'react';

/** The close button of a window: a tab on its top edge, with a pixel cross drawn on a 5x5 grid and shown at twice that. */
export function CloseTab({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <Dialog.Close className="folder-close">
      <svg aria-hidden width={10} height={10} viewBox="0 0 5 5" shapeRendering="crispEdges" fill="currentColor">
        <path d="M0 0h1v1H0zM4 0h1v1H4zM1 1h1v1H1zM3 1h1v1H3zM2 2h1v1H2zM1 3h1v1H1zM3 3h1v1H3zM0 4h1v1H0zM4 4h1v1H4z" />
      </svg>
      {children}
    </Dialog.Close>
  );
}
