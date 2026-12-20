import { describe, expect, it } from 'vitest';
import { SequenceRandomSource } from '@delve/shared';
import {
  Pf2eDurationTracker,
  calculateAutoHeightenedRank,
  castFromScroll,
  castFromStaff,
  castFromWand,
  castSpellFromEntry,
  createPf2eActor,
  createPf2eItem,
  createTrackedEffect,
  executeCounterspell,
  executeRitual,
  heightenSpell,
  preparePf2eActor,
  prepareSpellInSlot,
  prepareStaffDaily,
  refocusPool,
  spellAreaToTemplateDescriptor,
  type CharacterDerivedData,
  type SpellDefinitionInput,
  type SpellcastingEntryState,
} from '../index.js';

const FIREBALL: SpellDefinitionInput = {
  id: 'spell-fireball',
  slug: 'fireball',
  name: 'Огненный шар',
  baseRank: 3,
  traditions: ['arcane', 'primal'],
  damageFormula: '6d6',
  damageType: 'fire',
  area: { type: 'burst', value: 20 },
  defenseSave: 'reflex',
  basicSave: true,
  heightening: { type: 'interval', interval: 1, damageDelta: '2d6' },
};

const HEAL_2A: SpellDefinitionInput = {
  id: 'spell-heal',
  slug: 'heal',
  name: 'Исцеление',
  baseRank: 1,
  traditions: ['divine', 'primal'],
  healingFormula: '1d8 + 8',
  heightening: { type: 'interval', interval: 1, healingDelta: '1d8 + 8' },
};

const FEAR_SPELL: SpellDefinitionInput = {
  id: 'spell-fear',
  slug: 'fear',
  name: 'Страх',
  baseRank: 1,
  traditions: ['arcane', 'divine', 'occult', 'primal'],
  targets: '1 creature',
  duration: 'varies',
  heightening: {
    type: 'fixed',
    levels: {
      3: { targets: 'up to 5 creatures', notes: 'Вы можете выбрать до 5 целей.' },
    },
  },
};

const ELECTRIC_ARC: SpellDefinitionInput = {
  id: 'spell-electric-arc',
  slug: 'electric-arc',
  name: 'Электрическая дуга',
  baseRank: 1,
  traditions: ['arcane', 'primal'],
  isCantrip: true,
  damageFormula: '2d4',
  damageType: 'electricity',
  heightening: { type: 'interval', interval: 1, damageDelta: '1d4' },
};

