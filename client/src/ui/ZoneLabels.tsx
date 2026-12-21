import type { VoteView } from '@retroquack/shared';
import { useSyncExternalStore } from 'react';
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
export function ZoneLabels({ bridge, vote, standing }: Props) {
  const { zones } = useSyncExternalStore(bridge.subscribe, bridge.getState);
  if (!vote || vote.mode !== 'zones') return null;
  const ended = vote.status === 'ended';
  return (
    <div aria-hidden className="zone-labels">
      {zones.slice(0, vote.options.length).map((rect, index) => (
        <p key={index} className="zone-label" data-here={(!ended && standing.mine === index) || undefined} style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}>
          <span className="zone-tag">
            <span className="vote-swatch" style={{ background: ZONE_SWATCHES[index] }} />
            <span className="zone-name">{vote.options[index]}</span>
          </span>
          <span className="zone-total">{ended ? es.vote.tally.votes(vote.totals?.[index] ?? 0) : es.vote.zones.people(standing.counts[index] ?? 0)}</span>
        </p>
      ))}
    </div>
  );
}
