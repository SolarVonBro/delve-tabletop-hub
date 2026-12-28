<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { DuiTextArea, useI18n } from '@delve/ui';
import type { CodeEditor } from './codeMirror.js';

/** A text with highlighting, checks and hints. The editor is large and is read when it is first shown. */
const props = withDefaults(
  defineProps<{
    modelValue: string;
    language: 'json' | 'html';
    label: string;
    fields?: readonly string[];
    kinds?: readonly string[];
    readonly?: boolean;
    autofocus?: boolean;
  }>(),
  { fields: () => [], kinds: () => [], readonly: false, autofocus: false },
);
const emit = defineEmits<{ 'update:modelValue': [text: string] }>();
const { t } = useI18n();

/** Texts of the editor itself, which it asks for by the English ones. */
const PHRASES = {
  Find: 'find',
  Replace: 'replace',
  next: 'next',
  previous: 'previous',
  all: 'all',
  'match case': 'matchCase',
  regexp: 'regexp',
  'by word': 'byWord',
  replace: 'replaceOne',
  'replace all': 'replaceAll',
  close: 'close',
  'Go to line': 'goToLine',
  go: 'go',
  'No diagnostics': 'noProblems',
  Diagnostics: 'problems',
  Completions: 'hints',
  'Fold line': 'fold',
  'Unfold line': 'unfold',
  unfold: 'unfold',
  'folded code': 'folded',
};

const host = ref<HTMLElement | null>(null);
/** `failed`: the editor could not be loaded, and a plain field does instead. */
const state = ref<'loading' | 'ready' | 'failed'>('loading');
let editor: CodeEditor | null = null;
let shown = props.modelValue;
let isGone = false;

onMounted(async () => {
  try {
    const { createCodeEditor } = await import('./codeMirror.js');
    if (isGone || !host.value) return;
    shown = props.modelValue;
    editor = createCodeEditor({
      parent: host.value,
      doc: shown,
      language: props.language,
      label: props.label,
      fields: props.fields,
      kinds: props.kinds,
      readonly: props.readonly,
      phrases: Object.fromEntries(
        Object.entries(PHRASES).map(([text, key]) => [text, t(`pf2e.rules.editor.${key}`)]),
      ),
      onChange: (text) => {
        shown = text;
        emit('update:modelValue', text);
      },
    });
    state.value = 'ready';
    if (props.autofocus) editor.focus();
  } catch {
    state.value = 'failed';
  }
});
onBeforeUnmount(() => {
  isGone = true;
  editor?.destroy();
});
watch(
  () => props.modelValue,
  (text) => {
    if (text !== shown) editor?.setText(text);
  },
);
</script>

<template>
  <div class="code" data-testid="code-editor">
    <div v-if="state !== 'failed'" ref="host" class="host" />
    <DuiTextArea
      v-else
      :model-value="modelValue"
      :readonly="readonly"
      :rows="12"
      :max-rows="24"
      :aria-label="label"
      @update:model-value="emit('update:modelValue', $event)"
    />
  </div>
</template>

<style scoped>
.code {
  min-width: 0;
  min-height: 6rem;
  overflow: hidden;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
}

.host {
  height: 100%;
}
</style>
