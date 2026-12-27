import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { prepareCharacterData, type CharacterDerivedData } from '../actors/index.js';
import { pf2eEffectLibrary } from '../effects/index.js';
import { attackPanelTitle } from './attackPanel.js';
import { auxiliaryActions } from './auxiliary.js';
import { blastsOf } from './blasts.js';
import { togglesOf } from './shared.js';
import { PF2E_TOKEN_HUD_PROVIDER } from './pf2eHudProvider.js';

const weapon = (
  id: string,
  system: Record<string, unknown> = {},
  traits: string[] = [],
): ItemDocument =>
  createPf2eItem(
    'weapon',
    id,
    {
      slug: id,
      category: 'martial',
      group: 'sword',
      carryType: 'worn',
      damage: { dice: 1, die: 'd8', damageType: 'slashing' },
      traits: { value: traits },
      ...system,
    },
    { id },
  );
const shield = (system: Record<string, unknown> = {}): ItemDocument =>
  createPf2eItem(
    'shield',
    'shield',
    {
      slug: 'steel-shield',
      carryType: 'held',
      acBonus: 2,
      hardness: 5,
      hp: { value: 20, max: 20 },
      ...system,
    },
    { id: 'shield' },
  );
const pc = (items: ItemDocument[], system: Record<string, unknown> = {}): ActorDocument =>
  createPf2eActor(
    'character',
    'Hero',
    { details: { level: 5 }, abilities: { str: 4, dex: 2, con: 3 }, ...system },
    items,
  );
const derivedOf = (actor: ActorDocument): CharacterDerivedData =>
  prepareCharacterData(actor).system.derived as CharacterDerivedData;
const attackOf = (actor: ActorDocument, id: string) =>
  derivedOf(actor).attacks.find((it) => it.itemId === id)!;
const actionsOf = (actor: ActorDocument, id: string): string[] =>
  auxiliaryActions(prepareCharacterData(actor), id, attackOf(actor, id).strike, 'en').map(
    (a) => a.id,
  );
const run = (actor: ActorDocument, action: string, inCombat = false) =>
  PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, action, 'en', { inCombat });
const apply = (actor: ActorDocument, action: string): ActorDocument => {
  const res = run(actor, action)!;
  expect(res.refused, `${action}: ${res.message}`).toBeUndefined();
  return {
    ...actor,
    items: res.actorItemsPatch ?? actor.items,
    system: res.actorSystemPatch ?? actor.system,
  };
};

// Without the compendium the shield is raised by a short copy of the effect
beforeEach(() => void vi.spyOn(pf2eEffectLibrary, 'lookup').mockReturnValue(null));
afterEach(() => vi.restoreAllMocks());

