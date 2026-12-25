<script setup lang="ts">
import { computed } from 'vue';
import { DuiButton, DuiIconButton, useI18n } from '@delve/ui';
import {
  ATTRIBUTE_ABBREVIATIONS,
  ATTRIBUTE_LABELS,
  type AttributeSlug,
} from '../../constants/index.js';
import type { AttributeSlot } from '../../schemas/index.js';
import { getAttributeShort, type Pf2eLocale } from '../pf2eSheetHelpers.js';

/** Boosts or flaws of an ancestry or a background: what each may go to. */
const props = defineProps<{
  slots: readonly AttributeSlot[];
  label: string;
  editable: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ change: [slots: AttributeSlot[]] }>();
const { t } = useI18n();

const rows = computed(() => props.slots.map((slot, index) => ({ slot, index })));

function toggle(index: number, attribute: AttributeSlug): void {
  emit(
    'change',
    props.slots.map((slot, i) => {
      if (i !== index) return slot;
      const has = slot.value.includes(attribute);
      const value = ATTRIBUTE_ABBREVIATIONS.filter((a) =>
        a === attribute ? !has : slot.value.includes(a),
      );
      const { selected } = slot;
      return { value, selected: selected && value.includes(selected) ? selected : null };
    }),
  );
}
const add = (): void =>
  emit('change', [...props.slots, { value: [...ATTRIBUTE_ABBREVIATIONS], selected: null }]);
const remove = (index: number): void =>
  emit(
    'change',
    props.slots.filter((_, i) => i !== index),
  );
</script>

<template>
  <div class="slots">
    <div class="head">
      <strong class="pf2e-muted">{{ label }}</strong>
      <DuiButton v-if="editable" variant="ghost" icon="plus" size="sm" @click="add">
        {{ t('pf2e.common.add') }}
      </DuiButton>
    </div>
    <div v-for="{ slot, index } in rows" :key="index" class="slot">
      <button
        v-for="a in ATTRIBUTE_ABBREVIATIONS"
        :key="a"
        type="button"
        class="pf2e-roll-btn"
        :class="{ primary: slot.value.includes(a) }"
        :aria-pressed="slot.value.includes(a)"
        :aria-label="ATTRIBUTE_LABELS[a][locale]"
        :disabled="!editable"
        @click="toggle(index, a)"
      >
        {{ getAttributeShort(a, locale) }}
      </button>
      <span v-if="slot.value.length === ATTRIBUTE_ABBREVIATIONS.length" class="pf2e-muted">
        {{ t('pf2e.character.boosts.free') }}
      </span>
      <DuiIconButton
        v-if="editable"
        icon="trash-2"
        size="sm"
        :label="t('pf2e.common.delete')"
        @click="remove(index)"
      />
    </div>
    <span v-if="slots.length === 0" class="pf2e-muted">—</span>
  </div>
</template>

<style scoped>
.slots {
  display: grid;
  gap: 4px;
}

.head,
.slot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.head {
  justify-content: space-between;
}
</style>
