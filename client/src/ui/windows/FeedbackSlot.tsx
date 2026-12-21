import { FeedbackBox } from '../FeedbackBox.tsx';
import { useOffice } from '../OfficeContext.tsx';
import type { WindowSlot } from '../windows.ts';

/** The suggestion box, which sends and reads opinions through the session. */
export function FeedbackSlot({ open, from, onClose, onFiled }: WindowSlot) {
  const { session } = useOffice();
  return <FeedbackBox open={open} box={from} onSend={(request) => session.sendFeedback(request)} onLoad={(before) => session.loadFeedback(before)} onClose={onClose} onFiled={onFiled} />;
}
