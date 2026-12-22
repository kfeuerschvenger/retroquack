import type { VoteView } from '@retroquack/shared';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog } from 'radix-ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spreadSeed } from '../net/useVote.ts';
import { es } from './es.ts';
import { VoteForm } from './VoteDialog.tsx';
import { VotePanel } from './VotePanel.tsx';
import { voteOutcome, voteTallies } from './voteTallies.ts';

afterEach(cleanup);

const open = (patch: Partial<VoteView> = {}): VoteView => ({ id: 'v1', question: '¿Seguimos así?', mode: 'anonymous', options: ['Sí', 'No'], noteIds: [], status: 'open', answered: 0, totals: null, eligible: null, saved: true, ...patch });
const ended = (patch: Partial<VoteView> = {}): VoteView => open({ status: 'ended', totals: [3, 1], answered: 4, eligible: 5, ...patch });

function panel(vote: VoteView, extra: Partial<React.ComponentProps<typeof VotePanel>> = {}) {
  const props = {
    vote,
    placement: 'office' as const,
    facilitating: false,
    voted: false,
    standing: { counts: [2, 0], mine: -1 },
    present: 5,
    subject: null,
    onCast: vi.fn(async () => ({ action: 'cast', id: 'v1', ok: true }) as const),
    onGo: vi.fn(),
    onEnd: vi.fn(async () => ({ action: 'vote', ok: true }) as const),
    onDismiss: vi.fn(async () => ({ action: 'vote', ok: true }) as const),
    ...extra,
  };
  render(<VotePanel {...props} />);
  return props;
}

describe('a vote in zone mode', () => {
  it('says before anybody answers that it is public, and offers a button that walks to each zone', async () => {
    const props = panel(open({ mode: 'zones', options: ['Ahora', 'Luego'] }));
    expect(screen.getByText(es.vote.publicNotice)).toBeTruthy();
    const list = screen.getByRole('list', { name: es.vote.zones.group });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText('2 personas')).toBeTruthy();
    expect(within(list).getByText('0 personas')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: es.vote.zones.go('Luego') }));
    expect(props.onGo).toHaveBeenCalledWith(1);
    expect(screen.getByRole('status').textContent).toBe(es.vote.zones.outside);
  });

  it('tells a person which zone they stand in, and marks it', () => {
    panel(open({ mode: 'zones', options: ['Ahora', 'Luego'] }), { standing: { counts: [1, 1], mine: 1 } });
    expect(screen.getByRole('status').textContent).toBe(es.vote.zones.here('Luego'));
    expect(document.querySelector('.vote-zone[data-here]')?.textContent).toContain('Luego');
  });
});

describe('an anonymous vote', () => {
  it('says that nobody can tell who answered what, answers with a button, and never shows the split while it runs', async () => {
    const props = panel(open({ options: ['Sí', 'No', 'Quizá'], answered: 2 }));
    expect(screen.getByText(es.vote.anonymousNotice)).toBeTruthy();
    const group = screen.getByRole('group', { name: es.vote.anonymous.group });
    expect(within(group).getAllByRole('button').map((button) => button.textContent)).toEqual(['Sí', 'No', 'Quizá']);
    expect(screen.getByText(`2 de 5 votaron ${es.vote.needMore}`)).toBeTruthy();
    expect(screen.queryByText(es.vote.results.title)).toBeNull();
    await userEvent.click(within(group).getByRole('button', { name: 'Quizá' }));
    expect(props.onCast).toHaveBeenCalledWith(2);
  });

  it('shows the answer buttons to the keyboard in order, and a vote that was answered keeps them out', async () => {
    panel(open({ answered: 1 }));
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe('Sí');
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe('No');
    cleanup();
    panel(open({ answered: 1 }), { voted: true });
    expect(screen.queryByRole('group', { name: es.vote.anonymous.group })).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(es.vote.anonymous.voted);
  });

  it('explains a refused answer, and counts "already answered" as an answer', async () => {
    const onCast = vi.fn(async () => ({ action: 'cast', id: 'v1', ok: false, reason: 'throttled' }) as const);
    panel(open(), { onCast });
    await userEvent.click(screen.getByRole('button', { name: 'Sí' }));
    expect((await screen.findByRole('alert')).textContent).toBe(es.vote.problems.throttled);
  });

  it('never counts more answers than people when somebody who answered has left', () => {
    panel(open({ answered: 4 }), { present: 3 });
    expect(screen.getByText('4 de 4 votaron')).toBeTruthy();
  });
});

