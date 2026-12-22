import type { NoteProblem } from '../net/NoteBook.ts';
import { es } from './es.ts';

/** Says why a request about a note was refused, when nobody was waiting for the answer, until the person reads it. */
export function NoteNotice({ problem, onDismiss }: Readonly<{ problem: NoteProblem | null; onDismiss: () => void }>) {
  return (
    <div role="alert" className="note-notice empty:hidden">
      {problem && (
        <>
          <span>{es.notes.problems[problem.reason]}</span>
          <button type="button" className="small-button" onClick={onDismiss}>
            {es.notes.dismiss}
          </button>
        </>
      )}
    </div>
  );
}
