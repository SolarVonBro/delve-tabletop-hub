<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, DuiIconButton, DuiNumberField, pushToast, useI18n } from '@delve/ui';
import type { FeatCategory } from '../../constants/index.js';
import { rec, text } from '../../hud/shared.js';
import type { GivenItem } from '../../schemas/index.js';
import { FEAT_CATEGORY_LABELS } from '../compendiumBrowserConfig.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { itemImageUrl, takeReference } from './itemSheet.js';
import { isOfWorld, useReferences } from './references.js';

/** Features that an ancestry, a background or a class gives, each with its level (`ABCSheetPF2e`). */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  items: readonly GivenItem[];
  /** Kind of feat or feature that may be dropped here. */
  takes: FeatCategory;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ change: [items: GivenItem[]] }>();
const { t } = useI18n();

const { find } = useReferences(
  props.ctx,
  () => props.items.map((it) => it.uuid),
  () => props.locale,
);
const rows = computed(() =>
  props.items
    .map((it, index) => {
      const known = find.value(it.uuid);
      return {
        index,
        uuid: it.uuid,
        name: known?.name || it.name,
        level: it.level,
        img: itemImageUrl(props.ctx, known?.img, 'feat'),
      };
    })
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, props.locale)),
);

const setLevel = (index: number, level: number): void =>
  emit(
    'change',
    props.items.map((it, i) => (i === index ? { ...it, level } : it)),
  );
const remove = (index: number): void =>
  emit(
    'change',
    props.items.filter((_, i) => i !== index),
  );

const over = ref(false);
async function drop(ev: DragEvent): Promise<void> {
  over.value = false;
  const taken = await takeReference(props.ctx, ev);
  if (!taken) return;
  const { item, uuid } = taken;
  const system = rec(item.system);
  const category = text(system.category);
  const nameOf = (slug: string): string =>
    FEAT_CATEGORY_LABELS[slug as FeatCategory]?.[props.locale] ?? slug;
  if (!uuid || item.type !== 'feat') {
    pushToast({ tone: 'warning', title: t('pf2e.itemSheet.invalidDrop', { name: item.name }) });
  } else if (category !== props.takes) {
    const names = { bad: nameOf(category), good: nameOf(props.takes) };
    pushToast({ tone: 'warning', title: t('pf2e.itemSheet.invalidCategory', names) });
  } else {
    const level = Math.min(20, Math.max(0, Math.trunc(Number(system.level ?? 1)) || 0));
    emit('change', [...props.items, { uuid, name: item.name, level }]);
  }
}
</script>

<template>
  <div
    class="given"
    :class="{ over }"
    data-testid="pf2e-given-items"
    @dragover.prevent.stop="over = ctx.editable"
    @dragleave.self="over = false"
    @drop.prevent.stop="drop"
  >
    <strong class="pf2e-muted">{{ t('pf2e.item.givenItems') }}</strong>
    <p v-if="rows.length === 0" class="pf2e-muted">{{ t('pf2e.item.givenItemsEmpty') }}</p>
    <ul>
      <li v-for="row in rows" :key="row.index">
        <img :src="row.img" alt="" class="pf2e-entity-icon" loading="lazy" />
        <button
          type="button"
          class="name"
          :disabled="!ctx.viewItem"
          :title="t('pf2e.itemSheet.openItem', { name: row.name })"
          @click="ctx.viewItem?.(row.uuid)"
        >
          {{ row.name }}
        </button>
        <span v-if="isOfWorld(row.uuid)" :title="t('pf2e.itemSheet.kitWorldItem')">
          <DuiIcon name="globe" :size="14" />
        </span>
        <DuiNumberField
          :model-value="row.level"
          :label="t('pf2e.common.lv')"
          :disabled="!ctx.editable"
          :min="0"
          :max="20"
          inline
          size="sm"
          @update:model-value="$event !== null && setLevel(row.index, $event)"
        />
        <DuiIconButton
          v-if="ctx.editable"
          icon="trash-2"
          size="sm"
          :label="t('pf2e.item.removeGiven', { name: row.name })"
          @click="remove(row.index)"
        />
      </li>
    </ul>
    <p v-if="ctx.editable" class="pf2e-muted hint">{{ t('pf2e.itemSheet.dropFeatures') }}</p>
  </div>
</template>

<style scoped>
.given,
ul {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.given {
  padding: 4px;
  border: 1px dashed transparent;
  border-radius: var(--dui-radius-sm);
}

.given.over {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

ul,
p {
  margin: 0;
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: 8px;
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
  font-size: var(--dui-text-sm);
}
</style>
