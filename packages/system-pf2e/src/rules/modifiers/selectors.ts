import {
  SAVE_ATTRIBUTE_MAP,
  SKILL_DEFINITIONS,
  isCoreSkillSlug,
  type AttributeSlug,
  type SaveType,
  type SpeedType,
} from '../../constants/index.js';

/**
 * PF2e Selector Hierarchy:
 * Maps specific statistic/roll selectors to their complete ordered chain of parent domains
 * so modifiers targeting broad domains (e.g. `all`, `d20`, `check`, `saving-throw`, `skill-check`,
 * `dex-based`, `attack-roll`, `damage`) automatically apply alongside targeted selectors
 * (e.g. `fortitude`, `athletics`, `{itemId}-attack`).
 */

export const CORE_SELECTORS = [
  'all',
  'd20',
  'check',
  'dc',
  'attack-roll',
  'attack',
  'strike-attack-roll',
  'spell-attack-roll',
  'impulse-attack-roll',
  'damage',
  'strike-damage',
  'spell-damage',
  'impulse-damage',
  'saving-throw',
  'fortitude',
  'reflex',
  'will',
  'skill-check',
  'lore-skill-check',
  'lore',
  'perception',
  'initiative',
  'ac',
  'class-dc',
  'spell-dc',
  'flat-check',
  'counteract',
  'hp',
  'speed',
  'land-speed',
  'fly-speed',
  'swim-speed',
  'climb-speed',
  'burrow-speed',
  'bulk-encumbered',
  'bulk-max',
  'invested-max',
  'str-based',
  'dex-based',
  'con-based',
  'int-based',
  'wis-based',
  'cha-based',
] as const;

export type CoreSelector = (typeof CORE_SELECTORS)[number];

/** Direct parent links in the PF2e selector DAG.
 * Note: In PF2e Remaster, `all` represents all checks and DCs (d20 checks, AC, saves, skills, attacks, DCs).
 * Non-check/DC statistics (`damage`, `hp`, `speed`, `bulk-*`, `invested-max`) are distinct roots so
 * status penalties to `all` checks & DCs (e.g. Frightened, Sickened) never corrupt HP, Speed, Bulk, or Damage.
 */
const SELECTOR_PARENTS: Record<string, readonly string[]> = {
  all: [],
  d20: ['all'],
  check: ['d20', 'all'],
  dc: ['all'],

  // Attacks
  attack: ['check'],
  'attack-roll': ['attack', 'check'],
  'strike-attack-roll': ['attack-roll'],
  'spell-attack-roll': ['attack-roll'],
  'impulse-attack-roll': ['attack-roll'],

  // Damage (separate root from `all` checks & DCs)
  damage: [],
  'strike-damage': ['damage'],
  'spell-damage': ['damage'],
  'impulse-damage': ['damage'],

  // Saves
  'saving-throw': ['check'],
  fortitude: ['saving-throw', 'con-based'],
  reflex: ['saving-throw', 'dex-based'],
  will: ['saving-throw', 'wis-based'],

  // Skills & Lore
  'skill-check': ['check'],
  'lore-skill-check': ['skill-check', 'int-based'],
  lore: ['lore-skill-check'],

  // Perception, Initiative, AC, DCs, Counteract, Flat Check
  perception: ['check', 'wis-based'],
  initiative: ['check'],
  ac: ['dc', 'dex-based', 'all'],
  'class-dc': ['dc'],
  'spell-dc': ['dc'],
  'flat-check': ['d20'],
  counteract: ['check'],

  // Vitals, Speed, Inventory limits (separate roots from `all` checks & DCs)
  hp: [],
  speed: [],
  'all-speeds': [],
  'land-speed': ['all-speeds', 'speed'],
  'fly-speed': ['all-speeds', 'speed'],
  'swim-speed': ['all-speeds', 'speed'],
  'climb-speed': ['all-speeds', 'speed'],
  'burrow-speed': ['all-speeds', 'speed'],
  'bulk-encumbered': [],
  'bulk-max': [],
  'invested-max': [],

  // Attribute-based groupings
  'str-based': ['all'],
  'dex-based': ['all'],
  'con-based': ['all'],
  'int-based': ['all'],
  'wis-based': ['all'],
  'cha-based': ['all'],
};

export interface SelectorExpansionOptions {
  /** Additional parent domains (e.g. initiative's underlying skill/perception, or `{itemId}-attack`). */
  extraDomains?: readonly string[];
  /** Override attribute-based domain (e.g. Finesse weapon using `dex` instead of `str`). */
  attribute?: AttributeSlug;
}

/**
 * Expands a selector into its deduplicated, ordered domain hierarchy (most specific -> `all`).
 */
