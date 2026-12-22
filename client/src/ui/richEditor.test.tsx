import { documentText, type RichDocument } from '@retroquack/shared';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { es } from './es.ts';
import RichEditor, { type RichKind } from './RichEditor.tsx';

afterEach(cleanup);

const MAX = 200;
const LEVELS = { large: 1, medium: 2, small: 3 } as const;

interface Node {
  type: string;
  attrs?: Record<string, unknown>;
  content?: Node[];
  marks?: { type: string }[];
}

/** Writes a word in an editor of the given kind, and returns what the editor last reported. */
async function typed(kind: RichKind, word = 'Hola') {
  const onChange = vi.fn<(document: RichDocument) => void>();
  render(<RichEditor kind={kind} label="Texto" initial={null} max={MAX} onChange={onChange} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('textbox', { name: 'Texto' }));
  await user.paste(word);
  const last = () => onChange.mock.lastCall?.[0] as unknown as Node;
  await waitFor(() => expect(documentText(last() as unknown as RichDocument)).toBe(word));
  return { user, last, onChange };
}

const button = (name: string) => screen.getByRole('button', { name });
const firstBlock = (document: Node) => document.content?.[0] as Node;

describe('the sizes of a title', () => {
  it.each([
    [es.rich.sizes.large.name, LEVELS.large],
    [es.rich.sizes.medium.name, LEVELS.medium],
    [es.rich.sizes.small.name, LEVELS.small],
  ])('turns the line into a heading with the button %s', async (name, level) => {
    const { user, last } = await typed('title');
    await user.click(button(name));
    await waitFor(() => expect(firstBlock(last())).toMatchObject({ type: 'heading', attrs: { level } }));
    expect(button(name).getAttribute('aria-pressed')).toBe('true');
  });

  it('goes back to a normal paragraph', async () => {
    const { user, last } = await typed('title');
    await user.click(button(es.rich.sizes.large.name));
    await waitFor(() => expect(firstBlock(last()).type).toBe('heading'));
    await user.click(button(es.rich.sizes.normal.name));
    await waitFor(() => expect(firstBlock(last()).type).toBe('paragraph'));
    expect(button(es.rich.sizes.normal.name).getAttribute('aria-pressed')).toBe('true');
  });

  it('is not offered to a note or a subtitle', () => {
    render(<RichEditor kind="subtitle" label="Texto" initial={null} max={MAX} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: es.rich.sizes.large.name })).toBeNull();
  });
});

describe('the alignment of a title and a subtitle', () => {
  it.each(['title', 'subtitle'] as const)('aligns a %s to the centre, the right and back to the left', async (kind) => {
    const { user, last } = await typed(kind);
    expect(button(es.rich.align.left.name).getAttribute('aria-pressed')).toBe('true');
    await user.click(button(es.rich.align.center.name));
    await waitFor(() => expect(firstBlock(last()).attrs?.textAlign).toBe('center'));
    expect(button(es.rich.align.center.name).getAttribute('aria-pressed')).toBe('true');
    expect(button(es.rich.align.left.name).getAttribute('aria-pressed')).toBe('false');
    await user.click(button(es.rich.align.right.name));
    await waitFor(() => expect(firstBlock(last()).attrs?.textAlign).toBe('right'));
    await user.click(button(es.rich.align.left.name));
    await waitFor(() => expect(firstBlock(last()).attrs?.textAlign).toBe('left'));
  });

  it('is not offered to a note', () => {
    render(<RichEditor kind="note" label="Texto" initial={null} max={MAX} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: es.rich.align.center.name })).toBeNull();
  });
});

describe('the lists and marks of a note', () => {
  it.each([
    [es.rich.bulletList.name, 'bulletList'],
    [es.rich.orderedList.name, 'orderedList'],
  ])('puts the line in a list with the button %s, and takes it out again', async (name, type) => {
    const { user, last } = await typed('note');
    await user.click(button(name));
    await waitFor(() => expect(firstBlock(last()).type).toBe(type));
    expect(button(name).getAttribute('aria-pressed')).toBe('true');
    await user.click(button(name));
    await waitFor(() => expect(firstBlock(last()).type).toBe('paragraph'));
  });

  it('is the only kind that has lists', () => {
    render(<RichEditor kind="title" label="Texto" initial={null} max={MAX} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: es.rich.bulletList.name })).toBeNull();
  });

  it.each([
    [es.rich.underline.name, 'underline'],
    [es.rich.strike.name, 'strike'],
  ])('marks the selected text with the button %s', async (name, mark) => {
    const { user, last } = await typed('note');
    await user.keyboard('{Control>}a{/Control}');
    await user.click(button(name));
    await waitFor(() => expect(firstBlock(last()).content?.[0]?.marks).toEqual([{ type: mark }]));
    expect(button(name).getAttribute('aria-pressed')).toBe('true');
  });

  it('breaks the line with its button', async () => {
    const { user, last } = await typed('note');
    await user.click(button(es.rich.lineBreak.name));
    await waitFor(() => expect(firstBlock(last()).content?.map((node) => node.type)).toContain('hardBreak'));
  });
});

describe('the editor itself', () => {
  it('shows how much of the limit is used when it counts', async () => {
    const onChange = vi.fn();
    render(<RichEditor kind="note" label="Texto" initial={null} max={MAX} counter onChange={onChange} />);
    expect(await screen.findByText(es.rich.length(0, MAX))).toBeTruthy();
  });

  it('hands the editor over once, so that a dialog can focus it', async () => {
    const onReady = vi.fn();
    render(<RichEditor kind="note" label="Texto" initial={null} max={MAX} onChange={vi.fn()} onReady={onReady} />);
    await waitFor(() => expect(onReady).toHaveBeenCalledOnce());
  });

  it('refuses text that would pass the limit and lets a shorter edit through', async () => {
    const onChange = vi.fn<(document: RichDocument) => void>();
    render(<RichEditor kind="subtitle" label="Texto" initial={null} max={3} onChange={onChange} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('textbox', { name: 'Texto' }));
    await user.paste('abcdef');
    expect(onChange).not.toHaveBeenCalled();
    await user.paste('abc');
    await waitFor(() => expect(documentText(onChange.mock.lastCall?.[0] as RichDocument)).toBe('abc'));
    await user.keyboard('{Backspace}');
    await waitFor(() => expect(documentText(onChange.mock.lastCall?.[0] as RichDocument)).toBe('ab'));
  });
});
