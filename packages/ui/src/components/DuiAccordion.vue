<script setup lang="ts">
import { provide, toRef } from 'vue';
import { ACCORDION_KEY, toggleOpen } from './accordion';

const props = withDefaults(defineProps<{ modelValue: string[]; exclusive?: boolean }>(), {
  exclusive: false,
});
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>();

provide(ACCORDION_KEY, {
  open: toRef(props, 'modelValue'),
  toggle: (id) => emit('update:modelValue', toggleOpen(props.modelValue, id, props.exclusive)),
});
</script>

<template>
  <div class="dui-accordion"><slot /></div>
</template>

<style scoped>
.dui-accordion {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-lg);
  overflow: hidden;
}
.dui-accordion > :deep(.dui-accordion-item + .dui-accordion-item) {
  border-top: 1px solid var(--dui-divider);
}
</style>
