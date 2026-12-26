import type { ActorDocument, ItemDocument } from '@delve/shared';
import type {
  DelveActorMapper,
  DelveActorMappingContext,
  DelveCharacterArticle,
  DelveMappedActor,
} from '@delve/sdk';
import {
  ACTION_TYPES,
  DAMAGE_CATEGORIES,
  DAMAGE_TYPES,
  MAGIC_TRADITIONS,
  SPELLCASTING_TYPES,
} from '../constants/combat.js';
import { CREATURE_SIZES, RARITIES } from '../constants/attributes.js';
import { NpcSystemSchema } from '../schemas/actors.js';
import { createPf2eItem } from '../schemas/items.js';

/**
 * Delve Platform ↔ PF2e actors (Phase 13). Registered through `GameSystemContext.registerDelveActorMapper`
 * so `@delve/delve-sync` never imports this package.
 *
 * - Delve NPC Studio statblocks (`worlds/{wid}/pf2eNpcs`, Foundry pf2e 6.x model) → fully prepared `npc`
 *   actors: statistics, IWR, senses, speeds, strikes (`melee`), abilities (`action`), spellcasting
 *   entries, equipment and lores.
 * - The core statblock numbers flow back to Delve when the GM edits them in the VTT.
 * - Plain Delve `character` articles become PF2e `npc` actors with the article as public notes.
 */
type Raw = Record<string, unknown>;

const obj = (v: unknown): Raw =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, def = ''): string => (typeof v === 'string' ? v : def);
const int = (v: unknown, def: number, min = -Infinity, max = Infinity): number => {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.round(n)));
};
const oneOf = <T extends string>(v: unknown, list: readonly T[], def: T): T =>
  list.includes(v as T) ? (v as T) : def;
const strList = (v: unknown): string[] =>
  arr(v).filter((x): x is string => typeof x === 'string' && x.length > 0);

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
const SAVES = ['fortitude', 'reflex', 'will'] as const;
const OTHER_SPEEDS = ['fly', 'swim', 'climb', 'burrow'] as const;

/** Statblock fields edited on both sides, keyed by their Delve field path. */
export function projectPf2eNpcRecord(record: Readonly<Raw>): Record<string, unknown> {
  const attrs = obj(record.attributes);
  const saves = obj(record.saves);
  const out: Record<string, unknown> = {
    name: str(record.name, 'NPC').trim() || 'NPC',
    level: int(record.level, 1, -1, 30),
    blurb: str(record.blurb),
    size: oneOf(record.size, CREATURE_SIZES, 'med'),
    rarity: oneOf(record.rarity, RARITIES, 'common'),
    traits: strList(record.traits),
    'ac.value': int(obj(record.ac).value, 15, 1),
    'hp.max': int(obj(record.hp).max, 20, 1),
    'perception.mod': int(obj(record.perception).mod, 5),
    'speed.value': int(obj(record.speed).value, 25, 0),
  };
  for (const a of ABILITIES) out[`attributes.${a}`] = int(attrs[a], 0, -10, 20);
  for (const sv of SAVES) out[`saves.${sv}.value`] = int(obj(saves[sv]).value, 5);
  return out;
}

export function pf2eNpcPatchFromActor(actor: ActorDocument): Record<string, unknown> {
  const sys = actor.system as Raw;
  const details = obj(sys.details);
  const traits = obj(sys.traits);
  const attributes = obj(sys.attributes);
  const abilities = obj(sys.abilities);
  const saves = obj(attributes.saves);
  const out: Record<string, unknown> = {
    name: actor.name.trim() || 'NPC',
    level: int(details.level, 1, -1, 30),
    blurb: str(details.blurb),
    size: oneOf(traits.size, CREATURE_SIZES, 'med'),
    rarity: oneOf(traits.rarity, RARITIES, 'common'),
    traits: strList(traits.value),
    'ac.value': int(attributes.ac, 15, 1),
    'hp.max': int(obj(attributes.hp).max, 20, 1),
    'perception.mod': int(attributes.perception, 5),
    'speed.value': int(obj(attributes.speed).land, 25, 0),
  };
  for (const a of ABILITIES) out[`attributes.${a}`] = int(abilities[a], 0, -10, 20);
  for (const sv of SAVES) out[`saves.${sv}.value`] = int(saves[sv], 5);
  return out;
}

