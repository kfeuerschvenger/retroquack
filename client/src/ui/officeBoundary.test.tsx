import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { lazy, Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reloadOnce } from '../net/staleChunks.ts';
import { es } from './es.ts';
import { OfficeBoundary } from './OfficeBoundary.tsx';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('the boundary of the office', () => {
  it('shows a message and a button to reload when the chunk of the office fails, and keeps the rest of the page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = lazy(() => Promise.reject(new Error('Failed to fetch dynamically imported module')));
    const reload = vi.fn();
    render(
      <div>
        <p>interfaz</p>
        <OfficeBoundary reload={reload}>
          <Suspense fallback={null}>
            <Broken />
          </Suspense>
        </OfficeBoundary>
      </div>,
    );
    expect((await screen.findByRole('alert')).textContent).toContain(es.office.failed);
    expect(screen.getByText('interfaz')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: es.office.reload }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('renders the office when it loads', async () => {
    const Fine = lazy(() => Promise.resolve({ default: () => <p>oficina</p> }));
    render(
      <OfficeBoundary>
        <Suspense fallback={null}>
          <Fine />
        </Suspense>
      </OfficeBoundary>,
    );
    expect(await screen.findByText('oficina')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the reload after a new version', () => {
  it('reloads once per session and then leaves the failure to the boundary', () => {
    const reload = vi.fn();
    expect(reloadOnce(reload)).toBe(true);
    expect(reloadOnce(reload)).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('does not reload when the session cannot hold the mark', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const reload = vi.fn();
    expect(reloadOnce(reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
