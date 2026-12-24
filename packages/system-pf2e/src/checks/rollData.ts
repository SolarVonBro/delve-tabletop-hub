import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import { ATTRIBUTE_LABELS, SAVE_LABELS, SKILL_SLUGS, slugifyPf2e } from '../constants/index.js';
import { dcOfStatistic, getStatistic } from '../hud/stats.js';
import { loadSpell } from '../magic/spellData.js';
import { applyDotPathChange, type RuleElementSynthetics } from '../rules/elements/index.js';
import { levelOf } from './context.js';

/**
 * What `@…` means in the formulas of a creature (`ActorPF2e#getRollData`, `ItemPF2e#getRollData`): the
 * paths are those of Foundry, because texts and macros are written for them.
 */

type Raw = Record<string, unknown>;
const rec = (value: unknown): Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** `flags.system.…` that rules set while the creature was prepared. */
function flagsOf(synthetics: RuleElementSynthetics | undefined): Raw {
  const flags: Raw = {};
  for (const { path, mode, value } of synthetics?.activeEffectLikes ?? []) {
    const flag = /^flags\.(?:system|pf2e)\.(.+)$/.exec(path)?.[1];
    if (flag) applyDotPathChange(flags, flag, mode, value);
  }
  return flags;
}

function actorData(actor: ActorDocument): Raw {
  const { system } = actor;
  const derived = rec(system.derived) as Partial<CharacterDerivedData & NpcDerivedData>;
  const statistic = (slug: string): Raw | undefined => {
    const stat = getStatistic(actor, slug, 'en');
    return stat
      ? { mod: stat.mod, value: stat.mod, totalModifier: stat.mod, rank: stat.rank ?? 0, dc: { value: dcOfStatistic(stat) } }
      : undefined;
  };
  const statistics = (slugs: readonly string[]): Raw =>
    Object.fromEntries(slugs.flatMap((slug) => [[slug, statistic(slug)] as const].filter(([, stat]) => stat)));
  const dcOf = (slug: string): Raw | null => {
    const stat = getStatistic(actor, slug, 'en');
    return stat ? { value: dcOfStatistic(stat), rank: stat.rank ?? 0 } : null;
  };

  const mods = rec(derived.abilities ?? system.abilities);
  const attributes = rec(system.attributes);
  const hp = rec(attributes.hp);
  const [classDC, spellDC] = [dcOf('class-dc'), dcOf('spell-dc')];
  const level = levelOf(actor);
  const lores = (derived.loreSkills ?? []).map((lore) => lore.slug);
  const data: Raw = {
    ...system,
    derived: undefined,
    abilities: Object.fromEntries(Object.keys(ATTRIBUTE_LABELS).map((slug) => [slug, { mod: num(mods[slug]) ?? 0 }])),
    attributes: {
      ...attributes,
      hp: { ...hp, value: derived.currentHp ?? hp.value, max: derived.maxHp ?? hp.max },
      ac: { value: derived.ac?.totalModifier ?? attributes.ac },
      classDC,
      spellDC,
      // The better of the two
      classOrSpellDC:
        [classDC, spellDC].filter((dc) => dc !== null).sort((a, b) => Number(b.value) - Number(a.value))[0] ??
        { value: 0, rank: 0 },
    },
    details: { ...rec(system.details), level: { value: level } },
    movement: {
      speeds: Object.fromEntries(
        Object.entries(derived.speeds ?? {}).map(([type, value]) => [type, { value }]),
      ),
    },
    perception: statistic('perception'),
    saves: statistics(Object.keys(SAVE_LABELS)),
    skills: statistics([...SKILL_SLUGS, ...lores]),
  };
  const flags = flagsOf(derived.synthetics);
  const conditions = Object.fromEntries(
    Object.entries(rec(system.conditions)).map(([slug, value]) => [
      slug,
      { value: num(value) ?? 1, badge: { value: num(value) ?? 1 } },
    ]),
  );
  return {
    ...data,
    name: actor.name,
    level,
    conditions,
    hitPoints: (data.attributes as Raw).hp,
    flags: { system: flags, pf2e: flags },
    system: data,
  };
}

function itemData(item: ItemDocument, actor: ActorDocument | null, rank: number | undefined): Raw {
  const { system } = item;
  const own = rec(system.level);
  const level = num(system.level) ?? num(own.value) ?? 0;
  const flags = rec(rec(item.flags).pf2e);
  const data: Raw = {
    name: item.name,
    slug: slugOfItem(item),
    level,
    timesTaken: actor?.items.filter((it) => it.type === item.type && slugOfItem(it) === slugOfItem(item)).length ?? 1,
    badge: { value: num(rec(system.badge).value) ?? 0 },
    flags: { system: flags, pf2e: flags },
    system: { ...system, level: { value: level } },
  };
  if (item.type !== 'spell') return data;
  const { castRank, baseRank } = loadSpell(item, { rank, actorLevel: actor ? levelOf(actor) : 1 });
  return { ...data, level: castRank, rank: castRank, baseRank };
}

/** Name of an item in roll options. */
export const slugOfItem = (item: ItemDocument): string =>
  typeof item.system.slug === 'string' && item.system.slug ? item.system.slug : slugifyPf2e(item.name);

const ALIASES: Readonly<Record<string, string>> = { weapon: 'weapon', melee: 'weapon', spell: 'spell' };

/** `rank`: the one a spell is cast at. */
export function rollDataOf(
  actor: ActorDocument | null,
  item: ItemDocument | null = null,
  rank?: number,
): Raw {
  const own = item ? itemData(item, actor, rank) : null;
  // Without a creature the numbers are those of the lowest level the item is for
  const data = actor ? actorData(actor) : { level: Math.max(1, num(own?.level) ?? 1) };
  return { ...(actor ? rec(data.system) : {}), actor: data, ...(own ? { item: own, [ALIASES[item!.type] ?? 'item']: own } : {}) };
}
