import type { ItemDocument } from '@delve/shared';
import { ejectContents } from '../inventory/index.js';

/**
 * Items linked by `GrantItem` rules (`flags.pf2e.grantedBy`, `flags.pf2e.itemGrants`) and what the
 * removal of one means for the others: `processGrantDeletions` of `foundryvtt/pf2e`.
 */

type Raw = Record<string, unknown>;

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};

export type GrantAction = 'cascade' | 'detach' | 'restrict';

export interface GrantLink {
  readonly id: string;
  readonly onDelete: GrantAction;
  /** `false`: a granted feat that is listed apart from the feat that gave it. */
  readonly nested?: boolean;
}

const linkOf = (value: unknown, fallback: GrantAction): GrantLink | null => {
  const { id, onDelete, nested } = rec(value);
  if (typeof id !== 'string' || !id) return null;
  return {
    id,
    onDelete:
      onDelete === 'cascade' || onDelete === 'detach' || onDelete === 'restrict'
        ? onDelete
        : fallback,
    ...(nested === false ? { nested } : {}),
  };
};

const flagsOf = (item: ItemDocument): Raw => rec(rec(item.flags).pf2e);

/** What gave the item, and what happens to the item when that goes away. */
export const granterLink = (item: ItemDocument): GrantLink | null =>
  linkOf(flagsOf(item).grantedBy, 'cascade');

/** What the item gave, and what happens to the item when those go away. */
export const grantLinks = (item: ItemDocument): Record<string, GrantLink> =>
  Object.fromEntries(
    Object.entries(rec(flagsOf(item).itemGrants)).flatMap(([flag, value]) => {
      const link = linkOf(value, 'detach');
      return link ? [[flag, link]] : [];
    }),
  );

/** Items that give others by level: an ancestry, a background, a class. */
const GIVERS: ReadonlySet<string> = new Set(['ancestry', 'background', 'class']);

/** The ancestry, background or class that gave the feat or the lore (`system.location`). */
export const locationOf = (item: ItemDocument): string => {
  const { location } = rec(item.system);
  return typeof location === 'string' ? location : '';
};

/** A feature of a class that no other item gave (`ClassPF2e.getLinkedItems`). */
export const isOwnClassFeature = (item: ItemDocument): boolean =>
  item.type === 'feat' && rec(item.system).category === 'classfeature' && !granterLink(item);

/** What holds the item: the item that granted it, or the ancestry, background or class it belongs to. */
function holderLinks(items: readonly ItemDocument[]): (item: ItemDocument) => GrantLink | null {
  const givers = items.filter((it) => GIVERS.has(it.type));
  const ids = new Set(givers.map((it) => it.id));
  const classes = givers.filter((it) => it.type === 'class');
  return (item) => {
    const link = granterLink(item);
    if (link) return link;
    const location = locationOf(item);
    if (ids.has(location)) return { id: location, onDelete: 'cascade' };
    // The features of the only class are its own however they were added
    const owner = classes.length === 1 && isOwnClassFeature(item) ? classes[0] : undefined;
    return owner ? { id: owner.id, onDelete: 'cascade' } : null;
  };
}

export interface RemovalPlan {
  readonly remove: ReadonlySet<string>;
  /** Items that stay and no longer belong to the removed ones. */
  readonly update: readonly ItemDocument[];
  /** Items that may not be removed, each with the item that holds it. */
  readonly prevented: readonly { readonly item: ItemDocument; readonly by: ItemDocument }[];
}

export function planRemoval(items: readonly ItemDocument[], ids: Iterable<string>): RemovalPlan {
  const byId = new Map(items.map((it) => [it.id, it]));
  const grantees = new Map<string, ItemDocument[]>();
  const holderLink = holderLinks(items);
  for (const item of items) {
    const link = holderLink(item);
    if (link) grantees.set(link.id, [...(grantees.get(link.id) ?? []), item]);
  }
  const remove = new Set([...ids].filter((id) => byId.has(id)));
  const prevented: { item: ItemDocument; by: ItemDocument }[] = [];

  const visit = (item: ItemDocument): void => {
    const granter = byId.get(holderLink(item)?.id ?? '');
    const upward = granter
      ? Object.values(grantLinks(granter)).find((g) => g.id === item.id)?.onDelete
      : undefined;
    const given = grantees.get(item.id) ?? [];
    const holder =
      granter && upward === 'restrict' && !remove.has(granter.id)
        ? granter
        : given.find((it) => holderLink(it)!.onDelete === 'restrict' && !remove.has(it.id));
    if (holder) {
      prevented.push({ item, by: holder });
      remove.delete(item.id);
      return;
    }
    const linked = [
      // The spells of an entry, a scroll or a staff go away with it
      ...items.filter((it) => it.type === 'spell' && rec(it.system).entryId === item.id),
      ...(granter && upward === 'cascade' ? [granter] : []),
      ...given.filter((it) => holderLink(it)!.onDelete === 'cascade'),
    ];
    for (const next of linked) {
      if (remove.has(next.id)) continue;
      remove.add(next.id);
      visit(next);
    }
  };
  for (const id of [...remove]) if (remove.has(id)) visit(byId.get(id)!);

  const update = [...remove].flatMap((id) =>
    (grantees.get(id) ?? []).filter((it) => !remove.has(it.id)).map(withoutGranter),
  );
  // The contents of a removed container stay
  const freed = new Map(update.map((it) => [it.id, it]));
  const ejected = ejectContents(
    items.map((it) => freed.get(it.id) ?? it),
    remove,
  );
  for (const it of ejected) freed.set(it.id, it);
  return { remove, update: [...freed.values()], prevented };
}

function withoutGranter(item: ItemDocument): ItemDocument {
  const { grantedBy: _, ...own } = flagsOf(item);
  return { ...item, flags: { ...item.flags, pf2e: own } as ItemDocument['flags'] };
}

/** The items that are left without `ids` and without everything that goes away with them. */
export function removeWithGrants(
  items: readonly ItemDocument[],
  ids: Iterable<string>,
): ItemDocument[] {
  const { remove, update } = planRemoval(items, ids);
  const changed = new Map(update.map((it) => [it.id, it]));
  return items.filter((it) => !remove.has(it.id)).map((it) => changed.get(it.id) ?? it);
}
