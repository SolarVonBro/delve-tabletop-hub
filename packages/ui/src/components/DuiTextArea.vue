<script setup lang="ts">
import { nextTick, onMounted, ref, useId, watch } from 'vue';
import DuiField from './DuiField.vue';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    label?: string;
    hint?: string;
    error?: string;
    placeholder?: string;
    rows?: number;
    /** Grows with the text up to this many rows. */
    maxRows?: number;
    disabled?: boolean;
    readonly?: boolean;
    maxlength?: number;
  }>(),
  {
    label: undefined,
    hint: undefined,
    error: undefined,
    placeholder: undefined,
    rows: 3,
    maxRows: 12,
    disabled: false,
    readonly: false,
    maxlength: undefined,
  },
);

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const id = useId();
const el = ref<HTMLTextAreaElement | null>(null);

function autosize(): void {
  const ta = el.value;
  if (!ta) return;
  const line = parseFloat(getComputedStyle(ta).lineHeight) || 20;
  ta.style.height = 'auto';
  const max = line * props.maxRows + 16;
  ta.style.height = `${Math.min(ta.scrollHeight + 2, max)}px`;
  ta.style.overflowY = ta.scrollHeight + 2 > max ? 'auto' : 'hidden';
}

watch(
  () => props.modelValue,
  () => nextTick(autosize),
);
onMounted(autosize);
</script>

<template>
  <DuiField :for="id" :label="label" :hint="hint" :error="error">
    <div class="dui-input area" :class="{ invalid: !!error, disabled }">
      <textarea
        :id="id"
        ref="el"
        :value="modelValue"
        :rows="rows"
        :placeholder="placeholder"
        :disabled="disabled"
        :readonly="readonly"
        :maxlength="maxlength"
        :aria-invalid="!!error || undefined"
        @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
      />
    </div>
  </DuiField>
</template>

<style scoped src="./input.css"></style>
<style scoped>
.area {
  height: auto;
  padding: var(--dui-space-2) var(--dui-space-2-5);
  align-items: stretch;
}
.area > textarea {
  resize: none;
  line-height: var(--dui-leading-md);
}
</style>
