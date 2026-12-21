import {
  documentText, hasVisibleText, isPrivateWriting, neighbourPhase, REFUSAL, retroEditable, SPRINT_MAX, SUBTITLE_MAX_LENGTH, TIMER_ADD_PRESETS, TIMER_MAX_MINUTES, TIMER_MIN_MINUTES, TIMER_PRESETS, TITLE_MAX_LENGTH, votingAllowed,
  type Phase, type RetroAnswer, type RichDocument, type VoteStart,
} from '@retroquack/shared';
import type { Editor } from '@tiptap/react';
import { AlertDialog, Dialog } from 'radix-ui';
import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import type { RetroView } from '../net/useRetro.ts';
import { es } from './es.ts';
import { LazyRichEditor } from './LazyRichEditor.tsx';
import { VoteForm, type VoteNote } from './VoteDialog.tsx';

/** What the facilitator can ask of the retro. Each request answers with what the server said. */
export interface RetroActions {
  onCreate: () => Promise<RetroAnswer>;
  onEdit: (title: RichDocument, subtitle: RichDocument | null, sprint: number) => Promise<RetroAnswer>;
  onDiscard: () => Promise<RetroAnswer>;
  onMove: (from: Phase, direction: 'next' | 'back') => Promise<RetroAnswer>;
  onClose: () => Promise<RetroAnswer>;
  onStartTimer: (minutes: number) => Promise<RetroAnswer>;
  onAddTime: (minutes: number) => Promise<RetroAnswer>;
  onStopTimer: () => Promise<RetroAnswer>;
  onStartVote: (request: VoteStart) => Promise<RetroAnswer>;
}

interface Props extends RetroActions {
  retro: RetroView;
  /** The notes that a vote may be about: the ones that this person can read. */
  voteNotes?: readonly VoteNote[];
  /** Runs when a dialog opens or closes, so that the keys typed in it do not move the character. */
  onBusy: (busy: boolean) => void;
  /** Whether taking the role could not open a retro, which is worth saying until one is open. */
  openFailed?: boolean;
  /** How many actions the closing review has not decided about. The retro closes when it is none. */
  unreviewed?: number;
}

type Problem = keyof typeof es.retro.problems;
type Dialogue = 'edit' | 'timer' | 'close' | 'discard' | 'vote' | null;

function problemOf(answer: RetroAnswer): Problem | null {
  if (answer.ok) return null;
  switch (answer.code) {
    case REFUSAL.conflict:
      return 'conflict';
    case REFUSAL.notFacilitator:
      return 'notFacilitator';
    case REFUSAL.absent:
      return 'absent';
    case REFUSAL.invalid:
      return 'invalid';
    default:
      return 'unavailable';
  }
}

