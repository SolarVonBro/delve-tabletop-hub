import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import type { SelectOption } from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import {
  ACTION_TRAITS,
  AFFLICTION_CATEGORIES,
  ARMOR_TRAITS,
  ATTACK_TRAITS,
  CLASS_TRAITS,
  CONSUMABLE_TRAITS,
  CREATURE_TRAITS,
  EFFECT_TRAITS,
  EQUIPMENT_TRAITS,
  FEATURE_CATEGORIES,
  FEAT_TRAITS,
  KINGMAKER_TRAITS,
  MAGIC_TRADITIONS,
  PHYSICAL_ITEM_TYPES,
  SHIELD_TRAITS,
  SPELL_TRAITS,
  slugifyPf2e,
} from '../../constants/index.js';
import { sourceIdOf } from '../../effects/index.js';
import { actionCostOf } from '../../hud/itemCards.js';
import { rec, text } from '../../hud/shared.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import { isCantripSpell, isFocusSpell, isRitual } from '../../magic/index.js';
import { PF2E_ITEM_SCHEMAS, type Pf2eItemType } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { payloadOf, readDrag } from '../sheetDrops.js';
import { traitsIn } from './physical/physicalForm.js';

/** What the sheet of an item shows for its type: `item/base/sheet/sheet.ts` of `foundryvtt/pf2e`. */

type Raw = Record<string, unknown>;
type ItemSheetContext = SheetContext<ItemDocument>;

const SIDEBAR_TYPES: ReadonlySet<string> = new Set([
  ...PHYSICAL_ITEM_TYPES,
  'action',
  'affliction',
  'ancestry',
  'campaignFeature',
  'condition',
  'effect',
  'feat',
  'heritage',
]);
export const hasSidebar = (type: string): boolean => SIDEBAR_TYPES.has(type);

const COMMON_ONLY: ReadonlySet<string> = new Set([
  'action',
  'condition',
  'deity',
  'effect',
  'lore',
  'melee',
]);
export const hasRarity = (type: string): boolean => !COMMON_ONLY.has(type);

/** Traits of feats and of spells that say nothing about an action. */
const NOT_OF_ACTIONS: ReadonlySet<string> = new Set([
  'archetype',
  'cantrip',
  'class',
  'dedication',
  'focus',
  'general',
  'skill',
  'summoned',
]);

const TRADITIONS: ReadonlySet<string> = new Set(MAGIC_TRADITIONS);

const VALID_TRAITS: Readonly<Record<string, readonly string[]>> = {
  ammo: CONSUMABLE_TRAITS,
  action: ACTION_TRAITS.filter((slug) => !NOT_OF_ACTIONS.has(slug)),
  affliction: EFFECT_TRAITS,
  ancestry: CREATURE_TRAITS,
  armor: ARMOR_TRAITS,
  backpack: EQUIPMENT_TRAITS,
  book: EQUIPMENT_TRAITS,
  campaignFeature: KINGMAKER_TRAITS,
  consumable: CONSUMABLE_TRAITS,
  equipment: EQUIPMENT_TRAITS,
  feat: FEAT_TRAITS,
  heritage: CREATURE_TRAITS,
  kit: CLASS_TRAITS,
  melee: ATTACK_TRAITS,
  shield: SHIELD_TRAITS,
  // Traditions of a spell have a field of their own
  spell: SPELL_TRAITS.filter((slug) => !TRADITIONS.has(slug)),
  weapon: ATTACK_TRAITS,
};
export const validTraitsOf = (type: string): readonly string[] => VALID_TRAITS[type] ?? [];

const byLabel =
  (locale: Pf2eLocale) =>
  (a: { label: string }, b: { label: string }): number =>
    a.label.localeCompare(b.label, locale);

/** The slug stands next to a translated name: players know the traits by both. */
export function traitOptions(
  type: string,
  locale: Pf2eLocale,
  category = '',
): SelectOption<string>[] {
  // A calling has the trait of its category anyway, and none of a class
  const left = type === 'feat' && category === 'calling' ? ['calling', 'class'] : [];
  return validTraitsOf(type)
    .filter((slug) => !left.includes(slug))
    .map((slug) => {
      const label = formatTraitLabel(slug, locale);
      return { value: slug, label: locale === 'ru' ? `${label} (${slug})` : label };
    })
    .sort(byLabel(locale));
}

