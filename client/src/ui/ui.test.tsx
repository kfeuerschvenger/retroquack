import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import { ArchiveFolder } from './ArchiveFolder.tsx';
import { es } from './es.ts';
import { folderOrigin } from './folderMotion.ts';

// The test browser has no layout, so regions keep their default of three notes per page.
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
afterEach(cleanup);

const cabinet = { x: 1000, y: 100, width: 100, height: 200 };

describe('folderOrigin', () => {
  it('points from the centre of the window to the top drawer', () => {
    const origin = folderOrigin(cabinet, { width: 1200, height: 800 }, 1000);
    expect(origin.x).toBe(450);
    expect(origin.y).toBeCloseTo(-252);
    expect(origin.scale).toBeCloseTo(0.07);
  });
});

describe('ArchiveFolder', () => {
  it('shows the board and asks to close on Escape', async () => {
    const onClose = vi.fn();
    render(<ArchiveFolder open cabinet={cabinet} onClose={onClose} onFiled={() => {}} />);
    expect(screen.getByRole('dialog').textContent).toContain('¿Cómo deberíamos actuar?');
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('opens the latest retro and switches to another with its tab', async () => {
    render(<ArchiveFolder open cabinet={cabinet} onClose={() => {}} onFiled={() => {}} />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('Sprint 41');
    await userEvent.click(screen.getByRole('tab', { name: 'Sprint 39' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('Sprint 39');
  });

  it('turns the pages of a region and stops at both ends', async () => {
    render(<ArchiveFolder open cabinet={cabinet} onClose={() => {}} onFiled={() => {}} />);
    const region = within(screen.getByRole('region', { name: es.regions.well.title }));
    const next = region.getByRole('button', { name: es.folder.nextNotes(es.regions.well.title) });
    expect(region.getByText('1 de 3')).toBeTruthy();
    for (let click = 0; click < 4; click += 1) await userEvent.click(next);
    expect(region.getByText('3 de 3')).toBeTruthy();
    expect(region.getByText('La documentación está al día')).toBeTruthy();
    expect(next.getAttribute('aria-disabled')).toBe('true');
  });

  it('shows no arrows when every note fits', () => {
    render(<ArchiveFolder open cabinet={cabinet} onClose={() => {}} onFiled={() => {}} />);
    expect(within(screen.getByRole('region', { name: es.regions.actions.title })).queryByRole('button')).toBeNull();
  });

  it('gives the focus back to where it was', async () => {
    const props = { cabinet, onClose: () => {}, onFiled: () => {} };
    const { rerender } = render(
      <>
        <button>origin</button>
        <ArchiveFolder open={false} {...props} />
      </>,
    );
    const button = screen.getByText('origin');
    button.focus();
    const show = (open: boolean) =>
      rerender(
        <>
          <button>origin</button>
          <ArchiveFolder open={open} {...props} />
        </>,
      );
    show(true);
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    show(false);
    await waitFor(() => expect(document.activeElement).toBe(button), { timeout: 3000 });
  });

  it('reports when the folder is back in the drawer', async () => {
    const onFiled = vi.fn();
    const props = { cabinet, onClose: () => {}, onFiled };
    const { rerender } = render(<ArchiveFolder open {...props} />);
    rerender(<ArchiveFolder open={false} {...props} />);
    await waitFor(() => expect(onFiled).toHaveBeenCalledOnce(), { timeout: 3000 });
    expect(screen.queryByText(es.folder.archived)).toBeNull();
  });
});

describe('OfficeBridge', () => {
  it('notifies only when a value changes', () => {
    const bridge = new OfficeBridge();
    const listener = vi.fn();
    bridge.subscribe(listener);
    bridge.update({ cabinet });
    bridge.update({ cabinet: { ...cabinet } });
    expect(listener).toHaveBeenCalledOnce();
  });

  it('stops calling a listener that unsubscribed', () => {
    const bridge = new OfficeBridge();
    const listener = vi.fn();
    const stop = bridge.on('openCabinet', listener);
    bridge.emit('openCabinet');
    stop();
    bridge.emit('openCabinet');
    expect(listener).toHaveBeenCalledOnce();
  });
});
