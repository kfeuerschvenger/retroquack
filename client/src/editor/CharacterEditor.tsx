import { BODIES, CATALOGUE, CATEGORIES, DEFAULT_LOOK, dyesOf, findPiece, isRequired, randomLook, type Category, type Look, type Material, type Part } from '@retroquack/shared';
import { Tabs } from 'radix-ui';
import { useCallback, useId, useMemo, useState, type ReactNode } from 'react';
import { frameArea } from '../office/paint.ts';
import { dyePiece, swatch, wearHead, wearPiece, type SpareHair } from './changes.ts';
import { CharacterCanvas } from './CharacterCanvas.tsx';
import { CharacterPreview } from './CharacterPreview.tsx';
import { COLOUR_NAMES, editorTexts, PART_NAMES, PIECE_NAMES } from './texts.ts';

/** The tabs: the body first, and then one for each category. */
const TABS = ['body', ...CATEGORIES] as const;
type Tab = (typeof TABS)[number];

const FRONT = frameArea('idle', 'down', 0);
/** A square of the front frame of the character, from its corner and its side. */
interface Square {
  x: number;
  y: number;
  size: number;
}

const part = ({ x, y, size }: Square) => ({ x: FRONT.x + x, y: FRONT.y + y, width: size, height: size });
/** The part of the character that a thumbnail shows, so that a pair of glasses is as visible as a coat. */
const SQUARES = {
  head: { x: 14, y: 4, size: 36 },
  hair: { x: 10, y: 2, size: 44 },
  eyebrows: { x: 20, y: 12, size: 24 },
  beard: { x: 20, y: 16, size: 24 },
  glasses: { x: 20, y: 12, size: 24 },
  hat: { x: 10, y: 0, size: 44 },
  chest: { x: 16, y: 26, size: 32 },
  neck: { x: 20, y: 26, size: 24 },
  legs: { x: 16, y: 32, size: 32 },
  shoes: { x: 20, y: 40, size: 24 },
  whole: { x: 0, y: 0, size: 64 },
};
const CHEST = part(SQUARES.chest);
const LEGS = part(SQUARES.legs);
const WHOLE = part(SQUARES.whole);
const CLOSE_UPS: Record<Category, typeof FRONT> = {
  head: part(SQUARES.head),
  hair: part(SQUARES.hair),
  eyebrows: part(SQUARES.eyebrows),
  beard: part(SQUARES.beard),
  glasses: part(SQUARES.glasses),
  hat: part(SQUARES.hat),
  top: CHEST,
  outerwear: CHEST,
  shoulders: CHEST,
  neck: part(SQUARES.neck),
  bottom: LEGS,
  shoes: part(SQUARES.shoes),
  extra: WHOLE,
};

interface Props {
  look: Look;
  onChange: (look: Look) => void;
  /** What goes under the preview: the name and the buttons of each screen. */
  children: ReactNode;
}

