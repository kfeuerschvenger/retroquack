import { describe, expect, it } from 'vitest';
import type { ArchivedBoard, ArchivedNote } from './archive.ts';
import { boardMarkdown, escapeMarkdown, type MarkdownLabels } from './markdown.ts';
import { textDocument, type Region } from './retro.ts';
import type { RichDocument, RichNode } from './richText.ts';

const LABELS: MarkdownLabels = {
  regions: { well: 'Bien', badly: 'Mal', ideas: 'Ideas', actions: 'Acciones' },
  sprint: (sprint) => `Sprint ${sprint}`,
  closedOn: (date) => `Cerrada el ${date}`,
  noNotes: 'Sin post-its.',
  stack: (count) => `Pila de ${count} parecidos`,
  owner: (name) => `Responsable: ${name}`,
  carried: (retros) => `Pasó por ${retros} retros`,
  review: { keep: 'Se mantiene', drop: 'Se descarta' },
  votes: 'Votaciones',
  voteAbout: 'Sobre',
  voteMode: { zones: 'Por zonas, pública', anonymous: 'Anónima' },
  voteAnswered: (answered, eligible) => `Votaron ${answered} de ${eligible}`,
  voteHidden: (answered) => `Votaron ${answered}. Con tan pocas personas no se muestra el reparto.`,
  image: 'Imagen',
};

const text = (value: string, ...marks: string[]): RichNode => ({ type: 'text', text: value, ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) }) }) as RichNode;
const paragraph = (...content: RichNode[]): RichNode => ({ type: 'paragraph', content });
const doc = (...content: RichNode[]): RichDocument => ({ type: 'doc', content });
const item = (...content: RichNode[]): RichNode => ({ type: 'listItem', content: [paragraph(...content)] });
const hardBreak: RichNode = { type: 'hardBreak' };

let counter = 0;
function note(region: Region, content: RichDocument, extra: Partial<ArchivedNote> = {}): ArchivedNote {
  counter += 1;
  return { id: counter.toString(16).padStart(24, '0'), region, x: 20, y: 20 + counter * 130, stackId: null, content, owner: null, carried: 0, review: null, ...extra };
}

function board(notes: ArchivedNote[], extra: Partial<ArchivedBoard> = {}): ArchivedBoard {
  return { id: '0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b', title: textDocument('Retro del sprint') as RichDocument, subtitle: null, sprint: 12, createdAt: '2026-12-07T10:00:00.000Z', closedAt: '2026-12-21T15:30:00.000Z', notes, votes: [], ...extra };
}

const render = (notes: ArchivedNote[], extra: Partial<ArchivedBoard> = {}) => boardMarkdown(board(notes, extra), LABELS);

