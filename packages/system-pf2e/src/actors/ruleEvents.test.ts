import type { ActorDocument, ItemDocument, TokenDocument } from '@delve/shared';
import { createDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { PF2E_COMBAT_AUTOMATION } from '../combat/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import {
  preparePf2eActor,
  resolveActorChange,
  type CharacterDerivedData,
  type FamiliarDerivedData,
  type NpcDerivedData,
} from './index.js';

type Rule = Record<string, unknown>;

const effect = (id: string, rules: Rule[], system: Rule = {}): ItemDocument =>
  createPf2eItem('effect', `Effect ${id}`, { rules, ...system }, { id });
const weapon = (id: string, system: Rule): ItemDocument =>
  createPf2eItem('weapon', id, { equipped: true, carryType: 'held', ...system }, { id });
const pc = (items: ItemDocument[] = [], system: Rule = {}): ActorDocument =>
  createPf2eActor(
    'character',
    'Hero',
    {
      details: { level: 5 },
      abilities: { str: 4, dex: 2, con: 1, int: 0, wis: 0, cha: 0 },
      attributes: { hp: { value: 40, temp: 0 } },
      ...system,
    },
    items,
  );
const npc = (items: ItemDocument[] = [], system: Rule = {}): ActorDocument =>
  createPf2eActor(
    'npc',
    'Ogre',
    {
      details: { level: 3 },
      abilities: { str: 5, dex: 0, con: 3, int: 0, wis: 0, cha: 0 },
      attributes: { hp: { value: 50, max: 50, temp: 0 }, speed: { land: 25 } },
      ...system,
    },
    items,
  );
const pcData = (a: ActorDocument): CharacterDerivedData =>
  preparePf2eActor(a).system.derived as CharacterDerivedData;
const npcData = (a: ActorDocument): NpcDerivedData =>
  preparePf2eActor(a).system.derived as NpcDerivedData;
const strikeOf = (a: ActorDocument, id: string) => pcData(a).strikes.find((s) => s.itemId === id)!;
const withItems = (a: ActorDocument, items: ItemDocument[]): ActorDocument => ({ ...a, items });
const change = (before: ActorDocument, after: ActorDocument) =>
  resolveActorChange(before, after, preparePf2eActor);
const hpOf = (a: ActorDocument, hp: Rule): ActorDocument => ({
  ...a,
  system: { ...a.system, attributes: { ...(a.system.attributes as Rule), hp } },
});

describe('hit points that cannot be healed', () => {
  const mutagen = (recoverable: boolean): ItemDocument =>
    effect('mutagen', [{ key: 'LoseHitPoints', recoverable, value: '2*@actor.level' }]);
  const at = (value: number, items: ItemDocument[]): ActorDocument =>
    hpOf(npc(items), { value, max: 50, temp: 0 });

  it('stop healing while the item is there', () => {
    const drunk = [mutagen(false)];
    expect(change(at(50, []), at(50, drunk))?.hp.value).toBe(44);
    // 50 at most, 6 of them are out of reach
    expect(change(at(30, drunk), at(50, drunk))?.hp.value).toBe(44);
    expect(change(at(30, drunk), at(40, drunk))).toBeNull();
    // Healing takes nothing from an actor that is above the limit already
    expect(change(at(46, drunk), at(50, drunk))?.hp.value).toBe(46);
    expect(change(at(44, []), at(50, []))).toBeNull();
  });

  it('are ordinary ones otherwise', () => {
    const lost = [mutagen(true)];
    expect(change(at(44, lost), at(50, lost))).toBeNull();
  });
});

