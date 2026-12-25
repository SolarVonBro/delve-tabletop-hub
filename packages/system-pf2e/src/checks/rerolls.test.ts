import { describe, expect, it } from 'vitest';
import type { ActorDocument } from '@delve/shared';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { inspection, partOptions } from './inspection.js';
import { headerPoints, payReroll, pointsOf, rerollResources, withPoints } from './rerolls.js';

const mythic = (key: string): unknown => (key === 'mythic' ? 'enabled' : undefined);
const hero = (heroPoints: number, mythicPoints?: number): ActorDocument => {
  const actor = createPf2eActor('character', 'Ронан', {
    details: { level: 5 },
    attributes: { heroPoints: { value: heroPoints, max: 3 } },
  });
  if (mythicPoints === undefined) return actor;
  const calling = createPf2eItem('feat', 'Призвание', { category: 'calling' });
  return {
    ...actor,
    system: {
      ...actor.system,
      attributes: { ...(actor.system.attributes as object), mythicPoints: { value: mythicPoints } },
    },
    items: [...actor.items, calling],
  };
};
const ask = (
  actor: ActorDocument,
  getSetting?: (key: string) => unknown,
  others: ActorDocument[] = [],
) =>
  rerollResources({
    actor,
    actorOf: (id) => others.find((a) => a.id === id) ?? null,
    locale: 'ru',
    getSetting,
  }).map(({ id, payerId, button }) => [id, payerId, button]);

describe('points for a reroll', () => {
  it('are Hero Points of a character, and the master pays for a familiar', () => {
    const ronan = hero(2);
    expect(ask(ronan)).toEqual([['hero-points', ronan.id, 'Переброс (ОГ)']]);
    expect(ask(hero(0))).toEqual([]);
    expect(ask(createPf2eActor('npc', 'Гоблин'))).toEqual([]);
    const familiar = createPf2eActor('familiar', 'Сова', { master: { id: ronan.id } });
    expect(ask(familiar, undefined, [ronan])).toEqual([['hero-points', ronan.id, 'Переброс (ОГ)']]);
    expect(ask(familiar)).toEqual([]);
  });

  it('are Mythic Points for a mythic character, when the world plays with them', () => {
    const ronan = hero(2, 3);
    expect(headerPoints(ronan, mythic)).toEqual({ slug: 'mythic-points', value: 3, max: 3 });
    expect(pointsOf(ronan, 'hero-points', mythic).value).toBe(0);
    expect(ask(ronan, mythic).map(([id]) => id)).toEqual(['mythic-points']);
    expect(ask(ronan).map(([id]) => id)).toEqual(['hero-points']);
  });

  it('are taken one by one', () => {
    const ronan = hero(2);
    const pay = (resource: string, payer = ronan) =>
      payReroll({ resource, payer, actor: payer, modifiers: [], locale: 'ru' });
    expect(pay('hero-points')?.system.attributes).toMatchObject({
      heroPoints: { value: 1, max: 3 },
    });
    expect(ronan.system.attributes).toMatchObject({ heroPoints: { value: 2 } });
    expect([pay('hero-points', hero(0)), pay('luck')]).toEqual([null, null]);
    expect(withPoints({ ac: 1 }, { slug: 'mythic-points', max: 3 }, 9)).toEqual({
      ac: 1,
      mythicPoints: { value: 3, max: 3 },
    });
  });

  it('a Mythic Point counts the check with mythic proficiency', () => {
    const payer = hero(0, 1);
    const modifiers = [
      { slug: 'str', label: 'Сила', type: 'ability', modifier: 4 },
      { slug: 'expert', label: 'Эксперт', type: 'proficiency', modifier: 9 },
    ];
    const pay = (more = {}) =>
      payReroll({
        resource: 'mythic-points',
        payer,
        actor: payer,
        modifiers,
        locale: 'ru',
        getSetting: mythic,
        ...more,
      });
    const paid = pay()!;
    expect(paid.system.attributes).toMatchObject({ mythicPoints: { value: 0 } });
    expect(paid.bonus).toBe(6);
    expect(paid.modifiers).toEqual([
      modifiers[0],
      { ...modifiers[1], suppressed: true, replaced: true },
      { slug: 'expert', label: 'Мифический', type: 'proficiency', modifier: 15 },
    ]);
    expect(
      pay({ getSetting: (key: string) => mythic(key) || key === 'proficiencyWithoutLevel' })?.bonus,
    ).toBe(1);
    expect(pay({ modifiers: modifiers.slice(0, 1) })).toBeNull();
  });
});

describe('the inspector', () => {
  it('sorts plain options before those with a namespace', () => {
    expect(
      inspection('check', ['b', 'a', 'b'], new Set(['self:x', 'zeal', 'item:y', 'magical']), [
        'check:total:5',
      ]),
    ).toEqual({
      type: 'check',
      domains: 'a\nb',
      options: 'magical\nzeal\nitem:y\nself:x',
      postRoll: 'check:total:5',
    });
  });

  it('knows what a damage alteration may ask about', () => {
    const fire = partOptions(
      {
        kind: 'dice',
        slug: 'flaming',
        label: '',
        value: '+1d6',
        damageType: 'fire',
        enabled: true,
      },
      ['strike-damage'],
    );
    expect(fire).toEqual(
      expect.arrayContaining([
        'damage',
        'dice:slug:flaming',
        'dice:number:1',
        'dice:faces:d6',
        'damage:type:fire',
        'dice:damage:category:energy',
      ]),
    );
    const of = (type: string, value: string) =>
      partOptions({ kind: 'modifier', slug: 's', label: '', value, type, enabled: true }, [])[0];
    expect([
      of('status', '+1'),
      of('status', '-1'),
      of('ability', '-1'),
      of('untyped', '+2'),
    ]).toEqual(['bonus:slug:s', 'penalty:slug:s', 'modifier:slug:s', 'modifier:slug:s']);
  });
});
