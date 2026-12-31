import { DEFAULT_LOOK, REFUSAL } from '@retroquack/shared';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { FakeRoom } from './net/fakeRoom.ts';
import { OWN_VERSION } from './net/appVersion.ts';
import { recallEntry } from './net/remembered.ts';
import { EntryError, OfficeSession } from './net/session.ts';
import { es } from './ui/es.ts';

const mocks = vi.hoisted(() => ({ enter: vi.fn(), officeBroken: false }));
vi.mock('./net/session.ts', async (importOriginal) => ({ ...(await importOriginal<typeof import('./net/session.ts')>()), enterOffice: mocks.enter }));
// The game engine does not run in the test browser, and it has its own tests. This stands where it stands, and fails the way a broken download or a broken scene would.
vi.mock('./office/Office.tsx', () => ({
  Office: ({ label }: { label: string }) => {
    if (mocks.officeBroken) {throw new Error('The office could not start');}
    return <div role="img" aria-label={label} />;
  },
}));
vi.mock('./editor/CharacterCanvas.tsx', () => ({ CharacterCanvas: () => null }));

let room: FakeRoom;
let session: OfficeSession;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  room = new FakeRoom();
  session = new OfficeSession(room as never);
  mocks.enter.mockResolvedValue(session);
  mocks.officeBroken = false;
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
});
afterEach(() => {
  cleanup();
  // The session keeps a timer that asks for the clock until its room is left.
  room.trigger('leave');
  localStorage.clear();
  mocks.enter.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Types a name and a key on the entry screen and presses the button. */
async function enterWith(name: string, key: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(es.entry.name), name);
  await user.type(screen.getByLabelText(es.entry.key), key);
  await user.click(screen.getByRole('button', { name: es.entry.enter }));
  return user;
}
const office = () => screen.findByRole('img', { name: es.office.label });

describe('from the entry screen to the office', () => {
  it('shows the entry screen first, and the office once the key is accepted, remembering who entered', async () => {
    render(<App />);
    expect(screen.getByRole('button', { name: es.entry.enter })).toBeTruthy();
    expect(screen.queryByRole('img', { name: es.office.label })).toBeNull();

    await enterWith('Ana', 'patito');
    expect(await office()).toBeTruthy();
    expect(mocks.enter).toHaveBeenCalledWith('patito', { name: 'Ana', look: DEFAULT_LOOK });
    expect(screen.queryByRole('button', { name: es.entry.enter })).toBeNull();
    expect(recallEntry()).toEqual({ key: 'patito', character: { name: 'Ana', look: DEFAULT_LOOK } });
    // The interface of the office is on top of it.
    expect(screen.getByRole('button', { name: es.facilitator.claim })).toBeTruthy();
  });

  it('asks for the name and the key before it calls the server', async () => {
    render(<App />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: es.entry.enter }));
    expect((await screen.findByRole('alert')).textContent).toBe(es.entry.problems.noName);
    await user.type(screen.getByLabelText(es.entry.name), 'Ana');
    await user.click(screen.getByRole('button', { name: es.entry.enter }));
    expect(screen.getByRole('alert').textContent).toBe(es.entry.problems.noKey);
    expect(mocks.enter).not.toHaveBeenCalled();
  });

  it('tells a wrong key, stays on the entry screen and remembers nothing', async () => {
    mocks.enter.mockRejectedValue(new EntryError('wrongKey'));
    render(<App />);
    await enterWith('Ana', 'mala');
    expect((await screen.findByRole('alert')).textContent).toBe(es.entry.problems.wrongKey);
    expect(screen.getByRole('button', { name: es.entry.enter })).toBeTruthy();
    expect(screen.queryByRole('img', { name: es.office.label })).toBeNull();
    expect(localStorage.getItem('retroquack.entry')).toBeNull();
  });

  it('says that the office cannot be reached for a failure that is not a refusal, and lets the person try again', async () => {
    mocks.enter.mockRejectedValueOnce(new Error('offline'));
    render(<App />);
    const user = await enterWith('Ana', 'patito');
    expect((await screen.findByRole('alert')).textContent).toBe(es.entry.problems.unreachable);
    await user.click(screen.getByRole('button', { name: es.entry.enter }));
    expect(await office()).toBeTruthy();
  });

  it('goes back to the entry screen, with the reason, when the connection is lost for good', async () => {
    render(<App />);
    await enterWith('Ana', 'patito');
    await office();
    act(() => room.trigger('leave'));
    expect((await screen.findByRole('alert')).textContent).toBe(es.entry.problems.lost);
    expect(screen.queryByRole('img', { name: es.office.label })).toBeNull();
    expect(screen.getByLabelText(es.entry.name)).toHaveProperty('value', 'Ana');
  });

  it('says that the connection was cut while it comes back, and stops saying it after', async () => {
    render(<App />);
    await enterWith('Ana', 'patito');
    await office();
    act(() => room.trigger('drop'));
    expect(await screen.findByText(es.connection.reconnecting)).toBeTruthy();
    act(() => room.trigger('reconnect'));
    act(() => room.changeState());
    await waitFor(() => expect(screen.queryByText(es.connection.reconnecting)).toBeNull());
  });
});