describe('escaping', () => {
  it('writes a character that means something to Markdown after a backslash', () => {
    expect(escapeMarkdown('a*b_c`d[e]f<g>h~i|j&k\\l')).toBe('a\\*b\\_c\\`d\\[e\\]f\\<g\\>h\\~i\\|j\\&k\\\\l');
    expect(escapeMarkdown('Un texto sin nada especial: 3.5 (beta) y más.')).toBe('Un texto sin nada especial: 3.5 (beta) y más.');
  });

  it('keeps the text of a note from turning into formatting, a link, a tag or an entity', () => {
    const out = render([
      note('well', doc(paragraph(text('**no es negrita** y _tampoco_ ~~ni tachado~~'))), {}),
      note('well', doc(paragraph(text('[un enlace](https://ejemplo.com) y ![una imagen](x.png)')))),
      note('well', doc(paragraph(text('<script>alert(1)</script> &amp; <u>x</u> <https://ejemplo.com>')))),
      note('well', doc(paragraph(text('`código` y ``` tres ```')))),
      note('well', doc(paragraph(text('a | b | c')))),
    ]);
    expect(out).toContain('- \\*\\*no es negrita\\*\\* y \\_tampoco\\_ \\~\\~ni tachado\\~\\~');
    expect(out).toContain('- \\[un enlace\\](https://ejemplo.com) y !\\[una imagen\\](x.png)');
    expect(out).toContain('- \\<script\\>alert(1)\\</script\\> \\&amp; \\<u\\>x\\</u\\> \\<https://ejemplo.com\\>');
    expect(out).toContain('- \\`código\\` y \\`\\`\\` tres \\`\\`\\`');
    expect(out).toContain('- a \\| b \\| c');
    expect(out).not.toMatch(/<script>|<u>x/);
  });

  it('keeps a line from starting as a heading, a list, a quote, a rule or a table', () => {
    const out = render([
      note('well', doc(paragraph(text('# no es un título')))),
      note('well', doc(paragraph(text('- no es una lista')))),
      note('well', doc(paragraph(text('+ ni esto')))),
      note('well', doc(paragraph(text('1. ni esto'), hardBreak, text('2) ni esto otro'), hardBreak, text('> ni una cita')))),
      note('well', doc(paragraph(text('arriba'), hardBreak, text('===')))),
      note('well', doc(paragraph(text('    con sangría de código')))),
    ]);
    expect(out).toContain('- \\# no es un título');
    expect(out).toContain('- \\- no es una lista');
    expect(out).toContain('- \\+ ni esto');
    expect(out).toContain('- 1\\. ni esto\\\n  2\\) ni esto otro\\\n  \\> ni una cita');
    expect(out).toContain('- arriba\\\n  \\===');
    expect(out).toContain('- con sangría de código');
  });

  it('keeps a line of dashes or equal signs from being a rule or the underline of a heading, also after a break', () => {
    const out = render([
      note('well', doc(paragraph(text('título'), hardBreak, text('---')))),
      note('well', doc(paragraph(text('otro'), hardBreak, text('--  ')))),
      note('well', doc(paragraph(text('uno'), hardBreak, text('=====')))),
      note('well', doc(paragraph(text('-----')))),
    ]);
    expect(out).toContain('- título\\\n  \\---');
    expect(out).toContain('- otro\\\n  \\--');
    expect(out).toContain('- uno\\\n  \\=====');
    expect(out).toContain('- \\-----');
  });

  it('escapes the owner, the question, the options and the title too', () => {
    const out = render(
      [note('actions', doc(paragraph(text('Acción'))), { owner: '*Ana* [y] <Luis>', review: 'keep' })],
      {
        title: doc(paragraph(text('Retro *rara* #1'))),
        subtitle: doc(paragraph(text('_sub_'))),
        votes: [{ id: 'v', question: '¿**Sí** o [no]?', mode: 'anonymous', options: ['a|b', '_c_'], noteIds: [], totals: [2, 1], answered: 3, eligible: 5 }],
      },
    );
    expect(out.split('\n')[0]).toBe('# Retro \\*rara\\* #1');
    expect(out).toContain('\n\\_sub\\_\n');
    expect(out).toContain('> Responsable: \\*Ana\\* \\[y\\] \\<Luis\\> · Se mantiene');
    expect(out).toContain('### ¿\\*\\*Sí\\*\\* o \\[no\\]?');
    expect(out).toContain('- a\\|b: 2');
    expect(out).toContain('- \\_c\\_: 1');
  });
});

describe('formatting', () => {
  it('writes bold, italic and strikethrough as Markdown, and underline as <u>', () => {
    const out = render([
      note('well', doc(paragraph(text('negrita', 'bold'), text(' '), text('cursiva', 'italic'), text(' '), text('tachado', 'strike'), text(' '), text('subrayado', 'underline')))),
      note('well', doc(paragraph(text('todo junto', 'bold', 'italic', 'strike', 'underline')))),
    ]);
    expect(out).toContain('- **negrita** *cursiva* ~~tachado~~ <u>subrayado</u>');
    expect(out).toContain('- **' + '*' + '~~<u>todo junto</u>~~' + '*' + '**');
  });

  it('keeps the spaces of a marked text outside of its marks, so that the mark still applies', () => {
    const out = render([note('well', doc(paragraph(text('una ', 'bold'), text(' palabra  ', 'italic'), text('fin'))))]);
    expect(out).toContain('- **una**  *palabra*  fin');
    expect(render([note('well', doc(paragraph(text('   ', 'bold'), text('x'))))])).toContain('- x');
  });

  it('writes an underline of a text with special characters without losing them', () => {
    expect(render([note('well', doc(paragraph(text('a < b y c > d', 'underline'))))])).toContain('- <u>a \\< b y c \\> d</u>');
  });

  it('writes bulleted and numbered lists, with the first number that the list has', () => {
    const out = render([
      note('well', doc(paragraph(text('Antes')), { type: 'bulletList', content: [item(text('uno')), item(text('dos', 'bold'))] }, { type: 'orderedList', attrs: { start: 3 }, content: [item(text('tres')), item(text('cuatro'))] })),
    ]);
    expect(out).toContain('- Antes\n\n  - uno\n  - **dos**\n\n  3. tres\n  4. cuatro\n');
  });

  it('writes a line break as the backslash that CommonMark reads, and drops empty lines', () => {
    const out = render([note('well', doc(paragraph(text('primera'), hardBreak, hardBreak, text('segunda'), hardBreak)), {})]);
    expect(out).toContain('- primera\\\n  segunda\n');
  });

  it('writes an image as a link to its path with its description, and a note of only an image reads as it', () => {
    const hash = 'ab'.repeat(32);
    const withAlt = note('ideas', doc({ type: 'image', attrs: { hash, alt: 'Un pato [feliz]' } }));
    const noAlt = note('ideas', doc(paragraph(text('con texto')), { type: 'image', attrs: { hash } }));
    const out = render([withAlt, noAlt]);
    expect(out).toContain(`- ![Un pato \\[feliz\\]](/images/${hash}.webp)`);
    expect(out).toContain(`- con texto\n\n  ![Imagen](/images/${hash}.webp)`);
    const absolute = boardMarkdown(board([withAlt]), LABELS, { imageBase: 'https://retro.example.com/mi oficina' });
    expect(absolute).toContain(`![Un pato \\[feliz\\]](https://retro.example.com/mi%20oficina/images/${hash}.webp)`);
  });
});

