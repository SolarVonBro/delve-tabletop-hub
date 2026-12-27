<script setup lang="ts">
import { DuiIcon, vTooltip } from '@delve/ui';

/** An "i" with an explanation beside a heading or a field. */
defineProps<{ text: string }>();
</script>

<template>
  <span v-tooltip="text" class="info" tabindex="0" role="note" :aria-label="text">
    <DuiIcon name="info" :size="14" />
  </span>
</template>

<style scoped>
.info {
  display: inline-flex;
  align-items: center;
  color: var(--dui-text-muted);
  cursor: help;
}
</style>
