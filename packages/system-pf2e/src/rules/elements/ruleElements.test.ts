import { describe, expect, it } from 'vitest';
import { I18nManager } from '@delve/shared';
import { PluginManager, SDK_PACKAGE_VERSION } from '@delve/sdk';
import {
  PF2E_RULE_KEY_DESCRIPTORS,
  PF2E_RULE_PRESET_TEMPLATES,
  PF2E_SYSTEM_ID,
  RULE_ELEMENT_KEYS,
  createPf2eActor,
  createPf2eItem,
  createPf2eSystemPlugin,
  preparePf2eActor,
  processRuleElements,
  validateRuleElementJson,
  type CharacterDerivedData,
  type NpcDerivedData,
} from '../../index.js';

describe('PF2e Phase 10 — All 41 Rule Elements Engine & Visual Constructor Catalog', () => {
  it('covers all 41 Rule Element keys in both processor and visual builder catalog', () => {
    expect(RULE_ELEMENT_KEYS).toHaveLength(41);
    expect(PF2E_RULE_KEY_DESCRIPTORS).toHaveLength(41);
    expect(PF2E_RULE_PRESET_TEMPLATES.length).toBeGreaterThanOrEqual(8);

    const catalogKeys = new Set(PF2E_RULE_KEY_DESCRIPTORS.map((d) => d.key));
    for (const key of RULE_ELEMENT_KEYS) {
      expect(catalogKeys.has(key)).toBe(true);
    }

    for (const tpl of PF2E_RULE_PRESET_TEMPLATES) {
      expect(validateRuleElementJson(tpl.rule).ok).toBe(true);
    }
    expect(validateRuleElementJson({ key: 'NotARealKey' }).ok).toBe(false);
    expect(validateRuleElementJson('bad').ok).toBe(false);
  });

  it('executes every single one of the 38 PF2e Rule Element keys with zero errors', () => {
    const all38Rules: Record<string, unknown>[] = [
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
      // 3. Suboption
      {
        key: 'Suboption',
        option: 'self:stance:mountain',
        value: 'stronghold',
        label: 'Твердыня Горы',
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
        events: ['turn-start'],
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
            slug: 'frightened',
            affects: 'enemies',
            events: ['enter'],
            save: { saveType: 'will', dc: 22, onFailure: { slug: 'frightened', value: 1 } },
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
        bright: 20,
        dim: 40,
        color: '#ff9933',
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

    expect(all38Rules).toHaveLength(38);

    const syn = processRuleElements({
      actorLevel: 10,
      abilities: { str: 4, dex: 2, con: 3, int: 1, wis: 2, cha: 0 },
      rollOptions: new Set(['self:level:10']),
      suboptionSelections: { 'self:stance:mountain': 'stronghold' },
      batches: [{ source: 'test-suite', itemLevel: 10, rules: all38Rules }],
    });

    expect(syn.errors).toHaveLength(0);
    expect(syn.choiceSets).toHaveLength(1);
    expect(syn.rollOptions.has('self:element:fire')).toBe(true);
    expect(syn.rollOptions.has('self:stance:mountain')).toBe(true);
    expect(syn.rollOptions.has('self:stance:mountain:stronghold')).toBe(true);
    expect(syn.modifiers.get('ac')?.[0]?.modifier).toBe(5); // floor(10/2)
    expect(syn.modifierAdjustments).toHaveLength(1);
    expect(syn.degreeOfSuccessAdjustments).toHaveLength(1);
    expect(syn.rollTwice).toHaveLength(1);
    expect(syn.multipleAttackPenalties[0]?.value).toBe(-3);
    expect(syn.rollNotes).toHaveLength(1);
    expect(syn.suboptions).toHaveLength(1);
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
    expect(syn.tokenOverrides.light?.bright).toBe(20);
    expect(syn.tokenOverrides.effectIcons).toHaveLength(1);
    expect(syn.tokenOverrides.marks[0]?.targetTokenId).toBe('tok_boss_1');
  });

  it('applies BattleForm, ActiveEffectLike, BaseSpeed, AdjustModifier & Auras end-to-end inside preparePf2eActor', () => {
    const wolfFormEffect = createPf2eItem('effect', 'Облик волка', {
      rules: [
        PF2E_RULE_PRESET_TEMPLATES.find((t) => t.id === 'preset-battle-form-wolf')!.rule,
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
      rules: [PF2E_RULE_PRESET_TEMPLATES.find((t) => t.id === 'preset-fear-aura-15')!.rule],
    });
    const npcD = preparePf2eActor(dragonNpc).system.derived as NpcDerivedData;
    expect(npcD.auras).toHaveLength(1);
    expect(npcD.auras[0]?.radius).toBe(15);
  });

  it('registers the Visual Rule Builder config through @delve/sdk and cleans up cleanly on disable', async () => {
    const pm = new PluginManager({ coreVersion: SDK_PACKAGE_VERSION, i18n: new I18nManager('ru') });
    pm.installPlugin(createPf2eSystemPlugin(), 'builtin');
    await pm.enablePlugin(PF2E_SYSTEM_ID, 'world-1');

    const rb = pm.registry.getRuleBuilderConfig();
    expect(rb).not.toBeNull();
    expect(rb?.keys).toHaveLength(41);
    expect(rb?.templates.length).toBeGreaterThanOrEqual(8);
    expect(rb?.validateRule?.({ key: 'Aura', radius: 15 }).ok).toBe(true);

    await pm.disablePlugin(PF2E_SYSTEM_ID, 'world-1');
    expect(pm.registry.getRuleBuilderConfig()).toBeNull();
  });
});
