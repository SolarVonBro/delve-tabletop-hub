<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ combo: string }>();
/** "Ctrl+Shift+K" -> ["Ctrl", "Shift", "K"]; a literal "+" key survives ("Ctrl++"). */
const keys = computed(() =>
  props.combo
    .split(/\+(?!$)/)
    .map((k) => k.trim())
    .filter(Boolean),
);
</script>

<template>
  <span class="dui-kbd">
    <kbd v-for="(k, i) in keys" :key="i">{{ k }}</kbd>
  </span>
</template>

<style scoped>
.dui-kbd {
  display: inline-flex;
  gap: 2px;
  vertical-align: middle;
}

kbd {
  display: inline-block;
  min-width: 1.25rem;
  padding: 0 0.3rem;
  font-family: var(--dui-font-ui);
  font-size: var(--dui-text-xs);
  font-weight: var(--dui-weight-medium);
  line-height: 1.125rem;
  text-align: center;
  color: var(--dui-text-secondary);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
  border-bottom-width: 2px;
  border-radius: var(--dui-radius-sm);
}
</style>
