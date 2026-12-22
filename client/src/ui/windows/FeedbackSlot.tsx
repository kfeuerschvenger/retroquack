import type { FeedbackRequest } from '@retroquack/shared';
import { useCallback } from 'react';
import { FeedbackBox } from '../FeedbackBox.tsx';
import { useOffice } from '../OfficeContext.tsx';
import type { WindowSlot } from '../windows.ts';

/** The suggestion box, which sends and reads opinions through the session. */
export function FeedbackSlot({ open, from, onClose, onFiled }: Readonly<WindowSlot>) {
  const { session } = useOffice();
  const send = useCallback((request: FeedbackRequest) => session.sendFeedback(request), [session]);
  const load = useCallback((before: number | null) => session.loadFeedback(before), [session]);
  return <FeedbackBox open={open} box={from} onSend={send} onLoad={load} onClose={onClose} onFiled={onFiled} />;
}
