import { AlertDialog } from 'radix-ui';
import { useCallback } from 'react';

/** The words of a confirmation. */
export interface ConfirmCopy {
  title: string;
  description: string;
  cancel: string;
  confirm: string;
}

interface Props {
  open: boolean;
  copy: ConfirmCopy;
  /** Runs when the person confirms. The dialog closes through `onCancel`, so the caller decides what happens after. */
  onConfirm: () => void;
  /** Runs when the dialog is left without confirming: with the cancel button, Escape, or a click outside. */
  onCancel: () => void;
}

/** A question that must be answered before something that cannot be undone. Cancel takes the focus first, so a stray Enter does not confirm. */
export function ConfirmDialog({ open, copy, onConfirm, onCancel }: Readonly<Props>) {
  const onOpenChange = useCallback(
    (next: boolean) => {
      if (!next) {onCancel();}
    },
    [onCancel],
  );
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
        <AlertDialog.Content className="small-card">
          <div className="flex flex-col gap-3">
            <AlertDialog.Title className="font-display text-2xl font-bold">{copy.title}</AlertDialog.Title>
            <AlertDialog.Description className="text-[#4b556b]">{copy.description}</AlertDialog.Description>
            <div className="flex justify-end gap-3">
              <AlertDialog.Cancel className="small-button">{copy.cancel}</AlertDialog.Cancel>
              <AlertDialog.Action className="small-button danger-button" onClick={onConfirm}>
                {copy.confirm}
              </AlertDialog.Action>
            </div>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
