import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import { ATTRIBUTE_LABELS, SAVE_LABELS, SKILL_SLUGS, slugifyPf2e } from '../constants/index.js';
import { dcOfStatistic, getStatistic } from '../hud/stats.js';
import {
  calculateAutoHeightenedRank,
  isCantripSpell,
  isFocusSpell,
  loadSpell,
} from '../magic/spellData.js';
import {
  applyDotPathChange,
  interpolatePredicate,
  pickRollOptionSelection,
  rollOptionFlagKey,
  rollOptionFlagValue,
  rollOptionSuboptionList,
  rollOptionSuboptionValue,
  resolveRuleString,
  type RuleElementSynthetics,
  type RuleValueContext,
} from '../rules/elements/index.js';
import {
  buildRollOptions,
  evaluatePredicate,
  type RawPredicate,
} from '../rules/modifiers/index.js';
import { levelOf } from './context.js';

/**
 * What `@…` means in the formulas of a creature (`ActorPF2e#getRollData`, `ItemPF2e#getRollData`): the
 * paths are those of Foundry, because texts and macros are written for them. A creature that is not
 * there stays `null`: no other creature's or invented level is ever put in its place.
 */

type Raw = Record<string, unknown>;
const rec = (value: unknown): Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** Ability modifiers the creature has: `derived.abilities` may be numbers or `{ mod }`. */
function abilityModsOf(actor: ActorDocument): Record<string, number> {
  const derived = rec(actor.system.derived);
  const mods = rec(derived.abilities ?? actor.system.abilities);
  return Object.fromEntries(
    Object.keys(ATTRIBUTE_LABELS).map((slug) => {
      const value = mods[slug];
      const mod = typeof value === 'number' ? value : num(rec(value).mod);
      return [slug, mod ?? 0] as const;
    }),
  );
}

