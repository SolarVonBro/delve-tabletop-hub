import type { ItemDocument } from '@delve/shared';
import { preparePf2eItem } from '../actors/prepareItem.js';
import { Pf2eBilingualCompendium, type Pf2eCompendiumEntry } from '../compendium/index.js';
import { pf2eEffectLibrary } from '../effects/index.js';
import type { HudLocale } from '../hud/shared.js';

/** Made at the first use: this module is loaded in a circle with the compendium. */
let maker: Pf2eBilingualCompendium | null = null;
const made = new WeakMap<Pf2eCompendiumEntry, Partial<Record<HudLocale, ItemDocument>>>();
const ofWorld = new WeakMap<ItemDocument, ItemDocument>();

/** Reference to an item of the world. */
export const WORLD_ITEM = /^Item\.(.+)$/;

/**
 * The prepared document behind a reference: of the world, or of a loaded compendium entry. `null` when there is
 * none, `undefined` while the entry is not loaded.
 */
export function documentOf(
  uuid: string,
  locale: HudLocale,
  worldItems: readonly ItemDocument[] = [],
): ItemDocument | null | undefined {
  const worldId = WORLD_ITEM.exec(uuid)?.[1];
  if (worldId) {
    const item = worldItems.find((it) => it.id === worldId);
    if (!item) return null;
    const known = ofWorld.get(item) ?? preparePf2eItem(item);
    ofWorld.set(item, known);
    return known;
  }
  const entry = pf2eEffectLibrary.lookup(uuid);
  if (!entry) return entry;
  if (entry.documentType !== 'Item') return null;
  let known = made.get(entry);
  if (!known) made.set(entry, (known = {}));
  return (known[locale] ??= preparePf2eItem(
    (maker ??= new Pf2eBilingualCompendium()).instantiateDocument(entry, locale) as ItemDocument,
  ));
}
