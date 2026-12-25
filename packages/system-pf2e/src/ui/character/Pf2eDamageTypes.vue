<script setup lang="ts">
import { computed } from 'vue';
import { DuiIcon, vTooltip } from '@delve/ui';
import type { DamageType } from '../../constants/index.js';
import { damageTypeOptions } from '../../damage/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

/** Damage types to choose from: a versatile weapon, an elemental blast. */
const props = defineProps<{
  types: readonly DamageType[];
  selected?: DamageType;
  locale: Pf2eLocale;
  disabled?: boolean;
}>();
const emit = defineEmits<{ choose: [type: DamageType] }>();

const options = computed(() => {
  const all = new Map(damageTypeOptions(props.locale).map((o) => [o.value as DamageType, o]));
  return props.types.flatMap((type) => {
    const option = all.get(type);
    return option ? [{ ...option, type }] : [];
  });
});
</script>

<template>
  <span class="types" data-testid="pf2e-damage-types">
    <button
      v-for="option in options"
      :key="option.type"
      v-tooltip="option.label"
      type="button"
      :class="{ on: option.type === selected }"
      :style="{ color: option.color }"
      :aria-label="option.label"
      :aria-pressed="option.type === selected"
      :disabled="disabled"
      :data-type="option.type"
      @click="emit('choose', option.type)"
    >
      <DuiIcon v-if="option.icon" :name="option.icon" :size="15" />
      <span v-else>{{ option.label }}</span>
    </button>
  </span>
</template>

<style scoped>
.types {
  display: inline-flex;
  gap: 2px;
  margin-left: 4px;
}

button {
  display: inline-grid;
  place-items: center;
  min-width: 26px;
  height: 26px;
  padding: 0 4px;
  border: 1px solid transparent;
  border-radius: var(--dui-radius-sm);
  background: transparent;
  font-size: 0.75rem;
  opacity: 0.45;
  cursor: pointer;
}

button:hover:not(:disabled),
button.on {
  opacity: 1;
}

button.on {
  border-color: var(--dui-border-brass-strong);
  background: var(--dui-sunken);
}
</style>
