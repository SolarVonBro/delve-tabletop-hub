<script setup lang="ts">
import { computed } from 'vue';
import { getIcon } from './registry';

const props = withDefaults(
  defineProps<{
    /** Registry name, e.g. "search", "dice-d20", "pf2e:action-1". */
    name: string;
    /** Size in px at 100 % interface scale; scales with the "interface scale" setting. */
    size?: number;
    strokeWidth?: number;
    /** Accessible name. Without it the icon is decorative and hidden from screen readers. */
    label?: string;
  }>(),
  { size: 18, strokeWidth: 1.75, label: undefined },
);

const FALLBACK = getIcon('square-dashed') ?? [];

const node = computed(() => getIcon(props.name) ?? FALLBACK);
const rem = computed(() => `${props.size / 16}rem`);
</script>

<template>
  <svg
    class="dui-icon"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    :width="rem"
    :height="rem"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
    focusable="false"
  >
    <component :is="el[0]" v-for="(el, i) in node" :key="i" v-bind="el[1]" />
  </svg>
</template>

<style scoped>
.dui-icon {
  display: inline-block;
  flex: none;
  vertical-align: middle;
}
</style>
