import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import type { OfficeSession } from '../net/session.ts';
import { es } from './es.ts';
import type { OfficeContextValue } from './OfficeContext.tsx';

// The loader of the suggestion box is the one that each test drives, and the others never answer.
const loaders = vi.hoisted(() => ({ feedback: (() => new Promise(() => {})) as () => Promise<unknown> }));
vi.mock('./windows.ts', () => {
  const never = () => new Promise(() => {});
  return { WINDOWS: { board: never, cabinet: never, wardrobe: never, news: never, feedback: () => loaders.feedback() } };
});

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The host keeps the loaded component of each window for as long as the module lives, so each test starts from a fresh module. */
async function mount() {
  vi.resetModules();
  const { ObjectWindows } = await import('./ObjectWindows.tsx');
  const { OfficeContext } = await import('./OfficeContext.tsx');
  const { WindowStore } = await import('./windowStore.ts');
  const bridge = new OfficeBridge();
  const windows = new WindowStore();
  const value = { session: {} as OfficeSession, bridge, windows } as unknown as OfficeContextValue;
  render(
    <OfficeContext.Provider value={value}>
      <p>interfaz</p>
      <ObjectWindows />
    </OfficeContext.Provider>,
  );
  return { windows };
}

describe('the window host', () => {
  it('closes a window whose file cannot be had and says so, without taking the page down', async () => {
    loaders.feedback = () => Promise.reject(new Error('Failed to fetch dynamically imported module'));
    const { windows } = await mount();
    act(() => windows.open('feedback'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(es.windowFailed);
    expect(windows.getSnapshot()).toBeNull();
    expect(screen.getByText('interfaz')).toBeTruthy();
    expect(screen.getByRole('button', { name: es.office.reload })).toBeTruthy();
  });

  it('says that the window is opening while its file is on its way, and Escape cancels it', async () => {
    loaders.feedback = () => new Promise(() => {});
    const { windows } = await mount();
    expect(screen.queryByRole('status')).toBeNull();
    act(() => windows.open('feedback'));
    expect((await screen.findByRole('status')).textContent).toBe(es.windowLoading);
    await userEvent.keyboard('{Escape}');
    expect(windows.getSnapshot()).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
