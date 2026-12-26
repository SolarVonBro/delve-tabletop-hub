import { describe, expect, it } from 'vitest';
import { I18nManager } from '@delve/shared';
import { PluginManager, SDK_PACKAGE_VERSION } from '@delve/sdk';
import {
  PF2E_ACTOR_TYPES,
  PF2E_ITEM_TYPES,
  PF2E_SYSTEM_ID,
  SKILL_SLUGS,
  applyAttributeBoosts,
  buildPartySceneTransfer,
  calculateLevelBasedDC,
  calculateProficiencyBonus,
  calculateRecallKnowledgeDC,
  createPf2eActor,
  createPf2eItem,
  createPf2eSystemPlugin,
  distributePartyXp,
  hexplorationActivitiesForSpeed,
  preparePf2eActor,
  resolveActiveParty,
  splitActorCoins,
  transferInventoryItem,
  type CharacterDerivedData,
  type FamiliarDerivedData,
  type HazardDerivedData,
  type LootDerivedData,
  type NpcDerivedData,
  type PartyDerivedData,
  type VehicleDerivedData,
} from './index.js';

describe('PF2e Phase 9 — All 7 Actor Types, 23 Item Types & Core Mathematics', () => {
  it('validates and instantiates all 7 actor types and all 23 item types cleanly', () => {
    expect(PF2E_ACTOR_TYPES).toHaveLength(7);
    expect(PF2E_ITEM_TYPES).toHaveLength(23);
    expect(SKILL_SLUGS).toHaveLength(16);

    for (const actorType of PF2E_ACTOR_TYPES) {
      const actor = createPf2eActor(actorType, `Test ${actorType}`);
      const prepared = preparePf2eActor(actor);
      expect(prepared.type).toBe(actorType);
      expect(prepared.system.derived).toBeDefined();
    }

    for (const itemType of PF2E_ITEM_TYPES) {
      const item = createPf2eItem(itemType, `Test ${itemType}`);
      expect(item.type).toBe(itemType);
      expect(item.system.slug).toBeTruthy();
    }
  });

  it('computes TEML proficiency, attribute boosts (including partial boosts at +4), and DCs accurately', () => {
    expect(calculateProficiencyBonus(5, 0)).toBe(0);
    expect(calculateProficiencyBonus(5, 1)).toBe(7);
    expect(calculateProficiencyBonus(5, 2)).toBe(9);
    expect(calculateProficiencyBonus(5, 3)).toBe(11);
    expect(calculateProficiencyBonus(5, 4)).toBe(13);

    // Proficiency Without Level
    expect(calculateProficiencyBonus(5, 0, { proficiencyWithoutLevel: true })).toBe(-2);
    expect(calculateProficiencyBonus(5, 2, { proficiencyWithoutLevel: true })).toBe(4);

    // Untrained Improvisation
    expect(calculateProficiencyBonus(5, 0, { untrainedImprovisation: true })).toBe(2);
    expect(calculateProficiencyBonus(7, 0, { untrainedImprovisation: true })).toBe(7);

    // Attribute boosts: +4 takes 2 boosts to reach +5!
    const boosted = applyAttributeBoosts(['str', 'str', 'str', 'str', 'str'], ['cha']);
    expect(boosted.modifiers.str).toBe(4);
    expect(boosted.partialBoosts.str).toBe(true);
    expect(boosted.modifiers.cha).toBe(-1);

    const boosted2 = applyAttributeBoosts(['str', 'str', 'str', 'str', 'str', 'str']);
    expect(boosted2.modifiers.str).toBe(5);
    expect(boosted2.partialBoosts.str).toBe(false);

    // Level-Based DC & Recall Knowledge DC with Rarity
    expect(calculateLevelBasedDC(5)).toBe(20);
    expect(calculateLevelBasedDC(5, { proficiencyWithoutLevel: true })).toBe(15);
    expect(calculateRecallKnowledgeDC(5, 'common')).toBe(20);
    expect(calculateRecallKnowledgeDC(5, 'uncommon')).toBe(22);
    expect(calculateRecallKnowledgeDC(5, 'rare')).toBe(25);
    expect(calculateRecallKnowledgeDC(5, 'unique')).toBe(30);
  });

  it('prepares a full Level 5 Character with Armor/Runes, Raised Shield, 16 Skills + Lore, Conditions, Bulk & Strikes', () => {
    const breastplate = createPf2eItem('armor', 'Кираса +1 стойкости', {
      category: 'medium',
      group: 'plate',
      acBonus: 4,
      dexCap: 1,
      checkPenalty: -2,
      speedPenalty: -5,
      strength: 3,
      bulk: 2,
      equipped: true,
      runes: { potency: 1, resilient: 'resilient', property: ['shadow'] },
    });

    const steelShield = createPf2eItem('shield', 'Стальной щит', {
      acBonus: 2,
      hardness: 5,
      hp: { value: 64, max: 20 },
      carryType: 'held',
      raised: true,
      bulk: 1,
      runes: { reinforcing: 'minor' },
    });

    const longsword = createPf2eItem('weapon', 'Длинный меч +1 разящий', {
      slug: 'longsword',
      category: 'martial',
      group: 'sword',
      damage: { dice: 1, die: 'd8', damageType: 'slashing', bonus: 0, splash: 0 },
      traits: { value: ['versatile-p'], rarity: 'common' },
      carryType: 'held',
      equipped: true,
      carryType: 'held',
      bulk: 1,
      runes: { potency: 1, striking: 'striking', property: ['flaming'] },
      material: { type: 'silver', grade: 'standard' },
    });

    const dagger = createPf2eItem('weapon', 'Кинжал', {
      slug: 'dagger',
      category: 'simple',
      group: 'knife',
      damage: { dice: 1, die: 'd4', damageType: 'piercing', bonus: 0, splash: 0 },
      traits: { value: ['agile', 'finesse', 'thrown-10'], rarity: 'common' },
      carryType: 'held',
      equipped: true,
      carryType: 'held',
      bulk: 'L',
    });

    const warfareLore = createPf2eItem('lore', 'Знание военного дела', {
      slug: 'warfare-lore',
      proficient: 2, // Expert
    });

    const hero = createPf2eActor(
      'character',
      'Амриэль Воительница',
      {
        details: {
          level: 5,
          xp: { value: 850, max: 1000 },
          keyAttribute: 'str',
          ancestryHp: 8,
          classHp: 10,
          languages: ['common', 'elven'],
          biography: '',
          deity: 'Iomedae',
        },
        abilities: { str: 4, dex: 2, con: 3, int: 1, wis: 2, cha: 0 },
        attributes: {
          hp: { value: 999, temp: 5, flatBonus: 0 },
          sp: { value: 0, max: 0 },
          heroPoints: { value: 2, max: 3 },
          focusPoints: { value: 1, max: 1 },
          speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
          initiativeStatistic: 'perception',
          iwr: { immunities: [], weaknesses: [], resistances: [] },
        },
        proficiencies: {
          perception: 2, // Expert: 4 + 5 = 9
          classDC: 1, // Trained: 2 + 5 = 7
          saves: { fortitude: 2, reflex: 2, will: 1 },
          attacks: { unarmed: 2, simple: 2, martial: 3, advanced: 1 }, // Fighter Master martial: 6 + 5 = 11
          defenses: { unarmored: 1, light: 1, medium: 1, heavy: 1 },
          skills: {
            acrobatics: 1,
            arcana: 0,
            athletics: 2, // Expert: 4 + 5 = 9
            crafting: 0,
            deception: 0,
            diplomacy: 1,
            intimidation: 1,
            medicine: 1,
            nature: 0,
            occultism: 0,
            performance: 0,
            religion: 0,
            society: 0,
            stealth: 1,
            survival: 1,
            thievery: 0,
          },
        },
        senses: [{ type: 'darkvision', acuity: 'precise', range: null }],
        exploration: ['defend'],
        conditions: { frightened: 2, sickened: 1, 'off-guard': true },
      },
      [breastplate, steelShield, longsword, dagger, warfareLore],
    );

    const prepared = preparePf2eActor(hero);
    const d = prepared.system.derived as CharacterDerivedData;

    // HP: 8 + (10 + 3) * 5 = 73
    expect(d.maxHp).toBe(73);
    expect(d.currentHp).toBe(73);

    // Armor STR 4 >= 3: NO check penalty, speed penalty (-5) reduced by 5 ft -> 0!
    expect(d.armorCheckPenalty).toBe(0);
    expect(d.armorSpeedPenalty).toBe(0);
    expect(d.speeds.land).toBe(25);

    // AC: 10 + DEX(capped 1) + Trained(7) + Breastplate+1(5) + Shield Raised(+2 circ) - Off-Guard(-2 circ) - Frightened(-2 status; Sickened -1 suppressed!) = 21
    expect(d.ac.totalModifier).toBe(21);
    expect(d.ac.suppressedModifiers.some((m) => m.slug === 'condition-sickened')).toBe(true);

    // Fortitude: CON(3) + Expert(9) + Resilient(+1 item) - Frightened(-2 status) = 11
    expect(d.saves.fortitude.totalModifier).toBe(11);
    // Reflex: DEX(2) + Expert(9) + Resilient(+1 item) - Frightened(-2 status) = 10
    expect(d.saves.reflex.totalModifier).toBe(10);
    // Will: WIS(2) + Trained(7) + Resilient(+1 item) - Frightened(-2 status) = 8
    expect(d.saves.will.totalModifier).toBe(8);

    // Perception: WIS(2) + Expert(9) - Frightened(-2 status) = 9
    expect(d.perception.totalModifier).toBe(9);
    // Initiative (Perception-based): must NOT double-count Frightened -2!
    expect(d.initiativeModifier).toBe(9);

    // Athletics: STR(4) + Expert(9) - Frightened(-2) = 11
    expect(d.skills.athletics.totalModifier).toBe(11);
    // Stealth: DEX(2) + Trained(7) + Shadow Rune(+1 item) - Frightened(-2) = 8
    expect(d.skills.stealth.totalModifier).toBe(8);
    // Warfare Lore: INT(1) + Expert(9) - Frightened(-2) = 8
    expect(d.loreSkills).toHaveLength(1);
    expect(d.loreSkills[0]?.totalModifier).toBe(8);

    // Strikes: Longsword (+1 Striking Flaming Silver) + Dagger (Agile) + Unarmed Fist + the shield in hand
    expect(d.strikes).toHaveLength(4);
    const swordStrike = d.strikes.find((s) => s.slug === 'longsword')!;
    // Longsword attack: STR(4) + Master(11) + Potency(+1) - Frightened(-2) = 14
    expect(swordStrike.attackModifier).toBe(14);
    expect(swordStrike.map).toEqual([0, -5, -10]);
    expect(swordStrike.damage.formula).toBe('2d8 + 4');
    expect(swordStrike.damage.typed).toBe('{(2d8 + 4)[slashing,silver],1d6[fire]}');
    expect(swordStrike.materials).toEqual(['silver']);
    expect(swordStrike.traits).not.toContain('silver');
    expect(swordStrike.traits).toContain('magical');

    const daggerStrike = d.strikes.find((s) => s.slug === 'dagger')!;
    expect(daggerStrike.map).toEqual([0, -4, -8]);

    // Shield Reinforcing rune applied
    expect(d.shield?.hardness).toBe(8);
    expect(d.shield?.maxHp).toBe(64);
    expect(d.shield?.raised).toBe(true);

    // Variant rules: PWL reduces trained/expert/master by level (5)
    const pwlPrepared = preparePf2eActor(hero, { proficiencyWithoutLevel: true });
    const dPwl = pwlPrepared.system.derived as CharacterDerivedData;
    expect(dPwl.saves.fortitude.totalModifier).toBe(6); // 11 - 5

    // Variant rules: ABP at Level 10 provides +2 attack potency, 2 dice, +1 defense, +1 saves, +1 perception
    const abpHero = createPf2eActor(
      'character',
      'ABP Monk',
      {
        details: {
          level: 10,
          xp: { value: 0, max: 1000 },
          keyAttribute: 'dex',
          ancestryHp: 8,
          classHp: 10,
          languages: ['common'],
          biography: '',
          deity: '',
        },
        abilities: { str: 3, dex: 5, con: 3, int: 0, wis: 3, cha: 0 },
        proficiencies: {
          perception: 2,
          classDC: 2,
          saves: { fortitude: 2, reflex: 3, will: 2 },
          attacks: { unarmed: 2, simple: 2, martial: 0, advanced: 0 },
          defenses: { unarmored: 2, light: 0, medium: 0, heavy: 0 },
          skills: {
            acrobatics: 2,
            arcana: 0,
            athletics: 2,
            crafting: 0,
            deception: 0,
            diplomacy: 0,
            intimidation: 0,
            medicine: 0,
            nature: 0,
            occultism: 0,
            performance: 0,
            religion: 0,
            society: 0,
            stealth: 2,
            survival: 0,
            thievery: 0,
          },
        },
      },
      [],
    );
    const abpPrep = preparePf2eActor(abpHero, { automaticBonusProgression: true });
    const abpD = abpPrep.system.derived as CharacterDerivedData;
    // Unarmed Fist: DEX(5) + Expert(14) + ABP attackPotency(+2) = 21; damage = 2d4 + 3
    expect(abpD.strikes[0]?.attackModifier).toBe(21);
    expect(abpD.strikes[0]?.damage.formula).toBe('2d4 + 3');
    // Perception: WIS(3) + Expert(14) + ABP perception(+1) = 18
    expect(abpD.perception.totalModifier).toBe(18);
  });

  it('applies Drained HP loss, auto-Encumbered penalties, Apex items, Dawnsilver armor relief & predicate custom modifiers', () => {
    // 1. Dawnsilver Full Plate (base STR req 4, check -3, speed -10, bulk 4 -> Dawnsilver: STR req 2, check -2, speed -10, bulk 3)
    const dawnsilverPlate = createPf2eItem('armor', 'Латы из рассветного серебра', {
      category: 'heavy',
      group: 'plate',
      acBonus: 6,
      dexCap: 0,
      checkPenalty: -3,
      speedPenalty: -10,
      strength: 4,
      bulk: 4,
      equipped: true,
      material: { type: 'dawnsilver', grade: 'standard' },
    });

    // 2. Invested Apex item raising WIS (+2 -> +4)
    const apexDiadem = createPf2eItem('equipment', 'Диадема интеллекта/мудрости', {
      invested: true,
      equipped: true,
      apex: { attribute: 'wis' },
      bulk: '-',
    });

    // 3. Heavy chest pushing STR 1 character (encumberedAfter = 6) over Bulk limit (7B > 6B)
    const heavyCrate = createPf2eItem('equipment', 'Сундук со свинцом', {
      bulk: 4,
      carryType: 'held',
    });

    const scholar = createPf2eActor(
      'character',
      'Учёный в латах',
      {
        details: {
          level: 10,
          xp: { value: 0, max: 1000 },
          keyAttribute: 'wis',
          ancestryHp: 8,
          classHp: 8,
          languages: ['common'],
          biography: '',
          deity: '',
        },
        // STR 1, DEX 2, CON 2, INT 3, WIS 2
        build: {
          attributes: {
            boosts: {
              1: ['str', 'dex', 'con', 'int'],
              5: ['dex', 'con', 'int', 'wis'],
              10: ['int', 'wis'],
            },
          },
        },
        attributes: {
          hp: { value: 200, temp: 0, flatBonus: 0 },
          sp: { value: 0, max: 0 },
          heroPoints: { value: 1, max: 3 },
          focusPoints: { value: 0, max: 0 },
          speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
          initiativeStatistic: 'perception',
          iwr: { immunities: [], weaknesses: [], resistances: [] },
        },
        proficiencies: {
          perception: 2,
          classDC: 2,
          saves: { fortitude: 2, reflex: 1, will: 2 },
          attacks: { unarmed: 1, simple: 1, martial: 0, advanced: 0 },
          defenses: { unarmored: 1, light: 1, medium: 1, heavy: 1 },
          skills: {
            acrobatics: 1,
            arcana: 1,
            athletics: 1,
            crafting: 0,
            deception: 0,
            diplomacy: 0,
            intimidation: 0,
            medicine: 1,
            nature: 0,
            occultism: 0,
            performance: 0,
            religion: 0,
            society: 0,
            stealth: 1,
            survival: 0,
            thievery: 0,
          },
        },
        conditions: { drained: 2 },
        customModifiers: [
          {
            slug: 'circumstance-vs-undead-will',
            label: 'Стойкость против нежити',
            selector: 'will',
            modifier: 2,
            type: 'circumstance',
            ability: null,
            predicate: ['origin:trait:undead'],
            enabled: true,
            stackable: false,
            damageType: null,
            damageCategory: null,
            critical: null,
          },
        ],
      },
      [dawnsilverPlate, apexDiadem, heavyCrate],
    );

    const prep = preparePf2eActor(scholar, {
      extraRollOptions: ['origin:trait:undead'],
      encumbrance: true,
    });
    const d = prep.system.derived as CharacterDerivedData;

    // Apex raised WIS from +2 to +4!
    expect(d.attributes.apex).toBe('wis');
    expect(d.abilities.wis).toBe(4);

    // Drained 2 reduces max HP by 2 * 10 = 20: 8 + (8 + 2)*10 - 20 = 88!
    expect(d.maxHp).toBe(88);
    // Drained 2 gives -2 status to Fortitude: CON(2) + Expert(14) - Drained(2) = 14
    expect(d.saves.fortitude.totalModifier).toBe(14);
    // Will gets Apex WIS(+4) + Expert(14) + custom predicate bonus(+2 vs undead) = 20 (NOT penalized by Drained!)
    expect(d.saves.will.totalModifier).toBe(20);

    // Bulk: Dawnsilver Plate (4B -> 3B) + Heavy Crate (4B) = 7B > encumberedAfter (5 + STR 1 = 6B) -> Encumbered!
    expect(d.bulk.carriedBulk).toBe(7);
    expect(d.bulk.isEncumbered).toBe(true);

    // Dawnsilver Plate adjusted STR req = 2; character STR 1 < 2 -> adjustedCheckPenalty = -2, speed penalty = -10
    expect(d.armorCheckPenalty).toBe(-2);
    expect(d.armorSpeedPenalty).toBe(-10);
    // Speed: 25 - 10 (armor) - 10 (encumbered) = 5 ft (minimum 5 ft!)
    expect(d.speeds.land).toBe(5);

    // Encumbered auto-applies Clumsy 1 (-1 status to DEX-based Reflex & AC):
    // Reflex: DEX(2) + Trained(12) - Clumsy(1) = 13
    expect(d.saves.reflex.totalModifier).toBe(13);
    // Stealth: DEX(2) + Trained(12) - ArmorCheck(-2) - Clumsy(1) = 11
    expect(d.skills.stealth.totalModifier).toBe(11);
  });

  it('scales NPCs accurately with PF2e Remaster Weak (−1) and Elite (+1) templates', () => {
    const bite = createPf2eItem('melee', 'Челюсти', {
      bonus: 9,
      damageRolls: [{ damage: '1d8 + 3', damageType: 'piercing' }],
      attackEffects: ['grab'],
    });
    const baseGoblin = createPf2eActor(
      'npc',
      'Гоблин-налётчик',
      {
        details: {
          level: 1,
          adjustment: 'normal',
          blurb: '',
          publicNotes: '',
          languages: ['goblin'],
          source: 'Monster Core',
        },
        traits: { value: ['goblin', 'humanoid'], rarity: 'uncommon', size: 'sm' },
        attributes: {
          ac: 16,
          hp: { value: 20, max: 20, temp: 0, details: '' },
          perception: 6,
          saves: { fortitude: 6, reflex: 9, will: 4, details: '' },
          speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
          spellDC: 17,
          spellAttack: 9,
          iwr: { immunities: [], weaknesses: [], resistances: [] },
        },
        skills: { stealth: { base: 7 }, athletics: { base: 5 } },
      },
      [bite],
    );

    const normalD = preparePf2eActor(baseGoblin).system.derived as NpcDerivedData;
    expect(normalD.effectiveLevel).toBe(1);
    expect(normalD.ac.totalModifier).toBe(16);
    expect(normalD.knowledge.standard.dc).toBe(17); // Lv 1 (15) + Uncommon (+2)

    // Elite Lv 1 -> Lv 2, AC +2, HP +10, Attacks +2, Damage +2, Spell DC +2
    const eliteGoblin = {
      ...baseGoblin,
      system: {
        ...baseGoblin.system,
        details: { ...(baseGoblin.system.details as Record<string, unknown>), adjustment: 'elite' },
      },
    };
    const eliteD = preparePf2eActor(eliteGoblin).system.derived as NpcDerivedData;
    expect(eliteD.effectiveLevel).toBe(2);
    expect(eliteD.maxHp).toBe(30);
    expect(eliteD.ac.totalModifier).toBe(18);
    expect(eliteD.saves.reflex.totalModifier).toBe(11);
    expect(eliteD.strikes[0]?.attackModifier).toBe(11);
    expect(eliteD.strikes[0]?.damageRolls[0]?.damage).toBe('1d8 + 5');
    expect(eliteD.spellDC).toBe(19);
    expect(eliteD.knowledge.standard.dc).toBe(18); // Lv 2 (16) + Uncommon (+2)

    // Weak Lv 1 -> Lv -1 (PF2e GM Core rule!), AC -2, HP -10, Attacks -2
    const weakGoblin = {
      ...baseGoblin,
      system: {
        ...baseGoblin.system,
        details: { ...(baseGoblin.system.details as Record<string, unknown>), adjustment: 'weak' },
      },
    };
    const weakD = preparePf2eActor(weakGoblin).system.derived as NpcDerivedData;
    expect(weakD.effectiveLevel).toBe(-1);
    expect(weakD.maxHp).toBe(10);
    expect(weakD.ac.totalModifier).toBe(14);
    expect(weakD.strikes[0]?.attackModifier).toBe(7);
  });

  it('supports Hazard, Vehicle, Loot/Merchant transactions, Familiar master-inheritance, and Party operations', () => {
    // 1. Hazard (Broken state check, derived RollInspectionReports, auto object-immunities)
    const trap = createPf2eActor('hazard', 'Скрытая коса', {
      details: {
        level: 4,
        isComplex: true,
        disable: 'DC 22 Thievery (expert)',
        routine: '2 actions',
        reset: '1 minute',
        description: '',
      },
      attributes: {
        stealth: { value: 12, details: '(expert)' },
        ac: 21,
        hardness: 11,
        hp: { value: 20, max: 44, brokenThreshold: 22 },
        saves: { fortitude: 11, reflex: 11, will: null },
        emitsSound: 'encounter',
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      },
    });
    const trapD = preparePf2eActor(trap).system.derived as HazardDerivedData;
    expect(trapD.isComplex).toBe(true);
    expect(trapD.isBroken).toBe(true);
    expect(trapD.isDestroyed).toBe(false);
    expect(trapD.ac?.totalModifier).toBe(21);
    expect(trapD.stealthBonus).toBe(12);
    expect(trapD.stealthDC).toBe(22);
    expect(trapD.saves.fortitude?.totalModifier).toBe(11);
    expect(trapD.saves.will).toBeUndefined();
    expect(trapD.iwr.immunities.some((im) => im.type === 'object-immunities')).toBe(true);

    // 2. Vehicle: object immunities, Rule Elements, Broken -2 penalty, text crew/passengers, speeds & bulk
    const maneuverable = createPf2eItem('action', 'Maneuverable', {
      actionType: 'passive',
      rules: [
        {
          key: 'Weakness',
          predicate: [{ not: 'self:condition:broken' }],
          type: 'fire',
          value: 15,
        },
      ],
    });
    const cargoChest = createPf2eItem('equipment', 'Supply Crate', {
      quantity: 2,
      bulk: 2,
      price: { value: { gp: 5 }, per: 1 },
    });
    const galleon = createPf2eActor(
      'vehicle',
      'Драккар',
      {
        details: {
          level: 8,
          crew: '1 pilot, 10 rowers',
          passengers: '4',
          speed: 'swim 40 feet (rowed, wind)',
          pilotingCheck: 'Sailing Lore (DC 26), Diplomacy (DC 28), or Intimidation (DC 28)',
          space: { long: 65, wide: 15, high: 25 },
          price: 1500,
        },
        attributes: {
          ac: 21,
          fortitude: 16,
          hardness: 15,
          hp: { value: 140, max: 140, brokenThreshold: null },
          iwr: { immunities: [], weaknesses: [], resistances: [] },
        },
      },
      [maneuverable, cargoChest],
    );
    const vehD = preparePf2eActor(galleon).system.derived as VehicleDerivedData;
    expect(vehD.brokenThreshold).toBe(70);
    expect(vehD.isBroken).toBe(false);
    expect(vehD.ac).toBe(21);
    expect(vehD.fortitude).toBe(16);
    expect(vehD.speeds).toEqual({ swim: 40 });
    expect(vehD.iwr.immunities.some((im) => im.type === 'object-immunities')).toBe(true);
    expect(vehD.iwr.weaknesses.some((w) => w.type === 'fire' && w.value === 15)).toBe(true);
    expect(vehD.pilotingOptions).toHaveLength(3);
    expect(vehD.pilotingOptions[0]).toMatchObject({ label: 'Sailing Lore', dc: 26 });
    expect(vehD.bulk.carriedBulk).toBe(4);

    // Dropping HP to broken threshold applies -2 to AC & Fortitude and disables `not: self:condition:broken` rules
    const brokenGalleon = {
      ...galleon,
      system: {
        ...galleon.system,
        attributes: {
          ...(galleon.system.attributes as Record<string, unknown>),
          hp: { value: 70, max: 140, brokenThreshold: null },
        },
      },
    };
    const brokenD = preparePf2eActor(brokenGalleon).system.derived as VehicleDerivedData;
    expect(brokenD.isBroken).toBe(true);
    expect(brokenD.ac).toBe(19);
    expect(brokenD.fortitude).toBe(14);
    expect(brokenD.iwr.weaknesses.some((w) => w.type === 'fire')).toBe(false);

    // 3. Loot & Merchant
    const potion = createPf2eItem('consumable', 'Малое зелье лечения', {
      quantity: 3,
      price: { value: { pp: 0, gp: 4, sp: 0, cp: 0 }, per: 1 },
      bulk: 'L',
    });
    const merchant = createPf2eActor(
      'loot',
      'Лавка Алхимика',
      {
        lootSheetType: 'Merchant',
        coins: { pp: 0, gp: 50, sp: 0, cp: 0 },
        merchant: {
          buyMultiplier: 1.1,
          sellMultiplier: 0.5,
          unlimitedStock: false,
          infiniteFunds: false,
        },
      },
      [potion],
    );
    const merchDerived = preparePf2eActor(merchant).system.derived as LootDerivedData;
    expect(merchDerived.isMerchant).toBe(true);
    expect(merchDerived.itemsValueCp).toBe(1200); // 3 * 4 gp

    // Coins of a chest are split, its things change hands
    const chest = createPf2eActor('loot', 'Сундук', { coins: { pp: 0, gp: 15, sp: 0, cp: 0 } }, [
      createPf2eItem('weapon', 'Кинжал разбойника', { bulk: 'L' }),
    ]);
    const heroA = createPf2eActor('character', 'Герой A', {
      coins: { pp: 0, gp: 0, sp: 0, cp: 0 },
    });
    const heroB = createPf2eActor('character', 'Герой B', {
      coins: { pp: 0, gp: 0, sp: 0, cp: 0 },
    });
    const split = splitActorCoins(chest, [heroA, heroB]);
    expect(split.sharePerRecipient).toEqual({ pp: 0, gp: 7, sp: 5, cp: 0 });

    const transferred = transferInventoryItem(
      chest,
      split.updatedRecipients[0]!,
      chest.items[0]!.id,
    );
    expect(transferred.ok).toBe(true);
    expect(transferred.updatedTarget.items).toHaveLength(1);

    // 4. Familiar inheriting Master stats (stripping circumstance/status modifiers!)
    const wizard = createPf2eActor(
      'character',
      'Эзрен',
      {
        details: {
          level: 6,
          xp: { value: 950, max: 1000 },
          keyAttribute: 'int',
          ancestryHp: 8,
          classHp: 6,
          languages: ['common', 'draconic'],
          biography: '',
          deity: '',
        },
        abilities: { str: 0, dex: 2, con: 2, int: 4, wis: 2, cha: 1 },
        proficiencies: {
          perception: 1,
          classDC: 1,
          saves: { fortitude: 1, reflex: 1, will: 2 },
          attacks: { unarmed: 1, simple: 1, martial: 0, advanced: 0 },
          defenses: { unarmored: 1, light: 0, medium: 0, heavy: 0 },
          skills: {
            acrobatics: 1,
            arcana: 2,
            athletics: 0,
            crafting: 1,
            deception: 0,
            diplomacy: 0,
            intimidation: 0,
            medicine: 0,
            nature: 0,
            occultism: 1,
            performance: 0,
            religion: 0,
            society: 1,
            stealth: 1,
            survival: 0,
            thievery: 0,
          },
        },
        // Master has Frightened 2 (-2 status) & Off-Guard (-2 circumstance) -> familiar must NOT inherit those!
        conditions: { frightened: 2, 'off-guard': true },
      },
      [],
      { id: 'wizard-1' },
    );

    const enhancedFamiliar = createPf2eItem('feat', 'Enhanced Familiar', {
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
    const wizardWithFeat = { ...wizard, items: [...wizard.items, enhancedFamiliar] };
    const flier = createPf2eItem('action', 'Flier', {
      category: 'familiar',
      rules: [{ key: 'BaseSpeed', selector: 'fly', value: 25 }],
    });
    const tough = createPf2eItem('action', 'Tough', {
      category: 'familiar',
      rules: [{ key: 'FlatModifier', selector: 'hp', type: 'untyped', value: '2 * @actor.level' }],
    });

    const owl = createPf2eActor(
      'familiar',
      'Сова Архимед',
      {
        master: { id: 'wizard-1', ability: 'int' },
        details: { creature: 'Owl' },
      },
      [flier, tough],
    );
    const owlPrepared = preparePf2eActor(owl, { worldActors: [wizardWithFeat] });
    const owlD = owlPrepared.system.derived as FamiliarDerivedData;
    expect(owlD.level).toBe(6);
    expect(owlD.maxHp).toBe(42); // 6 * 5 + 6 * 2 (Tough rule!)
    // Wizard base AC without status/circumstance: 10 + DEX(2) + Trained(8) = 20
    expect(owlD.ac.dc).toBe(20);
    // Wizard base Will without status: WIS(2) + Expert(10) = 12
    expect(owlD.saves.will.totalModifier).toBe(12);
    // Familiar Perception: level(6) + master INT(4) = 10
    expect(owlD.perception.totalModifier).toBe(10);
    expect(owlD.speeds).toEqual({ land: 25, fly: 25 });
    expect(owlD.abilityLimit).toBe(4);
    expect(owlD.usedAbilities).toBe(2);
    expect(owlD.senses.some((s) => s.type === 'low-light-vision')).toBe(true);

    // 5. Party Aggregation (PC + NPC + Familiar), Active Party, Travel/Hexploration & XP Distribution
    const partyAllyNpc = createPf2eActor('npc', 'Следопыт', {
      details: { level: 3, blurb: 'Проводник', languages: ['common', 'elven'], alliance: 'party' },
      attributes: {
        ac: 18,
        hp: { value: 35, max: 35, temp: 0, details: '' },
        perception: 10,
        speed: { land: 20, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
      },
    });
    const party = createPf2eActor('party', 'Отряд Искателей', {
      details: {
        description: '',
        campaignName: 'Age of Ashes',
        memberIds: [wizard.id, heroA.id, partyAllyNpc.id, owl.id],
        active: true,
      },
      coins: { pp: 0, gp: 100, sp: 0, cp: 0 },
    });
    const backupParty = createPf2eActor('party', 'Запасной отряд', {
      details: { memberIds: [heroA.id], active: false },
    });
    expect(resolveActiveParty([backupParty, party])?.id).toBe(party.id);
    expect(resolveActiveParty([backupParty, party], backupParty.id)?.id).toBe(backupParty.id);

    const partyPrep = preparePf2eActor(party, {
      worldActors: [wizard, wizardWithFeat, heroA, partyAllyNpc, owl],
    });
    const partyD = partyPrep.system.derived as PartyDerivedData;
    expect(partyD.memberCount).toBe(4);
    expect(partyD.members.map((m) => m.actorType).sort()).toEqual([
      'character',
      'character',
      'familiar',
      'npc',
    ]);
    expect(partyD.allLanguages[0]).toBe('common');
    expect(partyD.allLanguages).toContain('draconic');
    expect(partyD.allLanguages).toContain('elven');
    expect(partyD.travelSpeed).toBe(20);
    expect(partyD.explorationSummary.activities).toBe(1);
    expect(hexplorationActivitiesForSpeed(10)).toBe(0.5);
    expect(hexplorationActivitiesForSpeed(40)).toBe(2);
    expect(hexplorationActivitiesForSpeed(60)).toBe(4);
    expect(partyD.stashCoinsCp).toBe(10000);
    expect(partyD.skillsSummary.length).toBe(16);
    expect(partyD.knowledgeRegular.length).toBe(7);

    const xpRes = distributePartyXp([wizard, heroA], 80);
    expect(xpRes.readyToLevelUpIds).toEqual([wizard.id]); // 950 + 80 = 1030 >= 1000

    const placements = buildPartySceneTransfer([wizard, heroA], 'scene-tavern', 200, 300, 100);
    expect(placements).toHaveLength(2);
    expect(placements[0]).toMatchObject({
      actorId: wizard.id,
      sceneId: 'scene-tavern',
      x: 200,
      y: 300,
    });
    expect(placements[1]).toMatchObject({
      actorId: heroA.id,
      sceneId: 'scene-tavern',
      x: 300,
      y: 300,
    });
  });

  it('registers cleanly as an isolated GameSystemPlugin via @delve/sdk with live settings & zero-leak teardown', async () => {
    const i18n = new I18nManager('ru');
    const pm = new PluginManager({ coreVersion: SDK_PACKAGE_VERSION, i18n });
    const pf2ePlugin = createPf2eSystemPlugin();

    pm.installPlugin(pf2ePlugin, 'builtin');
    expect(await pm.enablePlugin(PF2E_SYSTEM_ID, 'world-pf2e')).toBe(true);

    // Verify full SDK registrations
    expect(pm.registry.getActorTypes()).toHaveLength(7);
    expect(pm.registry.getItemTypes()).toHaveLength(23);
    expect(pm.registry.getGridRules()?.gridDistanceRule).toBe('5-10-5');
    expect(pm.registry.getCombatHooks()?.tieBreaker).toBe('npc-first');
    expect(pm.registry.getSheets('Actor')).toHaveLength(7);
    expect(i18n.t('pf2e.systemName')).toBe('Pathfinder 2e Remaster');

    // Run data pipeline via SDK + live world setting toggle (Proficiency Without Level)
    const rogue = createPf2eActor('character', 'Мира', {
      details: {
        level: 4,
        xp: { value: 0, max: 1000 },
        keyAttribute: 'dex',
        ancestryHp: 6,
        classHp: 8,
        languages: ['common'],
        biography: '',
        deity: '',
      },
      abilities: { str: 1, dex: 4, con: 1, int: 1, wis: 2, cha: 1 },
      proficiencies: {
        perception: 2, // Expert: +8 normal, +4 PWL
        classDC: 1,
        saves: { fortitude: 1, reflex: 2, will: 2 },
        attacks: { unarmed: 1, simple: 1, martial: 1, advanced: 0 },
        defenses: { unarmored: 1, light: 1, medium: 0, heavy: 0 },
        skills: {
          acrobatics: 2,
          arcana: 0,
          athletics: 1,
          crafting: 0,
          deception: 1,
          diplomacy: 1,
          intimidation: 0,
          medicine: 0,
          nature: 0,
          occultism: 0,
          performance: 0,
          religion: 0,
          society: 1,
          stealth: 2,
          survival: 0,
          thievery: 2,
        },
      },
    });

    const preparedNormal = pm.registry.runPrepareActorData(rogue);
    expect((preparedNormal.system.derived as CharacterDerivedData).perception.totalModifier).toBe(
      10,
    ); // WIS 2 + Expert(4+4)
    expect(pm.registry.getCombatHooks()?.initiativeRoll?.(preparedNormal, 'en')).toMatchObject({
      label: 'Initiative: Perception',
      formula: '1d20 + 10',
    });

    // Flip PWL setting on the fly via SDK without restart!
    pm.registry.setSetting(PF2E_SYSTEM_ID, 'proficiencyWithoutLevel', true);
    const preparedPwl = pm.registry.runPrepareActorData(rogue);
    expect((preparedPwl.system.derived as CharacterDerivedData).perception.totalModifier).toBe(6); // WIS 2 + Expert(4)

    // Disable without restart -> 100% zero-leak teardown!
    expect(await pm.disablePlugin(PF2E_SYSTEM_ID, 'world-pf2e')).toBe(true);
    expect(pm.registry.getActorTypes()).toHaveLength(0);
    expect(pm.registry.getItemTypes()).toHaveLength(0);
    expect(pm.registry.getGridRules()).toBeNull();
    expect(pm.registry.getCombatHooks()).toBeNull();
  });
});
