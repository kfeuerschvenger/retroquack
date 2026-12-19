import { configure } from '@testing-library/react';

/**
 * A shared CI runner can take more than the default second to render a dialog and settle its promises while every package's suite runs at once. Waiting longer costs nothing when the element appears early, because `findBy` and `waitFor` return as soon as it does.
 */
configure({ asyncUtilTimeout: 5000 });

/**
 * The test browser has no layout. ProseMirror asks the browser where text sits whenever it scrolls the cursor into view, so these stand-ins answer that nothing has a size, which is all that the editor tests need.
 */
const emptyRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList;
const emptyRect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) }) as DOMRect;

if (typeof Range !== 'undefined') {
  Range.prototype.getClientRects ??= emptyRects;
  Range.prototype.getBoundingClientRect ??= emptyRect;
}
if (typeof Element !== 'undefined') Element.prototype.getClientRects ??= emptyRects;
if (typeof document !== 'undefined') document.elementFromPoint ??= () => null;
