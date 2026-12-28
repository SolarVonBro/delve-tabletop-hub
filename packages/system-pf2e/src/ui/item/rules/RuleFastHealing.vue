<script setup lang="ts">
import { computed } from 'vue';
import { DuiSelect, useI18n } from '@delve/ui';
import Pf2eTagField from '../Pf2eTagField.vue';
import Pf2eRuleField from './Pf2eRuleField.vue';
import { weaknessOptions } from './ruleOptions.js';
import { stringsOf, type RuleFormEmits, type RuleFormProps } from './ruleForm.js';

/** `fast-healing.hbs` */
const props = defineProps<RuleFormProps>();
const emit = defineEmits<RuleFormEmits>();
const { t } = useI18n();

const isRegeneration = computed(() => props.rule.type === 'regeneration');
const types = computed(() =>
  ['fast-healing', 'regeneration'].map((value) => ({
    value,
    label: t(`pf2e.rules.healing.${value}`),
  })),
);
/** Each type has a field of its own; that of the other one goes. */
const setType = (type: string): void =>
  emit('change', {
    type,
    ...(type === 'regeneration' ? { details: undefined } : { deactivatedBy: undefined }),
  });
</script>

<template>
  <Pf2eRuleField
    :ctx="ctx"
    :rule="rule"
    path="value"
    kind="value"
    :label="t('pf2e.rules.fields.value')"
    @change="emit('change', $event)"
  >
    <DuiSelect
      :model-value="isRegeneration ? 'regeneration' : 'fast-healing'"
      :options="types"
      :aria-label="t('pf2e.rules.fields.type')"
      :disabled="!ctx.editable"
      size="sm"
      class="rule-short"
      data-testid="rule-type"
      @update:model-value="setType"
    />
  </Pf2eRuleField>
  <Pf2eTagField
    v-if="isRegeneration"
    :values="stringsOf(rule.deactivatedBy)"
    :options="weaknessOptions(locale)"
    :placeholder="t('pf2e.rules.addDamageType')"
    :label="t('pf2e.rules.fields.deactivatedBy')"
    :editable="ctx.editable"
    :locale="locale"
    named
    test-id="rule-deactivated-by"
    @change="emit('change', { deactivatedBy: $event })"
  />
  <Pf2eRuleField
    v-else
    :ctx="ctx"
    :rule="rule"
    path="details"
    :label="t('pf2e.rules.fields.details')"
    @change="emit('change', $event)"
  />
  <Pf2eRuleField
    :ctx="ctx"
    :rule="rule"
    path="predicate"
    kind="json"
    :label="t('pf2e.rules.fields.predicate')"
    @change="emit('change', $event)"
  />
</template>
