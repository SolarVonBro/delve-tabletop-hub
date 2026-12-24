import { describe, expect, it, vi } from 'vitest';
import {
  cardOfMessage,
  ChatController,
  createDocument,
  DiceEngine,
  SequenceRandomSource,
  USER_ROLES,
  type RerollRecord,
  type StructuredRollInput,
} from '@delve/shared';
import type { CheckPrepareInput, PreparedCheck, RerollResource } from '@delve/sdk';
import type { CheckWorld } from './checkOutcomes';
import { isRerollable, rerollMessage, rerollResources, type RerollWorld } from './rerolls';

const HERO: RerollResource = {
  id: 'hero-points', label: 'Reroll', button: 'HP', spent: 'Used a Hero Point', icon: 'sparkles', payerId: '',
};

function setup(rolls: number[], card: Partial<StructuredRollInput> = {}, points = 1) {
  const hero = createDocument('Actor', { name: 'Hero', type: 'character', system: { points } });
  const chat = new ChatController({ diceEngine: new DiceEngine(new SequenceRandomSource(rolls)) });
  const said = chat.postStructuredRoll(
    {
      label: 'Sword',
      formula: '1d20 + 7',
      kind: 'attack',
      dc: 20,
      check: { action: 'strike', item: 'w1' },
      modifiers: [
        { label: 'Strength', value: 4, type: 'ability', slug: 'str' },
        { label: 'Trained', value: 3, type: 'proficiency', slug: 'martial' },
      ],
      notes: [{ text: 'Hurts', outcomes: ['success'] }],
      rollMode: 'gmroll',
      ...card,
    },
    { author: { id: 'u1', name: 'Player', role: USER_ROLES.PLAYER }, speaker: { actor: hero.id, alias: 'Hero' } },
  );
  const prepareCheck = vi.fn(({ dc }: CheckPrepareInput) => ({
    settle: ({ total }: { total: number }) => ({ degree: total >= dc! ? 'success' : 'failure', notes: [{ text: 'Hurts' }] }),
  }) as unknown as PreparedCheck);
  const payReroll = vi.fn(({ payer, modifiers }) => ({
    system: { ...payer.system, points: payer.system.points - 1 },
    ...(points === 9 ? { modifiers: [...modifiers.slice(0, 1), { label: 'Mythic', type: 'proficiency', modifier: 14 }], bonus: 11 } : {}),
  }));
  const checks = {
    automation: () => ({
      prepareCheck,
      payReroll,
      rerollResources: ({ actor }: { actor: typeof hero }) =>
        Number(actor.system.points) > 0 ? [{ ...HERO, payerId: actor.id }] : [],
    }),
    message: (id: string) => chat.getMessage(id),
    source: (id: string) => (id === hero.id ? hero : null),
    actor: (id: string) => (id === hero.id ? hero : null),
    token: () => null,
    hasPlayerOwner: () => true,
    setting: () => undefined,
    locale: () => 'en',
  } as unknown as CheckWorld;
  const world: RerollWorld = {
    checks,
    chat,
    setActorSystem: (_id, system) => void (hero.system = system as typeof hero.system),
    takeBack: vi.fn(),
    say: (key, values) => [key, values?.['name']].filter(Boolean).join(':'),
  };
  return { chat, said, hero, world, prepareCheck, rolled: vi.fn() };
}
const only = (chat: ChatController) => {
  const messages = chat.getAllMessages();
  expect(messages).toHaveLength(1);
  const card = cardOfMessage(messages[0]!)!;
  return { message: messages[0]!, card, reroll: card['reroll'] as RerollRecord };
};

describe('a check rolled again', () => {
  it('spends the point and takes the place of the old message', async () => {
    const { chat, said, hero, world, prepareCheck, rolled } = setup([5, 15]);
    expect(await rerollMessage(world, said.id, { resource: 'hero-points' }, rolled)).toBeNull();
    const { message, card, reroll } = only(chat);
    expect(message).toMatchObject({ author: 'u1', flavor: 'Sword', rollMode: 'gmroll', speaker: { alias: 'Hero' } });
    expect(message.id).not.toBe(said.id);
    expect(card).toMatchObject({ total: 22, formula: '1d20 + 7', dc: 20, degreeOfSuccess: 'success', kind: 'attack' });
    expect(reroll).toMatchObject({ kept: 'new', text: 'Used a Hero Point', icon: 'sparkles', other: { total: 12 } });
    expect(hero.system.points).toBe(0);
    expect(prepareCheck.mock.lastCall![0]).toMatchObject({ reroll: { resource: 'hero-points' }, dc: 20 });
    expect(world.takeBack).toHaveBeenCalledWith(expect.objectContaining({ id: said.id }));
    expect(rolled).toHaveBeenCalledWith(expect.objectContaining({ id: message.id }));
    // Nothing is rolled a third time
    expect(isRerollable(message)).toBe(false);
    expect(await rerollMessage(world, message.id, {}, rolled)).toBeNull();
    expect(only(chat).message.id).toBe(message.id);
  });

  it('keeps the old result, and what it did, when that is the wish', () => {
    const { chat, said, world, rolled } = setup([15, 5]);
    void rerollMessage(world, said.id, { keep: 'higher' }, rolled);
    const { card, reroll } = only(chat);
    expect([card['total'], card['degreeOfSuccess'], reroll.kept, reroll.other['total']]).toEqual([22, 'success', 'old', 12]);
    expect(reroll.text).toBe('higher');
    expect(world.takeBack).not.toHaveBeenCalled();
    expect(rolled).not.toHaveBeenCalled();
    const lower = setup([15, 5]);
    void rerollMessage(lower.world, lower.said.id, { keep: 'lower' }, lower.rolled);
    expect(only(lower.chat).card['total']).toBe(12);
    expect(lower.rolled).toHaveBeenCalledTimes(1);
  });

  it('counts with the modifiers the point brings', () => {
    const { chat, said, world, rolled } = setup([5, 10], {}, 9);
    void rerollMessage(world, said.id, { resource: 'hero-points' }, rolled);
    const { card, reroll } = only(chat);
    expect([card['formula'], card['total'], reroll.changed]).toEqual(['1d20 + 18', 28, true]);
    expect((card['modifiers'] as { label: string }[]).map((m) => m.label)).toEqual(['Strength', 'Mythic']);
  });

  it('is refused without a point, and for dice that are no single check', () => {
    const { chat, said, world, rolled } = setup([5, 15], {}, 0);
    expect(rerollResources(world.checks, said)).toEqual([]);
    expect(rerollMessage(world, said.id, { resource: 'hero-points' }, rolled)).toBe('noPoints:Hero');
    expect(only(chat).message.id).toBe(said.id);
    expect(isRerollable(setup([5, 6], { formula: '2d20kh1 + 7' }).said)).toBe(false);
    expect(isRerollable(setup([5], { formula: '1d20', kind: 'damage' }).said)).toBe(false);
    expect(isRerollable(said)).toBe(true);
  });
});