describe('strikes of characters', () => {
  const sword = weapon('sword', {
    baseItem: 'longsword',
    group: 'sword',
    category: 'martial',
    damage: { dice: 1, die: 'd8', damageType: 'slashing' },
  });

  it('reads roll options of rules and selectors of the weapon kind', () => {
    const plain = strikeOf(pc([sword]), 'sword');
    const bonus = (selector: string, extra: Rule = {}): Rule => ({
      key: 'FlatModifier',
      selector,
      type: 'status',
      value: 2,
      ...extra,
    });
    for (const selector of [
      'sword-group-attack-roll',
      'longsword-base-attack-roll',
      'melee-strike-attack-roll',
    ]) {
      const buffed = strikeOf(pc([sword, effect('e', [bonus(selector)])]), 'sword');
      expect(buffed.attackModifier, selector).toBe(plain.attackModifier + 2);
    }
    const toggled = pc([
      sword,
      effect('e', [
        { key: 'RollOption', option: 'inspired' },
        bonus('strike-damage', { predicate: ['inspired', 'item:melee'] }),
      ]),
    ]);
    expect(strikeOf(toggled, 'sword').damage.flatBonus).toBe(plain.damage.flatBonus + 2);
    const ranged = strikeOf(pc([sword, effect('e', [bonus('ranged-attack-roll')])]), 'sword');
    expect(ranged.attackModifier).toBe(plain.attackModifier);
  });

  it('alters weapons by ItemAlteration and AdjustStrike', () => {
    const changed = strikeOf(
      pc([
        sword,
        effect('e', [
          {
            key: 'ItemAlteration',
            itemType: 'weapon',
            property: 'traits',
            mode: 'add',
            value: 'agile',
          },
          {
            key: 'ItemAlteration',
            itemType: 'weapon',
            property: 'damage-type',
            mode: 'override',
            value: 'fire',
            predicate: ['item:base:longsword'],
          },
        ]),
      ]),
      'sword',
    );
    expect(changed.map).toEqual([0, -4, -8]);
    expect(changed.damage.damageType).toBe('fire');
  });

  it('gives attacks of Strike rules and keeps the fist', () => {
    const actor = pc([
      effect('bite', [
        {
          key: 'Strike',
          slug: 'jaws',
          label: 'Jaws',
          category: 'unarmed',
          group: 'brawling',
          damage: { base: { damageType: 'piercing', dice: 1, die: 'd8' } },
          traits: ['unarmed'],
        },
      ]),
    ]);
    const { strikes } = pcData(actor);
    expect(strikes.map((s) => s.slug).sort()).toEqual(['fist', 'jaws']);
    expect(strikes.find((s) => s.slug === 'jaws')?.damage).toMatchObject({
      die: 'd8',
      flatBonus: 4,
    });
    expect(strikes.find((s) => s.slug === 'fist')?.itemId).toBe('unarmed-fist');
  });

  it('fires both barrels with a larger die', () => {
    const gun = weapon('gun', {
      category: 'martial',
      group: 'firearm',
      range: 60,
      damage: { dice: 1, die: 'd6', damageType: 'piercing' },
      traits: { value: ['double-barrel'] },
    });
    const single = strikeOf(pc([gun]), 'gun');
    expect(single).toMatchObject({ hasDoubleBarrel: true, usingDoubleBarrel: false });
    const both = strikeOf(pc([gun], { weaponModes: { gun: { doubleBarrel: true } } }), 'gun');
    expect(both).toMatchObject({ usingDoubleBarrel: true, damage: { die: 'd8' } });
  });
});

describe('speeds and saved data', () => {
  it('applies modifiers to all Speeds and Speeds given by rules', () => {
    const base = pcData(pc()).speeds;
    const { speeds } = pcData(
      pc([
        effect('e', [
          { key: 'FlatModifier', selector: 'all-speeds', type: 'status', value: 10 },
          { key: 'BaseSpeed', selector: 'fly', value: '@actor.system.movement.speeds.land.value' },
        ]),
      ]),
    );
    expect(speeds.land).toBe(base.land + 10);
    // The bonus is already in the land Speed and is not added twice
    expect(speeds.fly).toBe(base.land + 10);
  });

  it('keeps what rules change out of the data that is saved again', () => {
    const actor = pc([effect('e', [{ key: 'ActorTraits', add: ['undead'] }])]);
    const prepared = preparePf2eActor(actor);
    expect((prepared.system.derived as CharacterDerivedData).traits).toContain('undead');
    expect((prepared.system.traits as { value: string[] }).value).not.toContain('undead');
  });
});

