import { describe, expect, it } from 'vitest';
import { I18nManager, SequenceRandomSource } from '@delve/shared';
import { PluginManager, SDK_PACKAGE_VERSION } from '@delve/sdk';
import {
  PF2E_SYSTEM_ID,
  activateBarbarianRage,
  advancePsychicRound,
  applyDamageWithStamina,
  applySummonerDamage,
  calculateFullAbpProfile,
  calculateProgressionSlotsForLevel,
  calculateStaminaPools,
  castWitchHex,
  channelElements,
  computeElementalBlast,
  createAlchemistState,
  createMythicState,
  createOracleState,
  createPf2eActor,
  createPf2eItem,
  createPf2eSystemPlugin,
  dischargeSpellstrike,
  enterArcaneCascade,
  executeExploitVulnerability,
  executeOverdrive,
  fireGunslingerWeapon,
  getAnimistMaxApparitions,
  getCompositionModifiers,
  getImplementsEmpowermentBonus,
  getRelicGiftAllowanceForLevel,
  getRemasterDivineFontSlots,
  getUnleashPsycheSpellDamageBonus,
  getWitchFamiliarAbilityCount,
  mergeDualClassProfiles,
  planActTogether,
  preparePf2eActor,
  rechargeSpellstrike,
  rechargeVersatileVials,
  recoverMythicPoints,
  refocusOracleCurse,
  resolveChampionReaction,
  rollLingeringComposition,
  rollUnstableCheck,
  shiftImmanence,
  slingersReload,
  spendMythicPointForProficiency,
  steelYourResolve,
  switchPrimaryApparition,
  takeABreather,
  triggerExemplarTranscendence,
  unleashPsyche,
  useCurseboundAbility,
  useKineticImpulse,
  useQuickAlchemy,
  validateRelicGifts,
  type CharacterDerivedData,
  type ClassSystemData,
} from '../index.js';

