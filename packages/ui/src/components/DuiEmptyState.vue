<script setup lang="ts">
import DuiIcon from '../icons/DuiIcon.vue';

withDefaults(
  defineProps<{ icon?: string; title: string; description?: string; compact?: boolean }>(),
  {
    icon: undefined,
    description: undefined,
    compact: false,
  },
);
</script>

<template>
  <div class="dui-empty" :class="{ compact }">
    <span v-if="icon" class="icon"
      ><DuiIcon :name="icon" :size="compact ? 20 : 28" :stroke-width="1.5"
    /></span>
    <p class="title">{{ title }}</p>
    <p v-if="description" class="description">{{ description }}</p>
    <div v-if="$slots.default" class="actions"><slot /></div>
  </div>
</template>

<style scoped>
.dui-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: var(--dui-space-2);
  padding: var(--dui-space-10) var(--dui-space-6);
  color: var(--dui-text-secondary);
}
.compact {
  padding: var(--dui-space-5) var(--dui-space-4);
}
.icon {
  display: grid;
  place-items: center;
  width: 3.5rem;
  height: 3.5rem;
  margin-bottom: var(--dui-space-1);
  border-radius: 50%;
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}
.compact .icon {
  width: 2.5rem;
  height: 2.5rem;
}
.title {
  margin: 0;
  font-size: var(--dui-text-lg);
  font-weight: var(--dui-weight-semibold);
  color: var(--dui-text);
}
.compact .title {
  font-size: var(--dui-text-md);
}
.description {
  margin: 0;
  max-width: 34ch;
  font-size: var(--dui-text-md);
  color: var(--dui-text-muted);
}
.actions {
  display: flex;
  gap: var(--dui-space-2);
  margin-top: var(--dui-space-3);
}
</style>
