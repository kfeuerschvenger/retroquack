import {
  documentText, hasVisibleText, isPrivateWriting, neighbourPhase, retroEditable, SPRINT_MAX, SUBTITLE_MAX_LENGTH, TIMER_ADD_PRESETS, TIMER_MAX_MINUTES, TIMER_MIN_MINUTES, TIMER_PRESETS, TITLE_MAX_LENGTH, votingAllowed,
  type Phase, type RetroAnswer, type RichDocument, type VoteStart,
} from '@retroquack/shared';
import type { Editor } from '@tiptap/react';
import { Dialog } from 'radix-ui';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject, type SyntheticEvent } from 'react';
import type { RetroView } from '../net/useRetro.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { es } from './es.ts';
import { LazyRichEditor } from './LazyRichEditor.tsx';
import { useRequest, type Answer } from './useRequest.ts';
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
  /** Whether focus mode is on. */
  focus: boolean;
  onSetFocus: (focus: boolean) => void;
}

type Dialogue = 'edit' | 'timer' | 'close' | 'discard' | 'vote' | null;

/** The controls of the facilitator: open the next retro, edit it while it waits, move between phases, run the timer and close, and focus mode. */
export function RetroControls({ retro, voteNotes = [], onBusy, openFailed = false, unreviewed = 0, focus, onSetFocus, onCreate, onEdit, onDiscard, onMove, onClose, onStartTimer, onAddTime, onStopTimer, onStartVote }: Readonly<Props>) {
  const [dialog, setDialog] = useState<Dialogue>(null);
  const { run, pending, message } = useRequest(es.retro.problems);
  const titleEditorRef = useRef<Editor | null>(null);
  useEffect(() => onBusy(dialog !== null), [dialog, onBusy]);
  // The role can be lost with a dialog open, which unmounts this component and must not leave the office locked.
  useEffect(() => () => onBusy(false), [onBusy]);
  const { phase } = retro;

  const next = phase && neighbourPhase(phase, 'next');
  const closeDialog = useCallback(() => setDialog(null), []);
  const toggleFocus = useCallback(() => onSetFocus(!focus), [onSetFocus, focus]);
  const create = useCallback(() => void run(onCreate), [run, onCreate]);
  const discard = useCallback(() => {
    setDialog(null);
    void run(onDiscard);
  }, [run, onDiscard]);
  const closeRetro = useCallback(() => {
    setDialog(null);
    void run(onClose);
  }, [run, onClose]);
  // The title takes the focus, and not the first button of its toolbar.
  const focusTitle = useCallback((event: Event) => {
    event.preventDefault();
    titleEditorRef.current?.commands.focus('end');
  }, []);

  return (
    <fieldset aria-label={es.retro.controls.label} className="retro-controls min-w-0">
      {phase ? (
        <PhaseButtons retro={retro} phase={phase} pending={pending} unreviewed={unreviewed} run={run} onDialog={setDialog} onMove={onMove} onAddTime={onAddTime} onStopTimer={onStopTimer} />
      ) : (
        <NoRetro openFailed={openFailed} pending={pending} onCreate={create} />
      )}
      {!next && unreviewed > 0 && (
        <output id="close-pending" className="retro-pending block">
          {es.retro.controls.unreviewed(unreviewed)}
        </output>
      )}
      <p role="alert" className="problem empty:hidden">
        {dialog === null && message}
      </p>
      {/* The name stays the same and aria-pressed carries the state, so the word for it is only for the eyes. */}
      <button type="button" className="small-button focus-toggle" aria-pressed={focus} onClick={toggleFocus}>
        <span>{es.focus.toggle}</span>
        <span className="focus-state" aria-hidden>
          <span className="focus-lamp" />
          {focus ? es.focus.on : es.focus.off}
        </span>
      </button>

      <ControlsDialog open={dialog === 'edit'} onClose={closeDialog} className="small-card create-card" describedBy="edit-retro-description" onOpenAutoFocus={focusTitle}>
        <EditForm retro={retro} titleEditorRef={titleEditorRef} onEdit={onEdit} onDone={closeDialog} />
      </ControlsDialog>

      <ControlsDialog open={dialog === 'timer'} onClose={closeDialog} className="small-card" describedBy="timer-description">
        <TimerForm onStart={onStartTimer} onDone={closeDialog} />
      </ControlsDialog>

      <ControlsDialog open={dialog === 'vote'} onClose={closeDialog} className="small-card create-card" describedBy="vote-description">
        <VoteForm notes={voteNotes} onStart={onStartVote} onDone={closeDialog} />
      </ControlsDialog>

      <ConfirmDialog open={dialog === 'discard'} copy={es.retro.confirmDiscard} onConfirm={discard} onCancel={closeDialog} />

      <ConfirmDialog open={dialog === 'close'} copy={es.retro.confirmClose} onConfirm={closeRetro} onCancel={closeDialog} />
    </fieldset>
  );
}

