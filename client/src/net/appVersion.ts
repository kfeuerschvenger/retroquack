import { CHANGELOG, compareVersions } from '@retroquack/shared';
import { useEffect, useState } from 'react';
import { ENDPOINT } from './session.ts';

const MINUTE_MS = 60_000;
const VERSION_CHECK_MINUTES = 5;

/** How often a page that stays open asks the server which version it runs. */
export const VERSION_CHECK_MS = VERSION_CHECK_MINUTES * MINUTE_MS;

const [latestRelease] = CHANGELOG;
if (!latestRelease) {
  throw new Error('The changelog lists no version');
}

/** The version of this page, which the changelog must list first. */
export const OWN_VERSION = latestRelease.version;

/** Whether the server runs a newer version than the page. Equal, older and unreadable versions are not news. */
export function isNewerVersion(server: string | null, own: string = OWN_VERSION): boolean {
  return server !== null && /^\d+\.\d+\.\d+$/.test(server) && compareVersions(server, own) > 0;
}

/**
 * The version of the server that this page is talking to, or null until it answers. It asks again every few minutes, when the tab becomes visible and whenever `online` turns true, because a tab left open across a deployment keeps the code that it loaded. A failed request leaves the last answer in place.
 */
export function useAppVersion(online = true): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    if (!online) {
      return undefined;
    }
    const controller = new AbortController();
    const check = () => {
      fetch(`${ENDPOINT}/version`, { signal: controller.signal, cache: 'no-store' })
        .then((answer) => (answer.ok ? (answer.json() as Promise<{ version?: unknown }>) : null))
        .then((body) => typeof body?.version === 'string' && setVersion(body.version))
        .catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') {check();}
    };
    check();
    const timer = setInterval(check, VERSION_CHECK_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [online]);
  return version;
}
