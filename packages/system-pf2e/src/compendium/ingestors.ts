import {
  MAGIC_TRADITIONS,
  RARITIES,
  slugifyPf2e,
  type MagicTradition,
  type Rarity,
} from '../constants/index.js';
import { copperToCoins } from '../inventory/index.js';
import type { CompendiumCategory, Pf2eCompendiumEntry } from './types.js';

/**
 * Bilingual Content Ingestors for:
 * 1. `dezremon-wiki/public/data/pf2e` (8,041+ RU+EN items & spells, 782 NPCs, Bestiary Ability Glossary)
 * 2. `foundryvtt/pf2e` raw JSON / NDJSON compendium packs + optional Russian localization overlays!
 */

const VALID_RARITIES = new Set<string>(RARITIES);
const VALID_TRADITIONS = new Set<string>(MAGIC_TRADITIONS);

function asRarity(raw: unknown): Rarity {
  return typeof raw === 'string' && VALID_RARITIES.has(raw) ? (raw as Rarity) : 'common';
}

function asTraditions(raw: unknown): MagicTradition[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((t): t is MagicTradition => typeof t === 'string' && VALID_TRADITIONS.has(t));
}

// ---------------------------------------------------------------------------
// 1. Delve Wiki (`dezremon-wiki/public/data/pf2e`) Ingestors
// ---------------------------------------------------------------------------
export interface DelveWikiItemRow {
  readonly id: string;
  readonly slug: string;
  readonly en: string;
  readonly ru?: string;
  readonly img?: string;
  readonly type: string;
  readonly level?: number;
  readonly rarity?: string;
  readonly traits?: readonly string[];
  readonly priceCp?: number;
  readonly pricePer?: number;
  readonly bulk?: number | string | null;
  readonly capacity?: number;
  readonly ignored?: number;
  readonly extradimensional?: boolean;
  readonly category?: string;
  readonly group?: string;
  readonly die?: string;
  readonly diceNum?: number;
  readonly dmgType?: string;
  readonly wRange?: number | null;
  readonly reload?: string;
  readonly acBonus?: number | null;
  readonly dexCap?: number | null;
  readonly checkPenalty?: number | null;
  readonly speedPenalty?: number | null;
  readonly strReq?: number | null;
  readonly hardness?: number | null;
  readonly hp?: number | null;
  readonly isRune?: boolean;
  readonly pub?: string;
}

export function ingestDelveWikiItems(
  rows: readonly DelveWikiItemRow[],
  descRuById?: Readonly<Record<string, string>>,
  descEnById?: Readonly<Record<string, string>>,
): Pf2eCompendiumEntry[] {
  const validItemCats = new Set<CompendiumCategory>([
    'weapon',
    'armor',
    'shield',
    'equipment',
    'consumable',
    'backpack',
    'treasure',
    'kit',
  ]);

  return rows.map((row) => {
    const rawCat = row.isRune ? 'rune' : (row.type as CompendiumCategory);
    const category: CompendiumCategory =
      rawCat === 'rune' || validItemCats.has(rawCat) ? rawCat : 'equipment';

    const priceCp = Math.max(0, Math.round(row.priceCp ?? 0));
    const bulkVal =
      row.bulk === 0.1
        ? 'L'
        : typeof row.bulk === 'number' && row.bulk > 0
          ? row.bulk
          : '-';

    const system: Record<string, unknown> = {
      level: Math.max(0, Math.trunc(row.level ?? 0)),
      bulk: bulkVal,
      price: { value: copperToCoins(priceCp), per: Math.max(1, row.pricePer ?? 1) },
    };

    if (category === 'weapon') {
      system.category = row.category || 'martial';
      system.group = row.group || null;
      system.damage = {
        dice: Math.max(1, row.diceNum ?? 1),
        die: row.die || 'd6',
        damageType: row.dmgType || 'bludgeoning',
        bonus: 0,
        splash: 0,
      };
      system.range = row.wRange ?? null;
      system.reload = row.reload || '-';
    } else if (category === 'armor') {
      system.category = row.category || 'light';
      system.group = row.group || null;
      system.acBonus = row.acBonus ?? 1;
      system.dexCap = row.dexCap ?? 4;
      system.checkPenalty = row.checkPenalty ?? 0;
      system.speedPenalty = row.speedPenalty ?? 0;
      system.strength = row.strReq ?? null;
    } else if (category === 'shield') {
      system.acBonus = row.acBonus ?? 2;
      system.hardness = row.hardness ?? 5;
      system.hp = { value: row.hp ?? 20, max: row.hp ?? 20 };
    } else if (category === 'backpack') {
      system.bulkCapacity = row.capacity ?? 4;
      system.bulkReduction = row.ignored ?? 0;
      system.extradimensional = Boolean(row.extradimensional);
    }

    return {
      id: `delve-item-${row.id}`,
      slug: row.slug || slugifyPf2e(row.en),
      documentType: 'Item',
      category,
      nameRu: row.ru || row.en,
      nameEn: row.en,
      descRu: descRuById?.[row.id] ?? '',
      descEn: descEnById?.[row.id] ?? '',
      level: Math.max(0, Math.trunc(row.level ?? 0)),
      rarity: asRarity(row.rarity),
      traits: row.traits ?? [],
      priceCp,
      source: row.pub || 'PF2e Remaster',
      img: row.img,
      rules: [],
      system,
    };
  });
}

