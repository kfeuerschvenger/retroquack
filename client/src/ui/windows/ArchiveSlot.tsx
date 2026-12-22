import { ArchiveFolder } from '../ArchiveFolder.tsx';
import { useOffice } from '../OfficeContext.tsx';
import type { WindowSlot } from '../windows.ts';

/** The filing cabinet: the closed retros, read from the archive of this session. */
export function ArchiveSlot({ open, from, onClose, onFiled }: Readonly<WindowSlot>) {
  const { session } = useOffice();
  return <ArchiveFolder open={open} cabinet={from} book={session.archive} onClose={onClose} onFiled={onFiled} />;
}
