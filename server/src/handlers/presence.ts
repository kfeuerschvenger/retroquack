import type { Client } from '@colyseus/core';
import { chairRiddenBy, travelSpeed, type Character, type Person, type Point, type ServerMessages } from '@retroquack/shared';
import type { HandlersFor } from '../messageHandlers.ts';
import type { Guest, RoomContext } from './context.ts';

/** Enough for a walking client with its emotes, and far from what a flood would need. */
const EMOTE_INTERVAL_MS = 400;
/** Shorter than the window of the wardrobe takes to open, so it never drops the change of a person. */
const CHARACTER_INTERVAL_MS = 250;
/** A client measures the clock once a minute, and a few more measures at the start cost nothing. */
const CLOCK_INTERVAL_MS = 500;

/** Gives a person their name and look. */
export function dress(person: Person, { name, look }: Character): void {
  person.name = name;
  person.look = JSON.stringify(look);
}

/** Tells a client where everyone sees it, which is where its guard last accepted it. */
export function correct(client: Client, { guard }: Guest): void {
  const payload: ServerMessages['correct'] = { ...guard.position };
  client.send('correct', payload);
}

/** The messages that ask for something of a person or the duck. */
type PresenceMessages = 'move' | 'emote' | 'character' | 'pokeDuck' | 'clock';

/** Where people are and how they look: walking, emotes, the character, the duck and the clock. */
export function presenceHandlers(ctx: RoomContext): HandlersFor<PresenceMessages> {
  const emote = ctx.throttles.limit('emote', EMOTE_INTERVAL_MS);
  const character = ctx.throttles.limit('character', CHARACTER_INTERVAL_MS);
  const clock = ctx.throttles.limit('clock', CLOCK_INTERVAL_MS);

  const move = (client: Client, target: Point): void => {
    const person = ctx.state.people.get(client.sessionId);
    const guest = ctx.guests.get(client.sessionId);
    if (!person || !guest) {return;}
    if (guest.guard.accept(target, ctx.deps.now(), travelSpeed(person.coffee, chairRiddenBy(ctx.state.chairs, client.sessionId) !== undefined))) {
      person.x = target.x;
      person.y = target.y;
    } else {
      correct(client, guest);
    }
  };

  return {
    move,
    emote: (client, { emote: kind }) => {
      if (emote.take(client.sessionId)) {ctx.announce('emote', { id: client.sessionId, emote: kind });}
    },
    character: (client, request) => {
      const person = ctx.state.people.get(client.sessionId);
      if (person && character.take(client.sessionId)) {dress(person, request);}
    },
    pokeDuck: (_client, { id }) => ctx.ducks.poke(id),
    clock: (client) => {
      if (clock.take(client.sessionId)) {client.send('clock', { now: ctx.deps.now() } satisfies ServerMessages['clock']);}
    },
  };
}
