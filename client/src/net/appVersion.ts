import { useEffect, useState } from 'react';
import { ENDPOINT } from './session.ts';

/** The version of the server that this page is talking to, or null until it answers. */
export function useAppVersion(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${ENDPOINT}/version`, { signal: controller.signal })
      .then((answer) => (answer.ok ? (answer.json() as Promise<{ version?: unknown }>) : null))
      .then((body) => typeof body?.version === 'string' && setVersion(body.version))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return version;
}
