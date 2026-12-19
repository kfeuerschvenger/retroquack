import { imagePath, textDocument, type NoteAnswer, type RichDocument } from '@retroquack/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { es } from './es.ts';
import { joinImage, splitImage } from './noteImage.ts';
import { NoteDialog } from './NoteDialog.tsx';
import { RichText } from './RichText.tsx';

// The editor of the dialog is loaded on demand, and the first load transforms the whole text editor, which takes seconds when the suites of every package run at once. It is loaded here, outside the time limit of any test, so that each test measures only its own work.
beforeAll(() => import('./RichEditor.tsx'), 60_000);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const HASH = 'ab'.repeat(32);
const doc = (...content: unknown[]) => ({ type: 'doc', content }) as RichDocument;
const image = (attrs: Record<string, unknown>) => ({ type: 'image', attrs });
const paragraph = (value: string) => ({ type: 'paragraph', content: [{ type: 'text', text: value }] });

describe('the image of a note, as the interface draws it', () => {
  it('draws an image from its hash, with its description', () => {
    const { container } = render(<RichText document={doc(image({ hash: HASH, alt: 'Un patito' }), paragraph('hola'))} />);
    const picture = container.querySelector('img');
    expect(picture?.getAttribute('src')).toBe(imagePath(HASH));
    expect(picture?.getAttribute('alt')).toBe('Un patito');
  });

  it('draws nothing for an image whose hash is not a hash, so a document cannot point the page elsewhere', () => {
    for (const hash of ['https://example.com/x.png', '../../x', 'AB'.repeat(32), 5, undefined]) {
      const { container, unmount } = render(<RichText document={doc(image({ hash }), paragraph('hola'))} />);
      expect(container.querySelector('img')).toBeNull();
      unmount();
    }
  });

  it('takes the image out of a note for the editor, and puts it back first when the note is saved', () => {
    const note = doc(image({ hash: HASH, alt: 'Un patito' }), paragraph('hola'));
    const { rest, image: apart } = splitImage(note);
    expect(apart).toEqual({ hash: HASH, alt: 'Un patito' });
    expect(rest).toEqual(doc(paragraph('hola')));
    expect(joinImage(rest!, apart)).toEqual(note);
    expect(joinImage(rest!, null)).toEqual(rest);
  });

  it('cleans the description before saving: control characters go, a joined emoji stays', () => {
    const joined = '\u{1F468}\u200D\u{1F469} hola';
    expect(joinImage(doc({ type: 'paragraph' }), { hash: HASH, alt: `a\u0000b\n${joined}` })).toEqual(doc(image({ hash: HASH, alt: `a b ${joined}` })));
  });

  it('leaves out the empty paragraph of a note that is only an image, and gives the editor one to write in', () => {
    const only = doc(image({ hash: HASH }));
    expect(splitImage(only).rest).toEqual(doc({ type: 'paragraph' }));
    expect(joinImage(doc({ type: 'paragraph' }), { hash: HASH, alt: '  ' })).toEqual(only);
    expect(splitImage(textDocument('sin imagen'))).toEqual({ rest: textDocument('sin imagen'), image: null });
    expect(splitImage(null)).toEqual({ rest: null, image: null });
  });
});

