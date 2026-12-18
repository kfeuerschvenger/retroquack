import type { RichNode } from '@retroquack/shared';
import type { ReactNode } from 'react';

const MARKS: Record<string, (children: ReactNode) => ReactNode> = {
  bold: (children) => <strong>{children}</strong>,
  italic: (children) => <em>{children}</em>,
  underline: (children) => <u>{children}</u>,
  strike: (children) => <s>{children}</s>,
};

function alignOf(node: RichNode): string | undefined {
  const align = node.attrs?.textAlign;
  return typeof align === 'string' ? align : undefined;
}

function children(node: RichNode): ReactNode {
  return node.content?.map((child, index) => <RichNodeView key={index} node={child} />);
}

/** A node of a stored document drawn as React elements. A kind of node that it does not know is skipped, and its content is drawn in its place, so nothing that comes from the network ever reaches the page as markup. */
function RichNodeView({ node }: { node: RichNode }): ReactNode {
  switch (node.type) {
    case 'text': {
      const text: ReactNode = node.text ?? '';
      return (node.marks ?? []).reduce<ReactNode>((inner, { type }) => (Object.hasOwn(MARKS, type) ? MARKS[type]!(inner) : inner), text);
    }
    case 'hardBreak':
      return <br />;
    case 'paragraph':
      return <p data-align={alignOf(node)}>{children(node)}</p>;
    case 'heading':
      return (
        <div className="rich-heading" data-level={node.attrs?.level} data-align={alignOf(node)}>
          {children(node)}
        </div>
      );
    case 'bulletList':
      return <ul>{children(node)}</ul>;
    case 'orderedList':
      return <ol start={typeof node.attrs?.start === 'number' ? node.attrs.start : undefined}>{children(node)}</ol>;
    case 'listItem':
      return <li>{children(node)}</li>;
    default:
      return children(node);
  }
}

/** The rich text of a note, a title or a subtitle, drawn from its stored document. */
export function RichText({ document, className }: { document: RichNode; className?: string }) {
  return <div className={className ? `rich ${className}` : 'rich'}>{children(document)}</div>;
}
