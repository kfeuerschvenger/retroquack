/**
 * Fills the open retro of a running office with invented content, over the same protocol that a browser uses: a facilitator who takes the role with its key, and a few bots who write, vote and walk. Everything it writes is in Spanish and invented, with no name of any real team or company.
 */
import { MOVE_INTERVAL_MS, NOTE_SIZE, PHASE, documentText, imageStoredSchema, isImageHash, readVote, textDocument, TICKET_HEADER, zoneAt, zoneSpot } from '@retroquack/shared';
import type { ArchivedBoardAnswer, ArchiveList, Phase, Region, RichDocument, RichNode, ShownNote, TextMark, VoteView } from '@retroquack/shared';
import sharp from 'sharp';
import { claimFacilitator, httpBase, NOTE_ID_BYTES, NOTE_KEY_BYTES, randomHex, readBoard, sequentially, Session, sleep, ToolError, until, writtenNotes } from './office.ts';
import { Walker } from './walker.ts';

export const SEED_STAGES = [PHASE.writing, PHASE.reveal, PHASE.discussion, PHASE.closing, 'archive'] as const;
export type SeedStage = (typeof SEED_STAGES)[number];

export interface SeedOptions {
  url: string;
  teamKey: string;
  facilitatorKey: string;
  /** The last stage that the seed reaches. `closing` leaves the retro in its last phase with every action decided, and `archive` closes it. */
  through?: SeedStage;
  /** Seed a board that already has notes. */
  force?: boolean;
  /** How many bots write and vote. An anonymous vote shows its split only with at least three answers. */
  bots?: number;
  log?: (line: string) => void;
  /** Stops the run early. */
  signal?: AbortSignal;
}

export interface SeedSummary {
  retroId: string;
  title: string;
  sprint: number;
  stage: SeedStage;
  notes: Record<Region, number>;
  images: number;
  stacks: number[];
  votes: { question: string; mode: string; options: string[]; totals: number[] | null; answered: number; eligible: number | null }[];
  actions: { text: string; owner: string | null; review: string | null; carried: number }[];
  archived: boolean;
}

const BOT_NAMES = ['Cuaqui', 'Plumita', 'Charco', 'Nadador', 'Laguna', 'Pico', 'Ala', 'Migas', 'Cañita', 'Onda', 'Junco', 'Espuma', 'Orilla', 'Nenúfar', 'Remo', 'Brisa', 'Ribera', 'Trigo', 'Musgo', 'Bruma'];
export const MIN_BOTS = 3;
export const MAX_BOTS = 20;

/** The gap that each bot leaves between two notes, which is longer than what the room asks of a person. */
const CREATE_GAP_MS = 350;
const EDIT_GAP_MS = 320;
const MOVE_GAP_MS = 150;
/** How long the seed lets the room settle before it asks the filing cabinet about a closed retro. */
const ARCHIVE_SETTLE_MS = 150;
/** The bots that write and vote when the run does not say. */
const DEFAULT_BOTS = 5;
/** Every third bot answers the anonymous vote with the second option. */
const DISSENTING_BOT_EVERY = 3;
/** How long the bots have to reach the zones of the vote by position. */
const ZONE_WAIT_MS = 30_000;
/** An action that earlier retros handed on is dropped once it has been carried this many times. */
const CARRIED_LIMIT = 2;
const HTTP_NOT_FOUND = 404;
/** The notes of a region sit on a grid with this many columns, and this gap between cells. */
const GRID_COLUMNS = 3;
const GRID_GAP = 16;

/** Text with marks, and the blocks that a note is made of. */
const text = (value: string, ...marks: TextMark[]): RichNode => ({ type: 'text', text: value, ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) }) });
const paragraph = (...content: RichNode[]): RichNode => ({ type: 'paragraph', content });
const document = (...content: RichNode[]): RichDocument => ({ type: 'doc', content });
const items = (list: readonly string[]): RichNode[] => list.map((item) => ({ type: 'listItem', content: [paragraph(text(item))] }));
const bullets = (...list: string[]): RichNode => ({ type: 'bulletList', content: items(list) });
const numbered = (...list: string[]): RichNode => ({ type: 'orderedList', content: items(list) });
const lineBreak: RichNode = { type: 'hardBreak' };
const plain = (value: string): RichDocument => document(paragraph(text(value)));

