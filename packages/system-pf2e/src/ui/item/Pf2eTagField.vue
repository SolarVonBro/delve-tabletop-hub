<script setup lang="ts">
import { computed } from 'vue';
import { DuiCombobox, type SelectOption, useI18n } from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import { slugifyPf2e } from '../../constants/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

/** Traits or tags of an item: chips, and a field that adds more of them (`tagify-tags`). */
const props = withDefaults(
  defineProps<{
    values: readonly string[];
    options?: readonly SelectOption<string>[];
    /** What the field adds. */
    placeholder: string;
    editable: boolean;
    locale: Pf2eLocale;
    /** Takes what is not among the options, too. */
    custom?: boolean;
    testId: string;
  }>(),
  { options: () => [], custom: false },
);
const emit = defineEmits<{ change: [values: string[]] }>();
const { t } = useI18n();

const free = computed(() => props.options.filter(({ value }) => !props.values.includes(value)));

function add(slug: string): void {
  if (slug && !props.values.includes(slug)) emit('change', [...props.values, slug].sort());
}
const remove = (slug: string): void =>
  emit(
    'change',
    props.values.filter((it) => it !== slug),
  );
</script>

<template>
  <div class="pf2e-traits" :data-testid="testId">
    <slot />
    <span v-for="slug in values" :key="slug" class="pf2e-trait" :data-tag="slug">
      {{ formatTraitLabel(slug, locale) }}
      <button
        v-if="editable"
        type="button"
        class="pf2e-cond-btn"
        :aria-label="t('pf2e.itemSheet.removeTag', { name: formatTraitLabel(slug, locale) })"
        @click="remove(slug)"
      >
        ×
      </button>
    </span>
    <DuiCombobox
      v-if="editable && (custom || options.length > 0)"
      class="add"
      :model-value="null"
      :options="free"
      :placeholder="placeholder"
      :custom="custom"
      adding
      size="sm"
      :data-testid="`${testId}-input`"
      @update:model-value="add"
      @custom="add(slugifyPf2e($event))"
    />
  </div>
</template>

<style scoped>
.add {
  flex: 1 1 130px;
  max-width: 220px;
}
</style>
