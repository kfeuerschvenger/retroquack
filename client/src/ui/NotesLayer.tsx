import { FIELD, findClearSpot, NOTE_SIZE, notesRevealed, regionAccess, reviewingActions, TIDY_GAP, tidyCell, type Phase, type Region, type RichDocument } from '@retroquack/shared';
import { useCallback, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { NoteBook, NoteItem } from '../net/NoteBook.ts';
import { ActionOwnerDialog } from './ActionOwnerDialog.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { es } from './es.ts';
import { NoteCard } from './NoteCard.tsx';
import { NoteDialog } from './NoteDialog.tsx';
import { noteKeyHintId, type NoteKeySet } from './noteKeySets.ts';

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

/** The pixels that one unit of the field takes, measured on the layer and kept up to date as it resizes. */
function useFieldScale(root: RefObject<HTMLDivElement | null>): number {
  const [scale, setScale] = useState(FALLBACK_SCALE);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) {return undefined;}
    const measure = () => setScale(element.clientWidth > 0 ? element.clientWidth / FIELD.width : FALLBACK_SCALE);
    measure();
    if (typeof ResizeObserver === 'undefined') {return undefined;}
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [root]);
  return scale;
}

/** How many notes each stack holds, by stack id. */
function stackSizesOf(notes: readonly NoteItem[]): Map<string, number> {
  const sizes = new Map<string, number>();
  for (const note of notes) {if (note.stackId) {sizes.set(note.stackId, (sizes.get(note.stackId) ?? 0) + 1);}}
  return sizes;
}

/** The size of the stack that a note belongs to, which is 1 for a note on its own. */
function stackSizeOf(note: NoteItem, sizes: ReadonlyMap<string, number>): number {
  return note.stackId ? (sizes.get(note.stackId) ?? 1) : 1;
}

/** The notes that a review of the actions has not decided about yet. */
function unreviewedCount(notes: readonly NoteItem[]): number {
  return notes.filter((note) => !note.hidden && note.review === null).length;
}

/** The note that a dialog is about, for the dialogs that are about one. */
function targetOf(dialog: Dialogue, notes: readonly NoteItem[]): NoteItem | undefined {
  return dialog && dialog.mode !== 'create' ? notes.find((note) => note.id === dialog.id) : undefined;
}

/** The mode of the dialog that writes a note, or null when the open dialog is another one. */
function writingMode(dialog: Dialogue): 'create' | 'edit' | null {
  return dialog && (dialog.mode === 'create' || dialog.mode === 'edit') ? dialog.mode : null;
}

/** Whether this person may change a note: their own, or any of them for the facilitator. */
function canEditNote(note: NoteItem, facilitating: boolean): boolean {
  return note.mine || facilitating;
}

/** The notes of one region, placed freely on a field that scales to the room the region has. */
export function NotesLayer({ region, phase, notes, book, facilitating, spotlightId, turning = false, tallies, onWritten }: Readonly<Props>) {
  const root = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const keysId = useId();
  const scale = useFieldScale(root);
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
  const addNote = useCallback(() => setDialog({ mode: 'create' }), []);
  const clearSelection = useCallback(() => setSelectedId(null), []);
  const closeDialog = useCallback(() => setDialog(null), []);
  const deleted = useCallback(() => {
    setDialog(null);
    setSelectedId(null);
  }, []);

  // The field is as tall as its lowest note plus half a note of room to drag into, up to the whole field, and the region scrolls when that is more than it can show. A field that always had its full height would put a scrollbar on a region with three notes.
  const lowest = notes.reduce((bottom, note) => Math.max(bottom, note.y + NOTE_SIZE.height), 0);
  const fieldHeight = Math.min(FIELD.height, Math.max(MIN_FIELD_HEIGHT, lowest + NOTE_SIZE.height / 2));
  const selected = notes.find((note) => note.id === selectedId);
  const stackSizes = stackSizesOf(notes);
  const hasSelection = notes.some((note) => note.id === selectedId);
  // The toolbar sits after the field, which may be taller than the region: a selection brings the toolbar into view, so its buttons are never out of sight.
  useLayoutEffect(() => {
    if (hasSelection) {toolbar.current?.scrollIntoView?.({ block: 'nearest' });}
  }, [selectedId, hasSelection]);
  /** Actions are named and reviewed once the group discusses them, which is when the region takes notes. */
  const isActions = region === 'actions';
  const reviewing = isActions && reviewingActions(phase);

  return (
    <div ref={root} className="notes-layer" style={{ '--s': scale } as CSSProperties}>
      <NotesToolbar region={region} title={title} notes={notes} book={book} open={open} facilitating={facilitating} reviewing={reviewing} onAdd={addNote} />
      {(Object.keys(es.notes.keys) as NoteKeySet[]).map((set) => (
        <span key={set} id={noteKeyHintId(keysId, set)} hidden>
          {es.notes.keys[set]}
        </span>
      ))}
      <div
        role={notes.length > 0 ? 'listbox' : undefined}
        aria-label={notes.length > 0 ? es.notes.field(title) : undefined}
        className="note-field min-w-0"
        style={{ height: fieldHeight * scale }}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) {setSelectedId(null);}
        }}
      >
        {notes.map((note) => (
          <NoteCard
            key={note.id}
            note={note}
            region={region}
            scale={scale}
            stackSize={stackSizeOf(note, stackSizes)}
            selected={note.id === selectedId}
            movable={revealed || note.mine}
            editable={canEditNote(note, facilitating) && !note.hidden}
            spotlit={note.id === spotlightId}
            keysId={keysId}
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
        <SelectionToolbar
          toolbarRef={toolbar}
          selected={selected}
          notes={notes}
          book={book}
          facilitating={facilitating}
          spotlightId={spotlightId}
          revealed={revealed}
          open={open}
          isActions={isActions}
          reviewing={reviewing}
          onDialog={setDialog}
        />
      )}

      <NoteDialogs dialog={dialog} region={region} notes={notes} book={book} onWritten={onWritten} onClose={closeDialog} onDeleted={deleted} />
    </div>
  );
}