type ImageName = 'estanque' | 'cola';
type Hashes = Record<ImageName, string>;

interface Draft {
  label: string;
  region: Region;
  content: RichDocument | ((hashes: Hashes) => RichDocument);
}

const NOISY_ALERTS = 'alertas-ruido';
const FRIDAY_ALERTS = 'viernes-alertas';

const imageNote = (hash: string, alt: string, caption: string): RichDocument => document({ type: 'image', attrs: { hash, alt } }, paragraph(text(caption)));

/** The notes of private writing: what went well, what went badly and ideas. They cover every kind of formatting that a note may hold, and two images. */
const WRITING: readonly Draft[] = [
  { label: 'demos', region: 'well', content: document(paragraph(text('Las demos de los viernes', 'bold'), text(' salieron fluidas'))) },
  { label: 'clima', region: 'well', content: document(paragraph(text('Muy buen '), text('clima', 'italic'), text(' en el equipo \u{1F986}'))) },
  { label: 'revision-rapida', region: 'well', content: plain('Las revisiones de código se resuelven rápido') },
  { label: 'revision-un-dia', region: 'well', content: plain('Casi todas las revisiones se cierran en menos de un día') },
  { label: 'practicas', region: 'well', content: document(paragraph(text('Prácticas que funcionaron:')), bullets('Pares rotativos', 'Documentación al día', 'Demos cortas')) },
  { label: 'estanque', region: 'well', content: ({ estanque }) => imageNote(estanque, 'Un pato amarillo en un estanque azul, dibujado con formas simples', 'Así se sintió la guardia de esta semana') },
  { label: 'build', region: 'well', content: document(paragraph(text('Bajamos el tiempo de '), text('build', 'bold'), text(' de 12 a 7 minutos'))) },
  { label: 'backlog', region: 'well', content: document(paragraph(text('Cerramos '), text('el backlog viejo', 'strike'), text(' las tareas atrasadas'))) },

  { label: 'reuniones-sin-agenda', region: 'badly', content: plain('Demasiadas reuniones sin agenda') },
  { label: NOISY_ALERTS, region: 'badly', content: plain('Las alertas de la madrugada hacen demasiado ruido') },
  { label: 'alertas-sin-dueno', region: 'badly', content: plain('Hay alertas que nadie sabe a quién pertenecen') },
  { label: 'alertas-guardia', region: 'badly', content: plain('La guardia se despierta por alertas que no importan') },
  { label: 'despliegues', region: 'badly', content: document(paragraph(text('Los despliegues del jueves se '), text('atrasaron', 'underline'), text(' dos veces'))) },
  { label: 'tests', region: 'badly', content: document(paragraph(text('Tests inestables en la integración continua', 'italic'))) },
  { label: 'cola', region: 'badly', content: ({ cola }) => imageNote(cola, 'Gráfico de barras inventado con la cola de tickets de soporte de cada día', 'La cola de soporte creció a mitad de semana') },
  { label: 'onboarding-lento', region: 'badly', content: document(paragraph(text('Onboarding lento', 'bold'), lineBreak, text('no hay una guía actualizada'))) },
  { label: 'prioridades', region: 'badly', content: plain('Cambios de prioridad a mitad del sprint') },

  { label: 'mob', region: 'ideas', content: document(paragraph(text('Probar '), text('mob programming', 'bold'), text(' una vez por semana'))) },
  { label: 'agenda', region: 'ideas', content: document(paragraph(text('Agenda obligatoria en cada reunión', 'underline'))) },
  { label: FRIDAY_ALERTS, region: 'ideas', content: plain('Revisar las alertas todos los viernes') },
  { label: 'apagar-alertas', region: 'ideas', content: plain('Apagar las alertas que nadie atiende') },
  { label: 'guia', region: 'ideas', content: document(paragraph(text('Una guía de onboarding viva, con un dueño por sección'))) },
  { label: 'alertas-pasos', region: 'ideas', content: document(paragraph(text('Para ordenar las alertas:')), numbered('Definir un dueño', 'Medir el ruido', 'Apagar lo que no sirve')) },
  { label: 'congelar', region: 'ideas', content: plain('Congelar las prioridades dos días antes del sprint') },
  { label: 'rotar', region: 'ideas', content: plain('Rotar quién facilita la retro') },
];

