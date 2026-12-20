<script setup lang="ts">
import { computed, inject, useId } from 'vue';
import DuiIcon from '../icons/DuiIcon.vue';
import { ACCORDION_KEY } from './accordion';

const props = withDefaults(
  defineProps<{ id: string; title: string; icon?: string; description?: string }>(),
  {
    icon: undefined,
    description: undefined,
  },
);
const group = inject(ACCORDION_KEY, null);
const uid = useId();
const isOpen = computed(() => group?.open.value.includes(props.id) ?? false);
</script>

<template>
  <section class="dui-accordion-item" :class="{ open: isOpen }">
    <h3 class="heading">
      <button
        :id="`${uid}-h`"
        type="button"
        class="trigger"
        :aria-expanded="isOpen"
        :aria-controls="`${uid}-p`"
        @click="group?.toggle(id)"
      >
        <DuiIcon v-if="icon" :name="icon" :size="18" class="icon" />
        <span class="titles">
          <span class="title">{{ title }}</span>
          <span v-if="description" class="description">{{ description }}</span>
        </span>
        <DuiIcon name="chevron-down" :size="16" class="chevron" />
      </button>
    </h3>
    <div v-if="isOpen" :id="`${uid}-p`" class="body" role="region" :aria-labelledby="`${uid}-h`">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.heading {
  margin: 0;
  font: inherit;
}
.trigger {
  display: flex;
  align-items: center;
  gap: var(--dui-space-3);
  width: 100%;
  min-height: 2.75rem;
  padding: var(--dui-space-2) var(--dui-space-4);
  border: 0;
  background: var(--dui-raised);
  color: var(--dui-text);
  text-align: left;
  cursor: pointer;
}
.trigger:hover {
  background-image: linear-gradient(var(--dui-hover), var(--dui-hover));
}
.icon {
  color: var(--dui-accent);
}
.titles {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}
.title {
  font-weight: var(--dui-weight-semibold);
}
.description {
  font-size: var(--dui-text-sm);
  color: var(--dui-text-muted);
}
.chevron {
  color: var(--dui-text-muted);
  transition: transform var(--dui-duration-base) var(--dui-ease);
}
.open > .heading .chevron {
  transform: rotate(180deg);
}
.body {
  padding: var(--dui-space-4);
  background: var(--dui-panel);
}
</style>
