<script setup lang="ts">
import { useId } from 'vue';

withDefaults(
  defineProps<{ modelValue: boolean; label?: string; description?: string; disabled?: boolean }>(),
  { label: undefined, description: undefined, disabled: false },
);
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
const id = useId();
</script>

<template>
  <label class="dui-switch" :class="{ disabled }" :for="id">
    <span v-if="label || $slots.default || description" class="text">
      <span class="label"
        ><slot>{{ label }}</slot></span
      >
      <span v-if="description" :id="`${id}-d`" class="description">{{ description }}</span>
    </span>
    <input
      :id="id"
      class="dui-visually-hidden"
      type="checkbox"
      role="switch"
      :checked="modelValue"
      :aria-checked="modelValue"
      :disabled="disabled"
      :aria-describedby="description ? `${id}-d` : undefined"
      @change="emit('update:modelValue', ($event.target as HTMLInputElement).checked)"
    />
    <span class="track" :class="{ on: modelValue }" aria-hidden="true"><span class="thumb" /></span>
  </label>
</template>

<style scoped>
.dui-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--dui-space-4);
  cursor: pointer;
}
.disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.description {
  font-size: var(--dui-text-sm);
  color: var(--dui-text-muted);
}
.track {
  position: relative;
  flex: none;
  width: 2.25rem;
  height: 1.25rem;
  border-radius: var(--dui-radius-full);
  background: var(--dui-border-strong);
  transition: background-color var(--dui-duration-base) var(--dui-ease);
}
.track.on {
  background: var(--dui-accent);
}
.thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 1rem;
  height: 1rem;
  border-radius: 50%;
  background: #fff;
  box-shadow: var(--dui-shadow-1);
  transition: transform var(--dui-duration-base) var(--dui-ease);
}
.track.on .thumb {
  transform: translateX(1rem);
}
input:focus-visible + .track {
  box-shadow: var(--dui-focus-ring);
}
</style>
