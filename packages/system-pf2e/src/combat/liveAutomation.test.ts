import { describe, expect, it } from 'vitest';
import { createDocument, DiceEngine } from '@delve/shared';
import { PF2E_DAMAGE_VOCABULARY } from '../damage/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { resolveCheck } from '../actions/checkOutcome.js';
import { PF2E_COMBAT_AUTOMATION } from './liveAutomation.js';

describe('Phase 26 — Live PF2e Combat Automation Provider', () => {
  it('automates Turn-Start (Slowed action budget) and Turn-End (Frightened decay & Persistent Damage)', () => {
    const hero = createPf2eActor('character', 'Ролан', {
      attributes: { hp: { value: 25, max: 25, temp: 0 } },
    });
    (hero.system as Record<string, unknown>)['persistentDamage'] = [
      { id: 'bleed-1', formula: '1d4', damageType: 'bleed', dc: 15 },
    ];
    const tok = createDocument('Token', {
      name: 'Ролан',
      actorId: hero.id,
      actorLink: true,
      disposition: 'friendly',
      statusEffects: ['slowed:1', 'frightened:2'],
    });

    expect(PF2E_COMBAT_AUTOMATION.turnCard?.({ token: tok, actor: hero, locale: 'ru' })).toMatchObject({
      title: 'Текущие состояния',
      detail: 'Доступно действий: 2',
      entries: [
        { name: 'Испуг 2' },
        { name: 'Замедлен 1' },
        { name: 'Продолжительный урон (1d4 кровотечение)' },
      ],
    });

    const endRes = PF2E_COMBAT_AUTOMATION.runTurnEnd({ token: tok, actor: hero, locale: 'ru' });
    expect(endRes.tokenStatusEffects).toContain('frightened:1');
    expect(endRes.messages.map((m) => m.detail)).toEqual(['Испуг: 2 → 1']);
    // The damage is rolled into the chat, nothing is taken off by itself
    expect(endRes.rolls).toMatchObject([
      {
        label: 'Продолжительный урон (1d4 кровотечение)',
        hitsSpeaker: true,
        actions: [{ actionId: 'card:persistent-recovery:bleed-1' }],
      },
    ]);
  });

  it('rolls fast healing and the recovery check of a dying creature into the chat', () => {
    const troll = createPf2eActor('npc', 'Тролль', {
      attributes: { hp: { value: 10, max: 60 } },
    });
    const regeneration = createPf2eItem('action', 'Регенерация', {
      rules: [
        { key: 'FastHealing', type: 'regeneration', value: 15, deactivatedBy: ['fire', 'acid'] },
      ],
    });
    const actor = { ...troll, items: [regeneration] };
    const token = createDocument('Token', { name: 'Тролль', actorId: actor.id });
    const calm = PF2E_COMBAT_AUTOMATION.runTurnStart({ token, actor, locale: 'ru' });
    expect(calm.rolls).toMatchObject([
      {
        label: 'Получена регенерация',
        kind: 'damage',
        formula: '{(15)[healing]}',
        rollMode: 'gmroll',
        notes: [{ text: 'Отключается с помощью: огонь, кислота', visibility: 'owner' }],
      },
    ]);
    const owned = { token, actor, hasPlayerOwner: true };
    expect(PF2E_COMBAT_AUTOMATION.runTurnStart(owned).rolls).toMatchObject([{ rollMode: 'public' }]);
    // The hit points change when the healing is applied from the card
    expect(calm.actorSystemPatch).toBeUndefined();

    const hero = createPf2eActor('character', 'Ролан', { attributes: { hp: { value: 0, max: 25 } } });
    const down = createDocument('Token', {
      name: 'Ролан',
      actorId: hero.id,
      actorLink: true,
      statusEffects: ['dying:2'],
    });
    const start = PF2E_COMBAT_AUTOMATION.runTurnStart({ token: down, actor: hero, locale: 'ru' });
    expect(start.rolls).toMatchObject([{ dc: 12, check: { action: 'recovery-check' } }]);
  });

  it('persistent damage hurts when it is rolled, and a recovery check ends it', () => {
    const hero = createPf2eActor('character', 'Ролан', {
      attributes: { hp: { value: 25, max: 25, temp: 0 } },
      conditions: { 'persistent-damage': true },
      persistentDamage: [{ id: 'pd-1', formula: '4', damageType: 'fire', dc: 10 }],
    });
    const token = createDocument('Token', { name: 'Ролан', actorId: hero.id, actorLink: true });
    const [roll] = PF2E_COMBAT_AUTOMATION.runTurnEnd({ token, actor: hero, locale: 'ru' }).rolls!;
    const engine = new DiceEngine();
    engine.setDamageVocabulary(PF2E_DAMAGE_VOCABULARY);
    const { damage } = engine.roll(roll!.formula, { evaluatePersistent: true });
    const hit = PF2E_COMBAT_AUTOMATION.applyDamage({
      target: { token, actor: hero, source: hero },
      damage: damage!,
      persistentNow: true,
      locale: 'ru',
    });
    expect(hit).toMatchObject({ applied: 4, persistent: [] });

    const check = { action: 'persistent-recovery', item: 'pd-1' };
    const input = { check, actor: hero, token, targetActor: null, targetToken: null, locale: 'ru' as const };
    expect(resolveCheck(input)).toMatchObject({ dc: 10 });
    expect(
      PF2E_COMBAT_AUTOMATION.resolveCheckOutcome!({ ...input, total: 4, degree: 'failure' }),
    ).toBeNull();
    expect(
      PF2E_COMBAT_AUTOMATION.resolveCheckOutcome!({ ...input, total: 14, degree: 'success' }),
    ).toMatchObject({
      changes: [
        { who: 'self', system: { persistentDamage: [] }, conditions: { 'persistent-damage': null } },
      ],
      lines: ['Продолжительный урон прекратился: огонь'],
    });
  });
});