/** Notes that are the same idea in other words, which the facilitator drops onto each other once they are turned over. The first note of each group is the one that the others land on. */
const STACKS: readonly (readonly string[])[] = [
  [NOISY_ALERTS, 'alertas-sin-dueno', 'alertas-guardia'],
  ['revision-rapida', 'revision-un-dia'],
  [FRIDAY_ALERTS, 'apagar-alertas'],
];

/** The actions of the discussion, with who answers for each. The last one has no owner yet. */
const ACTIONS: readonly { label: string; content: RichDocument; owner: string | null }[] = [
  { label: 'accion-alertas', content: document(paragraph(text('Revisar las alertas y apagar las que nadie atiende', 'bold'))), owner: 'Cuaqui' },
  { label: 'accion-guia', content: plain('Escribir la guía de onboarding del equipo'), owner: 'Plumita y Charco' },
  { label: 'accion-mob', content: plain('Agendar la primera sesión de mob programming'), owner: 'Nadador' },
  { label: 'accion-agenda', content: document(paragraph(text('Pedir agenda en cada invitación a una reunión'))), owner: 'Laguna' },
  { label: 'accion-tests', content: plain('Medir cuántos tests fallan sin motivo cada semana'), owner: null },
];

/** How many of the actions that this seed writes the closing review keeps. The rest are dropped, so that both decisions show up in the archive. */
const ACTIONS_KEPT = 3;

const pondSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">
<rect width="320" height="200" fill="#bfe3f5"/>
<circle cx="260" cy="40" r="22" fill="#ffd966"/>
<rect y="120" width="320" height="80" fill="#4f9fd1"/>
<ellipse cx="130" cy="130" rx="46" ry="26" fill="#f4c542"/>
<circle cx="168" cy="106" r="18" fill="#f4c542"/>
<polygon points="184,106 204,112 184,118" fill="#e8853b"/>
<circle cx="172" cy="102" r="3" fill="#222222"/>
<path d="M60 160 q20 -10 40 0 t40 0 t40 0 t40 0" stroke="#ffffff" stroke-width="3" fill="none"/>
</svg>`;

const queueSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">
<rect width="320" height="200" fill="#f7f1e3"/>
<line x1="30" y1="170" x2="300" y2="170" stroke="#444444" stroke-width="3"/>
<rect x="45" y="130" width="38" height="40" fill="#6c8ebf"/>
<rect x="95" y="105" width="38" height="65" fill="#6c8ebf"/>
<rect x="145" y="60" width="38" height="110" fill="#d9776a"/>
<rect x="195" y="85" width="38" height="85" fill="#6c8ebf"/>
<rect x="245" y="120" width="38" height="50" fill="#6c8ebf"/>
</svg>`;

/** Draws the two pictures. They are made of a few shapes, so that no file is shipped and nothing in them belongs to anybody. */
async function pictures(): Promise<Record<ImageName, Buffer>> {
  const draw = (svg: string) => sharp(Buffer.from(svg)).png().toBuffer();
  return { estanque: await draw(pondSvg), cola: await draw(queueSvg) };
}

export async function uploadImage(base: string, ticket: string, file: Buffer): Promise<string> {
  const response = await fetch(`${base}/images`, { method: 'POST', headers: { [TICKET_HEADER]: ticket, 'content-type': 'application/octet-stream' }, body: new Uint8Array(file) });
  if (response.status === HTTP_NOT_FOUND) {throw new ToolError('This server has no images, so the notes with an image cannot be seeded.');}
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {throw new ToolError(`The server refused an image: ${(body as { error?: string } | undefined)?.error ?? response.status}`);}
  const stored = imageStoredSchema.safeParse(body);
  if (!stored.success || !isImageHash(stored.data.hash)) {throw new ToolError('The server answered an image upload with something unexpected.');}
  return stored.data.hash;
}

