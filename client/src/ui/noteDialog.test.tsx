import type { ImageStored, NoteAnswer } from '@retroquack/shared';
import { cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageProblem, linkImage, uploadImage } from '../net/images.ts';
import { es } from './es.ts';
import { NoteDialog } from './NoteDialog.tsx';

vi.mock('../net/images.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../net/images.ts')>()),
  uploadImage: vi.fn(),
  linkImage: vi.fn(),
}));

// The editor of the dialog is loaded on demand, and the first load transforms the whole text editor. It is loaded here, outside the time limit of any test.
beforeAll(() => import('./RichEditor.tsx'), 60_000);

const STORED: ImageStored = { hash: 'ab'.repeat(32), animated: false, width: 10, height: 10 };
const TICKET = 't'.repeat(48);
const HALF = 0.5;
const HALF_PERCENT = 50;
const accepted: NoteAnswer = { action: 'create', ok: true };

const upload = vi.mocked(uploadImage);
const link = vi.mocked(linkImage);

/** A promise that the test settles by hand, so that it can look at the dialog while a request is under way. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const png = () => new File([new Uint8Array(4)], 'duck.png', { type: 'image/png' });

function open(options: { onSave?: () => Promise<NoteAnswer>; ticket?: boolean } = {}) {
  const onSave = vi.fn(options.onSave ?? (() => Promise.resolve(accepted)));
  const onClose = vi.fn();
  const ticket = vi.fn(() => Promise.resolve(TICKET));
  render(<NoteDialog mode="create" initial={null} onSave={onSave} onClose={onClose} {...(options.ticket !== false && { ticket })} />);
  return { onSave, onClose, ticket };
}

const editor = () => screen.findByRole('textbox', { name: es.notes.dialog.field });
/** The window itself. Events aimed at the editor are handled by the editor before the window sees them, so these tests aim at the window. */
const surface = async () => {
  await editor();
  return screen.getByRole('dialog');
};
const picker = () => screen.getByLabelText<HTMLInputElement>(es.notes.image.pick);

/** Fires an event that carries files, because the test browser has no DataTransfer to build one from. */
function withFiles(event: Event, files: File[], types: string[] = ['Files']) {
  Object.defineProperty(event, 'clipboardData', { value: { files } });
  Object.defineProperty(event, 'dataTransfer', { value: { files, types } });
  return event;
}

beforeEach(() => {
  upload.mockReset();
  link.mockReset();
});
afterEach(() => cleanup());

describe('sending a file', () => {
  it('shows the progress of the upload and then the image that the server kept', async () => {
    const sent = deferred<ImageStored>();
    upload.mockImplementation((_file, _ticket, onProgress) => {
      onProgress(HALF);
      return sent.promise;
    });
    open();
    await editor();
    fireEvent.change(picker(), { target: { files: [png()] } });
    expect(await screen.findByText(es.notes.image.sending(HALF_PERCENT))).toBeTruthy();
    sent.resolve(STORED);
    expect(await screen.findByRole('img', { name: es.notes.image.preview })).toBeTruthy();
    expect(screen.getByText(es.notes.image.done)).toBeTruthy();
    expect(upload.mock.calls[0]?.[1]).toBe(TICKET);
  });

  it('says that the server is preparing the image once every byte has gone', async () => {
    const sent = deferred<ImageStored>();
    upload.mockImplementation((_file, _ticket, onProgress) => {
      onProgress(1);
      return sent.promise;
    });
    open();
    await editor();
    fireEvent.change(picker(), { target: { files: [png()] } });
    expect(await screen.findByText(es.notes.image.preparing)).toBeTruthy();
    sent.resolve(STORED);
    await screen.findByRole('img', { name: es.notes.image.preview });
  });

  it('shows why the server refused the image, and why a ticket could not be had', async () => {
    upload.mockRejectedValue(new ImageProblem('corrupt'));
    const { ticket } = open();
    await editor();
    fireEvent.change(picker(), { target: { files: [png()] } });
    expect((await screen.findByText(es.notes.image.problems.corrupt)).getAttribute('role')).toBe('alert');

    ticket.mockRejectedValueOnce(new Error('no ticket'));
    fireEvent.change(picker(), { target: { files: [png()] } });
    expect(await screen.findByText(es.notes.image.problems.unauthorized)).toBeTruthy();

    upload.mockRejectedValue(new Error('network'));
    fireEvent.change(picker(), { target: { files: [png()] } });
    expect(await screen.findByText(es.notes.image.problems.failed)).toBeTruthy();
  });

  it('ignores a pick that chose nothing', async () => {
    const { ticket } = open();
    await editor();
    fireEvent.change(picker(), { target: { files: [] } });
    expect(ticket).not.toHaveBeenCalled();
  });

  it('opens the file chooser from the button, and not while an image is on its way', async () => {
    const sent = deferred<ImageStored>();
    upload.mockReturnValue(sent.promise);
    open();
    await editor();
    const click = vi.spyOn(picker(), 'click');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: es.notes.image.pick }));
    expect(click).toHaveBeenCalledOnce();
    fireEvent.change(picker(), { target: { files: [png()] } });
    await screen.findByText(es.notes.image.preparing);
    await user.click(screen.getByRole('button', { name: es.notes.image.pick }));
    expect(click).toHaveBeenCalledOnce();
    sent.resolve(STORED);
    await screen.findByRole('img', { name: es.notes.image.preview });
  });
});

