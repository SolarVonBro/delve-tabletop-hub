import { describe, expect, it } from 'vitest';
import { SequenceRandomSource, createDocument } from '@delve/shared';
import {
  CONDITION_SLUGS,
  PF2E_COMBAT_AUTOMATION,
  PF2E_RULE_PRESET_TEMPLATES,
  PF2E_TOKEN_SYNC_PROVIDER,
  Pf2eAuraAutomationEngine,
  advanceAfflictionTimer,
  applyDamageToVitals,
  applyDegreeOfSuccessAdjustments,
  applyHealingToVitals,
  collectRequiredFlatChecks,
  createPf2eActor,
  createPf2eItem,
  evaluateAfflictionSave,
  evaluateCounteract,
  evaluateFlanking,
  evaluateIwrDamage,
  executeRecallKnowledge,
  executeStrike,
  expandConditionsWithDependencies,
  getCoverModifiers,
  pf2eAuraToTokenAura,
  preparePf2eActor,
  processPersistentDamageTurnEnd,
  processRuleElements,
  processTurnEndConditions,
  processTurnStartConditions,
  resolveRollTwiceMode,
  resolveShieldBlock,
  rollRecoveryCheck,
  runCombatTurnEnd,
  runCombatTurnStart,
  spendHeroPointsToStabilize,
  upgradeCoverWithTakeCover,
  type AfflictionState,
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

  it('runs exact PF2e IWR pipeline (Immunities -> highest Weakness -> highest Resistance with exceptions & doubleVs) and Shield Block', () => {
    // 1. Immunity blocks fire (does NOT trigger Fire weakness!), Silver bypasses Physical resistance, Weakness Silver 5 triggers!
    const iwr1 = evaluateIwrDamage(
      [
        { amount: 14, damageType: 'slashing', materials: ['dawnsilver'], traits: ['magical'] },
        { amount: 6, damageType: 'fire', traits: ['fire', 'magical'] },
      ],
      {
        immunities: [{ type: 'fire' }],
        weaknesses: [
          { type: 'fire', value: 10 }, // blocked by fire immunity!
          { type: 'silver', value: 5 },
          { type: 'slashing', value: 3 }, // lower than silver 5 -> suppressed (only highest weakness per instance!)
        ],
        resistances: [
          { type: 'physical', value: 10, exceptions: ['silver'] }, // bypassed by dawnsilver!
        ],
      },
      'full',
    );
    expect(iwr1.components[1]?.immune).toBe(true);
    expect(iwr1.totalWeaknessAdded).toBe(5);
    expect(iwr1.totalResistanceBlocked).toBe(0);
    expect(iwr1.totalFinal).toBe(19); // 14 + 5 silver weakness

    // 2. Resistance with `doubleVs: ['non-magical']` doubles 5 -> 10 on non-magical hit, stays 5 on magical hit
    const ghostProfile = {
      immunities: [],
      weaknesses: [],
      resistances: [{ type: 'all-damage', value: 5, doubleVs: ['non-magical'] }],
    };
    const nonMagic = evaluateIwrDamage([{ amount: 12, damageType: 'slashing' }], ghostProfile);
    expect(nonMagic.totalResistanceBlocked).toBe(10);
    expect(nonMagic.totalFinal).toBe(2);

    const magicHalf = evaluateIwrDamage(
      [{ amount: 13, damageType: 'slashing', traits: ['magical'] }],
      ghostProfile,
      'half', // Halved BEFORE IWR: floor(13/2)=6, then resistance 5 -> 1!
    );
    expect(magicHalf.totalFinal).toBe(1);

    // 3. Shield Block: incoming 18 dmg, Hardness 8 -> 10 damage simultaneously to Shield & Character (TempHP 4 absorbed first!)
    const block = resolveShieldBlock({
      incomingDamage: 18,
      actorHp: 40,
      actorTempHp: 4,
      shield: { hardness: 8, hp: 20, maxHp: 20, brokenThreshold: 10, raised: true },
    });
    expect(block.blocked).toBe(true);
    expect(block.preventedDamage).toBe(8);
    expect(block.damageToShield).toBe(10);
    expect(block.newShieldHp).toBe(10);
    expect(block.shieldBroken).toBe(true); // 10 <= BT 10!
    expect(block.newActorTempHp).toBe(0);
    expect(block.newActorHp).toBe(34); // 40 - (10 - 4 temp)

    // Cannot block with broken shield
    const failBlock = resolveShieldBlock({
      incomingDamage: 10,
      actorHp: 34,
      actorTempHp: 0,
      shield: { hardness: 8, hp: 10, maxHp: 20, brokenThreshold: 10, raised: true },
    });
    expect(failBlock.blocked).toBe(false);
  });

  it('automates Strikes, Stealth Flat Checks, Fortune/Misfortune cancellation, AdjustDegreeOfSuccess, Fatal/Deadly/Forceful/Splash & CritSpec', () => {
    // 1. Stealth & Stupefied flat check collection
    const reqs = collectRequiredFlatChecks({
      attackerConditions: { dazzled: true, stupefied: 2, grabbed: true },
      targetConditions: { hidden: true, concealed: true },
      isSpell: true,
      isManipulate: true,
    });
    expect(reqs.find((r) => r.kind === 'targeting')?.dc).toBe(11); // Hidden 11 beats Concealed 5 & Dazzled 5
    expect(reqs.find((r) => r.kind === 'stupefied')?.dc).toBe(7); // 5 + 2
    expect(reqs.find((r) => r.kind === 'manipulate')?.dc).toBe(5);

    // 2. Fortune + Misfortune cancel cleanly to normal!
    expect(
      resolveRollTwiceMode(
        'attack-roll',
        [
          { selector: 'attack-roll', keep: 'higher', predicate: [], source: 'true-strike' },
          { selector: 'd20', keep: 'lower', predicate: [], source: 'misfortune' },
        ],
        new Set(),
      ),
    ).toBe('normal');

    // 3. Evasion AdjustDegreeOfSuccess upgrades Reflex Success -> Critical Success
    const baseSuccess = {
      degree: 'success' as const,
      degreeIndex: 2 as const,
      unadjustedDegree: 'success' as const,
      naturalAdjustment: 0 as const,
      ruleAdjustment: 0,
      delta: 2,
      labelRu: 'Успех',
      labelEn: 'Success',
    };
    const evasion = applyDegreeOfSuccessAdjustments(
      baseSuccess,
      'reflex',
      [
        {
          selector: 'reflex',
          adjustments: { success: 'one-degree-better' },
          predicate: [],
          source: 'evasion',
        },
      ],
      new Set(),
    );
    expect(evasion.degree).toBe('criticalSuccess');

    // 4. Full Critical Strike with Fatal d10 + Forceful + Flurry MAP (-3) + Sneak Attack DamageDice + Pick CritSpec!
    // Sequence: attack d20=19 (+14 base -3 MAP = 30 vs AC 20 -> Crit Success!),
    // 2d10 fatal base dice (7, 8 = 15), +4 flat +2 forceful (2 dice * 1 on 2nd strike) = 21 -> *2 = 42 + 4 pick critSpec (2*2) = 46,
    // + 1d10 extra fatal die (9) = 55! + Sneak Attack 2d6 (4, 5 = 9) * 2 = 18!
    const critStrike = executeStrike({
      name: 'Тяжёлая кирка',
      selector: 'strike-attack-roll',
      group: 'pick',
      baseModifiers: [{ slug: 'base', label: 'Атака', type: 'ability', modifier: 14 }],
      attackNumber: 2,
      targetAc: 20,
      traits: ['fatal-d10', 'forceful'],
      damage: { dice: 2, die: 'd6', flatBonus: 4, damageType: 'piercing' },
      hasCritSpec: true,
      mapRules: [
        {
          selector: 'strike-attack-roll',
          value: -3,
          label: 'Flurry',
          predicate: [],
          source: 'ranger',
        },
      ],
      extraDamageDice: [
        {
          slug: 'sneak-attack',
          selector: 'strike-damage',
          label: 'Скрытая атака',
          diceNumber: 2,
          dieSize: 'd6',
          damageType: 'piercing',
          category: 'precision',
          critical: null,
          predicate: ['target:condition:off-guard'],
          source: 'rogue',
        },
      ],
      rollOptions: new Set(['target:condition:off-guard']),
      rng: new SequenceRandomSource([19, 7, 8, 9, 4, 5]),
    });

    expect(critStrike.mapApplied).toBe(-3);
    expect(critStrike.degreeOfSuccess.degree).toBe('criticalSuccess');
    expect(critStrike.damageComponents[0]?.amount).toBe(55);
    expect(critStrike.damageComponents[1]?.amount).toBe(18);
    expect(critStrike.totalDamage).toBe(73);
    expect(critStrike.critSpecTriggered?.ru).toContain('+2 дополнительного урона');

    // 5. Hidden target flat check failure (roll 5 < DC 11) causes auto-miss!
    const missedHidden = executeStrike({
      name: 'Меч',
      selector: 'strike-attack-roll',
      baseModifiers: [{ slug: 'base', label: 'Атака', type: 'ability', modifier: 15 }],
      attackNumber: 1,
      targetAc: 15,
      traits: [],
      damage: { dice: 1, die: 'd8', flatBonus: 4, damageType: 'slashing' },
      rollOptions: new Set(),
      targetConditions: { hidden: true },
      rng: new SequenceRandomSource([5]),
    });
    expect(missedHidden.missedByFlatCheck).toBe(true);
    expect(missedHidden.totalDamage).toBe(0);

    // 6. Splash bomb deals splash damage even on normal Failure (not Crit Failure!)
    const bombMiss = executeStrike({
      name: 'Алхимический огонь',
      selector: 'strike-attack-roll',
      baseModifiers: [{ slug: 'base', label: 'Атака', type: 'ability', modifier: 10 }],
      attackNumber: 1,
      targetAc: 20,
      traits: ['splash'],
      damage: { dice: 1, die: 'd8', flatBonus: 0, damageType: 'fire', splash: 2 },
      rollOptions: new Set(),
      rng: new SequenceRandomSource([8]), // 8 + 10 = 18 vs AC 20 -> regular Failure
    });
    expect(bombMiss.degreeOfSuccess.degree).toBe('failure');
    expect(bombMiss.totalDamage).toBe(2);
    expect(bombMiss.damageComponents[0]?.category).toBe('splash');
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
    // 1. Persistent Damage: 1d6 Fire (roll 6 -> Fire Resistance 4 -> 2 dmg, flat check 16 >= 15 -> RECOVERED!)
    // + 1d4 Bleed (roll 3 -> 3 dmg, assisted flat check DC 10 roll 7 < 10 -> REMAINS!)
    const pd = processPersistentDamageTurnEnd(
      [
        { id: 'pd-fire', formula: '1d6', damageType: 'fire', dc: 15 },
        { id: 'pd-bleed', formula: '1d4', damageType: 'bleed', dc: 10 },
      ],
      { immunities: [], weaknesses: [], resistances: [{ type: 'fire', value: 4 }] },
      { rng: new SequenceRandomSource([6, 16, 3, 7]) },
    );
    expect(pd.totalDamageTaken).toBe(5); // 2 fire + 3 bleed
    expect(pd.removedIds).toEqual(['pd-fire']);
    expect(pd.remaining.map((r) => r.id)).toEqual(['pd-bleed']);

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

    // Recovery check on Dying 1 (DC 11): roll 12 -> Success -> Dying 0, Wounded increases to 2!
    const recov = rollRecoveryCheck(
      { ...vitals, hp: 0, dying: 1, unconscious: true },
      { rng: new SequenceRandomSource([12]) },
    );
    expect(recov.stabilized).toBe(true);
    expect(recov.vitals.dying).toBe(0);
    expect(recov.vitals.wounded).toBe(2);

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

    // 2. Affliction (Virulent poison: requires 2 consecutive successes to drop 1 stage!)
    const poison: AfflictionState = {
      id: 'aff-1',
      name: 'Чёрный лотос',
      category: 'poison',
      saveType: 'fortitude',
      saveDC: 20,
      virulent: true,
      onsetRemainingSeconds: 6,
      stage: 0,
      stageRemainingSeconds: 0,
      virulentSuccesses: 0,
      stages: [
        { stage: 1, durationSeconds: 6, damage: '2d6', damageType: 'poison' },
        {
          stage: 2,
          durationSeconds: 6,
          damage: '3d6',
          damageType: 'poison',
          conditions: ['drained'],
        },
      ],
    };
    const afterOnset = advanceAfflictionTimer(poison, 6);
    expect(afterOnset.saveDue).toBe(true);

    // Fail exposure save -> Stage 1
    const failSave = evaluateAfflictionSave(afterOnset.updated, 8, {
      rng: new SequenceRandomSource([5]), // 13 vs 20 -> Failure -> Stage 1
    });
    expect(failSave.newStage).toBe(1);

    // 1st Success on virulent -> still Stage 1 (virulentSuccesses = 1)
    const succ1 = evaluateAfflictionSave(failSave.updated, 12, {
      rng: new SequenceRandomSource([10]), // 22 vs 20 -> Success
    });
    expect(succ1.newStage).toBe(1);
    expect(succ1.updated.virulentSuccesses).toBe(1);

    // 2nd consecutive Success -> drops to Stage 0 (CURED!)
    const succ2 = evaluateAfflictionSave(succ1.updated, 12, {
      rng: new SequenceRandomSource([10]),
    });
    expect(succ2.cured).toBe(true);

    // 3. Counteract exact GM Core table
    expect(evaluateCounteract(4, 7, 'criticalSuccess').succeeded).toBe(true);
    expect(evaluateCounteract(4, 8, 'criticalSuccess').succeeded).toBe(false);
    expect(evaluateCounteract(4, 5, 'success').succeeded).toBe(true);
    expect(evaluateCounteract(4, 6, 'success').succeeded).toBe(false);
    expect(evaluateCounteract(4, 3, 'failure').succeeded).toBe(true);
    expect(evaluateCounteract(4, 4, 'failure').succeeded).toBe(false);
    expect(evaluateCounteract(4, 1, 'criticalFailure').succeeded).toBe(false);

    // 4. Recall Knowledge blind GM check (Lv 5 Rare = 20+5 = 25, Specific Lore -5 -> DC 20!)
    const rk = executeRecallKnowledge({
      skillSlug: 'dragon-lore',
      skillModifier: 12,
      targetLevel: 5,
      targetRarity: 'rare',
      loreSpecificity: 'specific',
      rng: new SequenceRandomSource([18]), // 18 + 12 = 30 vs DC 20 -> Crit Success!
    });
    expect(rk.rollMode).toBe('blindroll');
    expect(rk.dc).toBe(20);
    expect(rk.degree).toBe('criticalSuccess');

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
      [spellEntry],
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

    // 6. Combat Turn-Start (Regeneration disabled by fire vs active) & Turn-End (Persistent + Frightened -1)
    const startOk = runCombatTurnStart({
      vitals: { ...vitals, hp: 30 },
      conditions: { slowed: 1 },
      fastHealing: [{ type: 'regeneration', value: 10, deactivatedBy: ['fire'], source: 'troll' }],
      deactivatedDamageTypes: [],
    });
    expect(startOk.fastHealingApplied).toBe(10);
    expect(startOk.actionBudget.totalActions).toBe(2);

    const startDeactivated = runCombatTurnStart({
      vitals: { ...vitals, hp: 30 },
      conditions: {},
      fastHealing: [{ type: 'regeneration', value: 10, deactivatedBy: ['fire'], source: 'troll' }],
      deactivatedDamageTypes: ['fire'],
    });
    expect(startDeactivated.fastHealingApplied).toBe(0);

    const endRes = runCombatTurnEnd({
      vitals: { ...vitals, hp: 20 },
      conditions: { frightened: 2 },
      persistentDamage: [{ id: 'bleed-1', formula: '1d6', damageType: 'bleed', dc: 15 }],
      iwrProfile: { immunities: [], weaknesses: [], resistances: [] },
      rng: new SequenceRandomSource([4, 15]),
    });
    expect(endRes.updatedVitals.hp).toBe(16);
    expect(endRes.persistentDamage.removedIds).toEqual(['bleed-1']);
    expect(endRes.updatedConditions['frightened']).toBe(1);
  });

  it('Domain 1.1B parity: Stupefied on Spell/Class DC, Enfeebled on melee damage, NPC Drained/Encumbered, Blinded/Deafened flat checks, TokenSyncProvider & unlinked NPC persistence', () => {
    // 1. Stupefied 2 penalizes Spell Attack, Spell DC, and INT-based Class DC; Enfeebled 2 penalizes STR weapon damage
    const sword = createPf2eItem('weapon', 'Длинный меч', {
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
    const chestTok = createDocument('Token', { actorId: emptyChest.id, actorLink: true, hidden: false });
    const syncedChest = PF2E_TOKEN_SYNC_PROVIDER.syncTokenFromActor(chestTok, emptyChest, {});
    expect(syncedChest.forceActorLink).toBe(true);
    expect(syncedChest.tokenPatch?.hidden).toBe(true);

    // 5. Unlinked NPC damage persists nextConditions (dying/unconscious) into token.delta.system
    const goblin = createPf2eActor('npc', 'Гоблин', {
      attributes: { hp: { value: 6, max: 6, temp: 0 } },
    });
    const goblinTok = createDocument('Token', { actorId: goblin.id, actorLink: false });
    const dmgRes = PF2E_COMBAT_AUTOMATION.applyDamage({
      actor: goblin,
      token: goblinTok,
      rawAmount: 10,
      damageType: 'slashing',
      skipIwr: true,
    });
    expect(dmgRes.hpAfter).toBe(0);
    expect(dmgRes.tokenDeltaPatch).toBeDefined();
    const deltaConds = (
      (dmgRes.tokenDeltaPatch as { system?: { conditions?: Record<string, unknown> } })?.system
        ?.conditions ?? {}
    );
    expect(Object.keys(deltaConds).length).toBeGreaterThan(0);
  });
});
