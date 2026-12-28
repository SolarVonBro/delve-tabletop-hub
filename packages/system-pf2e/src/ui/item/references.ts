import { computed, ref, watch, type ComputedRef } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { pf2eEffectLibrary } from '../../effects/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

export interface ReferredItem {
  readonly name: string;
  readonly img?: string;
}

/** Names and pictures of the items that this one refers to: of the world, or of the compendium. */
export function useReferences(
  ctx: SheetContext<ItemDocument>,
  refs: () => readonly string[],
  locale: () => Pf2eLocale,
): {
  /** `null` = there is no such item, or its name has not been read yet. */
  readonly find: ComputedRef<(uuid: string) => ReferredItem | null>;
  readonly isReady: ComputedRef<boolean>;
} {
  const loaded = ref(0);
  watch(
    refs,
    async (list) => {
      await pf2eEffectLibrary.describe(list.filter((uuid) => !isOfWorld(uuid)));
      loaded.value++;
    },
    { immediate: true },
  );
  const find = computed(() => {
    void loaded.value;
    void ctx.revision.value;
    const own = ctx.getWorldItems?.() ?? [];
    return (uuid: string): ReferredItem | null => {
      if (isOfWorld(uuid)) return own.find((it) => `Item.${it.id}` === uuid) ?? null;
      const entry = pf2eEffectLibrary.summary(uuid);
      if (!entry) return null;
      const name = locale() === 'ru' ? entry.nameRu : entry.nameEn;
      return { name: name || entry.nameEn, img: entry.img };
    };
  });
  return { find, isReady: computed(() => loaded.value > 0) };
}

/** Made in this world: another one does not have it. */
export const isOfWorld = (uuid: string): boolean => uuid.startsWith('Item.');
