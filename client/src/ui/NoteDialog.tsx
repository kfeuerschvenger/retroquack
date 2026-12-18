import { documentText, hasVisibleText, NOTE_TEXT_MAX, type NoteAnswer, type RichDocument } from '@retroquack/shared';
import type { Editor } from '@tiptap/react';
import { Dialog } from 'radix-ui';
import { useRef, useState, type FormEvent } from 'react';
import { es } from './es.ts';
import { LazyRichEditor } from './LazyRichEditor.tsx';

interface Props {
  mode: 'create' | 'edit';
  initial: RichDocument | null;
  /** Sends the document and answers with what the server said. */
  onSave: (content: RichDocument) => Promise<NoteAnswer>;
  onClose: () => void;
}

/** The window where a note is written or changed, with its formatting. */
export function NoteDialog({ mode, initial, onSave, onClose }: Props) {
  const [content, setContent] = useState<RichDocument | null>(initial);
  const [problem, setProblem] = useState<keyof typeof es.notes.problems | null>(null);
  const [saving, setSaving] = useState(false);
  const editor = useRef<Editor | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (!content || !hasVisibleText(documentText(content))) return setProblem('noText');
    setProblem(null);
    setSaving(true);
    const answer = await onSave(content);
    setSaving(false);
    if (answer.ok) onClose();
    else setProblem(answer.reason);
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
        <Dialog.Content
          className="small-card note-dialog"
          aria-describedby="note-description"
          // The writing area takes the focus, as the text box did, and not the first button of the toolbar that comes before it.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            editor.current?.commands.focus('end');
          }}
        >
          <form onSubmit={submit} noValidate className="flex flex-col gap-3">
            <Dialog.Title className="font-display text-2xl font-bold">{mode === 'create' ? es.notes.dialog.createTitle : es.notes.dialog.editTitle}</Dialog.Title>
            <Dialog.Description id="note-description" className="text-[#4b556b]">
              {es.notes.dialog.description}
            </Dialog.Description>
            <LazyRichEditor
              kind="note"
              label={es.notes.dialog.field}
              initial={initial}
              max={NOTE_TEXT_MAX}
              autoFocus
              counter
              onChange={setContent}
              onReady={(ready) => {
                editor.current = ready;
              }}
            />
            <small className="text-[#4b556b]">{es.rich.emojiHint}</small>
            <p role="alert" className="problem empty:hidden">
              {problem && es.notes.problems[problem]}
            </p>
            <div className="flex justify-end gap-3">
              <Dialog.Close type="button" className="small-button">
                {es.notes.dialog.cancel}
              </Dialog.Close>
              <button type="submit" aria-disabled={saving} className="main-button">
                {saving ? es.notes.dialog.saving : es.notes.dialog.save}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
