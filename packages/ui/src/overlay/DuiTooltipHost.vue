<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import DuiKbd from '../components/DuiKbd.vue';
import { computePosition, viewportRect } from './position';
import { tooltipState } from './tooltip';

const el = ref<HTMLElement | null>(null);
const pos = ref({ x: -9999, y: -9999 });

watch(
  () => [tooltipState.visible, tooltipState.text, tooltipState.anchor] as const,
  async ([visible]) => {
    if (!visible) return;
    pos.value = { x: -9999, y: -9999 };
    await nextTick();
    const node = el.value;
    if (!node) return;
    const p = computePosition(
      tooltipState.anchor,
      { width: node.offsetWidth, height: node.offsetHeight },
      tooltipState.placement,
      viewportRect(),
      6,
    );
    pos.value = { x: p.x, y: p.y };
  },
);
</script>

<template>
  <div
    v-if="tooltipState.visible"
    ref="el"
    class="dui-tooltip"
    role="tooltip"
    :style="{ transform: `translate(${pos.x}px, ${pos.y}px)` }"
  >
    <span>{{ tooltipState.text }}</span>
    <DuiKbd v-if="tooltipState.kbd" :combo="tooltipState.kbd" class="kbd" />
  </div>
</template>

<style scoped>
.dui-tooltip {
  position: fixed;
  left: 0;
  top: 0;
  z-index: var(--dui-z-tooltip);
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  max-width: 18rem;
  white-space: pre-line;
  padding: var(--dui-space-1) var(--dui-space-2);
  background: var(--dui-text);
  color: var(--dui-bg);
  border-radius: var(--dui-radius-sm);
  font-size: var(--dui-text-sm);
  line-height: var(--dui-leading-sm);
  font-weight: var(--dui-weight-medium);
  pointer-events: none;
  box-shadow: var(--dui-shadow-2);
}
.kbd :deep(kbd) {
  background: transparent;
  color: inherit;
  opacity: 0.75;
  border-color: currentColor;
}
</style>
