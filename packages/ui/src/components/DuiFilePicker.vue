<script setup lang="ts">
import { ref, useId } from 'vue';
import { useI18n } from '../i18n/i18n';
import DuiIcon from '../icons/DuiIcon.vue';
import DuiButton from './DuiButton.vue';
import DuiField from './DuiField.vue';

const props = withDefaults(
  defineProps<{
    /** Path or URL of the chosen file. */
    modelValue: string;
    label?: string;
    hint?: string;
    placeholder?: string;
    /** MIME filter of the system dialog ("image/*"). */
    accept?: string;
    disabled?: boolean;
    /**
     * Handler of "Browse": the world's file browser (phase 21) passes one; without it the system file
     * dialog opens and the picked File is emitted.
     */
    onBrowse?: () => void;
  }>(),
  {
    label: undefined,
    hint: undefined,
    placeholder: undefined,
    accept: undefined,
    disabled: false,
    onBrowse: undefined,
  },
);
const emit = defineEmits<{ 'update:modelValue': [value: string]; file: [file: File] }>();
const { t } = useI18n();
const id = useId();
const native = ref<HTMLInputElement | null>(null);

function browse(): void {
  if (props.onBrowse) props.onBrowse();
  else native.value?.click();
}

function picked(ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) {
    emit('file', file);
    emit('update:modelValue', file.name);
  }
  input.value = '';
}
</script>

<template>
  <DuiField :for="id" :label="label" :hint="hint">
    <div class="picker">
      <div class="dui-input" :class="{ disabled }">
        <span class="adornment"><DuiIcon name="file" :size="16" /></span>
        <input
          :id="id"
          :value="modelValue"
          :placeholder="placeholder ?? t('ui.file.placeholder')"
          :disabled="disabled"
          spellcheck="false"
          autocomplete="off"
          @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
        />
      </div>
      <DuiButton icon="folder-open" :disabled="disabled" @click="browse">{{
        t('ui.file.browse')
      }}</DuiButton>
      <input
        ref="native"
        type="file"
        class="dui-visually-hidden"
        tabindex="-1"
        :accept="accept"
        @change="picked"
      />
    </div>
  </DuiField>
</template>

<style scoped src="./input.css"></style>
<style scoped>
.picker {
  display: flex;
  gap: var(--dui-space-2);
}
.picker .dui-input {
  flex: 1;
}
</style>