describe('pasting and dropping files', () => {
  it('takes an image from a paste, and leaves a paste of anything else to the editor', async () => {
    upload.mockResolvedValue(STORED);
    open();
    const field = await surface();
    const text = createEvent.paste(field, { bubbles: true, cancelable: true });
    withFiles(text, [new File(['x'], 'a.txt', { type: 'text/plain' })]);
    expect(fireEvent(field, text)).toBe(true);
    expect(upload).not.toHaveBeenCalled();

    const picture = withFiles(createEvent.paste(field, { bubbles: true, cancelable: true }), [png()]);
    expect(fireEvent(field, picture)).toBe(false);
    expect(await screen.findByRole('img', { name: es.notes.image.preview })).toBeTruthy();
    expect(upload).toHaveBeenCalledOnce();
  });

  it('takes an image from a drop, and accepts a drag only when it carries files', async () => {
    upload.mockResolvedValue(STORED);
    open();
    const field = await surface();
    expect(fireEvent(field, withFiles(createEvent.dragOver(field, { bubbles: true, cancelable: true }), [], ['text/plain']))).toBe(true);
    expect(fireEvent(field, withFiles(createEvent.dragOver(field, { bubbles: true, cancelable: true }), [png()]))).toBe(false);
    expect(fireEvent(field, withFiles(createEvent.drop(field, { bubbles: true, cancelable: true }), [png()]))).toBe(false);
    expect(await screen.findByRole('img', { name: es.notes.image.preview })).toBeTruthy();
    expect(upload).toHaveBeenCalledOnce();
  });

  it('sends nothing, and keeps the browser from opening the file, when a dropped file is not an image', async () => {
    open();
    const field = await surface();
    const dropped = withFiles(createEvent.drop(field, { bubbles: true, cancelable: true }), [new File(['x'], 'a.txt', { type: 'text/plain' })]);
    expect(fireEvent(field, dropped)).toBe(false);
    expect(upload).not.toHaveBeenCalled();
  });

  it('does nothing with files when the connection has no ticket for images', async () => {
    open({ ticket: false });
    const field = await surface();
    expect(fireEvent(field, withFiles(createEvent.paste(field, { bubbles: true, cancelable: true }), [png()]))).toBe(true);
    expect(fireEvent(field, withFiles(createEvent.dragOver(field, { bubbles: true, cancelable: true }), [png()]))).toBe(true);
    expect(fireEvent(field, withFiles(createEvent.drop(field, { bubbles: true, cancelable: true }), [png()]))).toBe(true);
    expect(upload).not.toHaveBeenCalled();
  });
});

describe('adding a GIF from a link', () => {
  it('adds it with Enter in the field, without saving the note', async () => {
    link.mockResolvedValue(STORED);
    const { onSave } = open();
    await editor();
    const field = screen.getByLabelText<HTMLInputElement>(es.notes.image.linkLabel);
    fireEvent.change(field, { target: { value: ' https://media.giphy.com/x.gif ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await screen.findByRole('img', { name: es.notes.image.preview });
    expect(link).toHaveBeenCalledWith('https://media.giphy.com/x.gif', TICKET, expect.any(AbortSignal));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('does nothing for an empty link, and no second request while one is under way', async () => {
    const sent = deferred<ImageStored>();
    link.mockReturnValue(sent.promise);
    open();
    await editor();
    const field = screen.getByLabelText<HTMLInputElement>(es.notes.image.linkLabel);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(link).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: 'https://media.giphy.com/x.gif' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await screen.findByText(es.notes.image.fetching);
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.keyDown(field, { key: 'a' });
    expect(link).toHaveBeenCalledOnce();
    sent.resolve(STORED);
    await screen.findByRole('img', { name: es.notes.image.preview });
  });
});

describe('the image of the note', () => {
  it('can be removed, which says so and offers the picker again', async () => {
    upload.mockResolvedValue(STORED);
    open();
    await editor();
    fireEvent.change(picker(), { target: { files: [png()] } });
    await screen.findByRole('img', { name: es.notes.image.preview });
    await userEvent.setup().click(screen.getByRole('button', { name: es.notes.image.remove }));
    expect(screen.queryByRole('img', { name: es.notes.image.preview })).toBeNull();
    expect(screen.getByText(es.notes.image.removed)).toBeTruthy();
    expect(picker()).toBeTruthy();
  });

  it('is saved as the whole note when it has no text', async () => {
    upload.mockResolvedValue(STORED);
    const { onSave, onClose } = open();
    await editor();
    fireEvent.change(picker(), { target: { files: [png()] } });
    await screen.findByRole('img', { name: es.notes.image.preview });
    await userEvent.setup().click(screen.getByRole('button', { name: es.notes.dialog.save }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onSave).toHaveBeenCalledOnce();
  });
});

describe('saving and closing', () => {
  it('refuses a note with nothing to say, and says so', async () => {
    const { onSave } = open();
    await editor();
    await userEvent.setup().click(screen.getByRole('button', { name: es.notes.dialog.save }));
    expect(await screen.findByText(es.notes.problems.noText)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('keeps the window open and gives the reason when the server refuses the note', async () => {
    const { onSave, onClose } = open({ onSave: () => Promise.resolve({ action: 'create', ok: false, reason: 'closed' }) });
    const user = userEvent.setup();
    await user.click(await editor());
    await user.paste('algo');
    await user.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    expect(await screen.findByText(es.notes.problems.closed)).toBeTruthy();
    expect(onSave).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('cancels the image request that is under way when the window closes', async () => {
    const sent = deferred<ImageStored>();
    upload.mockImplementation((_file, _ticket, _progress, signal) => {
      signal?.addEventListener('abort', () => sent.reject(new DOMException('Cancelled', 'AbortError')));
      return sent.promise;
    });
    const { onClose } = open();
    await editor();
    fireEvent.change(picker(), { target: { files: [png()] } });
    await screen.findByText(es.notes.image.preparing);
    await userEvent.setup().click(screen.getByRole('button', { name: es.notes.dialog.cancel }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(upload.mock.calls[0]?.[3]?.aborted).toBe(true);
  });
});
