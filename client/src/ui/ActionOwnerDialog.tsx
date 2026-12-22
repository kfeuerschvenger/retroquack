import { OWNER_MAX, hasVisibleText, tidyText, type NoteAnswer } from '@retroquack/shared';
import { Dialog } from 'radix-ui';
import { useCallback, useState, type SubmitEvent } from 'react';
import { es } from './es.ts';

interface Props {
  /** The owner that the action has now, if any. */
  initial: string | null;
  /** Names the owner, or takes the name away with `null`, and answers with what the office said. */
  onSave: (owner: string | null) => Promise<NoteAnswer>;
  onClose: () => void;
}

/** The small window where somebody names who is responsible for an action. The name is plain text. */
export function ActionOwnerDialog({ initial, onSave, onClose }: Readonly<Props>) {
  const [name, setName] = useState(initial ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const text = tidyText(name);
  const onOpenChange = useCallback(
    (next: boolean) => {
      if (!next) {onClose();}
    },
    [onClose],
  );

  const save = async (owner: string | null) => {
    if (saving) {return;}
    if (owner !== null && !hasVisibleText(owner)) {
      setProblem(es.notes.action.ownerDialog.empty);
      return;
    }
    setProblem(null);
    setSaving(true);
    const answer = await onSave(owner);
    setSaving(false);
    if (answer.ok) {onClose();}
    else {setProblem(es.notes.problems[answer.reason]);}
  };
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    void save(text);
  };

  return (
    <Dialog.Root open onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
        <Dialog.Content className="small-card" aria-describedby="owner-description">
          <form onSubmit={submit} noValidate className="flex flex-col gap-3">
            <Dialog.Title className="font-display text-2xl font-bold">{es.notes.action.ownerDialog.title}</Dialog.Title>
            <Dialog.Description id="owner-description" className="text-[#4b556b]">
              {es.notes.action.ownerDialog.description}
            </Dialog.Description>
            <div className="field">
              <label htmlFor="owner-name">{es.notes.action.ownerDialog.field}</label>
              <input id="owner-name" type="text" value={name} maxLength={OWNER_MAX} autoComplete="off" onChange={(event) => setName(event.target.value)} />
              <small className="text-[#4b556b]">{es.notes.action.ownerDialog.length(text.length, OWNER_MAX)}</small>
            </div>
            <p role="alert" className="problem empty:hidden">
              {problem}
            </p>
            <div className="flex flex-wrap justify-end gap-3">
              {initial !== null && (
                <button type="button" className="small-button" aria-disabled={saving} onClick={() => void save(null)}>
                  {es.notes.action.ownerDialog.clear}
                </button>
              )}
              <Dialog.Close type="button" className="small-button">
                {es.notes.action.ownerDialog.cancel}
              </Dialog.Close>
              <button type="submit" aria-disabled={saving} className="main-button">
                {es.notes.action.ownerDialog.save}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