describe('hands and weapons', () => {
  it('offers what fits the place of the weapon', () => {
    const bastard = (carry: Record<string, unknown>) =>
      pc([weapon('bastard', { hands: '1', ...carry }, ['two-hand-d12'])]);
    expect(actionsOf(bastard({ carryType: 'worn' }), 'bastard')).toEqual(['draw1', 'draw2']);
    expect(actionsOf(bastard({ carryType: 'held', handsHeld: 1 }), 'bastard')).toEqual([
      'grip2',
      'sheathe',
      'drop',
    ]);
    expect(actionsOf(bastard({ carryType: 'held', handsHeld: 2 }), 'bastard')).toEqual([
      'grip1',
      'sheathe',
      'drop',
    ]);
    expect(actionsOf(bastard({ carryType: 'dropped' }), 'bastard')).toEqual([
      'pick-up1',
      'pick-up2',
    ]);
    expect(actionsOf(bastard({ carryType: 'stowed' }), 'bastard')).toEqual(['retrieve1']);
  });

  it('moves the weapon: drawn it strikes, in two hands with the bigger die, dropped it does not', () => {
    let actor = pc([weapon('bastard', { hands: '1' }, ['two-hand-d12'])]);
    expect(attackOf(actor, 'bastard')).toMatchObject({ ready: false, strike: null });
    actor = apply(actor, 'auxiliary:bastard:draw1');
    expect(attackOf(actor, 'bastard').strike?.damage.formula).toContain('d8');
    actor = apply(actor, 'auxiliary:bastard:grip2');
    expect(attackOf(actor, 'bastard').strike?.damage.formula).toContain('d12');
    expect(derivedOf(actor).hands.free).toBe(0);
    actor = apply(actor, 'auxiliary:bastard:drop');
    expect(actor.items[0]!.system).toMatchObject({ carryType: 'dropped' });
    expect(attackOf(actor, 'bastard').ready).toBe(false);
  });

  it('tells the table about it only during an encounter', () => {
    const actor = pc([weapon('blade')]);
    expect(run(actor, 'auxiliary:blade:draw1')!.chatCard).toBeUndefined();
    expect(run(actor, 'auxiliary:blade:draw1', true)!.chatCard?.title).toContain('Draw');
  });

  it('raises and lowers the shield; put away it is down', () => {
    let actor = pc([shield()]);
    expect(actionsOf(actor, 'shield')).toEqual(['raise-a-shield', 'grip2', 'sheathe', 'drop']);
    actor = apply(actor, 'auxiliary:shield:raise-a-shield');
    expect(derivedOf(actor).shield?.raised).toBe(true);
    expect(actionsOf(actor, 'shield')).toEqual(['grip2', 'sheathe', 'drop']);
    actor = apply(actor, 'auxiliary:shield:sheathe');
    expect(actor.items[0]!.system).toMatchObject({ carryType: 'worn' });
    expect(derivedOf(actor).shield?.raised ?? false).toBe(false);
  });

  it('parries with a weapon in the hand: +1 to AC, once', () => {
    vi.mocked(pf2eEffectLibrary.lookup).mockReturnValue({
      id: 'fvtt-fRlvmul3LbLo2xvR',
      slug: 'effect-parry',
      documentType: 'Item',
      category: 'effect',
      nameRu: 'Effect: Parry',
      nameEn: 'Effect: Parry',
      descRu: '',
      descEn: '',
      level: 1,
      rarity: 'common',
      traits: [],
      system: { duration: { value: 1, unit: 'rounds', expiry: 'turn-start' } },
      rules: [
        {
          key: 'ChoiceSet',
          choices: [{ label: 'No', value: 'no' }],
          predicate: ['weapon-parry'],
          rollOption: 'parry-bonus-upgrade',
        },
        {
          key: 'FlatModifier',
          selector: 'ac',
          slug: 'parry-bonus',
          type: 'circumstance',
          value: 1,
        },
      ],
    } as unknown as ReturnType<typeof pf2eEffectLibrary.lookup>);
    const actor = pc([weapon('main-gauche', { carryType: 'held' }, ['parry'])]);
    expect(actionsOf(actor, 'main-gauche')).toContain('parry');
    expect(run(actor, 'auxiliary:main-gauche:parry', true)!.chatCard?.title).toBe('Parry');
    const parrying = apply(actor, 'auxiliary:main-gauche:parry');
    expect(derivedOf(parrying).ac.totalModifier).toBe(derivedOf(actor).ac.totalModifier + 1);
    expect(actionsOf(parrying, 'main-gauche')).not.toContain('parry');
    expect(actionsOf(pc([weapon('main-gauche', {}, ['parry'])]), 'main-gauche')).toEqual(['draw1']);
  });

  it('strikes with a shield in the hand', () => {
    const strike = attackOf(pc([shield()]), 'shield').strike;
    expect(strike).toMatchObject({ isRanged: false });
    expect(strike?.damage.formula).toContain('d4');
    expect(strike?.damage.damageType).toBe('bludgeoning');
  });

  it('keeps stowed weapons off the list when the player hides them', () => {
    const actor = pc([weapon('spare', { carryType: 'stowed' })]);
    expect(attackOf(actor, 'spare')).toMatchObject({ stowed: true, hidden: false });
    actor.flags = { pf2e: { hideStowed: true } };
    expect(attackOf(actor, 'spare').hidden).toBe(true);
  });

  it('attacks in melee with a combination weapon, and rolls that usage', () => {
    const gun = weapon(
      'axe-musket',
      {
        carryType: 'held',
        handsHeld: 2,
        hands: '2',
        group: 'firearm',
        range: 40,
        reload: '-',
        meleeUsage: {
          damage: { die: 'd8', type: 'slashing' },
          group: 'axe',
          traits: ['critical-fusion'],
        },
      },
      ['combination', 'concussive'],
    );
    const strike = attackOf(pc([gun]), 'axe-musket').strike!;
    expect(strike.isRanged).toBe(true);
    const melee = strike.altUsages!.find((it) => it.usage === 'melee')!;
    expect(melee).toMatchObject({ isRanged: false, attackAttribute: 'str' });
    const roll = run(pc([gun]), 'strike-attack:axe-musket:1:melee')!.rollRequest!;
    expect(roll.check).toMatchObject({ item: 'axe-musket', usage: 'melee', map: 1 });
  });
});

