import { documentText, hasVisibleText, IMAGE_ALT_MAX, imagePath, NOTE_TEXT_MAX, type NoteAnswer, type RichDocument } from '@retroquack/shared';
import type { Editor } from '@tiptap/react';
import { Dialog } from 'radix-ui';
import { useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent } from 'react';
import { ImageProblem, linkImage, uploadImage } from '../net/images.ts';
import { es } from './es.ts';
import { LazyRichEditor } from './LazyRichEditor.tsx';
import { joinImage, splitImage, type NoteImage } from './noteImage.ts';

interface Props {
  mode: 'create' | 'edit';
  initial: RichDocument | null;
  /** Sends the document and answers with what the server said. */
  onSave: (content: RichDocument) => Promise<NoteAnswer>;
  /** The ticket that lets this connection send images. Without it the window offers no images. */
  ticket?: () => Promise<string>;
  onClose: () => void;
}

/** What the image part is doing: nothing, sending a file, waiting for the server to prepare it, or showing why it failed. */
type Work = { kind: 'idle' } | { kind: 'sending'; percent: number } | { kind: 'preparing'; link: boolean } | { kind: 'done'; removed: boolean } | { kind: 'failed'; reason: keyof typeof es.notes.image.problems };

const BLANK: RichDocument = { type: 'doc', content: [{ type: 'paragraph' }] };
const ACCEPT = 'image/gif,image/png,image/jpeg,image/webp';

/** The files that a drag or a paste carries. */
const imagesOf = (files: FileList | null | undefined): File | undefined => [...(files ?? [])].find((file) => file.type.startsWith('image/'));

