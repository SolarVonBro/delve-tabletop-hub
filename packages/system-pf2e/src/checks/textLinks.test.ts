import type { TextLink } from '@delve/sdk';
import { createDocument, type ActorDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { preparePf2eActor } from '../actors/index.js';
import { parseTextDamage } from '../damage/index.js';
import { pf2eAreaLink, pf2eCheckLink } from '../hud/checkLinks.js';
import { getStatistic } from '../hud/stats.js';
import { createPf2eActor } from '../index.js';
import { prepareCheck } from './prepareCheck.js';
import { prepareDamage } from './prepareDamage.js';
import { rollDataOf } from './rollData.js';
import { pf2eDamageLink } from './textDamage.js';

const breath = createDocument('Item', {
  id: 'breath',
  name: 'Breath',
  type: 'action',
  system: {
    slug: 'breath',
    actionType: 'action',
    actions: 2,
    traits: { value: ['fire', 'incapacitation'] },
  },
});
const dragonOf = (more: Record<string, unknown> = {}): ActorDocument =>
  preparePf2eActor({
    ...createPf2eActor('npc', 'Dragon', { details: { level: 7 }, ...more }),
    items: [breath],
  });
const dragon = dragonOf();
const hero = preparePf2eActor(createPf2eActor('character', 'Ronan', {}));
const gm = { isGm: true };
const side = (actor: ActorDocument | null) => ({ token: null, actor, source: actor });
const of = (
  actor: ActorDocument | null,
  params: Record<string, string>,
  hasPlayerOwner = false,
): TextLink => ({
  actor,
  item: breath,
  params,
  hasPlayerOwner,
});

describe('damage formulas of texts', () => {
  it('reads dice, functions, splash and persistent parts', () => {
    expect(parseTextDamage('(floor(5/2)+1)d6[fire],(2[splash])[fire],1d6[bleed]')).toMatchObject({
      kinds: ['damage'],
      base: [
        { damageType: 'fire', category: null, terms: [{ dice: { number: 3, faces: 6 } }] },
        { damageType: 'fire', category: 'splash', terms: [{ modifier: 2 }] },
        { damageType: 'bleed', category: 'persistent' },
      ],
    });
    expect(parseTextDamage('(2d8+7)[healing]')?.kinds).toEqual(['healing']);
    expect(parseTextDamage('ternary(gte(5,4),2,1)d4')?.base[0]).toMatchObject({
      damageType: 'untyped',
    });
    expect(parseTextDamage('2d6 fire')).toBeNull();
    expect(parseTextDamage('(1d4)d6')).toBeNull();
    // A type written on either factor of a product survives it.
    expect(parseTextDamage('2*3[bludgeoning]')).toMatchObject({
      base: [{ damageType: 'bludgeoning', terms: [{ modifier: 6 }] }],
    });
    expect(parseTextDamage('(3-2)*2[electricity]')).toMatchObject({
      base: [{ damageType: 'electricity', terms: [{ modifier: 2 }] }],
    });
    expect(parseTextDamage('(1*1[splash])[acid]')).toMatchObject({
      base: [{ damageType: 'acid', category: 'splash', terms: [{ modifier: 1 }] }],
    });
    expect(parseTextDamage('4/0[fire]')).toBeNull();
  });
});

describe('links with the numbers of their creature', () => {
  it('fills the data paths of Foundry', () => {
    const data = rollDataOf(dragon, breath) as {
      actor: { level: number; system: unknown };
      item: { name: string };
    };
    expect(data.actor.level).toBe(7);
    expect(data.item.name).toBe('Breath');
    const { actor } = rollDataOf(hero) as {
      actor: { abilities: { str: { mod: number } }; skills: { athletics: { rank: number } } };
    };
    expect(actor.abilities.str.mod).toBeTypeOf('number');
    expect(actor.skills.athletics.rank).toBeTypeOf('number');
  });

  it('gives persistent damage away together with the link', () => {
    const drag = (value: string) => pf2eDamageLink({ value }, 'en', gm)?.dragItem;
    expect(drag('1d6[persistent,fire],2[bleed]')).toMatchObject({
      type: 'condition',
      name: 'Persistent Damage',
      system: {
        slug: 'persistent-damage',
        persistentDamage: [
          { formula: '1d6', damageType: 'fire' },
          { formula: '2', damageType: 'bleed' },
        ],
      },
    });
    // Other damage has to be rolled
    expect(drag('2d6[fire],1d6[persistent,fire]')).toBeUndefined();
    const source = { actor: dragon, item: breath };
    const own = pf2eDamageLink({ value: '(@actor.level)d6[persistent,acid]' }, 'en', {
      ...gm,
      source,
    });
    expect(own?.dragItem?.system.persistentDamage).toMatchObject([{ formula: '7d6' }]);
  });

  it('shows and rolls the damage at the level of the creature', () => {
    const params = { value: '(@actor.level)d6[fire]' };
    const source = { actor: dragon, item: breath };
    expect(pf2eDamageLink(params, 'en', { ...gm, source })?.label).toMatch(/^7d6 fire/i);
    const elite = dragonOf({ adjustment: 'elite' });
    expect(
      pf2eDamageLink(params, 'en', { ...gm, source: { ...source, actor: elite } })?.altered,
    ).toBe(true);
    const roll = prepareDamage({
      self: side(dragon),
      target: side(null),
      targetHasPlayerOwner: false,
      scene: null,
      locale: 'en',
      link: of(dragon, params),
      damage: { source: 'text', item: 'breath' },
    });
    expect(roll).toMatchObject({
      formula: expect.stringContaining('7d6'),
      traits: ['fire', 'incapacitation'],
    });
    // A text that belongs to nobody
    expect(pf2eDamageLink({ value: '2d6[cold]' }, 'en', gm)?.label).toMatch(/^2d6 cold/i);
  });

  it('settles a check once: the DC of the creature, the traits of the item', () => {
    const viewer = { ...gm, source: { actor: dragon, item: breath } };
    const link = pf2eCheckLink({ value: 'reflex', dc: '25', basic: 'true' }, 'en', viewer);
    expect(link).toMatchObject({ label: 'DC 25 Basic Reflex', name: 'Breath' });
    expect(link?.params).toMatchObject({
      type: 'reflex',
      dc: '25',
      immutable: 'true',
      showdc: 'gm',
      options: 'damaging-effect',
      traits: 'fire,incapacitation',
    });
    expect(pf2eCheckLink(link!.params!, 'en', viewer)?.params).toEqual(link!.params);
    const mine = pf2eCheckLink({ value: 'will', dc: '20' }, 'en', {
      isGm: false,
      source: { ...viewer.source, hasPlayerOwner: true },
    });
    expect(mine).toMatchObject({ label: 'DC 20 Will', params: { showdc: 'all' } });
    // The GM reads the sheet of a creature: what goes to the chat still hides the DC
    expect(
      pf2eCheckLink({ value: 'will', dc: '20' }, 'en', { ...viewer, knowsDc: true })?.params?.[
        'showdc'
      ],
    ).toBe('gm');
  });

  it('knows the DC against a statistic of the creature of the text', () => {
    const { mod } =
      getStatistic(dragon, 'intimidation', 'en') ?? getStatistic(dragon, 'perception', 'en')!;
    const against = getStatistic(dragon, 'intimidation', 'en') ? 'intimidation' : 'perception';
    const params = { type: 'will', against, showdc: 'all' };
    const source = { actor: dragon, item: breath };
    expect(pf2eCheckLink(params, 'en', { ...gm, source })?.label).toBe(`DC ${10 + mod} Will`);
    const check = prepareCheck({
      check: { action: 'statistic', statistic: 'will', versus: 'text' },
      self: side(hero),
      target: side(dragon),
      targetHasPlayerOwner: false,
      scene: null,
      locale: 'en',
      link: of(dragon, params),
    });
    expect(check).toMatchObject({ dc: 10 + mod, dcHidden: false });
  });

  it('rolls a DC that the reader does not know', () => {
    const check = prepareCheck({
      check: { action: 'statistic', statistic: 'will', versus: 'text' },
      self: side(hero),
      target: side(dragon),
      targetHasPlayerOwner: false,
      scene: null,
      locale: 'en',
      link: of(dragon, { type: 'will', dc: '23', showdc: 'gm' }),
    });
    expect(check).toMatchObject({ dc: 23, dcHidden: true });
  });

  it('names areas in the language of the reader', () => {
    expect(pf2eAreaLink({ type: 'cone', distance: '15' }, 'ru', gm)?.label).toBe('конус 15 фт');
    expect(
      pf2eAreaLink({ type: 'cone', distance: 'resolve(5*@actor.level)' }, 'en', {
        ...gm,
        source: { actor: dragon, item: breath },
      }),
    ).toMatchObject({ distance: 35, label: '35-foot cone' });
  });
});
