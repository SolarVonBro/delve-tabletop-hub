import { describe, expect, it, vi } from 'vitest';
import {
  createDocument,
  withTokenGroup,
  type ChatMessageDocument,
  type DamageRoll,
  type StructuredChatCardInput,
} from '@delve/shared';
import type { CombatDamageApplyInput, CombatDamageApplyResult } from '@delve/sdk';
import { applyCardDamage, applyTypedDamage, damageOfRoll, undoCardDamage, type DamageWorld } from './damageCards';

const part = (total: number) => ({
  type: 'fire',
  persistent: false,
  materials: [],
  kinds: ['damage' as const],
  formula: '2d6',
  total,
  undoubled: total,
  precision: 0,
  splash: 0,
  dice: [],
});
const damage: DamageRoll = { parts: [part(7), part(4)], total: 11 };
const request = { rollIndex: 0, multiplier: 1, addend: 0 };

function makeWorld(settings: Record<string, unknown> = {}, system = true) {
  const hero = createDocument('Actor', { name: 'Hero', type: 'character' });
  const ogre = createDocument('Actor', { name: 'Ogre', type: 'npc' });
  const heroToken = createDocument('Token', { name: 'Hero', actorId: hero.id, actorLink: true });
  const ogreToken = createDocument('Token', { name: 'Ogre', actorId: ogre.id });
  const actorOf = (id: string | null) => [hero, ogre].find((actor) => actor.id === id) ?? null;
  const posted: { card: StructuredChatCardInput; userId: string }[] = [];
  const result = (applied: number): CombatDamageApplyResult => ({
    applied,
    hpAfter: 5,
    instantDeath: false,
    text: '{actor} takes it.',
    persistent: [],
    details: ['Weakness'],
    breakdown: [],
    notes: [],
    warnings: ['Look out'],
    undo: { hp: applied },
    actorSystemPatch: { hp: 5 },
  });
  const applyDamage = vi.fn((input: CombatDamageApplyInput) =>
    result(typeof input.damage === 'number' ? input.damage : input.damage.total),
  );
  const undoDamage = vi.fn(() => ({ hpAfter: 12, message: 'Taken back', actorSystemPatch: { hp: 12 } }));
  const world = {
    automation: () => (system ? { applyDamage, undoDamage } : null),
    token: (id: string) => [heroToken, ogreToken].find((token) => token.id === id) ?? null,
    actorOfToken: (token: { actorId: string | null }) => actorOf(token.actorId),
    sourceOfToken: (token: { actorId: string | null }) => actorOf(token.actorId),
    actor: actorOf,
    source: actorOf,
    hasPlayerOwner: (actor: { id: string }) => actor.id === hero.id,
    setting: (key: string) => settings[key],
    locale: () => 'en',
    write: vi.fn(),
    settle: vi.fn(),
    hitPoints: () => ({ current: 10, max: 20 }),
    setHitPoints: (_token: unknown, value: number) => ({ actorSystemPatch: { hp: value } }),
    report: (_token: unknown, card: StructuredChatCardInput, userId: string) => posted.push({ card, userId }),
    gmIds: () => ['gm'],
    markUndone: vi.fn(),
    say: (key: string) => key,
  } as unknown as DamageWorld;
  const message = createDocument('ChatMessage', {
    author: 'gm',
    speaker: { scene: null, actor: ogre.id, token: ogreToken.id, alias: 'Ogre' },
    rolls: [
      {
        total: 11,
        damage,
        damageOptions: ['item:trait:fire'],
        damageBypass: { ignoredResistances: ['fire'] },
        degreeOfSuccess: 'criticalSuccess',
      },
    ],
  });
  return { world, message, posted, applyDamage, undoDamage, heroToken, ogreToken, ogre };
}

