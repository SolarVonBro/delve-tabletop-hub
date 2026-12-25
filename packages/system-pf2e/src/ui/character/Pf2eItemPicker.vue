<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiDialog,
  DuiIconButton,
  DuiSpinner,
  DuiTextField,
  DuiVirtualList,
  searchKey,
  useI18n,
} from '@delve/ui';
import { getRarityLabel, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import { loadPickerItems, type PickedType, type PickerItem } from './itemPicker.js';

/** The window where an ancestry, a heritage, a background, a class or a deity is chosen. */
const props = defineProps<{
  type: PickedType | null;
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const items = shallowRef<readonly PickerItem[]>([]);
const loading = ref(false);
const failed = ref(false);
const text = ref('');

watch(
  () => props.type,
  async (type) => {
    items.value = [];
    text.value = '';
    failed.value = false;
    if (!type) return;
    loading.value = true;
    try {
      const world = props.ctx.getWorldItems?.() ?? [];
      const found = await loadPickerItems(type, props.actor, world, props.locale);
      if (props.type === type) items.value = found;
    } catch {
      failed.value = props.type === type;
    } finally {
      if (props.type === type) loading.value = false;
    }
  },
  { immediate: true },
);

const shown = computed(() => {
  const needle = searchKey(text.value);
  if (!needle) return items.value;
  return items.value.filter(
    (it) => searchKey(it.name).includes(needle) || searchKey(it.otherName).includes(needle),
  );
});

function choose(item: PickerItem): void {
  props.ctx.handleDrop({
    kind: item.world ? 'Item' : 'CompendiumEntry',
    id: item.world ? item.ref.slice('Item.'.length) : item.ref,
    name: item.name,
    documentType: 'Item',
  });
  emit('close');
}
</script>

<template>
  <DuiDialog
    :open="type !== null"
    :title="type ? t(`pf2e.character.picker.title.${type}`) : ''"
    size="compact"
    @close="emit('close')"
  >
    <div class="picker" data-testid="pf2e-item-picker">
      <DuiTextField
        v-model="text"
        icon="search"
        :placeholder="t('pf2e.character.picker.search')"
        data-testid="pf2e-picker-search"
      />
      <p class="pf2e-muted count" aria-live="polite">
        {{ t('pf2e.character.picker.found', { n: shown.length }) }}
      </p>
      <div v-if="loading" class="wait"><DuiSpinner /></div>
      <p v-else-if="failed" class="wait">{{ t('pf2e.character.picker.failed') }}</p>
      <DuiVirtualList v-else :items="shown" :item-height="60" class="list">
        <template #default="{ item }">
          <div class="entry" :data-testid="`pf2e-picker-${item.ref}`">
            <img :src="ctx.imageUrl?.(item.img) ?? item.img" alt="" loading="lazy" />
            <div class="what">
              <span class="name">{{ item.name }}</span>
              <span class="meta">
                <span v-if="item.rarity !== 'common'" class="pf2e-trait" :data-rarity="item.rarity">
                  {{ getRarityLabel(item.rarity, locale) }}
                </span>
                <span class="source">
                  {{ item.source || (item.world ? t('pf2e.character.picker.world') : '') }}
                </span>
              </span>
            </div>
            <DuiIconButton
              v-if="ctx.viewItem"
              icon="file-text"
              size="sm"
              :label="t('pf2e.character.picker.view')"
              data-testid="pf2e-picker-view"
              @click="ctx.viewItem(item.ref)"
            />
            <DuiIconButton
              icon="check"
              size="sm"
              :label="t('pf2e.character.picker.choose')"
              data-testid="pf2e-picker-choose"
              @click="choose(item)"
            />
          </div>
        </template>
      </DuiVirtualList>
    </div>
  </DuiDialog>
</template>

<style scoped>
.picker {
  display: flex;
  flex-direction: column;
  gap: 6px;
  height: min(560px, calc(100vh - 160px));
}

.count {
  margin: 0;
  font-size: 0.74rem;
}

.wait {
  display: grid;
  flex: 1;
  place-items: center;
  margin: 0;
  color: var(--dui-text-muted);
}

.list {
  flex: 1 1 auto;
  min-height: 0;
}

.entry {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  height: 60px;
  padding: 4px 2px;
  border-top: 1px solid var(--dui-border);
}

.entry img {
  width: 44px;
  height: 44px;
  border-radius: var(--dui-radius-sm);
  object-fit: contain;
}

.what {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.name {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.source {
  overflow: hidden;
  color: var(--dui-text-muted);
  font-size: 0.74rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
