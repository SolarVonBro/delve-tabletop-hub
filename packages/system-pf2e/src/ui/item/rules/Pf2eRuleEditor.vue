<script setup lang="ts">
import { computed, ref } from 'vue';
import { DuiButton, pushToast, useI18n } from '@delve/ui';
import { PF2E_RULE_KEYS, isObject, schemaOf, type RawRule } from '../../../rules/elements/index.js';
import Pf2eCodeEditor from './Pf2eCodeEditor.vue';

/** A rule element as JSON, in place of the whole tab (`rules-panel.hbs`, `.rule-editing`). */
const props = defineProps<{ rule: RawRule }>();
const emit = defineEmits<{ apply: [rule: RawRule]; close: [] }>();
const { t } = useI18n();

const text = ref(JSON.stringify(props.rule, null, 2));
const fields = computed(() => Object.keys(schemaOf(props.rule)?.fields ?? { key: null }));

function apply(): void {
  try {
    const rule: unknown = JSON.parse(text.value);
    if (!isObject(rule)) throw new Error(t('pf2e.rules.notObject'));
    emit('apply', rule);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    pushToast({ tone: 'danger', title: t('pf2e.rules.syntaxError', { message }) });
  }
}
</script>

<template>
  <div class="editing" data-testid="rule-editor">
    <Pf2eCodeEditor
      v-model="text"
      class="editor"
      language="json"
      :label="t('pf2e.rules.editJson')"
      :fields="fields"
      :kinds="PF2E_RULE_KEYS"
      autofocus
    />
    <footer>
      <DuiButton size="sm" data-testid="rule-editor-close" @click="emit('close')">
        {{ t('pf2e.rules.close') }}
      </DuiButton>
      <DuiButton size="sm" variant="primary" data-testid="rule-editor-apply" @click="apply">
        {{ t('pf2e.rules.apply') }}
      </DuiButton>
    </footer>
  </div>
</template>

<style scoped>
.editing {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.editor {
  height: min(26rem, 55vh);
}

footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