describe('rules on NPCs', () => {
  const club = createPf2eItem(
    'melee',
    'Club',
    {
      bonus: 14,
      weaponType: 'melee',
      damageRolls: [{ damage: '1d10+7', damageType: 'bludgeoning' }],
      traits: { value: [] },
    },
    { id: 'club' },
  );

  it('changes attacks, Speeds, size and traits', () => {
    const before = npcData(npc([club]));
    const after = npcData(
      npc([
        club,
        effect('e', [
          { key: 'FlatModifier', selector: 'melee-strike-attack-roll', type: 'status', value: 1 },
          { key: 'FlatModifier', selector: 'melee-damage', type: 'status', value: 3 },
          { key: 'FlatModifier', selector: 'all-speeds', type: 'status', value: 5 },
          { key: 'BaseSpeed', selector: 'swim', value: 20 },
          { key: 'CreatureSize', value: 'huge' },
          { key: 'ActorTraits', add: ['fire'] },
        ]),
      ]),
    );
    expect(after.strikes[0]!.attackModifier).toBe(before.strikes[0]!.attackModifier + 1);
    expect(after.strikes[0]!.damageRolls[0]!.damage).toBe('1d10 + 10');
    expect(after.speeds).toMatchObject({ land: 30, swim: 25 });
    expect(after.effectiveSize).toBe('huge');
    expect(after.traits).toContain('fire');
  });

  it('turns Strike rules into attacks', () => {
    const { strikes } = npcData(
      npc([
        effect('e', [
          {
            key: 'Strike',
            slug: 'horn',
            label: 'Horn',
            category: 'unarmed',
            damage: { base: { damageType: 'piercing', dice: 1, die: 'd6' } },
          },
        ]),
      ]),
    );
    // Level 3: round(1.5 * 3 + 7) to hit; one die, Strength and one more point of damage
    expect(strikes).toMatchObject([
      { slug: 'horn', attackModifier: 12, damageRolls: [{ damage: '1d6 + 6' }] },
    ]);
  });
});

