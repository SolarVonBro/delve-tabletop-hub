import { describe, expect, it } from 'vitest';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { extractActiveEffects, getRemainingDurationLabel } from './effects.js';
import { PF2E_TOKEN_HUD_PROVIDER } from './pf2eHudProvider.js';

function actorWith(items: ItemDocument[]): ActorDocument {
  return createPf2eActor('character', 'Hero', {}, items);
}
function act(actor: ActorDocument, id: string, locale: 'ru' | 'en' = 'en') {
  return PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, id, locale);
}
function effect(system: Record<string, unknown>, id = 'eff'): ItemDocument {
  return createPf2eItem('effect', 'Rage', system, { id });
}
const badgeValue = (items: ItemDocument[] | undefined, id = 'eff'): unknown =>
  (items?.find((i) => i.id === id)?.system.badge as { value?: unknown } | undefined)?.value;

describe('recovery from persistent damage', () => {
  const change = (more: Record<string, unknown>) => ({
    key: 'ItemAlteration',
    itemType: 'condition',
    property: 'pd-recovery-dc',
    ...more,
  });
  const hero = (badge: number): ActorDocument => {
    const fever = effect({
      badge: { type: 'counter', value: badge },
      rules: [
        change({
          mode: 'add',
          value: 5,
          predicate: ['item:damage:type:bleed', { gte: ['parent:badge:value', 3] }],
        }),
        change({ mode: 'downgrade', value: 10, predicate: ['item:damage:type:fire'] }),
      ],
    });
    const persistentDamage = [
      { id: 'cut', formula: '1d6', damageType: 'bleed', dc: 15 },
      { id: 'burn', formula: '1d4', damageType: 'fire', dc: 15 },
    ];
    const conditions = { 'persistent-damage': true };
    const base = actorWith([fever]);
    return { ...base, system: { ...base.system, persistentDamage, conditions } };
  };
  const dcs = (actor: ActorDocument): unknown[] =>
    ['cut', 'burn'].map((id) => {
      const result = act(actor, `persistent-recovery:${id}`);
      return (result as { rollRequest?: { dc?: number } } | null)?.rollRequest?.dc;
    });

  it('follows the rules about the kind of damage and the badge of their effect', () => {
    expect(dcs(hero(1))).toEqual([15, 10]);
    expect(dcs(hero(3))).toEqual([20, 10]);
  });

  it('leaves the written DC as it is', () => {
    const result = act(hero(3), 'remove-persistent:fire') as {
      actorSystemPatch: { persistentDamage: unknown };
    };
    expect(result.actorSystemPatch.persistentDamage).toMatchObject([{ id: 'cut', dc: 15 }]);
  });
});

describe('effects panel data', () => {
  it('uses the Foundry thresholds for the remaining duration in both locales', () => {
    const label = (value: number, unit: string, locale: 'ru' | 'en' = 'en', extra = {}) =>
      getRemainingDurationLabel(effect({ duration: { value, unit, ...extra } }), locale);
    expect(label(3, 'rounds')).toBe('3 rounds remaining');
    expect(label(1, 'rounds')).toBe('1 round remaining');
    expect(label(1, 'minutes')).toBe('10 rounds remaining');
    expect(label(10, 'minutes')).toBe('10 minutes remaining');
    expect(label(1, 'hours')).toBe('60 minutes remaining');
    expect(label(8, 'hours')).toBe('8 hours remaining');
    expect(label(2, 'days')).toBe('2 days remaining');
    expect(label(14, 'days')).toBe('2 weeks remaining');
    expect(label(-1, 'unlimited')).toBe('Unlimited duration');
    expect(label(-1, 'encounter')).toBe('Until encounter ends');
    expect(label(0, 'rounds', 'en', { expiry: 'turn-end' })).toContain('expires end of initiative');
    expect(label(3, 'rounds', 'ru')).toBe('Осталось раундов: 3');
    expect(getRemainingDurationLabel(effect({ expired: true }), 'en')).toBe('Expired');
  });

  it('describes effects and afflictions with their actions', () => {
    const [eff, aff] = extractActiveEffects(
      actorWith([
        effect({
          description: '<p>Angry</p>',
          badge: { type: 'counter', value: 2 },
          duration: { value: 3, unit: 'rounds', sustained: true },
          rules: [{ key: 'Aura', radius: 10 }],
          unidentified: true,
        }),
        createPf2eItem(
          'affliction',
          'Venom',
          { status: { stage: 2 }, stages: [{}, { duration: { value: 1, unit: 'minutes' } }] },
          { id: 'aff' },
        ),
      ]),
      'en',
    );
    expect(eff).toMatchObject({
      group: 'effect',
      itemId: 'eff',
      badge: '2',
      badgeType: 'counter',
      description: '<p>Angry</p>',
      remaining: '3 rounds remaining',
      isAura: true,
      sustained: true,
      unidentified: true,
      locked: false,
      expired: false,
      increaseActionId: 'increase-effect:eff',
      decreaseActionId: 'decrease-effect:eff',
      chatActionId: 'effect-to-chat:eff',
    });
    expect(aff).toMatchObject({
      group: 'affliction',
      badge: 'S2',
      badgeType: 'counter',
      remaining: 'Stage 2. 10 rounds remaining',
      editActionId: 'edit-effect:aff',
      extraAction: { actionId: 'affliction-save:aff' },
    });
  });
});

