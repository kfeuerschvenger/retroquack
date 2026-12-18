import { lazy, Suspense, type ComponentProps } from 'react';
import { es } from './es.ts';

/** The editor is a large library that only a dialog needs, so it loads when the first dialog opens and not with the office. */
const RichEditor = lazy(() => import('./RichEditor.tsx'));

export type RichEditorProps = ComponentProps<typeof RichEditor>;

export function LazyRichEditor(props: RichEditorProps) {
  return (
    <Suspense fallback={<p role="status">{es.rich.loading}</p>}>
      <RichEditor {...props} />
    </Suspense>
  );
}
