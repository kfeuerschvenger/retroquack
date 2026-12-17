import { REFUSAL, type FacilitatorAnswer } from '@retroquack/shared';
import { Dialog } from 'radix-ui';
import { useEffect, useState, type FormEvent } from 'react';
import type { Roster } from '../net/useRoster.ts';
import { es } from './es.ts';

interface Props {
  roster: Roster;
  /** The session id of this browser. */
  myId: string;
  onClaim: (key: string) => Promise<FacilitatorAnswer>;
  onHandOver: (to: string) => Promise<FacilitatorAnswer>;
  onDrop: () => Promise<FacilitatorAnswer>;
  /** Runs when a dialog opens or closes, so that the keys typed in it do not move the character. */
  onBusy: (busy: boolean) => void;
}

type Problem = keyof typeof es.facilitator.problems;

function problemOf(answer: FacilitatorAnswer): Problem | null {
  if (answer.ok) return null;
  switch (answer.code) {
    case REFUSAL.wrongKey:
      return 'wrongKey';
    case REFUSAL.tooManyAttempts:
      return 'tooManyAttempts';
    case REFUSAL.taken:
      return 'taken';
    case REFUSAL.absent:
      return 'absent';
    case REFUSAL.notFacilitator:
      return 'notFacilitator';
    default:
      return 'unavailable';
  }
}

/** The role of facilitator: a discreet button to take it, a mark of who holds it, and for the holder a way to pass it on or drop it. */
export function FacilitatorControl({ roster, myId, onClaim, onHandOver, onDrop, onBusy }: Props) {
  const [dialog, setDialog] = useState<'claim' | 'manage' | null>(null);
  const holder = roster.people.find((person) => person.id === roster.facilitator);
  const mine = roster.facilitator === myId;
  const open = (next: 'claim' | 'manage' | null) => setDialog(next);
  // A dialog whose reason is gone closes by itself: the panel when the role was lost, the key form when someone else took the role.
  if ((dialog === 'manage' && !mine) || (dialog === 'claim' && roster.facilitator && !mine)) setDialog(null);
  useEffect(() => onBusy(dialog !== null), [dialog, onBusy]);
  // Unmounting with a dialog open must not leave the office locked.
  useEffect(() => () => onBusy(false), [onBusy]);

  return (
    <div role="group" aria-label={es.facilitator.label} className="facilitator">
      <p role="status" className="sr-only">
        {mine ? es.facilitator.you : holder ? es.facilitator.current(holder.name) : ''}
      </p>
      {mine ? (
        <button type="button" className="facilitator-button" aria-haspopup="dialog" onClick={() => open('manage')}>
          <span aria-hidden>{es.facilitator.mark} </span>
          {es.facilitator.you}
        </button>
      ) : holder ? (
        <p className="facilitator-status" aria-hidden>
          <span aria-hidden>{es.facilitator.mark} </span>
          {es.facilitator.current(holder.name)}
        </p>
      ) : (
        <button type="button" className="facilitator-button" aria-haspopup="dialog" title={es.facilitator.claimTitle} onClick={() => open('claim')}>
          {es.facilitator.claim}
        </button>
      )}
      <Dialog.Root open={dialog !== null} onOpenChange={(next) => !next && open(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
          <Dialog.Content className="small-card" aria-describedby="facilitator-description">
            {dialog === 'claim' && <ClaimForm onClaim={onClaim} onDone={() => open(null)} />}
            {dialog === 'manage' && <ManagePanel roster={roster} myId={myId} onHandOver={onHandOver} onDrop={onDrop} onDone={() => open(null)} />}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

function ClaimForm({ onClaim, onDone }: { onClaim: Props['onClaim']; onDone: () => void }) {
  const [key, setKey] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [checking, setChecking] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (checking) return;
    if (!key.trim()) return setProblem('noKey');
    setProblem(null);
    setChecking(true);
    const answer = await onClaim(key.trim());
    setChecking(false);
    if (answer.ok) onDone();
    else setProblem(problemOf(answer));
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <Dialog.Title className="font-display text-2xl font-bold">{es.facilitator.claimTitle}</Dialog.Title>
      <Dialog.Description id="facilitator-description" className="text-[#4b556b]">
        {es.facilitator.claimDescription}
      </Dialog.Description>
      <label className="field">
        <span>{es.facilitator.key}</span>
        <input type="password" value={key} autoComplete="off" autoFocus onChange={(event) => setKey(event.target.value)} />
      </label>
      <p role="alert" className="problem empty:hidden">
        {problem && es.facilitator.problems[problem]}
      </p>
      <div className="flex justify-end gap-3">
        <Dialog.Close type="button" className="small-button">
          {es.facilitator.close}
        </Dialog.Close>
        <button type="submit" aria-disabled={checking} className="main-button">
          {checking ? es.facilitator.checking : es.facilitator.submit}
        </button>
      </div>
    </form>
  );
}

function ManagePanel({ roster, myId, onHandOver, onDrop, onDone }: Pick<Props, 'roster' | 'myId' | 'onHandOver' | 'onDrop'> & { onDone: () => void }) {
  const [problem, setProblem] = useState<Problem | null>(null);
  const others = roster.people.filter((person) => person.id !== myId && person.online);

  const run = async (request: Promise<FacilitatorAnswer>) => {
    const answer = await request;
    if (answer.ok) onDone();
    else setProblem(problemOf(answer));
  };

  return (
    <div className="flex flex-col gap-3">
      <Dialog.Title className="font-display text-2xl font-bold">{es.facilitator.manageTitle}</Dialog.Title>
      <Dialog.Description id="facilitator-description" className="text-[#4b556b]">
        {es.facilitator.manageDescription}
      </Dialog.Description>
      <section aria-labelledby="hand-over-title">
        <h3 id="hand-over-title" className="mb-1 text-sm font-semibold">
          {es.facilitator.handOver}
        </h3>
        {others.length === 0 ? (
          <p className="text-[#4b556b]">{es.facilitator.nobody}</p>
        ) : (
          <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
            {others.map((person) => (
              <li key={person.id}>
                <button type="button" className="person-button" onClick={() => void run(onHandOver(person.id))}>
                  {person.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p role="alert" className="problem empty:hidden">
        {problem && es.facilitator.problems[problem]}
      </p>
      <div className="flex justify-end gap-3">
        <Dialog.Close type="button" className="small-button">
          {es.facilitator.close}
        </Dialog.Close>
        <button type="button" className="small-button" onClick={() => void run(onDrop())}>
          {es.facilitator.drop}
        </button>
      </div>
    </div>
  );
}