/** Where the note at `index` of a region sits: a grid of `GRID_COLUMNS` columns that the board accepts as it is. */
function placeOf(index: number): { x: number; y: number } {
  return { x: (index % GRID_COLUMNS) * (NOTE_SIZE.width + GRID_GAP), y: Math.floor(index / GRID_COLUMNS) * (NOTE_SIZE.height + GRID_GAP) };
}

const emptyCounts = (): Record<Region, number> => ({ well: 0, badly: 0, ideas: 0, actions: 0 });

/** What the seed knows about a note that it wrote. */
interface Written {
  id: string;
  label: string;
}

/** Seeds the retro. With a `signal`, an interruption leaves the office at once, which gives the facilitator role back, and what was already written stays on the board. */
export async function runSeed(options: SeedOptions): Promise<SeedSummary> {
  const sessions: Session[] = [];
  const interrupted = new Promise<never>((_, reject) => options.signal?.addEventListener('abort', () => reject(new ToolError('Interrupted. What was written so far stays on the board.')), { once: true }));
  const work = seed(options, sessions);
  // After an interruption the work fails as its rooms close, and nobody is waiting for it any more.
  work.catch(() => undefined);
  try {
    return await Promise.race([work, interrupted]);
  } finally {
    await Promise.all(sessions.map((session) => session.leave()));
  }
}

/** Refuses a stage that does not exist and a number of bots that the vote cannot work with. */
function checkSeedOptions(through: SeedStage, botCount: number): void {
  if (!SEED_STAGES.includes(through)) {throw new ToolError(`--through must be one of ${SEED_STAGES.join(', ')}`);}
  if (!Number.isInteger(botCount) || botCount < MIN_BOTS || botCount > MAX_BOTS) {throw new ToolError(`--bots must be a whole number from ${MIN_BOTS} to ${MAX_BOTS}: an anonymous vote shows its split only with ${MIN_BOTS} answers`);}
}

/** Refuses a retro that is past private writing, and a board that already has notes unless the seed was told to add to them. */
export function checkOpenRetro(phase: string, existingCount: number, force: boolean): void {
  if (phase !== PHASE.waiting && phase !== PHASE.writing) {throw new ToolError(`The open retro is in "${phase}", and private writing is over. Seed a retro that waits or is writing.`);}
  if (existingCount > 0 && !force) {throw new ToolError(`The board already has ${existingCount} notes. Use --force to add to them, or seed another retro.`);}
}

async function seed(options: SeedOptions, sessions: Session[]): Promise<SeedSummary> {
  const through = options.through ?? PHASE.discussion;
  const botCount = options.bots ?? DEFAULT_BOTS;
  const log = options.log ?? (() => {});
  checkSeedOptions(through, botCount);
  const base = httpBase(options.url);

  const facilitator = await Session.join(base, options.teamKey, 'Bot Capitán');
  sessions.push(facilitator);
  await claimFacilitator(facilitator, options.facilitatorKey);
  const { retro } = facilitator.room.state;
  log(`The facilitator holds the role. The retro is in "${retro.phase}".`);

  const existing = writtenNotes(await readBoard(facilitator));
  checkOpenRetro(retro.phase, existing.length, options.force ?? false);

  const bots: Session[] = [];
  await sequentially(Array.from({ length: botCount }, (_, index) => index), async (index) => {
    const bot = await Session.join(base, options.teamKey, `Bot ${BOT_NAMES[index % BOT_NAMES.length]}`);
    sessions.push(bot);
    bots.push(bot);
  });
  log(`${bots.length} bots are in.`);

  return new Seeding({ base, facilitator, bots, existing, through, log }).run();
}

/** The topics of the vote by position, each with the label of the note that it is about. */
const TOPICS = [
  ['Reuniones', 'reuniones-sin-agenda'],
  ['Onboarding', 'onboarding-lento'],
  ['Alertas', NOISY_ALERTS],
] as const;

