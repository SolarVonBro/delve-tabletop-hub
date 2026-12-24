import { describe, expect, it } from 'vitest';
import type { DegreeOfSuccess, ItemDocument } from '@delve/shared';
import { resolveCheckOutcome } from '../actions/checkOutcome.js';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { afflictionSaveRoll, stageAfterSave, stageDamageRoll } from './afflictions.js';

const venom = (system: Record<string, unknown> = {}): ItemDocument =>
  createPf2eItem('affliction', 'Centipede Venom', {
    category: 'poison',
    saveType: 'fortitude',
    saveDC: 17,
    stage: 2,
    stages: [
      { stage: 1, damage: '1d6' },
      { stage: 2, damage: '1d8 poison' },
      { stage: 3, damage: '2d6 + 1d4 cold' },
    ],
    ...system,
  });

const save = (item: ItemDocument, degree: DegreeOfSuccess) => {
  const actor = { ...createPf2eActor('character', 'Hero'), items: [item] };
  return resolveCheckOutcome({
    check: afflictionSaveRoll(item, 'en').check!,
    actor,
    token: null,
    targetActor: null,
    targetToken: null,
    locale: 'en',
    total: 10,
    degree,
  });
};

describe('afflictions', () => {
  it('ask for their own saving throw, from the HUD as well', () => {
    const item = venom();
    expect(afflictionSaveRoll(item, 'ru')).toMatchObject({
      label: 'Centipede Venom: Стойкость',
      kind: 'save',
      dc: 17,
      check: { action: 'affliction-save', statistic: 'fortitude', item: item.id },
    });
    const actor = { ...createPf2eActor('character', 'Hero'), items: [item] };
    expect(
      PF2E_TOKEN_HUD_PROVIDER.onHudAction(actor, `affliction-save:${item.id}`, 'en'),
    ).toMatchObject({ rollRequest: { check: { action: 'affliction-save' } } });
    const shown = PF2E_TOKEN_HUD_PROVIDER.onHudAction(actor, `effect-to-chat:${item.id}`, 'en');
    const [button] = shown?.chatCard?.actions ?? [];
    expect(button).toMatchObject({ label: 'Fortitude save', dc: 17 });
    expect(PF2E_TOKEN_HUD_PROVIDER.onHudAction(actor, button!.actionId!, 'en')).toMatchObject({
      rollRequest: { check: { action: 'affliction-save' } },
    });
  });

  it.each([
    ['criticalSuccess', 0],
    ['success', 1],
    ['failure', 3],
    ['criticalFailure', 3],
  ] as const)('a %s leads from stage 2 to %i', (degree, stage) => {
    expect(stageAfterSave(venom(), degree).stage).toBe(stage);
  });

  it('give way to two successes in a row when they are virulent', () => {
    const traits = { traits: { value: ['poison', 'virulent'], rarity: 'common' } };
    const once = stageAfterSave(venom(traits), 'success');
    expect(once).toEqual({ stage: 2, successes: 1 });
    expect(stageAfterSave(venom({ ...traits, virulentSuccesses: 1 }), 'success').stage).toBe(1);
    expect(stageAfterSave(venom(traits), 'criticalSuccess').stage).toBe(1);
    expect(stageAfterSave(venom({ ...traits, virulentSuccesses: 1 }), 'failure')).toEqual({
      stage: 3,
      successes: 0,
    });
  });

  it('move on, deal the damage of the new stage and end', () => {
    const item = venom();
    expect(save(item, 'failure')).toMatchObject({
      changes: [
        {
          who: 'self',
          removeItemIds: [item.id],
          addItems: [{ id: item.id, system: { stage: 3 } }],
        },
      ],
      lines: ['Stage: 2 → 3'],
      rolls: [{ formula: '{(2d6)[poison],(1d4)[cold]}', kind: 'damage' }],
    });
    expect(save(item, 'criticalSuccess')).toEqual({
      changes: [{ who: 'self', removeItemIds: [item.id] }],
      lines: ['The affliction is over: Centipede Venom'],
    });
    // The last stage goes on
    expect(save(venom({ stage: 3 }), 'failure')).toMatchObject({ lines: ['The stage stays: 3'] });
  });

  it('may have a stage without damage', () => {
    expect(stageDamageRoll(venom({ stages: [{ stage: 1, damage: '' }] }), 1, 'en')).toBeNull();
  });
});
