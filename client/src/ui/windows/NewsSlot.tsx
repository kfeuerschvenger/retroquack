import { CHANGELOG } from '@retroquack/shared';
import { useEffect } from 'react';
import { NewsBoard } from '../NewsBoard.tsx';
import { useOffice } from '../OfficeContext.tsx';
import type { WindowSlot } from '../windows.ts';

/** The news board: the changelog, which counts as read once it has been opened. */
export function NewsSlot({ open, from, onClose, onFiled }: Readonly<WindowSlot>) {
  const { news } = useOffice();
  const { markSeen } = news;
  useEffect(() => {
    if (open) {markSeen();}
  }, [open, markSeen]);
  return <NewsBoard open={open} news={from} entries={CHANGELOG} since={news.since} onClose={onClose} onFiled={onFiled} />;
}
