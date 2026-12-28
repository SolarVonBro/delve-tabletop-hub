import { ref, type Ref } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { useI18n } from '@delve/ui';
import { takeReference } from '../itemSheet.js';
import { refuseDrop } from './abstractForm.js';

/** The whole form takes dropped items; `take` tells whether this one belongs here (`_onDrop`). */
export function useFormDrop(
  ctx: SheetContext<ItemDocument>,
  take: (item: ItemDocument, uuid: string, place: Element | null) => boolean,
  /** Why it does not belong here, if there is more to say than that. */
  refusal?: () => string,
): {
  readonly over: Ref<boolean>;
  readonly dropping: {
    readonly dragover: (ev: DragEvent) => void;
    readonly dragleave: (ev: DragEvent) => void;
    readonly drop: (ev: DragEvent) => Promise<void>;
  };
} {
  const { t } = useI18n();
  const over = ref(false);
  const dragover = (ev: DragEvent): void => {
    ev.preventDefault();
    ev.stopPropagation();
    over.value = ctx.editable;
  };
  const dragleave = (ev: DragEvent): void => {
    const [form, next] = [ev.currentTarget as Node | null, ev.relatedTarget as Node | null];
    if (!next || !form?.contains(next)) over.value = false;
  };
  const drop = async (ev: DragEvent): Promise<void> => {
    ev.preventDefault();
    ev.stopPropagation();
    over.value = false;
    const place = ev.target instanceof Element ? ev.target : null;
    const taken = await takeReference(ctx, ev);
    if (!taken) return;
    const { item, uuid } = taken;
    if (!uuid || !take(item, uuid, place))
      refuseDrop(refusal?.() ?? t('pf2e.itemSheet.invalidDrop', { name: item.name }));
  };
  return { over, dropping: { dragover, dragleave, drop } };
}
