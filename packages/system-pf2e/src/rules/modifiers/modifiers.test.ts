import { describe, expect, it } from 'vitest';
import { SequenceRandomSource } from '@delve/shared';
import {
  Predicate,
  StatisticModifier,
  buildRollOptions,
  calculateDegreeOfSuccess,
  collectBySelector,
  evaluatePredicate,
  expandSelector,
  explainPredicate,
  formatRollInspectorLines,
  getWeaponAttackDomains,
  resolveStatisticModifiers,
  rollStatisticCheck,
  type Pf2eModifierInput,
} from './index.js';
import { createPf2eActor, createPf2eItem } from '../../schemas/index.js';

describe('PF2e Phase 9 — Predicate AST, Selectors, RollOptions, Stacking & Roll Inspector', () => {
  it('evaluates full Predicate AST (flags, logical ops, numeric/string comparisons) with explain trace', () => {
    const opts = new Set([
      'self:level:7',
      'self:size:medium',
      'self:condition:frightened',
      'self:condition:frightened:2',
      'target:condition:off-guard',
      'item:trait:agile',
      'origin:trait:undead',
    ]);

    expect(evaluatePredicate(['target:condition:off-guard', 'item:trait:agile'], opts)).toBe(true);
    expect(evaluatePredicate(['target:condition:off-guard', 'item:trait:two-hand'], opts)).toBe(
      false,
    );

    // Logical operators: and, or, not, nand, nor, xor
    expect(
      evaluatePredicate(
        [
          { and: ['item:trait:agile', { or: ['origin:trait:fiend', 'origin:trait:undead'] }] },
          { not: 'self:condition:blinded' },
          { nand: ['item:trait:agile', 'self:condition:blinded'] },
          { nor: ['self:condition:blinded', 'self:condition:paralyzed'] },
          { xor: ['item:trait:agile', 'item:trait:fatal'] },
        ],
        opts,
      ),
    ).toBe(true);

    // XOR fails if 2 match or 0 match
    expect(evaluatePredicate([{ xor: ['item:trait:agile', 'origin:trait:undead'] }], opts)).toBe(
      false,
    );
    expect(evaluatePredicate([{ xor: ['item:trait:fatal', 'item:trait:deadly'] }], opts)).toBe(
      false,
    );

    // Numeric & string comparisons
    const pred = new Predicate([
      { gte: ['self:level', 7] },
      { gt: ['self:condition:frightened', 1] },
      { lt: ['self:level', 10] },
      { lte: ['self:condition:frightened', 2] },
      { eq: ['self:size', 'medium'] },
    ]);
    expect(pred.test(opts)).toBe(true);

    // Missing numeric key must evaluate false (not throw)
    expect(evaluatePredicate([{ gte: ['self:condition:drained', 1] }], opts)).toBe(false);

    // Detailed trace for Roll Inspector
    const trace = explainPredicate(
      ['target:condition:off-guard', { gte: ['self:level', 10] }],
      opts,
    );
    expect(trace.passed).toBe(false);
    expect(trace.nodes).toHaveLength(2);
    expect(trace.nodes[0]?.passed).toBe(true);
    expect(trace.nodes[1]?.passed).toBe(false);
    expect(trace.nodes[1]?.detail).toContain('self:level(7) gte 10(10)');
  });

  it('expands PF2e selector hierarchy accurately and collects modifiers across ancestor domains', () => {
    expect(expandSelector('athletics')).toEqual([
      'athletics',
      'skill-check',
      'str-based',
      'check',
      'd20',
      'all',
    ]);
    expect(expandSelector('fortitude')).toEqual([
      'fortitude',
      'saving-throw',
      'con-based',
      'check',
      'd20',
      'all',
    ]);
    expect(expandSelector('warfare-lore')).toEqual([
      'warfare-lore',
      'lore',
      'lore-skill-check',
      'skill-check',
      'int-based',
      'check',
      'd20',
      'all',
    ]);
    expect(getWeaponAttackDomains('wpn1', 'shortsword', 'dex')).toEqual([
      'strike-attack-roll',
      'wpn1-attack',
      'shortsword-attack',
      'dex-based',
      'attack-roll',
      'attack',
      'check',
      'd20',
      'all',
    ]);

    const domainMap = new Map<string, string[]>([
      ['all', ['frightened']],
      ['saving-throw', ['resilient']],
      ['fortitude', ['juggernaut']],
      ['reflex', ['lightning-reflexes']],
    ]);
    expect(collectBySelector(domainMap, 'fortitude')).toEqual([
      'juggernaut',
      'resilient',
      'frightened',
    ]);
    // Non-check/DC roots (hp, speed, damage) must NOT inherit `all` check/DC penalties like Frightened
    expect(collectBySelector(domainMap, 'hp')).toEqual([]);
    expect(collectBySelector(domainMap, 'land-speed')).toEqual([]);
    expect(collectBySelector(domainMap, 'strike-damage')).toEqual([]);
    expect(expandSelector('ac')).toContain('dc');
    expect(expandSelector('ac')).toContain('all');
  });

  it('builds RollOptions automatically from Actor, Target, Item, Action, Scene and Toggles', () => {
    const hero = createPf2eActor(
      'character',
      'Valeros',
      {
        details: {
          level: 5,
          xp: { value: 0, max: 1000 },
          keyAttribute: 'str',
          ancestryHp: 8,
          classHp: 10,
          languages: ['common'],
          biography: '',
          deity: '',
        },
        traits: { value: ['human', 'humanoid'], rarity: 'common', size: 'med' },
        conditions: { frightened: 2 },
      },
      [
        createPf2eItem('feat', 'Power Attack', { slug: 'power-attack' }),
        createPf2eItem('armor', 'Breastplate', { category: 'medium', equipped: true }),
      ],
    );
    const sword = createPf2eItem('weapon', 'Shortsword', {
      slug: 'shortsword',
      traits: { value: ['agile', 'finesse'], rarity: 'common' },
      runes: { potency: 1, striking: 'striking', property: ['flaming'] },
      material: { type: 'silver', grade: 'standard' },
    });

    const opts = buildRollOptions({
      self: hero,
      target: { type: 'npc', level: 6, traits: ['undead'], conditions: { 'off-guard': true } },
      item: sword,
      action: { slug: 'strike', traits: ['attack'] },
      check: { type: 'attack-roll', slug: 'shortsword-attack' },
      scene: { darkness: 0.9, regions: ['crypt-fog'] },
      toggles: { 'self:stance:point-blank': true },
    });

    expect(opts.has('self:level:5')).toBe(true);
    expect(opts.has('self:condition:frightened:2')).toBe(true);
    expect(opts.has('self:armor:category:medium')).toBe(true);
    expect(opts.has('feat:power-attack')).toBe(true);
    expect(opts.has('target:trait:undead')).toBe(true);
    expect(opts.has('target:condition:off-guard')).toBe(true);
    expect(opts.has('item:trait:agile')).toBe(true);
    expect(opts.has('item:rune:potency:1')).toBe(true);
    expect(opts.has('item:material:silver')).toBe(true);
    expect(opts.has('action:strike')).toBe(true);
    expect(opts.has('scene:dark')).toBe(true);
    expect(opts.has('self:stance:point-blank')).toBe(true);
  });

  it('enforces strict PF2e modifier stacking (highest bonus & worst penalty per type, untyped penalties stack)', () => {
    const mods: Pf2eModifierInput[] = [
      { slug: 'str', label: 'Сила', type: 'ability', modifier: 4 },
      { slug: 'prof', label: 'Эксперт', type: 'proficiency', modifier: 9 },
      // Status bonuses: +1 vs +3 -> +3 wins, +1 suppressed
      { slug: 'bless', label: 'Благословение', type: 'status', modifier: 1 },
      { slug: 'heroism', label: 'Героизм', type: 'status', modifier: 3 },
      // Status penalties: -1 vs -2 -> -2 wins, -1 suppressed (AND stacks alongside +3 status bonus!)
      { slug: 'sickened', label: 'Тошнота 1', type: 'status', modifier: -1 },
      { slug: 'frightened', label: 'Испуг 2', type: 'status', modifier: -2 },
      // Circumstance bonuses: +1 vs +2 -> +2 wins
      { slug: 'aid', label: 'Помощь', type: 'circumstance', modifier: 2 },
      { slug: 'high-ground', label: 'Возвышенность', type: 'circumstance', modifier: 1 },
      // Item bonuses: +1 vs +2 -> +2 wins
      { slug: 'potency-1', label: 'Потенция +1', type: 'item', modifier: 1 },
      { slug: 'potency-2', label: 'Потенция +2', type: 'item', modifier: 2 },
      // Untyped penalties ALWAYS stack: MAP -5 + Range -2 = -7
      { slug: 'map', label: 'Штраф повторной атаки', type: 'untyped', modifier: -5 },
      { slug: 'range', label: 'Штраф дистанции', type: 'untyped', modifier: -2 },
      // Untyped bonuses do NOT stack unless stackable: true
      { slug: 'untyped-a', label: 'Бонус А', type: 'untyped', modifier: 1 },
      { slug: 'untyped-b', label: 'Бонус Б', type: 'untyped', modifier: 2 },
      // Predicate-gated modifier that fails
      {
        slug: 'undead-slayer',
        label: 'Гроза нежити',
        type: 'circumstance',
        modifier: 4,
        predicate: ['target:trait:undead'],
      },
      // Disabled modifier
      { slug: 'manual-off', label: 'Отключено', type: 'circumstance', modifier: 5, enabled: false },
    ];

    const stat = new StatisticModifier('strike-attack-roll', 'Атака мечом', mods);
    const res = stat.resolve(new Set(['target:trait:humanoid']));

    // Expected total: 4 (str) + 9 (prof) + 3 (heroism) - 2 (frightened) + 2 (aid) + 2 (potency-2) - 5 (map) - 2 (range) + 2 (untyped-b) = 13
    expect(res.totalModifier).toBe(13);
    expect(res.dc).toBe(23);

    const bySlug = new Map(res.modifiers.map((m) => [m.slug, m]));
    expect(bySlug.get('bless')?.ignored).toBe(true);
    expect(bySlug.get('bless')?.suppressionReason).toBe('stacking-bonus');
    expect(bySlug.get('bless')?.suppressedBy).toBe('heroism');

    expect(bySlug.get('sickened')?.ignored).toBe(true);
    expect(bySlug.get('sickened')?.suppressionReason).toBe('stacking-penalty');
    expect(bySlug.get('sickened')?.suppressedBy).toBe('frightened');

    expect(bySlug.get('map')?.ignored).toBe(false);
    expect(bySlug.get('range')?.ignored).toBe(false);

    expect(bySlug.get('untyped-a')?.ignored).toBe(true);
    expect(bySlug.get('untyped-b')?.ignored).toBe(false);

    expect(bySlug.get('undead-slayer')?.ignored).toBe(true);
    expect(bySlug.get('undead-slayer')?.suppressionReason).toBe('predicate-failed');
    expect(bySlug.get('undead-slayer')?.predicateTrace?.passed).toBe(false);

    expect(bySlug.get('manual-off')?.ignored).toBe(true);
    expect(bySlug.get('manual-off')?.suppressionReason).toBe('disabled');

    // Now if target IS undead, undead-slayer (+4 circumstance) beats aid (+2 circumstance)!
    const vsUndead = resolveStatisticModifiers(
      'strike-attack-roll',
      'Атака мечом',
      mods,
      new Set(['target:trait:undead']),
    );
    expect(vsUndead.totalModifier).toBe(15);
    expect(vsUndead.suppressedModifiers.find((m) => m.slug === 'aid')?.suppressedBy).toBe(
      'undead-slayer',
    );
  });

  it('computes PF2e 4-Degree-of-Success with nat 20 / nat 1 shifts and formats Roll Inspector report', () => {
    // Standard boundaries
    expect(calculateDegreeOfSuccess(30, 20, 15).degree).toBe('criticalSuccess');
    expect(calculateDegreeOfSuccess(20, 20, 10).degree).toBe('success');
    expect(calculateDegreeOfSuccess(19, 20, 9).degree).toBe('failure');
    expect(calculateDegreeOfSuccess(10, 20, 5).degree).toBe('criticalFailure');

    // Natural 20 upgrades failure -> success, success -> criticalSuccess
    expect(calculateDegreeOfSuccess(22, 25, 20).degree).toBe('success');
    expect(calculateDegreeOfSuccess(25, 25, 20).degree).toBe('criticalSuccess');
    // Natural 20 on critFail upgrades to failure (not auto-hit!)
    expect(calculateDegreeOfSuccess(20, 35, 20).degree).toBe('failure');

    // Natural 1 downgrades success -> failure, criticalSuccess -> success
    expect(calculateDegreeOfSuccess(22, 20, 1).degree).toBe('failure');
    expect(calculateDegreeOfSuccess(32, 20, 1).degree).toBe('success');

    // Full roll check via DiceEngine + Roll Inspector output
    const report = rollStatisticCheck(
      'athletics',
      'Атлетика',
      [
        { slug: 'str', label: 'Сила', type: 'ability', modifier: 4 },
        { slug: 'prof', label: 'Эксперт', type: 'proficiency', modifier: 9 },
        { slug: 'bless', label: 'Благословение', type: 'status', modifier: 1 },
        { slug: 'heroism', label: 'Героизм', type: 'status', modifier: 2 },
      ],
      new Set(['action:trip']),
      {
        targetDc: 25,
        rng: new SequenceRandomSource([15]), // d20 = 15, +15 = 30 vs DC 25 -> Success (delta +5)
      },
    );

    expect(report.totalModifier).toBe(15);
    expect(report.naturalDie).toBe(15);
    expect(report.rollResult?.total).toBe(30);
    expect(report.degreeOfSuccess?.degree).toBe('success');
    const linesRu = formatRollInspectorLines(report, 'ru');
    expect(linesRu.some((l) => l.includes('Атлетика: +15'))).toBe(true);
    expect(linesRu.some((l) => l.includes('  +2 Героизм'))).toBe(true);
    expect(linesRu.some((l) => l.includes('не учтено: +1 Благословение'))).toBe(true);
    expect(linesRu.some((l) => l.includes('Успех'))).toBe(true);
  });
});