/** Whether the closing review keeps or drops an action. Of the actions that this seed wrote, the first `ACTIONS_KEPT` are kept. What an earlier retro handed on is kept for one more retro and dropped after that, so that a board that is seeded again and again does not pile them up. */
export function reviewVerdict(note: ShownNote, ownOrder: readonly string[]): 'keep' | 'drop' {
  const position = ownOrder.indexOf(note.id);
  if (position >= 0) {return position < ACTIONS_KEPT ? 'keep' : 'drop';}
  return note.carried >= CARRIED_LIMIT ? 'drop' : 'keep';
}

/** What a seeding run starts from, once the facilitator holds the role and the bots are in. */
interface SeedingStart {
  base: string;
  facilitator: Session;
  bots: Session[];
  existing: ReturnType<typeof writtenNotes>;
  through: SeedStage;
  log: (line: string) => void;
}

/** The writing of the retro, stage by stage, up to the stage that was asked for. */
export class Seeding {
  private readonly start: SeedingStart;
  private readonly facilitator: Session;
  private readonly bots: Session[];
  private readonly retro: Session['room']['state']['retro'];
  private readonly written = new Map<string, Written>();
  private readonly regionCount = emptyCounts();
  private readonly votes: SeedSummary['votes'] = [];
  /** The uploaded pictures, which the notes that carry one refer to by hash. */
  private hashes: Hashes = { estanque: '', cola: '' };
  private stage: SeedStage = PHASE.writing;

  constructor(start: SeedingStart) {
    this.start = start;
    this.facilitator = start.facilitator;
    this.bots = start.bots;
    this.retro = start.facilitator.room.state.retro;
  }

  async run(): Promise<SeedSummary> {
    await this.openWriting();
    await this.writeNotes();
    if (this.reaches(PHASE.reveal)) {await this.reveal();}
    if (this.reaches(PHASE.discussion)) {await this.discuss();}
    if (this.reaches(PHASE.closing)) {await this.review();}
    const summary = summarise(this.facilitator, this.stage, this.votes, Object.keys(this.hashes).length);
    if (this.reaches('archive')) {await this.archive(summary);}
    return summary;
  }

  private reaches(stage: SeedStage): boolean {
    return SEED_STAGES.indexOf(this.start.through) >= SEED_STAGES.indexOf(stage);
  }

  private async move(from: Phase, to: Phase): Promise<void> {
    const code = await this.facilitator.retro('moveRetro', { from, direction: 'next' });
    if (code !== undefined) {throw new ToolError(`The retro could not move from "${from}" to "${to}" (code ${code}).`);}
    await until(() => this.retro.phase === to, `the phase "${to}"`);
  }

  private noteOf(label: string): Written {
    const note = this.written.get(label);
    if (!note) {throw new ToolError(`The seed has not written the note "${label}" yet.`);}
    return note;
  }

  private noteIdOf(label: string): string {
    return this.noteOf(label).id;
  }

  /** The title and sprint can change only while the retro waits. */
  private async openWriting(): Promise<void> {
    const { retro } = this;
    if (retro.phase !== PHASE.waiting) {return;}
    const code = await this.facilitator.retro('editRetro', { title: textDocument('Retro de ejemplo'), subtitle: textDocument('Datos inventados para probar la oficina'), sprint: retro.sprint });
    if (code !== undefined) {throw new ToolError(`The retro could not be given its title (code ${code}).`);}
    await this.move(PHASE.waiting, PHASE.writing);
  }

  /** Private writing: the two pictures are uploaded, and the notes are written. */
  private async writeNotes(): Promise<void> {
    const { base } = this.start;
    const files = await pictures();
    const { ticket } = await this.bots[0].request<{ ticket: string }>('requestImageTicket', {}, 'imageTicket', () => true);
    this.hashes = { estanque: await uploadImage(base, ticket, files.estanque), cola: await uploadImage(base, ticket, files.cola) };
    await this.write(WRITING, this.occupied);
    this.start.log(`${WRITING.length} notes written, 2 of them with an image.`);
  }

  /** How many notes a region already held when the seed began. */
  private readonly occupied = (region: Region): number => this.start.existing.filter((note) => note.region === region).length;

  /** Each bot writes its share in turn, and all of them write at once. */
  private async write(drafts: readonly Draft[], at: (region: Region) => number): Promise<void> {
    const { bots } = this;
    const queues = bots.map(() => [] as Draft[]);
    for (const [index, draft] of drafts.entries()) {queues[index % bots.length].push(draft);}
    await Promise.all(queues.map((queue, botIndex) => this.writeQueue(bots[botIndex], queue, at)));
  }

