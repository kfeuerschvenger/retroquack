import type { FacilitatorAnswer } from '@retroquack/shared';
import { Dialog } from 'radix-ui';
import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import type { Roster } from '../net/useRoster.ts';
import { es } from './es.ts';
import { useRequest } from './useRequest.ts';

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

/** The role of facilitator: a discreet button to take it, a mark of who holds it, and for the holder a way to pass it on or drop it. */
export function FacilitatorControl({ roster, myId, onClaim, onHandOver, onDrop, onBusy }: Readonly<Props>) {
  const [dialog, setDialog] = useState<'claim' | 'manage' | null>(null);
  const holder = roster.people.find((person) => person.id === roster.facilitator);
  const mine = roster.facilitator === myId;
  const closeDialog = useCallback(() => setDialog(null), []);
  const onOpenChange = useCallback((next: boolean) => {
    if (!next) {setDialog(null);}
  }, []);
  // A dialog whose reason is gone closes by itself: the panel when the role was lost, the key form when someone else took the role.
  const panelOrphaned = dialog === 'manage' && !mine;
  const formOrphaned = dialog === 'claim' && roster.facilitator && !mine;
  if (panelOrphaned || formOrphaned) {setDialog(null);}
  useEffect(() => onBusy(dialog !== null), [dialog, onBusy]);
  // Unmounting with a dialog open must not leave the office locked.
  useEffect(() => () => onBusy(false), [onBusy]);

  return (
    <fieldset aria-label={es.facilitator.label} className="facilitator min-w-0">
      <FacilitatorMark mine={mine} holder={holder} onOpen={setDialog} />
      <Dialog.Root open={dialog !== null} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
          <Dialog.Content className="small-card" aria-describedby="facilitator-description">
            {dialog === 'claim' && <ClaimForm onClaim={onClaim} onDone={closeDialog} />}
            {dialog === 'manage' && <ManagePanel roster={roster} myId={myId} onHandOver={onHandOver} onDrop={onDrop} onDone={closeDialog} />}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </fieldset>
  );
}

/** What a screen reader is told about the role: that this person holds it, who does, or nothing when nobody does. */
function announcementOf(mine: boolean, holder: Roster['people'][number] | undefined): string {
  if (mine) {return es.facilitator.you;}
  return holder ? es.facilitator.current(holder.name) : '';
}

/** Who holds the role, said to screen readers, and what the person sees: a button to manage it, a mark of the holder, or a button to take it. */
function FacilitatorMark({ mine, holder, onOpen }: Readonly<{ mine: boolean; holder: Roster['people'][number] | undefined; onOpen: (dialog: 'claim' | 'manage') => void }>) {
  return (
    <>
      <output className="sr-only">{announcementOf(mine, holder)}</output>
      <FacilitatorSeat mine={mine} holder={holder} onOpen={onOpen} />
    </>
  );
}

/** What the person sees of the role: a button to manage it for the holder, the mark of the holder for everybody else, or a button to take it while nobody holds it. */
function FacilitatorSeat({ mine, holder, onOpen }: Readonly<{ mine: boolean; holder: Roster['people'][number] | undefined; onOpen: (dialog: 'claim' | 'manage') => void }>) {
  if (mine) {
    return (
      <button type="button" className="facilitator-button" aria-haspopup="dialog" onClick={() => onOpen('manage')}>
        <span aria-hidden>{es.facilitator.mark} </span>
        {es.facilitator.you}
      </button>
    );
  }
  if (holder) {
    return (
      <p className="facilitator-status" aria-hidden>
        <span aria-hidden>{es.facilitator.mark} </span>
        {es.facilitator.current(holder.name)}
      </p>
    );
  }
  return (
    <button type="button" className="facilitator-button" aria-haspopup="dialog" title={es.facilitator.claimTitle} onClick={() => onOpen('claim')}>
      {es.facilitator.claim}
    </button>
  );
}

function ClaimForm({ onClaim, onDone }: Readonly<{ onClaim: Props['onClaim']; onDone: () => void }>) {
  const [key, setKey] = useState('');
  const { run, pending: checking, message, fail } = useRequest(es.facilitator.problems);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (checking) {return;}
    if (!key.trim()) {
      fail('noKey');
      return;
    }
    if (await run(() => onClaim(key.trim()))) {onDone();}
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <Dialog.Title className="font-display text-2xl font-bold">{es.facilitator.claimTitle}</Dialog.Title>
      <Dialog.Description id="facilitator-description" className="text-[#4b556b]">
        {es.facilitator.claimDescription}
      </Dialog.Description>
      <label className="field">
        <span>{es.facilitator.key}</span>
        <input type="password" value={key} autoComplete="off" onChange={(event) => setKey(event.target.value)} />
      </label>
      <p role="alert" className="problem empty:hidden">
        {message}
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

function ManagePanel({ roster, myId, onHandOver, onDrop, onDone }: Readonly<Pick<Props, 'roster' | 'myId' | 'onHandOver' | 'onDrop'> & { onDone: () => void }>) {
  const { run: request, message } = useRequest(es.facilitator.problems);
  const others = roster.people.filter((person) => person.id !== myId && person.online);

  const run = async (answer: () => Promise<FacilitatorAnswer>) => {
    if (await request(answer)) {onDone();}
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
                <button type="button" className="person-button" onClick={() => void run(() => onHandOver(person.id))}>
                  {person.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p role="alert" className="problem empty:hidden">
        {message}
      </p>
      <div className="flex justify-end gap-3">
        <Dialog.Close type="button" className="small-button">
          {es.facilitator.close}
        </Dialog.Close>
        <button type="button" className="small-button" onClick={() => void run(onDrop)}>
          {es.facilitator.drop}
        </button>
      </div>
    </div>
  );
}
