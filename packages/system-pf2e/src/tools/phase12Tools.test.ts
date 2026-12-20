import { describe, expect, it } from 'vitest';
import {
  buyFromMerchant,
  type CharacterDerivedData,
  type NpcDerivedData,
} from '../actors/index.js';
import { coinsToCopper, type Coins } from '../inventory/index.js';
import { createPf2eActor } from '../schemas/index.js';
import { PF2E_CORE_COMPENDIUM_ENTRIES, Pf2eBilingualCompendium } from '../compendium/index.js';
import {
  GM_CORE_TREASURE_BY_LEVEL,
  buildCharacterFromPlan,
  calculateEncounterBudget,
  calculateParticipantXp,
  evaluateEncounter,
  generateMerchantShop,
  generateTreasureHoard,
  getTreasureBudgetForLevel,
  importFoundryPf2eActor,
  importPathbuilder2eJson,
  spawnEncounterGroup,
} from './index.js';

describe('Phase 12 — PF2e Character Builder, Importers, Encounter Builder & Treasure/Shop Generator', () => {
  const compendium = new Pf2eBilingualCompendium(PF2E_CORE_COMPENDIUM_ENTRIES);

  describe('Step-by-Step Character Creation & Level-Up Wizard (1–20)', () => {
    it('builds a valid Level 5 Human Warrior Fighter with feats, Rule Elements, lore, and starting gear', () => {
      const built = buildCharacterFromPlan(
        {
          name: 'Валерос',
          level: 5,
          ancestrySlug: 'human',
          heritageSlug: 'versatile-human',
          backgroundSlug: 'warrior',
          classSlug: 'fighter',
          keyAttribute: 'str',
          ancestryBoosts: ['str', 'con'],
          backgroundBoosts: ['str', 'wis'],
          freeLevel1Boosts: ['str', 'dex', 'con', 'wis'],
          initialTrainedSkills: ['athletics', 'acrobatics', 'crafting'],
          level1FeatSlugs: ['toughness', 'hefty-hauler'],
          levelSteps: [
            { level: 3, skillIncreases: ['athletics'], featSlugs: ['fleet'] },
            {
              level: 5,
              attributeBoosts: ['str', 'con', 'dex', 'wis'],
              skillIncreases: ['intimidation'],
            },
          ],
          startingEquipmentSlugs: ['longsword', 'breastplate', 'steel-shield'],
        },
        compendium,
      );

      expect(built.valid).toBe(true);
      expect(built.issues).toHaveLength(0);

      const d = built.actor.system.derived as CharacterDerivedData;
      expect(d.level).toBe(5);
      // Level 1 STR: +1 anc +1 bg +1 key +1 free = +4; Level 5 partial boost -> +4 (4.5 -> +4)
      expect(d.abilities.str).toBe(4);
      // CON: +1 anc +1 free +1 lv5 = +3
      expect(d.abilities.con).toBe(3);
      // HP = Ancestry(8) + 5*(Class(10) + CON(3)) + Toughness(5) = 8 + 65 + 5 = 78
      expect(d.maxHp).toBe(78);
      // Speed = Human(25) + Fleet(+5 status) = 30 (breastplate STR req 3 met by STR +4, so speed penalty reduced to 0!)
      expect(d.speeds.land).toBe(30);
      // Bulk encumbered = 5 + STR(4) + Hefty Hauler(2) = 11; max = 10 + 4 + 2 = 16
      expect(d.bulk.encumberedAfter).toBe(11);
      expect(d.bulk.maxBulk).toBe(16);
      // Athletics Expert at level 5: 5 + 4(Expert) + 4(STR) = +13
      expect(d.skills.athletics.rank).toBe(2);
      expect(d.skills.athletics.totalModifier).toBe(13);
      // Warfare Lore granted by Warrior background
      expect(d.loreSkills.some((l) => l.slug === 'warfare-lore')).toBe(true);
      // Longsword strike prepared with Fighter Expert Martial proficiency
      expect(d.strikes.length).toBeGreaterThanOrEqual(1);
      const sword = d.strikes.find((s) => s.name === 'Длинный меч');
      expect(sword).toBeDefined();
      expect(sword?.attackModifier).toBe(13); // 5 + 4(E) + 4(STR)
    });

    it('supports Variant Rules (Dual Class + Free Archetype + Ancestry Paragon + Stamina) in Character Builder', () => {
      const built = buildCharacterFromPlan(
        {
          name: 'Магический клинок',
          level: 10,
          ancestrySlug: 'elf',
          heritageSlug: 'cavern-elf',
          backgroundSlug: 'scholar',
          classSlug: 'fighter',
          dualClassSlug: 'wizard',
          keyAttribute: 'str',
          ancestryBoosts: ['dex', 'int', 'str'],
          backgroundBoosts: ['int', 'con'],
          freeLevel1Boosts: ['str', 'con', 'int', 'wis'],
          initialTrainedSkills: ['athletics', 'stealth'],
          levelSteps: [
            { level: 5, attributeBoosts: ['str', 'con', 'int', 'dex'] },
            { level: 10, attributeBoosts: ['str', 'con', 'int', 'wis'] },
          ],
        },
        compendium,
        {
          dualClass: true,
          freeArchetype: true,
          ancestryParagon: true,
          stamina: true,
        },
      );

      expect(built.valid).toBe(true);
      // Free Archetype at levels 2, 4, 6, 8, 10 -> 5 archetype feat slots!
      expect(built.totalFeatSlotsExpected.archetype).toBe(5);
      // Ancestry Paragon at level 10 -> extra slots at 1 + odd levels (1,1,3,5,7,9) = 6!
      expect(built.totalFeatSlotsExpected.ancestry).toBe(6);

      const d = built.actor.system.derived as CharacterDerivedData;
      // Merged Dual Class (Fighter + Wizard): Expert Fortitude, Reflex, AND Will!
      expect(d.saves.will.totalModifier).toBeGreaterThanOrEqual(10 + 4);
      // Stamina variant splits HP and SP cleanly
      expect(d.stamina).not.toBeNull();
      expect(d.stamina!.max).toBeGreaterThan(0);
      expect(d.maxHp).toBeGreaterThan(0);
    });

    it('rejects invalid feat prerequisites, duplicate boosts, and over-cap skill increases chronologically', () => {
      const built = buildCharacterFromPlan(
        {
          name: 'Нарушитель правил',
          level: 5,
          ancestrySlug: 'human',
          backgroundSlug: 'warrior',
          classSlug: 'fighter',
          keyAttribute: 'str',
          ancestryBoosts: ['str', 'con'],
          backgroundBoosts: ['str', 'dex'],
          // Invalid: duplicate 'str' in 4 free boosts
          freeLevel1Boosts: ['str', 'str', 'con', 'wis'],
          // Not trained in athletics -> hefty-hauler at lv 1 must fail prereq 'athletics:1'
          initialTrainedSkills: ['acrobatics'],
          level1FeatSlugs: ['hefty-hauler'],
          levelSteps: [
            // Invalid: trying to raise athletics to Master (rank 3) at level 5 (requires lv 7!)
            { level: 3, skillIncreases: ['athletics', 'athletics'] },
            // Invalid: Cloud Jump requires level 15 and Legendary Athletics
            { level: 5, skillIncreases: ['athletics'], featSlugs: ['cloud-jump'] },
          ],
        },
        compendium,
      );

      expect(built.valid).toBe(false);
      expect(built.issues.filter((i) => i.severity === 'error').length).toBeGreaterThanOrEqual(4);
      expect(built.issues.some((i) => i.messageEn.includes('distinct attributes'))).toBe(true);
      expect(built.issues.some((i) => i.messageEn.includes('Hefty Hauler'))).toBe(true);
      expect(built.issues.some((i) => i.messageEn.includes('Cloud Jump'))).toBe(true);
      expect(built.issues.some((i) => i.messageEn.includes('above rank'))).toBe(true);
    });
  });

  describe('Pathbuilder 2e & Foundry VTT PF2e Importers', () => {
    it('imports a complete Pathbuilder 2e JSON export with runes, armor, lores, spells, and coins', () => {
      const pbJson = {
        success: true,
        build: {
          name: 'Ezren',
          class: 'Fighter',
          level: 5,
          keyability: 'str',
          abilities: { str: 18, dex: 14, con: 16, int: 10, wis: 12, cha: 10 },
          attributes: { ancestryhp: 8, classhp: 10, speed: 25 },
          proficiencies: {
            perception: 4,
            classDC: 2,
            fortitude: 4,
            reflex: 4,
            will: 2,
            unarmed: 4,
            simple: 4,
            martial: 4,
            advanced: 2,
            unarmored: 2,
            light: 2,
            medium: 2,
            heavy: 2,
            athletics: 4,
            intimidation: 2,
          },
          feats: [
            ['Sudden Charge', null, 'Class Feat', 1],
            ['Toughness', null, 'General Feat', 3],
          ],
          lores: [['Warfare', 2]],
          weapons: [
            {
              name: 'Greatsword',
              display: '+1 Striking Flaming Greatsword',
              prof: 'martial',
              die: 'd12',
              damageType: 'S',
              pot: 1,
              str: 'striking',
              runes: ['flaming'],
            },
          ],
          armor: [
            {
              name: 'Breastplate',
              display: '+1 Resilient Breastplate',
              prof: 'medium',
              acBonus: 4,
              dexCap: 1,
              checkPenalty: -2,
              speedPenalty: -5,
              strength: 3,
              pot: 1,
              res: 'resilient',
              worn: true,
            },
          ],
          spellCasters: [
            {
              name: 'Arcane Dedication',
              magicTradition: 'arcane',
              spellcastingType: 'prepared',
              ability: 'int',
              proficiency: 2,
            },
          ],
          money: { pp: 2, gp: 50, sp: 4, cp: 5 },
          languages: ['Common', 'Dwarven'],
        },
      };

      const { actor, warnings } = importPathbuilder2eJson(pbJson);
      expect(warnings).toHaveLength(0);
      expect(actor.name).toBe('Ezren');

      const d = actor.system.derived as CharacterDerivedData;
      expect(d.abilities.str).toBe(4);
      expect(d.abilities.con).toBe(3);
      // AC = 10 + 5(lv) + 2(Trained medium) + 1(DEX cap) + 4(Breastplate) + 1(Potency) = 23
      expect(d.ac.totalModifier).toBe(23);
      // Resilient +1 item bonus to Fortitude: 5 + 4(E) + 3(CON) + 1(Resilient) = 13
      expect(d.saves.fortitude.totalModifier).toBe(13);
      // Greatsword attack = 5 + 4(E) + 4(STR) + 1(Potency) = +14; damage = 2d12 + 4 slashing + 1d6 fire (flaming rune!)
      const gs = d.strikes.find((s) => s.name.includes('Greatsword'))!;
      expect(gs.attackModifier).toBe(14);
      expect(gs.damage.formula).toContain('2d12');
      expect(
        gs.damage.extraDamage.some(
          (ed) => ed.damageType === 'fire' && ed.dice === 1 && ed.die === 'd6',
        ),
      ).toBe(true);
      // Spellcasting entry imported
      expect(d.spellcasting).toHaveLength(1);
      expect(d.spellcasting[0]?.tradition).toBe('arcane');
      // Coins imported accurately (2pp + 50gp + 4sp + 5cp = 7045 cp)
      expect(coinsToCopper(actor.system.coins as Coins)).toBe(7045);
    });

    it('imports Foundry VTT PF2e NPC and Character actors while preserving embedded rules[] and strikes', () => {
      const fvttNpc = {
        name: 'Foundry Skeletal Guard',
        type: 'npc',
        system: {
          details: { level: { value: 1 }, blurb: 'Animated bones' },
          traits: { value: ['undead', 'skeleton'], rarity: 'common', size: { value: 'med' } },
          abilities: {
            str: { mod: 2 },
            dex: { mod: 4 },
            con: { mod: 0 },
            int: { mod: -5 },
            wis: { mod: 0 },
            cha: { mod: 0 },
          },
          perception: { mod: 2 },
          saves: { fortitude: { value: 2 }, reflex: { value: 8 }, will: { value: 2 } },
          attributes: {
            ac: { value: 16 },
            hp: { value: 10, max: 10 },
            speed: { value: 25 },
            resistances: [{ type: 'cold', value: 5 }],
          },
          skills: { acrobatics: { base: 6 } },
        },
        items: [
          {
            name: 'Scimitar',
            type: 'melee',
            system: {
              weaponType: { value: 'melee' },
              bonus: { value: 6 },
              damageRolls: { a1: { damage: '1d6 + 2', damageType: 'slashing' } },
            },
          },
          {
            name: 'Unholy Aura',
            type: 'feat',
            system: {
              rules: [
                {
                  key: 'FlatModifier',
                  selector: 'ac',
                  type: 'status',
                  value: 1,
                  label: 'Unholy Ward',
                },
              ],
            },
          },
        ],
      };

      const npcRes = importFoundryPf2eActor(fvttNpc);
      expect(npcRes.actor.type).toBe('npc');
      const nd = npcRes.actor.system.derived as NpcDerivedData;
      // Base AC 16 + Unholy Aura FlatModifier (+1 status) = 17!
      expect(nd.ac.totalModifier).toBe(17);
      expect(nd.strikes).toHaveLength(1);
      expect(nd.strikes[0]?.attackModifier).toBe(6);
      expect(nd.iwr.resistances[0]?.type).toBe('cold');

      const fvttPc = {
        name: 'Foundry Kyra',
        type: 'character',
        system: {
          details: { level: { value: 3 }, keyability: { value: 'wis' } },
          abilities: {
            str: { mod: 1 },
            dex: { mod: 1 },
            con: { mod: 2 },
            int: { mod: 0 },
            wis: { mod: 4 },
            cha: { mod: 2 },
          },
          perception: { rank: 1 },
          saves: { fortitude: { rank: 1 }, reflex: { rank: 1 }, will: { rank: 2 } },
          skills: { medicine: { rank: 2 }, religion: { rank: 1 } },
        },
        items: [],
      };
      const pcRes = importFoundryPf2eActor(fvttPc);
      const pd = pcRes.actor.system.derived as CharacterDerivedData;
      expect(pd.skills.medicine.rank).toBe(2);
      // Level 3 + Expert(4) + WIS(4) = +11 Medicine
      expect(pd.skills.medicine.totalModifier).toBe(11);
    });
  });

  describe('Encounter Builder & Scene Group Spawner', () => {
    it('computes exact GM Core XP budgets for any party size, Weak/Elite templates, and hazards', () => {
      const b4 = calculateEncounterBudget(4, 4);
      expect([b4.trivial, b4.low, b4.moderate, b4.severe, b4.extreme]).toEqual([
        40, 60, 80, 120, 160,
      ]);

      const b5 = calculateEncounterBudget(4, 5);
      expect([b5.trivial, b5.low, b5.moderate, b5.severe, b5.extreme]).toEqual([
        50, 75, 100, 150, 200,
      ]);

      // Simple hazard is 1/5th creature XP
      expect(calculateParticipantXp(4, 4, 'creature')).toBe(40);
      expect(calculateParticipantXp(4, 4, 'simple-hazard')).toBe(8);
      expect(calculateParticipantXp(4, 4, 'complex-hazard')).toBe(40);

      // Party lv 4 (4 PCs): 1 Elite Owlbear (lv 5 = 60 XP) + 1 Complex Scythe Blades (lv 4 = 40 XP) = 100 XP (Severe!)
      const evalRes = evaluateEncounter(4, 4, [
        {
          id: 'owl',
          name: 'Совомедведь',
          kind: 'creature',
          baseLevel: 4,
          adjustment: 'elite',
          count: 1,
        },
        { id: 'trap', name: 'Лезвия-косы', kind: 'complex-hazard', baseLevel: 4, count: 1 },
      ]);
      expect(evalRes.participants[0]?.effectiveLevel).toBe(5);
      expect(evalRes.participants[0]?.xpTotal).toBe(60);
      expect(evalRes.totalXp).toBe(100);
      expect(evalRes.severity).toBe('severe');

      // 1-click Weak toggle drops Owlbear to lv 3 (30 XP) -> 30 + 40 = 70 XP (Moderate!)
      const evalWeak = evaluateEncounter(4, 4, [
        {
          id: 'owl',
          name: 'Совомедведь',
          kind: 'creature',
          baseLevel: 4,
          adjustment: 'weak',
          count: 1,
        },
        { id: 'trap', name: 'Лезвия-косы', kind: 'complex-hazard', baseLevel: 4, count: 1 },
      ]);
      expect(evalWeak.participants[0]?.effectiveLevel).toBe(3);
      expect(evalWeak.totalXp).toBe(70);
      expect(evalWeak.severity).toBe('moderate');
    });

    it('spawns an entire encounter group with Elite/Weak prepared actors and grid-aligned tokens', () => {
      const owlbearActor = compendium.instantiateDocument(
        compendium.getBySlug('owlbear', 'npc')!,
        'ru',
      );
      const goblinActor = compendium.instantiateDocument(
        compendium.getBySlug('goblin-warrior', 'npc')!,
        'ru',
      );

      const spawned = spawnEncounterGroup(
        [
          {
            id: 'boss',
            name: 'Совомедведь',
            kind: 'creature',
            baseLevel: 4,
            adjustment: 'elite',
            count: 1,
            actorTemplate: owlbearActor as never,
          },
          {
            id: 'minions',
            name: 'Гоблин-воин',
            kind: 'creature',
            baseLevel: -1,
            adjustment: 'weak',
            count: 3,
            actorTemplate: goblinActor as never,
          },
        ],
        { originX: 200, originY: 100, gridSize: 100 },
      );

      expect(spawned.actors).toHaveLength(2);
      expect(spawned.tokens).toHaveLength(4);

      const eliteOwlbear = spawned.actors[0]!.system.derived as NpcDerivedData;
      // Elite Owlbear: Base AC 21 -> 23; Base HP 70 -> 85 (+15 for level 2..4!)
      expect(eliteOwlbear.effectiveLevel).toBe(5);
      expect(eliteOwlbear.ac.totalModifier).toBe(23);
      expect(eliteOwlbear.maxHp).toBe(85);

      expect(spawned.tokens[0]?.name).toBe('Совомедведь (Элитный)');
      expect(spawned.tokens[0]?.x).toBe(200);
      expect(spawned.tokens[1]?.name).toBe('Гоблин-воин (Слабый) #1');
      expect(spawned.tokens[1]?.x).toBe(300);
      expect(spawned.tokens[3]?.disposition).toBe('hostile');
    });
  });

  describe('Treasure Hoard & Merchant Shop Generator (GM Core Table 10-9)', () => {
    it('provides exact GM Core Table 10-9 budgets for levels 1–20 and generates deterministic Treasure Hoards', () => {
      expect(Object.keys(GM_CORE_TREASURE_BY_LEVEL)).toHaveLength(20);
      expect(getTreasureBudgetForLevel(1).totalValueGp).toBe(175);
      expect(getTreasureBudgetForLevel(5).totalValueGp).toBe(1350);
      expect(getTreasureBudgetForLevel(10).totalValueGp).toBe(8000);
      expect(getTreasureBudgetForLevel(20).totalValueGp).toBe(490000);

      // Party of 5 at level 4: 200 gp base + 50 gp extra PC = 250 gp (25,000 cp)
      const hoard = generateTreasureHoard(4, compendium, { partySize: 5, seed: 'chest-42' });
      expect(coinsToCopper(hoard.coins)).toBe(25000);
      expect(hoard.items.length).toBeGreaterThanOrEqual(4);
      expect(hoard.lootActor.type).toBe('loot');
      expect(hoard.lootActor.system.lootSheetType).toBe('Loot');
    });

    it('generates stocked Merchant shops compatible with PF2e buyFromMerchant transactions', () => {
      const blacksmith = generateMerchantShop(4, 'blacksmith', compendium, {
        stockSize: 4,
        seed: 'anvil-1',
      });
      expect(blacksmith.type).toBe('loot');
      expect(blacksmith.system.lootSheetType).toBe('Merchant');
      expect(blacksmith.items.length).toBeGreaterThanOrEqual(3);

      // Buy an item from the generated blacksmith directly via Phase 9 merchant economy!
      const buyer = createPf2eActor('character', 'Покупатель', {
        coins: { pp: 0, gp: 200, sp: 0, cp: 0 },
      });
      const sword = blacksmith.items.find((i) => i.name === 'Длинный меч') ?? blacksmith.items[0]!;
      const tx = buyFromMerchant(blacksmith, buyer, sword.id, 1);
      expect(tx.ok).toBe(true);
      expect(coinsToCopper(tx.updatedCustomer.system.coins as Coins)).toBeLessThan(20000);
      expect(tx.updatedCustomer.items.some((i) => i.name === sword.name)).toBe(true);
    });
  });
});
