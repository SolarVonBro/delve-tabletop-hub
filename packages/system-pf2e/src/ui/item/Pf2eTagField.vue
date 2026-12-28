<script setup lang="ts">
import { computed, ref } from 'vue';
import { DuiCombobox, DuiTextField, type SelectOption, useI18n } from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import { slugifyPf2e } from '../../constants/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eInfo from './physical/Pf2eInfo.vue';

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
    /** The tags are sentences and not slugs: they stay as they are typed, `;` parts them. */
    sentences?: boolean;
    /** The tags have names of their own: those of the options. */
    named?: boolean;
    max?: number;
    label?: string;
    /** What the tags are for, beside the label. */
    hint?: string;
    testId: string;
  }>(),
  {
    options: () => [],
    custom: false,
    sentences: false,
    named: false,
    max: Infinity,
    label: undefined,
    hint: undefined,
  },
);
const emit = defineEmits<{ change: [values: string[]] }>();
const { t } = useI18n();

const free = computed(() => props.options.filter(({ value }) => !props.values.includes(value)));

const names = computed(() => new Map(props.options.map((it) => [it.value, it.label])));
const nameOf = (tag: string): string =>
  props.sentences
    ? tag
    : (props.named && names.value.get(tag)) || formatTraitLabel(tag, props.locale);
const isOpen = computed(
  () =>
    props.editable &&
    props.values.length < props.max &&
    (props.custom || props.sentences || props.options.length > 0),
);

function add(slug: string): void {
  if (slug && !props.values.includes(slug)) emit('change', [...props.values, slug].sort());
}
const typed = ref('');
function addTyped(text: string): void {
  typed.value = '';
  const lines = text.split(';').map((line) => line.trim());
  const all = [...new Set([...props.values, ...lines])].filter(Boolean).slice(0, props.max);
  if (all.length > props.values.length) emit('change', all);
}
const remove = (slug: string): void =>
  emit(
    'change',
    props.values.filter((it) => it !== slug),
  );
</script>

<template>
  <div class="pf2e-traits" :data-testid="testId">
    <span v-if="label" class="label pf2e-muted">
      {{ label }}
      <Pf2eInfo v-if="hint" :text="hint" />
    </span>
    <slot />
    <span
      v-for="slug in values"
      :key="slug"
      class="pf2e-trait"
      :class="{ plain: named || sentences }"
      :data-tag="slug"
    >
      {{ nameOf(slug) }}
      <button
        v-if="editable"
        type="button"
        class="pf2e-cond-btn"
        :aria-label="t('pf2e.itemSheet.removeTag', { name: nameOf(slug) })"
        @click="remove(slug)"
      >
        ×
      </button>
    </span>
    <DuiTextField
      v-if="isOpen && sentences"
      v-model="typed"
      class="add"
      :placeholder="placeholder"
      size="sm"
      :data-testid="`${testId}-input`"
      @keydown.enter.prevent="addTyped(typed)"
      @focusout="addTyped(typed)"
    />
    <DuiCombobox
      v-else-if="isOpen"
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
.label {
  display: flex;
  flex-basis: 100%;
  align-items: center;
  gap: 6px;
}

.add {
  flex: 1 1 130px;
  max-width: 220px;
}
</style>
