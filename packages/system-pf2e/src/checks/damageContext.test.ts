import { describe, expect, it } from 'vitest';
import {
  DiceEngine,
  enrichJournalHtml,
  parseDamageEnricher,
  resolveFormulaData,
} from '@delve/shared';
import { preparePf2eActor, preparePf2eItem } from '../actors/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { variantItem } from '../magic/index.js';
import { parseTextDamage } from '../damage/index.js';
import { prepareDamage } from './prepareDamage.js';
import { rollDataOf } from './rollData.js';
import { pf2eDamageLink, resolveDamageFormula, textDamage } from './textDamage.js';

const npc = (abilities: Record<string, number> = {}, level = 5) =>
  preparePf2eActor(
    createPf2eActor('npc', 'Test', {
      details: { level },
      abilities,
    }),
  );
const item = (type: Parameters<typeof createPf2eItem>[0], system: Record<string, unknown> = {}) =>
  preparePf2eItem(createPf2eItem(type, 'Test', system), null);

const resolve = (
  value: string,
  source: {
    actor?: ReturnType<typeof npc> | null;
    item?: ReturnType<typeof item> | null;
    rank?: number;
    actorIncomplete?: boolean;
    itemIncomplete?: boolean;
  } = {},
) =>
  resolveDamageFormula(
    {
      params: { value },
      item: source.item ?? null,
      ...(source.rank !== undefined ? { rank: source.rank } : {}),
      ...(source.actorIncomplete ? { actorIncomplete: true } : {}),
      ...(source.itemIncomplete ? { itemIncomplete: true } : {}),
    },
    source.actor ?? null,
  );