describe('familiars', () => {
  it('follow rules, except for item bonuses', () => {
    const master = { ...pc(), id: 'master' };
    const familiar = (items: ItemDocument[]): ActorDocument =>
      createPf2eActor('familiar', 'Owl', { master: { id: 'master', ability: 'int' } }, items);
    const data = (items: ItemDocument[]): FamiliarDerivedData =>
      preparePf2eActor(familiar(items), { worldActors: [master] }).system
        .derived as FamiliarDerivedData;
    const base = data([]);
    const mod = (selector: string, type: string, value: number): Rule => ({
      key: 'FlatModifier',
      selector,
      type,
      value,
    });
    const buffed = data([
      effect('e', [
        mod('ac', 'status', 1),
        mod('stealth', 'circumstance', 2),
        mod('perception', 'item', 3),
        { key: 'BaseSpeed', selector: 'fly', value: 25 },
      ]),
    ]);
    // The attribute of the master counts as at least +3
    expect(base.perception.totalModifier).toBe(8);
    expect(buffed.ac.dc).toBe(base.ac.dc + 1);
    expect(buffed.skills.stealth.totalModifier).toBe(base.skills.stealth.totalModifier + 2);
    expect(buffed.perception.totalModifier).toBe(base.perception.totalModifier);
    expect(buffed.speeds.fly).toBe(25);
  });

  it('derives familiarAbilities from master feats/class features and runs familiar ability rules', () => {
    const enhanced = createPf2eItem('feat', 'Enhanced Familiar', {
      category: 'class',
      rules: [
        {
          key: 'ActiveEffectLike',
          mode: 'upgrade',
          path: 'system.attributes.familiarAbilities.value',
          priority: 9,
          value: 4,
        },
      ],
    });
    const attunement = createPf2eItem('feat', 'Improved Familiar Attunement', {
      category: 'classfeature',
      rules: [
        {
          key: 'ActiveEffectLike',
          mode: 'add',
          path: 'system.attributes.familiarAbilities.value',
          value:
            'match(when(lte(@actor.level, 5), 1), when(btwn(@actor.level, 6, 11), 2), when(btwn(@actor.level, 12, 17), 3), when(gte(@actor.level, 18), 4))',
        },
      ],
    });
    const masterBase = createPf2eActor(
      'character',
      'Ezren',
      {
        details: { level: 7 },
        abilities: { str: 0, dex: 2, con: 1, int: 4, wis: 2, cha: 0 },
      },
      [enhanced, attunement],
      { id: 'ezren-7' },
    );
    const preparedMaster = preparePf2eActor(masterBase);
    const masterD = preparedMaster.system.derived as CharacterDerivedData;
    // priority 9 upgrade to 4 + priority 20 add 2 (level 7 in 6..11) = 6
    expect(masterD.familiarAbilities).toBe(6);
    expect(masterD.rollOptions).toContain('self:has-familiar');

    const skilled = createPf2eItem(
      'action',
      'Skilled (Arcana)',
      {
        category: 'familiar',
        rules: [
          { key: 'ChoiceSet', flag: 'skill', choices: 'skills', selection: 'arcana' },
          {
            key: 'FlatModifier',
            selector: '{item|flags.system.rulesSelections.skill}',
            value: '@actor.masterAttributeModifier',
          },
        ],
      },
      { flags: { pf2e: { rulesSelections: { skill: 'arcana' } } } },
    );
    const flier = createPf2eItem('action', 'Flier', {
      category: 'familiar',
      rules: [{ key: 'BaseSpeed', selector: 'fly', value: 25 }],
    });
    const fastFly = createPf2eItem(
      'action',
      'Fast Movement (Fly)',
      {
        category: 'familiar',
        rules: [
          { key: 'ChoiceSet', flag: 'speed', choices: 'speeds', selection: 'fly' },
          { key: 'BaseSpeed', selector: '{item|flags.system.rulesSelections.speed}', value: 40 },
        ],
      },
      { flags: { pf2e: { rulesSelections: { speed: 'fly' } } } },
    );
    const darkvision = createPf2eItem('action', 'Darkvision', {
      category: 'familiar',
      rules: [{ key: 'Sense', selector: 'darkvision' }],
    });
    const luminous = createPf2eItem('action', 'Luminous', {
      category: 'familiar',
      rules: [
        { key: 'RollOption', option: 'luminous', toggleable: true },
        { key: 'TokenLight', predicate: ['luminous'], value: { bright: 30, dim: 60 } },
      ],
    });
    const damageAvoidance = createPf2eItem(
      'action',
      'Damage Avoidance (Reflex)',
      {
        category: 'familiar',
        description: '<p>Takes no damage on a successful Reflex save.</p>',
        rules: [
          { key: 'ChoiceSet', flag: 'save', choices: 'saves', selection: 'reflex' },
          {
            key: 'Note',
            outcome: ['success', 'criticalSuccess'],
            selector: '{item|flags.system.rulesSelections.save}',
            text: '{item|description}',
            title: '{item|name}',
          },
        ],
      },
      { flags: { pf2e: { rulesSelections: { save: 'reflex' } } } },
    );
    const resistance = createPf2eItem(
      'action',
      'Resistance',
      {
        category: 'familiar',
        rules: [
          { key: 'ChoiceSet', flag: 'resistanceOne', choices: 'types', selection: 'fire' },
          { key: 'ChoiceSet', flag: 'resistanceTwo', choices: 'types', selection: 'cold' },
          {
            key: 'Resistance',
            type: '{item|flags.system.rulesSelections.resistanceOne}',
            value: 'max(1,floor(@actor.level/2))',
          },
          {
            key: 'Resistance',
            type: '{item|flags.system.rulesSelections.resistanceTwo}',
            value: 'max(1,floor(@actor.level/2))',
          },
          {
            key: 'ActiveEffectLike',
            mode: 'override',
            path: 'flags.system.resistance.resistanceOne',
            value: '{item|flags.system.rulesSelections.resistanceOne}',
          },
          {
            key: 'ActiveEffectLike',
            mode: 'override',
            path: 'flags.system.resistance.resistanceTwo',
            value: '{item|flags.system.rulesSelections.resistanceTwo}',
          },
        ],
      },
      { flags: { pf2e: { rulesSelections: { resistanceOne: 'fire', resistanceTwo: 'cold' } } } },
    );
    const greaterResistance = createPf2eItem('action', 'Greater Resistance', {
      category: 'familiar',
      rules: [
        {
          key: 'Resistance',
          type: '{actor|flags.system.resistance.resistanceOne}',
          value: '3 + floor(@actor.level/2)',
        },
      ],
    });
    const construct = createPf2eItem('action', 'Construct', {
      category: 'familiar',
      rules: [{ key: 'ActorTraits', add: ['construct'] }],
    });

    const owl = createPf2eActor(
      'familiar',
      'Archimedes',
      {
        master: { id: masterBase.id, ability: 'int' },
        rollOptionToggles: { luminous: true },
      },
      [
        skilled,
        flier,
        fastFly,
        darkvision,
        luminous,
        damageAvoidance,
        resistance,
        greaterResistance,
        construct,
      ],
    );
    const d = preparePf2eActor(owl, { worldActors: [masterBase] }).system
      .derived as FamiliarDerivedData;

    expect(d.abilityLimit).toBe(6);
    expect(d.usedAbilities).toBe(9);
    // Skilled (Arcana): level(7) + masterAttributeModifier(4) = 11
    expect(d.skills.arcana.totalModifier).toBe(11);
    // Fast Movement overrides Flier to 40 ft and populates speed:fly rollOption
    expect(d.speeds).toEqual({ land: 25, fly: 40 });
    expect(d.rollOptions).toContain('speed:land');
    expect(d.rollOptions).toContain('speed:fly');
    // Senses include baseline low-light-vision and Darkvision from rule
    expect(d.senses.map((s) => s.type)).toEqual(
      expect.arrayContaining(['low-light-vision', 'darkvision']),
    );
    // Luminous toggle activates TokenLight override
    expect(d.tokenOverrides.light).toMatchObject({ bright: 30, dim: 60 });
    // Damage Avoidance Note resolves {item|description}
    expect(d.synthetics.rollNotes).toContainEqual(
      expect.objectContaining({
        selector: 'reflex',
        text: expect.objectContaining({
          en: '<p>Takes no damage on a successful Reflex save.</p>',
        }),
      }),
    );
    // Resistance + Greater Resistance via flags.system.resistance.resistanceOne: max(3, 3 + 3 = 6)
    expect(d.iwr.resistances).toContainEqual(expect.objectContaining({ type: 'fire', value: 6 }));
    expect(d.iwr.resistances).toContainEqual(expect.objectContaining({ type: 'cold', value: 3 }));
    // Construct trait grants construct immunities
    expect(d.traits).toContain('construct');
    expect(d.iwr.immunities.some((im) => im.type === 'poison')).toBe(true);

    // Without a master: level is 0 and rules do not run
    const stray = preparePf2eActor({
      ...owl,
      system: { ...owl.system, master: { id: null, ability: null } },
    }).system.derived as FamiliarDerivedData;
    expect(stray.level).toBe(0);
    expect(stray.maxHp).toBe(0);
    expect(stray.speeds).toEqual({ land: 25 });
    expect(stray.tokenOverrides.light).toBeUndefined();
  });
});

