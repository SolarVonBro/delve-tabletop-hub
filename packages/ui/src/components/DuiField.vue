<script setup lang="ts">
defineProps<{
  /** id of the control the label points at. */
  for?: string;
  label?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  /** Label to the left of the control (settings rows). */
  inline?: boolean;
}>();
</script>

<template>
  <div class="dui-field" :class="{ inline, invalid: !!error }">
    <label v-if="label" class="label" :for="$props.for">
      {{ label }}<span v-if="required" class="required" aria-hidden="true">*</span>
    </label>
    <div class="control">
      <slot />
      <p
        v-if="error"
        :id="$props.for ? `${$props.for}-error` : undefined"
        class="error"
        role="alert"
      >
        {{ error }}
      </p>
      <p v-else-if="hint" :id="$props.for ? `${$props.for}-hint` : undefined" class="hint">
        {{ hint }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.dui-field {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1-5);
  min-width: 0;
}
.dui-field.inline {
  flex-direction: row;
  align-items: flex-start;
  gap: var(--dui-space-4);
}
.dui-field.inline .label {
  flex: 0 0 38%;
  padding-top: 0.375rem;
}
.control {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1);
  flex: 1;
  min-width: 0;
}
.label {
  font-size: var(--dui-text-sm);
  font-weight: var(--dui-weight-medium);
  color: var(--dui-text-secondary);
}
.required {
  margin-left: 2px;
  color: var(--dui-danger);
}
.hint,
.error {
  margin: 0;
  font-size: var(--dui-text-xs);
  line-height: var(--dui-leading-xs);
}
.hint {
  color: var(--dui-text-muted);
}
.error {
  color: var(--dui-danger);
}
</style>
