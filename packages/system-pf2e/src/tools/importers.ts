import type { ActorDocument, ItemDocument } from '@delve/shared';
import {
  ATTRIBUTE_ABBREVIATIONS,
  SKILL_SLUGS,
  slugifyLoreSkill,
  slugifyPf2e,
  type AttributeSlug,
  type MagicTradition,
  type ProficiencyRank,
  type SkillSlug,
} from '../constants/index.js';
import type { CharacterBiography } from '../schemas/index.js';
import { legacyScoreToModifier, preparePf2eActor } from '../actors/index.js';
import { withEmbeddedSpells } from '../magic/embeddedSpell.js';
import {
  hazardSystem,
  mapFoundryActorItem,
  npcSystem,
  vehicleSystem,
  withHeldSpells,
} from '../compendium/index.js';
import {
  CharacterSystemSchema,
  PF2E_ACTOR_TYPES,
  createPf2eActor,
  createPf2eItem,
  type Pf2eActorType,
  type Pf2eItemType,
} from '../schemas/index.js';
import type { PotencyRank, ResilientRune, StrikingRune } from '../inventory/index.js';

/**
 * PF2e Character & Actor Importers:
 * 1. **Pathbuilder 2e JSON Importer** (`importPathbuilder2eJson`): converts official Pathbuilder 2e
 *    exports (abilities, TEML 0/2/4/6/8 proficiencies, weapons + runes, armor + runes, lores, feats,
 *    spellcasters, coins, languages) into a fully prepared Delve PF2e `character` ActorDocument!
 * 2. **Foundry VTT PF2e System Actor Importer** (`importFoundryPf2eActor`): converts exported
 *    `foundryvtt/pf2e` Actor JSON (all 7 actor types + embedded items preserving `system.rules[]`!).
 */

export interface Pf2eImportResult {
  readonly actor: ActorDocument;
  readonly warnings: readonly string[];
}

function pathbuilderProfToRank(raw: unknown): ProficiencyRank {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  // Pathbuilder stores 0, 2, 4, 6, 8 for U, T, E, M, L!
  if (raw >= 8) return 4;
  if (raw >= 6) return 3;
  if (raw >= 4) return 2;
  if (raw >= 2) return 1;
  return 0;
}

function normalizePathbuilderStriking(raw: unknown): StrikingRune {
  const s = String(raw ?? '').toLowerCase();
  if (s.includes('major')) return 'majorStriking';
  if (s.includes('greater')) return 'greaterStriking';
  if (s.includes('striking')) return 'striking';
  return '';
}

function normalizePathbuilderResilient(raw: unknown): ResilientRune {
  const s = String(raw ?? '').toLowerCase();
  if (s.includes('major')) return 'majorResilient';
  if (s.includes('greater')) return 'greaterResilient';
  if (s.includes('resilient')) return 'resilient';
  return '';
}

/**
 * Imports a Pathbuilder 2e JSON export (`{ success: true, build: { ... } }` or direct build object).
 */