export function expandSelector(selector: string, options: SelectorExpansionOptions = {}): string[] {
  const visited = new Set<string>();
  const queue: string[] = [];

  const enqueue = (domain: string): void => {
    const clean = domain.trim();
    if (!clean || visited.has(clean)) return;
    visited.add(clean);
    queue.push(clean);
  };

  enqueue(selector);

  if (options.extraDomains) {
    for (const d of options.extraDomains) enqueue(d);
  }

  if (options.attribute) {
    enqueue(`${options.attribute}-based`);
  }

  let cursor = 0;
  while (cursor < queue.length) {
    const current = queue[cursor++]!;

    // 1. Static parent graph
    const parents = SELECTOR_PARENTS[current];
    if (parents) {
      for (const p of parents) enqueue(p);
      continue;
    }

    // 2. Core 16 skills -> skill-check + <attribute>-based
    if (isCoreSkillSlug(current)) {
      const def = SKILL_DEFINITIONS[current];
      enqueue('skill-check');
      if (!options.attribute) {
        enqueue(`${def.attribute}-based`);
      }
      continue;
    }

    // 3. Dynamic Lore skills: `<slug>-lore`
    if (current.endsWith('-lore')) {
      enqueue('lore');
      enqueue('lore-skill-check');
      continue;
    }

    // 4. Item/weapon-specific selectors: `<id-or-slug>-attack` / `<id-or-slug>-damage`
    if (current.endsWith('-attack')) {
      enqueue('strike-attack-roll');
      continue;
    }
    if (current.endsWith('-damage')) {
      enqueue('strike-damage');
      continue;
    }

    // 5. Fallback: every unknown custom selector still inherits `all`
    enqueue('all');
  }

  // Ensure `all` is always last for consistent display ordering
  if (visited.has('all')) {
    const withoutAll = queue.filter((d) => d !== 'all');
    withoutAll.push('all');
    return withoutAll;
  }

  return queue;
}

export function getSaveSelectorDomains(save: SaveType): string[] {
  return expandSelector(save, { attribute: SAVE_ATTRIBUTE_MAP[save] });
}

export function getSpeedSelectorDomains(speedType: SpeedType): string[] {
  return expandSelector(`${speedType}-speed`);
}

/** What the domains of an attack depend on (`getStrikeAttackDomains`, `getStrikeDamageDomains`). */
export interface AttackDomainInfo {
  readonly category?: string | null;
  readonly group?: string | null;
  readonly baseType?: string | null;
  readonly tags?: readonly string[];
  readonly isRanged: boolean;
  readonly proficiencyRank?: number;
  /** Further ids by which rules may name the weapon. */
  readonly aliases?: readonly string[];
}

const RANK_NAMES = ['untrained', 'trained', 'expert', 'master', 'legendary'] as const;

export function getWeaponAttackDomains(
  itemId: string,
  itemSlug?: string,
  attribute?: AttributeSlug,
  info?: AttackDomainInfo,
): string[] {
  const extra: string[] = [`${itemId}-attack`];
  if (itemSlug) extra.push(`${itemSlug}-attack`);
  if (info) {
    const usage = info.isRanged ? 'ranged' : 'melee';
    if (itemSlug) extra.push(`${itemSlug}-attack-roll`);
    extra.push(...(info.aliases ?? []).map((id) => `${id}-attack`));
    if (info.baseType) extra.push(`${info.baseType}-base-attack-roll`);
    if (info.group) extra.push(`${info.group}-group-attack-roll`);
    extra.push(...(info.tags ?? []).map((t) => `${t}-tag-attack-roll`));
    extra.push(
      `${info.category === 'unarmed' ? 'unarmed' : 'weapon'}-attack-roll`,
      `${usage}-attack-roll`,
      `${usage}-strike-attack-roll`,
    );
    const rank = RANK_NAMES[info.proficiencyRank ?? -1];
    if (rank) extra.push(`${rank}-attack`);
    if (attribute) extra.push(`${attribute}-attack`);
  }
  return expandSelector('strike-attack-roll', { extraDomains: extra, attribute });
}

export function getWeaponDamageDomains(
  itemId: string,
  itemSlug?: string,
  attribute?: AttributeSlug,
  info?: AttackDomainInfo,
): string[] {
  const extra: string[] = [`${itemId}-damage`];
  if (itemSlug) extra.push(`${itemSlug}-damage`);
  if (info) {
    const usage = info.isRanged ? 'ranged' : 'melee';
    extra.push(...(info.aliases ?? []).map((id) => `${id}-damage`));
    extra.push(...[itemId, ...(info.aliases ?? [])].map((id) => `${id}-${usage}-damage`));
    if (info.group) extra.push(`${info.group}-weapon-group-damage`);
    if (info.baseType) extra.push(`${info.baseType}-base-damage`);
    extra.push(...(info.tags ?? []).map((t) => `${t}-tag-damage`));
    extra.push(
      `${info.category === 'unarmed' ? 'unarmed' : 'weapon'}-damage`,
      `${usage}-strike-damage`,
      `${usage}-damage`,
      'attack-damage',
    );
    const rank = RANK_NAMES[info.proficiencyRank ?? -1];
    if (rank) extra.push(`${rank}-damage`);
    if (attribute) extra.push(`${attribute}-damage`);
  }
  return expandSelector('strike-damage', { extraDomains: extra });
}

/**
 * Collects all entries from a selector-keyed map (e.g. `synthetics.modifiers`)
 * that apply to the expanded domain chain of `selector`.
 */
export function collectBySelector<T>(
  map: ReadonlyMap<string, readonly T[]> | Readonly<Record<string, readonly T[]>>,
  selector: string,
  options?: SelectorExpansionOptions,
): T[] {
  const domains = expandSelector(selector, options);
  const out: T[] = [];
  const isMap = map instanceof Map;

  for (const domain of domains) {
    const entries = isMap
      ? (map as ReadonlyMap<string, readonly T[]>).get(domain)
      : (map as Readonly<Record<string, readonly T[]>>)[domain];
    if (entries && entries.length > 0) {
      out.push(...entries);
    }
  }
  return out;
}