  private async writeQueue(bot: Session, queue: readonly Draft[], at: (region: Region) => number): Promise<void> {
    await sequentially(queue, async (draft) => {
      await this.writeDraft(bot, draft, at);
      await sleep(CREATE_GAP_MS);
    });
  }

  private async writeDraft(bot: Session, draft: Draft, at: (region: Region) => number): Promise<void> {
    const id = randomHex(NOTE_ID_BYTES);
    const spot = placeOf(at(draft.region) + this.regionCount[draft.region]);
    this.regionCount[draft.region] += 1;
    const content = typeof draft.content === 'function' ? draft.content(this.hashes) : draft.content;
    const answer = await bot.note('createNote', { id, key: randomHex(NOTE_KEY_BYTES), region: draft.region, content, ...spot }, 'create');
    if (!answer.ok) {throw new ToolError(`The room refused the note "${draft.label}" in ${draft.region}: ${answer.reason}`);}
    this.written.set(draft.label, { id, label: draft.label });
  }

  /** Turns the notes over and stacks the ones that say the same. */
  private async reveal(): Promise<void> {
    const { facilitator, written } = this;
    await this.move(PHASE.writing, PHASE.reveal);
    this.stage = PHASE.reveal;
    await until(() => [...written.values()].every(({ id }) => facilitator.notes.get(id)?.hidden === false), 'the notes to be turned over');
    await sequentially(STACKS, (group) => this.stackGroup(group));
    this.start.log(`${STACKS.length} stacks made.`);
  }

  /** Drops every note of the group onto its first note. */
  private async stackGroup(group: readonly string[]): Promise<void> {
    const { facilitator } = this;
    const [first, ...rest] = group.map((label) => this.noteOf(label));
    const target = facilitator.notes.get(first.id);
    if (!target) {throw new ToolError(`The room has not shown the note "${first.label}" to the facilitator.`);}
    await sequentially(rest, (member) => stackOnto(facilitator, member, first.id, target));
  }

  /** The two votes, and the actions with who answers for them. */
  private async discuss(): Promise<void> {
    await this.move(PHASE.reveal, PHASE.discussion);
    this.stage = PHASE.discussion;
    await this.voteAnonymously();
    await this.voteByPosition();
    await this.writeActions();
  }

  /** An anonymous vote about one note, which every bot answers. */
  private async voteAnonymously(): Promise<void> {
    const { facilitator, bots, retro } = this;
    await facilitator.retro('startVote', { question: '¿Probamos revisar las alertas los viernes?', mode: 'anonymous', options: ['Sí', 'No'], noteIds: [this.noteIdOf(FRIDAY_ALERTS)] }).then(expectOk('start the anonymous vote'));
    const open = await openVote(facilitator);
    await Promise.all(bots.map((bot, index) => bot.request('castVote', { id: open.id, option: index % DISSENTING_BOT_EVERY === DISSENTING_BOT_EVERY - 1 ? 1 : 0 }, 'voteAnswer', () => true)));
    await until(() => readVote(retro.vote)?.answered === bots.length, 'every bot to answer');
    this.votes.push(await endVote(facilitator));
    this.start.log('Anonymous vote ended.');
  }

  /** A vote by position: each bot walks to the zone of the topic it picks. */
  private async voteByPosition(): Promise<void> {
    const { facilitator, bots } = this;
    await facilitator.retro('startVote', { question: '¿De qué tema hablamos primero?', mode: 'zones', options: TOPICS.map(([option]) => option), noteIds: TOPICS.map(([, label]) => this.noteIdOf(label)) }).then(expectOk('start the vote by position'));
    const walkers = bots.map((bot, index) => {
      const walker = new Walker(bot);
      walker.goTo(zoneSpot(TOPICS.length, index % TOPICS.length, [Math.random(), Math.random()]));
      return walker;
    });
    const walking = setInterval(() => {
      for (const walker of walkers) {walker.step(false);}
    }, MOVE_INTERVAL_MS);
    try {
      await until(() => bots.every((bot, index) => zoneAt(TOPICS.length, positionOf(facilitator, bot.id)) === index % TOPICS.length), 'the bots to stand in their zones', ZONE_WAIT_MS);
    } finally {
      clearInterval(walking);
    }
    this.votes.push(await endVote(facilitator));
    this.start.log('Vote by position ended.');
  }

