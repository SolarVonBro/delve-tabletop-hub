<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { DuiIconButton, DuiNumberField, useI18n } from '@delve/ui';
import { pf2eEffectLibrary } from '../../effects/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import type { GivenItem } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

/** Features that an ancestry, a background or a class gives, each with its level. */
const props = defineProps<{
  items: readonly GivenItem[];
  editable: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ change: [items: GivenItem[]] }>();
const { t } = useI18n();

const loaded = ref(0);
watch(
  () => props.items.map((it) => it.uuid),
  async (refs) => {
    await pf2eEffectLibrary.describe(refs);
    loaded.value++;
  },
  { immediate: true },
);

const rows = computed(() => {
  void loaded.value;
  return props.items
    .map((it, index) => {
      const entry = pf2eEffectLibrary.summary(it.uuid);
      const name = (props.locale === 'ru' ? entry?.nameRu : entry?.nameEn) || it.name;
      return { index, name, level: it.level, img: resolvePf2eIcon(entry?.img, 'feat') };
    })
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, props.locale));
});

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
</script>

<template>
  <div class="given" data-testid="pf2e-given-items">
    <strong class="pf2e-muted">{{ t('pf2e.item.givenItems') }}</strong>
    <p v-if="rows.length === 0" class="pf2e-muted">{{ t('pf2e.item.givenItemsEmpty') }}</p>
    <ul>
      <li v-for="row in rows" :key="row.index">
        <img :src="row.img" alt="" class="pf2e-entity-icon" loading="lazy" />
        <span class="name">{{ row.name }}</span>
        <DuiNumberField
          :model-value="row.level"
          :label="t('pf2e.common.lv')"
          :disabled="!editable"
          :min="0"
          :max="20"
          inline
          size="sm"
          @update:model-value="$event !== null && setLevel(row.index, $event)"
        />
        <DuiIconButton
          v-if="editable"
          icon="trash-2"
          size="sm"
          :label="t('pf2e.item.removeGiven', { name: row.name })"
          @click="remove(row.index)"
        />
      </li>
    </ul>
  </div>
</template>

<style scoped>
.given,
ul {
  display: flex;
  flex-direction: column;
  gap: 4px;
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
  overflow-wrap: anywhere;
}
</style>