describe('PF2e Phase 11 — All 16 Remaster Class Subsystems & All 9 Official Variant Rules', () => {
  it('supports Kineticist, Alchemist, Summoner, Magus, Thaumaturge, Barbarian, Gunslinger & Inventor', () => {
    // 1. Kineticist: Channel Elements, Overflow drops aura, Elemental Blast (2-action +CON & lv 5 scaling 2 dice)
    let kin = {
      level: 5,
      conMod: 4,
      strMod: 2,
      impulseProficiency: 1 as const,
      gateAttenuatorBonus: 1,
      elements: ['fire' as const, 'earth' as const],
      auraActive: false,
    };
    expect(useKineticImpulse(kin).ok).toBe(false);
    kin = channelElements(kin);
    const blast = computeElementalBlast(kin, 'earth', { actions: 2, isMelee: true });
    expect(blast.attackModifier).toBe(12); // CON 4 + Trained(2+5) + Attenuator 1
    expect(blast.impulseDC).toBe(21);
    expect(blast.damageFormula).toBe('2d8 + 6'); // lv 5 = 2d8, melee STR(2) + 2-action CON(4)
    const overflow = useKineticImpulse(kin, { isOverflow: true });
    expect(overflow.ok).toBe(true);
    expect(overflow.updated.auraActive).toBe(false);

    // 2. Alchemist Remaster: Versatile Vials 2+INT & 10-min +2 recharge
    let alch = createAlchemistState(5, 4, ['alchemists-fire', 'elixir-of-life']);
    expect(alch.maxVersatileVials).toBe(6);
    expect(alch.maxAdvancedAlchemy).toBe(8);
    alch = useQuickAlchemy(alch, 'alchemists-fire').updated;
    alch = useQuickAlchemy(alch, 'elixir-of-life').updated;
    expect(alch.versatileVials).toBe(4);
    alch = rechargeVersatileVials(alch, 1);
    expect(alch.versatileVials).toBe(6);

    // 3. Summoner: Shared HP & AoE takes ONLY single higher damage!
    const aoeRes = applySummonerDamage(
      { hp: 60, maxHp: 60, tempHp: 5, eidolonManifested: true },
      18,
      26,
      { sameAreaEffect: true },
    );
    expect(aoeRes.appliedDamage).toBe(26);
    expect(aoeRes.updated.hp).toBe(39); // 60 - (26 - 5 temp)
    expect(planActTogether(2).partnerSingleAction).toBe(1);

    // 4. Magus: Spellstrike discharge/recharge & Arcane Cascade
    let magus = {
      spellstrikeCharged: true,
      arcaneCascadeActive: false,
      cascadeDamageType: 'force' as const,
      cascadeDamageBonus: 1 as const,
    };
    const dis = dischargeSpellstrike(magus);
    expect(dis.ok).toBe(true);
    expect(dischargeSpellstrike(dis.updated).ok).toBe(false);
    magus = enterArcaneCascade(rechargeSpellstrike(dis.updated), 'fire', 9);
    expect(magus.spellstrikeCharged).toBe(true);
    expect(magus.cascadeDamageBonus).toBe(2); // Lv 9 -> Weapon Specialization +2

    // 5. Thaumaturge: Exploit Vulnerability (Mortal Weakness vs Personal Antithesis even on Failure!)
    const evMortal = executeExploitVulnerability({
      thaumaturgeLevel: 5,
      esotericLoreMod: 12,
      targetLevel: 5, // DC 20
      targetWeaknesses: [{ type: 'silver', value: 10 }],
      rng: new SequenceRandomSource([10]), // 22 >= 20 Success
    });
    expect(evMortal.mode).toBe('mortal-weakness');
    expect(evMortal.weaknessValue).toBe(10);

    const evFail = executeExploitVulnerability({
      thaumaturgeLevel: 5,
      esotericLoreMod: 12,
      targetLevel: 5,
      targetWeaknesses: [{ type: 'silver', value: 10 }],
      rng: new SequenceRandomSource([5]), // 17 < 20 Failure -> Personal Antithesis = 2 + floor(5/2) = 4!
    });
    expect(evFail.mode).toBe('personal-antithesis');
    expect(evFail.weaknessValue).toBe(4);
    expect(getImplementsEmpowermentBonus(2)).toBe(4);

    // 6. Barbarian Remaster (NO -1 AC penalty in Rage!)
    const rage = activateBarbarianRage({ level: 6, conMod: 3, instinctDamageBonus: 6 });
    expect(rage.acPenalty).toBe(0);
    expect(rage.tempHpGranted).toBe(9);
    expect(rage.damageBonus).toBe(6);

    // 7. Gunslinger Reload
    const gun = { weaponId: 'pistol', loadedRounds: 1, capacity: 1, reloadActions: 1 };
    const fired = fireGunslingerWeapon(gun);
    expect(fired.ok).toBe(true);
    expect(fireGunslingerWeapon(fired.updated).ok).toBe(false);
    expect(slingersReload(fired.updated).loadedRounds).toBe(1);

    // 8. Inventor Overdrive & Unstable (Remaster DC 15)
    const od = executeOverdrive({
      level: 5,
      intMod: 4,
      craftingMod: 13,
      rng: new SequenceRandomSource([17]), // 30 >= 30 Crit Success -> +4 damage!
    });
    expect(od.active).toBe(true);
    expect(od.bonusDamage).toBe(4);
    expect(rollUnstableCheck({ rng: new SequenceRandomSource([15]) }).passed).toBe(true);
    expect(
      rollUnstableCheck({ rng: new SequenceRandomSource([14]) }).unstableLockedUntilRepair,
    ).toBe(true);
  });

  it('supports Oracle, Psychic, Bard, Champion, Cleric, Witch, Animist & Exemplar Remaster subsystems', () => {
    // 9. Oracle Remaster Cursebound 0..max (2/3/4) + Refocus
    let oracle = createOracleState('flames', 5);
    expect(oracle.maxCursebound).toBe(2);
    oracle = useCurseboundAbility(oracle, 2).updated;
    expect(useCurseboundAbility(oracle, 1).ok).toBe(false);
    oracle = refocusOracleCurse(oracle);
    expect(oracle.cursebound).toBe(1);

    // 10. Psychic Unleash Psyche (2 rounds +2*rank -> 2 rounds Stupefied 1 -> Normal)
    let psy = unleashPsyche();
    expect(getUnleashPsycheSpellDamageBonus(psy, 4)).toBe(8);
    psy = advancePsychicRound(psy); // 1 round left unleashed
    psy = advancePsychicRound(psy); // enters stupefied (2 rounds)
    expect(psy.phase).toBe('stupefied');
    expect(getUnleashPsycheSpellDamageBonus(psy, 4)).toBe(0);
    psy = advancePsychicRound(advancePsychicRound(psy));
    expect(psy.phase).toBe('normal');

    // 11. Bard Compositions & Lingering Composition
    expect(getCompositionModifiers('courageous-anthem')).toHaveLength(3);
    const lingerCrit = rollLingeringComposition({
      performanceMod: 15,
      highestTargetLevel: 5, // DC 20
      rng: new SequenceRandomSource([16]), // 31 >= 30 Crit Success -> 4 rounds!
    });
    expect(lingerCrit.durationRounds).toBe(4);
    expect(lingerCrit.focusPointSpent).toBe(true);
    const lingerFail = rollLingeringComposition({
      performanceMod: 10,
      highestTargetLevel: 5,
      rng: new SequenceRandomSource([5]), // 15 < 20 Failure -> 1 round, Focus Point NOT spent!
    });
    expect(lingerFail.durationRounds).toBe(1);
    expect(lingerFail.focusPointSpent).toBe(false);

    // 12. Champion Remaster Aura Reaction (2 + level DR)
    const champ = resolveChampionReaction({
      championLevel: 7,
      cause: 'redemption',
      incomingDamageToAlly: 20,
      allyInAura: true,
    });
    expect(champ.triggered).toBe(true);
    expect(champ.damageResistance).toBe(9);
    expect(champ.damageAfterReaction).toBe(11);

    // 13. Cleric Remaster Divine Font (4 / 5 / 6 slots independent of CHA!)
    expect(getRemasterDivineFontSlots(1)).toEqual({ slots: 4, spellRank: 1 });
    expect(getRemasterDivineFontSlots(5)).toEqual({ slots: 5, spellRank: 3 });
    expect(getRemasterDivineFontSlots(15)).toEqual({ slots: 6, spellRank: 8 });

    // 14. Witch Remaster Familiar & 1/round Hex
    expect(getWitchFamiliarAbilityCount(1)).toBe(3);
    expect(getWitchFamiliarAbilityCount(12)).toBe(5);
    const hex1 = castWitchHex({ hexCastThisRound: false, patronEffectTriggeredThisRound: false });
    expect(hex1.ok).toBe(true);
    expect(castWitchHex(hex1.updated).ok).toBe(false);

    // 15. Animist Apparitions
    expect(getAnimistMaxApparitions(1)).toBe(2);
    expect(getAnimistMaxApparitions(7)).toBe(3);
    expect(getAnimistMaxApparitions(15)).toBe(4);
    const animist = switchPrimaryApparition(
      {
        level: 7,
        maxAttunedApparitions: 3,
        attunedApparitions: [
          {
            slug: 'custodian-of-groves',
            name: 'Хранитель рощ',
            vesselSpellSlug: 'garden-of-healing',
            loreSkills: ['herbalism-lore'],
          },
          {
            slug: 'steward-of-stone',
            name: 'Хранитель камня',
            vesselSpellSlug: 'earth-bile',
            loreSkills: ['mountain-lore'],
          },
        ],
        primaryApparitionSlug: 'custodian-of-groves',
      },
      'steward-of-stone',
    );
    expect(animist.ok).toBe(true);
    expect(animist.updated.primaryApparitionSlug).toBe('steward-of-stone');

    // 16. Exemplar Ikons & Divine Spark Transcendence
    const ex = {
      ikons: [
        {
          slug: 'gleaming-blade',
          name: 'Сияющий клинок',
          kind: 'weapon' as const,
          immanenceModifiers: [],
          transcendenceLabel: 'Удар зари',
        },
        {
          slug: 'scar-of-the-survivor',
          name: 'Шрам выжившего',
          kind: 'body' as const,
          immanenceModifiers: [],
          transcendenceLabel: 'Без шрамов',
        },
      ],
      sparkIkonSlug: 'gleaming-blade',
    };
    // Transcendence cannot stay in the same Ikon!
    expect(triggerExemplarTranscendence(ex, 'gleaming-blade').ok).toBe(false);
    const trans = triggerExemplarTranscendence(ex, 'scar-of-the-survivor');
    expect(trans.ok).toBe(true);
    expect(trans.updated.sparkIkonSlug).toBe('scar-of-the-survivor');
    expect(shiftImmanence(trans.updated, 'gleaming-blade').ok).toBe(true);
  });

  it('supports all 9 official Variant Rules (Free Archetype, ABP, PWL, Gradual Boosts, Stamina, Dual Class, Ancestry Paragon, Mythic, Relics)', async () => {
    // 1, 4, 6, 7. Progression slots with Free Archetype + Ancestry Paragon + Dual Class + Gradual Ability Boosts
    const lv1 = calculateProgressionSlotsForLevel(1, { ancestryParagon: true });
    expect(lv1.ancestryFeats).toBe(2); // Ancestry Paragon grants 2 ancestry feats at Lv 1!
    const lv3 = calculateProgressionSlotsForLevel(3, {
      ancestryParagon: true,
      gradualAbilityBoosts: true,
    });
    expect(lv3.ancestryFeats).toBe(1);
    expect(lv3.attributeBoostsAtLevel).toBe(1);
    expect(lv3.cumulativeAttributeBoosts).toBe(2); // Lv 2 & Lv 3!

    const lv4 = calculateProgressionSlotsForLevel(4, { freeArchetype: true, dualClass: true });
    expect(lv4.archetypeFeats).toBe(1);
    expect(lv4.classFeats).toBe(2); // Dual Class doubles class feats!

    // 2. Full ABP Profile at Level 17 (Attack +3, 3 dice, Defense +2, Saves +2, Perc +2, Skill Potency +3/+2/+1, Apex!)
    const abp17 = calculateFullAbpProfile(17);
    expect(abp17.attackPotency).toBe(3);
    expect(abp17.hasApexBonus).toBe(true);
    expect(abp17.skillPotencySlots[0]).toEqual({ bonus: 3, count: 1 });

    // 5. Stamina: HP/SP split, TempHP -> SP -> HP damage, Take a Breather, Steel Your Resolve
    const pools = calculateStaminaPools({
      ancestryHp: 8,
      classHp: 10,
      conMod: 3,
      keyAttributeMod: 4,
      level: 5,
    });
    expect(pools).toEqual({ maxHp: 33, maxSp: 40, maxResolve: 4 }); // HP: 8 + 5*5=33; SP: (5+3)*5=40
    const dmg = applyDamageWithStamina(
      { hp: 33, maxHp: 33, sp: 40, maxSp: 40, tempHp: 5, resolvePoints: 4, maxResolve: 4 },
      50,
    );
    expect(dmg.tempLost).toBe(5);
    expect(dmg.spLost).toBe(40);
    expect(dmg.hpLost).toBe(5);
    expect(dmg.updated.hp).toBe(28);
    expect(steelYourResolve(dmg.updated).updated.sp).toBe(20);
    expect(takeABreather(dmg.updated).updated.sp).toBe(40);

    // 6. Dual Class merging (Fighter + Wizard inside preparePf2eActor!)
    const fighterClass = createPf2eItem('class', 'Воин', {
      hp: 10,
      keyAbilityOptions: ['str', 'dex'],
      perception: 2,
      savingThrows: { fortitude: 2, reflex: 2, will: 1 },
      attacks: { simple: 2, martial: 2, advanced: 1, unarmed: 2 },
      defenses: { unarmored: 1, light: 1, medium: 1, heavy: 1 },
      classDC: 1,
      trainedSkillsAdditional: 3,
    });
    const wizardClass = createPf2eItem('class', 'Волшебник', {
      hp: 6,
      keyAbilityOptions: ['int'],
      perception: 1,
      savingThrows: { fortitude: 1, reflex: 1, will: 2 },
      attacks: { simple: 1, martial: 0, advanced: 0, unarmed: 1 },
      defenses: { unarmored: 1, light: 0, medium: 0, heavy: 0 },
      classDC: 1,
      trainedSkillsAdditional: 2,
    });
    const merged = mergeDualClassProfiles(
      fighterClass.system as unknown as ClassSystemData,
      wizardClass.system as unknown as ClassSystemData,
    );
    expect(merged.hp).toBe(10);
    expect(merged.savingThrows).toEqual({ fortitude: 2, reflex: 2, will: 2 });

    // 8. Mythic (War of Immortals: Mythic Proficiency 10 + level)
    const mythic = createMythicState('Guardians Call');
    const spent = spendMythicPointForProficiency(mythic, 12);
    expect(spent.ok).toBe(true);
    expect(spent.mythicProficiencyBonus).toBe(22); // 10 + 12!
    expect(spent.updated.mythicPoints).toBe(2);
    expect(recoverMythicPoints(spent.updated, 1).mythicPoints).toBe(3);

    // 9. Relics gift progression & validation
    expect(getRelicGiftAllowanceForLevel(17)).toEqual({ minor: 2, major: 2, grand: 1, total: 5 });
    const invalidRelic = validateRelicGifts(5, [
      { name: 'Spark', tier: 'minor', aspect: 'fire' },
      { name: 'Nova', tier: 'major', aspect: 'fire' }, // Major not allowed until level 9!
    ]);
    expect(invalidRelic.valid).toBe(false);

    // End-to-end live Stamina + Dual Class toggle via @delve/sdk PluginManager!
    const pm = new PluginManager({ coreVersion: SDK_PACKAGE_VERSION, i18n: new I18nManager('ru') });
    pm.installPlugin(createPf2eSystemPlugin(), 'builtin');
    await pm.enablePlugin(PF2E_SYSTEM_ID, 'world-variants');
    pm.registry.setSetting(PF2E_SYSTEM_ID, 'stamina', true);
    pm.registry.setSetting(PF2E_SYSTEM_ID, 'dualClass', true);

    const dualHero = createPf2eActor(
      'character',
      'Воин-Волшебник',
      {
        details: {
          level: 5,
          xp: { value: 0, max: 1000 },
          keyAttribute: 'str',
          ancestryHp: 8,
          classHp: 6,
          languages: ['common'],
          biography: '',
          deity: '',
        },
        abilities: { str: 4, dex: 2, con: 3, int: 3, wis: 1, cha: 0 },
        attributes: {
          hp: { value: 99, temp: 0, flatBonus: 0 },
          sp: { value: 99, max: 0 },
          heroPoints: { value: 1, max: 3 },
          focusPoints: { value: 0, max: 0 },
          speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
          initiativeStatistic: 'perception',
          iwr: { immunities: [], weaknesses: [], resistances: [] },
        },
      },
      [fighterClass, wizardClass],
    );

    const prepared = pm.registry.runPrepareActorData(dualHero);
    const d = prepared.system.derived as CharacterDerivedData;
    // Dual class takes Fighter's 10 HP & Wizard's Expert Will! Stamina splits 10 HP -> 5 HP/lv + 5 SP/lv!
    expect(d.maxHp).toBe(33); // 8 + 5*5
    expect(d.stamina).toEqual({ value: 40, max: 40, resolve: 4, maxResolve: 4 });
    expect(d.saves.will.totalModifier).toBe(10); // WIS 1 + Expert(4+5) from Wizard!
    expect(d.saves.fortitude.totalModifier).toBe(12); // CON 3 + Expert(4+5) from Fighter!

    // Also verify standard preparePf2eActor matches
    const nonStamina = preparePf2eActor(dualHero, { stamina: false, dualClass: true });
    expect((nonStamina.system.derived as CharacterDerivedData).maxHp).toBe(73);
  });
});
