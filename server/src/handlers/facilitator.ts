import type { HandlersFor } from '../messageHandlers.ts';
import type { RoomContext } from './context.ts';

/** Who facilitates: taking the role, handing it over and dropping it. Every answer goes to the connection that asked. */
export function facilitatorHandlers({ role }: RoomContext): HandlersFor<'claimFacilitator' | 'handOverFacilitator' | 'dropFacilitator'> {
  return {
    claimFacilitator: (client, { key }) => void role.claim(client, key),
    handOverFacilitator: (client, { to }) => role.handOver(client, to),
    dropFacilitator: (client) => role.drop(client),
  };
}