function details(v: unknown): string {
  return str(obj(v).details);
}

function damageType(v: unknown): (typeof DAMAGE_TYPES)[number] {
  const t = str(v).toLowerCase();
  if (t === 'positive') return 'vitality';
  if (t === 'negative') return 'void';
  return oneOf(t, DAMAGE_TYPES, 'untyped');
}

const slugify = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

const delveItemFlags = (recordId: string, kind: string, sourceId: string) => ({
  delve: { npcId: recordId, kind, sourceId },
});

/** Items created from the Delve statblock (strikes, abilities, spellcasting, equipment). */
function npcItems(record: Readonly<Raw>, recordId: string): ItemDocument[] {
  const items: ItemDocument[] = [];
  const id = (kind: string, sourceId: string): string =>
    `dlv${kind}${sourceId}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);

  for (const raw of arr(record.strikes)) {
    const s = obj(raw);
    const sid = str(s.id) || slugify(str(s.name));
    const item = createPf2eItem(
      'melee',
      str(s.name, 'Удар') || 'Удар',
      {
        weaponType: s.type === 'ranged' ? 'ranged' : 'melee',
        bonus: int(s.bonus, 0),
        damageRolls: arr(s.damageRolls)
          .map((d) => obj(d))
          .filter((d) => str(d.damage))
          .map((d) => ({
            damage: str(d.damage),
            damageType: damageType(d.damageType),
            category: DAMAGE_CATEGORIES.find((c) => c === d.category) ?? null,
          })),
        attackEffects: strList(s.attackEffects),
        traits: { value: strList(s.traits), rarity: 'common' },
        description: str(s.description),
      } as never,
      { id: id('s', sid) },
    );
    items.push({ ...item, flags: { ...item.flags, ...delveItemFlags(recordId, 'strike', sid) } });
  }

  for (const raw of arr(record.abilities)) {
    const a = obj(raw);
    const aid = str(a.id) || slugify(str(a.name));
    const actions = a.actions === 1 || a.actions === 2 || a.actions === 3 ? a.actions : null;
    const actionType = oneOf(a.actionType, ACTION_TYPES, 'passive');
    const rules = arr(a.rules).filter(
      (r) => r && typeof r === 'object' && !Array.isArray(r),
    ) as Raw[];
    const item = createPf2eItem(
      'action',
      str(a.name, 'Способность') || 'Способность',
      {
        actionType,
        actions: actionType === 'action' ? (actions ?? 1) : null,
        category: oneOf(
          a.category,
          ['interaction', 'defensive', 'offensive'] as const,
          'offensive',
        ),
        description: str(a.description),
        traits: { value: strList(a.traits), rarity: 'common' },
        rules,
        ...(str(a.slug) ? { slug: str(a.slug) } : {}),
      } as never,
      { id: id('a', aid) },
    );
    items.push({ ...item, flags: { ...item.flags, ...delveItemFlags(recordId, 'ability', aid) } });
  }

  for (const raw of arr(record.lores)) {
    const l = obj(raw);
    const name = str(l.name);
    if (!name) continue;
    const lid = str(l.id) || slugify(name);
    const item = createPf2eItem('lore', name, { mod: int(l.mod, 0) }, { id: id('l', lid) });
    items.push({ ...item, flags: { ...item.flags, ...delveItemFlags(recordId, 'lore', lid) } });
  }

  for (const raw of arr(record.spellcasting)) {
    const c = obj(raw);
    const cid = str(c.id) || slugify(str(c.name));
    const slots: Record<string, { value: number; max: number; preparedIds: string[] }> = {};
    for (const [rank, max] of Object.entries(obj(c.slots))) {
      const m = int(max, 0, 0);
      if (m > 0) slots[`slot${rank}`] = { value: m, max: m, preparedIds: [] };
    }
    const spells = arr(c.spells).map((x) => obj(x));
    const byRank = new Map<number, string[]>();
    for (const sp of spells) {
      const rank = int(sp.rank, 0, 0, 10);
      const uses = typeof sp.uses === 'number' && sp.uses > 0 ? ` (×${sp.uses})` : '';
      byRank.set(rank, [...(byRank.get(rank) ?? []), `${str(sp.name)}${uses}`]);
    }
    const listing = [...byRank.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(
        ([rank, names]) =>
          `<p><strong>${rank === 0 ? 'Чары' : `Ранг ${rank}`}:</strong> ${names.join(', ')}</p>`,
      )
      .join('');
    const castingType = str(c.castingType);
    const item = createPf2eItem(
      'spellcastingEntry',
      str(c.name, 'Заклинания') || 'Заклинания',
      {
        tradition: oneOf(c.tradition, MAGIC_TRADITIONS, 'arcane'),
        preparedType: oneOf(castingType, SPELLCASTING_TYPES, 'innate'),
        slots,
        description: `<p>КС ${int(c.dc, 0)}, атака +${int(c.attack, 0)}</p>${listing}`,
      } as never,
      { id: id('c', cid) },
    );
    items.push({
      ...item,
      flags: {
        ...item.flags,
        ...delveItemFlags(recordId, 'spellcasting', cid),
        delveSpells: {
          dc: int(c.dc, 0),
          attack: int(c.attack, 0),
          spells: spells.map((sp) => ({
            name: str(sp.name),
            rank: int(sp.rank, 0, 0, 10),
            uuid: str(sp.compendiumUuid) || null,
          })),
        },
      },
    });
  }

  const EQUIP = ['weapon', 'armor', 'shield', 'equipment', 'consumable', 'treasure'] as const;
  for (const raw of arr(record.equipment)) {
    const e = obj(raw);
    const eid = str(e.id) || slugify(str(e.name));
    const type = oneOf(e.itemType, EQUIP, 'equipment');
    const item = createPf2eItem(
      type,
      str(e.name, 'Предмет') || 'Предмет',
      { quantity: int(e.quantity, 1, 0), description: str(e.notes) } as never,
      {
        id: id('e', eid),
      },
    );
    items.push({
      ...item,
      flags: { ...item.flags, ...delveItemFlags(recordId, 'equipment', eid) },
    });
  }
  return items;
}

function isDelveItem(item: ItemDocument): boolean {
  return Boolean((item.flags.delve as Raw | undefined)?.npcId);
}

export function mapPf2eNpcRecord(
  record: Readonly<Raw>,
  ctx: DelveActorMappingContext,
): DelveMappedActor {
  const p = projectPf2eNpcRecord(record);
  const recordId = str(record.id);
  const perception = obj(record.perception);
  const saves = obj(record.saves);
  const speed = obj(record.speed);
  const languages = obj(record.languages);
  const existing = ctx.existingActor && ctx.existingActor.type === 'npc' ? ctx.existingActor : null;
  const prevSys = (existing?.system ?? {}) as Raw;
  const prevHp = obj(obj(prevSys.attributes).hp);

  const skills: Record<string, { base: number; note: string }> = {};
  for (const [slug, v] of Object.entries(obj(record.skills))) {
    skills[slug] = { base: int(obj(v).base, 0), note: str(obj(v).note) };
  }
  const speeds: Record<string, number> = { fly: 0, swim: 0, climb: 0, burrow: 0 };
  for (const raw of arr(speed.other)) {
    const o = obj(raw);
    const t = oneOf(o.type, OTHER_SPEEDS, 'fly');
    speeds[t] = int(o.value, 0, 0);
  }
  const firstCaster = obj(arr(record.spellcasting)[0]);
  const hpMax = p['hp.max'] as number;
  const sys = NpcSystemSchema.parse({
    details: {
      level: p.level,
      blurb: p.blurb,
      publicNotes: str(record.publicNotes),
      languages: strList(languages.values),
      languageDetails: str(languages.details),
      source: 'Delve NPC Studio',
    },
    abilities: Object.fromEntries(ABILITIES.map((a) => [a, p[`attributes.${a}`]])),
    traits: { value: p.traits, rarity: p.rarity, size: p.size },
    attributes: {
      ac: p['ac.value'],
      acDetails: details(record.ac),
      hp: {
        max: hpMax,
        value: existing ? Math.min(hpMax, int(prevHp.value, hpMax, 0)) : hpMax,
        temp: existing ? int(prevHp.temp, 0, 0) : 0,
        details: details(record.hp),
      },
      perception: p['perception.mod'],
      perceptionDetails: str(perception.details),
      saves: {
        fortitude: p['saves.fortitude.value'],
        reflex: p['saves.reflex.value'],
        will: p['saves.will.value'],
        details: str(saves.allSaves),
      },
      speed: { land: p['speed.value'], ...speeds, notes: str(speed.details) },
      spellDC: arr(record.spellcasting).length ? int(firstCaster.dc, 0) : null,
      spellAttack: arr(record.spellcasting).length ? int(firstCaster.attack, 0) : null,
      iwr: {
        immunities: arr(record.immunities)
          .map((x) => obj(x))
          .filter((x) => str(x.type))
          .map((x) => ({ type: str(x.type), exceptions: strList(x.exceptions) })),
        weaknesses: arr(record.weaknesses)
          .map((x) => obj(x))
          .filter((x) => str(x.type))
          .map((x) => ({
            type: str(x.type),
            value: int(x.value, 0, 0),
            exceptions: strList(x.exceptions),
          })),
        resistances: arr(record.resistances)
          .map((x) => obj(x))
          .filter((x) => str(x.type))
          .map((x) => ({
            type: str(x.type),
            value: int(x.value, 0, 0),
            exceptions: strList(x.exceptions),
            doubleVs: strList(x.doubleVs),
          })),
      },
    },
    skills,
    senses: arr(perception.senses)
      .map((x) => obj(x))
      .filter((x) => str(x.type))
      .map((x) => ({
        type: str(x.type),
        acuity: oneOf(x.acuity, ['precise', 'imprecise', 'vague'] as const, 'precise'),
        range: typeof x.range === 'number' && x.range > 0 ? x.range : null,
      })),
    // Runtime state survives a re-import: conditions, toggles, coins and GM-added modifiers.
    ...(existing
      ? {
          coins: prevSys.coins,
          conditions: prevSys.conditions,
          rollOptionToggles: prevSys.rollOptionToggles,
          customModifiers: prevSys.customModifiers,
          rules: prevSys.rules,
        }
      : {}),
  }) as Record<string, unknown>;
  const items = [
    ...(existing?.items.filter((i) => !isDelveItem(i)) ?? []),
    ...npcItems(record, recordId),
  ];
  const portrait = ctx.resolveImage(str(record.portraitImageId) || null);
  const token = ctx.resolveImage(str(record.tokenImageId) || null);
  return {
    type: 'npc',
    name: p.name as string,
    system: sys,
    items,
    gmNotes: str(record.privateNotes),
    ...(portrait ? { img: portrait } : {}),
    ...(token ? { tokenImg: token } : {}),
  };
}

export function mapPf2eCharacterArticle(article: DelveCharacterArticle): DelveMappedActor {
  const level = int(article.fields.level, 1, -1, 30);
  const sys = NpcSystemSchema.parse({
    details: {
      level,
      blurb: article.excerpt.slice(0, 280),
      publicNotes: article.readableHtml,
      source: 'Delve',
    },
  }) as Record<string, unknown>;
  return { type: 'npc', system: sys };
}

export const PF2E_DELVE_ACTOR_MAPPER: DelveActorMapper = {
  systemId: 'delve.system.pf2e', // = PF2E_SYSTEM_ID (kept literal: the plugin module imports this one)
  mapCharacterArticle: (article) => mapPf2eCharacterArticle(article),
  mapNpcRecord: (record, ctx) => mapPf2eNpcRecord(record, ctx),
  projectNpcRecord: (record) => projectPf2eNpcRecord(record),
  npcRecordPatchFromActor: (actor) => pf2eNpcPatchFromActor(actor),
  articleHtmlPath: (type) =>
    type === 'character'
      ? 'system.details.biography.backstory'
      : type === 'npc'
        ? 'system.details.publicNotes'
        : null,
};
