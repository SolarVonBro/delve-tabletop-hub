<script setup lang="ts">
withDefaults(defineProps<{ title: string; wide?: boolean; hint?: string }>(), {
  wide: false,
  hint: undefined,
});
</script>

<template>
  <section class="block" :class="{ wide }">
    <header class="head">
      <h3 class="dui-overline">{{ title }}</h3>
      <p v-if="hint" class="dui-caption">{{ hint }}</p>
    </header>
    <div class="body"><slot /></div>
  </section>
</template>

<style scoped>
.block {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
  padding: var(--dui-space-5);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-lg);
  min-width: 0;
}
.wide {
  grid-column: 1 / -1;
}
.head {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1);
}
.head h3 {
  margin: 0;
}
.head p {
  margin: 0;
}
.body {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
  min-width: 0;
}
</style>
