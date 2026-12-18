import type { Region } from '@retroquack/shared';

/** The colours of each region, shared by the live board and the archived ones so that a region looks the same everywhere. */
export const REGION_TONES: Record<Region, { header: string; note: string }> = {
  well: { header: 'bg-[#2c5e3a]', note: 'bg-[#cfe6a0]' },
  badly: { header: 'bg-[#9c2a35]', note: 'bg-[#f7b9a8]' },
  ideas: { header: 'bg-[#8a4a12]', note: 'bg-[#ffe98f]' },
  actions: { header: 'bg-[#2f4f8f]', note: 'bg-[#c8e8fa]' },
};
