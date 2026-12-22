import { compareVersions, type ChangelogEntry } from '@retroquack/shared';
import { Dialog } from 'radix-ui';
import type { ScreenRect } from '../bridge/officeBridge.ts';
import { CloseTab } from './CloseTab.tsx';
import { es } from './es.ts';
import { OfficeWindow } from './OfficeWindow.tsx';

const MAX_WIDTH = 620;

interface Props {
  open: boolean;
  news: ScreenRect | undefined;
  entries: readonly ChangelogEntry[];
  /** The last version this browser had been shown, so that newer entries are marked. */
  since: string | null;
  onClose: () => void;
  onFiled: () => void;
}

const formatDate = (date: string) => new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(date));

/** The changelog, on a sheet that comes out of the news board. */
export function NewsBoard({ open, news, entries, since, onClose, onFiled }: Readonly<Props>) {
  return (
    <OfficeWindow open={open} from={news} maxWidth={MAX_WIDTH} topSpace={36} description={es.news.description} onClose={onClose} onFiled={onFiled}>
      <div className="news-card">
        <Dialog.Title className="mb-4 font-display text-3xl font-bold">{es.news.title}</Dialog.Title>
        <ol className="flex flex-col gap-5">
          {entries.map((entry) => (
            <li key={entry.version}>
              <h3 className="flex items-baseline gap-3">
                <span className="font-pixel text-xl">{es.news.version(entry.version)}</span>
                <time dateTime={entry.date} className="text-sm text-[#4b556b]">
                  {formatDate(entry.date)}
                </time>
                {(since === null || compareVersions(entry.version, since) > 0) && <span className="news-new">{es.news.fresh}</span>}
              </h3>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                {entry.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </div>
      <CloseTab>{es.news.close}</CloseTab>
    </OfficeWindow>
  );
}
