import { ARCHIVE_LIST_MAX, documentText, readDocument, type ArchivedBoard, type ArchivedBoardAnswer, type ArchivedNote, type ArchiveList, type RichDocument } from '@retroquack/shared';
import { log } from './log.ts';
import { currentStorage, type Storage, type StorageSource } from './storage/Storage.ts';

const EMPTY_NOTE: RichDocument = { type: 'doc', content: [{ type: 'paragraph' }] };
const EMPTY_TITLE: RichDocument = { type: 'doc', content: [{ type: 'paragraph' }] };

/**
 * The closed retros of the office, read for the people who are in it. Whatever leaves here is built field by field from what the storage holds, so that nothing of a note that the interface does not draw can travel with it: not the hash of its key, not the time it was written. The text of every note is public by then, because the retro was closed from a phase in which the notes were turned over.
 */
export class Archive {
  private readonly source: StorageSource;

  constructor(storage: StorageSource) {
    this.source = storage;
  }

  private get storage(): Storage | undefined {
    return currentStorage(this.source);
  }

  /** The closed retros, the most recently closed first, cut at `ARCHIVE_LIST_MAX`. */
  list(): ArchiveList {
    if (!this.storage) {return { retros: [], total: 0 };}
    const { retros, total } = this.storage.retros.closed(ARCHIVE_LIST_MAX);
    return {
      retros: retros.map((retro) => ({ id: retro.id, sprint: retro.sprint, title: documentText(readDocument(retro.title, 'title') ?? EMPTY_TITLE), closedAt: retro.closedAt ?? '' })),
      total,
    };
  }

  /** The board of a closed retro, or why there is none. A retro that is still open is not in the archive. */
  board(id: string): ArchivedBoardAnswer {
    const { storage } = this;
    if (!storage) {return { ok: false, id, reason: 'unavailable' };}
    try {
      const retro = storage.retros.find(id);
      if (!retro?.closedAt) {return { ok: false, id, reason: 'absent' };}
      const notes: ArchivedNote[] = storage.notes.list(id).map((note) => ({
        id: note.id,
        region: note.region,
        x: note.x,
        y: note.y,
        stackId: note.stackId,
        content: readDocument(note.content, 'note') ?? EMPTY_NOTE,
        owner: note.responsible,
        carried: note.timesCarried,
        review: note.reviewStatus,
      }));
      const votes = storage.votes.list(id).map(({ id: voteId, question, mode, options, noteIds, totals, answered, eligible }) => ({ id: voteId, question, mode, options, noteIds, totals, answered, eligible }));
      const board: ArchivedBoard = {
        id: retro.id,
        title: readDocument(retro.title, 'title') ?? EMPTY_TITLE,
        subtitle: retro.subtitle === null ? null : readDocument(retro.subtitle, 'title'),
        sprint: retro.sprint,
        createdAt: retro.createdAt,
        closedAt: retro.closedAt,
        notes,
        votes,
      };
      return { ok: true, board };
    } catch (error) {
      log.error('A closed board could not be read', error instanceof Error ? error.name : 'unknown error');
      return { ok: false, id, reason: 'unavailable' };
    }
  }
}