describe('when the office does not load', () => {
  it('shows the message and a button to reload, and keeps the rest of the interface', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    mocks.officeBroken = true;
    render(<App />);
    const user = await enterWith('Ana', 'patito');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(es.office.failed);
    expect(screen.getByRole('button', { name: es.facilitator.claim })).toBeTruthy();
    await user.click(within(alert).getByRole('button', { name: es.office.reload }));
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('the notice of a new version', () => {
  /** Opens the panel of information, which is where the version of the server is. */
  const showInfo = () => userEvent.click(screen.getByRole('button', { name: es.prefs.info }));

  const answerWith = (version: string) => vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ version }) })));

  it('shows the version of the server, and a notice with a reload and a dismiss when it is newer than the page', async () => {
    answerWith('999.0.0');
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    render(<App />);
    const user = await enterWith('Ana', 'patito');
    expect(await screen.findByText(es.newVersion.message)).toBeTruthy();
    await showInfo();
    expect(screen.getByText(es.appVersion('999.0.0'))).toBeTruthy();
    await showInfo();
    await user.click(screen.getByRole('button', { name: es.newVersion.reload }));
    expect(reload).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: es.newVersion.dismiss }));
    expect(screen.queryByText(es.newVersion.message)).toBeNull();
  });

  it('shows nothing when the server runs the version of the page, or does not answer', async () => {
    answerWith(OWN_VERSION);
    const { unmount } = render(<App />);
    await enterWith('Ana', 'patito');
    await showInfo();
    expect(await screen.findByText(es.appVersion(OWN_VERSION))).toBeTruthy();
    expect(screen.queryByText(es.newVersion.message)).toBeNull();
    unmount();

    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    render(<App />);
    await enterWith('Ana', 'patito');
    await office();
    expect(screen.queryByText(es.newVersion.message)).toBeNull();
    await showInfo();
    expect(screen.queryByText(/^v\d/)).toBeNull();
  });
});

describe('taking the role of facilitator', () => {
  /** Opens the dialog of the role, types the key and sends it. */
  async function claimWith(key: string) {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: es.facilitator.claim }));
    await user.type(await screen.findByLabelText(es.facilitator.key), key);
    await user.click(screen.getByRole('button', { name: es.facilitator.submit }));
    return user;
  }

  async function inOffice() {
    render(<App />);
    await enterWith('Ana', 'patito');
    await office();
  }

  it('sends the key, tells a wrong one in the dialog, and takes the role when the server gives it', async () => {
    await inOffice();
    await claimWith('mala');
    await waitFor(() => expect(room.sentOf('claimFacilitator')).toEqual([{ key: 'mala' }]));
    act(() => room.emit('facilitatorAnswer', { action: 'claim', ok: false, code: REFUSAL.wrongKey }));
    expect((await screen.findByRole('alert')).textContent).toBe(es.facilitator.problems.wrongKey);

    const user = userEvent.setup();
    const field = screen.getByLabelText(es.facilitator.key);
    await user.clear(field);
    await user.type(field, 'capitan');
    await user.click(screen.getByRole('button', { name: es.facilitator.submit }));
    await waitFor(() => expect(room.sentOf('claimFacilitator')).toEqual([{ key: 'mala' }, { key: 'capitan' }]));
    act(() => {
      room.emit('facilitatorAnswer', { action: 'claim', ok: true });
      room.state.facilitator = 'me';
      room.changeState();
    });
    expect(await screen.findByRole('button', { name: new RegExp(es.facilitator.you) })).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText(es.facilitator.key)).toBeNull());
    // Whoever facilitates is offered the controls to open a retro.
    expect(screen.getByRole('button', { name: es.retro.controls.create })).toBeTruthy();
  });

  it('says that the retro could not open when the role was given but no retro opened, until one does', async () => {
    await inOffice();
    await claimWith('capitan');
    await waitFor(() => expect(room.sentOf('claimFacilitator')).toHaveLength(1));
    act(() => {
      room.emit('facilitatorAnswer', { action: 'claim', ok: true, retroFailed: true });
      room.state.facilitator = 'me';
      room.changeState();
    });
    expect((await screen.findByText(es.retro.controls.openFailed)).getAttribute('role')).toBe('alert');
    act(() => {
      room.state.retro.phase = 'waiting';
      room.state.retro.id = 'retro-1';
      room.changeState();
    });
    await waitFor(() => expect(screen.queryByText(es.retro.controls.openFailed)).toBeNull());
  });

  it('shows who facilitates to everybody else, and no button to take the role', async () => {
    await inOffice();
    act(() => {
      room.state.people.set('boss', { name: 'Eva', online: true, x: 0, y: 0 });
      room.state.facilitator = 'boss';
      room.changeState();
    });
    expect(await screen.findByText(es.facilitator.current('Eva'), { selector: '.facilitator-status' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: es.facilitator.claim })).toBeNull();
    expect(screen.queryByRole('button', { name: es.retro.controls.create })).toBeNull();
  });
});