type Run = (request: () => Promise<Answer>) => Promise<boolean>;

/** What there is to do while no retro is open: say why none opened, if that is the case, and open one. */
function NoRetro({ openFailed, pending, onCreate }: Readonly<{ openFailed: boolean; pending: boolean; onCreate: () => void }>) {
  return (
    <>
      <p role={openFailed ? 'alert' : undefined}>{openFailed ? es.retro.controls.openFailed : es.retro.controls.none}</p>
      <button type="button" className="main-button" aria-disabled={pending} onClick={onCreate}>
        {es.retro.controls.create}
      </button>
    </>
  );
}

interface PhaseButtonsProps extends Pick<RetroActions, 'onMove' | 'onAddTime' | 'onStopTimer'> {
  retro: RetroView;
  phase: Phase;
  pending: boolean;
  unreviewed: number;
  run: Run;
  onDialog: (dialog: Dialogue) => void;
}

/** The buttons of an open retro, which depend on its phase. */
function PhaseButtons({ retro, phase, pending, unreviewed, run, onDialog, onMove, onAddTime, onStopTimer }: Readonly<PhaseButtonsProps>) {
  const editable = retroEditable(phase);
  const canStartVote = votingAllowed(phase) && retro.vote?.status !== 'open';
  return (
    <div className="flex flex-wrap gap-2">
      {editable && (
        <button type="button" className="small-button" aria-haspopup="dialog" onClick={() => onDialog('edit')}>
          {es.retro.controls.edit}
        </button>
      )}
      {editable && (
        <button type="button" className="small-button" aria-haspopup="dialog" onClick={() => onDialog('discard')}>
          {es.retro.controls.discard}
        </button>
      )}
      <MoveButtons phase={phase} pending={pending} unreviewed={unreviewed} run={run} onDialog={onDialog} onMove={onMove} />
      {canStartVote && (
        <button type="button" className="small-button" aria-haspopup="dialog" onClick={() => onDialog('vote')}>
          {es.vote.start}
        </button>
      )}
      <TimerButtons phase={phase} running={retro.timerEndsAt > 0} pending={pending} run={run} onDialog={onDialog} onAddTime={onAddTime} onStopTimer={onStopTimer} />
    </div>
  );
}

interface MoveButtonsProps extends Pick<RetroActions, 'onMove'> {
  phase: Phase;
  pending: boolean;
  unreviewed: number;
  run: Run;
  onDialog: (dialog: Dialogue) => void;
}

/** Back to the phase before, and on to the next one, or to the close of the retro in the last phase, which waits for the review of the actions. */
function MoveButtons({ phase, pending, unreviewed, run, onDialog, onMove }: Readonly<MoveButtonsProps>) {
  const next = neighbourPhase(phase, 'next');
  const back = neighbourPhase(phase, 'back');
  return (
    <>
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
        <button type="button" className="small-button next-button" aria-haspopup="dialog" aria-disabled={unreviewed > 0} aria-describedby={unreviewed > 0 ? 'close-pending' : undefined} onClick={() => unreviewed === 0 && onDialog('close')}>
          {es.retro.controls.close}
        </button>
      )}
    </>
  );
}

interface TimerButtonsProps extends Pick<RetroActions, 'onAddTime' | 'onStopTimer'> {
  phase: Phase;
  running: boolean;
  pending: boolean;
  run: Run;
  onDialog: (dialog: Dialogue) => void;
}