describe('damage of a chat card', () => {
  it('is halved by types, and healing has the sign of its multiplier', () => {
    const roll = { damage, total: 11 };
    expect(damageOfRoll(roll, { multiplier: 1, addend: 0 })).toMatchObject({ total: 11 });
    expect(damageOfRoll(roll, { multiplier: 0.5, addend: 0 })).toMatchObject({ total: 5 });
    expect(damageOfRoll(roll, { multiplier: 2, addend: 3 })).toMatchObject({ total: 25 });
    expect(damageOfRoll(roll, { multiplier: -1, addend: -3 })).toBe(-14);
    expect(damageOfRoll(roll, { multiplier: -1, addend: 30 })).toBe(0);
    expect(damageOfRoll({ total: 9 }, { multiplier: 0.5, addend: 0 })).toBe(4);
    expect(damageOfRoll({}, { multiplier: 1, addend: 0 })).toBeNull();
    expect(damageOfRoll(undefined, { multiplier: 1, addend: 0 })).toBeNull();
  });

  it('goes to every creature with what the roll was about, one report each', () => {
    const { world, message, posted, applyDamage, heroToken, ogreToken, ogre } = makeWorld();
    const tokenIds = [heroToken.id, ogreToken.id];
    expect(applyCardDamage(world, message, { ...request, tokenIds, shieldBlock: true }, 'ann')).toEqual([
      'Look out',
      'Look out',
    ]);
    expect(applyDamage.mock.calls[0]![0]).toMatchObject({
      target: { token: heroToken },
      origin: { actor: ogre },
      options: ['item:trait:fire'],
      bypass: { ignoredResistances: ['fire'] },
      outcome: 'criticalSuccess',
      shieldBlock: true,
    });
    expect(world.write).toHaveBeenCalledTimes(2);
    expect(posted.map(({ card, userId }) => [card.damageReport?.name, card.damageReport?.detailsForAll, userId])).toEqual([
      ['Hero', true, 'ann'],
      ['Ogre', undefined, 'ann'],
    ]);
    expect(posted[0]!.card).toMatchObject({ damageUndo: { hp: 11 } });
  });

  it('done to creatures of the GM is told to the GM alone when the world hides it', () => {
    const { world, message, posted, heroToken, ogreToken } = makeWorld({ metagameSecretDamage: true });
    void applyCardDamage(world, message, { ...request, tokenIds: [heroToken.id, ogreToken.id] }, 'gm');
    expect(posted.map(({ card }) => card.whisper)).toEqual([undefined, ['gm']]);
  });

  it('waits for effects from the compendium', async () => {
    const { world, message, posted, applyDamage, heroToken } = makeWorld();
    applyDamage.mockReturnValueOnce({ pending: Promise.resolve() } as never);
    await applyCardDamage(world, message, { ...request, tokenIds: [heroToken.id] }, 'gm');
    expect(applyDamage).toHaveBeenCalledTimes(2);
    expect(posted).toHaveLength(1);
  });

  it('typed over a token is exactly that much', () => {
    const { world, posted, applyDamage, heroToken } = makeWorld();
    void applyTypedDamage(world, heroToken.id, -4, 'gm');
    expect(applyDamage).toHaveBeenLastCalledWith(expect.objectContaining({ damage: -4, final: true }));
    expect(posted[0]!.card.damageReport?.healing).toBe(true);
  });

  it('is taken back once', () => {
    const { world, undoDamage, heroToken } = makeWorld();
    const report = (more: Record<string, unknown>): ChatMessageDocument =>
      createDocument('ChatMessage', {
        author: 'gm',
        rolls: [{ cardOnly: true, damageReport: { tokenId: heroToken.id, text: '' }, ...more }],
      });
    expect(undoCardDamage(world, report({}))).toBeNull();
    expect(undoCardDamage(world, report({ damageUndo: { hp: 4 }, undone: true }))).toBeNull();
    const message = report({ damageUndo: { hp: 4 } });
    expect(undoCardDamage(world, message)).toBe('Taken back');
    expect(undoDamage).toHaveBeenCalledWith(expect.objectContaining({ undo: { hp: 4 } }));
    expect(world.markUndone).toHaveBeenCalledWith(message.id);
  });

  it('changes hit points in a world without such a system', () => {
    const { world, message, posted, heroToken } = makeWorld({}, false);
    void applyCardDamage(world, message, { ...request, tokenIds: [heroToken.id] }, 'gm');
    expect(world.write).toHaveBeenCalledWith(heroToken, expect.objectContaining({ hpAfter: 0 }));
    expect(posted[0]!.card.damageUndo).toEqual({ hp: 10 });
  });

  it('applies area damage only once when multiple segments of the same troop are targeted', () => {
    const { world, message, posted, applyDamage, ogreToken } = makeWorld();
    const troopFlags = withTokenGroup({}, { id: 'troop-1', linked: false });
    const seg1 = createDocument('Token', { name: 'Troop', actorId: ogreToken.actorId, flags: troopFlags }, { id: 'seg1' });
    const seg2 = createDocument('Token', { name: 'Troop', actorId: ogreToken.actorId, flags: troopFlags }, { id: 'seg2' });
    const seg3 = createDocument('Token', { name: 'Troop', actorId: ogreToken.actorId, flags: troopFlags }, { id: 'seg3' });
    const troopWorld = {
      ...world,
      token: (id: string) => [seg1, seg2, seg3].find((t) => t.id === id) ?? null,
    } as unknown as DamageWorld;
    void applyCardDamage(troopWorld, message, { ...request, tokenIds: ['seg1', 'seg2', 'seg3'] }, 'gm');
    expect(applyDamage).toHaveBeenCalledTimes(1);
    expect(posted).toHaveLength(1);
  });
});