export interface DelveWikiSpellRow {
  readonly id: string;
  readonly slug: string;
  readonly en: string;
  readonly ru?: string;
  readonly img?: string;
  readonly rank?: number;
  readonly baseRank?: number;
  readonly cat?: string;
  readonly traditions?: readonly string[];
  readonly rarity?: string;
  readonly traits?: readonly string[];
  readonly time?: string;
  readonly range?: string;
  readonly target?: string;
  readonly areaType?: string | null;
  readonly areaVal?: number | null;
  readonly duration?: string;
  readonly sustained?: boolean;
  readonly save?: string | null;
  readonly basicSave?: boolean;
  readonly damageTypes?: readonly string[];
  readonly heightenType?: string;
  readonly heightenStep?: number | null;
  readonly pub?: string;
}

export function ingestDelveWikiSpells(
  rows: readonly DelveWikiSpellRow[],
  descRuById?: Readonly<Record<string, string>>,
  descEnById?: Readonly<Record<string, string>>,
): Pf2eCompendiumEntry[] {
  return rows.map((row) => {
    const rank = Math.max(1, Math.min(10, row.baseRank ?? (row.rank || 1)));
    const isCantrip = row.cat === 'cantrip' || row.rank === 0;
    const isFocus = row.cat === 'focus';
    const isRitual = row.cat === 'ritual';
    const area =
      row.areaType && typeof row.areaVal === 'number' && row.areaVal > 0
        ? { type: row.areaType, value: row.areaVal }
        : null;

    return {
      id: `delve-spell-${row.id}`,
      slug: row.slug || slugifyPf2e(row.en),
      documentType: 'Item',
      category: 'spell',
      nameRu: row.ru || row.en,
      nameEn: row.en,
      descRu: descRuById?.[row.id] ?? '',
      descEn: descEnById?.[row.id] ?? '',
      level: rank,
      rank,
      rarity: asRarity(row.rarity),
      traits: row.traits ?? [],
      traditions: asTraditions(row.traditions),
      source: row.pub || 'PF2e Remaster',
      img: row.img,
      rules: [],
      system: {
        rank,
        traditions: asTraditions(row.traditions),
        time: row.time || '2',
        range: row.range || '',
        area,
        target: row.target || '',
        duration: row.duration || '',
        sustained: Boolean(row.sustained),
        defenseSave: row.save ?? null,
        basicSave: Boolean(row.basicSave),
        isCantrip,
        isFocus,
        isRitual,
        damageType: row.damageTypes?.[0] ?? null,
      },
    };
  });
}

export interface DelveWikiNpcRow {
  readonly uuid?: string;
  readonly nameEn: string;
  readonly nameRu?: string;
  readonly level: number;
  readonly size?: string;
  readonly rarity?: string;
  readonly traits?: readonly string[];
  readonly perception?: number;
  readonly languages?: readonly string[];
  readonly abilities?: Readonly<Record<string, number>>;
  readonly ac?: number;
  readonly hp?: number;
  readonly saves?: { readonly fortitude?: number; readonly reflex?: number; readonly will?: number };
  readonly speed?: number;
  readonly skills?: Readonly<Record<string, number>>;
  readonly strikes?: readonly {
    readonly name: string;
    readonly type?: 'melee' | 'ranged';
    readonly bonus?: number;
    readonly traits?: readonly string[];
    readonly damage?: string;
    readonly damageType?: string;
  }[];
  readonly source?: string;
}

