<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, DuiIconButton, DuiNumberField, pushToast, useI18n } from '@delve/ui';
import { PHYSICAL_ITEM_TYPES } from '../../constants/index.js';
import type { KitSystemData } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { itemImageUrl, takeReference } from './itemSheet.js';
import { isOfWorld, useReferences } from './references.js';

type KitEntry = KitSystemData['items'][number];

/** Things of a kit; what is dropped on a container comes in it (`KitSheetPF2e`). */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  items: readonly KitEntry[];
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ change: [items: KitEntry[]] }>();
const { t } = useI18n();

const { find } = useReferences(
  props.ctx,
  () => props.items.map((it) => it.uuid).filter(Boolean),
  () => props.locale,
);

interface Row {
  readonly index: number;
  readonly entry: KitEntry;
  readonly name: string;
  readonly img: string;
  readonly depth: number;
}
/** Each container is followed by what comes in it. */
const rows = computed<Row[]>(() => {
  const within = (parent: number | null, depth: number): Row[] =>
    props.items.flatMap((entry, index) => {
      if (entry.parent !== parent || depth > props.items.length) return [];
      const known = find.value(entry.uuid);
      const row = {
        index,
        entry,
        name: known?.name || entry.name,
        img: itemImageUrl(props.ctx, known?.img, 'equipment'),
        depth,
      };
      return [row, ...within(index, depth + 1)];
    });
  return within(null, 0);
});

const setQuantity = (index: number, quantity: number): void =>
  emit(
    'change',
    props.items.map((it, i) => (i === index ? { ...it, quantity } : it)),
  );

/** A container goes with all that comes in it. */
function remove(index: number): void {
  const gone = new Set([index]);
  const isGone = (i: number): boolean => {
    const parent = props.items[i]?.parent ?? null;
    return gone.has(i) || (parent !== null && parent !== i && isGone(parent));
  };
  for (const i of props.items.keys()) if (isGone(i)) gone.add(i);
  const kept = [...props.items.keys()].filter((i) => !gone.has(i));
  emit(
    'change',
    kept.map((i) => {
      const entry = props.items[i]!;
      return { ...entry, parent: entry.parent === null ? null : kept.indexOf(entry.parent) };
    }),
  );
}

/** Row under the pointer; `-1` = the list itself. */
const over = ref<number | null>(null);
async function drop(ev: DragEvent, row: Row | null): Promise<void> {
  over.value = null;
  const taken = await takeReference(props.ctx, ev);
  if (!taken) return;
  const { item, uuid } = taken;
  if (!uuid || (!PHYSICAL_ITEM_TYPES.has(item.type) && item.type !== 'kit')) {
    pushToast({ tone: 'warning', title: t('pf2e.itemSheet.invalidDrop', { name: item.name }) });
    return;
  }
  const holder = row && (await isContainer(row)) ? row.index : (row?.entry.parent ?? null);
  emit('change', [...props.items, { uuid, name: item.name, quantity: 1, parent: holder }]);
}

/** Known by what it holds already, or by the item behind the reference. */
async function isContainer(row: Row): Promise<boolean> {
  if (props.items.some((it) => it.parent === row.index)) return true;
  const { uuid, name } = row.entry;
  const isHere = isOfWorld(uuid);
  const item = await props.ctx.droppedItem?.({
    kind: isHere ? 'Item' : 'CompendiumEntry',
    id: isHere ? uuid.slice('Item.'.length) : uuid,
    name,
  });
  return item?.type === 'backpack';
}
</script>

<template>
  <div
    class="kit"
    :class="{ over: over === -1 }"
    data-testid="pf2e-kit-items"
    @dragover.prevent.stop="over = ctx.editable ? -1 : null"
    @dragleave.self="over = null"
    @drop.prevent.stop="drop($event, null)"
  >
    <strong class="pf2e-muted">{{ t('pf2e.itemSheet.kitItems') }}</strong>
    <div
      v-for="row in rows"
      :key="row.index"
      class="pf2e-list-item row"
      :class="{ over: over === row.index }"
      :style="{ marginLeft: `${row.depth * 20}px` }"
      data-testid="pf2e-kit-item"
      @dragover.prevent.stop="over = ctx.editable ? row.index : null"
      @drop.prevent.stop="drop($event, row)"
    >
      <img :src="row.img" alt="" class="pf2e-entity-icon" loading="lazy" />
      <DuiNumberField
        class="quantity"
        :model-value="row.entry.quantity"
        :aria-label="t('pf2e.item.quantity')"
        :disabled="!ctx.editable"
        :min="1"
        size="sm"
        @update:model-value="$event !== null && setQuantity(row.index, $event)"
      />
      <button
        type="button"
        class="name"
        :disabled="!ctx.viewItem || !row.entry.uuid"
        :title="t('pf2e.itemSheet.openItem', { name: row.name })"
        @click="ctx.viewItem?.(row.entry.uuid)"
      >
        {{ row.name }}
      </button>
      <span v-if="isOfWorld(row.entry.uuid)" :title="t('pf2e.itemSheet.kitWorldItem')">
        <DuiIcon name="globe" :size="14" />
      </span>
      <DuiIconButton
        v-if="ctx.editable"
        icon="x"
        size="sm"
        :label="t('pf2e.itemSheet.deleteItem', { name: row.name })"
        @click="remove(row.index)"
      />
    </div>
    <p v-if="ctx.editable" class="pf2e-muted hint">{{ t('pf2e.itemSheet.kitEmpty') }}</p>
  </div>
</template>

<style scoped>
.kit {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px;
  border: 1px dashed transparent;
  border-radius: var(--dui-radius-sm);
}

.kit.over,
.row.over {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.quantity {
  flex: 0 0 96px;
}

.name {
  flex: 1;
  min-width: 0;
  padding: 0;
  overflow-wrap: anywhere;
  text-align: left;
  color: inherit;
  font: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}

.name:disabled {
  cursor: default;
}

.hint {
  margin: 0;
  font-size: var(--dui-text-sm);
}
</style>