describe('the image part of the dialog', () => {
  const ok: NoteAnswer = { action: 'create', ok: true };
  const open = (initial: RichDocument | null = null, ticket: (() => Promise<string>) | 'none' = () => Promise.resolve('t'.repeat(48))) => {
    const onSave = vi.fn(async () => ok);
    render(<NoteDialog mode="create" initial={initial} onSave={onSave} {...(ticket !== 'none' && { ticket })} onClose={() => {}} />);
    return { onSave };
  };
  /**
   * Puts a link in its field as a change event on the field itself. The text editor loads after the rest of the dialog and takes the focus when it does, so a click followed by a paste or typing can land in the editor instead, depending on the speed of the machine. A change event does not depend on where the focus is.
   */
  const fill = async (_user: ReturnType<typeof userEvent.setup>, value: string) => {
    await screen.findByRole('textbox', { name: es.notes.dialog.field });
    const field = await screen.findByLabelText<HTMLInputElement>(es.notes.image.linkLabel);
    fireEvent.change(field, { target: { value } });
    await waitFor(() => expect(field.value).toBe(value));
  };
  const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
  const stored = { hash: HASH, animated: false, width: 10, height: 10 };

  it('offers no images when the connection has no ticket to send them with', async () => {
    open(null, 'none');
    await screen.findByRole('textbox', { name: es.notes.dialog.field });
    expect(screen.queryByRole('group', { name: es.notes.image.legend })).toBeNull();
    expect(screen.queryByLabelText(es.notes.image.linkLabel)).toBeNull();
  });

  it('folds the images away until the note has one, so that the buttons stay on a short screen', async () => {
    open();
    await screen.findByRole('textbox', { name: es.notes.dialog.field });
    const fold = document.querySelector<HTMLDetailsElement>('details.note-image')!;
    expect(fold.open).toBe(false);
    expect(fold.querySelector('summary')?.textContent).toBe(es.notes.image.summary);
    cleanup();
    open(doc(image({ hash: HASH, alt: 'Un patito' }), paragraph('hola')));
    await screen.findByRole('textbox', { name: es.notes.dialog.field });
    expect(document.querySelector<HTMLDetailsElement>('details.note-image')!.open).toBe(true);
  });

  it('keeps Cancelar and Guardar outside the part of the window that scrolls, after the writing area and the images', async () => {
    open();
    await screen.findByRole('textbox', { name: es.notes.dialog.field });
    const body = document.querySelector('.note-form-body')!;
    const save = screen.getByRole('button', { name: es.notes.dialog.save });
    const cancel = screen.getByRole('button', { name: es.notes.dialog.cancel });
    expect(body.contains(save)).toBe(false);
    expect(body.contains(cancel)).toBe(false);
    const field = screen.getByRole('textbox', { name: es.notes.dialog.field });
    expect(field.compareDocumentPosition(document.querySelector('summary')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cancel.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('summary')!.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens the images by itself when one starts to arrive', async () => {
    vi.stubGlobal('fetch', answer(200, stored));
    open();
    const user = userEvent.setup();
    await fill(user, 'https://media.giphy.com/media/x/giphy.gif');
    await user.click(screen.getByRole('button', { name: es.notes.image.linkAdd }));
    await screen.findByRole('img', { name: es.notes.image.preview });
    expect(document.querySelector<HTMLDetailsElement>('details.note-image')!.open).toBe(true);
  });

  it('takes a link, shows the image with a field for its description, and saves it first in the note', async () => {
    const fetcher = answer(200, stored);
    vi.stubGlobal('fetch', fetcher);
    const { onSave } = open();
    const user = userEvent.setup();
    await fill(user, 'https://media.giphy.com/media/x/giphy.gif');
    await user.click(screen.getByRole('button', { name: es.notes.image.linkAdd }));
    await screen.findByRole('img', { name: es.notes.image.preview });
    expect(fetcher).toHaveBeenCalledWith('/images/link', expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ 'x-upload-ticket': 't'.repeat(48) }) as unknown }));
    await user.click(screen.getByLabelText(es.notes.image.altLabel));
    await user.paste('Un gato');
    expect(await screen.findByRole('img', { name: 'Un gato' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith(doc(image({ hash: HASH, alt: 'Un gato' })));
  });

  it('says in Spanish why a link was refused, and keeps the note as it was', async () => {
    vi.stubGlobal('fetch', answer(403, { error: 'notAllowed' }));
    const { onSave } = open();
    const user = userEvent.setup();
    await fill(user, 'https://example.com/a.gif');
    await user.click(screen.getByRole('button', { name: es.notes.image.linkAdd }));
    expect((await screen.findByText(es.notes.image.problems.notAllowed)).getAttribute('role')).toBe('alert');
    expect(screen.queryByRole('img', { name: es.notes.image.preview })).toBeNull();
    await user.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    expect(await screen.findByText(es.notes.problems.noText)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('says that the server could not be reached, and when the ticket could not be had', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('network'))));
    open();
    const user = userEvent.setup();
    await fill(user, 'https://media.giphy.com/a.gif');
    await user.click(screen.getByRole('button', { name: es.notes.image.linkAdd }));
    expect(await screen.findByText(es.notes.image.problems.failed)).toBeTruthy();
    cleanup();
    open(null, () => Promise.reject(new Error('no ticket')));
    await fill(user, 'https://media.giphy.com/a.gif');
    await user.click(screen.getByRole('button', { name: es.notes.image.linkAdd }));
    expect(await screen.findByText(es.notes.image.problems.unauthorized)).toBeTruthy();
  });

  it('refuses a file that is too big or is not an image without sending it', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    open();
    const user = userEvent.setup({ applyAccept: false });
    const input = await screen.findByLabelText(es.notes.image.pick, { selector: 'input' });
    await user.upload(input, new File(['hola'], 'nota.txt', { type: 'text/plain' }));
    expect(await screen.findByText(es.notes.image.problems.unsupported)).toBeTruthy();
    await user.upload(input, new File([new Uint8Array(13 * 1024 * 1024)], 'grande.png', { type: 'image/png' }));
    expect(await screen.findByText(es.notes.image.problems.tooLarge)).toBeTruthy();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('shows the image of a note that is being edited, and lets it be removed', async () => {
    const { onSave } = open(doc(image({ hash: HASH, alt: 'Un patito' }), paragraph('hola')));
    const user = userEvent.setup();
    expect((await screen.findByRole('img', { name: 'Un patito' })).getAttribute('src')).toBe(imagePath(HASH));
    await user.click(screen.getByRole('button', { name: es.notes.image.remove }));
    expect(screen.queryByRole('img', { name: 'Un patito' })).toBeNull();
    expect(screen.getByRole('status', { name: '' }).textContent).toContain(es.notes.image.removed);
    await user.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(doc(paragraph('hola'))));
  });
});
