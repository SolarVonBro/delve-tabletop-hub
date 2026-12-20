<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import DuiIcon from '../icons/DuiIcon.vue';
import { useI18n } from '../i18n/i18n';
import DuiField from './DuiField.vue';
import DuiIconButton from './DuiIconButton.vue';
import type { ControlSize } from './DuiButton.vue';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    label?: string;
    hint?: string;
    error?: string;
    placeholder?: string;
    icon?: string;
    type?: 'text' | 'search' | 'password' | 'email' | 'url';
    size?: ControlSize;
    clearable?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    required?: boolean;
    autofocus?: boolean;
    maxlength?: number;
    inline?: boolean;
    autocomplete?: string;
  }>(),
  {
    label: undefined,
    hint: undefined,
    error: undefined,
    placeholder: undefined,
    icon: undefined,
    type: 'text',
    size: 'md',
    clearable: false,
    disabled: false,
    readonly: false,
    required: false,
    autofocus: false,
    maxlength: undefined,
    inline: false,
    autocomplete: 'off',
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
  enter: [value: string];
}>();

const { t } = useI18n();
const id = useId();
const input = ref<HTMLInputElement | null>(null);
const described = computed(() =>
  props.error ? `${id}-error` : props.hint ? `${id}-hint` : undefined,
);

function clear(): void {
  emit('update:modelValue', '');
  input.value?.focus();
}

defineExpose({ focus: () => input.value?.focus(), select: () => input.value?.select() });
</script>

<template>
  <DuiField
    :for="id"
    :label="label"
    :hint="hint"
    :error="error"
    :required="required"
    :inline="inline"
  >
    <div class="dui-input" :class="[`s-${size}`, { invalid: !!error, disabled }]">
      <span v-if="icon" class="adornment"><DuiIcon :name="icon" :size="16" /></span>
      <input
        :id="id"
        ref="input"
        :value="modelValue"
        :type="type"
        :placeholder="placeholder"
        :disabled="disabled"
        :readonly="readonly"
        :required="required"
        :autofocus="autofocus"
        :maxlength="maxlength"
        :autocomplete="autocomplete"
        :aria-invalid="!!error || undefined"
        :aria-describedby="described"
        spellcheck="false"
        @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
        @keydown.enter="emit('enter', modelValue)"
      />
      <DuiIconButton
        v-if="clearable && modelValue && !disabled && !readonly"
        icon="x"
        :label="t('ui.clear')"
        size="sm"
        :tooltip="false"
        class="clear"
        @click="clear"
      />
      <slot name="end" />
    </div>
  </DuiField>
</template>

<style scoped src="./input.css"></style>
<style scoped>
.clear {
  margin-right: -0.375rem;
  width: 1.5rem;
  height: 1.5rem;
}
</style>
