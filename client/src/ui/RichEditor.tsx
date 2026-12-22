import { documentText, type RichDocument } from '@retroquack/shared';
import { Bold } from '@tiptap/extension-bold';
import { Document } from '@tiptap/extension-document';
import { HardBreak } from '@tiptap/extension-hard-break';
import { Heading } from '@tiptap/extension-heading';
import { Italic } from '@tiptap/extension-italic';
import { BulletList, ListItem, OrderedList } from '@tiptap/extension-list';
import { Paragraph } from '@tiptap/extension-paragraph';
import { Strike } from '@tiptap/extension-strike';
import { Text } from '@tiptap/extension-text';
import { TextAlign } from '@tiptap/extension-text-align';
import { Underline } from '@tiptap/extension-underline';
import { UndoRedo } from '@tiptap/extensions';
import { Plugin } from '@tiptap/pm/state';
import { EditorContent, Extension, useEditor, useEditorState, type ChainedCommands, type Editor } from '@tiptap/react';
import { useEffect, useId, type ReactNode } from 'react';
import { es } from './es.ts';

/** What the editor is for. A note has lists, a title has sizes and alignment, and a subtitle has alignment. */
export type RichKind = 'note' | 'title' | 'subtitle';

interface Props {
  kind: RichKind;
  /** The name of the editing area, which a screen reader announces. */
  label: string;
  initial: RichDocument | null;
  /** The longest plain text, in characters. Typing or pasting past it is refused. */
  max: number;
  autoFocus?: boolean;
  /** Runs with the document after every change. */
  onChange: (document: RichDocument) => void;
  /** Runs once with the editor, so that a dialog can put the focus in it. */
  onReady?: (editor: Editor) => void;
  /** Shows how much of the limit is used, when the kind has one that people count. */
  counter?: boolean;
}

/** Refuses any change that would leave the plain text of the document longer than `max`, unless the change makes it no longer. The plain text is counted as the server counts it. */
const limitText = (max: number) =>
  Extension.create({
    name: 'limitText',
    addProseMirrorPlugins() {
      return [
        new Plugin({
          filterTransaction: (transaction, state) => {
            if (!transaction.docChanged) {return true;}
            const next = documentText(transaction.doc.toJSON()).length;
            return next <= max || next <= documentText(state.doc.toJSON()).length;
          },
        }),
      ];
    },
  });

/** The base of every kind: one document of paragraphs and lines, with the marks that all of them share, and the history. */
const BASE = [Document, Paragraph, Text, Bold, Italic, Underline, Strike, HardBreak, UndoRedo];
const ALIGN = TextAlign.configure({ types: ['heading', 'paragraph'], alignments: ['left', 'center', 'right'] });
/** A list item holds one paragraph and nothing else, so lists never nest and a note stays small. */
const FlatListItem = ListItem.extend({ content: 'paragraph' });

/** The sizes of a title, by the level of the heading that draws them. A paragraph is the normal size. */
const HEADING = { large: 1, medium: 2, small: 3 } as const;

function extensionsOf(kind: RichKind, max: number) {
  const limit = limitText(max);
  if (kind === 'note') {return [...BASE, BulletList, OrderedList, FlatListItem, limit];}
  if (kind === 'title') {return [...BASE, Heading.configure({ levels: [HEADING.large, HEADING.medium, HEADING.small] }), ALIGN, limit];}
  return [...BASE, ALIGN, limit];
}

/** What a toolbar button does to the editor, as a step of the chain that already holds the focus. */
type Command = (chain: ChainedCommands) => ChainedCommands;

/** The commands of the toolbar. They are values of the module, so a button takes one as a prop without a function of its own for each render. */
const COMMANDS = {
  bold: (chain) => chain.toggleBold(),
  italic: (chain) => chain.toggleItalic(),
  underline: (chain) => chain.toggleUnderline(),
  strike: (chain) => chain.toggleStrike(),
  lineBreak: (chain) => chain.setHardBreak(),
  bulletList: (chain) => chain.toggleBulletList(),
  orderedList: (chain) => chain.toggleOrderedList(),
  small: (chain) => chain.setHeading({ level: HEADING.small }),
  normal: (chain) => chain.setParagraph(),
  medium: (chain) => chain.setHeading({ level: HEADING.medium }),
  large: (chain) => chain.setHeading({ level: HEADING.large }),
  alignLeft: (chain) => chain.setTextAlign('left'),
  alignCenter: (chain) => chain.setTextAlign('center'),
  alignRight: (chain) => chain.setTextAlign('right'),
} satisfies Record<string, Command>;

interface ToggleProps {
  editor: Editor;
  name: string;
  keys?: string;
  active: boolean;
  command: Command;
  children: ReactNode;
  className?: string;
}

function Toggle({ editor, name, keys, active, command, children, className }: Readonly<ToggleProps>) {
  const title = keys ? `${name} (${keys})` : name;
  return (
    <button
      type="button"
      className={`rich-button ${className ?? ''}`}
      aria-label={name}
      title={title}
      aria-pressed={active}
      // The editor keeps the selection: a click on a button must not take the focus from it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => command(editor.chain().focus()).run()}
    >
      {children}
    </button>
  );
}