describe('effect actions', () => {
  it('increases a counter up to its maximum', () => {
    const item = effect({});
    // Foundry-shaped badge: `min` / `max` are passed through untouched by the handler
    item.system.badge = { type: 'counter', value: 1, max: 2 };
    const one = actorWith([item]);
    const res = act(one, 'increase-effect:eff');
    expect(badgeValue(res?.actorItemsPatch)).toBe(2);
    expect(act({ ...one, items: res!.actorItemsPatch! }, 'increase-effect:eff')).toBeNull();
  });

  it('does not increase an effect without a counter or an expired one', () => {
    expect(act(actorWith([effect({})]), 'increase-effect:eff')).toBeNull();
    const expired = effect({ badge: { type: 'counter', value: 1 }, expired: true });
    expect(act(actorWith([expired]), 'increase-effect:eff')).toBeNull();
  });

  it('decreases a counter and removes the effect at the minimum or without a counter', () => {
    const two = act(
      actorWith([effect({ badge: { type: 'counter', value: 2 } })]),
      'decrease-effect:eff',
    );
    expect(badgeValue(two?.actorItemsPatch)).toBe(1);
    const one = act(
      actorWith([effect({ badge: { type: 'counter', value: 1 } })]),
      'decrease-effect:eff',
    );
    expect(one?.actorItemsPatch).toEqual([]);
    expect(act(actorWith([effect({})]), 'decrease-effect:eff')?.actorItemsPatch).toEqual([]);
  });

  it('moves affliction stages within bounds and cures at stage 0', () => {
    const at = (stage: number, onset: { value: number; unit: 'days' } | null = null) =>
      actorWith([
        createPf2eItem(
          'affliction',
          'Venom',
          { status: { stage }, stages: [{}, {}], onset },
          { id: 'aff' },
        ),
      ]);
    const stageOf = (actor: ActorDocument, verb: string): unknown =>
      act(actor, `${verb}:aff`)?.actorItemsPatch?.[0]?.system.status;
    expect(stageOf(at(1), 'increase-effect')).toMatchObject({ stage: 2 });
    // The onset gives way to the stage behind it
    expect(stageOf(at(1, { value: 1, unit: 'days' }), 'increase-effect')).toMatchObject({
      onset: false,
      stage: 1,
    });
    expect(act(at(2), 'increase-effect:aff')).toBeNull();
    expect(stageOf(at(2), 'decrease-effect')).toMatchObject({ stage: 1 });
    expect(act(at(1), 'decrease-effect:aff')?.actorItemsPatch).toEqual([]);
  });

  it('refuses to change or remove a locked effect', () => {
    const granter: ItemDocument = {
      ...effect({}, 'granter'),
      flags: { pf2e: { itemGrants: { eff: { id: 'eff', onDelete: 'restrict' } } } },
    };
    const locked: ItemDocument = {
      ...effect({ badge: { type: 'counter', value: 1 } }),
      flags: { pf2e: { grantedBy: { id: 'granter' } } },
    };
    const actor = actorWith([granter, locked]);
    for (const verb of ['increase-effect', 'decrease-effect', 'remove-effect']) {
      const res = act(actor, `${verb}:eff`);
      expect(res?.actorItemsPatch).toBeUndefined();
      expect(res?.message).toBeTruthy();
    }
    const badge = extractActiveEffects(actor, 'en').find((e) => e.id === 'eff');
    expect(badge).toMatchObject({ locked: true });
    expect(badge?.decreaseActionId).toBeUndefined();
  });

  it('posts an effect to chat without leaking an unidentified one', () => {
    const known = act(actorWith([effect({ description: 'Angry' })]), 'effect-to-chat:eff');
    expect(known?.chatCard).toMatchObject({ title: 'Rage', content: 'Angry' });
    const secret = act(
      actorWith([effect({ description: 'Angry', unidentified: true })]),
      'effect-to-chat:eff',
    );
    expect(secret?.chatCard?.title).toBe('Unidentified Effect');
    expect(JSON.stringify(secret)).not.toMatch(/Rage|Angry/);
  });
});
