import { boardMarkdown, REGIONS, type ArchivedBoard, type MarkdownLabels, type Region } from '@retroquack/shared';
import { es } from './es.ts';

/** The words of an exported board, which are the ones that the board shows. */
export const MARKDOWN_LABELS: MarkdownLabels = {
  regions: Object.fromEntries(REGIONS.map((region) => [region, es.regions[region].title])) as Record<Region, string>,
  sprint: es.folder.sprint,
  closedOn: es.folder.closedOn,
  noNotes: es.folder.noNotes,
  stack: (count) => `Pila de ${count} post-its parecidos`,
  owner: es.notes.action.owner,
  carried: es.notes.action.carried,
  review: es.notes.action.review,
  votes: es.folder.votes,
  voteAbout: es.folder.vote.about,
  voteMode: { zones: es.folder.vote.zones, anonymous: es.folder.vote.anonymous },
  voteAnswered: es.folder.vote.answered,
  voteHidden: es.folder.vote.hidden,
  image: es.notes.image.label,
};

/** The board as the text of a Markdown file. Its images link to the office that holds them. */
export function exportMarkdown(board: ArchivedBoard, origin: string): string {
  return boardMarkdown(board, MARKDOWN_LABELS, { imageBase: origin });
}

/** Offers the board to the browser as a `.md` file download. */
export function downloadMarkdown(board: ArchivedBoard): void {
  const blob = new Blob([exportMarkdown(board, location.origin)], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = es.folder.export.fileName(board.sprint, board.closedAt);
  document.body.append(link);
  link.click();
  link.remove();
  // The download has started by the time that the click returns, but a slow browser reads the address a moment later.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