interface NotesToolbarProps {
  region: Region;
  title: string;
  notes: readonly NoteItem[];
  book: NoteBook;
  open: boolean;
  facilitating: boolean;
  reviewing: boolean;
  onAdd: () => void;
}

/** What can be done to the region as a whole: add a note, tidy them, and see how many actions still wait for a review. */
function NotesToolbar({ region, title, notes, book, open, facilitating, reviewing, onAdd }: Readonly<NotesToolbarProps>) {
  const unreviewed = unreviewedCount(notes);
  return (
    <div className="notes-toolbar">
      {open && (
        <button type="button" className="small-button" aria-label={es.notes.addTo(title)} aria-haspopup="dialog" onClick={onAdd}>
          {es.notes.add}
        </button>
      )}
      {facilitating && notes.length > 1 && (
        <button type="button" className="small-button" aria-label={es.notes.tidyTo(title)} onClick={() => book.tidy(region)}>
          {es.notes.tidy}
        </button>
      )}
      {reviewing && notes.length > 0 && (
        <output className="notes-pending" data-done={unreviewed === 0 || undefined}>
          {es.notes.action.pending(unreviewed)}
        </output>
      )}
      <span className="notes-count">{es.notes.count(notes.length)}</span>
    </div>
  );
}

interface SelectionToolbarProps {
  toolbarRef: RefObject<HTMLDivElement | null>;
  selected: NoteItem;
  notes: readonly NoteItem[];
  book: NoteBook;
  facilitating: boolean;
  spotlightId: string | null;
  revealed: boolean;
  open: boolean;
  isActions: boolean;
  reviewing: boolean;
  onDialog: (dialog: Dialogue) => void;
}

/** What can be done to the selected note. */
function SelectionToolbar({ toolbarRef, selected, notes, book, facilitating, spotlightId, revealed, open, isActions, reviewing, onDialog }: Readonly<SelectionToolbarProps>) {
  return (
    <div ref={toolbarRef} role="toolbar" aria-label={es.notes.selection.label} className="note-selection">
      <ChangeButtons selected={selected} book={book} facilitating={facilitating} open={open} isActions={isActions} reviewing={reviewing} onDialog={onDialog} />
      <StackControls selected={selected} notes={notes} book={book} revealed={revealed} />
      <SpotlightButton selected={selected} book={book} spotlightId={spotlightId} facilitating={facilitating} revealed={revealed} />
      {selected.carried > 0 && <p className="note-selection-hint">{es.notes.action.carriedHint}</p>}
    </div>
  );
}

interface ChangeButtonsProps {
  selected: NoteItem;
  book: NoteBook;
  facilitating: boolean;
  open: boolean;
  isActions: boolean;
  reviewing: boolean;
  onDialog: (dialog: Dialogue) => void;
}