describe('the board', () => {
  it('exports the title, the sprint, the date, every region in order and the notes that each one holds', () => {
    const out = render([note('badly', doc(paragraph(text('Una caída')))), note('well', doc(paragraph(text('Una alegría')))), note('actions', doc(paragraph(text('Una acción'))))], { subtitle: doc(paragraph(text('El sprint del pato'))) });
    expect(out).toBe(
      [
        '# Retro del sprint',
        '',
        'El sprint del pato',
        '',
        'Sprint 12 · Cerrada el 2026-12-21',
        '',
        '## Bien',
        '',
        '- Una alegría',
        '',
        '## Mal',
        '',
        '- Una caída',
        '',
        '## Ideas',
        '',
        'Sin post-its.',
        '',
        '## Acciones',
        '',
        '- Una acción',
        '',
      ].join('\n'),
    );
  });

  it('puts the notes in reading order, row by row', () => {
    const out = render([
      note('well', doc(paragraph(text('tercera'))), { x: 20, y: 300 }),
      note('well', doc(paragraph(text('segunda'))), { x: 300, y: 10 }),
      note('well', doc(paragraph(text('primera'))), { x: 20, y: 10 }),
    ]);
    expect(out.indexOf('primera')).toBeLessThan(out.indexOf('segunda'));
    expect(out.indexOf('segunda')).toBeLessThan(out.indexOf('tercera'));
  });

  it('groups a stack under one line, and keeps its notes together', () => {
    const out = render([
      note('well', doc(paragraph(text('suelta'))), { x: 400, y: 10 }),
      note('well', doc(paragraph(text('pila uno'))), { x: 20, y: 10, stackId: 's' }),
      note('well', doc(paragraph(text('pila dos'))), { x: 28, y: 18, stackId: 's' }),
      note('well', doc(paragraph(text('pila tres'))), { x: 36, y: 26, stackId: 's' }),
    ]);
    expect(out).toContain('- Pila de 3 parecidos\n  - pila uno\n  - pila dos\n  - pila tres\n- suelta\n');
  });

  it('says for an action who is responsible, how many retros it went through, and what the review decided', () => {
    const out = render([
      note('actions', doc(paragraph(text('Alertas'))), { owner: 'Ana', carried: 2, review: 'keep' }),
      note('actions', doc(paragraph(text('Sin dueño'))), { x: 300, y: 20 }),
      note('actions', doc(paragraph(text('Otra'))), { x: 20, y: 400, carried: 1, review: 'drop' }),
    ]);
    expect(out).toContain('- Alertas\n\n  > Responsable: Ana · Pasó por 2 retros · Se mantiene\n');
    expect(out).toContain('- Sin dueño\n');
    expect(out).toContain('- Otra\n\n  > Pasó por 1 retros · Se descarta\n');
  });

  it('exports the votes with their options, and does not show a split that was never kept', () => {
    const about = note('well', doc(paragraph(text('Una idea'))));
    const out = render([about], {
      votes: [
        { id: 'a', question: '¿La hacemos?', mode: 'zones', options: ['Sí', 'No'], noteIds: [about.id], totals: [4, 1], answered: 5, eligible: 6 },
        { id: 'b', question: '¿Cómo estamos?', mode: 'anonymous', options: ['Bien', 'Mal'], noteIds: [], totals: null, answered: 2, eligible: 6 },
      ],
    });
    expect(out).toContain('## Votaciones\n\n### ¿La hacemos?\n\nPor zonas, pública\n\nSobre: Una idea\n\n- Sí: 4\n- No: 1\n\nVotaron 5 de 6\n');
    expect(out).toContain('### ¿Cómo estamos?\n\nAnónima\n\nVotaron 2. Con tan pocas personas no se muestra el reparto.\n');
    expect(out).not.toContain('- Bien');
  });

  it('has no votes section when there are none, and ends with a single newline', () => {
    const out = render([]);
    expect(out).not.toContain('Votaciones');
    expect(out.endsWith('Sin post-its.\n')).toBe(true);
    expect(out.endsWith('\n\n')).toBe(false);
  });

  it('carries nothing about who wrote what: it is made from a board that has none', () => {
    const out = render([note('well', doc(paragraph(text('hola'))))]);
    expect(out).not.toMatch(/owner_?key|ownerKey|hash|autor|escrib/i);
  });
});
