import { documentText, NOTE_TEXT_MAX, readDocument, textDocument, type NoteAnswer, type RichDocument } from '@retroquack/shared';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { es } from './es.ts';
import { NoteDialog } from './NoteDialog.tsx';
import { RichText } from './RichText.tsx';

afterEach(cleanup);

const text = (value: string, ...marks: string[]) => ({ type: 'text', text: value, ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) }) });
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });
const doc = (...content: unknown[]) => ({ type: 'doc', content }) as RichDocument;

describe('the drawing of a stored document', () => {
  it('draws phrasing content only when it is inline, so that it is valid inside a heading', () => {
    const { container } = render(
      <h2>
        <RichText inline document={doc({ type: 'heading', attrs: { level: 1 }, content: [text('uno', 'bold')] }, paragraph(text('dos')))} />
      </h2>,
    );
    expect(container.querySelector('div, p')).toBeNull();
    expect(container.querySelectorAll('.rich-block')).toHaveLength(2);
    expect(container.querySelector('strong')?.textContent).toBe('uno');
    expect(container.querySelector('h2')?.textContent).toBe('unodos');
  });

  it('draws every format of a note as elements', () => {
    const { container } = render(
      <RichText
        document={doc(
          paragraph(text('negrita', 'bold'), text(' '), text('cursiva', 'italic'), text(' '), text('subrayado', 'underline'), text(' '), text('tachado', 'strike'), { type: 'hardBreak' }, text('abajo')),
          { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('uno'))] }, { type: 'listItem', content: [paragraph(text('dos'))] }] },
          { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [paragraph(text('tres'))] }] },
        )}
      />,
    );
    expect(container.querySelector('strong')?.textContent).toBe('negrita');
    expect(container.querySelector('em')?.textContent).toBe('cursiva');
    expect(container.querySelector('u')?.textContent).toBe('subrayado');
    expect(container.querySelector('s')?.textContent).toBe('tachado');
    expect(container.querySelectorAll('br')).toHaveLength(1);
    expect([...container.querySelectorAll('ul > li')].map((item) => item.textContent)).toEqual(['uno', 'dos']);
    expect(container.querySelector('ol')?.getAttribute('start')).toBe('3');
  });

  it('draws the size and the alignment of a title', () => {
    const { container } = render(<RichText document={doc({ type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [text('Grande', 'bold')] }, { type: 'paragraph', attrs: { textAlign: 'right' }, content: [text('Normal')] })} />);
    const heading = container.querySelector('.rich-heading');
    expect(heading?.getAttribute('data-level')).toBe('1');
    expect(heading?.getAttribute('data-align')).toBe('center');
    expect(container.querySelector('p')?.getAttribute('data-align')).toBe('right');
  });

  it('never turns text into markup, and skips what it does not know', () => {
    const hostile = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
    const { container } = render(
      <RichText document={doc(paragraph(text(hostile, 'bold')), { type: 'image', attrs: { src: 'https://example.com/x.png' } }, { type: 'blockquote', content: [paragraph(text('dentro'))] })} />,
    );
    expect(container.querySelector('img, script')).toBeNull();
    expect(container.querySelector('strong')?.textContent).toBe(hostile);
    expect(container.textContent).toContain('dentro');
  });
});

