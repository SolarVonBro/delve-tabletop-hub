import type { ActorDocument, ItemDocument, ShownTokenIcon } from '@delve/shared';
import { readPersistentDamage } from '../combat/persistence.js';
import { persistentImageOf } from '../combat/persistentDamage.js';
import {
  CONDITION_CATALOG,
  expandConditionsWithDependencies,
  normalizeConditionSlug,
  type ConditionMap,
  type ConditionSlug,
} from '../conditions/index.js';
import { slugifyPf2e, type BilingualLabel } from '../constants/index.js';
import { stageConditions } from '../effects/afflictionData.js';
import { PF2E_ICONS_BASE_PATH } from '../icons/index.js';

/**
 * Conditions of a creature: those stored with it, those of its items, and those that something else keeps
 * on it (`ConditionPF2e#isLocked`) and that are never stored: the stage of an affliction, another
 * condition, a rule, the weight of the gear.
 */

export interface LinkedCondition {
  readonly slug: ConditionSlug;
  readonly value: number | null;
  /** What keeps it on the creature. */
  readonly by: BilingualLabel;
}

type Raw = Record<string, unknown>;
const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};

/** The name of the item, unless only the GM may know it. */
const nameOf = (item: ItemDocument): BilingualLabel =>
  item.system.unidentified === true
    ? { ru: 'Неопознанный эффект', en: 'Unidentified Effect' }
    : { ru: item.name, en: item.name };

function raise(conditions: ConditionMap, slug: string, value: number | true): void {
  const before = conditions[slug];
  if (value === true) conditions[slug] = before || true;
  else conditions[slug] = Math.max(value, Number(before) || 0);
}

const conditionSlugOf = (item: ItemDocument): string =>
  typeof item.system.slug === 'string' && item.system.slug
    ? item.system.slug
    : slugifyPf2e(item.name);

/** Another item holds the condition: it granted it for as long as it lasts itself. */
function holderOf(item: ItemDocument, items: readonly ItemDocument[]): ItemDocument | undefined {
  const parent = rec(rec(item.system.references).parent).id;
  const { id: granterId } = rec(rec(item.flags.pf2e).grantedBy);
  return items.find((it) => {
    if (it.id === parent) return true;
    if (it.id !== granterId) return false;
    const grants = Object.values(rec(rec(it.flags.pf2e).itemGrants));
    return grants.some((grant) => rec(grant).id === item.id && rec(grant).onDelete === 'restrict');
  });
}

export class ConditionState {
  /** What is in force now. Preparation adds to it as it goes. */
  readonly active: ConditionMap;
  /** Conditions that are the creature's own: the user may change them. */
  private readonly own: ConditionMap;
  private readonly sources = new Map<string, BilingualLabel>();

  constructor(stored: Readonly<ConditionMap> | undefined, items: readonly ItemDocument[]) {
    this.active = { ...stored };
    this.own = { ...stored };
    for (const item of items) {
      if (item.type === 'affliction') {
        for (const { slug, value } of stageConditions(item).held) {
          this.hold(slug, CONDITION_CATALOG[slug].valued ? value : true, nameOf(item));
        }
        continue;
      }
      if (item.type !== 'condition' || item.system.active === false) continue;
      const slug = conditionSlugOf(item);
      const { isValued, value } = rec(item.system.value);
      const size = isValued && typeof value === 'number' ? value : true;
      const holder = holderOf(item, items);
      if (holder) this.hold(slug, size, nameOf(holder));
      else {
        raise(this.active, slug, size);
        raise(this.own, slug, size);
      }
    }
  }

  hold(slug: string, value: number | true, by: BilingualLabel): void {
    const before = this.active[slug];
    raise(this.active, slug, value);
    if (!this.sources.has(slug) || Number(this.active[slug]) > Number(before ?? 0)) {
      this.sources.set(slug, by);
    }
  }

  dropImmune(immune: ReadonlySet<string>): void {
    if (immune.size === 0) return;
    for (const slug of Object.keys(this.active)) {
      if (immune.has(slug.toLowerCase())) delete this.active[slug];
    }
  }

  /** Conditions that nobody can take off, with the reason; the stored ones are not among them. */
  linked(immune: ReadonlySet<string> = new Set()): LinkedCondition[] {
    const { effective, impliedSources } = expandConditionsWithDependencies(this.active);
    return Object.entries(effective).flatMap(([raw, value]) => {
      const slug = normalizeConditionSlug(raw);
      if (!slug || slug === 'persistent-damage' || immune.has(slug)) return [];
      if (Number(this.own[slug] ?? 0) >= Number(value)) return [];
      const [parent] = impliedSources.get(slug) ?? [];
      const by = this.sources.get(slug) ?? (parent && CONDITION_CATALOG[parent]);
      if (!by) return [];
      return [
        {
          slug,
          value: CONDITION_CATALOG[slug].valued ? Number(value) : null,
          by: { ru: by.ru, en: by.en },
        },
      ];
    });
  }
}

export const GEAR_WEIGHT: BilingualLabel = { ru: 'Вес вещей', en: 'Bulk of the gear' };

/**
 * Icons of the token that its stored conditions do not tell: those that something else keeps on the
 * creature, and one for every kind of persistent damage.
 */
export const conditionIcons = (
  linked: readonly LinkedCondition[],
  actor: ActorDocument,
): ShownTokenIcon[] => [
  ...linked.map(({ slug, value }) => ({
    slug,
    img: `${PF2E_ICONS_BASE_PATH}conditions/${slug}.webp`,
    label: CONDITION_CATALOG[slug].ru,
    ...(value === null ? {} : { badge: String(value) }),
  })),
  ...[...new Set(readPersistentDamage(actor).map(({ damageType }) => damageType))].map((type) => ({
    slug: `persistent-damage-${type}`,
    img: persistentImageOf(type),
    label: CONDITION_CATALOG['persistent-damage'].ru,
    status: 'persistent-damage',
  })),
];
