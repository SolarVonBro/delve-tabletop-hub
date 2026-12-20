<script setup lang="ts">
withDefaults(defineProps<{ vertical?: boolean; ornate?: boolean; label?: string }>(), {
  vertical: false,
  ornate: false,
  label: undefined,
});
</script>

<template>
  <div v-if="ornate" class="dui-ornament" role="separator" />
  <div v-else-if="label" class="dui-divider labeled" role="separator">
    <span>{{ label }}</span>
  </div>
  <div
    v-else
    class="dui-divider"
    :class="{ vertical }"
    role="separator"
    :aria-orientation="vertical ? 'vertical' : undefined"
  />
</template>

<style scoped>
.dui-divider {
  height: 1px;
  background: var(--dui-divider);
  flex: none;
}
.dui-divider.vertical {
  width: 1px;
  height: auto;
  align-self: stretch;
}
.dui-divider.labeled {
  display: flex;
  align-items: center;
  gap: var(--dui-space-3);
  height: auto;
  background: none;
  font-size: var(--dui-text-xs);
  font-weight: var(--dui-weight-semibold);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--dui-text-muted);
}
.dui-divider.labeled::before,
.dui-divider.labeled::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--dui-divider);
}
</style>
