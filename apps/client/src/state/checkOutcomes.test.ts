import { describe, expect, it, vi } from 'vitest';
import {
  createDocument,
  type ActorDocument,
  type ItemDocument,
  type TokenDocument,
} from '@delve/shared';
import type { CheckOutcomeResult, CombatAutomationProvider } from '@delve/sdk';
import {
  addToFormula,
  applyOutcome,
  cardActions,
  cardButton,
  endSpentEffects,
  undoOutcome,
  type CheckWorld,
} from './checkOutcomes';

const effect = (id: string): ItemDocument => createDocument('Item', { name: id, type: 'effect' }, { id });

function makeWorld(result: () => CheckOutcomeResult | null) {
  const hero = createDocument('Actor', { name: 'Hero', type: 'character' });
  const ogre = createDocument('Actor', {
    name: 'Ogre',
    type: 'npc',
    system: { conditions: { frightened: 1 } },
    items: [effect('old')],
  });
  const tokens: TokenDocument[] = [
    createDocument('Token', { name: 'Hero', actorId: hero.id }),
    createDocument('Token', { name: 'Ogre', actorId: ogre.id, statusEffects: ['prone'] }),
  ];
  const calls = {
    setConditions: vi.fn(),
    setSystem: vi.fn(),
    changeItems: vi.fn(),
    changeActorItems: vi.fn(),
  };
  const actorOf = (tok: TokenDocument): ActorDocument => (tok.actorId === hero.id ? hero : ogre);
  const automation = {
    resolveCheckOutcome: result,
  } as unknown as CombatAutomationProvider;
  const world: CheckWorld = {
    automation: () => automation,
    token: (id) => tokens.find((tok) => tok.id === id) ?? null,
    sceneOf: () => ({ tokens, gridSize: 100, gridDistance: 5 }),
    actorOfToken: actorOf,
    sourceOfToken: actorOf,
    actor: (id) => [hero, ogre].find((a) => a.id === id) ?? null,
    source: (id) => [hero, ogre].find((a) => a.id === id) ?? null,
    message: () => null,
    hasPlayerOwner: (actor) => actor.id === hero.id,
    setting: () => undefined,
    locale: () => 'en',
    ...calls,
  };
  const [self, target] = tokens as [TokenDocument, TokenDocument];
  const message = (roll: Record<string, unknown> = {}) =>
    createDocument('ChatMessage', {
      author: 'u1',
      speaker: { scene: null, actor: hero.id, token: self.id, alias: 'Hero' },
      rolls: [
        {
          total: 25,
          degreeOfSuccess: 'success',
          check: { action: 'grapple' },
          targetTokenId: target.id,
          ...roll,
        },
      ],
    });
  return { world, calls, message, self, target, hero };
}

const grabbed = (): CheckOutcomeResult => ({
  lines: ['Target: Grabbed'],
  changes: [
    {
      who: 'target',
      conditions: { grabbed: true, prone: null, frightened: 2 },
      addItems: [effect('new')],
      removeItemIds: ['old'],
    },
  ],
});

