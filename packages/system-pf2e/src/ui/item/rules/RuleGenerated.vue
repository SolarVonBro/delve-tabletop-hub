<script setup lang="ts">
import { computed } from 'vue';
import { DuiCheckbox, DuiSelect, useI18n } from '@delve/ui';
import { fieldValue, schemaOf, type RuleField } from '../../../rules/elements/index.js';
import Pf2eInfo from '../physical/Pf2eInfo.vue';
import Pf2eTagField from '../Pf2eTagField.vue';
import Pf2eRuleField from './Pf2eRuleField.vue';
import { isShown, stringsOf, type RuleFormEmits, type RuleFormProps } from './ruleForm.js';

/** A form made from the fields of the rule (`autogenForms`). */
const props = defineProps<RuleFormProps>();
const emit = defineEmits<RuleFormEmits>();
const { t } = useI18n();

const HINTS: Readonly<Record<string, string>> = {
  force: 'force',
  visibility: 'visibility',
  uuid: 'tokenUuid',
};
const key = computed(() => String(props.rule.key));

const choicesOf = (field: RuleField): readonly string[] =>
  'choices' in field && field.choices ? field.choices.map(String) : [];

const fields = computed(() =>
  Object.entries(schemaOf(props.rule)?.fields ?? {})
    .filter(([path]) => isShown(key.value, path))
    .map(([path, field]) => {
      const isList = field.kind === 'array';
      const choices = choicesOf(field.kind === 'array' ? field.of : field);
      return {
        path,
        field,
        kind: isList ? (choices.length > 0 ? 'set' : 'tags') : choices.length > 0 ? 'select' : '',
        label: t(`pf2e.rules.fields.${path === 'uuid' ? 'tokenUuid' : path}`),
        hint: HINTS[path] && t(`pf2e.rules.hints.${HINTS[path]}`),
        options: [
          ...(!isList && field.nullable ? [{ value: '', label: t('pf2e.rules.noChoice') }] : []),
          ...choices.map((value) => ({ value, label: t(`pf2e.rules.choices.${value}`) })),
        ],
      };
    }),
);

const isOn = (path: string, value: string): boolean =>
  stringsOf(fieldValue(props.rule, path)).includes(value);
function toggle(path: string, value: string, on: boolean): void {
  const others = stringsOf(fieldValue(props.rule, path)).filter((it) => it !== value);
  emit('change', { [path]: on ? [...others, value] : others });
}
</script>

<template>
  <template v-for="it in fields" :key="it.path">
    <DuiCheckbox
      v-if="it.field.kind === 'boolean'"
      :model-value="fieldValue(rule, it.path) === true"
      :label="it.label"
      :description="it.hint"
      :disabled="!ctx.editable"
      @update:model-value="emit('change', { [it.path]: $event })"
    />
    <div v-else-if="it.kind === 'select'" class="rule-row">
      <span class="rule-label">
        {{ it.label }}
        <Pf2eInfo v-if="it.hint" :text="it.hint" />
      </span>
      <DuiSelect
        :model-value="String(fieldValue(rule, it.path) ?? '')"
        :options="it.options"
        :aria-label="it.label"
        :disabled="!ctx.editable"
        size="sm"
        class="rule-grow"
        :data-testid="`rule-${it.path}`"
        @update:model-value="emit('change', { [it.path]: $event || undefined })"
      />
    </div>
    <div v-else-if="it.kind === 'set'" class="rule-row set">
      <span class="rule-label">{{ it.label }}</span>
      <DuiCheckbox
        v-for="option in it.options"
        :key="option.value"
        :model-value="isOn(it.path, option.value)"
        :label="option.label"
        :disabled="!ctx.editable"
        @update:model-value="toggle(it.path, option.value, $event)"
      />
    </div>
    <Pf2eTagField
      v-else-if="it.kind === 'tags'"
      :values="stringsOf(fieldValue(rule, it.path))"
      :placeholder="t('pf2e.rules.addSelector')"
      :label="it.label"
      :editable="ctx.editable"
      :locale="locale"
      sentences
      :test-id="`rule-${it.path}`"
      @change="emit('change', { [it.path]: $event })"
    />
    <Pf2eRuleField
      v-else
      :ctx="ctx"
      :rule="rule"
      :path="it.path"
      :kind="
        it.field.kind === 'value'
          ? 'value'
          : it.field.kind === 'string' && it.field.html
            ? 'html'
            : 'text'
      "
      :label="it.label"
      :hint="it.hint"
      :placeholder="it.path === 'label' ? item.name : undefined"
      @change="emit('change', $event)"
    />
  </template>
  <Pf2eRuleField
    :ctx="ctx"
    :rule="rule"
    path="predicate"
    kind="json"
    placeholder="[]"
    :label="t('pf2e.rules.fields.predicate')"
    @change="emit('change', $event)"
  />
</template>

<style scoped>
.set {
  flex-wrap: wrap;
}
</style>