/** The character editor. The entry screen and the wardrobe share it. */
export function CharacterEditor({ look, onChange, children }: Readonly<Props>) {
  const [tab, setTab] = useState<Tab>('body');
  const [locked, setLocked] = useState<ReadonlySet<Part>>(new Set());

  const toggleLock = useCallback((name: Part) => {
    setLocked((current) => {
      const next = new Set(current);
      if (!next.delete(name)) {next.add(name);}
      return next;
    });
  }, []);
  const lock = (name: Part) => <LockToggle part={name} name={PART_NAMES[name]} locked={locked.has(name)} onToggle={toggleLock} />;
  const changeTab = useCallback((next: string) => setTab(next as Tab), []);
  const pickSkin = useCallback((skin: string) => onChange({ ...look, skin }), [look, onChange]);
  const pickEyes = useCallback((eyes: string) => onChange({ ...look, eyes }), [look, onChange]);

  return (
    <div className="editor">
      <div className="flex flex-col gap-3">
        <CharacterPreview look={look} />
        <button type="button" className="dice-button" onClick={() => onChange(randomLook(look, locked))}>
          <DiceIcon />
          {editorTexts.dice}
        </button>
        {children}
      </div>
      <Tabs.Root value={tab} onValueChange={changeTab} orientation="vertical" className="editor-tabs">
        <Tabs.List aria-label={editorTexts.parts} className="editor-list">
          {TABS.map((name) => (
            <Tabs.Trigger key={name} value={name} className="editor-tab">
              {PART_NAMES[name]}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="body" className="editor-panel">
          <PanelTitle title={editorTexts.body}>{lock('body')}</PanelTitle>
          <Bodies look={look} onChange={onChange} />
          <PanelTitle title={editorTexts.skin}>{lock('skin')}</PanelTitle>
          <Colours label={editorTexts.skin} material="body" value={look.skin} onPick={pickSkin} />
          <PanelTitle title={editorTexts.eyes}>{lock('eyes')}</PanelTitle>
          <Colours label={editorTexts.eyes} material="eye" value={look.eyes} onPick={pickEyes} />
        </Tabs.Content>
        {CATEGORIES.map((category) => (
          <Tabs.Content key={category} value={category} className="editor-panel">
            <PanelTitle title={PART_NAMES[category]}>{lock(category)}</PanelTitle>
            <DyePicker look={look} category={category} onChange={onChange} />
            <Pieces look={look} category={category} onChange={onChange} />
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </div>
  );
}

function PanelTitle({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <div className="flex items-center justify-between">
      <h3 className="font-display text-xl font-bold">{title}</h3>
      {children}
    </div>
  );
}

function Bodies({ look, onChange }: Readonly<Pick<Props, 'look' | 'onChange'>>) {
  const group = useId();
  return (
    <fieldset className="flex gap-2">
      <legend className="sr-only">{editorTexts.body}</legend>
      {BODIES.map((body) => (
        <BodyChoice key={body} group={group} look={look} body={body} onChange={onChange} />
      ))}
    </fieldset>
  );
}

function BodyChoice({ group, look, body, onChange }: Readonly<Pick<Props, 'look' | 'onChange'> & { group: string; body: Look['body'] }>) {
  const pick = useCallback(() => onChange({ ...look, body }), [look, body, onChange]);
  const change = useCallback((current: Look) => ({ ...current, body }), [body]);
  return (
    <Choice group={group} name={editorTexts.bodies[body]} checked={look.body === body} onPick={pick}>
      <Thumbnail look={look} change={change} area={WHOLE} />
    </Choice>
  );
}

/** The hair that a look wears, or the hair of the default look when it wears none. */
const DEFAULT_HAIR: SpareHair = hairOf(DEFAULT_LOOK) ?? {};

function Pieces({ look, category, onChange }: Readonly<Pick<Props, 'look' | 'onChange'> & { category: Category }>) {
  const group = useId();
  const worn = look.wear[category]?.piece ?? null;
  const [spare, setSpare] = useState<SpareHair>(() => hairOf(look) ?? DEFAULT_HAIR);
  const put = useCallback((current: Look, name: string) => (category === 'head' ? wearHead(current, name, spare) : wearPiece(current, category, name)), [category, spare]);
  const pick = useCallback(
    (name: string) => {
      setSpare(hairOf(look) ?? spare);
      onChange(put(look, name));
    },
    [look, spare, put, onChange],
  );
  const pickNone = useCallback(() => onChange(wearPiece(look, category, null)), [look, category, onChange]);
  return (
    <fieldset className="pieces">
      <legend className="sr-only">{PART_NAMES[category]}</legend>
      {!isRequired(category) && (
        <Choice group={group} name={editorTexts.none} checked={worn === null} onPick={pickNone}>
          <span className="no-piece" />
        </Choice>
      )}
      {Object.keys(CATALOGUE.pieces[category]).map((name) => (
        <PieceChoice key={name} group={group} look={look} category={category} name={name} checked={worn === name} put={put} onPick={pick} />
      ))}
    </fieldset>
  );
}

type PieceChoiceProps = Readonly<{
  group: string;
  look: Look;
  category: Category;
  name: string;
  checked: boolean;
  /** The look with the piece on. */
  put: (look: Look, name: string) => Look;
  onPick: (name: string) => void;
}>;

function PieceChoice({ group, look, category, name, checked, put, onPick }: PieceChoiceProps) {
  const pick = useCallback(() => onPick(name), [onPick, name]);
  const change = useCallback((current: Look) => put(current, name), [put, name]);
  return (
    <Choice group={group} name={PIECE_NAMES[category][name]} checked={checked} onPick={pick}>
      <Thumbnail look={look} change={change} area={CLOSE_UPS[category]} id={name} />
    </Choice>
  );
}

function hairOf({ wear: { hair, eyebrows } }: Look): SpareHair | null {
  return hair || eyebrows ? { ...(hair && { hair }), ...(eyebrows && { eyebrows }) } : null;
}

/** A picture of the character with one change applied. */
function Thumbnail({ look, change, area, id = '' }: Readonly<{ look: Look; change: (look: Look) => Look; area: typeof FRONT; id?: string }>) {
  // The change depends only on the look and on the piece, so the function itself is not a reason to paint again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const changed = useMemo(() => change(look), [look, id]);
  return <CharacterCanvas look={changed} area={area} width={area.width} height={area.height} className="size-18" />;
}

function Choice({ group, name, checked, onPick, children }: Readonly<{ group: string; name: string; checked: boolean; onPick: () => void; children: ReactNode }>) {
  return (
    <label className="choice" title={name}>
      <input type="radio" name={group} aria-label={name} checked={checked} onChange={onPick} className="sr-only" />
      {children}
    </label>
  );
}

function DyePicker({ look, category, onChange }: Readonly<Pick<Props, 'look' | 'onChange'> & { category: Category }>) {
  const worn = look.wear[category];
  const pickDye = useCallback((dye: string) => onChange(dyePiece(look, category, dye)), [look, category, onChange]);
  const piece = worn && findPiece(category, worn.piece);
  if (!piece?.dye || !worn?.dye || dyesOf(category, piece).length === 0) {return null;}
  return <Colours label={editorTexts.colour} material={piece.dye.material} value={worn.dye} onPick={pickDye} />;
}

function Colours({ label, material, value, onPick }: Readonly<{ label: string; material: Material; value: string; onPick: (name: string) => void }>) {
  const group = useId();
  return (
    <fieldset className="flex flex-wrap gap-1.5">
      <legend className="sr-only">{label}</legend>
      {Object.keys(CATALOGUE.palettes[material]).map((name) => (
        <label key={name} className="swatch" title={COLOUR_NAMES[name]} style={{ background: swatch(material, name) }}>
          <input type="radio" name={group} aria-label={COLOUR_NAMES[name]} checked={value === name} onChange={() => onPick(name)} className="sr-only" />
        </label>
      ))}
    </fieldset>
  );
}

function LockToggle({ part: lockedPart, name, locked, onToggle }: Readonly<{ part: Part; name: string; locked: boolean; onToggle: (part: Part) => void }>) {
  const toggle = useCallback(() => onToggle(lockedPart), [onToggle, lockedPart]);
  return (
    <button type="button" aria-pressed={locked} aria-label={editorTexts.lock(name)} title={editorTexts.lock(name)} className="lock-button" onClick={toggle}>
      <svg viewBox="0 0 12 12" width={24} height={24} shapeRendering="crispEdges" aria-hidden>
        <path fill="currentColor" d={locked ? 'M4 1h4v1h1v3h1v6H2V5h1V2h1zM4 2v3h4V2zM5 7v2h2V7z' : 'M4 1h4v1h1v1H8V2H4v3h6v6H2V5h1V2h1zM5 7v2h2V7z'} fillRule="evenodd" />
      </svg>
    </button>
  );
}

function DiceIcon() {
  return (
    <svg viewBox="0 0 12 12" width={24} height={24} shapeRendering="crispEdges" aria-hidden>
      <path fill="currentColor" fillRule="evenodd" d="M1 1h10v10H1zM3 3v2h2V3zM7 3v2h2V3zM3 7v2h2V7zM7 7v2h2V7z" />
    </svg>
  );
}