describe('result of a check', () => {
  it('changes the target and takes everything back on Undo', async () => {
    const { world, calls, message, target } = makeWorld(grabbed);
    const done = await applyOutcome(world, message());
    expect(done?.report).toEqual({ lines: ['Target: Grabbed'] });
    expect(calls.setConditions).toHaveBeenCalledWith(target, grabbed().changes[0]!.conditions);

    Object.values(calls).forEach((fn) => fn.mockClear());
    const undo = message({ outcome: done!.report, outcomeUndo: done!.undo });
    expect(undoOutcome(world, undo)).toBe(true);
    expect(calls.setConditions).toHaveBeenCalledWith(target, {
      grabbed: null,
      prone: true,
      frightened: 1,
    });
    const [, back, gone] = calls.changeItems.mock.calls[0]!;
    expect([back.map((it: ItemDocument) => it.id), gone]).toEqual([['old'], ['new']]);

    const undone = message({ outcome: { lines: [], undone: true }, outcomeUndo: done!.undo });
    expect(undoOutcome(world, undone)).toBe(false);
  });

  it('changes the system data of the creature, and Undo keeps what was added since', async () => {
    const { world, calls, message, self, hero } = makeWorld(() => ({
      lines: ['Persistent damage ended: fire'],
      changes: [{ who: 'self', system: { persistentDamage: [] } }],
    }));
    hero.system.persistentDamage = [{ id: 'fire' }];
    const done = await applyOutcome(world, message());
    expect(calls.setSystem).toHaveBeenCalledWith(self, { persistentDamage: [] });

    hero.system.persistentDamage = [{ id: 'bleed' }];
    undoOutcome(world, message({ outcome: done!.report, outcomeUndo: done!.undo }));
    expect(calls.setSystem).toHaveBeenLastCalledWith(self, {
      persistentDamage: [{ id: 'bleed' }, { id: 'fire' }],
    });
  });

  it('gives items to an actor that has no token, and takes them back', async () => {
    const { world, calls, message, hero } = makeWorld(() => ({
      lines: ['Tricked'],
      changes: [{ who: 'self', addItems: [effect('tricked')], conditions: { prone: true } }],
    }));
    const said = (roll: Record<string, unknown> = {}) => {
      const msg = message(roll);
      return { ...msg, speaker: { ...msg.speaker, token: null } };
    };
    const done = await applyOutcome(world, said());
    expect(calls.changeActorItems).toHaveBeenCalledWith(hero.id, [effect('tricked')].map((it) => expect.objectContaining({ name: it.name })), []);
    expect(calls.setConditions).not.toHaveBeenCalled();
    undoOutcome(world, said({ outcome: done!.report, outcomeUndo: done!.undo }));
    expect(calls.changeActorItems).toHaveBeenLastCalledWith(hero.id, [], ['tricked']);
  });

  it('waits for the GM after a blind roll or when the world applies nothing by itself', async () => {
    const { world, calls, message } = makeWorld(grabbed);
    const held = await applyOutcome(world, message(), { hold: true });
    expect(held).toMatchObject({ report: { pending: true }, undo: [] });
    expect(calls.setConditions).not.toHaveBeenCalled();
    await applyOutcome(world, message(), { hold: true, confirmed: true });
    expect(calls.setConditions).toHaveBeenCalledTimes(1);

    const manual = makeWorld(() => ({ ...grabbed(), manual: true }));
    expect((await applyOutcome(manual.world, manual.message()))?.report?.pending).toBe(true);
  });

  it('loads missing effects first and ignores messages without a check', async () => {
    let loaded = false;
    const pending = Promise.resolve().then(() => {
      loaded = true;
    });
    const { world, message, calls } = makeWorld(() =>
      loaded ? grabbed() : { changes: [], lines: [], pending },
    );
    expect((await applyOutcome(world, message()))?.report?.lines).toEqual(['Target: Grabbed']);
    expect(calls.setConditions).toHaveBeenCalledTimes(1);
    expect(await applyOutcome(world, message({ check: undefined }))).toBeNull();
  });
});

it('ends the effects a roll used up, with a token or without one', () => {
  const { world, calls, message, self, hero } = makeWorld(() => null);
  endSpentEffects(world, message({ spentItems: ['luck'] }));
  expect(calls.changeItems).toHaveBeenCalledWith(self, [], ['luck']);
  const alone = message({ spentItems: ['luck'] });
  endSpentEffects(world, { ...alone, speaker: { ...alone.speaker, token: null } });
  expect(calls.changeActorItems).toHaveBeenCalledWith(hero.id, [], ['luck']);
  endSpentEffects(world, message());
  expect(calls.changeItems).toHaveBeenCalledTimes(1);
});

describe('modifiers of a roll', () => {
  it('adds to a formula', () => {
    expect(addToFormula('1d20 + 7', -9)).toBe('1d20 - 2');
    expect(addToFormula('1d20 - 2', 2)).toBe('1d20');
    expect(addToFormula('2d20kh1', 3)).toBe('2d20kh1 + 3');
  });
});

describe('saving throw from a spell card', () => {
  const button = { label: 'Reflex', actionId: 'card:save:reflex', bySelected: true, dc: 17 };

  it('keeps the DC on the card and hides it from the players while the world does', () => {
    const { world } = makeWorld(() => null);
    const card = createDocument('ChatMessage', {
      author: 'gm',
      rolls: [{ cardOnly: true, actions: cardActions(world, null, [button]) }],
    });
    expect(cardButton(card, button.actionId)).toEqual({ ...button, dcHidden: true });
    expect(cardButton(null, button.actionId)).toBeNull();
    const open = { ...world, setting: (key: string) => key === 'metagameShowDcs' };
    expect(cardActions(open, null, [button])).toEqual([button]);
    // Everybody knows the DC of a creature of a player
    const hero = createDocument('Actor', { name: 'Hero', type: 'character' });
    expect(cardActions({ ...world, hasPlayerOwner: () => true }, hero, [button])).toEqual([button]);
  });
});