function Toolbar({ editor, kind }: Readonly<{ editor: Editor; kind: RichKind }>) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      underline: current.isActive('underline'),
      strike: current.isActive('strike'),
      bulletList: current.isActive('bulletList'),
      orderedList: current.isActive('orderedList'),
      level: Object.values(HEADING).find((level) => current.isActive('heading', { level })) ?? 0,
      left: current.isActive({ textAlign: 'left' }) || !(current.isActive({ textAlign: 'center' }) || current.isActive({ textAlign: 'right' })),
      center: current.isActive({ textAlign: 'center' }),
      right: current.isActive({ textAlign: 'right' }),
    }),
  });
  const { rich } = es;

  return (
    <div role="toolbar" aria-label={rich.toolbar} className="rich-toolbar">
      <fieldset className="rich-group min-w-0">
        <Toggle editor={editor} name={rich.bold.name} keys={rich.bold.keys} active={state.bold} command={COMMANDS.bold} className="font-bold">
          {rich.bold.short}
        </Toggle>
        <Toggle editor={editor} name={rich.italic.name} keys={rich.italic.keys} active={state.italic} command={COMMANDS.italic} className="italic">
          {rich.italic.short}
        </Toggle>
        <Toggle editor={editor} name={rich.underline.name} keys={rich.underline.keys} active={state.underline} command={COMMANDS.underline} className="underline">
          {rich.underline.short}
        </Toggle>
        <Toggle editor={editor} name={rich.strike.name} keys={rich.strike.keys} active={state.strike} command={COMMANDS.strike} className="line-through">
          {rich.strike.short}
        </Toggle>
        <Toggle editor={editor} name={rich.lineBreak.name} keys={rich.lineBreak.keys} active={false} command={COMMANDS.lineBreak}>
          {rich.lineBreak.short}
        </Toggle>
      </fieldset>
      {kind === 'note' && (
        <fieldset className="rich-group min-w-0">
          <Toggle editor={editor} name={rich.bulletList.name} keys={rich.bulletList.keys} active={state.bulletList} command={COMMANDS.bulletList}>
            {rich.bulletList.short}
          </Toggle>
          <Toggle editor={editor} name={rich.orderedList.name} keys={rich.orderedList.keys} active={state.orderedList} command={COMMANDS.orderedList}>
            {rich.orderedList.short}
          </Toggle>
        </fieldset>
      )}
      {kind === 'title' && (
        <fieldset aria-label={rich.sizes.label} className="rich-group min-w-0">
          <Toggle editor={editor} name={rich.sizes.small.name} active={state.level === HEADING.small} command={COMMANDS.small}>
            {rich.sizes.small.short}
          </Toggle>
          <Toggle editor={editor} name={rich.sizes.normal.name} active={state.level === 0} command={COMMANDS.normal}>
            {rich.sizes.normal.short}
          </Toggle>
          <Toggle editor={editor} name={rich.sizes.medium.name} active={state.level === HEADING.medium} command={COMMANDS.medium}>
            {rich.sizes.medium.short}
          </Toggle>
          <Toggle editor={editor} name={rich.sizes.large.name} active={state.level === HEADING.large} command={COMMANDS.large}>
            {rich.sizes.large.short}
          </Toggle>
        </fieldset>
      )}
      {kind !== 'note' && (
        <fieldset aria-label={rich.align.label} className="rich-group min-w-0">
          <Toggle editor={editor} name={rich.align.left.name} keys={rich.align.left.keys} active={state.left} command={COMMANDS.alignLeft}>
            {rich.align.left.short}
          </Toggle>
          <Toggle editor={editor} name={rich.align.center.name} keys={rich.align.center.keys} active={state.center} command={COMMANDS.alignCenter}>
            {rich.align.center.short}
          </Toggle>
          <Toggle editor={editor} name={rich.align.right.name} keys={rich.align.right.keys} active={state.right} command={COMMANDS.alignRight}>
            {rich.align.right.short}
          </Toggle>
        </fieldset>
      )}
    </div>
  );
}

/**
 * The editor of a note, a title or a subtitle: Tiptap with only the extensions that the kind allows, a toolbar of named toggle buttons, and Markdown shortcuts while typing. The server decides what a document may hold. The editor cannot make a node that is not on its list, because its schema is built from the same list.
 */
export default function RichEditor({ kind, label, initial, max, autoFocus = false, onChange, onReady, counter = false }: Readonly<Props>) {
  const labelId = useId();
  const editor = useEditor({
    extensions: extensionsOf(kind, max),
    content: initial ?? undefined,
    autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': labelId, class: `rich-editor rich-editor-${kind}` },
    },
    onUpdate: ({ editor: current }) => onChange(current.getJSON() as RichDocument),
  });
  useEffect(() => {
    if (editor) {onReady?.(editor);}
  }, [editor, onReady]);

  const length = useEditorState({ editor, selector: ({ editor: current }) => (current ? documentText(current.getJSON()).length : 0) });

  return (
    <div className="rich-field">
      <span id={labelId} className="rich-label">
        {label}
      </span>
      {editor && <Toolbar editor={editor} kind={kind} />}
      <EditorContent editor={editor} className="rich-content" />
      {counter && (
        <small className="self-end text-[#4b556b]">{es.rich.length(length ?? 0, max)}</small>
      )}
    </div>
  );
}
