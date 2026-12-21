import { FEEDBACK_NAME_MAX, FEEDBACK_TEXT_MAX, type FeedbackAnswer, type FeedbackItem, type FeedbackPage, type FeedbackRequest } from '@retroquack/shared';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OBJECT_IDS, OfficeBridge } from '../bridge/officeBridge.ts';
import { es } from './es.ts';
import { FeedbackBox } from './FeedbackBox.tsx';
import { feedbackProblem } from './feedbackProblem.ts';
import { ObjectLabel } from './ObjectLabel.tsx';

afterEach(cleanup);

const box = { x: 500, y: 40, width: 28, height: 44 };
const item = (id: number, patch: Partial<FeedbackItem> = {}): FeedbackItem => ({ id, text: `Opinión ${id}`, name: null, version: '0.13.0', createdAt: '2026-12-21T10:30:00.000Z', ...patch });
const page = (opinions: FeedbackItem[], more = false, before: number | null = null): FeedbackPage => ({ ok: true, before, opinions, more });
const sentAnswer = (opinion: FeedbackItem): FeedbackAnswer => ({ action: 'send', ok: true, opinion });

interface Options {
  answer?: FeedbackAnswer;
  pages?: FeedbackPage[];
}

function setup({ answer = sentAnswer(item(99, { text: 'Me gusta el pato.', name: 'Ana' })), pages = [page([])] }: Options = {}) {
  const onSend = vi.fn<(request: FeedbackRequest) => Promise<FeedbackAnswer>>(async () => answer);
  const queue = [...pages];
  const onLoad = vi.fn<(before: number | null) => Promise<FeedbackPage>>(async () => queue.shift() ?? page([]));
  const onClose = vi.fn();
  render(<FeedbackBox open box={box} onSend={onSend} onLoad={onLoad} onClose={onClose} onFiled={() => {}} />);
  return { onSend, onLoad, onClose, user: userEvent.setup() };
}

const list = () => screen.getByRole('region', { name: es.feedback.list.title });

describe('the suggestion box in the office', () => {
  it('is one of the objects that open a window', () => {
    expect(OBJECT_IDS).toContain('feedback');
  });

  it('has a label that opens it, for the pointer and for the keyboard', async () => {
    const bridge = new OfficeBridge();
    bridge.update({ objects: { feedback: box }, highlight: { id: 'feedback', by: 'key' } });
    const opened = vi.fn();
    bridge.on('open', opened);
    render(<ObjectLabel bridge={bridge} id="feedback" />);
    expect(screen.getByText(es.objects.feedback.name)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: new RegExp(es.objects.feedback.action) }));
    expect(opened).toHaveBeenCalledWith('feedback');
  });
});

describe('feedbackProblem', () => {
  it('accepts an opinion with or without a name, and hands over what the server will keep', () => {
    expect(feedbackProblem('  Hola  ', ' Ana ')).toEqual({ request: { text: 'Hola', name: 'Ana' }, problem: null });
    expect(feedbackProblem('Hola', '').problem).toBeNull();
  });

  it('asks for a text first, and for a name that can be read', () => {
    expect(feedbackProblem('   ', 'Ana').problem).toBe('noText');
    expect(feedbackProblem('', '').problem).toBe('noText');
    expect(feedbackProblem('Hola', '\u3164').problem).toBe('badName');
    expect(feedbackProblem('a'.repeat(FEEDBACK_TEXT_MAX + 1), '').problem).toBe('noText');
  });
});

