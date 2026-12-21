import { FIELD, findClearSpot, NOTE_SIZE, notesRevealed, regionAccess, reviewingActions, TIDY_GAP, tidyCell, type Phase, type Region, type RichDocument } from '@retroquack/shared';
import { AlertDialog } from 'radix-ui';
import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { NoteBook, NoteItem } from '../net/NoteBook.ts';
import { ActionOwnerDialog } from './ActionOwnerDialog.tsx';
import { es } from './es.ts';
import { NoteCard } from './NoteCard.tsx';
import { NoteDialog } from './NoteDialog.tsx';

/** Used until the field is measured, and where nothing can be measured. */
const FALLBACK_SCALE = 0.5;
/** The height of an empty field, in units: a note and the room to put it down. */
const MIN_FIELD_HEIGHT = NOTE_SIZE.height + TIDY_GAP;

interface Props {
  region: Region;
  phase: Phase;
  /** The notes of this region. */
  notes: readonly NoteItem[];
  book: NoteBook;
  /** Whether this person facilitates. */
  facilitating: boolean;
  spotlightId: string | null;
  /** The notes of the board are turning over from the duck to their text. It is decided for the whole board by `useRevealTurn`. */
  turning?: boolean;
  /** What the vote on show came to for each note that it was about, by note id. */
  tallies?: ReadonlyMap<string, string>;
  /** Runs when this person has written a note, which is when the hint about writing one is done. */
  onWritten: () => void;
}

type Dialogue = { mode: 'create' } | { mode: 'edit'; id: string } | { mode: 'delete'; id: string } | { mode: 'owner'; id: string } | null;

