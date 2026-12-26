<script setup lang="ts">
/** Short note of a stat block next to its number: grows with the text, Enter keeps it. */
defineProps<{
  value: string;
  placeholder: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ change: [value: string] }>();
</script>

<template>
  <textarea
    v-if="!disabled"
    class="note"
    rows="1"
    :value="value"
    :placeholder="placeholder"
    :aria-label="placeholder"
    @keydown.enter.prevent="($event.target as HTMLTextAreaElement).blur()"
    @change="emit('change', ($event.target as HTMLTextAreaElement).value.trim())"
  />
  <p v-else-if="value" class="note">{{ value }}</p>
</template>

<style scoped>
.note {
  field-sizing: content;
  box-sizing: border-box;
  width: 100%;
  min-height: 24px;
  margin: 0;
  padding: 2px 5px;
  border: 1px solid transparent;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text-secondary);
  font: inherit;
  font-size: 0.76rem;
  line-height: 1.35;
  overflow-wrap: anywhere;
  resize: none;
}

p.note {
  padding-inline: 0;
}

textarea.note:hover,
textarea.note:focus {
  border-color: var(--dui-border);
  background: var(--dui-raised);
}

.note::placeholder {
  color: var(--dui-text-muted);
}
</style>