  /** The actions, and who answers for them. */
  private async writeActions(): Promise<void> {
    const actions: Draft[] = ACTIONS.map(({ label, content }) => ({ label, region: 'actions', content }));
    await this.write(actions, this.occupied);
    const owned = ACTIONS.filter(({ owner }) => owner !== null);
    await sequentially(owned, async ({ label, owner }) => {
      const answer = await this.facilitator.note('setActionOwner', { id: this.noteIdOf(label), owner }, 'owner');
      if (!answer.ok) {throw new ToolError(`The room refused the owner of "${label}": ${answer.reason}`);}
      await sleep(EDIT_GAP_MS);
    });
    this.start.log(`${ACTIONS.length} actions written, ${owned.length} with an owner.`);
  }

  /** The closing review: every action on the board is kept or dropped. */
  private async review(): Promise<void> {
    const { facilitator } = this;
    await this.move(PHASE.discussion, PHASE.closing);
    this.stage = PHASE.closing;
    await until(() => [...facilitator.notes.values()].filter((note) => note.region === 'actions').length >= ACTIONS.length, 'the actions to be listed');
    const ownOrder = ACTIONS.map(({ label }) => this.noteIdOf(label));
    const shownActions = [...facilitator.notes.values()].filter((other): other is ShownNote => other.region === 'actions' && !other.hidden);
    await sequentially(shownActions, async (note) => {
      const answer = await facilitator.note('reviewAction', { id: note.id, status: reviewVerdict(note, ownOrder) }, 'review');
      if (!answer.ok) {throw new ToolError(`The room refused the review of an action: ${answer.reason}`);}
      await sleep(MOVE_GAP_MS);
    });
    this.start.log('Every action was kept or dropped.');
  }

  /** Closes the retro and checks that the filing cabinet lists it and can open its board. */
  private async archive(summary: SeedSummary): Promise<void> {
    const { facilitator, retro } = this;
    const code = await facilitator.retro('closeRetro');
    if (code !== undefined) {throw new ToolError(`The retro could not be closed (code ${code}).`);}
    await until(() => retro.id === '', 'the retro to close');
    await sleep(ARCHIVE_SETTLE_MS);
    const list = await facilitator.request<ArchiveList>('requestArchive', {}, 'archive', () => true);
    if (!list.retros.some(({ id }) => id === summary.retroId)) {throw new ToolError('The retro was closed, but the filing cabinet does not list it.');}
    await sleep(ARCHIVE_SETTLE_MS);
    const board = await facilitator.request<ArchivedBoardAnswer>('requestArchivedBoard', { id: summary.retroId }, 'archivedBoard', (answer) => (answer.ok ? answer.board.id : answer.id) === summary.retroId);
    if (!board.ok) {throw new ToolError(`The retro is in the filing cabinet, but its board could not be read (${board.reason}).`);}
    summary.archived = true;
    this.start.log(`Closed and archived: ${board.board.notes.length} notes and ${board.board.votes.length} votes in the filing cabinet.`);
  }
}

export function positionOf(session: Session, id: string): { x: number; y: number } {
  const person = session.room.state.people.get(id);
  return person ? { x: person.x, y: person.y } : { x: 0, y: 0 };
}

/** Throws unless a request about the retro worked. */
export function expectOk(what: string): (code: number | undefined) => void {
  return (code) => {
    if (code !== undefined) {throw new ToolError(`The facilitator could not ${what} (code ${code}).`);}
  };
}

/** The vote that the room shows as open. */
async function openVote(facilitator: Session): Promise<VoteView> {
  await until(() => readVote(facilitator.room.state.retro.vote)?.status === 'open', 'the vote to open');
  return currentVote(facilitator, 'open');
}