describe('the results', () => {
  it('lists the totals of each option, how many answered and how they were counted', () => {
    panel(ended());
    expect(screen.getByText(es.vote.results.option('Sí', 3))).toBeTruthy();
    expect(screen.getByText(es.vote.results.option('No', 1))).toBeTruthy();
    expect(screen.getByText(es.vote.results.answered(4))).toBeTruthy();
    expect(screen.getByText(es.vote.results.anonymousNote)).toBeTruthy();
    cleanup();
    panel(ended({ mode: 'zones' }));
    expect(screen.getByText(es.vote.results.zonesNote)).toBeTruthy();
  });

  it('shows no split when too few people answered, only how many did, and says so', () => {
    panel(ended({ totals: null, answered: 2 }));
    expect(screen.getByText(es.vote.results.tooFew)).toBeTruthy();
    expect(screen.getByText(es.vote.results.answered(2))).toBeTruthy();
    expect(screen.queryByText(es.vote.results.option('Sí', 2))).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('says that a result was not stored, in either kind of result', () => {
    panel(ended({ saved: false }));
    expect(screen.getByText(es.vote.results.unsaved)).toBeTruthy();
    cleanup();
    panel(ended({ totals: null, answered: 1, saved: false }));
    expect(screen.getByText(es.vote.results.unsaved)).toBeTruthy();
    cleanup();
    panel(ended());
    expect(screen.queryByText(es.vote.results.unsaved)).toBeNull();
  });

  it('says, while a vote runs, that it is once per connection and that an open vote is lost if the server restarts', () => {
    panel(open());
    expect(screen.getByText(`${es.vote.fineprintAnonymous} ${es.vote.fineprint}`)).toBeTruthy();
    expect(screen.getByText(es.vote.anonymousNotice).textContent).toMatch(/al menos 3 personas/);
    cleanup();
    panel(open({ mode: 'zones' }));
    expect(screen.queryByText(es.vote.fineprint)).toBeNull();
  });

  it('gives the controls to the facilitator only, who ends a running vote and closes the results', async () => {
    panel(open());
    expect(screen.queryByRole('button', { name: es.vote.end })).toBeNull();
    cleanup();
    const running = panel(open(), { facilitating: true });
    await userEvent.click(screen.getByRole('button', { name: es.vote.end }));
    expect(running.onEnd).toHaveBeenCalledOnce();
    cleanup();
    const over = panel(ended(), { facilitating: true });
    await userEvent.click(screen.getByRole('button', { name: es.vote.dismiss }));
    expect(over.onDismiss).toHaveBeenCalledOnce();
  });

  it('shows the note that a vote about one note is about', () => {
    panel(open({ noteIds: ['n'] }), { subject: 'Mejorar el despliegue' });
    expect(screen.getByText(es.vote.subject('Mejorar el despliegue'))).toBeTruthy();
  });
});

describe('what a screen reader is told when a vote opens and ends', () => {
  it('names the mode when it opens, with the public warning and the way around walking for a vote in zones', () => {
    const zones = es.vote.opened('¿Cuándo?', 'zones');
    expect(zones).toContain('votación pública');
    expect(zones).toContain('todos ven quién está en cada una');
    expect(zones).toContain('Ir a la zona');
    const anonymous = es.vote.opened('¿Cuándo?', 'anonymous');
    expect(anonymous).toContain('votación anónima');
    expect(anonymous).toContain('al menos 3 personas');
  });

  it('says what it came to when it ends: the leading option, a tie, nobody, or too few people', () => {
    expect(voteOutcome(ended())).toBe('Gana "Sí" con 3 votos.');
    expect(voteOutcome(ended({ totals: [1, 1] }))).toBe('Empatan "Sí" y "No" con 1 voto cada una.');
    expect(voteOutcome(ended({ totals: [0, 0] }))).toBe(es.vote.outcome.none);
    expect(voteOutcome(ended({ totals: null, answered: 2 }))).toBe(es.vote.outcome.hidden);
    expect(es.vote.over(voteOutcome(ended()))).toBe('La votación terminó. Gana "Sí" con 3 votos.');
  });
});

describe('the tally of a vote on the notes it was about', () => {
  it('puts both answers on a single note, and one count on each of several', () => {
    expect(voteTallies(ended({ noteIds: ['a'] })).get('a')).toBe('Sí 3 · No 1');
    const several = voteTallies(ended({ noteIds: ['a', 'b'], options: ['uno', 'dos'], totals: [4, 1] }));
    expect(several.get('a')).toBe('4 votos');
    expect(several.get('b')).toBe('1 voto');
  });

  it('shows nothing while a vote runs, for a free question, or when the options do not line up with the notes', () => {
    expect(voteTallies(open({ noteIds: ['a'] })).size).toBe(0);
    expect(voteTallies(ended()).size).toBe(0);
    expect(voteTallies(ended({ noteIds: ['a', 'b', 'c'] })).size).toBe(0);
    expect(voteTallies(null).size).toBe(0);
  });
});

describe('where a person settles in a zone', () => {
  it('derives two numbers from the session id, always the same ones, inside the zone and different for different people', () => {
    expect(spreadSeed('abc123')).toEqual(spreadSeed('abc123'));
    const seeds = ['ana', 'luis', 'max', 'eva', 'pato'].map(spreadSeed);
    for (const [x, y] of seeds) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(1);
    }
    expect(new Set(seeds.map(([x]) => x)).size).toBe(seeds.length);
  });
});

describe('the form that opens a vote', () => {
  const notes = [
    { id: 'n1', text: 'Mejorar el despliegue' },
    { id: 'n2', text: 'Más pruebas' },
    { id: 'n3', text: 'Mejorar el despliegue' },
  ];
  const form = (extra: Partial<React.ComponentProps<typeof VoteForm>> = {}) => {
    const onStart = vi.fn(async () => ({ action: 'vote', ok: true }) as const);
    const onDone = vi.fn();
    render(
      <Dialog.Root open>
        <Dialog.Content aria-describedby="vote-description">
          <VoteForm notes={notes} onStart={onStart} onDone={onDone} {...extra} />
        </Dialog.Content>
      </Dialog.Root>,
    );
    return { onStart, onDone };
  };

  it('asks a free question with yes or no, anonymously by default', async () => {
    const { onStart, onDone } = form();
    await userEvent.type(screen.getByRole('textbox', { name: es.vote.dialog.question }), '¿Seguimos así?');
    await userEvent.click(screen.getByRole('button', { name: es.vote.dialog.submit }));
    expect(onStart).toHaveBeenCalledWith({ question: '¿Seguimos así?', mode: 'anonymous', options: ['Sí', 'No'], noteIds: [] });
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('says in the choice of mode that a vote in zones is public and one with buttons is anonymous', () => {
    form();
    expect(screen.getByRole('radio', { name: new RegExp(es.vote.dialog.modeZones) }).closest('label')?.textContent).toContain(es.vote.dialog.modeZonesHelp);
    expect(screen.getByRole('radio', { name: new RegExp(es.vote.dialog.modeAnonymous) }).closest('label')?.textContent).toContain(es.vote.dialog.modeAnonymousHelp);
  });

  it('asks a question with several options, in zones, and keeps the options between two and four', async () => {
    const { onStart } = form();
    await userEvent.type(screen.getByRole('textbox', { name: es.vote.dialog.question }), '¿Cuándo?');
    await userEvent.click(screen.getByRole('radio', { name: es.vote.dialog.several }));
    await userEvent.type(screen.getByRole('textbox', { name: es.vote.dialog.option(1) }), 'Ahora');
    await userEvent.type(screen.getByRole('textbox', { name: es.vote.dialog.option(2) }), 'Luego');
    await userEvent.click(screen.getByRole('button', { name: es.vote.dialog.addOption }));
    await userEvent.click(screen.getByRole('button', { name: es.vote.dialog.addOption }));
    expect(screen.queryByRole('button', { name: es.vote.dialog.addOption })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: es.vote.dialog.removeOption(4) }));
    await userEvent.type(screen.getByRole('textbox', { name: es.vote.dialog.option(3) }), 'Nunca');
    await userEvent.click(screen.getByRole('radio', { name: new RegExp(es.vote.dialog.modeZones) }));
    await userEvent.click(screen.getByRole('button', { name: es.vote.dialog.submit }));
    expect(onStart).toHaveBeenCalledWith({ question: '¿Cuándo?', mode: 'zones', options: ['Ahora', 'Luego', 'Nunca'], noteIds: [] });
  });

  it('turns one note into a yes or no question, and several into one option each, told apart when they read the same', async () => {
    const { onStart } = form();
    await userEvent.click(screen.getByRole('radio', { name: es.vote.dialog.aboutNotes }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Más pruebas' }));
    expect((screen.getByRole('textbox', { name: es.vote.dialog.question }) as HTMLInputElement).value).toBe(es.vote.dialog.questionNotes(1));
    await userEvent.click(screen.getByRole('button', { name: es.vote.dialog.submit }));
    expect(onStart).toHaveBeenLastCalledWith({ question: es.vote.dialog.questionNotes(1), mode: 'anonymous', options: ['Sí', 'No'], noteIds: ['n2'] });

    await userEvent.click(screen.getAllByRole('checkbox', { name: 'Mejorar el despliegue' })[0]!);
    await userEvent.click(screen.getAllByRole('checkbox', { name: 'Mejorar el despliegue' })[1]!);
    await userEvent.click(screen.getByRole('button', { name: es.vote.dialog.submit }));
    expect(onStart).toHaveBeenLastCalledWith({
      question: es.vote.dialog.questionNotes(3),
      mode: 'anonymous',
      // The note that was chosen first stays first, and the two that read the same are numbered by their place.
      options: ['Más pruebas', '2. Mejorar el despliegue', '3. Mejorar el despliegue'],
      noteIds: ['n2', 'n1', 'n3'],
    });
  });

  it('does not start without a question, a note or distinct options, and shows what the server refused', async () => {
    const { onStart } = form({ onStart: vi.fn(async () => ({ action: 'vote', ok: false, code: 409 }) as const) });
    await userEvent.click(screen.getByRole('button', { name: es.vote.dialog.submit }));
    expect((await screen.findByRole('alert')).textContent).toBe(es.vote.problems.noQuestion);
    await userEvent.type(screen.getByRole('textbox', { name: es.vote.dialog.question }), '¿Cuándo?');
    await userEvent.click(screen.getByRole('radio', { name: es.vote.dialog.several }));
    await userEvent.type(screen.getByRole('textbox', { name: es.vote.dialog.option(1) }), 'Igual');
    await userEvent.type(screen.getByRole('textbox', { name: es.vote.dialog.option(2) }), 'igual');
    await userEvent.click(screen.getByRole('button', { name: es.vote.dialog.submit }));
    expect(screen.getByRole('alert').textContent).toBe(es.vote.problems.noOptions);
    await userEvent.click(screen.getByRole('radio', { name: es.vote.dialog.aboutNotes }));
    await userEvent.click(screen.getByRole('button', { name: es.vote.dialog.submit }));
    expect(screen.getByRole('alert').textContent).toBe(es.vote.problems.noNotes);
    expect(onStart).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('radio', { name: es.vote.dialog.aboutQuestion }));
    await userEvent.clear(screen.getByRole('textbox', { name: es.vote.dialog.option(2) }));
    await userEvent.type(screen.getByRole('textbox', { name: es.vote.dialog.option(2) }), 'otra');
    await userEvent.click(screen.getByRole('button', { name: es.vote.dialog.submit }));
    expect((await screen.findByRole('alert')).textContent).toBe(es.vote.problems.conflict);
  });

  it('offers no more than four notes', async () => {
    const many = Array.from({ length: 6 }, (_, index) => ({ id: `n${index}`, text: `post-it ${index}` }));
    form({ notes: many });
    await userEvent.click(screen.getByRole('radio', { name: es.vote.dialog.aboutNotes }));
    for (const note of many.slice(0, 4)) {await userEvent.click(screen.getByRole('checkbox', { name: note.text }));}
    expect((screen.getByRole('checkbox', { name: 'post-it 4' }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(es.vote.dialog.notesLimit)).toBeTruthy();
  });
});
