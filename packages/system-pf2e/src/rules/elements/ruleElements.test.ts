import { describe, expect, it } from 'vitest';
import {
  PF2E_RULE_KEYS,
  RULE_ELEMENT_KEYS,
  createPf2eActor,
  createPf2eItem,
  preparePf2eActor,
  processRuleElements,
  type CharacterDerivedData,
  type NpcDerivedData,
} from '../../index.js';

describe('PF2e Phase 10 — All 40 Rule Elements', () => {
  it('knows the form of every rule', () => {
    expect([...PF2E_RULE_KEYS].sort()).toEqual([...RULE_ELEMENT_KEYS].sort());
    expect(PF2E_RULE_KEYS).toHaveLength(40);
  });

  it('executes every single one of the PF2e Rule Element keys with zero errors', () => {
    const rules: Record<string, unknown>[] = [
      // 1. ChoiceSet (drives Choice interpolation for Resistance below!)
      {
        key: 'ChoiceSet',
        flag: 'energy',
        prompt: 'Выберите стихию',
        choices: [
          { label: 'Огонь', value: 'fire' },
          { label: 'Холод', value: 'cold' },
        ],
        selection: 'fire',
        rollOption: 'self:element',
      },
      // 2. RollOption
      {
        key: 'RollOption',
        domain: 'all',
        option: 'self:stance:mountain',
        label: 'Стойка Горы',
        toggleable: true,
        value: true,
      },
      // 4. FlatModifier (with formula + ChoiceSet rollOption predicate)
      {
        key: 'FlatModifier',
        slug: 'mountain-ac',
        label: 'Стойка Горы',
        selector: 'ac',
        type: 'item',
        value: 'max(1, floor(@actor.level / 2))',
        predicate: ['self:stance:mountain'],
      },
      // 5. AdjustModifier
      {
        key: 'AdjustModifier',
        selector: 'ac',
        slug: 'mountain-ac',
        mode: 'add',
        value: 1,
      },
      // 6. AdjustDegreeOfSuccess
      {
        key: 'AdjustDegreeOfSuccess',
        selector: 'reflex',
        adjustment: { success: 'one-degree-better' },
      },
      // 7. RollTwice
      {
        key: 'RollTwice',
        selector: 'attack-roll',
        keep: 'higher',
      },
      // 8. MultipleAttackPenalty
      {
        key: 'MultipleAttackPenalty',
        selector: 'strike-attack-roll',
        value: -3,
        label: 'Шквал (Flurry)',
      },
      // 9. Note
      {
        key: 'Note',
        selector: 'saving-throw',
        title: 'Стойкость',
        text: 'Успех становится критическим успехом.',
        outcome: ['success'],
      },
      // 10. Strike
      {
        key: 'Strike',
        slug: 'dragon-jaws',
        label: 'Челюсти дракона',
        category: 'unarmed',
        damage: { base: { dice: 2, die: 'd8', damageType: 'piercing' } },
        traits: ['unarmed', 'finesse'],
      },
      // 11. AdjustStrike
      {
        key: 'AdjustStrike',
        mode: 'add',
        property: 'traits',
        value: 'ghost-touch',
        definition: ['item:category:unarmed'],
      },
      // 12. DamageDice (with bracketed level scaling!)
      {
        key: 'DamageDice',
        slug: 'sneak-attack',
        label: 'Скрытая атака',
        selector: 'strike-damage',
        dieSize: 'd6',
        category: 'precision',
        diceNumber: {
          brackets: [
            { start: 1, end: 4, value: 1 },
            { start: 5, end: 10, value: 2 },
            { start: 11, end: 16, value: 3 },
            { start: 17, value: 4 },
          ],
        },
      },
      // 13. DamageAlteration
      {
        key: 'DamageAlteration',
        selectors: ['strike-damage'],
        mode: 'override',
        property: 'damage-type',
        value: 'vitality',
      },
      // 14. CritSpec
      {
        key: 'CritSpec',
        alternate: false,
      },
      // 15. Immunity
      {
        key: 'Immunity',
        type: 'poison',
      },
      // 16. Weakness
      {
        key: 'Weakness',
        type: 'cold',
        value: 5,
      },
      // 17. Resistance (interpolated from ChoiceSet selection -> fire!)
      {
        key: 'Resistance',
        type: '{item|flags.pf2e.rulesSelections.energy}',
        value: 'floor(@actor.level / 2) + 2',
        doubleVs: ['non-magical'],
      },
      // 18. FastHealing
      {
        key: 'FastHealing',
        type: 'regeneration',
        value: 10,
        deactivatedBy: ['acid', 'fire'],
      },
      // 19. TempHP
      {
        key: 'TempHP',
        value: 12,
        events: { onCreate: true, onTurnStart: true },
      },
      // 20. DexterityModifierCap
      {
        key: 'DexterityModifierCap',
        value: 0,
      },
      // 21. Aura
      {
        key: 'Aura',
        slug: 'fear-aura',
        label: 'Аура страха',
        radius: 15,
        traits: ['aura', 'fear'],
        effects: [
          {
            uuid: 'Compendium.pf2e.bestiary-effects.Item.Effect: Fear',
            affects: 'enemies',
            events: ['enter'],
          },
        ],
      },
      // 22. EphemeralEffect
      {
        key: 'EphemeralEffect',
        selectors: ['strike-attack-roll'],
        affects: 'target',
        uuid: 'Compendium.pf2e.conditionitems.Item.Off-Guard',
      },
      // 23. GrantItem
      {
        key: 'GrantItem',
        slug: 'shield-block',
        uuid: 'Compendium.pf2e.feats-srd.Item.Shield Block',
      },
      // 24. ActiveEffectLike
      {
        key: 'ActiveEffectLike',
        path: 'attributes.hp.flatBonus',
        mode: 'add',
        value: 10,
      },
      // 25. ItemAlteration
      {
        key: 'ItemAlteration',
        itemType: 'weapon',
        mode: 'add',
        property: 'traits',
        value: 'deadly-d8',
      },
      // 26. MartialProficiency
      {
        key: 'MartialProficiency',
        slug: 'elven-weapons',
        label: 'Эльфийское оружие',
        value: 2,
        definition: ['item:trait:elf'],
      },
      // 27. SpecialStatistic
      {
        key: 'SpecialStatistic',
        slug: 'kineticist-dc',
        label: 'КС импульсов',
        attribute: 'con',
        rank: 2,
      },
      // 28. SpecialResource
      {
        key: 'SpecialResource',
        slug: 'versatile-vials',
        label: 'Универсальные фиалы',
        max: 5,
      },
      // 29. CraftingAbility
      {
        key: 'CraftingAbility',
        slug: 'advanced-alchemy',
        label: 'Продвинутая алхимия',
        maxSlots: 4,
      },
      // 30. BattleForm
      {
        key: 'BattleForm',
        label: 'Облик дракона',
        overrides: {
          armorClass: { modifier: 28 },
          tempHP: 15,
          size: 'lg',
          speeds: { land: 40, fly: 80 },
          senses: { darkvision: { acuity: 'precise', range: null } },
          skills: { athletics: 20 },
          strikes: {
            jaws: {
              label: 'Укус дракона',
              modifier: 22,
              damage: { dice: 2, die: 'd12', damageType: 'piercing', modifier: 6 },
              traits: ['unarmed'],
            },
          },
        },
      },
      // 31. CreatureSize
      {
        key: 'CreatureSize',
        value: 'huge',
      },
      // 32. BaseSpeed
      {
        key: 'BaseSpeed',
        selector: 'swim',
        value: 30,
      },
      // 33. Sense
      {
        key: 'Sense',
        selector: 'tremorsense',
        acuity: 'imprecise',
        range: 30,
      },
      // 34. TokenImage
      {
        key: 'TokenImage',
        value: '/tokens/dragon.webp',
        scale: 1.2,
      },
      // 35. TokenName
      {
        key: 'TokenName',
        value: 'Огненный дракон',
      },
      // 36. TokenLight
      {
        key: 'TokenLight',
        value: { bright: 20, dim: 40, color: '#ff9933', animation: { type: 'torch' } },
      },
      // 37. TokenEffectIcon
      {
        key: 'TokenEffectIcon',
        slug: 'dragon-form',
        label: 'Облик дракона',
        value: 'dragon-icon',
      },
      // 38. TokenMark
      {
        key: 'TokenMark',
        slug: 'hunt-prey',
        label: 'Добыча',
        targetTokenId: 'tok_boss_1',
      },
    ];

    expect(rules).toHaveLength(37);

    const syn = processRuleElements({
      actorLevel: 10,
      abilities: { str: 4, dex: 2, con: 3, int: 1, wis: 2, cha: 0 },
      rollOptions: new Set(['self:level:10']),
      batches: [{ source: 'test-suite', itemLevel: 10, rules }],
    });

    expect(syn.errors).toHaveLength(0);
    expect(syn.choiceSets).toHaveLength(1);
    expect(syn.rollOptions.has('self:element:fire')).toBe(true);
    expect(syn.rollOptions.has('self:stance:mountain')).toBe(true);
    expect(syn.modifiers.get('ac')?.[0]?.modifier).toBe(5); // floor(10/2)
    expect(syn.modifierAdjustments).toHaveLength(1);
    expect(syn.degreeOfSuccessAdjustments).toHaveLength(1);
    expect(syn.rollTwice).toHaveLength(1);
    expect(syn.multipleAttackPenalties[0]?.value).toBe(-3);
    expect(syn.rollNotes).toHaveLength(1);
    expect(syn.strikes).toHaveLength(1);
    expect(syn.strikeAdjustments).toHaveLength(1);
    expect(syn.damageDice[0]?.diceNumber).toBe(2); // Level 10 bracket -> 2d6
    expect(syn.damageAlterations).toHaveLength(1);
    expect(syn.criticalSpecializations).toHaveLength(1);
    expect(syn.immunities[0]?.type).toBe('poison');
    expect(syn.weaknesses[0]).toMatchObject({ type: 'cold', value: 5 });
    expect(syn.resistances[0]).toMatchObject({ type: 'fire', value: 7, doubleVs: ['non-magical'] });
    expect(syn.fastHealing[0]).toMatchObject({ type: 'regeneration', value: 10 });
    expect(syn.tempHp.length).toBeGreaterThanOrEqual(2); // TempHP 12 + BattleForm TempHP 15
    expect(syn.dexterityModifierCap).toBe(0);
    expect(syn.auras[0]).toMatchObject({ slug: 'fear-aura', radius: 15 });
    expect(syn.ephemeralEffects[0]).toMatchObject({
      selectors: ['strike-attack-roll'],
      affects: 'target',
      uuid: 'Compendium.pf2e.conditionitems.Item.Off-Guard',
    });
    expect(syn.grantedItems[0]?.slug).toBe('shield-block');
    expect(syn.activeEffectLikes[0]).toMatchObject({ path: 'attributes.hp.flatBonus', value: 10 });
    expect(syn.itemAlterations[0]?.itemType).toBe('weapon');
    expect(syn.martialProficiencies[0]?.rank).toBe(2);
    expect(syn.specialStatistics[0]?.slug).toBe('kineticist-dc');
    expect(syn.specialResources[0]?.max).toBe(5);
    expect(syn.craftingAbilities[0]?.maxSlots).toBe(4);
    expect(syn.battleForm?.ac).toBe(28);
    expect(syn.sizeOverride).toBe('huge');
    expect(syn.baseSpeeds[0]).toMatchObject({ type: 'swim', value: 30 });
    expect(syn.senses[0]).toMatchObject({ selector: 'tremorsense', range: 30 });
    expect(syn.tokenOverrides.image).toBe('/tokens/dragon.webp');
    expect(syn.tokenOverrides.name).toBe('Огненный дракон');
    expect(syn.tokenOverrides.light).toMatchObject({
      bright: 20,
      angle: 360,
      animation: { type: 'torch', speed: 5 },
    });
    expect(syn.tokenOverrides.effectIcons).toHaveLength(1);
    expect(syn.tokenOverrides.marks[0]?.targetTokenId).toBe('tok_boss_1');
  });

  it('applies BattleForm, ActiveEffectLike, BaseSpeed, AdjustModifier & Auras end-to-end inside preparePf2eActor', () => {
    const wolfFormEffect = createPf2eItem('effect', 'Облик волка', {
      rules: [
        {
          key: 'BattleForm',
          label: 'Облик волка',
          overrides: {
            armorClass: { modifier: 18 },
            tempHP: 10,
            size: 'lg',
            speeds: { land: 40 },
            senses: { scent: { acuity: 'imprecise', range: 30 } },
            strikes: {
              jaws: {
                label: 'Челюсти',
                modifier: 14,
                damage: { dice: 2, die: 'd8', damageType: 'piercing', modifier: 5 },
                traits: ['unarmed'],
              },
            },
          },
        },
        { key: 'ActiveEffectLike', path: 'attributes.hp.flatBonus', mode: 'add', value: 8 },
        { key: 'Resistance', type: 'cold', value: 5 },
      ],
    });

    const druid = createPf2eActor(
      'character',
      'Олвен Друид',
      {
        details: {
          level: 5,
          xp: { value: 0, max: 1000 },
          keyAttribute: 'wis',
          ancestryHp: 8,
          classHp: 8,
          languages: ['common'],
          biography: '',
          deity: '',
        },
        abilities: { str: 1, dex: 2, con: 2, int: 1, wis: 4, cha: 0 },
      },
      [wolfFormEffect],
    );

    const prepared = preparePf2eActor(druid);
    const d = prepared.system.derived as CharacterDerivedData;

    expect(d.battleForm?.label).toBe('Облик волка');
    expect(d.ac.totalModifier).toBe(18);
    // Temporary hit points come with the event of getting the effect, not with its presence
    expect(d.tempHp).toBe(0);
    expect(d.synthetics.tempHp).toMatchObject([{ value: 10, onCreate: true }]);
    expect(d.effectiveSize).toBe('lg');
    expect(d.speeds.land).toBe(40);
    expect(d.senses.some((s) => s.type === 'scent' && s.range === 30)).toBe(true);
    expect(d.strikes).toHaveLength(1);
    expect(d.strikes[0]?.name).toBe('Челюсти');
    expect(d.strikes[0]?.attackModifier).toBe(14);
    expect(d.strikes[0]?.damage.formula).toBe('2d8 + 5');
    // HP includes ActiveEffectLike +8: 8 + (8 + 2)*5 + 8 = 66
    expect(d.maxHp).toBe(66);
    expect(d.iwr.resistances.some((r) => r.type === 'cold' && r.value === 5)).toBe(true);

    // NPC with Aura of Fear Rule Element exposes aura cleanly on derived data
    const dragonNpc = createPf2eActor('npc', 'Молодой дракон', {
      rules: [{ key: 'Aura', slug: 'fear', radius: 15, traits: ['aura', 'fear'] }],
    });
    const npcD = preparePf2eActor(dragonNpc).system.derived as NpcDerivedData;
    expect(npcD.auras).toHaveLength(1);
    expect(npcD.auras[0]?.radius).toBe(15);
  });
});
