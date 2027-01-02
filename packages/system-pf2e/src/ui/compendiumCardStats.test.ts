import { describe, expect, it } from 'vitest';
import { makeCompendiumEntry } from '../../tests/compendiumTestFixtures.js';
import { CompendiumSearchCore, extractEntryFacets } from '../compendium/index.js';
import {
  buildCompendiumCardStats,
  formatCardCastingTime,
  formatCardDamageType,
  formatCardRarity,
  formatCardTradition,
} from './compendiumCardStats.js';

const RU = { ui: 'ru' as const, content: 'ru' as const };
const EN = { ui: 'en' as const, content: 'en' as const };

function byId(entry: Parameters<typeof buildCompendiumCardStats>[0], locale = RU) {
  return Object.fromEntries(buildCompendiumCardStats(entry, locale).map((chip) => [chip.id, chip]));
}

function fullEntry(
  index: number,
  overrides: Parameters<typeof makeCompendiumEntry>[1],
): ReturnType<typeof makeCompendiumEntry> {
  return makeCompendiumEntry(index, { partial: false, ...overrides });
}

describe('Compendium compact card stats — hazards (D4)', () => {
  it('uses facets.stealthDc once and never adds 10 to a finished DC', () => {
    const entry = fullEntry(1, {
      category: 'hazard',
      documentType: 'Actor',
      facets: { isComplex: true, stealthDc: 40 },
      system: {
        details: { isComplex: true },
        attributes: {
          stealth: { value: 30, details: '(expert)' },
          ac: 24,
          hardness: 12,
          hp: { max: 90 },
        },
      },
    });
    const chips = byId(entry);
    expect(chips.stealthDc).toMatchObject({ labelKey: 'pf2e.browser.stealthDc', value: '40' });
    expect(chips.stealthDc?.title).toBe('(expert)');
    expect(chips.hazardKind).toMatchObject({ value: 'Сложная' });
    expect(chips.ac).toMatchObject({ value: '24' });
    expect(chips.hardness).toMatchObject({ value: '12' });
    expect(chips.hp).toMatchObject({ value: '90' });
    expect(byId(entry, EN).stealthDc?.value).toBe('40');
    expect(byId(entry, EN).hazardKind?.value).toBe('Complex');
  });

  it('falls back to stealth.value + 10 only when the facet is absent', () => {
    const base = {
      category: 'hazard' as const,
      documentType: 'Actor' as const,
      system: {
        details: { isComplex: false },
        attributes: {
          stealth: { value: 12, details: '(trained)' },
          ac: 0,
          hardness: 0,
          hp: { max: 0 },
        },
      },
    };
    expect(byId(fullEntry(2, { ...base, facets: { isComplex: false } })).stealthDc?.value).toBe(
      '22',
    );
    // A value that already equals the DC must not become value + 10 a second time.
    expect(
      byId(fullEntry(3, { ...base, facets: { isComplex: false, stealthDc: 12 } })).stealthDc?.value,
    ).toBe('12');

    const zero = fullEntry(4, {
      ...base,
      system: { ...base.system, attributes: { ...base.system.attributes, stealth: { value: 0 } } },
    });
    expect(byId(zero).stealthDc?.value).toBe('10');

    const negative = fullEntry(5, {
      ...base,
      system: { ...base.system, attributes: { ...base.system.attributes, stealth: { value: -2 } } },
    });
    expect(byId(negative).stealthDc?.value).toBe('8');
  });

  it('uses a finished stealth.dc without a facet and follows the shared DC priority', () => {
    const base = {
      category: 'hazard' as const,
      documentType: 'Actor' as const,
      system: {
        details: { isComplex: false },
        attributes: {
          stealth: { dc: 27, details: '(expert)' },
          ac: 0,
          hardness: 0,
          hp: { max: 0 },
        },
      },
    };
    expect(byId(fullEntry(13, { ...base, facets: {} })).stealthDc).toMatchObject({
      value: '27',
      title: '(expert)',
    });
    expect(byId(fullEntry(14, { ...base, facets: undefined })).stealthDc?.value).toBe('27');

    const modifierAndDc = fullEntry(15, {
      ...base,
      facets: { isComplex: false },
      system: {
        ...base.system,
        attributes: {
          ...base.system.attributes,
          stealth: { value: 12, dc: 27, details: '(expert)' },
        },
      },
    });
    expect(byId(modifierAndDc).stealthDc?.value).toBe('22');
    expect(
      byId(fullEntry(16, { ...modifierAndDc, facets: { stealthDc: 40 } })).stealthDc?.value,
    ).toBe('40');

    const invalidFacet = fullEntry(17, {
      ...base,
      facets: { stealthDc: Number.NaN },
      system: {
        ...base.system,
        attributes: { ...base.system.attributes, stealth: { value: null, dc: 31, details: '' } },
      },
    });
    expect(byId(invalidFacet).stealthDc?.value).toBe('31');

    const absent = fullEntry(18, {
      ...base,
      facets: {},
      system: {
        ...base.system,
        attributes: { ...base.system.attributes, stealth: { value: null, details: '' } },
      },
    });
    expect(byId(absent).stealthDc).toBeUndefined();
  });

  it('extracts the same stealth DC priority into facets', () => {
    const facets = (index: number, stealth: Record<string, unknown>, facetDc?: number) =>
      extractEntryFacets(
        fullEntry(index, {
          category: 'hazard',
          documentType: 'Actor',
          facets: facetDc === undefined ? undefined : { stealthDc: facetDc },
          system: { details: { isComplex: false }, attributes: { stealth } },
        }),
      ).stealthDc;

    expect(facets(19, { dc: 27, details: '(expert)' })).toBe(27);
    expect(facets(20, { value: 12, dc: 27, details: '(expert)' })).toBe(22);
    expect(facets(21, { value: 12, dc: 27, details: '(expert)' }, 40)).toBe(40);
    expect(facets(22, { dc: 31, details: '' }, Number.NaN)).toBe(31);
    expect(facets(23, { value: null, details: '' })).toBeUndefined();
  });

  it('shows no invented DC, defenses or complexity when the source does not confirm them', () => {
    const entry = fullEntry(6, {
      category: 'hazard',
      documentType: 'Actor',
      facets: {},
      system: {
        details: {},
        attributes: {
          stealth: { value: null, details: '' },
          ac: 0,
          hardness: 0,
          hp: { max: 0 },
        },
      },
    });
    const chips = byId(entry);
    expect(chips.stealthDc).toBeUndefined();
    expect(chips.ac).toBeUndefined();
    expect(chips.hardness).toBeUndefined();
    expect(chips.hp).toBeUndefined();
    expect(chips.hazardKind).toBeUndefined();
    expect(JSON.stringify(chips)).not.toMatch(/Простая|Simple/);
  });

  it('treats a missing isComplex facet as unknown, not simple, and keeps confirmed false as simple', () => {
    const noFlag = extractEntryFacets(
      fullEntry(7, {
        category: 'hazard',
        documentType: 'Actor',
        facets: undefined,
        system: { details: { level: 3 } },
      }),
    );
    expect(noFlag.isComplex).toBeUndefined();

    const simple = extractEntryFacets(
      fullEntry(8, {
        category: 'hazard',
        documentType: 'Actor',
        facets: undefined,
        system: { details: { isComplex: false } },
      }),
    );
    expect(simple.isComplex).toBe(false);

    const core = new CompendiumSearchCore([
      fullEntry(9, { id: 'unknown-hazard', category: 'hazard', facets: {} }),
      fullEntry(10, { id: 'simple-hazard', category: 'hazard', facets: { isComplex: false } }),
      fullEntry(11, { id: 'complex-hazard', category: 'hazard', facets: { isComplex: true } }),
    ]);
    expect(
      core.search({ categories: ['hazard'], hazardComplexity: 'simple' }).entries.map((e) => e.id),
    ).toEqual(['simple-hazard']);
    expect(
      core.search({ categories: ['hazard'], hazardComplexity: 'complex' }).entries.map((e) => e.id),
    ).toEqual(['complex-hazard']);
  });

  it('does not mutate the entry while building stats', () => {
    const entry = fullEntry(12, {
      category: 'hazard',
      documentType: 'Actor',
      facets: { isComplex: true, stealthDc: 22 },
      system: {
        details: { isComplex: true },
        attributes: { stealth: { value: 12, details: '(trained)' }, ac: 18, hp: { max: 44 } },
      },
    });
    const snapshot = JSON.stringify(entry);
    buildCompendiumCardStats(entry, RU);
    buildCompendiumCardStats(entry, EN);
    expect(JSON.stringify(entry)).toBe(snapshot);
  });
});

