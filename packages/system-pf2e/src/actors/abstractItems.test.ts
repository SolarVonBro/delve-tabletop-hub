import { describe, expect, it } from 'vitest';
import type { TokenHudInteractionResult, TokenHudViewerContext } from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import { buildRollOptions } from '../rules/modifiers/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { attackEffectOptions } from './attackEffects.js';
import { preparePf2eActor, type NpcDerivedData } from './index.js';

type Raw = Record<string, unknown>;
const traits = (...value: string[]) => ({ value, rarity: 'common' });
const item = (type: string, id: string, system: Raw = {}): ItemDocument =>
  createPf2eItem(type as 'feat', id, system, { id });
const npc = (items: ItemDocument[], system: Raw = {}): ActorDocument =>
  createPf2eActor('npc', 'Fiend', { details: { level: 5 }, ...system } as never, items);
const hero = (items: ItemDocument[], system: Raw = {}): ActorDocument =>
  createPf2eActor('character', 'Hero', { details: { level: 1 }, ...system } as never, items);
const run = (actor: ActorDocument, id: string, viewer?: TokenHudViewerContext) =>
  PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, id, 'en', viewer) as TokenHudInteractionResult;
const strikeOf = (actor: ActorDocument) =>
  (preparePf2eActor(actor).system.derived as NpcDerivedData).strikes[0]!;
const attack = (system: Raw = {}): ItemDocument =>
  item('melee', 'claw', {
    bonus: 12,
    damageRolls: [{ damage: '2d6+4', damageType: 'slashing' }],
    ...system,
  });

describe('attacks of creatures', () => {
  it('without the multiple attack penalty are made only once', () => {
    const usual = npc([attack()]);
    expect(strikeOf(usual).map).toEqual([0, -5, -10]);
    expect(run(usual, 'strike-attack:claw:2').rollRequest).toMatchObject({ check: { map: 2 } });

    const free = npc([attack({ subjectToMAP: false })]);
    expect(strikeOf(free).map).toEqual([0]);
    const { rollRequest } = run(free, 'strike-attack:claw:2');
    expect(rollRequest!.formula).toBe('1d20 + 12');
    expect(rollRequest!.check).not.toHaveProperty('map');
  });

  it('bleed for a while whatever the document says', () => {
    const rolls = [
      { damage: '1d6', damageType: 'slashing' },
      { damage: '1d4', damageType: 'bleed', category: null },
    ];
    const strike = strikeOf(npc([attack({ damageRolls: rolls })]));
    expect(strike.damageRolls[1]).toMatchObject({ damageType: 'bleed', category: 'persistent' });
  });

  it('become holy or unholy with their creature', () => {
    const sanctified = attack({ traits: traits('sanctified') });
    const fiend = (...own: string[]) =>
      strikeOf(npc([sanctified], { traits: traits('fiend', ...own) })).traits;
    expect(fiend('unholy')).toContain('unholy');
    expect(fiend('holy', 'unholy')).not.toContain('holy');
    expect(fiend()).toEqual(['sanctified']);
  });

  it('name the abilities and consumables of the creature among their effects', () => {
    const own = npc([item('action', 'Swallow Whole'), item('weapon', 'Club')]);
    const slugs = attackEffectOptions(own, 'en').map((it) => it.value);
    expect(slugs).toContain('swallow-whole');
    expect(slugs).toContain('improved-grab');
    expect(slugs).not.toContain('club');
    expect(attackEffectOptions(null, 'ru')).toHaveLength(9);
  });
});

describe('options of actions and feats', () => {
  it('tell what they cost and whether they are limited', () => {
    const options = (it: ItemDocument) => [...buildRollOptions({ item: it })];
    const daily = { value: 1, max: 1, per: 'day' };
    const breath = item('action', 'breath', { actionType: 'action', actions: 2, frequency: daily });
    expect(options(breath)).toEqual(
      expect.arrayContaining([
        'item:action:type:action',
        'item:action:cost:2',
        'item:frequency:limited',
      ]),
    );
    const last = item('action', 'last', { actionType: 'reaction', actions: null, deathNote: true });
    expect(options(last)).toEqual(
      expect.arrayContaining(['item:action:cost:1', 'item:frequency:limited']),
    );
    const feat = item('feat', 'feat', { actionType: 'passive', frequency: daily });
    expect(options(feat).filter((it) => /^item:(?:action|frequency)/.test(it))).toEqual([]);
  });
});

describe('features that a subclass puts out of use', () => {
  it('are found by their name and by their source, and never are the subclass itself', () => {
    const feature = (id: string, sourceId: string, system: Raw = {}): ItemDocument => ({
      ...item('feat', id, { category: 'classfeature', level: 1, ...system }),
      flags: { core: { sourceId } },
    });
    const pack = 'Compendium.pf2e.classfeatures.Item.';
    const refs = { suppressedFeatures: [`${pack}Order Spells`, `${pack}abc`, `${pack}self`] };
    const rules = (value: number) => [
      { key: 'FlatModifier', selector: 'ac', type: 'untyped', value },
    ];
    const items = [
      feature('Order Spells', `${pack}x`, { rules: rules(1) }),
      feature('Doctrine', `${pack}abc`, { rules: rules(10) }),
      feature('Battle Creed', `${pack}self`, { subfeatures: refs, rules: rules(100) }),
    ];
    const ac = (own: ItemDocument[]) =>
      (preparePf2eActor(hero(own)).system.derived as { ac: { totalModifier: number } }).ac
        .totalModifier;
    expect(ac(items) - ac([])).toBe(100);
  });
});

describe('an effect made in the world', () => {
  const own = item('effect', 'fury', { duration: { value: 1, unit: 'minutes' } });
  const actor = hero([
    item('action', 'rage', {
      actionType: 'action',
      actions: 1,
      selfEffect: { uuid: 'Item.fury', name: 'fury' },
    }),
  ]);

  it('is put on whoever uses the action', () => {
    const viewer = { getWorldItems: () => [own] };
    const used = run(actor, 'use-on-sheet:rage', viewer);
    const applied = run(actor, used.chatCard!.actions![0]!.actionId, viewer);
    const added = applied.actorItemsPatch!.find((it) => it.type === 'effect')!;
    expect(added.name).toBe('fury');
    expect(added.flags).toMatchObject({ core: { sourceId: 'Item.fury' } });
  });

  it('is not given to somebody who has no access to it, and they learn why', () => {
    const viewer = { getWorldItems: () => [] };
    const used = run(actor, 'use-on-sheet:rage', viewer);
    const result = run(actor, used.chatCard!.actions![0]!.actionId, viewer);
    expect(result.actorItemsPatch).toBeUndefined();
    expect(JSON.stringify(result)).toContain('not shared with you');
  });

  it('is not given by something passive', () => {
    const passive = hero([
      item('action', 'aura', {
        actionType: 'passive',
        actions: null,
        selfEffect: { uuid: 'Item.fury', name: 'fury' },
      }),
    ]);
    const used = run(passive, 'use-on-sheet:aura', { getWorldItems: () => [own] });
    expect(used.chatCard?.actions ?? []).toEqual([]);
  });
});