describe('hit points when items come and go', () => {
  const tempHp = (id: string, value: number | string, events?: Rule): ItemDocument =>
    effect(id, [{ key: 'TempHP', value, ...(events ? { events } : {}) }]);

  it('gives temporary hit points once and takes them away with their source', () => {
    const before = pc();
    const small = tempHp('small', 5);
    const gained = change(before, withItems(before, [small]));
    expect(gained).toMatchObject({
      hp: { temp: 5, tempSource: 'small' },
      tempGain: { value: 5, before: 0, itemName: 'Effect small' },
    });
    // Being present is not enough: the points spent do not come back
    const spent = hpOf(withItems(before, [small]), { value: 40, temp: 1, tempSource: 'small' });
    expect(change(spent, { ...spent, name: 'New name' })).toBeNull();
    expect(pcData(spent).tempHp).toBe(1);
    // Fewer points than the actor has change nothing
    const rich = hpOf(before, { value: 40, temp: 9 });
    expect(change(rich, withItems(rich, [small]))).toBeNull();
    expect(change(spent, withItems(spent, []))?.hp).toEqual({ temp: 0, tempSource: null });
  });

  it('forgets the source when temporary hit points are changed by hand', () => {
    const actor = hpOf(pc([tempHp('t', 5)]), { value: 40, temp: 5, tempSource: 't' });
    const raised = hpOf(actor, { value: 40, temp: 8, tempSource: 't' });
    const lowered = hpOf(actor, { value: 40, temp: 3, tempSource: 't' });
    expect(change(actor, raised)?.hp).toEqual({ tempSource: null });
    expect(change(actor, lowered)).toBeNull();
  });

  it('takes hit points by LoseHitPoints and growing Drained', () => {
    const before = pc();
    const curse = effect('curse', [{ key: 'LoseHitPoints', value: 7 }]);
    expect(change(before, withItems(before, [curse]))?.hp).toEqual({ value: 33 });
    const drained = (value: number): ActorDocument => ({
      ...before,
      system: { ...before.system, conditions: value > 0 ? { drained: value } : {} },
    });
    expect(change(before, drained(1))?.hp).toEqual({ value: 35 });
    expect(change(drained(1), drained(3))?.hp).toEqual({ value: 30 });
    expect(change(drained(3), drained(1))).toBeNull();
  });

  it('renews temporary hit points at the start of the turn for the owners to see', () => {
    const items = [tempHp('aegis', '@actor.level', { onCreate: false, onTurnStart: true })];
    const actor = pc(items);
    expect(change(pc(), actor)).toBeNull();
    const token = createDocument('Token', {
      name: 'Hero',
      actorId: actor.id,
      actorLink: true,
    }) as TokenDocument;
    const res = PF2E_COMBAT_AUTOMATION.runTurnStart({ token, actor, locale: 'en' });
    expect((res.actorSystemPatch!.attributes as { hp: Rule }).hp).toMatchObject({
      temp: 5,
      tempSource: 'aegis',
    });
    expect(res.messages.find((m) => m.ownersOnly)?.detail).toContain('5 temporary hit points');
  });
});