describe('the dialog of a note', () => {
  const ok: NoteAnswer = { action: 'create', ok: true };
  const open = (initial: RichDocument | null = null, onSave = vi.fn(async () => ok)) => {
    render(<NoteDialog mode="create" initial={initial} onSave={onSave} onClose={() => {}} />);
    return { onSave };
  };
  const editor = () => screen.findByRole('textbox', { name: es.notes.dialog.field });
  const saved = (onSave: ReturnType<typeof vi.fn>) => readDocument((onSave.mock.calls[0] as unknown[])[0], 'note');

  it('puts the focus in the writing area, which has a name, and gives the formatting buttons names', async () => {
    open();
    const area = await editor();
    await waitFor(() => expect(document.activeElement).toBe(area));
    const toolbar = screen.getByRole('toolbar', { name: es.rich.toolbar });
    for (const { name } of [es.rich.bold, es.rich.italic, es.rich.underline, es.rich.strike, es.rich.lineBreak, es.rich.bulletList, es.rich.orderedList]) {
      expect(toolbar.querySelector(`button[aria-label="${name}"]`)).not.toBeNull();
    }
    expect(screen.queryByRole('button', { name: es.rich.sizes.large.name })).toBeNull();
    expect(screen.queryByRole('button', { name: es.rich.align.center.name })).toBeNull();
  });

  it('formats with the buttons and says which are on', async () => {
    const { onSave } = open();
    const user = userEvent.setup();
    await user.click(await editor());
    const bold = screen.getByRole('button', { name: es.rich.bold.name });
    expect(bold.getAttribute('aria-pressed')).toBe('false');
    await user.click(bold);
    expect(bold.getAttribute('aria-pressed')).toBe('true');
    await user.keyboard('fuerte');
    await user.click(bold);
    await user.click(screen.getByRole('button', { name: es.rich.italic.name }));
    await user.keyboard(' suave');
    await user.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(saved(onSave)).toEqual(doc(paragraph(text('fuerte', 'bold'), text(' suave', 'italic'))));
  });

  it('formats with the keyboard shortcuts', async () => {
    const { onSave } = open();
    const user = userEvent.setup();
    await user.click(await editor());
    await user.keyboard('{Control>}b{/Control}a{Control>}b{/Control}{Control>}i{/Control}b{Control>}i{/Control}{Control>}u{/Control}c{Control>}u{/Control}');
    await user.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(saved(onSave)).toEqual(doc(paragraph(text('a', 'bold'), text('b', 'italic'), text('c', 'underline'))));
  });

  it('turns Markdown typed in the text into formatting, and starts a list from a dash', async () => {
    const { onSave } = open();
    const user = userEvent.setup();
    await user.click(await editor());
    await user.keyboard('**negrita** y ~~tachado~~ ');
    await user.keyboard('{Enter}- uno{Enter}dos');
    await user.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    const content = saved(onSave)!;
    const first = content.content[0]!;
    expect(first.content).toEqual(expect.arrayContaining([text('negrita', 'bold'), text('tachado', 'strike')]));
    expect(content.content[1]).toMatchObject({ type: 'bulletList' });
    expect(documentText(content)).toBe('negrita y tachado uno dos');
  });

  it('loads a note that was written before the formatting existed, and a formatted one, and keeps their text', async () => {
    const formatted = doc(paragraph(text('hola ', 'bold'), text('mundo')), { type: 'orderedList', content: [{ type: 'listItem', content: [paragraph(text('uno'))] }] });
    const { onSave } = open(formatted);
    await editor();
    await userEvent.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(saved(onSave)).toEqual(formatted);
    cleanup();
    const plain = open(textDocument('un post-it de antes'));
    await editor();
    await userEvent.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    await waitFor(() => expect(plain.onSave).toHaveBeenCalledOnce());
    expect(saved(plain.onSave)).toEqual(textDocument('un post-it de antes'));
  });

  it('counts the plain text and stops typing at the limit', async () => {
    open();
    const user = userEvent.setup();
    await user.click(await editor());
    await user.keyboard('x'.repeat(NOTE_TEXT_MAX + 5));
    expect(await screen.findByText(es.rich.length(NOTE_TEXT_MAX, NOTE_TEXT_MAX))).toBeTruthy();
  });

  it('asks for something to read before it saves', async () => {
    const { onSave } = open();
    await editor();
    await userEvent.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    expect((await screen.findByRole('alert')).textContent).toBe(es.notes.problems.noText);
    expect(onSave).not.toHaveBeenCalled();
  });
});