describe('elemental blasts on the sheet', () => {
  const kineticist = (...items: ItemDocument[]) =>
    pc([
      createPf2eItem('class', 'Kineticist', { slug: 'kineticist' }, { id: 'class' }),
      createPf2eItem('feat', 'Boomerang', { traits: { value: ['impulse', 'air'] } }, { id: 'air' }),
      ...items,
    ]);
  const aura = createPf2eItem(
    'effect',
    'Effect: Kinetic Aura',
    { slug: 'effect-kinetic-aura' },
    { id: 'aura' },
  );
  const blast = createPf2eItem(
    'action',
    'Elemental Blast',
    {
      slug: 'elemental-blast',
      rules: [
        {
          key: 'RollOption',
          domain: 'elemental-blast',
          option: 'action-cost',
          label: 'Action Cost',
          toggleable: true,
          alwaysActive: true,
          suboptions: [
            { label: 'One Action', value: '1' },
            { label: 'Two Actions', value: '2' },
          ],
          predicate: ['self:effect:kinetic-aura'],
        },
      ],
    },
    { id: 'blast' },
  );

  it('waits for the kinetic aura', () => {
    const [air] = blastsOf(prepareCharacterData(kineticist(blast)), 'en');
    expect(air).toMatchObject({ element: 'air', ready: false, usages: [], itemId: 'blast' });
    expect(togglesOf(prepareCharacterData(kineticist(blast)))).toEqual([]);
  });

  it('has a melee and a ranged row, damage types and the cost of the action', () => {
    let actor = kineticist(blast, aura);
    const view = () => blastsOf(prepareCharacterData(actor), 'en')[0]!;
    expect(view()).toMatchObject({ ready: true, cost: 1, types: ['electricity', 'slashing'] });
    expect(view().usages.map((it) => it.isMelee)).toEqual([true, false]);
    const cheap = view().usages[1]!.damage;
    actor = apply(actor, 'set-suboption:action-cost=2');
    expect(view().cost).toBe(2);
    expect(view().usages[1]!.damage).not.toBe(cheap);
    actor = apply(actor, 'set-blast-type:air:slashing');
    expect(view().damageType).toBe('slashing');
  });

  it('names the window of an attack', () => {
    const actor = prepareCharacterData(kineticist(blast, weapon('blade')));
    expect(attackPanelTitle(actor, 'blast:air', 'en')).toContain('Elemental Blast');
    expect(attackPanelTitle(actor, 'strike:blade', 'en')).toBe('blade');
    expect(attackPanelTitle(actor, 'strike:gone', 'en')).toBeNull();
  });
});

describe('damage that can become mental', () => {
  it('is switched on the action', () => {
    const psi = createPf2eItem(
      'feat',
      'Psi Burst',
      { traits: { value: ['mindshift'] } },
      { id: 'psi' },
    );
    const actor = apply(pc([psi]), 'toggle-mindshift:psi');
    expect(actor.items[0]!.system.mindshift).toBe(true);
    expect(run(pc([weapon('blade')]), 'toggle-mindshift:blade')).toBeNull();
  });
});
