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
  completeCheck,
  completePlayerCard,
  mergeModifiers,
  undoOutcome,
  type CheckWorld,
} from './checkOutcomes';

const effect = (id: string): ItemDocument => createDocument('Item', { name: id, type: 'effect' }, { id });

function makeWorld(result: () => CheckOutcomeResult | null, manualTarget = {}) {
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
  const calls = { setConditions: vi.fn(), changeItems: vi.fn() };
  const actorOf = (tok: TokenDocument): ActorDocument => (tok.actorId === hero.id ? hero : ogre);
  const automation = {
    resolveCheck: () => ({ dc: 18, dcHidden: true, ...manualTarget }),
    resolveCheckOutcome: result,
  } as unknown as CombatAutomationProvider;
  const world: CheckWorld = {
    automation: () => automation,
    token: (id) => tokens.find((tok) => tok.id === id) ?? null,
    sceneOf: () => ({ tokens, gridSize: 100, gridDistance: 5 }),
    actorOfToken: actorOf,
    sourceOfToken: actorOf,
    actor: (id) => [hero, ogre].find((a) => a.id === id) ?? null,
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

describe('roll of a player on the host', () => {
  it('gets the hidden DC and the modifiers of the target', () => {
    const { world, self, target, hero } = makeWorld(grabbed, {
      modifiers: [{ slug: 'weak', label: 'Weak', type: 'circumstance', modifier: 2, enabled: true }],
    });
    const card = {
      title: 'Grapple',
      kind: 'skill' as const,
      check: { action: 'grapple' },
      modifiers: [],
    };
    const roll = { formula: '1d20 + 7', card };
    const done = completePlayerCard(world, roll, { token: self, actor: hero }, target);
    expect(done.formula).toBe('1d20 + 9');
    expect(done.card).toMatchObject({ dc: 18, dcHidden: true, targetName: 'Ogre' });
    // A reroll carries the modifier already
    const again = completePlayerCard(world, done, { token: self, actor: hero }, target);
    expect(again.formula).toBe('1d20 + 9');
  });

  it('adds to a formula and never stacks bonuses of one type', () => {
    expect(addToFormula('1d20 + 7', -9)).toBe('1d20 - 2');
    expect(addToFormula('1d20 - 2', 2)).toBe('1d20');
    expect(addToFormula('2d20kh1', 3)).toBe('2d20kh1 + 3');
    const entry = (modifier: number) => ({ label: `m${modifier}`, type: 'item', modifier, enabled: true });
    const merge = (value: number) =>
      mergeModifiers([entry(2)], [entry(value)], (m) => m.modifier, (m) => m as ReturnType<typeof entry>).delta;
    expect([merge(1), merge(3), merge(-1)]).toEqual([0, 1, -1]);
  });
});

describe('saving throw from a spell card', () => {
  const button = { label: 'Reflex', actionId: 'card:save:reflex', bySelected: true, dc: 17 };

  it('takes the DC from the card and hides it from the players while the world does', () => {
    const { world } = makeWorld(() => null);
    const card = createDocument('ChatMessage', {
      author: 'gm',
      rolls: [{ cardOnly: true, actions: cardActions(world, [button]) }],
    });
    const known: CheckWorld = { ...world, message: (id) => (id === card.id ? card : null) };
    const save = (messageId: string) =>
      completeCheck(
        known,
        {
          kind: 'save',
          check: { action: 'card', card: { messageId, actionId: button.actionId } },
        },
        { token: null, actor: null },
        null,
      );
    expect(save(card.id)).toMatchObject({ dc: 17, dcHidden: true, targetName: null });
    expect(save('gone').dc).toBeUndefined();
    const open = { setting: (key: string) => key === 'metagameShowDcs' };
    expect(cardActions(open, [button])).toEqual([button]);
  });
});