/** The window where a note is written or changed, with its formatting and its image. */
export function NoteDialog({ mode, initial, onSave, ticket, onClose }: Props) {
  // The image lives beside the editor and is put back at the top of the note when it is saved, so the text editor never has to know about it.
  const start = useMemo(() => splitImage(initial), [initial]);
  const [content, setContent] = useState<RichDocument | null>(start.rest);
  const [image, setImage] = useState<NoteImage | null>(start.image);
  const [work, setWork] = useState<Work>({ kind: 'idle' });
  const [problem, setProblem] = useState<keyof typeof es.notes.problems | null>(null);
  const [saving, setSaving] = useState(false);
  const [link, setLink] = useState('');
  // Images are folded away until a note has one, or one is on its way, so that the buttons stay on screen on a short window.
  const [imageOpen, setImageOpen] = useState(start.image !== null);
  const editor = useRef<Editor | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const cancel = useRef<AbortController | null>(null);
  const busy = work.kind === 'sending' || work.kind === 'preparing';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || busy) return;
    // An editor that nobody typed in has sent no document yet, which is the empty one when there is nothing to start from.
    const text = content ?? start.rest ?? BLANK;
    if (!image && !hasVisibleText(documentText(text))) return setProblem('noText');
    setProblem(null);
    setSaving(true);
    const answer = await onSave(joinImage(text, image));
    setSaving(false);
    if (answer.ok) onClose();
    else setProblem(answer.reason);
  };

  /** Runs one way of getting an image, and keeps what it answers. Only one runs at a time. */
  const bring = async (from: 'file' | 'link', send: (ticket: string, signal: AbortSignal) => Promise<{ hash: string }>) => {
    if (busy || !ticket) return;
    const controller = new AbortController();
    cancel.current = controller;
    setProblem(null);
    setImageOpen(true);
    setWork({ kind: 'preparing', link: from === 'link' });
    try {
      const value = await ticket().catch(() => {
        throw new ImageProblem('unauthorized');
      });
      const stored = await send(value, controller.signal);
      setImage((before) => ({ hash: stored.hash, alt: before?.alt ?? '' }));
      setLink('');
      setWork({ kind: 'done', removed: false });
    } catch (error) {
      if ((error as { name?: string }).name === 'AbortError') return setWork({ kind: 'idle' });
      setWork({ kind: 'failed', reason: error instanceof ImageProblem ? error.reason : 'failed' });
    }
  };

  const sendFile = (file: File) =>
    bring('file', (value, signal) =>
      uploadImage(
        file,
        value,
        (share) => setWork(share >= 1 ? { kind: 'preparing', link: false } : { kind: 'sending', percent: Math.round(share * 100) }),
        signal,
      ),
    );

  const sendLink = () => {
    const url = link.trim();
    if (url === '') return;
    return bring('link', (value, signal) => linkImage(url, value, signal));
  };

  const paste = (event: ClipboardEvent) => {
    const file = imagesOf(event.clipboardData?.files);
    if (!file || !ticket) return;
    event.preventDefault();
    void sendFile(file);
  };
  const dragOver = (event: DragEvent) => {
    if (ticket && [...event.dataTransfer.types].includes('Files')) event.preventDefault();
  };
  const drop = (event: DragEvent) => {
    if (!ticket) return;
    event.preventDefault();
    const file = imagesOf(event.dataTransfer.files);
    if (file) void sendFile(file);
  };

  const close = () => {
    cancel.current?.abort();
    onClose();
  };

  const status =
    work.kind === 'sending'
      ? es.notes.image.sending(work.percent)
      : work.kind === 'preparing'
        ? work.link
          ? es.notes.image.fetching
          : es.notes.image.preparing
        : work.kind === 'done'
          ? work.removed
            ? es.notes.image.removed
            : es.notes.image.done
          : '';

  return (
    <Dialog.Root open onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
        <Dialog.Content
          className="small-card note-dialog"
          aria-describedby="note-description"
          onPasteCapture={paste}
          onDragOver={dragOver}
          onDrop={drop}
          // The writing area takes the focus, as the text box did, and not the first button of the toolbar that comes before it.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            editor.current?.commands.focus('end');
          }}
        >
          <form onSubmit={submit} noValidate className="note-form">
            <div className="note-form-body">
              <Dialog.Title className="font-display text-2xl font-bold">{mode === 'create' ? es.notes.dialog.createTitle : es.notes.dialog.editTitle}</Dialog.Title>
              <Dialog.Description id="note-description" className="text-[#4b556b]">
                {es.notes.dialog.description}
              </Dialog.Description>
              <LazyRichEditor
                kind="note"
                label={es.notes.dialog.field}
                initial={start.rest}
                max={NOTE_TEXT_MAX}
                autoFocus
                counter
                onChange={setContent}
                onReady={(ready) => {
                  editor.current = ready;
                }}
              />
              <small className="text-[#4b556b]">{es.rich.emojiHint}</small>

              {ticket && (
                <details className="note-image" open={imageOpen} onToggle={(event) => setImageOpen(event.currentTarget.open)}>
                  <summary>{image ? es.notes.image.legend : es.notes.image.summary}</summary>
                  <div className="note-image-body">
                    {image ? (
                      <div className="note-image-current">
                        <img src={imagePath(image.hash)} alt={image.alt || es.notes.image.preview} />
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <label className="flex flex-col gap-1 text-sm font-semibold">
                            {es.notes.image.altLabel}
                            <input type="text" className="text-field" maxLength={IMAGE_ALT_MAX} value={image.alt} aria-describedby="note-image-alt-hint" onChange={(event) => setImage({ ...image, alt: event.target.value })} />
                          </label>
                          <small id="note-image-alt-hint" className="text-[#4b556b]">
                            {es.notes.image.altHint}
                          </small>
                          <button
                            type="button"
                            className="small-button self-start"
                            onClick={() => {
                              setImage(null);
                              setWork({ kind: 'done', removed: true });
                            }}
                          >
                            {es.notes.image.remove}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-3">
                          <button type="button" className="small-button" aria-disabled={busy} onClick={() => !busy && picker.current?.click()}>
                            {es.notes.image.pick}
                          </button>
                          <input
                            ref={picker}
                            type="file"
                            accept={ACCEPT}
                            className="sr-only"
                            tabIndex={-1}
                            aria-label={es.notes.image.pick}
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              event.target.value = '';
                              if (file) void sendFile(file);
                            }}
                          />
                          <small className="min-w-0 flex-1 text-[#4b556b]">{es.notes.image.pickHint}</small>
                        </div>
                        <label className="flex flex-col gap-1 text-sm font-semibold" htmlFor="note-image-link">
                          {es.notes.image.linkLabel}
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="note-image-link"
                            type="url"
                            inputMode="url"
                            className="text-field min-w-0 flex-1"
                            value={link}
                            aria-describedby="note-image-link-hint"
                            placeholder="https://media.giphy.com/..."
                            onChange={(event) => setLink(event.target.value)}
                            onKeyDown={(event) => {
                              // Enter in this field adds the GIF, and does not save the note.
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                if (!busy) void sendLink();
                              }
                            }}
                          />
                          <button type="button" className="small-button" aria-disabled={busy || link.trim() === ''} onClick={() => !busy && void sendLink()}>
                            {es.notes.image.linkAdd}
                          </button>
                        </div>
                        <small id="note-image-link-hint" className="text-[#4b556b]">
                          {es.notes.image.linkHint}
                        </small>
                      </div>
                    )}
                    <p role="status" className="note-image-status empty:hidden">
                      {status}
                    </p>
                    <p role="alert" className="problem empty:hidden">
                      {work.kind === 'failed' && es.notes.image.problems[work.reason]}
                    </p>
                  </div>
                </details>
              )}
            </div>

            <div className="note-form-footer">
              <p role="alert" className="problem empty:hidden">
                {problem && es.notes.problems[problem]}
              </p>
              <div className="flex justify-end gap-3">
                <Dialog.Close type="button" className="small-button">
                  {es.notes.dialog.cancel}
                </Dialog.Close>
                <button type="submit" aria-disabled={saving || busy} className="main-button">
                  {saving ? es.notes.dialog.saving : es.notes.dialog.save}
                </button>
              </div>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