describe('damage formulas with their Actor and Item context', () => {
  it('resolves a static formula and keeps zero and negative real numbers', () => {
    expect(resolve('2d6[fire]')).toEqual({ status: 'resolved', formula: '2d6[fire]' });

    const actor = npc({ str: 2, dex: 0, con: -1, int: 0, wis: 0, cha: 0 });
    expect(resolve('(@actor.abilities.dex.mod)d6[fire]', { actor })).toEqual({
      status: 'resolved',
      formula: '(0)d6[fire]',
    });
    expect(resolve('(@actor.abilities.con.mod)d6[fire]', { actor })).toEqual({
      status: 'resolved',
      formula: '((-1))d6[fire]',
    });
    expect(resolve('(4d6+@actor.abilities.str.mod)[bludgeoning]', { actor })).toEqual({
      status: 'resolved',
      formula: '(4d6+2)[bludgeoning]',
    });
    expect(resolve('(4d6+@actor.system.abilities.con.mod)[bludgeoning]', { actor })).toEqual({
      status: 'resolved',
      formula: '(4d6+(-1))[bludgeoning]',
    });
  });

  it('uses item fields and reports missing variables instead of inventing zeroes', () => {
    const rifle = item('weapon', {
      level: 4,
      damage: { dice: 1, die: 'd10', damageType: 'acid' },
    });
    expect(
      resolve('(1d4 + @item.system.damage.dice)[persistent,@item.system.damage.damageType]', {
        item: rifle,
      }),
    ).toEqual({ status: 'resolved', formula: '(1d4 + 1)[persistent,acid]' });

    const effect = item('effect', { level: 4, badge: { type: 'value', value: 4 } });
    expect(
      resolve('(@item.level)d((2+2*@item.badge.value))[healing,vitality]', { item: effect }),
    ).toEqual({
      status: 'resolved',
      formula: '(4)d((2+2*4))[healing,vitality]',
    });

    // No actor: a level is not 1 or 0.
    const feat = item('feat', { level: 12 });
    expect(resolve('(floor((@actor.level -12)/2)+2)d6[persistent,fire]', { item: feat })).toEqual({
      status: 'missing-context',
      missing: ['@actor.level'],
    });
    const missing = pf2eDamageLink(
      { value: '(floor((@actor.level -12)/2)+2)d6[persistent,fire]' },
      'ru',
      { isGm: false, source: { actor: null, item: feat } },
    );
    expect(missing).toMatchObject({
      icon: 'dices',
      label: expect.stringContaining('(floor((@actor.level -12)/2)+2)d6[persistent,fire]'),
      resolution: { status: 'missing-context', missing: ['@actor.level'] },
    });
    expect(missing?.label).toContain('нужен контекст');
    expect(missing?.dragItem).toBeUndefined();

    const english = pf2eDamageLink({ value: '@actor.level d6[fire]' }, 'en', {
      isGm: false,
      source: { actor: null, item: feat },
    });
    expect(english?.label).toContain('context required');
    expect(english?.title).toContain('Missing context');

    const labelled = pf2eDamageLink(
      { value: '(floor(@actor.level/2))d6[untyped]' },
      'en',
      { isGm: false, source: { actor: null, item: null } },
      '1d6 damage per every two levels',
    );
    expect(labelled?.label).toBe('1d6 damage per every two levels — context required');
    expect(labelled?.title).toContain('@actor.level');
    expect(labelled?.resolution).toEqual({
      status: 'missing-context',
      missing: ['@actor.level'],
    });
  });

  it('does not fill a missing item, a missing flag or an empty flag', () => {
    const actor = npc();
    expect(resolve('(floor(@item.rank/2))d6[persistent,acid]', { actor })).toEqual({
      status: 'missing-context',
      missing: ['@item.rank'],
    });

    const action = item('action', { actionType: 'action', actions: 2 });
    expect(resolve('(ceil(@item.rank/2)-1)d10[force]', { item: action })).toEqual({
      status: 'missing-context',
      missing: ['@item.rank'],
    });

    const feat = item('feat', { level: 6 });
    expect(resolve('(@item.flags.system.rulesSelections.damage)d6[fire]', { item: feat })).toEqual({
      status: 'missing-context',
      missing: ['@item.flags.system.rulesSelections.damage'],
    });

    const withFlags = (actor: ReturnType<typeof npc>, pf2e: Record<string, unknown>) => ({
      ...actor,
      flags: { ...actor.flags, pf2e },
    });
    const emptyFlag = withFlags(
      preparePf2eActor(createPf2eActor('npc', 'Empty flag', { details: { level: 13 } })),
      { powerSource: '' },
    );
    expect(resolve('10d6[@actor.flags.system.powerSource]', { actor: emptyFlag })).toEqual({
      status: 'missing-context',
      missing: ['@actor.flags.system.powerSource'],
    });
    expect(resolve('10d6[@actor.flags.system.inventor.explode]', { actor: emptyFlag })).toEqual({
      status: 'missing-context',
      missing: ['@actor.flags.system.inventor.explode'],
    });

    const filled = withFlags(
      preparePf2eActor(createPf2eActor('npc', 'Filled flag', { details: { level: 13 } })),
      { powerSource: 'fire' },
    );
    expect(resolve('10d6[@actor.flags.system.powerSource]', { actor: filled })).toEqual({
      status: 'resolved',
      formula: '10d6[fire]',
    });
  });

  it('does not resolve statistics of a limited view', () => {
    const actor = npc({ str: 4 }, 7);
    expect(resolve('(@actor.level)d6[fire]', { actor, actorIncomplete: true })).toEqual({
      status: 'missing-context',
      missing: ['@actor.level'],
    });
    expect(resolve('(@actor.abilities.str.mod)d6[fire]', { actor, actorIncomplete: true })).toEqual(
      { status: 'missing-context', missing: ['@actor.abilities.str.mod'] },
    );
    expect(resolve('2d6[fire]', { actor, actorIncomplete: true })).toEqual({
      status: 'resolved',
      formula: '2d6[fire]',
    });

    const spell = item('spell', { rank: 2 });
    expect(
      resolve('(floor(@item.rank/2))d6[acid]', { actor, item: spell, itemIncomplete: true }),
    ).toEqual({ status: 'missing-context', missing: ['@item.rank'] });
  });

  it('keeps functions, components, persistent, splash, healing and custom labels', () => {
    const actor = npc({}, 18);
    expect(
      resolve(
        'ternary(gte(@actor.level, 18), 7, ternary(gte(@actor.level, 15), 6, 5))d6[acid],2d6[persistent,acid]',
        { actor },
      ),
    ).toEqual({
      status: 'resolved',
      formula: 'ternary(gte(18, 18), 7, ternary(gte(18, 15), 6, 5))d6[acid],2d6[persistent,acid]',
    });
    expect(resolve('((2*floor(@actor.level/4))d4)[healing]', { actor: npc({}, 9) })).toEqual({
      status: 'resolved',
      formula: '((2*floor(9/4))d4)[healing]',
    });

    const damage = item('action', { actionType: 'action', actions: 1 });
    const link = {
      actor,
      item: damage,
      params: { value: '(1d4+2)[fire],1[splash][fire],2d8[healing,vitality]' },
    };
    const parts = textDamage(link, actor, 'en')!.parts([]);
    expect(parts.base.map((part) => [part.damageType, part.category])).toEqual([
      ['fire', null],
      ['fire', 'splash'],
      ['vitality', null],
    ]);
    expect(parseTextDamage('(1d4+2)[fire],1[splash][fire],2d8[healing,vitality]')?.kinds).toEqual([
      'damage',
      'healing',
    ]);

    const custom = pf2eDamageLink(
      { value: '(1d4+2)[fire]', name: 'Breath' },
      'en',
      { isGm: true, source: { actor, item: damage } },
      'My Breath',
    );
    expect(custom?.label).toBe('My Breath');
    expect(custom?.resolution?.status).toBe('resolved');

    const parsed = parseDamageEnricher(
      '(1d4+2)[fire]|options:area-damage|traits:fire|name:Breath|shortlabel:true|extra:a:b',
      'Custom',
    );
    expect(parsed).toMatchObject({
      formula: '(1d4+2)',
      damageType: 'fire',
      options: ['area-damage'],
      label: 'Custom',
      raw: '(1d4+2)[fire]|options:area-damage|traits:fire|name:Breath|shortlabel:true|extra:a:b',
      params: {
        value: '(1d4+2)[fire]',
        options: 'area-damage',
        traits: 'fire',
        name: 'Breath',
        shortlabel: 'true',
        extra: 'a:b',
      },
    });

    const { html } = enrichJournalHtml(
      '@Damage[(@item.rank)d6[fire]|name:Breath|options:area-damage]{Custom}',
      {
        isGm: true,
        damageLink: (params, label) =>
          pf2eDamageLink(params, 'en', { isGm: true, source: { actor, item: damage } }, label),
      },
    );
    expect(html).toContain('data-label="Custom — context required"');
    expect(html).toContain('&#64;item.rank');
    expect(html).toContain('name:Breath');
    expect(html).toContain('options:area-damage');
    expect(html).toContain('&#64;item.rank');
  });

  it('applies the reference RollOption suboption selection semantics', () => {
    const suboptions = [
      { label: 'Acid', value: 'acid' },
      { label: 'Cold', value: 'cold' },
      { label: 'Fire', value: 'fire' },
    ];
    const rule = (overrides: Record<string, unknown> = {}) => ({
      key: 'RollOption',
      option: 'elemental-gland',
      toggleable: true,
      value: true,
      suboptions,
      ...overrides,
    });
    const rawItem = (
      rules: Record<string, unknown>[],
      rulesSelections?: Record<string, unknown>,
    ) => {
      const created = createPf2eItem('action', 'RollOption test', { rules });
      if (!rulesSelections) return created;
      return {
        ...created,
        flags: {
          ...created.flags,
          pf2e: { ...((created.flags as { pf2e?: unknown }).pf2e as object), rulesSelections },
        },
      };
    };
    const seal = (rules: Record<string, unknown>[], selections?: Record<string, unknown>) =>
      rollDataOf(null, preparePf2eItem(rawItem(rules, selections), null)).item as {
        flags: { system: { rulesSelections?: Record<string, unknown> } };
      };
    const flagsOfItem = (rules: Record<string, unknown>[], selections?: Record<string, unknown>) =>
      seal(rules, selections).flags.system.rulesSelections;
    const formula = '2d6[@item.flags.system.rulesSelections.elementalGland]';

    // Explicit valid selection is kept instead of defaulting to the first suboption.
    expect(flagsOfItem([rule({ selection: 'fire' })])).toEqual({ elementalGland: 'fire' });
    expect(
      resolve(formula, { item: preparePf2eItem(rawItem([rule({ selection: 'fire' })]), null) }),
    ).toEqual({ status: 'resolved', formula: '2d6[fire]' });

    // Missing or stale selection falls back to the first suboption.
    expect(flagsOfItem([rule()])).toEqual({ elementalGland: 'acid' });
    expect(flagsOfItem([rule({ selection: 'obsolete' })])).toEqual({ elementalGland: 'acid' });

    // The selected variant excluded by its predicate: the first remaining available variant wins.
    expect(
      flagsOfItem([
        rule({
          selection: 'fire',
          suboptions: [
            { label: 'Acid', value: 'acid' },
            { label: 'Fire', value: 'fire', predicate: ['self:trait:undead'] },
            { label: 'Cold', value: 'cold' },
          ],
        }),
      ]),
    ).toEqual({ elementalGland: 'acid' });

    // No available variant: no value is invented and no flag is written.
    const none = preparePf2eItem(
      rawItem([
        rule({
          selection: 'fire',
          suboptions: [
            { label: 'Fire', value: 'fire', predicate: ['self:trait:undead'] },
            { label: 'Cold', value: 'cold', predicate: ['self:trait:undead'] },
          ],
        }),
      ]),
      null,
    );
    expect(
      flagsOfItem([
        rule({
          suboptions: [
            { label: 'Fire', value: 'fire', predicate: ['self:trait:undead'] },
            { label: 'Cold', value: 'cold', predicate: ['self:trait:undead'] },
          ],
        }),
      ]),
    ).toBeUndefined();
    expect(resolve(formula, { item: none })).toEqual({
      status: 'missing-context',
      missing: ['@item.flags.system.rulesSelections.elementalGland'],
    });

    // Inactive rule: `??= null` fills only a missing flag and never overwrites a stored selection.
    expect(flagsOfItem([rule({ value: false, selection: 'fire' })])).toEqual({
      elementalGland: null,
    });
    const inactiveItem = preparePf2eItem(
      rawItem([rule({ value: false, selection: 'fire' })], { elementalGland: 'cold' }),
      null,
    );
    expect(
      (rollDataOf(null, inactiveItem).item as { flags: { system: { rulesSelections: unknown } } })
        .flags.system.rulesSelections,
    ).toEqual({ elementalGland: 'cold' });
    const preservedRule = {
      key: 'ActiveEffectLike',
      mode: 'override',
      path: 'flags.system.gland',
      value: '{item|flags.system.rulesSelections.elementalGland}',
    };
    const preservedActor = preparePf2eActor({
      ...createPf2eActor('npc', 'Preserved', { details: { level: 5 } }),
      items: [
        rawItem([rule({ value: false, selection: 'fire' }), preservedRule], {
          elementalGland: 'cold',
        }),
      ],
    });
    expect(rollDataOf(preservedActor).actor?.flags.system.gland).toBe('cold');
    const activeActor = preparePf2eActor({
      ...createPf2eActor('npc', 'Active', { details: { level: 5 } }),
      items: [rawItem([rule(), preservedRule])],
    });
    expect(rollDataOf(activeActor).actor?.flags.system.gland).toBe('acid');
    const undeadRule = rule({
      selection: 'fire',
      suboptions: [
        { label: 'Acid', value: 'acid' },
        { label: 'Fire', value: 'fire', predicate: ['self:trait:undead'] },
        { label: 'Cold', value: 'cold' },
      ],
    });
    const flagsFor = (actor: ReturnType<typeof preparePf2eActor>) =>
      (
        rollDataOf(
          actor,
          actor.items.find((entry) => entry.name === 'RollOption test'),
        ).item as { flags: { system: { rulesSelections: unknown } } }
      ).flags.system.rulesSelections;
    const undead = preparePf2eActor({
      ...createPf2eActor('npc', 'Undead', {
        details: { level: 5 },
        traits: { value: ['undead'] },
      }),
      items: [rawItem([undeadRule])],
    });
    const living = preparePf2eActor({
      ...createPf2eActor('npc', 'Living', { details: { level: 5 } }),
      items: [rawItem([undeadRule])],
    });
    expect(flagsFor(undead)).toEqual({ elementalGland: 'fire' });
    expect(flagsFor(living)).toEqual({ elementalGland: 'acid' });

    // Numeric selections are stored as numbers.
    const numeric = preparePf2eItem(
      rawItem([
        rule({
          selection: '2',
          suboptions: [
            { label: 'One', value: '1' },
            { label: 'Two', value: '2' },
          ],
        }),
      ]),
      null,
    );
    expect(
      (rollDataOf(null, numeric).item as { flags: { system: { rulesSelections: unknown } } }).flags
        .system.rulesSelections,
    ).toEqual({ elementalGland: 2 });
    expect(
      resolve('(@item.flags.system.rulesSelections.elementalGland)d6[fire]', { item: numeric }),
    ).toEqual({ status: 'resolved', formula: '(2)d6[fire]' });

    // Repeated preparation is stable and never mutates the source document.
    const source = rawItem([rule()]);
    const sourceSnapshot = JSON.stringify(source);
    const first = preparePf2eItem(source, null);
    const again = preparePf2eItem(first, null);
    const firstData = rollDataOf(null, first);
    const againData = rollDataOf(null, again);
    expect(againData.item?.flags).toEqual(firstData.item?.flags);
    expect(JSON.stringify(source)).toBe(sourceSnapshot);
    expect((source.system as { rules: unknown[] }).rules[0]).not.toHaveProperty('selection');
    const actorSource = {
      ...createPf2eActor('npc', 'Repeated', { details: { level: 5 } }),
      items: [source],
    };
    const actorSnapshot = JSON.stringify(actorSource);
    const once = preparePf2eActor(actorSource);
    const twice = preparePf2eActor(once);
    expect(rollDataOf(twice).actor?.flags.system).toEqual(rollDataOf(once).actor?.flags.system);
    expect(JSON.stringify(actorSource)).toBe(actorSnapshot);
    expect((source.system as { rules: unknown[] }).rules[0]).not.toHaveProperty('selection');

    // Several rules on one item: mergeable family consensus and independent options both remain.
    const many = preparePf2eItem(
      rawItem([
        rule({
          option: 'weapon-aura',
          mergeable: true,
          suboptions: [
            { label: 'Acid', value: 'acid' },
            { label: 'Fire', value: 'fire' },
          ],
        }),
        rule({
          option: 'weapon-aura',
          mergeable: true,
          selection: 'fire',
          suboptions: [
            { label: 'Acid', value: 'acid' },
            { label: 'Fire', value: 'fire' },
          ],
        }),
        rule({
          option: 'stance-tier',
          selection: '2',
          suboptions: [
            { label: 'One', value: '1' },
            { label: 'Two', value: '2' },
          ],
        }),
      ]),
      null,
    );
    expect(
      (rollDataOf(null, many).item as { flags: { system: { rulesSelections: unknown } } }).flags
        .system.rulesSelections,
    ).toEqual({ weaponAura: 'fire', stanceTier: 2 });
  });

  it('exposes an explicitly chosen RollOption suboption to rules and item flags', () => {
    const rapid = createPf2eItem('action', 'Rapid Evolution', {
      slug: 'rapid-evolution',
      rules: [
        {
          key: 'RollOption',
          option: 'rapid-evolution-energy-gland',
          selection: 'sonic',
          toggleable: true,
          value: true,
          suboptions: [
            { label: 'Acid', value: 'acid' },
            { label: 'Sonic', value: 'sonic' },
          ],
        },
        {
          key: 'ActiveEffectLike',
          mode: 'override',
          path: 'flags.system.energyGland.type',
          value: '{item|flags.system.rulesSelections.rapidEvolutionEnergyGland}',
        },
      ],
    });
    const vent = createPf2eItem('action', 'Vent Energy', { slug: 'vent-energy' });
    const hadrinnex = preparePf2eActor({
      ...createPf2eActor('npc', 'Hadrinnex', {
        details: { level: 10 },
        abilities: { str: 2, dex: 2, con: 4, int: -1, wis: 2, cha: 0 },
      }),
      items: [rapid, vent],
    });
    expect(rollDataOf(hadrinnex).actor?.flags.system.energyGland.type).toBe('sonic');
    expect(resolve('7d6[@actor.flags.system.energyGland.type]', { actor: hadrinnex })).toEqual({
      status: 'resolved',
      formula: '7d6[sonic]',
    });

    const barrage = item('action', {
      rules: [
        {
          key: 'RollOption',
          option: 'bombing-barrage',
          selection: 'fire',
          toggleable: true,
          value: true,
          suboptions: [
            { label: 'Acid', value: 'acid' },
            { label: 'Fire', value: 'fire' },
          ],
        },
      ],
    });
    expect(
      resolve('3d6[@item.flags.system.rulesSelections.bombingBarrage]', { item: barrage }),
    ).toEqual({ status: 'resolved', formula: '3d6[fire]' });
  });

  it('uses the spell rank that is cast, not its base rank, and never heightens twice', () => {
    const entry = preparePf2eItem(
      createPf2eItem('spellcastingEntry', 'Arcane', {
        tradition: 'arcane',
        attribute: 'int',
        preparedType: 'prepared',
      }),
      null,
    );
    const acid = item('spell', {
      rank: 2,
      entryId: entry.id,
      damage: { '0': { formula: '3d8', type: 'acid' } },
      heightening: { type: 'interval', interval: 1, damage: { '0': '1d8' } },
    });
    const actor = preparePf2eActor({
      ...createPf2eActor('character', 'Hero', {
        details: { level: 9 },
        abilities: { str: 0, dex: 0, con: 0, int: 3, wis: 0, cha: 0 },
      }),
      items: [entry, acid],
    });

    const base = rollDataOf(actor, acid);
    expect(base.item).toMatchObject({ rank: 2, level: 2, baseRank: 2 });
    expect(base).toMatchObject({ castRank: 2, heighten: 0, mod: 3 });
    expect(resolve('(floor(@item.rank/2))d6[persistent,acid]', { actor, item: acid })).toEqual({
      status: 'resolved',
      formula: '(floor(2/2))d6[persistent,acid]',
    });

    const heightened = { ...acid, system: { ...acid.system, heightenedRank: 3 } };
    expect(rollDataOf(actor, heightened).item).toMatchObject({ rank: 3, level: 3 });
    expect(
      resolve('(floor(@item.rank/2))d6[persistent,acid]', { actor, item: heightened }),
    ).toEqual({ status: 'resolved', formula: '(floor(3/2))d6[persistent,acid]' });

    const cast = rollDataOf(actor, acid, 4);
    expect(cast.item).toMatchObject({ rank: 4, level: 4 });
    expect(cast).toMatchObject({ castRank: 4, heighten: 2 });
    expect(
      resolve('(floor(@item.rank/2))d6[persistent,acid]', { actor, item: acid, rank: 4 }),
    ).toEqual({ status: 'resolved', formula: '(floor(4/2))d6[persistent,acid]' });

    // A cantrip follows the actor's level or the entry's fixed auto-heighten rank.
    const cantrip = item('spell', {
      rank: 1,
      entryId: entry.id,
      isCantrip: true,
      traits: { value: ['cantrip'], rarity: 'common' },
      damage: { '0': { formula: '2d4', type: 'electricity' } },
      heightening: { type: 'interval', interval: 1, damage: { '0': '1d4' } },
    });
    expect(rollDataOf(actor, cantrip).item.rank).toBe(5);
    expect(resolve('(floor(@item.rank/2))d6[acid]', { actor, item: cantrip })).toEqual({
      status: 'resolved',
      formula: '(floor(5/2))d6[acid]',
    });
    const fixedEntry = { ...entry, system: { ...entry.system, autoHeightenRank: 2 } };
    const fixedActor = preparePf2eActor({
      ...createPf2eActor('character', 'Hero', { details: { level: 9 } }),
      items: [fixedEntry, cantrip],
    });
    expect(rollDataOf(fixedActor, cantrip).item.rank).toBe(2);

    // A variant keeps the spell's rank and has no heightening of its own.
    const baseSpell = preparePf2eItem(
      createPf2eItem('spell', 'Blast', {
        rank: 2,
        variants: [
          {
            id: 'cold',
            name: 'Cold Blast',
            sort: 1,
            system: {
              damage: { '0': { formula: '2d6', type: 'cold' } },
            },
          },
        ],
      }),
      null,
    );
    const variant = variantItem(baseSpell, 'cold')!;
    const preparedVariant = preparePf2eItem(variant, null);
    expect(rollDataOf(actor, preparedVariant, 4).item).toMatchObject({ rank: 4 });
  });

  it('resolves @… only from real values and reports every missing path', () => {
    expect(resolveFormulaData('1d6+@a.b+@a.c', { a: { b: 0 } })).toEqual({
      status: 'missing-context',
      missing: ['@a.c'],
    });
    expect(resolveFormulaData('1d6+@a.b', { a: { b: '' } })).toEqual({
      status: 'missing-context',
      missing: ['@a.b'],
    });
    expect(resolveFormulaData('1d6+@a.b', null)).toEqual({
      status: 'missing-context',
      missing: ['@a.b'],
    });
  });

  it('matches independent expected math through substitution, label, dialog and chat formula', () => {
    const stages = (
      formula: string,
      options: {
        actor?: ReturnType<typeof npc> | null;
        item?: ReturnType<typeof item> | null;
        rank?: number;
      } = {},
    ) => {
      const actor = options.actor ?? null;
      const itemDoc = options.item ?? null;
      const params = { value: formula };
      const resolved = resolveDamageFormula(
        {
          params,
          item: itemDoc,
          ...(options.rank !== undefined ? { rank: options.rank } : {}),
        },
        actor,
      );
      const label = pf2eDamageLink(params, 'en', {
        isGm: true,
        source: {
          actor,
          item: itemDoc,
          ...(options.rank !== undefined ? { rank: options.rank } : {}),
        },
      })?.label;
      let dialogFormula: string | null = null;
      if (resolved.status === 'resolved') {
        const prepared = prepareDamage({
          self: { token: null, actor, source: actor },
          target: { token: null, actor: null, source: null },
          targetHasPlayerOwner: false,
          scene: null,
          locale: 'en',
          link: {
            actor,
            item: itemDoc,
            params,
            ...(options.rank !== undefined ? { rank: options.rank } : {}),
          },
          damage: { source: 'text', item: itemDoc?.id ?? 'text' },
        });
        if (prepared && !('pending' in prepared)) dialogFormula = prepared.formula;
      }
      return {
        resolved,
        label,
        dialogFormula,
        chatFormula: dialogFormula ? new DiceEngine().roll(dialogFormula).formula : null,
      };
    };
    const expectStages = (
      formula: string,
      options: Parameters<typeof stages>[1],
      expected: { resolved: string; label: string; formula: string },
    ) => {
      expect(stages(formula, options)).toEqual({
        resolved: { status: 'resolved', formula: expected.resolved },
        label: expected.label,
        dialogFormula: expected.formula,
        chatFormula: expected.formula,
      });
    };

    const levels = [1, 2, 5, 10, 15, 20];
    const hailCounts = [1, 1, 3, 5, 8, 10];
    const hail =
      '(floor((@actor.level -1)/2)+1)d4[piercing],(floor((@actor.level -1)/2)+1)d4[persistent,bleed]';
    const ceil = 'ceil(@actor.level/2)d8[piercing]';
    const ternary =
      'ternary(gte(@actor.level, 18), 7, ternary(gte(@actor.level, 15), 6, 5))d6[acid],2d6[persistent,acid]';
    const lte = 'ternary(lte(@actor.level, 12),5,(floor(@actor.level/2)-1))d10[mental]';
    const max = 'max(16,(2*(floor(@actor.level/2))))d6[fire]';
    const min = 'min(10,@actor.level+2)d6[fire]';
    const tables = [
      {
        formula: hail,
        counts: hailCounts,
        expected: (level: number, n: number) => ({
          resolved: hail.replaceAll('@actor.level', String(level)),
          label: `${n}d4 piercing + ${n}d4 bleed`,
          formula: `{${n}d4[piercing],${n}d4[bleed,persistent]}`,
        }),
      },
      {
        formula: ceil,
        counts: hailCounts,
        expected: (level: number, n: number) => ({
          resolved: `ceil(${level}/2)d8[piercing]`,
          label: `${n}d8 piercing`,
          formula: `{${n}d8[piercing]}`,
        }),
      },
      {
        formula: ternary,
        counts: [5, 5, 5, 5, 6, 7],
        expected: (level: number, n: number) => ({
          resolved: ternary.replaceAll('@actor.level', String(level)),
          label: `${n}d6 acid + 2d6 persistent acid`,
          formula: `{${n}d6[acid],2d6[acid,persistent]}`,
        }),
      },
      {
        formula: lte,
        counts: [5, 5, 5, 5, 6, 9],
        expected: (level: number, n: number) => ({
          resolved: lte.replaceAll('@actor.level', String(level)),
          label: `${n}d10 mental`,
          formula: `{${n}d10[mental]}`,
        }),
      },
      {
        formula: max,
        counts: [16, 16, 16, 16, 16, 20],
        expected: (level: number, n: number) => ({
          resolved: max.replaceAll('@actor.level', String(level)),
          label: `${n}d6 fire`,
          formula: `{${n}d6[fire]}`,
        }),
      },
      {
        formula: min,
        counts: [3, 4, 7, 10, 10, 10],
        expected: (level: number, n: number) => ({
          resolved: min.replaceAll('@actor.level', String(level)),
          label: `${n}d6 fire`,
          formula: `{${n}d6[fire]}`,
        }),
      },
    ];
    for (const table of tables) {
      levels.forEach((level, index) => {
        expectStages(
          table.formula,
          { actor: npc({}, level) },
          table.expected(level, table.counts[index]!),
        );
      });
    }

    // Negative modifiers, an explicit zero and a real zero modifier are all kept.
    const conMinusOne = npc({ con: -1 }, 5);
    const conZero = npc({ con: 0 }, 5);
    expectStages(
      '(4d6+@actor.abilities.con.mod)[bludgeoning]',
      { actor: conMinusOne },
      {
        resolved: '(4d6+(-1))[bludgeoning]',
        label: '4d6 - 1 bludgeoning',
        formula: '{(4d6 - 1)[bludgeoning]}',
      },
    );
    expectStages(
      '(@actor.abilities.con.mod)d6[fire]',
      { actor: conMinusOne },
      { resolved: '((-1))d6[fire]', label: '0 fire', formula: '{0[fire]}' },
    );
    expectStages(
      '(4d6+@actor.abilities.con.mod)[bludgeoning]',
      { actor: conZero },
      {
        resolved: '(4d6+0)[bludgeoning]',
        label: '4d6 bludgeoning',
        formula: '{4d6[bludgeoning]}',
      },
    );
    expectStages(
      '(0)[bludgeoning]',
      {},
      { resolved: '(0)[bludgeoning]', label: '0 bludgeoning', formula: '{0[bludgeoning]}' },
    );

    // Badge, item.level, fractional arithmetic, dynamic type and a weapon die used as text.
    const badge = item('effect', {
      level: 4,
      badge: { type: 'counter', value: 4 },
    });
    expectStages(
      '(@item.level)d((2+2*@item.badge.value))[healing,vitality]',
      { item: badge },
      {
        resolved: '(4)d((2+2*4))[healing,vitality]',
        label: '4d10 vitality',
        formula: '{4d10[healing,vitality]}',
      },
    );
    expectStages(
      '(0.5 * @item.badge.value * @item.level)[vitality]',
      { item: badge },
      { resolved: '(0.5 * 4 * 4)[vitality]', label: '8 vitality', formula: '{8[vitality]}' },
    );
    const weapon = item('weapon', {
      level: 4,
      damage: { dice: 2, die: 'd8', damageType: 'acid' },
    });
    expectStages(
      '2d6[@item.system.damage.damageType]',
      { item: weapon },
      { resolved: '2d6[acid]', label: '2d6 acid', formula: '{2d6[acid]}' },
    );
    for (const level of [1, 18]) {
      expectStages(
        '(ternary(gte(@actor.level,18),2,1))@item.system.damage.die[@item.system.damage.damageType]',
        { actor: npc({}, level), item: weapon },
        {
          resolved: `(ternary(gte(${level},18),2,1))d8[acid]`,
          label: `${level >= 18 ? 2 : 1}d8 acid`,
          formula: `{${level >= 18 ? 2 : 1}d8[acid]}`,
        },
      );
    }

    // Several components: fire, persistent fire, precision slashing, splash cold.
    expectStages(
      '(2d6+3)[fire],2d4[persistent,fire],(1d6[precision])[slashing],(2[splash])[cold]',
      {},
      {
        resolved: '(2d6+3)[fire],2d4[persistent,fire],(1d6[precision])[slashing],(2[splash])[cold]',
        label: '2d6 + 3 fire + 1d6 (precision) slashing + 2 (splash) cold + 2d4 persistent fire',
        formula:
          '{(2d6 + 3)[fire],(1d6[precision])[slashing],(2[splash])[cold],2d4[fire,persistent]}',
      },
    );
    expectStages(
      '(1d4+2)[fire],1d6[precision][fire],2d8[vitality]',
      {},
      {
        resolved: '(1d4+2)[fire],1d6[precision][fire],2d8[vitality]',
        label: '1d4 + 2 + 1d6 (precision) fire + 2d8 vitality',
        formula: '{(1d4 + 2 + 1d6[precision])[fire],2d8[vitality]}',
      },
    );

    // Spell rank and heightened rank (root @castRank / @heighten).
    const spell = item('spell', { rank: 1 });
    for (const [rank, count] of [
      [1, 0],
      [3, 1],
      [5, 3],
      [10, 8],
    ] as const) {
      expectStages(
        '(@item.rank-2)d6[fire]',
        { item: spell, rank },
        {
          resolved: `(${rank}-2)d6[fire]`,
          label: count === 0 ? '0 fire' : `${count}d6 fire`,
          formula: count === 0 ? '{0[fire]}' : `{${count}d6[fire]}`,
        },
      );
    }
    expectStages(
      '(2 + @heighten)d6[fire]',
      { item: spell, rank: 4 },
      { resolved: '(2 + 3)d6[fire]', label: '5d6 fire', formula: '{5d6[fire]}' },
    );
    const cantrip = item('spell', { rank: 1, isCantrip: true });
    levels.forEach((level, index) => {
      const rank = hailCounts[index]!;
      expectStages(
        '(@item.rank)d6[electricity]',
        { actor: npc({}, level), item: cantrip },
        {
          resolved: `(${rank})d6[electricity]`,
          label: `${rank}d6 electricity`,
          formula: `{${rank}d6[electricity]}`,
        },
      );
    });
  });
});