/** The vote that the room shows, which must be in `status`. */
export function currentVote(facilitator: Session, status: VoteView['status']): VoteView {
  const view = readVote(facilitator.room.state.retro.vote);
  if (view?.status !== status) {throw new ToolError(`The vote is not ${status}.`);}
  return view;
}

/** Ends the vote that is open and reads its totals from what the room shows. */
export async function endVote(facilitator: Session): Promise<SeedSummary['votes'][number]> {
  expectOk('end the vote')(await facilitator.retro('endVote'));
  await until(() => readVote(facilitator.room.state.retro.vote)?.status === 'ended', 'the vote to end');
  const { question, mode, options, totals, answered, eligible } = currentVote(facilitator, 'ended');
  expectOk('clear the vote')(await facilitator.retro('dismissVote'));
  return { question, mode, options, totals, answered, eligible };
}

/** The stack that a note belongs to as the facilitator sees it, `null` when it is alone or still hidden, and `undefined` when the room has not told about it. */
export function stackOf(session: Session, id: string): string | null | undefined {
  const note = session.notes.get(id);
  if (!note) {return undefined;}
  return note.hidden ? null : note.stackId;
}

/** Drops a note onto the first note of its group, and waits until the room confirms the stack or refuses it. */
export async function stackOnto(facilitator: Session, member: Written, onto: string, target: { x: number; y: number }): Promise<void> {
  const refusalsBefore = facilitator.refusals.length;
  facilitator.send('moveNote', { id: member.id, x: target.x, y: target.y, onto });
  // A move that works has no answer of its own: the room tells everybody where the note went.
  await until(() => typeof stackOf(facilitator, member.id) === 'string' || facilitator.refusals.length > refusalsBefore, `"${member.label}" to be stacked`);
  const refusal = facilitator.refusals[refusalsBefore];
  if (refusal) {throw new ToolError(`The room refused to stack "${member.label}": ${refusal.reason}`);}
  await sleep(MOVE_GAP_MS);
}

export function summarise(facilitator: Session, stage: SeedStage, votes: SeedSummary['votes'], images: number): SeedSummary {
  const { retro } = facilitator.room.state;
  const notes = [...facilitator.notes.values()];
  const counts = emptyCounts();
  for (const note of notes) {counts[note.region] += 1;}
  const shown = notes.filter((note): note is ShownNote => !note.hidden);
  const sizes = new Map<string, number>();
  for (const note of shown) {if (note.stackId !== null) {sizes.set(note.stackId, (sizes.get(note.stackId) ?? 0) + 1);}}
  return {
    retroId: retro.id,
    title: retro.title,
    sprint: retro.sprint,
    stage,
    notes: counts,
    images,
    stacks: [...sizes.values()],
    votes,
    actions: shown.filter((note) => note.region === 'actions').map((note) => ({ text: documentText(note.content), owner: note.owner, review: note.review, carried: note.carried })),
    archived: false,
  };
}

/** The lines that tell what the seed left on the board. */
export function describeSeed(summary: SeedSummary): string[] {
  const { notes } = summary;
  const where = summary.archived ? 'closed and in the filing cabinet' : `left at the stage "${summary.stage}"`;
  const stacks = summary.stacks.length > 0 ? summary.stacks.map((size) => `${size} notes`).join(', ') : 'none';
  const lines = [
    `Retro "${summary.title}", sprint ${summary.sprint}, ${where}.`,
    `Notes: ${notes.well} went well, ${notes.badly} went badly, ${notes.ideas} ideas, ${notes.actions} actions. ${summary.images} of them carry an image.`,
    `Stacks: ${stacks}.`,
  ];
  for (const vote of summary.votes) {
    const { totals } = vote;
    const split = totals ? vote.options.map((option, index) => `${option} ${totals[index]}`).join(', ') : 'no split shown';
    lines.push(`Vote (${vote.mode}): ${vote.question} ${split}; ${vote.answered} answered.`);
  }
  for (const action of summary.actions) {
    const carried = action.carried > 0 ? ` | carried ${action.carried}` : '';
    lines.push(`Action: ${action.text} | owner: ${action.owner ?? 'nobody'} | ${action.review ?? 'undecided'}${carried}`);
  }
  return lines;
}