/** Data of the item as it is stored, with the defaults of its type but nothing that is derived. */
export function itemSource(item: ItemDocument): Raw {
  const own = rec(item.system);
  const parsed = PF2E_ITEM_SCHEMAS[item.type as Pf2eItemType]?.safeParse(own);
  return parsed?.success ? (parsed.data as Raw) : own;
}

export interface LevelField {
  /** Field of the item: the level of a spell is its rank. */
  readonly key: 'level' | 'rank';
  /** `pf2e.itemSheet.levels.*`, or a trait. */
  readonly label: string;
  readonly min: number;
  readonly max: number;
}

/** What stands before the number in the header; `null` = things of this type have no level. */
export function levelFieldOf(type: string, system: Raw): LevelField | null {
  const field = (label: string, max: number, key: LevelField['key'] = 'level'): LevelField => ({
    key,
    label,
    min: key === 'rank' ? 1 : 0,
    max,
  });
  if (PHYSICAL_ITEM_TYPES.has(type)) return field('item', 30);
  const category = text(system.category);
  switch (type) {
    case 'feat':
      return field(FEATURE_CATEGORIES.has(category) ? 'level' : 'feat', 20);
    case 'spell':
      return field(
        isCantripSpell({ system })
          ? 'cantrip'
          : isFocusSpell({ system })
            ? 'focus'
            : isRitual({ system })
              ? 'ritual'
              : 'spell',
        10,
        'rank',
      );
    case 'effect':
      return field('level', 30);
    case 'affliction':
      return field(
        AFFLICTION_CATEGORIES.find((kind) => traitsIn(system).includes(kind)) ?? 'level',
        30,
      );
    case 'campaignFeature':
      if (KINGDOM_ACTIVITIES.has(category)) return null;
      return field(
        category === 'army-tactic' ? 'tactic' : category === 'kingdom-feat' ? 'feat' : 'level',
        20,
      );
    default:
      return null;
  }
}

export const KINGDOM_CATEGORIES = [
  'army-tactic',
  'army-war-action',
  'kingdom-feat',
  'kingdom-feature',
  'kingdom-activity',
] as const;
const KINGDOM_ACTIVITIES: ReadonlySet<string> = new Set(['army-war-action', 'kingdom-activity']);

/** Cost in actions drawn next to the name. */
export function headerCostOf(item: ItemDocument): string | null {
  if (item.type === 'spell') return text(rec(item.system).time) || null;
  return ['action', 'feat', 'campaignFeature'].includes(item.type) ? actionCostOf(item) : null;
}

/** Picture of an item: one of the world has an address of its own. */
export function itemImageUrl(
  ctx: Pick<ItemSheetContext, 'imageUrl'>,
  img: string | undefined,
  type: string,
): string {
  const src = resolvePf2eIcon(img, type);
  return ctx.imageUrl?.(src) ?? src;
}

/** Lies on another item, as a weapon does on a shield: such a thing is not counted or mystified. */
export function isAttached(ctx: ItemSheetContext, id: string): boolean {
  const owner = ctx.ownerSheet?.().getRawDocument();
  return Boolean(owner && !owner.items.some((it) => it.id === id));
}

/** How another item keeps a reference to this one: from the world, or from the compendium. */
export function referenceTo(
  item: ItemDocument,
  worldItems: readonly ItemDocument[],
): string | null {
  if (worldItems.some((it) => it.id === item.id)) return `Item.${item.id}`;
  return sourceIdOf(item) || null;
}

export const slugOfItem = (item: ItemDocument): string =>
  text(rec(item.system).slug) || slugifyPf2e(item.name);

/**
 * An item dropped on a place of the sheet, with the reference to keep. Homemade things that only an actor
 * has cannot be referred to: their `uuid` is `null`.
 */
export async function takeReference(
  ctx: ItemSheetContext,
  ev: DragEvent,
): Promise<{ item: ItemDocument; uuid: string | null } | null> {
  const data = ctx.editable ? readDrag(ev) : null;
  const item = data && (await ctx.droppedItem?.(payloadOf(data)));
  return item ? { item, uuid: referenceTo(item, ctx.getWorldItems?.() ?? []) } : null;
}
