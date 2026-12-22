import { imagePath, isImageHash, type RichNode } from '@retroquack/shared';
import { createContext, useContext, type ReactNode } from 'react';

/** Whether the document is drawn as phrasing content only, so that it can live inside a heading. */
const InlineContext = createContext(false);

const MARKS: Record<string, (inner: ReactNode) => ReactNode> = {
  bold: (inner) => <strong>{inner}</strong>,
  italic: (inner) => <em>{inner}</em>,
  underline: (inner) => <u>{inner}</u>,
  strike: (inner) => <s>{inner}</s>,
};

function alignOf(node: RichNode): string | undefined {
  const align = node.attrs?.textAlign;
  return typeof align === 'string' ? align : undefined;
}

/** The children of a node. A stored document is never edited in place and its nodes carry no id, so their position is their identity. */
function childrenOf(node: RichNode): ReactNode {
  if (!node.content) {return undefined;}
  const views: ReactNode[] = [];
  for (const [position, child] of node.content.entries()) {views.push(<RichNodeView key={position} node={child} />);}
  return views;
}

/** The text of a node with each of its marks that is known wrapped around it, in the order that they are stored. */
function markedText(node: RichNode): ReactNode {
  const text: ReactNode = node.text ?? '';
  return (node.marks ?? []).reduce<ReactNode>((inner, { type }) => {
    const wrap = Object.hasOwn(MARKS, type) ? MARKS[type] : undefined;
    return wrap ? wrap(inner) : inner;
  }, text);
}

/** The number that a numbered list starts at, when the document gives one. */
function startOf(node: RichNode): number | undefined {
  const start = node.attrs?.start;
  return typeof start === 'number' ? start : undefined;
}

/** An image of a document. The address is built here from a hash that is checked again, so a document can never point the page anywhere else. */
function RichImage({ node }: Readonly<{ node: RichNode }>): ReactNode {
  const { hash, alt } = node.attrs ?? {};
  if (!isImageHash(hash)) {return null;}
  return <img className="rich-image" src={imagePath(hash)} alt={typeof alt === 'string' ? alt : ''} loading="lazy" decoding="async" draggable={false} />;
}

/** A block of a document. Inside a heading it is a span that the stylesheet shows as a block, because a heading element holds phrasing content only. */
function Block({ tag, node, className }: Readonly<{ tag: 'p' | 'div' | 'li'; node: RichNode; className?: string }>): ReactNode {
  const inline = useContext(InlineContext);
  const Tag = inline ? 'span' : tag;
  const classes = [className, inline ? 'rich-block' : undefined].filter(Boolean).join(' ') || undefined;
  return (
    <Tag className={classes} data-level={node.attrs?.level} data-align={alignOf(node)}>
      {childrenOf(node)}
    </Tag>
  );
}

/** A list of a document. Only a note holds lists, and a note is never drawn inline. */
function List({ node, ordered }: Readonly<{ node: RichNode; ordered: boolean }>): ReactNode {
  const Tag = ordered ? 'ol' : 'ul';
  return <Tag start={ordered ? startOf(node) : undefined}>{childrenOf(node)}</Tag>;
}

/** A node of a stored document drawn as React elements. A kind of node that it does not know is skipped, and its content is drawn in its place, so nothing that comes from the network ever reaches the page as markup. */
function RichNodeView({ node }: Readonly<{ node: RichNode }>): ReactNode {
  switch (node.type) {
    case 'text':
      return markedText(node);
    case 'hardBreak':
      return <br />;
    case 'paragraph':
      return <Block tag="p" node={node} />;
    case 'heading':
      return <Block tag="div" node={node} className="rich-heading" />;
    case 'bulletList':
      return <List node={node} ordered={false} />;
    case 'orderedList':
      return <List node={node} ordered />;
    case 'listItem':
      return <Block tag="li" node={node} />;
    case 'image':
      return <RichImage node={node} />;
    default:
      return childrenOf(node);
  }
}

/** The rich text of a note, a title or a subtitle, drawn from its stored document. With `inline`, meant for titles, whose documents hold paragraphs and headings only, it holds phrasing content only, so it is valid inside a heading, and the stylesheet gives its blocks their block look. */
export function RichText({ document, className, inline = false }: Readonly<{ document: RichNode; className?: string; inline?: boolean }>) {
  const Tag = inline ? 'span' : 'div';
  const classes = ['rich', inline ? 'rich-inline' : undefined, className].filter(Boolean).join(' ');
  return (
    <InlineContext.Provider value={inline}>
      <Tag className={classes}>{childrenOf(document)}</Tag>
    </InlineContext.Provider>
  );
}