/** The timer exists while people write privately: start it, or add time to it and stop it once it runs. */
function TimerButtons({ phase, running, pending, run, onDialog, onAddTime, onStopTimer }: Readonly<TimerButtonsProps>) {
  if (!isPrivateWriting(phase)) {return null;}
  if (!running) {
    return (
      <button type="button" className="small-button" aria-haspopup="dialog" onClick={() => onDialog('timer')}>
        {es.retro.timerDialog.open}
      </button>
    );
  }
  return (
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
  );
}

interface ControlsDialogProps {
  open: boolean;
  onClose: () => void;
  className: string;
  describedBy: string;
  onOpenAutoFocus?: (event: Event) => void;
  children: ReactNode;
}

/** A modal of the controls, which closes when it is dismissed. */
function ControlsDialog({ open, onClose, className, describedBy, onOpenAutoFocus, children }: Readonly<ControlsDialogProps>) {
  const changeOpen = useCallback(
    (next: boolean) => {
      if (!next) {onClose();}
    },
    [onClose],
  );
  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
        <Dialog.Content className={className} aria-describedby={describedBy} onOpenAutoFocus={onOpenAutoFocus}>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The form of a retro that waits. It starts from what the retro has now, and the sprint that it suggests is the one after the last retro. */
function EditForm({ retro, titleEditorRef, onEdit, onDone }: Readonly<{ retro: RetroView; titleEditorRef: RefObject<Editor | null>; onEdit: RetroActions['onEdit']; onDone: () => void }>) {
  const [title, setTitle] = useState<RichDocument | null>(retro.titleDoc);
  const [subtitle, setSubtitle] = useState<RichDocument | null>(retro.subtitleDoc);
  const [sprint, setSprint] = useState(retro.sprint > 0 ? String(retro.sprint) : '');
  const { run, pending: saving, message, fail } = useRequest(es.retro.problems);
  const keepTitleEditor = useCallback(
    (editor: Editor) => {
      titleEditorRef.current = editor;
    },
    [titleEditorRef],
  );

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (saving) {return;}
    const number = Number(sprint);
    if (!title || !hasVisibleText(documentText(title))) {
      fail('noTitle');
      return;
    }
    if (sprint.trim() === '' || !Number.isInteger(number) || number < 1 || number > SPRINT_MAX) {
      fail('badSprint');
      return;
    }
    if (await run(() => onEdit(title, subtitle, number))) {onDone();}
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <Dialog.Title className="font-display text-2xl font-bold">{es.retro.edit.title}</Dialog.Title>
      <Dialog.Description id="edit-retro-description" className="text-[#4b556b]">
        {es.retro.edit.description}
      </Dialog.Description>
      <LazyRichEditor kind="title" label={es.retro.edit.titleField} initial={retro.titleDoc} max={TITLE_MAX_LENGTH} autoFocus counter onChange={setTitle} onReady={keepTitleEditor} />
      <LazyRichEditor kind="subtitle" label={es.retro.edit.subtitleField} initial={retro.subtitleDoc} max={SUBTITLE_MAX_LENGTH} counter onChange={setSubtitle} />
      <small className="text-[#4b556b]">{es.rich.emojiHint}</small>
      <label className="field">
        <span>{es.retro.edit.sprintField}</span>
        <input type="number" inputMode="numeric" min={1} max={SPRINT_MAX} value={sprint} onChange={(event) => setSprint(event.target.value)} />
      </label>
      <p role="alert" className="problem empty:hidden">
        {message}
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

function TimerForm({ onStart, onDone }: Readonly<{ onStart: RetroActions['onStartTimer']; onDone: () => void }>) {
  const [custom, setCustom] = useState('');
  const { run, pending: starting, message, fail } = useRequest(es.retro.problems);

  const start = async (minutes: number) => {
    if (starting) {return;}
    if (!Number.isInteger(minutes) || minutes < TIMER_MIN_MINUTES || minutes > TIMER_MAX_MINUTES) {
      fail('badMinutes');
      return;
    }
    if (await run(() => onStart(minutes))) {onDone();}
  };

  const submit = (event: SyntheticEvent) => {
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
          {message}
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
