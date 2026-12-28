<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiColorPicker,
  DuiFilePicker,
  DuiNumberField,
  DuiSlider,
  DuiTextField,
  pushToast,
  useI18n,
} from '@delve/ui';
import { fieldValue, type RawRule } from '../../../rules/elements/index.js';
import Pf2eInfo from '../physical/Pf2eInfo.vue';
import Pf2eCodeEditor from './Pf2eCodeEditor.vue';
import { asNumber, parseJson, shownText, type RuleChanges } from './ruleForm.js';

/** One field of a rule. What is typed is taken over once the field is left, as in Foundry. */
const props = withDefaults(
  defineProps<{
    ctx: SheetContext<ItemDocument>;
    rule: RawRule;
    path: string;
    label: string;
    /** `value`: a number, a formula or an object; `json`: a predicate. */
    kind?: 'text' | 'value' | 'json' | 'number' | 'slider' | 'color' | 'file' | 'html';
    hint?: string;
    placeholder?: string;
    min?: number;
    max?: number;
    step?: number;
    /** Where the slider stands while the rule says nothing. */
    fallback?: number;
    accept?: 'image' | 'video' | 'all';
    disabled?: boolean;
  }>(),
  {
    kind: 'text',
    hint: undefined,
    placeholder: undefined,
    min: undefined,
    max: undefined,
    step: 1,
    fallback: 0,
    accept: 'image',
    disabled: false,
  },
);
const emit = defineEmits<{ change: [changes: RuleChanges] }>();
const { t } = useI18n();

const locked = computed(() => props.disabled || !props.ctx.editable);
const stored = computed<string | number | null>(() => {
  const value = fieldValue(props.rule, props.path);
  if (props.kind === 'slider') return asNumber(value, props.fallback);
  if (props.kind === 'number') return typeof value === 'number' ? value : null;
  return shownText(props.rule, props.path);
});
const draft = ref(stored.value);
/** What was given on last: the events of leaving a field come more than once. */
let given: string | number | null | undefined;
watch(
  () => [stored.value, props.path],
  () => {
    draft.value = stored.value;
    given = undefined;
  },
);

async function commit(): Promise<void> {
  const next = draft.value;
  if (locked.value || next === stored.value || next === given) return;
  given = next;
  let value: unknown = next === '' || next === null ? undefined : next;
  const isObject = props.kind === 'value' && /^\s*[[{]/.test(String(next));
  if (props.kind === 'json' || isObject) {
    try {
      value = parseJson(String(next));
    } catch (error) {
      // The text stays, to be corrected
      const message = error instanceof Error ? error.message : String(error);
      pushToast({ tone: 'danger', title: t('pf2e.rules.syntaxError', { message }) });
      return;
    }
  }
  emit('change', { [props.path]: value });
  await nextTick();
  // Refused or brought to its limits: the field shows what the rule says
  draft.value = stored.value;
  given = undefined;
}

const textDraft = computed({
  get: () => String(draft.value ?? ''),
  set: (text: string) => (draft.value = text),
});
// A line break belongs to a text of several lines
function onEnter(): void {
  if (props.kind !== 'html') void commit();
}

const browse = (): void =>
  props.ctx.openFilePicker?.({
    accept: props.accept,
    onPick: (src) => {
      draft.value = src;
      void commit();
    },
  });
const clear = (): void => emit('change', { [props.path]: undefined });
</script>

<template>
  <div class="field">
    <component
      :is="kind === 'html' ? 'div' : 'label'"
      class="main"
      :class="{ tall: kind === 'html' }"
      @change="commit"
      @focusout="commit"
      @keydown.enter="onEnter"
    >
      <span class="label">
        {{ label }}
        <Pf2eInfo v-if="hint" :text="hint" />
      </span>
      <span class="control">
        <DuiSlider
          v-if="kind === 'slider'"
          :model-value="Number(draft ?? 0)"
          :min="min"
          :max="max"
          :step="step"
          :disabled="locked"
          inline
          @update:model-value="draft = $event"
        />
        <template v-else-if="kind === 'color'">
          <DuiColorPicker v-model="textDraft" :disabled="locked" />
          <button
            v-if="textDraft && !locked"
            type="button"
            class="pf2e-cond-btn"
            :aria-label="t('pf2e.rules.clear', { name: label })"
            @click="clear"
          >
            ×
          </button>
        </template>
        <DuiFilePicker
          v-else-if="kind === 'file'"
          v-model="textDraft"
          :disabled="locked"
          :on-browse="ctx.openFilePicker ? browse : undefined"
        />
        <DuiNumberField
          v-else-if="kind === 'number'"
          :model-value="typeof draft === 'number' ? draft : null"
          :min="min"
          :max="max"
          :step="step"
          :placeholder="placeholder"
          :disabled="locked"
          nullable
          size="sm"
          @update:model-value="draft = $event"
        />
        <Pf2eCodeEditor
          v-else-if="kind === 'html'"
          v-model="textDraft"
          language="html"
          :label="label"
          :readonly="locked"
        />
        <DuiTextField
          v-else
          v-model="textDraft"
          :placeholder="placeholder ?? (kind === 'json' ? '[ ]' : undefined)"
          :disabled="locked"
          size="sm"
        />
      </span>
    </component>
    <slot />
  </div>
</template>

<style scoped>
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.main {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.main.tall {
  flex-direction: column;
  align-items: stretch;
}

.main.tall .label {
  flex-basis: auto;
}

.label {
  display: inline-flex;
  flex: 0 0 var(--rule-label, 8.5rem);
  align-items: center;
  gap: 6px;
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-sm);
}

.control {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.control > :first-child {
  flex: 1 1 auto;
  min-width: 0;
}
</style>