/** `flags.system.…` that rules set while the creature was prepared, over the stored flags. */
function flagsOf(actor: ActorDocument): Raw {
  const stored = {
    ...rec(rec(actor.flags).pf2e),
    ...rec(rec(actor.flags).system),
  };
  const flags: Raw = Object.keys(stored).length > 0 ? structuredClone(stored) : {};
  const synthetics = rec(actor.system.derived).synthetics as RuleElementSynthetics | undefined;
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
      ? {
          mod: stat.mod,
          value: stat.mod,
          totalModifier: stat.mod,
          rank: stat.rank ?? 0,
          dc: { value: dcOfStatistic(stat) },
        }
      : undefined;
  };
  const statistics = (slugs: readonly string[]): Raw =>
    Object.fromEntries(
      slugs.flatMap((slug) => [[slug, statistic(slug)] as const].filter(([, stat]) => stat)),
    );
  const dcOf = (slug: string): Raw | null => {
    const stat = getStatistic(actor, slug, 'en');
    return stat ? { value: dcOfStatistic(stat), rank: stat.rank ?? 0 } : null;
  };

  const abilityMods = abilityModsOf(actor);
  const attributes = rec(system.attributes);
  const hp = rec(attributes.hp);
  const [classDC, spellDC] = [dcOf('class-dc'), dcOf('spell-dc')];
  const level = levelOf(actor);
  const lores = (derived.loreSkills ?? []).map((lore) => lore.slug);
  const data: Raw = {
    ...system,
    derived: undefined,
    abilities: Object.fromEntries(
      Object.keys(ATTRIBUTE_LABELS).map((slug) => [slug, { mod: abilityMods[slug] ?? 0 }]),
    ),
    attributes: {
      ...attributes,
      hp: { ...hp, value: derived.currentHp ?? hp.value, max: derived.maxHp ?? hp.max },
      ac: { value: derived.ac?.totalModifier ?? attributes.ac },
      classDC,
      spellDC,
      // The better of the two
      classOrSpellDC: [classDC, spellDC]
        .filter((dc) => dc !== null)
        .sort((a, b) => Number(b.value) - Number(a.value))[0] ?? { value: 0, rank: 0 },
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
  const flags = flagsOf(actor);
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

function spellEntryOf(actor: ActorDocument | null, item: ItemDocument): ItemDocument | null {
  if (!actor) return null;
  const entryId = typeof item.system.entryId === 'string' ? item.system.entryId : '';
  if (!entryId) return null;
  return actor.items.find((it) => it.type === 'spellcastingEntry' && it.id === entryId) ?? null;
}

/**
 * The rank a spell has in the hands of this creature (`SpellPF2e#rank`): a heightened rank the spell
 * knows, the automatic rank of a cantrip or focus spell, else its base rank. Without a creature the
 * rank is the base one, as in PF2e.
 */
function spellRankForContext(item: ItemDocument, actor: ActorDocument | null): number | undefined {
  if (!actor) return undefined;
  if (isCantripSpell(item) || isFocusSpell(item)) {
    const fixed = num(rec(spellEntryOf(actor, item)?.system).autoHeightenRank);
    return fixed !== undefined && fixed >= 1
      ? Math.min(10, Math.trunc(fixed))
      : calculateAutoHeightenedRank(levelOf(actor));
  }
  const heightened = num(rec(item.system).heightenedRank);
  return heightened !== undefined && heightened >= 1
    ? Math.min(10, Math.trunc(heightened))
    : undefined;
}

function spellAttributeOf(actor: ActorDocument, item: ItemDocument): string {
  const attribute = rec(spellEntryOf(actor, item)?.system).attribute;
  return typeof attribute === 'string' && attribute in ATTRIBUTE_LABELS ? attribute : 'cha';
}

const asPredicate = (raw: unknown): RawPredicate =>
  Array.isArray(raw) ? (raw as RawPredicate) : [];

/**
 * Suboptions chosen on the item's `RollOption` rules, as `flags.rulesSelections`, following the
 * reference semantics: explicit valid selection, otherwise a valid stored one, otherwise the first
 * available suboption after predicates. Inactive rules only fill a missing flag with `null`.
 */
function itemRuleSelections(
  item: ItemDocument,
  actor: ActorDocument | null,
  actorContext: Raw | null,
): Raw {
  const system = rec(item.system);
  const rules = system.rules;
  const stored = {
    ...rec(rec(rec(item.flags).pf2e).rulesSelections),
    ...rec(rec(rec(item.flags).system).rulesSelections),
  };
  if (!Array.isArray(rules)) return { ...stored };
  const ruleList = rules.filter(
    (r): r is Raw => typeof r === 'object' && r !== null && !Array.isArray(r),
  );
  if (
    !ruleList.some(
      (r) =>
        r.key === 'RollOption' &&
        r.ignored !== true &&
        Boolean(r.toggleable) &&
        typeof r.option === 'string' &&
        r.option.length > 0,
    )
  ) {
    return { ...stored };
  }
  const result: Raw = { ...stored };
  const own = rec(system.level);
  const ownLevel = num(system.level) ?? num(own.value);
  const actorLevel = actor ? levelOf(actor) : (ownLevel ?? 0);
  const derived = actor ? rec(actor.system.derived) : {};
  const rollOptions = new Set<string>(
    Array.isArray(derived.rollOptions)
      ? derived.rollOptions.filter((o): o is string => typeof o === 'string')
      : actor
        ? buildRollOptions({
            self: {
              type: actor.type,
              level: levelOf(actor),
              traits: (Array.isArray(rec(rec(actor.system).traits).value)
                ? (rec(rec(actor.system).traits).value as unknown[])
                : []
              ).filter((t): t is string => typeof t === 'string'),
            },
          })
        : [],
  );
  const toggles = actor ? rec(rec(actor.system).rollOptionToggles) : {};
  const suboptionSelections = actor ? rec(rec(actor.system).suboptionSelections) : {};
  const actorFlags = actor ? flagsOf(actor) : {};
  const abilities = actor ? abilityModsOf(actor) : {};
  const grantsRaw = rec(rec(rec(item.flags).pf2e).itemGrants);
  const itemGrants =
    Object.keys(grantsRaw).length > 0
      ? (grantsRaw as Record<string, { readonly id: string }>)
      : undefined;
  const contextWith = (selections: Raw): RuleValueContext => ({
    actorLevel,
    itemLevel: ownLevel ?? actorLevel,
    itemId: item.id,
    itemName: item.name,
    itemDescription: typeof system.description === 'string' ? system.description : undefined,
    abilities,
    selections,
    itemGrants,
    actorFlags,
    extraData: actorContext ? { actor: actorContext } : undefined,
  });
  const passes = (predicate: unknown, ctx: RuleValueContext): boolean =>
    evaluatePredicate(interpolatePredicate(asPredicate(predicate), ctx), rollOptions);
  const optionOf = (rule: Raw, ctx: RuleValueContext): string => {
    if (rule.key !== 'RollOption' || typeof rule.option !== 'string' || !rule.option) return '';
    return resolveRuleString(rule.option, ctx, '');
  };
  const domainOf = (rule: Raw, ctx: RuleValueContext): string =>
    resolveRuleString(rule.domain ?? 'all', ctx, 'all');
  const availableOf = (rule: Raw, ctx: RuleValueContext): string[] =>
    rollOptionSuboptionList(rule)
      .filter((suboption) => passes(suboption.predicate, ctx))
      .map(rollOptionSuboptionValue);
  const isActive = (rule: Raw, option: string, ctx: RuleValueContext): boolean => {
    const toggleable = Boolean(rule.toggleable);
    const alwaysActive = toggleable && rule.alwaysActive === true;
    const disabledIf = interpolatePredicate(asPredicate(rule.disabledIf), ctx);
    const enabled = disabledIf.length === 0 || !evaluatePredicate(disabledIf, rollOptions);
    return Boolean(
      alwaysActive ||
      (!toggleable
        ? rule.value !== false
        : !enabled && typeof rule.disabledValue === 'boolean'
          ? rule.disabledValue
          : (toggles[option] ?? rule.value === true)),
    );
  };
  const recordInactive = (flagKey: string): void => {
    if (
      !Object.prototype.hasOwnProperty.call(result, flagKey) ||
      result[flagKey] === null ||
      result[flagKey] === undefined
    ) {
      result[flagKey] = null;
    }
  };

  for (const raw of ruleList) {
    if (raw.key !== 'RollOption' || raw.ignored === true || !raw.toggleable) continue;
    const ctx = contextWith(result);
    const option = optionOf(raw, ctx);
    if (!option) continue;
    const domain = domainOf(raw, ctx);
    const flagKey = rollOptionFlagKey(option);
    const rulePasses = passes(raw.predicate, ctx);
    const rawSuboptions = rollOptionSuboptionList(raw);
    const rawValues = rawSuboptions.map(rollOptionSuboptionValue);
    if (!rulePasses) {
      let initial = typeof raw.selection === 'string' ? raw.selection : undefined;
      if (rawSuboptions.length > 0 && (initial === undefined || !rawValues.includes(initial))) {
        initial = rawValues[0];
      }
      if (initial) recordInactive(flagKey);
      continue;
    }
    const ownAvailable = availableOf(raw, ctx);
    if (rawSuboptions.length > 0 && ownAvailable.length === 0) continue;
    const family: Raw[] = [];
    if (raw.mergeable === true) {
      for (const candidate of ruleList) {
        if (
          candidate.ignored === true ||
          candidate.key !== 'RollOption' ||
          candidate.mergeable !== true ||
          !candidate.toggleable
        ) {
          continue;
        }
        const candidateCtx = contextWith(result);
        if (optionOf(candidate, candidateCtx) !== option) continue;
        if (domainOf(candidate, candidateCtx) !== domain) continue;
        if (candidate !== raw && !passes(candidate.predicate, candidateCtx)) continue;
        family.push(candidate);
      }
    } else {
      family.push(raw);
    }
    const merged: string[] = [];
    const seen = new Set<string>();
    for (const member of family) {
      const memberCtx = contextWith(result);
      const values = member === raw ? ownAvailable : availableOf(member, memberCtx);
      for (const value of values) {
        if (seen.has(value)) continue;
        seen.add(value);
        merged.push(value);
      }
    }
    if (merged.length === 0 && rawSuboptions.length > 0) continue;
    const selected = pickRollOptionSelection({
      available: merged,
      externalSelection: suboptionSelections[option],
      ruleSelections: family.map((member) => member.selection),
      storedSelection: result[flagKey],
    });
    if (isActive(raw, option, ctx)) {
      if (selected) result[flagKey] = rollOptionFlagValue(selected);
    } else if (selected) {
      recordInactive(flagKey);
    }
  }
  return result;
}

function itemData(
  item: ItemDocument,
  actor: ActorDocument | null,
  rank: number | undefined,
  actorContext: Raw | null,
): Raw {
  const { system } = item;
  const own = rec(system.level);
  const ownLevel = num(system.level) ?? num(own.value);
  const storedFlags = {
    ...rec(rec(item.flags).pf2e),
    ...rec(rec(item.flags).system),
  };
  const selections = itemRuleSelections(item, actor, actorContext);
  const flags = {
    ...storedFlags,
    ...(Object.keys(selections).length > 0 ? { rulesSelections: selections } : {}),
  };
  const data: Raw = {
    name: item.name,
    slug: slugOfItem(item),
    ...(ownLevel !== undefined ? { level: ownLevel } : {}),
    timesTaken:
      actor?.items.filter((it) => it.type === item.type && slugOfItem(it) === slugOfItem(item))
        .length ?? 1,
    badge: { value: num(rec(system.badge).value) ?? 0 },
    flags: { system: flags, pf2e: flags },
    system: {
      ...system,
      ...(ownLevel !== undefined ? { level: { value: ownLevel } } : {}),
    },
  };
  if (item.type !== 'spell') return data;
  const wanted = rank ?? spellRankForContext(item, actor);
  const { castRank, baseRank } = loadSpell(item, {
    rank: wanted,
    actorLevel: actor ? levelOf(actor) : 1,
  });
  return { ...data, level: castRank, rank: castRank, baseRank };
}

/** Root values a spell's roll data has (`SpellPF2e#getRollData`): `mod`, `castRank`, `heighten`. */
function spellRollRoot(
  actor: ActorDocument | null,
  item: ItemDocument | null,
  own: Raw | null,
): Raw {
  if (!item || item.type !== 'spell' || !own) return {};
  const castRank = num(own.rank) ?? num(own.level);
  const baseRank = num(own.baseRank) ?? castRank;
  const root: Raw = {};
  if (castRank !== undefined) root.castRank = castRank;
  if (castRank !== undefined && baseRank !== undefined)
    root.heighten = Math.max(0, castRank - baseRank);
  if (actor && (actor.type === 'character' || actor.type === 'npc')) {
    const mod = abilityModsOf(actor)[spellAttributeOf(actor, item)];
    if (mod !== undefined) root.mod = mod;
  }
  return root;
}

/** Name of an item in roll options. */
export const slugOfItem = (item: ItemDocument): string =>
  typeof item.system.slug === 'string' && item.system.slug
    ? item.system.slug
    : slugifyPf2e(item.name);

const ALIASES: Readonly<Record<string, string>> = {
  weapon: 'weapon',
  melee: 'weapon',
  spell: 'spell',
};

/** `rank`: the one a spell is cast at. */
export function rollDataOf(
  actor: ActorDocument | null,
  item: ItemDocument | null = null,
  rank?: number,
): Raw {
  const data = actor ? actorData(actor) : null;
  const own = item ? itemData(item, actor, rank, data) : null;
  return {
    ...(data ? rec(data.system) : {}),
    actor: data,
    ...(own ? { item: own, [ALIASES[item!.type] ?? 'item']: own } : {}),
    ...spellRollRoot(actor, item, own),
  };
}