/** The controls of the facilitator: open the next retro, edit it while it waits, move between phases, run the timer and close. */
export function RetroControls({ retro, voteNotes = [], onBusy, openFailed = false, unreviewed = 0, onCreate, onEdit, onDiscard, onMove, onClose, onStartTimer, onAddTime, onStopTimer, onStartVote }: Props) {
  const [dialog, setDialog] = useState<Dialogue>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);
  const titleEditorRef = useRef<Editor | null>(null);
  useEffect(() => onBusy(dialog !== null), [dialog, onBusy]);
  // The role can be lost with a dialog open, which unmounts this component and must not leave the office locked.
  useEffect(() => () => onBusy(false), [onBusy]);
  const { phase } = retro;

  /** Runs a request, keeps a second click out while it is on its way, and shows why it was refused. Resolves to whether it worked. */
  const run = async (request: () => Promise<RetroAnswer>): Promise<boolean> => {
    if (pending) return false;
    setPending(true);
    setProblem(null);
    const answer = await request();
    setPending(false);
    setProblem(problemOf(answer));
    return answer.ok;
  };

  const next = phase && neighbourPhase(phase, 'next');
  const back = phase && neighbourPhase(phase, 'back');
  const timerRunning = retro.timerEndsAt > 0;

  return (
    <div role="group" aria-label={es.retro.controls.label} className="retro-controls">
      {!phase ? (
        <>
          <p role={openFailed ? 'alert' : undefined}>{openFailed ? es.retro.controls.openFailed : es.retro.controls.none}</p>
          <button type="button" className="main-button" aria-disabled={pending} onClick={() => void run(onCreate)}>
            {es.retro.controls.create}
          </button>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {retroEditable(phase) && (
            <button type="button" className="small-button" aria-haspopup="dialog" onClick={() => setDialog('edit')}>
              {es.retro.controls.edit}
            </button>
          )}
          {retroEditable(phase) && (
            <button type="button" className="small-button" aria-haspopup="dialog" onClick={() => setDialog('discard')}>
              {es.retro.controls.discard}
            </button>
          )}
          {back && (
            <button type="button" className="small-button" aria-disabled={pending} onClick={() => void run(() => onMove(phase, 'back'))}>
              {es.retro.controls.back(es.retro.phases[back])}
            </button>
          )}
          {next ? (
            <button type="button" className="small-button next-button" aria-disabled={pending} onClick={() => void run(() => onMove(phase, 'next'))}>
              {es.retro.controls.next(es.retro.phases[next])}
            </button>
          ) : (
            <button type="button" className="small-button next-button" aria-haspopup="dialog" aria-disabled={unreviewed > 0} aria-describedby={unreviewed > 0 ? 'close-pending' : undefined} onClick={() => unreviewed === 0 && setDialog('close')}>
              {es.retro.controls.close}
            </button>
          )}
          {votingAllowed(phase) && retro.vote?.status !== 'open' && (
            <button type="button" className="small-button" aria-haspopup="dialog" onClick={() => setDialog('vote')}>
              {es.vote.start}
            </button>
          )}
          {isPrivateWriting(phase) &&
            (timerRunning ? (
              <>
                {TIMER_ADD_PRESETS.map((minutes) => (
                  <button key={minutes} type="button" className="small-button" aria-disabled={pending} onClick={() => void run(() => onAddTime(minutes))}>
                    {es.retro.timerDialog.add(minutes)}
                  </button>
                ))}
                <button type="button" className="small-button" aria-disabled={pending} onClick={() => void run(onStopTimer)}>
                  {es.retro.timerDialog.stop}
                </button>
              </>
            ) : (
              <button type="button" className="small-button" aria-haspopup="dialog" onClick={() => setDialog('timer')}>
                {es.retro.timerDialog.open}
              </button>
            ))}
        </div>
      )}
      {!next && unreviewed > 0 && (
        <p id="close-pending" role="status" className="retro-pending">
          {es.retro.controls.unreviewed(unreviewed)}
        </p>
      )}
      <p role="alert" className="problem empty:hidden">
        {dialog === null && problem && es.retro.problems[problem]}
      </p>

      <Dialog.Root open={dialog === 'edit'} onOpenChange={(open) => !open && setDialog(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
          <Dialog.Content
            className="small-card create-card"
            aria-describedby="edit-retro-description"
            // The title takes the focus, and not the first button of its toolbar.
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              titleEditorRef.current?.commands.focus('end');
            }}
          >
            <EditForm retro={retro} titleEditorRef={titleEditorRef} onEdit={onEdit} onDone={() => setDialog(null)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={dialog === 'timer'} onOpenChange={(open) => !open && setDialog(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
          <Dialog.Content className="small-card" aria-describedby="timer-description">
            <TimerForm onStart={onStartTimer} onDone={() => setDialog(null)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={dialog === 'vote'} onOpenChange={(open) => !open && setDialog(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
          <Dialog.Content className="small-card create-card" aria-describedby="vote-description">
            <VoteForm notes={voteNotes} onStart={onStartVote} onDone={() => setDialog(null)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <AlertDialog.Root open={dialog === 'discard'} onOpenChange={(open) => !open && setDialog(null)}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
          <AlertDialog.Content className="small-card">
            <div className="flex flex-col gap-3">
              <AlertDialog.Title className="font-display text-2xl font-bold">{es.retro.confirmDiscard.title}</AlertDialog.Title>
              <AlertDialog.Description className="text-[#4b556b]">{es.retro.confirmDiscard.description}</AlertDialog.Description>
              <div className="flex justify-end gap-3">
                <AlertDialog.Cancel className="small-button">{es.retro.confirmDiscard.cancel}</AlertDialog.Cancel>
                <AlertDialog.Action
                  className="small-button danger-button"
                  onClick={() => {
                    setDialog(null);
                    void run(onDiscard);
                  }}
                >
                  {es.retro.confirmDiscard.confirm}
                </AlertDialog.Action>
              </div>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>

      <AlertDialog.Root open={dialog === 'close'} onOpenChange={(open) => !open && setDialog(null)}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
          <AlertDialog.Content className="small-card">
            <div className="flex flex-col gap-3">
              <AlertDialog.Title className="font-display text-2xl font-bold">{es.retro.confirmClose.title}</AlertDialog.Title>
              <AlertDialog.Description className="text-[#4b556b]">{es.retro.confirmClose.description}</AlertDialog.Description>
              <div className="flex justify-end gap-3">
                <AlertDialog.Cancel className="small-button">{es.retro.confirmClose.cancel}</AlertDialog.Cancel>
                <AlertDialog.Action
                  className="small-button danger-button"
                  onClick={() => {
                    setDialog(null);
                    void run(onClose);
                  }}
                >
                  {es.retro.confirmClose.confirm}
                </AlertDialog.Action>
              </div>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}

/** The form of a retro that waits. It starts from what the retro has now, and the sprint that it suggests is the one after the last retro. */
function EditForm({ retro, titleEditorRef, onEdit, onDone }: { retro: RetroView; titleEditorRef: RefObject<Editor | null>; onEdit: RetroActions['onEdit']; onDone: () => void }) {
  const [title, setTitle] = useState<RichDocument | null>(retro.titleDoc);
  const [subtitle, setSubtitle] = useState<RichDocument | null>(retro.subtitleDoc);
  const [sprint, setSprint] = useState(retro.sprint > 0 ? String(retro.sprint) : '');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const number = Number(sprint);
    if (!title || !hasVisibleText(documentText(title))) return setProblem('noTitle');
    if (sprint.trim() === '' || !Number.isInteger(number) || number < 1 || number > SPRINT_MAX) return setProblem('badSprint');
    setProblem(null);
    setSaving(true);
    const answer = await onEdit(title, subtitle, number);
    setSaving(false);
    if (answer.ok) onDone();
    else setProblem(problemOf(answer));
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <Dialog.Title className="font-display text-2xl font-bold">{es.retro.edit.title}</Dialog.Title>
      <Dialog.Description id="edit-retro-description" className="text-[#4b556b]">
        {es.retro.edit.description}
      </Dialog.Description>
      <LazyRichEditor kind="title" label={es.retro.edit.titleField} initial={retro.titleDoc} max={TITLE_MAX_LENGTH} autoFocus counter onChange={setTitle} onReady={(editor) => {
          titleEditorRef.current = editor;
        }}
      />
      <LazyRichEditor kind="subtitle" label={es.retro.edit.subtitleField} initial={retro.subtitleDoc} max={SUBTITLE_MAX_LENGTH} counter onChange={setSubtitle} />
      <small className="text-[#4b556b]">{es.rich.emojiHint}</small>
      <label className="field">
        <span>{es.retro.edit.sprintField}</span>
        <input type="number" inputMode="numeric" min={1} max={SPRINT_MAX} value={sprint} onChange={(event) => setSprint(event.target.value)} />
      </label>
      <p role="alert" className="problem empty:hidden">
        {problem && es.retro.problems[problem]}
      </p>
      <div className="flex justify-end gap-3">
        <Dialog.Close type="button" className="small-button">
          {es.retro.edit.cancel}
        </Dialog.Close>
        <button type="submit" aria-disabled={saving} className="main-button">
          {saving ? es.retro.edit.saving : es.retro.edit.submit}
        </button>
      </div>
    </form>
  );
}

function TimerForm({ onStart, onDone }: { onStart: RetroActions['onStartTimer']; onDone: () => void }) {
  const [custom, setCustom] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [starting, setStarting] = useState(false);

  const start = async (minutes: number) => {
    if (starting) return;
    if (!Number.isInteger(minutes) || minutes < TIMER_MIN_MINUTES || minutes > TIMER_MAX_MINUTES) return setProblem('badMinutes');
    setProblem(null);
    setStarting(true);
    const answer = await onStart(minutes);
    setStarting(false);
    if (answer.ok) onDone();
    else setProblem(problemOf(answer));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void start(custom.trim() === '' ? Number.NaN : Number(custom));
  };

  return (
    <div className="flex flex-col gap-3">
      <Dialog.Title className="font-display text-2xl font-bold">{es.retro.timerDialog.title}</Dialog.Title>
      <Dialog.Description id="timer-description" className="text-[#4b556b]">
        {es.retro.timerDialog.description}
      </Dialog.Description>
      <div className="flex flex-wrap gap-2">
        {TIMER_PRESETS.map((minutes) => (
          <button key={minutes} type="button" className="small-button" aria-disabled={starting} onClick={() => void start(minutes)}>
            {es.retro.timerDialog.preset(minutes)}
          </button>
        ))}
      </div>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <label className="field">
          <span>{es.retro.timerDialog.custom}</span>
          <input type="number" inputMode="numeric" min={TIMER_MIN_MINUTES} max={TIMER_MAX_MINUTES} value={custom} onChange={(event) => setCustom(event.target.value)} />
        </label>
        <p role="alert" className="problem empty:hidden">
          {problem && es.retro.problems[problem]}
        </p>
        <div className="flex justify-end gap-3">
          <Dialog.Close type="button" className="small-button">
            {es.retro.timerDialog.cancel}
          </Dialog.Close>
          <button type="submit" aria-disabled={starting} className="main-button">
            {es.retro.timerDialog.start}
          </button>
        </div>
      </form>
    </div>
  );
}