describe('PF2e Phase 11 — Complete Magic System (4 Traditions, Casting Modes, Heightening, Items, Counterspell & Durations)', () => {
  it('auto-heightens Cantrips/Focus spells and computes interval (+1/+2) & fixed-rank heightening accurately', () => {
    expect(calculateAutoHeightenedRank(1)).toBe(1);
    expect(calculateAutoHeightenedRank(5)).toBe(3);
    expect(calculateAutoHeightenedRank(19)).toBe(10);

    // Fireball at 5th rank: 6d6 + 2 * 2d6 = 10d6
    const fb5 = heightenSpell(FIREBALL, 5);
    expect(fb5.damageFormula).toBe('10d6');
    expect(fb5.heightenSteps).toBe(2);

    // Heal 2-action at 4th rank: 1d8 + 8 + 3 * (1d8 + 8) = 4d8 + 32
    const heal4 = heightenSpell(HEAL_2A, 4);
    expect(heal4.healingFormula).toBe('4d8 + 32');

    // Fixed heightening: Fear at 3rd rank targets up to 5 creatures
    const fear3 = heightenSpell(FEAR_SPELL, 3);
    expect(fear3.targets).toBe('up to 5 creatures');
    expect(fear3.notes).toHaveLength(1);

    // Cantrip auto-heightening at Level 9 -> Rank 5 -> 2d4 + 4d4 = 6d4
    const arc9 = heightenSpell(ELECTRIC_ARC, undefined, 9);
    expect(arc9.castRank).toBe(5);
    expect(arc9.damageFormula).toBe('6d4');

    // Area -> MeasuredTemplate conversion
    expect(spellAreaToTemplateDescriptor(FIREBALL.area)).toEqual({
      t: 'circle',
      distance: 20,
      emanation: false,
    });
    expect(spellAreaToTemplateDescriptor({ type: 'cone', value: 30 })).toEqual({
      t: 'cone',
      distance: 30,
      angle: 90,
    });
    expect(spellAreaToTemplateDescriptor({ type: 'line', value: 60 })).toEqual({
      t: 'ray',
      distance: 60,
      width: 5,
    });
  });

  it('handles Prepared, Spontaneous (+ Signature), Focus (+ Remaster Refocus), and Innate casting cleanly', () => {
    // 1. Prepared caster
    let prepEntry: SpellcastingEntryState = {
      id: 'wiz-arcane',
      name: 'Арканная книга',
      tradition: 'arcane',
      type: 'prepared',
      actorLevel: 5,
      slots: {
        3: {
          rank: 3,
          value: 2,
          max: 2,
          prepared: [
            { spellId: null, expended: false },
            { spellId: null, expended: false },
          ],
        },
      },
      repertoireIds: [FIREBALL.id],
      signatureSpellIds: [],
    };

    // Cannot cast before preparing
    expect(castSpellFromEntry(prepEntry, FIREBALL, { castRank: 3 }).ok).toBe(false);
    prepEntry = prepareSpellInSlot(prepEntry, 3, 0, FIREBALL.id);
    const cast1 = castSpellFromEntry(prepEntry, FIREBALL, { castRank: 3 });
    expect(cast1.ok).toBe(true);
    expect(cast1.heightened?.damageFormula).toBe('6d6');
    expect(cast1.updatedEntry.slots[3]?.value).toBe(1);

    // Cantrip consumes 0 slots
    const cantripCast = castSpellFromEntry(cast1.updatedEntry, ELECTRIC_ARC);
    expect(cantripCast.ok).toBe(true);
    expect(cantripCast.slotRankSpent).toBeNull();
    expect(cantripCast.heightened?.castRank).toBe(3); // Lv 5 -> Rank 3

    // 2. Spontaneous caster with Signature spell vs non-signature
    const spontEntry: SpellcastingEntryState = {
      id: 'sorc-primal',
      name: 'Первородная кровь',
      tradition: 'primal',
      type: 'spontaneous',
      actorLevel: 7,
      slots: {
        1: { rank: 1, value: 3, max: 3, prepared: [] },
        4: { rank: 4, value: 2, max: 2, prepared: [] },
      },
      repertoireIds: [HEAL_2A.id, FEAR_SPELL.id],
      signatureSpellIds: [HEAL_2A.id],
    };

    // Non-signature Fear CANNOT be spontaneously heightened to rank 4!
    expect(castSpellFromEntry(spontEntry, FEAR_SPELL, { castRank: 4 }).ok).toBe(false);
    // Signature Heal CAN be heightened to rank 4!
    const sigHeal = castSpellFromEntry(spontEntry, HEAL_2A, { castRank: 4 });
    expect(sigHeal.ok).toBe(true);
    expect(sigHeal.heightened?.healingFormula).toBe('4d8 + 32');
    expect(sigHeal.updatedEntry.slots[4]?.value).toBe(1);

    // 3. Focus Pool + Remaster unlimited Refocus (2 × 10 min restores 2 FP up to max 3!)
    const focusEntry: SpellcastingEntryState = {
      id: 'focus-1',
      name: 'Фокусные заклинания',
      tradition: 'divine',
      type: 'focus',
      actorLevel: 5,
      slots: {},
      repertoireIds: [],
      signatureSpellIds: [],
      focusPool: { value: 2, max: 3 },
    };
    const focusSpell: SpellDefinitionInput = {
      ...FIREBALL,
      id: 'focus-fire-ray',
      name: 'Луч огня',
      baseRank: 1,
      isFocus: true,
      damageFormula: '2d6',
      heightening: { type: 'interval', interval: 1, damageDelta: '2d6' },
    };
    const fCast = castSpellFromEntry(focusEntry, focusSpell);
    expect(fCast.ok).toBe(true);
    expect(fCast.focusSpent).toBe(1);
    expect(fCast.heightened?.damageFormula).toBe('6d6'); // Lv 5 -> Rank 3 (+2 steps)
    expect(fCast.updatedEntry.focusPool?.value).toBe(1);

    const refocused = refocusPool(fCast.updatedEntry.focusPool!, 2);
    expect(refocused.value).toBe(3);
    expect(refocused.restored).toBe(2);

    // 4. Innate casting
    const innateEntry: SpellcastingEntryState = {
      id: 'innate-1',
      name: 'Врождённая магия',
      tradition: 'occult',
      type: 'innate',
      actorLevel: 5,
      slots: {},
      repertoireIds: [FEAR_SPELL.id],
      signatureSpellIds: [],
      innateUses: { [FEAR_SPELL.id]: { value: 1, max: 1 } },
    };
    const innCast = castSpellFromEntry(innateEntry, FEAR_SPELL);
    expect(innCast.ok).toBe(true);
    expect(castSpellFromEntry(innCast.updatedEntry, FEAR_SPELL).ok).toBe(false);
  });

  it('handles Staves, Wands (+ Overcharge), Scrolls, Rituals, Counterspell & Character Spellcasting Stats', () => {
    // 1. Staff: daily prep (max rank 4 + prepared caster sacrifices 2nd rank slot = 6 charges!)
    const staff = prepareStaffDaily(
      {
        id: 'staff-fire',
        name: 'Посох огня',
        charges: 0,
        maxCharges: 0,
        spellIdsByRank: { 3: [FIREBALL.id] },
      },
      4,
      2,
    );
    expect(staff.charges).toBe(6);

    const staffCast = castFromStaff(staff, FIREBALL, 3);
    expect(staffCast.ok).toBe(true);
    expect(staffCast.updatedStaff.charges).toBe(3);

    // Spontaneous split: spends 1 charge + 1 3rd-rank slot!
    const spontForStaff: SpellcastingEntryState = {
      id: 'sorc',
      name: 'Чародей',
      tradition: 'arcane',
      type: 'spontaneous',
      actorLevel: 7,
      slots: { 3: { rank: 3, value: 2, max: 2, prepared: [] } },
      repertoireIds: [],
      signatureSpellIds: [],
    };
    const splitCast = castFromStaff(staffCast.updatedStaff, FIREBALL, 3, {
      useSpontaneousSplit: true,
      spontaneousEntry: spontForStaff,
    });
    expect(splitCast.ok).toBe(true);
    expect(splitCast.updatedStaff.charges).toBe(2);
    expect(splitCast.updatedEntry?.slots[3]?.value).toBe(1);

    // 2. Wand + Overcharge (1st cast free; 2nd cast DC 10 -> 14 = broken, 4 = destroyed!)
    const wand = {
      id: 'wand-heal',
      name: 'Жезл исцеления (2 ранг)',
      spell: HEAL_2A,
      rank: 2,
      expendedToday: false,
      overchargedToday: false,
      broken: false,
      destroyed: false,
    };
    const w1 = castFromWand(wand);
    expect(w1.ok).toBe(true);
    expect(w1.updatedWand.expendedToday).toBe(true);
    expect(w1.heightened?.healingFormula).toBe('2d8 + 16');

    const w2Survive = castFromWand(w1.updatedWand, {
      allowOvercharge: true,
      rng: new SequenceRandomSource([14]),
    });
    expect(w2Survive.ok).toBe(true);
    expect(w2Survive.updatedWand.broken).toBe(true);
    expect(w2Survive.updatedWand.destroyed).toBe(false);

    const w2Destroy = castFromWand(w1.updatedWand, {
      allowOvercharge: true,
      rng: new SequenceRandomSource([4]),
    });
    expect(w2Destroy.updatedWand.destroyed).toBe(true);

    // 3. Scroll consumption
    const sc = castFromScroll({
      id: 'scr-1',
      name: 'Свиток Огненного шара',
      spell: FIREBALL,
      rank: 3,
      quantity: 1,
    });
    expect(sc.ok).toBe(true);
    expect(sc.updatedScroll.quantity).toBe(0);
    expect(castFromScroll(sc.updatedScroll).ok).toBe(false);

    // 4. Ritual (Secondary Crit Success +2 & Secondary Crit Failure -4 + worsen primary by 1 step!)
    const ritual = executeRitual({
      name: 'Воскрешение',
      rank: 5,
      primaryCaster: { name: 'Жрец', skill: 'religion', modifier: 15, dc: 25 },
      secondaryCasters: [
        { casterName: 'Помощник 1', skill: 'medicine', modifier: 15, dc: 20 }, // roll 18 -> 33 >= 30 Crit Success (+2)
        { casterName: 'Помощник 2', skill: 'society', modifier: 5, dc: 20 }, // roll 2 -> 7 <= 10 Crit Failure (-4 & worsen!)
      ],
      rng: new SequenceRandomSource([18, 2, 14]), // primary: 14 + 15 - 2 = 27 >= 25 Success, worsened by 1 -> Failure!
    });
    expect(ritual.totalSecondaryModifier).toBe(-2);
    expect(ritual.worsenedBySecondaryCritFail).toBe(true);
    expect(ritual.degree).toBe('failure');

    // 5. Counterspell (Rank 4 countering Rank 5 on Success -> counteracts up to rank 4+1=5 -> SUCCEEDS!)
    const cs = executeCounterspell({
      counterSpellRank: 4,
      targetSpellRank: 5,
      casterSpellAttackOrCounteractMod: 15,
      targetSpellDC: 25,
      sameSpellPreparedOrKnown: true,
      rng: new SequenceRandomSource([12]), // 12 + 15 = 27 >= 25 Success
    });
    expect(cs.countered).toBe(true);

    // 6. Character preparation derives Spell Attack & Spell DC cleanly
    const wizard = createPf2eActor(
      'character',
      'Маг 7 ур.',
      {
        details: {
          level: 7,
          xp: { value: 0, max: 1000 },
          keyAttribute: 'int',
          ancestryHp: 8,
          classHp: 6,
          languages: ['common'],
          biography: '',
          deity: '',
        },
        abilities: { str: 0, dex: 2, con: 2, int: 4, wis: 2, cha: 0 },
      },
      [
        createPf2eItem('spellcastingEntry', 'Арканная магия', {
          tradition: 'arcane',
          preparedType: 'prepared',
          attribute: 'int',
          proficiencyRank: 2, // Expert: 4 + 7 = 11
        }),
      ],
    );
    const wd = preparePf2eActor(wizard).system.derived as CharacterDerivedData;
    expect(wd.spellcasting).toHaveLength(1);
    expect(wd.spellcasting[0]?.spellAttack.totalModifier).toBe(15); // INT 4 + Expert 11
    expect(wd.spellcasting[0]?.spellDC.totalModifier).toBe(25);
  });

  it('tracks Spell/Effect durations across Combat Rounds, Sustained checks & World Time advancement', () => {
    const tracker = new Pf2eDurationTracker();

    // 2-round buff expiring at caster's turn-start
    tracker.add(
      createTrackedEffect({
        id: 'eff-bless',
        name: 'Благословение',
        actorId: 'hero-1',
        casterId: 'cleric-1',
        value: 2,
        unit: 'rounds',
        currentWorldTime: 1000,
        expiryTiming: 'turn-start',
      }),
    );

    // Sustained spell (max 1 minute = 10 rounds)
    tracker.add(
      createTrackedEffect({
        id: 'eff-flaming-sphere',
        name: 'Пылающая сфера',
        actorId: 'cleric-1',
        casterId: 'cleric-1',
        value: 1,
        unit: 'minutes',
        currentWorldTime: 1000,
        sustained: true,
      }),
    );

    // 1-hour buff (3600 seconds)
    tracker.add(
      createTrackedEffect({
        id: 'eff-mage-armor',
        name: 'Магический доспех',
        actorId: 'cleric-1',
        value: 1,
        unit: 'hours',
        currentWorldTime: 1000,
      }),
    );

    // Round 2 start: bless drops to 1 round remaining; flaming sphere resets sustainedThisRound
    expect(tracker.onCombatTurn('cleric-1', 'turn-start').expiredIds).toEqual([]);
    // Caster sustains flaming sphere!
    expect(tracker.sustainEffect('eff-flaming-sphere')).toBe(true);
    expect(tracker.onCombatTurn('cleric-1', 'turn-end').expiredIds).toEqual([]);

    // Round 3 start: bless expires!
    expect(tracker.onCombatTurn('cleric-1', 'turn-start').expiredIds).toEqual(['eff-bless']);
    // Caster FORGETS to sustain flaming sphere -> expires at turn-end!
    expect(tracker.onCombatTurn('cleric-1', 'turn-end').expiredIds).toEqual(['eff-flaming-sphere']);

    // World time advances +1 hour (3600s) -> Mage Armor expires!
    expect(tracker.onWorldTimeAdvance(4600).expiredIds).toEqual(['eff-mage-armor']);
  });
});
