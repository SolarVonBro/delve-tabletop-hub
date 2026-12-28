<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { DuiTextArea, pushToast, useI18n } from '@delve/ui';
import { isObject, type RawRule } from '../../../rules/elements/index.js';
import type { RuleFormProps } from './ruleForm.js';

/** A rule without a form of its own is written as JSON (`default.hbs`). */
const props = defineProps<RuleFormProps>();
const emit = defineEmits<{ replace: [rule: RawRule] }>();
const { t } = useI18n();

const stored = computed(() => JSON.stringify(props.rule, null, 2));
const draft = ref(stored.value);
watch(stored, (text) => (draft.value = text));

function commit(): void {
  if (!props.ctx.editable || draft.value === stored.value) return;
  try {
    const rule: unknown = JSON.parse(draft.value);
    if (isObject(rule)) emit('replace', rule);
    else draft.value = stored.value;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    pushToast({ tone: 'danger', title: t('pf2e.rules.syntaxError', { message }) });
  }
}
const rows = computed(() => Math.min(14, stored.value.split('\n').length));
</script>

<template>
  <DuiTextArea
    v-model="draft"
    class="json"
    :rows="rows"
    :max-rows="14"
    :disabled="!ctx.editable"
    spellcheck="false"
    data-testid="rule-json"
    @change="commit"
  />
</template>

<style scoped>
.json :deep(textarea) {
  font-family: var(--dui-font-mono);
  font-size: var(--dui-text-xs);
}
</style>
