<script setup lang="ts">
import { computed } from 'vue';
import { DuiIcon, vTooltip } from '@delve/ui';

/** A small counter drawn with marks: a left click adds one, a right click takes one away. */
const props = withDefaults(
  defineProps<{
    label: string;
    value: number;
    max: number;
    /** Mark of a filled place. */
    icon: string;
    /** Skulls after the marks: how much Doomed brings death closer. */
    skulls?: number;
    /** Everything is a skull: the character is dead. */
    dead?: boolean;
    /** Tells what the marks count, when there is no label next to them. */
    hint?: string;
    disabled?: boolean;
  }>(),
  { skulls: 0, dead: false, hint: undefined, disabled: false },
);
const emit = defineEmits<{ step: [delta: 1 | -1] }>();

const marks = computed(() => [
  ...Array.from({ length: props.max }, (_, i) =>
    props.dead ? 'skull' : i < props.value ? props.icon : 'circle',
  ),
  ...Array.from({ length: props.skulls }, () => 'skull'),
]);
</script>

<template>
  <button
    v-tooltip="hint"
    type="button"
    class="pips"
    :disabled="disabled"
    :aria-label="hint ?? `${label}: ${value} / ${max}`"
    @click="emit('step', 1)"
    @contextmenu.prevent="disabled || emit('step', -1)"
  >
    <span class="name">{{ label }}</span>
    <span class="marks">
      <DuiIcon
        v-for="(mark, index) in marks"
        :key="index"
        :name="mark"
        :size="13"
        :class="{ full: mark !== 'circle', skull: mark === 'skull' }"
      />
    </span>
  </button>
</template>

<style scoped>
.pips {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 2px 4px;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text-muted);
  cursor: pointer;
}

.pips:hover:not(:disabled) {
  background: var(--dui-hover);
}

.pips:disabled {
  cursor: default;
}

.name {
  font-size: 0.68rem;
}

.marks {
  display: flex;
  gap: 1px;
}

/* Filled marks have to differ from the empty ones at a glance */
.full {
  fill: currentColor;
  fill-opacity: 0.45;
  color: var(--dui-accent);
}

.skull {
  fill: none;
  color: var(--dui-danger);
}
</style>