/** The notes of one region, placed freely on a field that scales to the room the region has. */
export function NotesLayer({ region, phase, notes, book, facilitating, spotlightId, turning = false, tallies, onWritten }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(FALLBACK_SCALE);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialogue>(null);
  const title = es.regions[region].title;
  const open = regionAccess(phase, region) === 'open';
  const revealed = notesRevealed(phase);
  // The cards skip drawing again when their props are the same, which holds only if these functions are the same between renders.
  const moveNote = useCallback((id: string, x: number, y: number) => book.move(id, x, y), [book]);
  const stackNote = useCallback((id: string, onto: string) => book.stack(id, onto), [book]);
  const editNote = useCallback((id: string) => setDialog({ mode: 'edit', id }), []);
  const deleteNote = useCallback((id: string) => setDialog({ mode: 'delete', id }), []);
  const clearSelection = useCallback(() => setSelectedId(null), []);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => setScale(element.clientWidth > 0 ? element.clientWidth / FIELD.width : FALLBACK_SCALE);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The field is as tall as its lowest note plus half a note of room to drag into, up to the whole field, and the region scrolls when that is more than it can show. A field that always had its full height would put a scrollbar on a region with three notes.
  const lowest = notes.reduce((bottom, note) => Math.max(bottom, note.y + NOTE_SIZE.height), 0);
  const fieldHeight = Math.min(FIELD.height, Math.max(MIN_FIELD_HEIGHT, lowest + NOTE_SIZE.height / 2));
  const selected = notes.find((note) => note.id === selectedId);
  const stackSizes = new Map<string, number>();
  for (const note of notes) if (note.stackId) stackSizes.set(note.stackId, (stackSizes.get(note.stackId) ?? 0) + 1);
  const hasSelection = notes.some((note) => note.id === selectedId);
  // The toolbar sits after the field, which may be taller than the region: a selection brings the toolbar into view, so its buttons are never out of sight.
  useLayoutEffect(() => {
    if (hasSelection) toolbar.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId, hasSelection]);
  const canEdit = (note: NoteItem) => note.mine || facilitating;
  const target = dialog && dialog.mode !== 'create' ? notes.find((note) => note.id === dialog.id) : undefined;
  /** Actions are named and reviewed once the group discusses them, which is when the region takes notes. */
  const isActions = region === 'actions';
  const reviewing = isActions && reviewingActions(phase);
  const unreviewed = notes.filter((note) => !note.hidden && note.review === null).length;

  const write = async (content: RichDocument) => {
    if (dialog?.mode === 'edit') return book.edit(dialog.id, content);
    const answer = await book.create(region, content,findClearSpot(tidyCell(notes.length), notes) ?? tidyCell(0));
    if (answer.ok) onWritten();
    return answer;
  };

  return (
    <div ref={root} className="notes-layer" style={{ '--s': scale } as CSSProperties}>
      <div className="notes-toolbar">
        {open && (
          <button type="button" className="small-button" aria-label={es.notes.addTo(title)} aria-haspopup="dialog" onClick={() => setDialog({ mode: 'create' })}>
            {es.notes.add}
          </button>
        )}
        {facilitating && notes.length > 1 && (
          <button type="button" className="small-button" aria-label={es.notes.tidyTo(title)} onClick={() => book.tidy(region)}>
            {es.notes.tidy}
          </button>
        )}
        {reviewing && notes.length > 0 && (
          <span role="status" className="notes-pending" data-done={unreviewed === 0 || undefined}>
            {es.notes.action.pending(unreviewed)}
          </span>
        )}
        <span className="notes-count">{es.notes.count(notes.length)}</span>
      </div>
      <div
        role="group"
        aria-label={es.notes.field(title)}
        className="note-field"
        style={{ height: fieldHeight * scale }}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) setSelectedId(null);
        }}
      >
        {notes.map((note) => (
          <NoteCard
            key={note.id}
            note={note}
            region={region}
            scale={scale}
            stackSize={note.stackId ? (stackSizes.get(note.stackId) ?? 1) : 1}
            selected={note.id === selectedId}
            movable={revealed || note.mine}
            editable={canEdit(note) && !note.hidden}
            spotlit={note.id === spotlightId}
            turning={turning}
            tally={tallies?.get(note.id)}
            showReview={reviewing}
            onSelect={setSelectedId}
            onMove={moveNote}
            onStack={stackNote}
            onEdit={editNote}
            onDelete={deleteNote}
            onEscape={clearSelection}
          />
        ))}
      </div>

      {selected && (
        <div ref={toolbar} role="toolbar" aria-label={es.notes.selection.label} className="note-selection">
          {canEdit(selected) && !selected.hidden && (
            <button type="button" className="small-button" onClick={() => setDialog({ mode: 'edit', id: selected.id })}>
              {es.notes.selection.edit}
            </button>
          )}
          {isActions && open && canEdit(selected) && !selected.hidden && (
            <button type="button" className="small-button" aria-haspopup="dialog" onClick={() => setDialog({ mode: 'owner', id: selected.id })}>
              {es.notes.action.setOwner}
            </button>
          )}
          {reviewing && facilitating && (
            <>
              {(['keep', 'drop'] as const).map((status) => (
                <button key={status} type="button" className="small-button" data-status={status} aria-pressed={selected.review === status} onClick={() => void book.review(selected.id, selected.review === status ? null : status).then((answer) => book.report(answer))}>
                  {es.notes.action[status]}
                </button>
              ))}
            </>
          )}
          {canEdit(selected) && (
            <button type="button" className="small-button" onClick={() => setDialog({ mode: 'delete', id: selected.id })}>
              {es.notes.selection.delete}
            </button>
          )}
          {revealed && selected.stackId && (
            <button type="button" className="small-button" onClick={() => book.unstack(selected.id)}>
              {es.notes.selection.unstack}
            </button>
          )}
          {revealed && notes.length > 1 && (
            <select
              className="small-button"
              aria-label={es.notes.selection.stackWith}
              value=""
              onChange={(event) => event.target.value && book.stack(selected.id, event.target.value)}
            >
              <option value="">{es.notes.selection.stackNone}</option>
              {notes
                .filter((note) => note.id !== selected.id && note.stackId !== selected.stackId)
                .map((note, index) => (
                  <option key={note.id} value={note.id}>
                    {es.notes.selection.stackOption(index + 1, note.text.slice(0, 30))}
                  </option>
                ))}
            </select>
          )}
          {facilitating && revealed && (
            <button type="button" className="small-button" onClick={() => book.spotlight(spotlightId === selected.id ? null : selected.id, false)}>
              {spotlightId === selected.id ? es.notes.selection.unspotlight : es.notes.selection.spotlight}
            </button>
          )}
          {selected.carried > 0 && <p className="note-selection-hint">{es.notes.action.carriedHint}</p>}
        </div>
      )}

      {dialog?.mode === 'owner' && target && <ActionOwnerDialog initial={target.owner} onSave={(owner) => book.setOwner(target.id, owner)} onClose={() => setDialog(null)} />}
      {dialog && dialog.mode !== 'delete' && dialog.mode !== 'owner' && <NoteDialog mode={dialog.mode} initial={target?.content ?? null} onSave={write} ticket={() => book.imageTicket()} onClose={() => setDialog(null)} />}
      <AlertDialog.Root open={dialog?.mode === 'delete'} onOpenChange={(next) => !next && setDialog(null)}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 bg-[#271920]/45" />
          <AlertDialog.Content className="small-card">
            <div className="flex flex-col gap-3">
              <AlertDialog.Title className="font-display text-2xl font-bold">{es.notes.confirmDelete.title}</AlertDialog.Title>
              <AlertDialog.Description className="text-[#4b556b]">{es.notes.confirmDelete.description}</AlertDialog.Description>
              <div className="flex justify-end gap-3">
                <AlertDialog.Cancel className="small-button">{es.notes.confirmDelete.cancel}</AlertDialog.Cancel>
                <AlertDialog.Action
                  className="small-button danger-button"
                  onClick={() => {
                    if (dialog?.mode === 'delete') void book.remove(dialog.id);
                    setDialog(null);
                    setSelectedId(null);
                  }}
                >
                  {es.notes.confirmDelete.confirm}
                </AlertDialog.Action>
              </div>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}
