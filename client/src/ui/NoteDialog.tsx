import { NOTE_TEXT_MAX, type NoteAnswer } from '@retroquack/shared';
import { Dialog } from 'radix-ui';
import { useState, type FormEvent } from 'react';
import { es } from './es.ts';

interface Props {
  mode: 'create' | 'edit';
  initial: string;
  /** Sends the text and answers with what the server said. */
  onSave: (text: string) => Promise<NoteAnswer>;
  onClose: () => void;
}

/** The window where the text of a note is written or changed. It is plain text for now. */
export function NoteDialog({ mode, initial, onSave, onClose }: Props) {
  const [text, setText] = useState(initial);
  const [problem, setProblem] = useState<keyof typeof es.notes.problems | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (text.trim() === '') return setProblem('noText');
    setProblem(null);
    setSaving(true);
    const answer = await onSave(text);
    setSaving(false);
    if (answer.ok) onClose();
    else setProblem(answer.reason);
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
        <Dialog.Content className="small-card" aria-describedby="note-description">
          <form onSubmit={submit} noValidate className="flex flex-col gap-3">
            <Dialog.Title className="font-display text-2xl font-bold">{mode === 'create' ? es.notes.dialog.createTitle : es.notes.dialog.editTitle}</Dialog.Title>
            <Dialog.Description id="note-description" className="text-[#4b556b]">
              {es.notes.dialog.description}
            </Dialog.Description>
            <label className="field">
              <span>{es.notes.dialog.field}</span>
              <textarea rows={4} value={text} maxLength={NOTE_TEXT_MAX} autoFocus onChange={(event) => setText(event.target.value)} />
            </label>
            <small className="self-end text-[#4b556b]">{es.notes.dialog.length(text.length, NOTE_TEXT_MAX)}</small>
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
