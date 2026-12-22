import type { VoteView } from '@retroquack/shared';
import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import type { ZoneStanding } from '../net/useVote.ts';
import { es } from './es.ts';
import { ZONE_SWATCHES } from './voteTallies.ts';

interface Props {
  bridge: OfficeBridge;
  vote: VoteView | null;
  standing: ZoneStanding;
}

/**
 * The names of the zones, written over the floor with how many people stand in each: live while the vote is open, and the final count once it ended. It repeats what the panel says, so a screen reader skips it.
 */
export function ZoneLabels({ bridge, vote, standing }: Readonly<Props>) {
  const count = useSyncExternalStore(bridge.subscribe, () => bridge.getState().zones.length);
  if (vote?.mode !== 'zones') {return null;}
  const ended = vote.status === 'ended';
  return (
    <div aria-hidden className="zone-labels">
      {Array.from({ length: Math.min(count, vote.options.length) }, (_, index) => (
        <ZoneLabel key={index} bridge={bridge} index={index} here={(!ended && standing.mine === index) || undefined}>
          <span className="zone-tag">
            <span className="vote-swatch" style={{ background: ZONE_SWATCHES[index] }} />
            <span className="zone-name">{vote.options[index]}</span>
          </span>
          <span className="zone-total">{ended ? es.vote.tally.votes(vote.totals?.[index] ?? 0) : es.vote.zones.people(standing.counts[index] ?? 0)}</span>
        </ZoneLabel>
      ))}
    </div>
  );
}

/** One zone. The floor moves under the camera at every step, so its place and size are written into the page directly and never go through a render. */
function ZoneLabel({ bridge, index, here, children }: Readonly<{ bridge: OfficeBridge; index: number; here: true | undefined; children: ReactNode }>) {
  const element = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const follow = () => {
      const rect = bridge.getState().zones[index];
      const style = element.current?.style;
      if (!rect || !style) {return;}
      style.transform = `translate(${rect.x}px, ${rect.y}px)`;
      style.width = `${rect.width}px`;
      style.height = `${rect.height}px`;
    };
    follow();
    return bridge.subscribeLayout(follow);
  }, [bridge, index]);
  return (
    <p ref={element} className="zone-label" data-here={here} style={{ left: 0, top: 0 }}>
      {children}
    </p>
  );
}