export function importPathbuilder2eJson(
  rawInput: string | Record<string, unknown>,
): Pf2eImportResult {
  const warnings: string[] = [];
  const parsed =
    typeof rawInput === 'string' ? (JSON.parse(rawInput) as Record<string, unknown>) : rawInput;
  const build = (
    parsed.build && typeof parsed.build === 'object' ? parsed.build : parsed
  ) as Record<string, unknown>;

  const name = String(build.name ?? 'Pathbuilder Character');
  const level = Math.max(1, Math.min(20, Math.trunc(Number(build.level ?? 1))));
  const keyability = String(build.keyability ?? 'str').toLowerCase() as AttributeSlug;

  // Abilities: Pathbuilder exports 10..24 scores -> convert via floor((score - 10) / 2)
  const rawAb = (build.abilities as Record<string, number> | undefined) ?? {};
  const toMod = (v: unknown): number => {
    if (typeof v !== 'number') return 0;
    return v >= 6 ? legacyScoreToModifier(v) : Math.trunc(v);
  };
  const abilities = {
    str: toMod(rawAb.str ?? 10),
    dex: toMod(rawAb.dex ?? 10),
    con: toMod(rawAb.con ?? 10),
    int: toMod(rawAb.int ?? 10),
    wis: toMod(rawAb.wis ?? 10),
    cha: toMod(rawAb.cha ?? 10),
  };

  const profs = (build.proficiencies as Record<string, number> | undefined) ?? {};
  const skills = {} as Record<SkillSlug, ProficiencyRank>;
  for (const slug of SKILL_SLUGS) {
    skills[slug] = pathbuilderProfToRank(profs[slug]);
  }

  const attrs = (build.attributes as Record<string, number> | undefined) ?? {};
  const ancestryHp = Math.max(1, Math.trunc(Number(attrs.ancestryhp ?? 8)));
  const classHp = Math.max(4, Math.trunc(Number(attrs.classhp ?? 8)));
  const speedLand = Math.max(5, Math.trunc(Number(attrs.speed ?? 25)));

  const items: ItemDocument[] = [];

  // Feats (Pathbuilder format: [name, extra, type, level, ...])
  if (Array.isArray(build.feats)) {
    for (const f of build.feats) {
      if (!Array.isArray(f) || typeof f[0] !== 'string') continue;
      const fName = f[0];
      const fLevel = typeof f[3] === 'number' ? Math.max(1, Math.trunc(f[3])) : 1;
      items.push(
        createPf2eItem('feat', fName, {
          slug: slugifyPf2e(fName),
          level: fLevel,
        }),
      );
    }
  }

  // Lores (Pathbuilder format: [name, profNumber])
  if (Array.isArray(build.lores)) {
    for (const l of build.lores) {
      if (!Array.isArray(l) || typeof l[0] !== 'string') continue;
      const lName = l[0].toLowerCase().includes('lore') ? l[0] : `${l[0]} Lore`;
      items.push(
        createPf2eItem('lore', lName, {
          slug: slugifyLoreSkill(lName),
          proficient: pathbuilderProfToRank(l[1]),
        }),
      );
    }
  }

  // Weapons (with Potency, Striking, Property Runes & Material!)
  if (Array.isArray(build.weapons)) {
    for (const w of build.weapons as Record<string, unknown>[]) {
      const wName = String(w.display ?? w.name ?? 'Weapon');
      const pot = Math.max(0, Math.min(3, Math.trunc(Number(w.pot ?? 0)))) as PotencyRank;
      const str = normalizePathbuilderStriking(w.str);
      const propRunes = Array.isArray(w.runes)
        ? w.runes.filter((r): r is string => typeof r === 'string' && r.length > 0)
        : [];
      const dieRaw = String(w.die ?? 'd8');
      const die = (['d4', 'd6', 'd8', 'd10', 'd12'].includes(dieRaw) ? dieRaw : 'd8') as
        'd4' | 'd6' | 'd8' | 'd10' | 'd12';
      items.push(
        createPf2eItem('weapon', wName, {
          category: (['unarmed', 'simple', 'martial', 'advanced'].includes(String(w.prof))
            ? String(w.prof)
            : 'martial') as 'unarmed' | 'simple' | 'martial' | 'advanced',
          damage: {
            dice: 1,
            die,
            damageType:
              String(w.damageType ?? 'S').toUpperCase() === 'P'
                ? 'piercing'
                : String(w.damageType ?? 'S').toUpperCase() === 'B'
                  ? 'bludgeoning'
                  : 'slashing',
            persistent: null,
          },
          bonusDamage: { value: Number(w.extraDamage ?? 0) || 0 },
          equipped: true,
          carryType: 'held',
          runes: { potency: pot, striking: str, property: propRunes },
          material: {
            type: typeof w.mat === 'string' && w.mat ? w.mat.toLowerCase() : null,
            grade: null,
          },
        }),
      );
    }
  }

  // Armor (with Potency & Resilient!)
  if (Array.isArray(build.armor)) {
    for (const a of build.armor as Record<string, unknown>[]) {
      const aName = String(a.display ?? a.name ?? 'Armor');
      const pot = Math.max(0, Math.min(3, Math.trunc(Number(a.pot ?? 0)))) as PotencyRank;
      const res = normalizePathbuilderResilient(a.res);
      items.push(
        createPf2eItem('armor', aName, {
          category: (['unarmored', 'light', 'medium', 'heavy'].includes(String(a.prof))
            ? String(a.prof)
            : 'light') as 'unarmored' | 'light' | 'medium' | 'heavy',
          acBonus: Math.max(0, Math.trunc(Number(a.acBonus ?? 1))),
          dexCap: Math.max(0, Math.trunc(Number(a.dexCap ?? 4))),
          checkPenalty: Math.min(0, Math.trunc(Number(a.checkPenalty ?? 0))),
          speedPenalty: Math.min(0, Math.trunc(Number(a.speedPenalty ?? 0))),
          strength: typeof a.strength === 'number' ? a.strength : null,
          equipped: a.worn !== false,
          invested: a.worn !== false && (pot > 0 || res !== ''),
          runes: { potency: pot, resilient: res, property: [] },
        }),
      );
    }
  }

  // Spellcasters
  if (Array.isArray(build.spellCasters)) {
    for (const sc of build.spellCasters as Record<string, unknown>[]) {
      const tradRaw = String(sc.magicTradition ?? 'arcane').toLowerCase();
      const tradition = (
        ['arcane', 'divine', 'occult', 'primal'].includes(tradRaw) ? tradRaw : 'arcane'
      ) as MagicTradition;
      const prepRaw = String(sc.spellcastingType ?? 'prepared').toLowerCase();
      const preparedType = (
        ['prepared', 'spontaneous', 'focus', 'innate', 'ritual'].includes(prepRaw)
          ? prepRaw
          : 'prepared'
      ) as 'prepared' | 'spontaneous' | 'focus' | 'innate' | 'ritual';
      const scAttr = String(sc.ability ?? keyability).toLowerCase() as AttributeSlug;
      items.push(
        createPf2eItem('spellcastingEntry', String(sc.name ?? `${tradition} Spellcasting`), {
          tradition,
          preparedType,
          attribute: ['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(scAttr) ? scAttr : 'int',
          proficiencyRank: pathbuilderProfToRank(sc.proficiency),
        }),
      );
    }
  }

  // Coins
  const money = (build.money as Record<string, number> | undefined) ?? {};
  const languages = Array.isArray(build.languages)
    ? build.languages.filter((l): l is string => typeof l === 'string')
    : ['common'];

  const rawActor = createPf2eActor(
    'character',
    name,
    {
      details: {
        level,
        xp: { value: 0, max: 1000 },
        keyAttribute: ['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(keyability)
          ? keyability
          : 'str',
        ancestryHp,
        classHp,
        languages,
        deity: String(build.deity ?? ''),
      },
      abilities,
      attributes: {
        hp: { value: 999, temp: 0, flatBonus: 0 },
        sp: { value: 0, max: 0 },
        heroPoints: { value: 1, max: 3 },
        focusPoints: {
          value: Number(build.focusPoints ?? 0) || 0,
          max: Number(build.focusPoints ?? 0) || 0,
        },
        speed: { land: speedLand, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
        initiativeStatistic: 'perception',
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      },
      proficiencies: {
        perception: pathbuilderProfToRank(profs.perception),
        classDC: pathbuilderProfToRank(profs.classDC),
        saves: {
          fortitude: pathbuilderProfToRank(profs.fortitude),
          reflex: pathbuilderProfToRank(profs.reflex),
          will: pathbuilderProfToRank(profs.will),
        },
        attacks: {
          unarmed: pathbuilderProfToRank(profs.unarmed),
          simple: pathbuilderProfToRank(profs.simple),
          martial: pathbuilderProfToRank(profs.martial),
          advanced: pathbuilderProfToRank(profs.advanced),
        },
        defenses: {
          unarmored: pathbuilderProfToRank(profs.unarmored),
          light: pathbuilderProfToRank(profs.light),
          medium: pathbuilderProfToRank(profs.medium),
          heavy: pathbuilderProfToRank(profs.heavy),
        },
        skills,
      },
      coins: {
        pp: Math.max(0, Math.trunc(Number(money.pp ?? 0))),
        gp: Math.max(0, Math.trunc(Number(money.gp ?? 0))),
        sp: Math.max(0, Math.trunc(Number(money.sp ?? 0))),
        cp: Math.max(0, Math.trunc(Number(money.cp ?? 0))),
      },
    },
    items,
  );

  return { actor: preparePf2eActor(rawActor), warnings };
}

/** The biography of a Foundry character has the same shape; one that does not is left out. */
function importBiography(raw: unknown): CharacterBiography {
  const parsed = CharacterSystemSchema.safeParse({ details: { biography: raw ?? {} } });
  return parsed.success
    ? parsed.data.details.biography
    : CharacterSystemSchema.parse({}).details.biography;
}

const record = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};

const strings = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];

/**
 * What ties the items of a character together: ids, the entry an item was made from, what granted it,
 * the slot of a feat. The features of a class are among the items already.
 */
function withFoundryLinks(
  item: ItemDocument,
  raw: Record<string, unknown>,
  level: number,
): ItemDocument {
  const flags = record(raw.flags);
  const system = record(raw.system);
  const own = record(flags.pf2e ?? flags.system);
  const sourceId = record(raw._stats).compendiumSource ?? record(flags.core).sourceId;
  const location = typeof system.location === 'string' ? system.location : '';
  const taken = Number(record(system.level).taken);
  return {
    ...item,
    id: typeof raw._id === 'string' && raw._id ? raw._id : item.id,
    system: {
      ...item.system,
      ...(item.type === 'melee' && typeof own.linkedWeapon === 'string'
        ? { linkedWeapon: own.linkedWeapon }
        : {}),
      ...(item.type === 'feat' && location ? { location } : {}),
      ...(item.type === 'feat' && taken >= 1 && taken <= 20
        ? { levelTaken: Math.trunc(taken) }
        : {}),
    },
    flags: {
      ...item.flags,
      ...(typeof sourceId === 'string' ? { core: { sourceId } } : {}),
      pf2e: {
        ...own,
        ...(item.type === 'class' ? { featuresLevel: Math.max(1, level) } : {}),
      },
    },
  };
}

/**
 * Imports a Foundry VTT `pf2e` System Actor JSON export (all 7 PF2e actor types),
 * mapping nested Foundry structures (`details.level.value`, `abilities.*.mod`, `saves.*.rank`,
 * `skills.*.rank`, IWR, strikes, and embedded `items[].system.rules[]` Rule Elements!).
 */
export function importFoundryPf2eActor(
  rawInput: string | Record<string, unknown>,
): Pf2eImportResult {
  const warnings: string[] = [];
  const doc =
    typeof rawInput === 'string' ? (JSON.parse(rawInput) as Record<string, unknown>) : rawInput;

  const rawType = String(doc.type ?? 'npc');
  const actorType: Pf2eActorType = (PF2E_ACTOR_TYPES as readonly string[]).includes(rawType)
    ? (rawType as Pf2eActorType)
    : 'npc';
  if (actorType !== rawType) {
    warnings.push(`Unknown Foundry actor type "${rawType}", mapped to "npc".`);
  }

  const name = String(doc.name ?? 'Foundry PF2e Actor');
  const sys = (doc.system as Record<string, unknown> | undefined) ?? {};
  const details = (sys.details as Record<string, unknown> | undefined) ?? {};
  const rawAb = (sys.abilities as Record<string, { mod?: number } | number> | undefined) ?? {};
  const rawSaves =
    (sys.saves as Record<string, { value?: number; rank?: number }> | undefined) ?? {};
  const rawSkills =
    (sys.skills as Record<string, { base?: number; rank?: number; value?: number }> | undefined) ??
    {};

  const levelObj = details.level as { value?: number } | number | undefined;
  const level =
    typeof levelObj === 'number'
      ? Math.trunc(levelObj)
      : typeof levelObj?.value === 'number'
        ? Math.trunc(levelObj.value)
        : 1;

  const extractAb = (k: AttributeSlug): number => {
    const v = rawAb[k];
    if (typeof v === 'number') return Math.trunc(v);
    if (v && typeof v.mod === 'number') return Math.trunc(v.mod);
    return 0;
  };
  /** Stored only by a character whose modifiers were typed in; the boosts say the rest. */
  const isManual = Object.keys(rawAb).length > 0;
  const boosts = record(record(record(sys.build).attributes).boosts);
  const attributesOf = (raw: unknown): AttributeSlug[] =>
    strings(raw).filter((a): a is AttributeSlug =>
      (ATTRIBUTE_ABBREVIATIONS as readonly string[]).includes(a),
    );
  const abilities = {
    str: extractAb('str'),
    dex: extractAb('dex'),
    con: extractAb('con'),
    int: extractAb('int'),
    wis: extractAb('wis'),
    cha: extractAb('cha'),
  };

  let embeddedItems: ItemDocument[] = [];
  if (Array.isArray(doc.items)) {
    for (const rawIt of withHeldSpells(doc.items as Record<string, unknown>[])) {
      const itType = String(rawIt.type ?? 'equipment') as Pf2eItemType;
      const itName = String(rawIt.name ?? 'Item');
      const itSys = (rawIt.system as Record<string, unknown> | undefined) ?? {};
      const rules = Array.isArray(itSys.rules) ? itSys.rules : [];

      try {
        const mapped = mapFoundryActorItem(itType, itName, itSys);
        const item = createPf2eItem(mapped?.type ?? itType, itName, {
          ...(mapped?.system ?? itSys),
          rules: rules as Record<string, unknown>[],
        });
        embeddedItems.push(withFoundryLinks(item, rawIt, level));
      } catch {
        embeddedItems.push(
          createPf2eItem('equipment', itName, {
            description: String((itSys.description as { value?: string } | undefined)?.value ?? ''),
            rules: rules as Record<string, unknown>[],
          }),
        );
        warnings.push(`Item "${itName}" (${itType}) normalized as equipment.`);
      }
    }
    embeddedItems = withEmbeddedSpells(embeddedItems);
  }

  if (actorType === 'character') {
    const skills = {} as Record<SkillSlug, ProficiencyRank>;
    for (const slug of SKILL_SLUGS) {
      const r = rawSkills[slug]?.rank ?? 0;
      skills[slug] = Math.max(0, Math.min(4, Math.trunc(r))) as ProficiencyRank;
    }
    // The class says the rest; without one the character is at least trained
    const base = embeddedItems.some((it) => it.type === 'class') ? 0 : 1;
    const rankOf = (raw: { rank?: number } | undefined): ProficiencyRank =>
      Math.max(0, Math.min(4, Math.trunc(Number(raw?.rank ?? base)))) as ProficiencyRank;

    const actor = createPf2eActor(
      'character',
      name,
      {
        details: {
          level: Math.max(1, level),
          xp: { value: 0, max: 1000 },
          keyAttribute: String(
            (details.keyability as { value?: string } | undefined)?.value ?? 'str',
          ) as AttributeSlug,
          ancestryHp: 8,
          classHp: 8,
          languages: strings(record(details.languages).value),
          biography: importBiography(details.biography),
          deity: '',
        },
        abilities: isManual ? abilities : null,
        build: {
          attributes: {
            boosts: {
              1: attributesOf(boosts[1]),
              5: attributesOf(boosts[5]),
              10: attributesOf(boosts[10]),
              15: attributesOf(boosts[15]),
              20: attributesOf(boosts[20]),
            },
            apex: attributesOf([record(record(sys.build).attributes).apex])[0] ?? null,
          },
        },
        proficiencies: {
          perception: rankOf(sys.perception as { rank?: number } | undefined),
          classDC: base,
          saves: {
            fortitude: rankOf(rawSaves.fortitude),
            reflex: rankOf(rawSaves.reflex),
            will: rankOf(rawSaves.will),
          },
          attacks: { unarmed: base, simple: base, martial: base, advanced: 0 },
          defenses: { unarmored: base, light: base, medium: 0, heavy: 0 },
          skills,
        },
      },
      embeddedItems,
    );
    // The mythic tier the player has set
    const own = record(record(record(doc.flags).pf2e ?? record(doc.flags).system).featLimits);
    const tier = Number(own.mythic) || 0;
    if (tier > 0) actor.flags = { ...actor.flags, pf2e: { featLimits: { mythic: tier } } };
    return { actor: preparePf2eActor(actor), warnings };
  }

  if (actorType === 'npc') {
    const { rules } = sys;
    const actor = createPf2eActor(
      'npc',
      name,
      {
        ...npcSystem(sys, Array.isArray(doc.items) ? doc.items.map(record) : []),
        rules: Array.isArray(rules) ? (rules as Record<string, unknown>[]) : [],
      },
      embeddedItems,
      { gmNotes: String(details.privateNotes ?? '') },
    );
    const own = record(actor.system.details);
    delete own.privateNotes;
    own.publicNotes = String(details.publicNotes ?? '');
    return { actor: preparePf2eActor(actor), warnings };
  }

  if (actorType === 'hazard') {
    const { rules } = sys;
    const mapped = hazardSystem(sys);
    const mappedDetails = record(mapped.details);
    mappedDetails.description = String(details.description ?? '');
    const actor = createPf2eActor(
      'hazard',
      name,
      {
        ...mapped,
        details: mappedDetails,
        rules: Array.isArray(rules) ? (rules as Record<string, unknown>[]) : [],
      },
      embeddedItems,
    );
    return { actor: preparePf2eActor(actor), warnings };
  }

  if (actorType === 'familiar') {
    const { rules } = sys;
    const rawMaster = record(sys.master);
    const rawAbility = typeof rawMaster.ability === 'string' ? rawMaster.ability : null;
    const ability =
      rawAbility && (ATTRIBUTE_ABBREVIATIONS as readonly string[]).includes(rawAbility)
        ? (rawAbility as AttributeSlug)
        : null;
    const rawCreature = details.creature;
    const creature =
      typeof rawCreature === 'string' ? rawCreature : String(record(rawCreature).value ?? '');
    const hp = record(record(sys.attributes).hp);
    const actor = createPf2eActor(
      'familiar',
      name,
      {
        master: {
          id: typeof rawMaster.id === 'string' && rawMaster.id ? rawMaster.id : null,
          ability,
        },
        details: { creature },
        attributes: {
          hp: {
            value: Math.max(0, Math.trunc(Number(hp.value ?? 5) || 0)),
            temp: Math.max(0, Math.trunc(Number(hp.temp ?? 0) || 0)),
          },
        },
        rules: Array.isArray(rules) ? (rules as Record<string, unknown>[]) : [],
      },
      embeddedItems,
    );
    return { actor: preparePf2eActor(actor), warnings };
  }

  if (actorType === 'party') {
    const rawMembers = Array.isArray(details.members)
      ? (details.members as Record<string, unknown>[])
          .map((entry) => {
            const uuid = typeof entry === 'string' ? entry : String(record(entry).uuid ?? '');
            const id = uuid.includes('.') ? uuid.slice(uuid.lastIndexOf('.') + 1) : uuid;
            return id.trim();
          })
          .filter(Boolean)
      : Array.isArray(details.memberIds)
        ? (details.memberIds as unknown[]).map(String).filter(Boolean)
        : [];
    const description =
      typeof details.description === 'string'
        ? details.description
        : String(record(details.description).value ?? '');
    const rawCoins = record(sys.coins);
    const actor = createPf2eActor(
      'party',
      name,
      {
        details: {
          description,
          campaignName: String(details.campaignName ?? ''),
          memberIds: rawMembers,
          active: details.active !== false,
        },
        coins: {
          pp: Math.max(0, Math.trunc(Number(rawCoins.pp ?? 0) || 0)),
          gp: Math.max(0, Math.trunc(Number(rawCoins.gp ?? 0) || 0)),
          sp: Math.max(0, Math.trunc(Number(rawCoins.sp ?? 0) || 0)),
          cp: Math.max(0, Math.trunc(Number(rawCoins.cp ?? 0) || 0)),
        },
      },
      embeddedItems,
    );
    return { actor: preparePf2eActor(actor), warnings };
  }

  if (actorType === 'vehicle') {
    const { rules } = sys;
    const mapped = vehicleSystem(sys);
    const mappedDetails = record(mapped.details);
    const rawDesc = details.description;
    mappedDetails.description =
      typeof rawDesc === 'string' ? rawDesc : String(record(rawDesc).value ?? '');
    const actor = createPf2eActor(
      'vehicle',
      name,
      {
        ...mapped,
        details: mappedDetails,
        rules: Array.isArray(rules) ? (rules as Record<string, unknown>[]) : [],
      },
      embeddedItems,
    );
    return { actor: preparePf2eActor(actor), warnings };
  }

  // Fallback for loot
  const actor = createPf2eActor(actorType, name, sys as Record<string, unknown>, embeddedItems);
  return { actor: preparePf2eActor(actor), warnings };
}
