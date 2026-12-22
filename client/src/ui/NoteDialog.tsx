import { documentText, hasVisibleText, IMAGE_ALT_MAX, imagePath, NOTE_TEXT_MAX, type NoteAnswer, type RichDocument } from '@retroquack/shared';
import type { Editor } from '@tiptap/react';
import { Dialog } from 'radix-ui';
import { useCallback, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type SubmitEvent } from 'react';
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

/** What the image part says to a screen reader while it works, and nothing while it is idle or has failed, which has its own alert. */
function workStatus(work: Work): string {
  switch (work.kind) {
    case 'sending':
      return es.notes.image.sending(work.percent);
    case 'preparing':
      return work.link ? es.notes.image.fetching : es.notes.image.preparing;
    case 'done':
      return work.removed ? es.notes.image.removed : es.notes.image.done;
    default:
      return '';
  }
}

/** Where the image part stands after a request ended with this error: back to idle when the person cancelled it, failed with the reason otherwise. */
function workAfterError(error: unknown): Work {
  if ((error as { name?: string }).name === 'AbortError') {return { kind: 'idle' };}
  return { kind: 'failed', reason: error instanceof ImageProblem ? error.reason : 'failed' };
}

/** The document that a save sends: what was typed, or the document that the window opened with when nobody typed. An editor that nobody typed in has sent no document yet, which is the empty one when there is nothing to start from. */
const textToSave = (content: RichDocument | null, rest: RichDocument | null): RichDocument => content ?? rest ?? BLANK;

/** A note with no image and no visible text says nothing, so it is not saved. */
const isBlank = (text: RichDocument, image: NoteImage | null): boolean => !image && !hasVisibleText(documentText(text));

interface ImageInput {
  initial: NoteImage | null;
  ticket: (() => Promise<string>) | undefined;
  /** Runs when a request for an image starts, so that the problem of the note is cleared. */
  onBegin: () => void;
}