export function ingestDelveWikiNpcs(rows: readonly DelveWikiNpcRow[]): Pf2eCompendiumEntry[] {
  return rows.map((row, idx) => {
    const slug = slugifyPf2e(row.nameEn);
    const id = row.uuid ? `delve-npc-${row.uuid}` : `delve-npc-${slug}-${idx}`;
    const embeddedItems = (row.strikes ?? []).map((st) => ({
      name: st.name,
      type: 'melee' as const,
      system: {
        weaponType: st.type === 'ranged' ? 'ranged' : 'melee',
        bonus: st.bonus ?? 0,
        traits: { value: st.traits ? [...st.traits] : [], rarity: 'common' },
        damageRolls: st.damage
          ? [{ damage: st.damage, damageType: st.damageType || 'bludgeoning' }]
          : [],
      },
    }));

    return {
      id,
      slug,
      documentType: 'Actor',
      actorType: 'npc',
      category: 'npc',
      nameRu: row.nameRu || row.nameEn,
      nameEn: row.nameEn,
      descRu: '',
      descEn: '',
      level: Math.trunc(row.level),
      rarity: asRarity(row.rarity),
      traits: row.traits ?? [],
      source: row.source || 'NPC Core',
      rules: [],
      system: {
        details: {
          level: Math.trunc(row.level),
          adjustment: 'normal',
          languages: row.languages ? [...row.languages] : ['common'],
          source: row.source || 'NPC Core',
        },
        traits: {
          value: row.traits ? [...row.traits] : [],
          rarity: asRarity(row.rarity),
          size: row.size || 'med',
        },
        abilities: {
          str: row.abilities?.str ?? 0,
          dex: row.abilities?.dex ?? 0,
          con: row.abilities?.con ?? 0,
          int: row.abilities?.int ?? 0,
          wis: row.abilities?.wis ?? 0,
          cha: row.abilities?.cha ?? 0,
        },
        attributes: {
          ac: row.ac ?? 15,
          hp: { value: row.hp ?? 15, max: row.hp ?? 15, temp: 0, details: '' },
          perception: row.perception ?? 5,
          saves: {
            fortitude: row.saves?.fortitude ?? 5,
            reflex: row.saves?.reflex ?? 5,
            will: row.saves?.will ?? 5,
            details: '',
          },
          speed: { land: row.speed ?? 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
        },
        skills: row.skills ? { ...row.skills } : {},
      },
      embeddedItems,
    };
  });
}

// ---------------------------------------------------------------------------
// 2. Raw `foundryvtt/pf2e` JSON Pack Ingestor (ORC / OGL)
// ---------------------------------------------------------------------------
export interface FoundryRuTranslationMap {
  readonly [enNameOrIdOrSlug: string]: {
    readonly name?: string;
    readonly nameRu?: string;
    readonly description?: string;
    readonly descRu?: string;
  };
}

/**
 * Ingests raw `foundryvtt/pf2e` JSON documents (items, feats, ancestries, classes, spells, NPCs, hazards)
 * while preserving `system.rules[]` (Rule Elements!) and merging optional Russian translations!
 */
export function ingestFoundryPf2ePack(
  rawDocs: readonly Record<string, unknown>[],
  translationsRu?: FoundryRuTranslationMap,
): Pf2eCompendiumEntry[] {
  const out: Pf2eCompendiumEntry[] = [];

  for (let i = 0; i < rawDocs.length; i++) {
    const doc = rawDocs[i];
    if (!doc || typeof doc !== 'object') continue;

    const id = String(doc._id ?? doc.id ?? `fvtt-pf2e-${i}`);
    const nameEn = String(doc.name ?? 'Unnamed');
    const rawType = String(doc.type ?? 'equipment');
    const sys = (doc.system as Record<string, unknown> | undefined) ?? {};
    const traitsObj = (sys.traits as Record<string, unknown> | undefined) ?? {};
    const traits = Array.isArray(traitsObj.value)
      ? traitsObj.value.filter((t): t is string => typeof t === 'string')
      : [];
    const rarity = asRarity(traitsObj.rarity);
    const rules = Array.isArray(sys.rules)
      ? (sys.rules.filter((r) => r && typeof r === 'object') as Record<string, unknown>[])
      : [];
    const descEn = String(
      (sys.description as { value?: string } | undefined)?.value ?? '',
    );
    const slug =
      typeof sys.slug === 'string' && sys.slug.length > 0 ? sys.slug : slugifyPf2e(nameEn);
    const ruEntry = translationsRu?.[id] ?? translationsRu?.[slug] ?? translationsRu?.[nameEn];
    const nameRu = ruEntry?.nameRu || ruEntry?.name || nameEn;
    const descRu = ruEntry?.descRu || ruEntry?.description || descEn;

    const isActor =
      rawType === 'npc' ||
      rawType === 'hazard' ||
      rawType === 'vehicle' ||
      rawType === 'familiar' ||
      rawType === 'character';

    const levelRaw =
      (sys.level as { value?: number } | number | undefined) ??
      ((sys.details as { level?: { value?: number } | number } | undefined)?.level);
    const level =
      typeof levelRaw === 'number'
        ? Math.trunc(levelRaw)
        : typeof levelRaw?.value === 'number'
          ? Math.trunc(levelRaw.value)
          : 0;

    const source = String(
      (sys.publication as { title?: string } | undefined)?.title ??
        (sys.source as { value?: string } | undefined)?.value ??
        'PF2e Remaster',
    );

    out.push({
      id: `fvtt-${id}`,
      slug,
      documentType: isActor ? 'Actor' : 'Item',
      actorType: isActor ? (rawType as Pf2eCompendiumEntry['actorType']) : undefined,
      category: rawType as CompendiumCategory,
      nameRu,
      nameEn,
      descRu,
      descEn,
      level,
      rank: rawType === 'spell' ? Math.max(1, level) : undefined,
      rarity,
      traits,
      traditions:
        rawType === 'spell'
          ? asTraditions((sys.traits as { traditions?: unknown } | undefined)?.traditions)
          : undefined,
      source,
      img: typeof doc.img === 'string' ? doc.img : undefined,
      rules,
      system: sys,
    });
  }

  return out;
}
