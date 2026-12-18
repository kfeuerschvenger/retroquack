import {
  documentText, hasVisibleText, neighbourPhase, REFUSAL, SPRINT_MAX, SUBTITLE_MAX_LENGTH, TIMER_ADD_PRESETS, TIMER_MAX_MINUTES, TIMER_MIN_MINUTES, TIMER_PRESETS, TITLE_MAX_LENGTH,
  type Phase, type RetroAnswer, type RichDocument,
} from '@retroquack/shared';
import type { Editor } from '@tiptap/react';
import { AlertDialog, Dialog } from 'radix-ui';
import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import type { RetroView } from '../net/useRetro.ts';
import { es } from './es.ts';
import { LazyRichEditor } from './LazyRichEditor.tsx';

/** What the facilitator can ask of the retro. Each request answers with what the server said. */
export interface RetroActions {
  onCreate: (title: RichDocument, subtitle: RichDocument | null, sprint: number) => Promise<RetroAnswer>;
  onMove: (from: Phase, direction: 'next' | 'back') => Promise<RetroAnswer>;
  onClose: () => Promise<RetroAnswer>;
  onStartTimer: (minutes: number) => Promise<RetroAnswer>;
  onAddTime: (minutes: number) => Promise<RetroAnswer>;
  onStopTimer: () => Promise<RetroAnswer>;
}

interface Props extends RetroActions {
  retro: RetroView;
  /** Runs when a dialog opens or closes, so that the keys typed in it do not move the character. */
  onBusy: (busy: boolean) => void;
}

type Problem = keyof typeof es.retro.problems;
type Dialogue = 'create' | 'timer' | 'close' | null;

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

/** The controls of the facilitator: create the retro, move between phases, run the timer and close. */
export function RetroControls({ retro, onBusy, onCreate, onMove, onClose, onStartTimer, onAddTime, onStopTimer }: Props) {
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
          <p>{es.retro.controls.none}</p>
          <button type="button" className="main-button" aria-haspopup="dialog" onClick={() => setDialog('create')}>
            {es.retro.controls.create}
          </button>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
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
            <button type="button" className="small-button next-button" aria-haspopup="dialog" onClick={() => setDialog('close')}>
              {es.retro.controls.close}
            </button>
          )}
          {phase === 'writing' &&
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
      <p role="alert" className="problem empty:hidden">
        {dialog === null && problem && es.retro.problems[problem]}
      </p>

      <Dialog.Root open={dialog === 'create'} onOpenChange={(open) => !open && setDialog(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
          <Dialog.Content
            className="small-card create-card"
            aria-describedby="create-retro-description"
            // The title takes the focus, and not the first button of its toolbar.
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              titleEditorRef.current?.commands.focus('end');
            }}
          >
            <CreateForm nextSprint={retro.nextSprint} titleEditorRef={titleEditorRef} onCreate={onCreate} onDone={() => setDialog(null)} />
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

function CreateForm({ nextSprint, titleEditorRef, onCreate, onDone }: { nextSprint: number; titleEditorRef: RefObject<Editor | null>; onCreate: RetroActions['onCreate']; onDone: () => void }) {
  const [title, setTitle] = useState<RichDocument | null>(null);
  const [subtitle, setSubtitle] = useState<RichDocument | null>(null);
  const [sprint, setSprint] = useState(String(nextSprint));
  const [problem, setProblem] = useState<Problem | null>(null);
  const [creating, setCreating] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (creating) return;
    const number = Number(sprint);
    if (!title || !hasVisibleText(documentText(title))) return setProblem('noTitle');
    if (!Number.isInteger(number) || number < 1 || number > SPRINT_MAX) return setProblem('badSprint');
    setProblem(null);
    setCreating(true);
    const answer = await onCreate(title, subtitle, number);
    setCreating(false);
    if (answer.ok) onDone();
    else setProblem(problemOf(answer));
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <Dialog.Title className="font-display text-2xl font-bold">{es.retro.create.title}</Dialog.Title>
      <Dialog.Description id="create-retro-description" className="text-[#4b556b]">
        {es.retro.create.description}
      </Dialog.Description>
      <LazyRichEditor kind="title" label={es.retro.create.titleField} initial={null} max={TITLE_MAX_LENGTH} autoFocus counter onChange={setTitle} onReady={(editor) => {
          titleEditorRef.current = editor;
        }}
      />
      <LazyRichEditor kind="subtitle" label={es.retro.create.subtitleField} initial={null} max={SUBTITLE_MAX_LENGTH} counter onChange={setSubtitle} />
      <small className="text-[#4b556b]">{es.rich.emojiHint}</small>
      <div>
        <label className="field">
          <span>{es.retro.create.sprintField}</span>
          <input type="number" inputMode="numeric" min={1} max={SPRINT_MAX} value={sprint} aria-describedby="sprint-help" onChange={(event) => setSprint(event.target.value)} />
        </label>
        <small id="sprint-help" className="text-[#4b556b]">
          {es.retro.create.suggested(nextSprint)}
        </small>
      </div>
      <p role="alert" className="problem empty:hidden">
        {problem && es.retro.problems[problem]}
      </p>
      <div className="flex justify-end gap-3">
        <Dialog.Close type="button" className="small-button">
          {es.retro.create.cancel}
        </Dialog.Close>
        <button type="submit" aria-disabled={creating} className="main-button">
          {creating ? es.retro.create.creating : es.retro.create.submit}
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
