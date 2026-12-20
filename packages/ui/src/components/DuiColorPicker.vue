<script setup lang="ts">
import { ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/i18n';
import { normalizeHex } from './color';
import DuiField from './DuiField.vue';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    label?: string;
    hint?: string;
    /** Quick swatches below the field. */
    presets?: string[];
    disabled?: boolean;
  }>(),
  { label: undefined, hint: undefined, presets: () => [], disabled: false },
);
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const { t } = useI18n();
const id = useId();

const text = ref(props.modelValue);
watch(
  () => props.modelValue,
  (v) => (text.value = v),
);

function commitText(): void {
  const hex = normalizeHex(text.value);
  if (hex) emit('update:modelValue', hex);
  else text.value = props.modelValue;
}
</script>

<template>
  <DuiField :for="id" :label="label" :hint="hint">
    <div class="dui-color" :class="{ disabled }">
      <div class="dui-input row">
        <label class="swatch" :style="{ background: modelValue }">
          <input
            type="color"
            class="dui-visually-hidden"
            :value="normalizeHex(modelValue) ?? '#000000'"
            :disabled="disabled"
            :aria-label="t('ui.color.pick')"
            @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
          />
        </label>
        <input
          :id="id"
          v-model="text"
          class="hex"
          maxlength="7"
          spellcheck="false"
          autocomplete="off"
          :disabled="disabled"
          @blur="commitText"
          @keydown.enter="commitText"
        />
      </div>
      <div v-if="presets.length" class="presets" role="group" :aria-label="t('ui.color.presets')">
        <button
          v-for="c in presets"
          :key="c"
          type="button"
          class="preset"
          :class="{ on: normalizeHex(c) === normalizeHex(modelValue) }"
          :style="{ background: c }"
          :aria-label="c"
          :disabled="disabled"
          @click="emit('update:modelValue', normalizeHex(c) ?? c)"
        />
      </div>
    </div>
  </DuiField>
</template>

<style scoped src="./input.css"></style>
<style scoped>
.dui-color {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
}
.disabled {
  opacity: 0.5;
}
.row {
  padding-left: 4px;
}
.swatch {
  position: relative;
  flex: none;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: var(--dui-radius-sm);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
  cursor: pointer;
}
.swatch:focus-within {
  box-shadow: var(--dui-focus-ring);
}
.hex {
  font-family: var(--dui-font-mono);
  font-size: var(--dui-text-sm);
  text-transform: lowercase;
}
.presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.preset {
  width: 1.375rem;
  height: 1.375rem;
  padding: 0;
  border: 0;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
  cursor: pointer;
}
.preset.on {
  box-shadow:
    0 0 0 2px var(--dui-panel),
    0 0 0 4px var(--dui-accent);
}
</style>