/** The image of the note, and the ways of getting one: a file or a link. Only one request runs at a time. */
function useNoteImage({ initial, ticket, onBegin }: ImageInput) {
  const [image, setImage] = useState<NoteImage | null>(initial);
  const [work, setWork] = useState<Work>({ kind: 'idle' });
  const [link, setLink] = useState('');
  // Images are folded away until a note has one, or one is on its way, so that the buttons stay on screen on a short window.
  const [open, setOpen] = useState(initial !== null);
  const cancel = useRef<AbortController | null>(null);
  const busy = work.kind === 'sending' || work.kind === 'preparing';

  /** Runs one way of getting an image, and keeps what it answers. */
  const bring = async (from: 'file' | 'link', send: (ticket: string, signal: AbortSignal) => Promise<{ hash: string }>) => {
    if (busy || !ticket) {return;}
    const controller = new AbortController();
    cancel.current = controller;
    onBegin();
    setOpen(true);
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
      setWork(workAfterError(error));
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

  const sendLink = async () => {
    const url = link.trim();
    if (url === '') {return;}
    await bring('link', (value, signal) => linkImage(url, value, signal));
  };

  const remove = () => {
    setImage(null);
    setWork({ kind: 'done', removed: true });
  };

  const abort = useCallback(() => cancel.current?.abort(), []);

  return { image, setImage, work, link, setLink, open, setOpen, busy, sendFile, sendLink, remove, abort };
}

type NoteImageControls = ReturnType<typeof useNoteImage>;

/** The handlers that take an image from a paste or a drop on the window. They do nothing when this connection may not send images. */
function imageDrops(ticket: Props['ticket'], sendFile: (file: File) => unknown) {
  const paste = (event: ClipboardEvent) => {
    const file = imagesOf(event.clipboardData?.files);
    if (!file || !ticket) {return;}
    event.preventDefault();
    void sendFile(file);
  };
  const dragOver = (event: DragEvent) => {
    if (ticket && [...event.dataTransfer.types].includes('Files')) {event.preventDefault();}
  };
  const drop = (event: DragEvent) => {
    if (!ticket) {return;}
    event.preventDefault();
    const file = imagesOf(event.dataTransfer.files);
    if (file) {void sendFile(file);}
  };
  return { paste, dragOver, drop };
}

/** The window where a note is written or changed, with its formatting and its image. */
export function NoteDialog({ mode, initial, onSave, ticket, onClose }: Readonly<Props>) {
  // The image lives beside the editor and is put back at the top of the note when it is saved, so the text editor never has to know about it.
  const start = useMemo(() => splitImage(initial), [initial]);
  const [content, setContent] = useState<RichDocument | null>(start.rest);
  const [problem, setProblem] = useState<keyof typeof es.notes.problems | null>(null);
  const [saving, setSaving] = useState(false);
  const picture = useNoteImage({ initial: start.image, ticket, onBegin: () => setProblem(null) });
  const editor = useRef<Editor | null>(null);
  const { image, busy } = picture;

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (saving || busy) {return;}
    const text = textToSave(content, start.rest);
    if (isBlank(text, image)) {
      setProblem('noText');
      return;
    }
    setProblem(null);
    setSaving(true);
    const answer = await onSave(joinImage(text, image));
    setSaving(false);
    if (answer.ok) {onClose();}
    else {setProblem(answer.reason);}
  };

  const { paste, dragOver, drop } = imageDrops(ticket, picture.sendFile);

  const { abort } = picture;
  const onOpenChange = useCallback(
    (open: boolean) => {
      if (open) {return;}
      abort();
      onClose();
    },
    [abort, onClose],
  );
  // The writing area takes the focus, as the text box did, and not the first button of the toolbar that comes before it.
  const focusEditor = useCallback((event: Event) => {
    event.preventDefault();
    editor.current?.commands.focus('end');
  }, []);
  const rememberEditor = useCallback((ready: Editor) => {
    editor.current = ready;
  }, []);

  return (
    <Dialog.Root open onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
        <Dialog.Content
          className="small-card note-dialog"
          aria-describedby="note-description"
          onPasteCapture={paste}
          onDragOver={dragOver}
          onDrop={drop}
          onOpenAutoFocus={focusEditor}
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
                onReady={rememberEditor}
              />
              <small className="text-[#4b556b]">{es.rich.emojiHint}</small>

              {ticket && <ImageSection controls={picture} />}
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

/** The folded part of the window where the image of the note is chosen, described and removed, with what it is doing and why it failed. */
function ImageSection({ controls }: Readonly<{ controls: NoteImageControls }>) {
  const { image, work, open, setOpen } = controls;
  return (
    <details className="note-image" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{image ? es.notes.image.legend : es.notes.image.summary}</summary>
      <div className="note-image-body">
        {image ? <CurrentImage image={image} setImage={controls.setImage} onRemove={controls.remove} /> : <ImagePicker controls={controls} />}
        <output className="note-image-status block empty:hidden">{workStatus(work)}</output>
        <p role="alert" className="problem empty:hidden">
          {work.kind === 'failed' && es.notes.image.problems[work.reason]}
        </p>
      </div>
    </details>
  );
}

/** The image that the note has, with the field for its description and the button that removes it. */
function CurrentImage({ image, setImage, onRemove }: Readonly<{ image: NoteImage; setImage: (image: NoteImage) => void; onRemove: () => void }>) {
  return (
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
        <button type="button" className="small-button self-start" onClick={onRemove}>
          {es.notes.image.remove}
        </button>
      </div>
    </div>
  );
}

/** The two ways of adding an image: a file from the disk, or the link of a GIF. */
function ImagePicker({ controls }: Readonly<{ controls: NoteImageControls }>) {
  const { busy, link, setLink, sendFile, sendLink } = controls;
  const picker = useRef<HTMLInputElement>(null);
  return (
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
            if (file) {void sendFile(file);}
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
              if (!busy) {void sendLink();}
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
  );
}