describe('Compendium compact card stats — NPC', () => {
  it('shows saves when only one or two are present and marks missing values consistently', () => {
    const entry = fullEntry(20, {
      category: 'npc',
      documentType: 'Actor',
      facets: { size: 'med' },
      system: {
        attributes: {
          ac: 17,
          hp: { max: 30 },
          perception: -1,
          saves: { fortitude: null, reflex: -2, will: 0 },
          speed: { land: 0, fly: 40, swim: 0, climb: 0, burrow: 0, notes: '' },
        },
      },
    });
    const chips = byId(entry);
    expect(chips.saves).toMatchObject({ value: '— / -2 / +0' });
    expect(chips.perception?.value).toBe('-1');
    expect(chips.speed?.value).toBe('Полёт 40 фт');
    expect(byId(entry, EN).speed?.value).toBe('Fly 40 ft');
    expect(chips.size?.value).toBe('Средний');
    expect(byId(entry, EN).size?.value).toBe('Medium');

    const onlyReflex = fullEntry(21, {
      category: 'npc',
      documentType: 'Actor',
      facets: { size: 'sm' },
      system: { attributes: { saves: { reflex: 5 } } },
    });
    expect(byId(onlyReflex).saves?.value).toBe('— / +5 / —');
    const noSaves = fullEntry(22, {
      category: 'npc',
      documentType: 'Actor',
      system: { attributes: { saves: {} } },
    });
    expect(byId(noSaves).saves).toBeUndefined();
  });

  it('formats positive, negative and zero modifiers without malformed signs', () => {
    const entry = fullEntry(23, {
      category: 'npc',
      documentType: 'Actor',
      system: {
        attributes: {
          ac: 0,
          hp: { max: 0 },
          perception: 0,
          saves: { fortitude: -1, reflex: 0, will: 3 },
          speed: { land: 25, notes: '' },
        },
      },
    });
    const chips = byId(entry);
    expect(chips.ac?.value).toBe('0');
    expect(chips.hp?.value).toBe('0');
    expect(chips.perception?.value).toBe('+0');
    expect(chips.saves?.value).toBe('-1 / +0 / +3');
    expect(chips.speed?.value).toBe('25 фт');
    expect(byId(entry, EN).speed?.value).toBe('25 ft');
    for (const chip of Object.values(chips)) {
      expect(chip?.value).not.toMatch(/undefined|null|NaN|\+-|\[object Object\]/);
    }
  });

  it('keeps all movement types and does not imply speedlessness for fly/swim-only creatures', () => {
    const entry = fullEntry(24, {
      category: 'npc',
      documentType: 'Actor',
      system: {
        attributes: {
          speed: { land: 0, fly: 0, swim: 30, climb: 20, burrow: 0, notes: 'water only' },
        },
      },
    });
    expect(byId(entry).speed?.value).toBe('Плавание 30 фт, Лазание 20 фт');
    expect(byId(entry, EN).speed?.value).toBe('Swim 30 ft, Climb 20 ft');

    const noSpeed = fullEntry(25, {
      category: 'npc',
      documentType: 'Actor',
      system: {
        attributes: { speed: { land: 0, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' } },
      },
    });
    expect(byId(noSpeed).speed).toBeUndefined();
  });

  it('handles partial/garbage NPC records without undefined, null, NaN or [object Object]', () => {
    const entry = fullEntry(26, {
      category: 'npc',
      documentType: 'Actor',
      facets: {},
      system: {
        attributes: {
          ac: Number.NaN,
          hp: { max: 'nope' },
          perception: null,
          saves: { fortitude: Number.NaN, reflex: undefined, will: '3' },
          speed: { land: '25', fly: null },
        },
        traits: { size: { value: 'lg' } },
      },
    });
    const chips = buildCompendiumCardStats(entry, RU);
    expect(chips.map((chip) => chip.id)).toEqual(['size']);
    expect(chips[0]?.value).toBe('Большой');
    expect(JSON.stringify(chips)).not.toMatch(/undefined|null|NaN|\+-|\[object Object\]/);
  });
});

describe('Compendium compact card stats — weapons, armor, shields and gear', () => {
  it('localizes weapon damage types and handles dice sizes, zero dice and missing dice', () => {
    const longsword = fullEntry(30, {
      category: 'weapon',
      priceCp: 100,
      system: {
        damage: { dice: 1, die: 'd8', damageType: 'slashing' },
        bulk: 1,
      },
    });
    expect(byId(longsword).damage?.value).toBe('1d8 Рубящий');
    expect(byId(longsword, EN).damage?.value).toBe('1d8 Slashing');
    expect(byId(longsword).price?.value).toBe('1 зм');
    expect(byId(longsword, EN).price?.value).toBe('1 gp');
    expect(byId(longsword).bulk?.value).toBe('1');

    const bomb = fullEntry(31, {
      category: 'weapon',
      system: { damage: { dice: 3, die: 'd8', damageType: 'fire' }, bulk: 'L' },
    });
    expect(byId(bomb).damage?.value).toBe('3d8 Огонь');
    expect(byId(bomb).bulk?.value).toBe('Лёгкая');
    expect(byId(bomb, EN).bulk?.value).toBe('Light');

    const zeroDice = fullEntry(32, {
      category: 'weapon',
      system: { damage: { dice: 0, die: null, damageType: 'void' }, bulk: '-' },
    });
    expect(byId(zeroDice).damage).toBeUndefined();
    expect(byId(zeroDice).bulk?.value).toBe('Незначительная');
    expect(byId(zeroDice, EN).bulk?.value).toBe('Negligible');

    const noDie = fullEntry(33, {
      category: 'weapon',
      system: { damage: { dice: 1, die: null, damageType: 'acid' } },
    });
    expect(byId(noDie).damage?.value).toBe('1 Кислота');

    const noType = fullEntry(34, {
      category: 'weapon',
      system: { damage: { dice: 2, die: 'd6' } },
    });
    expect(byId(noType).damage?.value).toBe('2d6');

    expect(formatCardDamageType('slashing', 'ru')).toBe('Рубящий');
    expect(formatCardDamageType('slashing', 'en')).toBe('Slashing');
    expect(formatCardDamageType('custom-slug', 'en')).toBeTruthy();
  });

  it('uses the shared signed formatter for AC bonuses and keeps zero, L and negligible bulk distinct', () => {
    const armor = fullEntry(35, {
      category: 'armor',
      system: { acBonus: 4, hardness: 0, bulk: 2 },
    });
    expect(byId(armor).acBonus?.value).toBe('+4');
    expect(byId(armor).hardness).toBeUndefined();
    expect(byId(armor).bulk?.value).toBe('2');

    const unarmored = fullEntry(36, { category: 'armor', system: { acBonus: 0, bulk: '-' } });
    expect(byId(unarmored).acBonus?.value).toBe('+0');
    expect(byId(unarmored).bulk?.value).toBe('Незначительная');

    const shield = fullEntry(37, {
      category: 'shield',
      priceCp: 200,
      system: { acBonus: 2, hardness: 5, bulk: 'L' },
    });
    expect(byId(shield).acBonus?.value).toBe('+2');
    expect(byId(shield).hardness?.value).toBe('5');
    expect(byId(shield).bulk?.value).toBe('Лёгкая');
    expect(byId(shield).price?.value).toBe('2 зм');
  });

  it('omits missing prices and weights instead of treating them as zero/free and supports gear', () => {
    const noPrice = fullEntry(38, {
      category: 'equipment',
      system: { bulk: 'L' },
    });
    const chips = byId(noPrice);
    expect(chips.price).toBeUndefined();
    expect(chips.bulk?.value).toBe('Лёгкая');

    const zeroPrice = fullEntry(39, { category: 'consumable', priceCp: 0, system: {} });
    expect(byId(zeroPrice).price).toBeUndefined();
    expect(byId(zeroPrice).bulk).toBeUndefined();

    const zeroBulk = fullEntry(40, { category: 'equipment', system: { bulk: 0 } });
    expect(byId(zeroBulk).bulk?.value).toBe('0');
    expect(byId(zeroBulk, EN).bulk?.value).toBe('0');

    const consumable = fullEntry(41, {
      category: 'consumable',
      priceCp: 30,
      system: { bulk: '-' },
    });
    expect(byId(consumable).price?.value).toBe('3 см');
    expect(byId(consumable, EN).price?.value).toBe('3 sp');
    expect(byId(consumable).bulk?.value).toBe('Незначительная');
  });
});

describe('Compendium compact card stats — spells, actions, feats, conditions and effects', () => {
  it('formats spell time, range, area, defense, duration and traditions in the content language', () => {
    const fireball = fullEntry(50, {
      category: 'spell',
      rank: 3,
      level: 3,
      rarity: 'common',
      traditions: ['arcane', 'primal'],
      system: {
        time: '2',
        range: '500 feet',
        area: { type: 'burst', value: 20 },
        defenseSave: 'reflex',
        basicSave: true,
        duration: '1 minute',
      },
    });
    const ru = byId(fireball);
    expect(ru.castTime?.value).toBe('2 действия');
    expect(ru.range?.value).toBe('500 фт');
    expect(ru.area?.value).toBe('взрыв, 20 фт.');
    expect(ru.defense?.value).toBe('Реакция (базовый)');
    expect(ru.duration?.value).toBe('1 минута');
    expect(formatCardRarity('common', 'ru')).toBe('Обычный');
    expect(formatCardTradition('arcane', 'ru')).toBe('Арканная');

    const en = byId(fireball, EN);
    expect(en.castTime?.value).toBe('2 actions');
    expect(en.area?.value).toBe('20-foot burst');
    expect(en.defense?.value).toBe('Basic Reflex');
    expect(en.duration?.value).toBe('1 minute');
    expect(formatCardRarity('common', 'en')).toBe('Common');
    expect(formatCardTradition('arcane', 'en')).toBe('Arcane');
  });

  it('localizes special casting times and handles passive defenses, sustained duration and missing fields', () => {
    expect(formatCardCastingTime('reaction', 'ru')).toBe('Реакция');
    expect(formatCardCastingTime('Reaction', 'en')).toBe('Reaction');
    expect(formatCardCastingTime('free', 'en')).toBe('Free Action');
    expect(formatCardCastingTime('10 minutes', 'ru')).toBe('10 минут');
    expect(formatCardCastingTime('1 to 3', 'ru')).toBe('1–3 действия');
    expect(formatCardCastingTime('1 to 3', 'en')).toBe('1–3 actions');

    const passive = fullEntry(51, {
      category: 'spell',
      system: { defensePassive: 'fortitude-dc', duration: '', sustained: true, range: 'touch' },
    });
    expect(byId(passive).defense?.value).toBe('КС: Стойкость');
    expect(byId(passive, EN).defense?.value).toBe('Fortitude DC');
    expect(byId(passive).duration?.value).toBe('поддерживаемое');
    expect(byId(passive).range?.value).toBe('касание');

    const empty = fullEntry(52, { category: 'spell', system: {} });
    expect(buildCompendiumCardStats(empty, RU)).toEqual([]);

    const partialRecord = fullEntry(53, {
      category: 'spell',
      system: {
        time: { bad: true },
        range: 42,
        area: { type: 'unknown', value: 10 },
        defenseSave: 'invalid',
        duration: null,
      },
    });
    expect(buildCompendiumCardStats(partialRecord, RU)).toEqual([]);
  });

  it('shows action cost for action, reaction, free and passive, plus localized category', () => {
    const action = fullEntry(60, {
      category: 'action',
      system: { actionType: 'action', actions: 2, category: 'offensive' },
    });
    expect(byId(action).actionCost?.value).toBe('2 действия');
    expect(byId(action, EN).actionCost?.value).toBe('2 actions');
    expect(byId(action).actionCategory?.value).toBe('Наступательное');
    expect(byId(action, EN).actionCategory?.value).toBe('Offensive');

    const reaction = fullEntry(61, {
      category: 'action',
      system: { actionType: 'reaction', actions: null, category: 'defensive' },
    });
    expect(byId(reaction).actionCost?.value).toBe('Реакция');
    expect(byId(reaction).actionCategory?.value).toBe('Защитное');

    const free = fullEntry(62, {
      category: 'action',
      system: { actionType: 'free', actions: null, category: null },
    });
    expect(byId(free).actionCost?.value).toBe('Свободное действие');
    expect(byId(free, EN).actionCost?.value).toBe('Free Action');
    expect(byId(free).actionCategory).toBeUndefined();

    const passive = fullEntry(63, {
      category: 'action',
      system: { actionType: 'passive', actions: null },
    });
    expect(byId(passive).actionCost?.value).toBe('Пассивное');
  });

  it('keeps feat prerequisites as safe strings and ignores missing/non-string values', () => {
    const feat = fullEntry(70, {
      category: 'feat',
      level: 3,
      system: { prerequisites: ['Charisma +3', ' ', { bad: true }, 4, 'Trained in Diplomacy'] },
    });
    expect(byId(feat).prerequisites?.value).toBe('Charisma +3; Trained in Diplomacy');
    expect(byId(feat).prerequisites?.labelKey).toBe('pf2e.browser.prerequisites');
    expect(
      byId(fullEntry(71, { category: 'feat', system: { prerequisites: [] } })).prerequisites,
    ).toBeUndefined();
    expect(byId(fullEntry(72, { category: 'feat', system: {} })).prerequisites).toBeUndefined();
  });

  it('shows condition values and effect badges without duplicating a number in the name', () => {
    const clumsy = fullEntry(80, {
      category: 'condition',
      nameEn: 'Clumsy',
      nameRu: 'Неуклюжесть',
      system: { value: { isValued: true, value: 2 } },
    });
    expect(byId(clumsy).conditionValue?.value).toBe('2');
    expect(byId(clumsy).conditionValue?.labelKey).toBe('pf2e.itemSheet.affliction.conditionValue');
    expect(
      byId(
        fullEntry(81, {
          category: 'condition',
          system: { value: { isValued: false, value: null } },
        }),
      ).conditionValue,
    ).toBeUndefined();

    const counter = fullEntry(82, {
      category: 'effect',
      nameEn: 'Effect: Test',
      nameRu: 'Эффект: Тест',
      system: { badge: { type: 'counter', value: 2, labels: ['Minor', 'Moderate', 'Major'] } },
    });
    expect(byId(counter).effectBadge?.value).toBe('Moderate');
    expect(byId(counter).effectBadge?.labelKey).toBe('pf2e.browser.badge');
    expect(byId(counter).effectBadge?.value).not.toContain('Test');

    const numericCounter = fullEntry(83, {
      category: 'effect',
      system: { badge: { type: 'counter', value: 3 } },
    });
    expect(byId(numericCounter).effectBadge?.value).toBe('3');

    const formula = fullEntry(84, {
      category: 'effect',
      system: { badge: { type: 'formula', value: 1, formula: '1d20' } },
    });
    expect(byId(formula).effectBadge?.value).toBe('1d20');
    expect(byId(fullEntry(85, { category: 'effect', system: {} })).effectBadge).toBeUndefined();
  });

  it('returns no stats for partial entries and never mutates input records', () => {
    const partial = makeCompendiumEntry(90, { category: 'weapon', partial: true });
    expect(buildCompendiumCardStats(partial, RU)).toEqual([]);
    const entry = fullEntry(91, {
      category: 'npc',
      system: { attributes: { saves: { reflex: 2 }, speed: { fly: 30 } } },
    });
    const snapshot = JSON.stringify(entry);
    buildCompendiumCardStats(entry, RU);
    buildCompendiumCardStats(entry, EN);
    expect(JSON.stringify(entry)).toBe(snapshot);
  });
});