describe('FeedbackBox', () => {
  it('says that everybody in the office reads the opinions and sees the name, and that the name is optional', async () => {
    setup();
    expect(await screen.findByText(es.feedback.list.empty)).toBeTruthy();
    expect(screen.getByRole('dialog', { name: es.feedback.title })).toBeTruthy();
    expect(screen.getByText(es.feedback.intro).textContent).toContain('toda la oficina');
    expect(screen.getByLabelText(es.feedback.name)).toBeTruthy();
    expect(screen.getByText(es.feedback.nameHelp).textContent).toContain('se muestra junto a tu opinión');
    expect(document.body.textContent).not.toMatch(/no llega al equipo|solo la lee/);
    expect(screen.getByLabelText<HTMLTextAreaElement>(es.feedback.text).maxLength).toBe(FEEDBACK_TEXT_MAX);
    expect(screen.getByLabelText<HTMLInputElement>(es.feedback.name).maxLength).toBe(FEEDBACK_NAME_MAX);
  });

  it('lists the opinions of everybody as the server sent them, the newest first, signed or not', async () => {
    const { onLoad } = setup({ pages: [page([item(3, { name: 'Ana' }), item(2), item(1, { name: 'Luis', version: '0.12.0' })])] });
    const entries = await within(list()).findAllByRole('listitem');
    expect(onLoad).toHaveBeenCalledWith(null);
    expect(entries.map((entry) => entry.querySelector('strong')?.textContent)).toEqual(['Ana', es.feedback.list.anonymous, 'Luis']);
    expect(entries[0]!.textContent).toContain('Opinión 3');
    expect(entries[2]!.textContent).toContain(es.feedback.list.version('0.12.0'));
    expect(within(list()).queryByRole('button', { name: es.feedback.list.more })).toBeNull();
  });

  it('shows the text as plain text: its markup stays visible, its links are not made and its line breaks are kept', async () => {
    setup({ pages: [page([item(1, { text: '<b>fuerte</b> mira https://ejemplo.org\nsegunda línea' })])] });
    const text = (await within(list()).findByText(/fuerte/)) as HTMLElement;
    expect(text.textContent).toBe('<b>fuerte</b> mira https://ejemplo.org\nsegunda línea');
    expect(text.querySelector('a, b')).toBeNull();
    expect(list().querySelector('a')).toBeNull();
    // The stylesheet is not loaded here: this is the class that keeps the line breaks.
    expect(text.className).toBe('feedback-item-text');
  });

  it('asks for the next page, older than the oldest on screen, when told that there are more', async () => {
    const { onLoad, user } = setup({ pages: [page([item(5), item(4)], true), page([item(3), item(2)], false, 4)] });
    await within(list()).findByText('Opinión 4');
    await user.click(within(list()).getByRole('button', { name: es.feedback.list.more }));
    expect(onLoad).toHaveBeenLastCalledWith(4);
    expect(await within(list()).findByText('Opinión 2')).toBeTruthy();
    expect(within(list()).getAllByRole('listitem').map((entry) => entry.textContent?.match(/Opinión \d/)?.[0])).toEqual(['Opinión 5', 'Opinión 4', 'Opinión 3', 'Opinión 2']);
    expect(within(list()).queryByRole('button', { name: es.feedback.list.more })).toBeNull();
  });

  it('keeps the focus inside the window while a page loads: the button stays and is disabled, and the focus moves to the first new opinion', async () => {
    let release: (value: FeedbackPage) => void = () => {};
    const onLoad = vi.fn<(before: number | null) => Promise<FeedbackPage>>().mockResolvedValueOnce(page([item(5), item(4)], true)).mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    render(<FeedbackBox open box={box} onSend={vi.fn()} onLoad={onLoad} onClose={() => {}} onFiled={() => {}} />);
    const user = userEvent.setup();
    const more = await within(list()).findByRole('button', { name: es.feedback.list.more });
    await user.click(more);
    const loading = await within(list()).findByRole('status');
    expect(loading.textContent).toBe(es.feedback.list.loading);
    // The same button is still there, announced as unavailable, and the focus has not left the window.
    expect(within(list()).getByRole('button', { name: es.feedback.list.more })).toBe(more);
    expect(more.getAttribute('aria-disabled')).toBe('true');
    await user.click(more);
    expect(onLoad).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    release(page([item(3), item(2)], false, 4));
    const first = (await within(list()).findByText('Opinión 3')).closest('li')!;
    await waitFor(() => expect(document.activeElement).toBe(first));
    expect(first.getAttribute('tabindex')).toBe('-1');
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });

  it('says why a page did not load, and tries again from the same place', async () => {
    const { onLoad, user } = setup({ pages: [{ ok: false, before: null, reason: 'throttled' }, page([item(1)])] });
    expect((await within(list()).findByRole('alert')).textContent).toBe(es.feedback.list.problems.throttled);
    await user.click(within(list()).getByRole('button', { name: es.feedback.list.retry }));
    expect(onLoad).toHaveBeenLastCalledWith(null);
    expect(await within(list()).findByText('Opinión 1')).toBeTruthy();
    expect(within(list()).queryByRole('alert')).toBeNull();
  });

  it('does not send an empty opinion, and tells which field is wrong', async () => {
    const { onSend, user } = setup();
    await user.click(screen.getByRole('button', { name: es.feedback.send }));
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(es.feedback.problems.noText);
    expect(screen.getByLabelText(es.feedback.text).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText(es.feedback.text).getAttribute('aria-describedby')).toContain('feedback-problem');
  });

  it('sends the text and the name, and puts the opinion at the top of the list, marked as just sent', async () => {
    const { onSend, user } = setup({ pages: [page([item(2), item(1)])] });
    await within(list()).findByText('Opinión 2');
    await user.type(screen.getByLabelText(es.feedback.text), 'Me gusta el pato.');
    await user.type(screen.getByLabelText(es.feedback.name), 'Ana');
    await user.click(screen.getByRole('button', { name: es.feedback.send }));
    expect(onSend).toHaveBeenCalledWith({ text: 'Me gusta el pato.', name: 'Ana' });
    const entries = await within(list()).findAllByRole('listitem');
    expect(entries[0]!.textContent).toContain('Me gusta el pato.');
    expect(entries[0]!.hasAttribute('data-fresh')).toBe(true);
    expect(entries[0]!.textContent).toContain(es.feedback.list.fresh);
    expect(entries.slice(1).some((entry) => entry.hasAttribute('data-fresh'))).toBe(false);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe(es.feedback.sent);
    await waitFor(() => expect(document.activeElement).toBe(status));
    expect((screen.getByLabelText(es.feedback.text) as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText(es.feedback.name) as HTMLInputElement).value).toBe('');
  });

  it('keeps one copy of an opinion that arrives both from sending it and from the first page', async () => {
    let release: (value: FeedbackPage) => void = () => {};
    const onLoad = vi.fn<(before: number | null) => Promise<FeedbackPage>>(() => new Promise((resolve) => (release = resolve)));
    const onSend = vi.fn(async () => sentAnswer(item(7, { text: 'Rápida.' })));
    render(<FeedbackBox open box={box} onSend={onSend} onLoad={onLoad} onClose={() => {}} onFiled={() => {}} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(es.feedback.text), 'Rápida.');
    await user.click(screen.getByRole('button', { name: es.feedback.send }));
    await within(list()).findByText('Rápida.');
    release(page([item(7, { text: 'Rápida.' }), item(6)]));
    await within(list()).findByText('Opinión 6');
    expect(within(list()).getAllByRole('listitem').map((entry) => entry.textContent?.match(/Rápida\.|Opinión 6/)?.[0])).toEqual(['Rápida.', 'Opinión 6']);
  });

  it('keeps what was typed and shows why when the server refuses', async () => {
    const { user } = setup({ answer: { action: 'send', ok: false, reason: 'throttled' } });
    await user.type(screen.getByLabelText(es.feedback.text), 'Todavía no.');
    await user.click(screen.getByRole('button', { name: es.feedback.send }));
    expect((await screen.findByRole('alert')).textContent).toBe(es.feedback.problems.throttled);
    expect((screen.getByLabelText(es.feedback.text) as HTMLTextAreaElement).value).toBe('Todavía no.');
  });

  it('closes from its tab and on Escape', async () => {
    const { onClose, user } = setup();
    await user.click(screen.getByRole('button', { name: es.feedback.close }));
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
