import { describe, expect, it } from 'vitest';
import type { GameClock } from '@delve/sdk';
import type { ItemDocument } from '@delve/shared';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { remainingSeconds, trackEffects } from './effectClock.js';

/** Initiative order: fighter 20, ogre 15, rogue 10. */
const ORDER = [
  { tokenId: 'fighter', actorId: 'a-fighter', linked: true, initiative: 20 },
  { tokenId: 'ogre', actorId: 'a-ogre', linked: false, initiative: 15 },
  { tokenId: 'rogue', actorId: 'a-rogue', linked: true, initiative: 10 },
];
const at = (round: number, turn: number): GameClock => ({
  worldTime: 1_000 + (round - 1) * 6,
  combat: { combatants: ORDER, turn },
});
const outside = (worldTime: number): GameClock => ({ worldTime, combat: null });

const effect = (
  duration: Record<string, unknown>,
  { origin = 'fighter', flags = {} }: { origin?: string; flags?: Record<string, unknown> } = {},
): ItemDocument => {
  const item = createPf2eItem('effect', 'Effect', {
    duration: { value: 1, unit: 'rounds', expiry: 'turn-start', sustained: false, ...duration },
  } as never);
  return {
    ...item,
    system: { ...item.system, context: { origin: { token: origin, actor: `a-${origin}` } } },
    flags: { ...item.flags, pf2e: flags },
  };
};

/** Follows one effect from the moment it was made; says when it was gone. */
function goneAt(item: ItemDocument, start: GameClock, moments: readonly [string, GameClock][]): string | null {
  const actor = { ...createPf2eActor('npc', 'Ogre', {}), items: [item] };
  const track = (clock: GameClock) =>
    trackEffects({ actor, token: null, conditions: ['grabbed'], clock });
  actor.items = [...(track(start)?.items ?? actor.items)];
  for (const [name, clock] of moments) {
    if (track(clock)?.removeItemIds.includes(item.id)) return name;
  }
  return null;
}

const TURNS: readonly [string, GameClock][] = [
  ['1 ogre', at(1, 1)],
  ['1 rogue', at(1, 2)],
  ['2 fighter', at(2, 0)],
  ['2 ogre', at(2, 1)],
  ['2 rogue', at(2, 2)],
  ['3 fighter', at(3, 0)],
];

describe('durations in an encounter', () => {
  it('end where the system ends them', () => {
    const gone = (duration: Record<string, unknown>) => goneAt(effect(duration), at(1, 0), TURNS);
    expect(gone({ value: 0, expiry: 'turn-end' })).toBe('1 ogre');
    expect(gone({ value: 1, expiry: 'turn-start' })).toBe('2 fighter');
    expect(gone({ value: 1, expiry: 'turn-end' })).toBe('2 ogre');
    expect(gone({ value: 0, expiry: 'round-end' })).toBe('2 fighter');
    expect(gone({ value: 1, unit: 'minutes' })).toBeNull();
    expect(gone({ value: -1, unit: 'unlimited' })).toBeNull();
  });

  it('are counted by the turns of the creature that made the effect', () => {
    const byRogue = effect({ value: 1, expiry: 'turn-start' }, { origin: 'rogue' });
    expect(goneAt(byRogue, at(1, 0), TURNS)).toBe('2 rogue');
    // The next turn of the rogue is still to come in this round
    const nextTurn = effect(
      { value: 1, expiry: 'turn-start' },
      { origin: 'rogue', flags: { untilNextTurn: true } },
    );
    expect(goneAt(nextTurn, at(1, 0), TURNS)).toBe('1 rogue');
  });

  it('take the condition they measure along, unless somebody else holds the creature', () => {
    const hold = (origin: string, value: number) =>
      effect({ value, expiry: 'turn-end' }, { origin, flags: { timedCondition: 'grabbed' } });
    const actor = { ...createPf2eActor('npc', 'Ogre', {}), items: [hold('fighter', 1), hold('rogue', 1)] };
    const track = (clock: GameClock, conditions = ['grabbed']) =>
      trackEffects({ actor, token: null, conditions, clock, getSetting: () => false });
    actor.items = [...track(at(1, 0))!.items];
    const [first, second] = actor.items;

    const one = track(at(2, 1))!;
    expect([one.removeItemIds, one.endConditions]).toEqual([[first!.id], []]);
    actor.items = [second!];
    expect(track(at(3, 0))).toMatchObject({ endConditions: ['grabbed'], removeItemIds: [second!.id] });
    // The condition was taken off by hand
    expect(track(at(2, 1), [])).toMatchObject({ endConditions: [], removeItemIds: [second!.id] });
  });
});

describe('durations outside of encounters', () => {
  it('follow the clock of the world', () => {
    const later = (seconds: number): [string, GameClock][] => [[`+${seconds}`, outside(1_000 + seconds)]];
    const minute = effect({ value: 1, unit: 'minutes' });
    expect(goneAt(minute, outside(1_000), later(59))).toBeNull();
    expect(goneAt(minute, outside(1_000), later(60))).toBe('+60');
    // "Until the end of the turn" lasts until time moves on
    const turn = effect({ value: 0, expiry: 'turn-end' });
    expect(goneAt(turn, outside(1_000), later(0))).toBeNull();
    expect(goneAt(turn, outside(1_000), later(6))).toBe('+6');
  });

  it('begin anew for a copy, and once for the effect itself', () => {
    const actor = { ...createPf2eActor('npc', 'Ogre', {}), items: [effect({ value: 2 })] };
    const track = (time: number) =>
      trackEffects({ actor, token: null, conditions: [], clock: outside(time) });
    actor.items = [...track(1_000)!.items];
    expect(track(1_006)).toBeNull();
    expect(remainingSeconds(actor.items[0]!, 1_006)).toBe(6);
    actor.items = [{ ...actor.items[0]!, id: 'copy' }];
    actor.items = [...track(1_006)!.items];
    expect(remainingSeconds(actor.items[0]!, 1_006)).toBe(12);
  });

  it('only stop working when the world keeps expired effects, and end with the encounter', () => {
    const actor = { ...createPf2eActor('npc', 'Ogre', {}), items: [effect({ value: 1 })] };
    const keep = { actor, token: null, conditions: [], getSetting: () => false };
    actor.items = [...trackEffects({ ...keep, clock: outside(1_000) })!.items];
    const [expired] = trackEffects({ ...keep, clock: outside(1_010) })!.items;
    expect(expired?.system.expired).toBe(true);
    actor.items = [expired!];
    // Time was set back
    expect(trackEffects({ ...keep, clock: outside(1_000) })!.items[0]?.system.expired).toBe(false);

    actor.items = [effect({ value: -1, unit: 'encounter' })];
    const ended = { ...outside(1_000), encounterEnded: true };
    expect(trackEffects({ ...keep, clock: ended })).toBeNull();
    expect(
      trackEffects({ actor, token: null, conditions: [], clock: ended })?.removeItemIds,
    ).toHaveLength(1);
  });
});
