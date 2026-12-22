import { useState } from 'react';
import { isNewerVersion } from '../net/appVersion.ts';
import { es } from './es.ts';

interface Props {
  /** The version that the server runs, or null while it is not known. */
  server: string | null;
  /** The version of this page. */
  own?: string;
}

/** Tells somebody who kept the page open that a newer version is out. It never reloads by itself, because the person may be writing a note. Dismissing it holds for that version of the server only. */
export function NewVersionNotice({ server, own }: Readonly<Props>) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  const show = isNewerVersion(server, own) && dismissed !== server;
  return (
    <output className="new-version empty:hidden">
      {show && (
        <>
          <span>{es.newVersion.message}</span>
          <button type="button" className="small-button" onClick={() => globalThis.location.reload()}>
            {es.newVersion.reload}
          </button>
          <button type="button" className="small-button" onClick={() => setDismissed(server)}>
            {es.newVersion.dismiss}
          </button>
        </>
      )}
    </output>
  );
}