/** Edit, name the owner, review and delete, each offered only to who may do it. */
function ChangeButtons({ selected, book, facilitating, open, isActions, reviewing, onDialog }: Readonly<ChangeButtonsProps>) {
  const editable = canEditNote(selected, facilitating);
  const changeable = editable && !selected.hidden;
  const ownerSettable = isActions && open && changeable;
  return (
    <>
      {changeable && (
        <button type="button" className="small-button" onClick={() => onDialog({ mode: 'edit', id: selected.id })}>
          {es.notes.selection.edit}
        </button>
      )}
      {ownerSettable && (
        <button type="button" className="small-button" aria-haspopup="dialog" onClick={() => onDialog({ mode: 'owner', id: selected.id })}>
          {es.notes.action.setOwner}
        </button>
      )}
      {reviewing && facilitating && <ReviewButtons selected={selected} book={book} />}
      {editable && (
        <button type="button" className="small-button" onClick={() => onDialog({ mode: 'delete', id: selected.id })}>
          {es.notes.selection.delete}
        </button>
      )}
    </>
  );
}

/** Keep or drop the selected action. Pressing the decision that is already made takes it back. */
function ReviewButtons({ selected, book }: Readonly<{ selected: NoteItem; book: NoteBook }>) {
  return (
    <>
      {(['keep', 'drop'] as const).map((status) => (
        <button key={status} type="button" className="small-button" data-status={status} aria-pressed={selected.review === status} onClick={() => void book.review(selected.id, selected.review === status ? null : status).then((answer) => book.report(answer))}>
          {es.notes.action[status]}
        </button>
      ))}
    </>
  );
}

/** Take the selected note out of its stack, or put it onto another note. Both belong to the notes that are on show. */
function StackControls({ selected, notes, book, revealed }: Readonly<{ selected: NoteItem; notes: readonly NoteItem[]; book: NoteBook; revealed: boolean }>) {
  return (
    <>
      {revealed && selected.stackId && (
        <button type="button" className="small-button" onClick={() => book.unstack(selected.id)}>
          {es.notes.selection.unstack}
        </button>
      )}
      {revealed && notes.length > 1 && (
        <select className="small-button" aria-label={es.notes.selection.stackWith} value="" onChange={(event) => event.target.value && book.stack(selected.id, event.target.value)}>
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
    </>
  );
}

/** Put the selected note on show for everybody, or take it off. Only the facilitator, and only once the notes are on show. */
function SpotlightButton({ selected, book, spotlightId, facilitating, revealed }: Readonly<{ selected: NoteItem; book: NoteBook; spotlightId: string | null; facilitating: boolean; revealed: boolean }>) {
  if (!(facilitating && revealed)) {return null;}
  const spotlit = spotlightId === selected.id;
  return (
    <button type="button" className="small-button" onClick={() => book.spotlight(spotlit ? null : selected.id, false)}>
      {spotlit ? es.notes.selection.unspotlight : es.notes.selection.spotlight}
    </button>
  );
}

interface NoteDialogsProps {
  dialog: Dialogue;
  region: Region;
  notes: readonly NoteItem[];
  book: NoteBook;
  onWritten: () => void;
  onClose: () => void;
  /** Runs when the note that the confirmation was about has been asked to be removed. */
  onDeleted: () => void;
}

/** The dialogs of the region: write or edit a note, name the owner of an action, and confirm that a note goes. */
function NoteDialogs({ dialog, region, notes, book, onWritten, onClose, onDeleted }: Readonly<NoteDialogsProps>) {
  const target = targetOf(dialog, notes);
  const mode = writingMode(dialog);

  const write = useCallback(
    async (content: RichDocument) => {
      if (dialog?.mode === 'edit') {return book.edit(dialog.id, content);}
      const answer = await book.create(region, content, findClearSpot(tidyCell(notes.length), notes) ?? tidyCell(0));
      if (answer.ok) {onWritten();}
      return answer;
    },
    [dialog, region, notes, book, onWritten],
  );
  const ticket = useCallback(() => book.imageTicket(), [book]);
  const confirmDelete = useCallback(() => {
    if (dialog?.mode === 'delete') {void book.remove(dialog.id);}
    onDeleted();
  }, [dialog, book, onDeleted]);

  return (
    <>
      {dialog?.mode === 'owner' && target && <OwnerDialog note={target} book={book} onClose={onClose} />}
      {mode && <NoteDialog mode={mode} initial={target?.content ?? null} onSave={write} ticket={ticket} onClose={onClose} />}
      <ConfirmDialog open={dialog?.mode === 'delete'} copy={es.notes.confirmDelete} onConfirm={confirmDelete} onCancel={onClose} />
    </>
  );
}

/** The dialog that names the owner of one action, bound to the book that stores it. */
function OwnerDialog({ note, book, onClose }: Readonly<{ note: NoteItem; book: NoteBook; onClose: () => void }>) {
  const { id, owner } = note;
  const save = useCallback((name: string | null) => book.setOwner(id, name), [book, id]);
  return <ActionOwnerDialog initial={owner} onSave={save} onClose={onClose} />;
}
