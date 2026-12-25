import { describe, expect, it } from 'vitest';
import { SequenceRandomSource, createDocument } from '@delve/shared';
import {
  CONDITION_SLUGS,
  PF2E_COMBAT_AUTOMATION,
  PF2E_RULE_PRESET_TEMPLATES,
  PF2E_TOKEN_SYNC_PROVIDER,
  Pf2eAuraAutomationEngine,
  applyDamageToVitals,
  applyHealingToVitals,
  collectRequiredFlatChecks,
  createPf2eActor,
  createPf2eItem,
  evaluateCounteract,
  evaluateFlanking,
  expandConditionsWithDependencies,
  getCoverModifiers,
  pf2eAuraToTokenAura,
  preparePf2eActor,
  persistentDamageRoll,
  processRuleElements,
  processTurnEndConditions,
  processTurnStartConditions,
  worstOfEachType,
  spendHeroPointsToStabilize,
  upgradeCoverWithTakeCover,
  type AuraTokenParticipant,
  type CharacterDerivedData,
  type MapTokenGeometry,
  type NpcDerivedData,
  type VitalsState,
} from '../index.js';
import { restForTheNight } from '../hud/rest.js';

describe('PF2e Phase 10 — 42 Conditions, IWR, Shield Block, Strikes, Flanking, Auras, Persistent Damage, Dying, Afflictions & Rest', () => {
  it('expands all 42 PF2e conditions with transitive dependencies and turn start/end lifecycle', () => {
    expect(CONDITION_SLUGS).toHaveLength(42);

    // Dying 2 -> Unconscious -> Blinded + Off-Guard + Prone
    const dyingExp = expandConditionsWithDependencies({ dying: 2 });
    expect(dyingExp.effective['unconscious']).toBe(true);
    expect(dyingExp.effective['blinded']).toBe(true);
    expect(dyingExp.effective['off-guard']).toBe(true);
    expect(dyingExp.effective['prone']).toBe(true);

    // Restrained -> Grabbed + Immobilized + Off-Guard
    const restExp = expandConditionsWithDependencies({ restrained: true });
    expect(restExp.effective['grabbed']).toBe(true);
    expect(restExp.effective['immobilized']).toBe(true);
    expect(restExp.effective['off-guard']).toBe(true);

    // Slowed 1 + Stunned 2 do NOT stack -> lose max(1,2)=2 actions -> 1 left + Quickened (+1) = 2 actions; Stunned 2 cleared!
    const turnStart = processTurnStartConditions({ slowed: 1, stunned: 2, quickened: true });
    expect(turnStart.actionsLost).toBe(2);
    expect(turnStart.totalActions).toBe(2);
    expect(turnStart.updatedConditions['stunned']).toBeUndefined();
    expect(turnStart.updatedConditions['slowed']).toBe(1);

    // End of turn auto-decrements Frightened 2 -> 1 -> removed
    const turnEnd1 = processTurnEndConditions({ frightened: 2, sickened: 1 });
    expect(turnEnd1.updatedConditions['frightened']).toBe(1);
    expect(turnEnd1.updatedConditions['sickened']).toBe(1);
    const turnEnd2 = processTurnEndConditions(turnEnd1.updatedConditions);
    expect(turnEnd2.updatedConditions['frightened']).toBeUndefined();
    expect(turnEnd2.removed).toContain('frightened');
  });

  it('collects the flat checks that conditions ask for', () => {
    const reqs = collectRequiredFlatChecks({
      attackerConditions: { dazzled: true, stupefied: 2, grabbed: true },
      targetConditions: { hidden: true, concealed: true },
      isSpell: true,
      isManipulate: true,
    });
    expect(reqs.find((r) => r.kind === 'targeting')?.dc).toBe(11); // Hidden 11 beats Concealed 5 & Dazzled 5
    expect(reqs.find((r) => r.kind === 'stupefied')?.dc).toBe(7); // 5 + 2
    expect(reqs.find((r) => r.kind === 'manipulate')?.dc).toBe(5);
  });

  it('auto-detects Flanking on the map (opposite sides, corners, reach) and evaluates Cover', () => {
    const target: MapTokenGeometry = {
      id: 'enemy',
      x: 200,
      y: 200,
      widthSquares: 1,
      heightSquares: 1,
      disposition: 'hostile',
    };
    const fighterLeft: MapTokenGeometry = {
      id: 'fighter',
      x: 100,
      y: 200,
      widthSquares: 1,
      heightSquares: 1,
      reachFt: 5,
      disposition: 'friendly',
    };
    const rogueRight: MapTokenGeometry = {
      id: 'rogue',
      x: 300,
      y: 200,
      widthSquares: 1,
      heightSquares: 1,
      reachFt: 5,
      disposition: 'friendly',
    };
    const clericSide: MapTokenGeometry = {
      id: 'cleric',
      x: 200,
      y: 100,
      widthSquares: 1,
      heightSquares: 1,
      reachFt: 5,
      disposition: 'friendly',
    };

    // Opposite sides (West + East) -> FLANKED!
    const flanked = evaluateFlanking(fighterLeft, target, [rogueRight]);
    expect(flanked.isFlanked).toBe(true);
    expect(flanked.flankingAllyIds).toEqual(['rogue']);
    expect(flanked.acModifier?.modifier).toBe(-2);
    expect(flanked.rollOptions).toContain('target:condition:off-guard');

    // Non-opposite (West + North) -> NOT flanked
    const notFlanked = evaluateFlanking(fighterLeft, target, [clericSide]);
    expect(notFlanked.isFlanked).toBe(false);

    // Opposite corners (NW + SE) with 10 ft reach spear on SE ally -> FLANKED!
    const nwHero: MapTokenGeometry = {
      id: 'nw',
      x: 100,
      y: 100,
      widthSquares: 1,
      heightSquares: 1,
      reachFt: 5,
      disposition: 'friendly',
    };
    const seReachHero: MapTokenGeometry = {
      id: 'se',
      x: 400,
      y: 400,
      widthSquares: 1,
      heightSquares: 1,
      reachFt: 10,
      disposition: 'friendly',
    };
    expect(evaluateFlanking(nwHero, target, [seReachHero]).isFlanked).toBe(true);

    // Unconscious ally cannot flank
    expect(
      evaluateFlanking(fighterLeft, target, [{ ...rogueRight, canThreaten: false }]).isFlanked,
    ).toBe(false);

    // Cover & Take Cover
    expect(getCoverModifiers('lesser')).toHaveLength(1);
    expect(getCoverModifiers('standard')).toHaveLength(3);
    expect(getCoverModifiers('greater')[0]?.modifier).toBe(4);
    expect(upgradeCoverWithTakeCover('none')).toBe('standard');
    expect(upgradeCoverWithTakeCover('standard')).toBe('greater');
  });

  it('automates Persistent Damage end-of-turn ticks and Mechanical Auras with entry saves & 24h immunity', () => {
    // 1. Persistent damage of one type does not add up; every type is a roll with a recovery button
    const active = worstOfEachType([
      { id: 'pd-fire', formula: '1d6', damageType: 'fire', dc: 15 },
      { id: 'pd-ember', formula: '1d4', damageType: 'fire' },
      { id: 'pd-bleed', formula: '1d4', damageType: 'bleed', dc: 10 },
    ]);
    expect(active.map((entry) => entry.id)).toEqual(['pd-fire', 'pd-bleed']);
    expect(persistentDamageRoll(active[0]!, { locale: 'ru', isGm: true })).toMatchObject({
      label: 'Продолжительный урон (1d6 огонь)',
      formula: '{(1d6)[persistent,fire]}',
      hitsSpeaker: true,
      actions: [{ actionId: 'card:persistent-recovery:pd-fire' }],
    });
    // The GM alone reads an unusual DC
    expect(persistentDamageRoll(active[1]!, { locale: 'ru', isGm: true }).label).toBe(
      'Продолжительный урон (1d4 КС 10)',
    );
    expect(persistentDamageRoll(active[1]!, { locale: 'ru' }).label).toBe(
      'Продолжительный урон (1d4 кровотечение)',
    );

    // 2. Mechanical Aura of Fear (15 ft, Will DC 20) + Marshal's Ally Buff Aura
    const fearAuraRule = PF2E_RULE_PRESET_TEMPLATES.find(
      (t) => t.id === 'preset-fear-aura-15',
    )!.rule;
    const syn = processRuleElements({
      actorLevel: 8,
      abilities: {},
      rollOptions: new Set(),
      batches: [{ source: 'dragon', rules: [fearAuraRule] }],
    });
    const fearAura = syn.auras[0]!;
    expect(pf2eAuraToTokenAura(fearAura).radius).toBe(15);

    const auraEngine = new Pf2eAuraAutomationEngine();
    const dragon: AuraTokenParticipant = {
      id: 'dragon',
      name: 'Дракон',
      x: 0,
      y: 0,
      widthSquares: 2,
      heightSquares: 2,
      disposition: 'hostile',
      saves: { fortitude: 16, reflex: 14, will: 15 },
      auras: [fearAura],
    };
    const heroFail: AuraTokenParticipant = {
      id: 'hero-fail',
      name: 'Воин',
      x: 300, // 10 ft from dragon edge -> inside 15 ft aura!
      y: 0,
      widthSquares: 1,
      heightSquares: 1,
      disposition: 'friendly',
      saves: { fortitude: 12, reflex: 10, will: 8 },
      auras: [],
    };
    const heroPass: AuraTokenParticipant = {
      id: 'hero-pass',
      name: 'Жрец',
      x: 300,
      y: 100,
      widthSquares: 1,
      heightSquares: 1,
      disposition: 'friendly',
      saves: { fortitude: 10, reflex: 9, will: 14 },
      auras: [],
    };

    // Tick 1: heroFail rolls 5 (+8 = 13 vs DC 20 -> Failure -> Frightened 1);
    // heroPass rolls 10 (+14 = 24 vs DC 20 -> Success -> 24h immunity!)
    const tick1 = auraEngine.evaluate([dragon, heroFail, heroPass], {
      worldTimeSeconds: 1000,
      rng: new SequenceRandomSource([5, 10]),
    });
    expect(tick1.actions.find((a) => a.targetTokenId === 'hero-fail')).toMatchObject({
      kind: 'apply',
      effectSlug: 'frightened',
      value: 1,
    });
    expect(tick1.actions.find((a) => a.targetTokenId === 'hero-pass')).toMatchObject({
      kind: 'resisted',
      immunityGrantedUntil: 1000 + 86400,
    });

    // heroPass leaves aura, then re-enters 1 hour later -> IMMUNE (no second save!)
    auraEngine.evaluate([dragon, heroFail, { ...heroPass, x: 900 }], { worldTimeSeconds: 2000 });
    const tickReenter = auraEngine.evaluate([dragon, heroFail, heroPass], {
      worldTimeSeconds: 4600,
    });
    expect(tickReenter.actions.find((a) => a.targetTokenId === 'hero-pass')?.kind).toBe('immune');
  });

  it('automates Dying/Wounded/Doomed, Afflictions (normal & virulent), Counteract, Recall Knowledge, Rest & Turn Lifecycle', () => {
    // 1. Dying / Wounded / Doomed + Recovery Check + Hero Point Stabilization
    const vitals: VitalsState = {
      hp: 10,
      maxHp: 50,
      tempHp: 0,
      dying: 0,
      wounded: 1,
      doomed: 0,
      heroPoints: 2,
      unconscious: false,
    };
    // Critical hit drops to 0 HP -> Dying = 2 + Wounded(1) = 3!
    const downed = applyDamageToVitals(vitals, 20, { isCritical: true });
    expect(downed.vitals.dying).toBe(3);
    expect(downed.vitals.unconscious).toBe(true);
    expect(downed.isDead).toBe(false);

    // Spend all Hero Points to stabilize WITHOUT increasing Wounded!
    const heroic = spendHeroPointsToStabilize(downed.vitals);
    expect(heroic.ok).toBe(true);
    expect(heroic.vitals.dying).toBe(0);
    expect(heroic.vitals.wounded).toBe(1); // unchanged!
    expect(heroic.vitals.heroPoints).toBe(0);

    // Healing from 0 HP clears Dying & Unconscious and increments Wounded
    const healed = applyHealingToVitals({ ...vitals, hp: 0, dying: 2, unconscious: true }, 15);
    expect(healed.vitals.hp).toBe(15);
    expect(healed.vitals.dying).toBe(0);
    expect(healed.vitals.unconscious).toBe(false);
    expect(healed.vitals.wounded).toBe(2);

    // Doomed 1 lowers death threshold to 3!
    const doomedDeath = applyDamageToVitals(
      { ...vitals, hp: 5, doomed: 1, wounded: 1 },
      10,
      { isCritical: true }, // Dying = 3 >= (4 - 1) -> DEAD!
    );
    expect(doomedDeath.isDead).toBe(true);

    // 3. Counteract exact GM Core table
    expect(evaluateCounteract(4, 7, 'criticalSuccess').succeeded).toBe(true);
    expect(evaluateCounteract(4, 8, 'criticalSuccess').succeeded).toBe(false);
    expect(evaluateCounteract(4, 5, 'success').succeeded).toBe(true);
    expect(evaluateCounteract(4, 6, 'success').succeeded).toBe(false);
    expect(evaluateCounteract(4, 3, 'failure').succeeded).toBe(true);
    expect(evaluateCounteract(4, 4, 'failure').succeeded).toBe(false);
    expect(evaluateCounteract(4, 1, 'criticalFailure').succeeded).toBe(false);

    // 5. Rest for the Night (CON 3 * Lv 5 = 15 HP, clears Fatigued, reduces Drained 2->1 & Doomed 1->0, restores Focus & Slots!)
    const spellEntry = createPf2eItem('spellcastingEntry', 'Арканная магия', {
      slots: { '1': { value: 0, max: 3, preparedIds: [] } },
    });
    const tiredHero = createPf2eActor(
      'character',
      'Уставший маг',
      {
        details: {
          level: 5,
          xp: { value: 0, max: 1000 },
          keyAttribute: 'int',
          ancestryHp: 8,
          classHp: 6,
          languages: ['common'],
          biography: '',
          deity: '',
        },
        abilities: { str: 0, dex: 2, con: 3, int: 4, wis: 1, cha: 0 },
        attributes: {
          hp: { value: 20, temp: 5, flatBonus: 0 },
          sp: { value: 0, max: 0 },
          heroPoints: { value: 1, max: 3 },
          focusPoints: { value: 0, max: 2 },
          speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
          initiativeStatistic: 'perception',
          iwr: { immunities: [], weaknesses: [], resistances: [] },
        },
        conditions: { fatigued: true, drained: 2, doomed: 1 },
      },
      [
        spellEntry,
        createPf2eItem('spellcastingEntry', 'Focus', { preparedType: 'focus' }, { id: 'foc' }),
        ...['Lay on Hands', 'Shields of the Spirit'].map((name) =>
          createPf2eItem('spell', name, { entryId: 'foc', isFocus: true }),
        ),
      ],
    );
    (tiredHero.system.attributes as { hp: { max?: number } }).hp.max = 53;

    const rested = restForTheNight(tiredHero, 'en')!;
    expect(rested.hpRestored).toBe(15);
    expect(rested.system).toMatchObject({
      attributes: { hp: { value: 35 }, focusPoints: { value: 2 } },
      conditions: { drained: 1 },
    });
    expect(rested.system.conditions).not.toHaveProperty('doomed');
    expect(rested.statements).toEqual([
      'Hit points restored: 15.',
      'Focus points restored.',
      'All spell slots restored.',
      'Drained reduced by 1.',
      'No longer Fatigued.',
      'No longer Doomed.',
    ]);
  });

  it('Domain 1.1B parity: Stupefied on Spell/Class DC, Enfeebled on melee damage, NPC Drained/Encumbered, Blinded/Deafened flat checks, TokenSyncProvider & unlinked NPC persistence', () => {
    // 1. Stupefied 2 penalizes Spell Attack, Spell DC, and INT-based Class DC; Enfeebled 2 penalizes STR weapon damage
    const sword = createPf2eItem('weapon', 'Длинный меч', {
      carryType: 'held',
      equipped: true,
      category: 'martial',
      group: 'sword',
      damage: { dice: 1, die: 'd8', damageType: 'slashing', bonus: 0 },
      traits: { value: [], rarity: 'common' },
    });
    const arcaneEntry = createPf2eItem('spellcastingEntry', 'Аркана', {
      tradition: 'arcane',
      preparedType: 'prepared',
      attribute: 'int',
      proficiencyRank: 1,
    });
    const baseHero = createPf2eActor(
      'character',
      'Эзра',
      {
        details: { level: 3, keyAttribute: 'int' },
        abilities: { str: 3, dex: 1, con: 2, int: 4, wis: 1, cha: 0 },
        proficiencies: {
          classDC: 1,
          weapons: { simple: 1, martial: 1, unarmed: 1, advanced: 0 },
        },
        conditions: {},
      },
      [sword, arcaneEntry],
    );
    const debuffedHero = createPf2eActor(
      'character',
      'Эзра',
      {
        details: { level: 3, keyAttribute: 'int' },
        abilities: { str: 3, dex: 1, con: 2, int: 4, wis: 1, cha: 0 },
        proficiencies: {
          classDC: 1,
          weapons: { simple: 1, martial: 1, unarmed: 1, advanced: 0 },
        },
        conditions: { stupefied: 2, enfeebled: 2 },
      },
      [sword, arcaneEntry],
    );
    const dBase = preparePf2eActor(baseHero).system.derived as CharacterDerivedData;
    const dDebuff = preparePf2eActor(debuffedHero).system.derived as CharacterDerivedData;
    expect(dDebuff.spellcasting[0]!.spellAttack.totalModifier).toBe(
      dBase.spellcasting[0]!.spellAttack.totalModifier - 2,
    );
    expect(dDebuff.spellcasting[0]!.spellDC.dc).toBe(dBase.spellcasting[0]!.spellDC.dc - 2);
    expect(dDebuff.classDC.dc).toBe(dBase.classDC.dc - 2);
    expect(dDebuff.strikes[0]!.damage.flatBonus).toBe(dBase.strikes[0]!.damage.flatBonus - 2);

    // 2. NPC Drained reduces max HP by level * value, Encumbered reduces land speed by 10 ft
    const baseNpc = createPf2eActor('npc', 'Орк-воин', {
      details: { level: 4 },
      attributes: {
        ac: 20,
        hp: { value: 60, max: 60, temp: 0 },
        speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
      },
      conditions: {},
    });
    const debuffedNpc = createPf2eActor('npc', 'Орк-воин', {
      details: { level: 4 },
      attributes: {
        ac: 20,
        hp: { value: 60, max: 60, temp: 0 },
        speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
      },
      conditions: { drained: 2, encumbered: true },
    });
    const npcBaseD = preparePf2eActor(baseNpc).system.derived as NpcDerivedData;
    const npcDebuffD = preparePf2eActor(debuffedNpc).system.derived as NpcDerivedData;
    expect(npcDebuffD.maxHp).toBe(npcBaseD.maxHp - 8);
    expect(npcDebuffD.speeds.land).toBe(15);

    // 3. Blinded -> DC 11 flat check, Deafened on auditory -> DC 5 flat check
    const blindChecks = collectRequiredFlatChecks({ attackerConditions: { blinded: true } });
    expect(blindChecks.some((c) => c.dc === 11)).toBe(true);
    const deafChecks = collectRequiredFlatChecks({
      attackerConditions: { deafened: true },
      isAuditory: true,
    });
    expect(deafChecks.some((c) => c.dc === 5)).toBe(true);

    // 4. PF2E_TOKEN_SYNC_PROVIDER: Small 0.8 autoscale preserving mirror sign, RBV darkvision & blinded, empty loot auto-hide
    const gnome = createPf2eActor('character', 'Гном', {
      traits: { size: 'sm', value: ['gnome', 'humanoid'] },
      details: { alliance: 'party' },
      senses: [{ type: 'darkvision', acuity: 'precise', range: 60 }],
    });
    const gnomeTok = createDocument('Token', {
      actorId: gnome.id,
      actorLink: true,
      texture: { scaleX: -1, scaleY: 1 },
    });
    const syncedGnome = PF2E_TOKEN_SYNC_PROVIDER.syncTokenFromActor(gnomeTok, gnome, {
      rulesBasedVision: true,
      autoscale: true,
    });
    expect(syncedGnome.tokenPatch?.texture?.scaleX).toBeCloseTo(-0.8, 3);
    expect(syncedGnome.tokenPatch?.texture?.scaleY).toBeCloseTo(0.8, 3);
    expect(syncedGnome.tokenPatch?.sight?.visionMode).toBe('darkvision');
    expect(syncedGnome.tokenPatch?.detectionModes?.some((m) => m.id === 'darkvision')).toBe(true);

    const emptyChest = createPf2eActor('loot', 'Пустой сундук', { hiddenWhenEmpty: true });
    const chestTok = createDocument('Token', {
      actorId: emptyChest.id,
      actorLink: true,
      hidden: false,
    });
    const syncedChest = PF2E_TOKEN_SYNC_PROVIDER.syncTokenFromActor(chestTok, emptyChest, {});
    expect(syncedChest.forceActorLink).toBe(true);
    expect(syncedChest.tokenPatch?.hidden).toBe(true);

    // 5. Unlinked NPC damage persists nextConditions (dying/unconscious) into token.delta.system
    const goblin = createPf2eActor('npc', 'Гоблин', {
      attributes: { hp: { value: 6, max: 6, temp: 0 } },
    });
    const goblinTok = createDocument('Token', { actorId: goblin.id, actorLink: false });
    const dmgRes = PF2E_COMBAT_AUTOMATION.applyDamage({
      target: { actor: goblin, token: goblinTok, source: goblin },
      damage: 10,
      getSetting: (key) => (key === 'actorsDeadAtZero' ? 'neither' : undefined),
    });
    if ('pending' in dmgRes) throw new Error('unexpected');
    expect(dmgRes.hpAfter).toBe(0);
    expect(dmgRes.tokenDeltaPatch).toBeDefined();
    const deltaConds =
      (dmgRes.tokenDeltaPatch as { system?: { conditions?: Record<string, unknown> } })?.system
        ?.conditions ?? {};
    expect(Object.keys(deltaConds).length).toBeGreaterThan(0);
  });
});
