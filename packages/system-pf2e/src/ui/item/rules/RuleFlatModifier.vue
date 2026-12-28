<script setup lang="ts">
import { computed } from 'vue';
import { DuiCheckbox, DuiSelect, useI18n } from '@delve/ui';
import { fieldValue } from '../../../rules/elements/index.js';
import Pf2eTagField from '../Pf2eTagField.vue';
import Pf2eRuleField from './Pf2eRuleField.vue';
import { attributeOptions } from './ruleOptions.js';
import {
  isDamageSelector,
  modifierTypeChanges,
  modifierTypeOptions,
  selectorChanges,
  stringsOf,
  type RuleFormEmits,
  type RuleFormProps,
} from './ruleForm.js';

/** `flat-modifier.hbs` */
const props = defineProps<RuleFormProps>();
const emit = defineEmits<RuleFormEmits>();
const { t } = useI18n();

const selectors = computed(() => stringsOf(props.rule.selector));
const isDamage = computed(() => selectors.value.some(isDamageSelector));
const type = computed(() => String(fieldValue(props.rule, 'type')));
const types = computed(() =>
  modifierTypeOptions(t, Boolean(props.ctx.getSystemSetting?.('automaticBonusProgression'))),
);
const categories = computed(() => [
  { value: '', label: t('pf2e.rules.noCategory') },
  ...['persistent', 'precision', 'splash'].map((value) => ({
    value,
    label: t(`pf2e.item.damageCategories.${value}`),
  })),
]);
const criticals = computed(() =>
  ['null', 'false', 'true'].map((value) => ({ value, label: t(`pf2e.rules.critical.${value}`) })),
);
</script>

<template>
  <Pf2eRuleField
    :ctx="ctx"
    :rule="rule"
    path="label"
    :label="t('pf2e.rules.fields.label')"
    :placeholder="item.name"
    @change="emit('change', $event)"
  >
    <DuiCheckbox
      :model-value="rule.hideIfDisabled === true"
      :label="t('pf2e.rules.fields.hideIfDisabled')"
      :disabled="!ctx.editable"
      @update:model-value="emit('change', { hideIfDisabled: $event })"
    />
  </Pf2eRuleField>
  <Pf2eTagField
    :values="selectors"
    :placeholder="t('pf2e.rules.addSelector')"
    :label="t('pf2e.rules.fields.selector')"
    :editable="ctx.editable"
    :locale="locale"
    sentences
    test-id="rule-selector"
    @change="emit('change', selectorChanges($event))"
  />
  <div class="rule-row">
    <template v-if="type === 'ability'">
      <span class="rule-label">{{ t('pf2e.rules.fields.value') }}</span>
      <DuiSelect
        :model-value="String(rule.ability ?? '')"
        :options="attributeOptions(locale)"
        :aria-label="t('pf2e.rules.fields.ability')"
        :disabled="!ctx.editable"
        size="sm"
        class="rule-grow"
        data-testid="rule-ability"
        @update:model-value="emit('change', { ability: $event })"
      />
      <DuiCheckbox
        :model-value="rule.force === true"
        :label="t('pf2e.rules.forceModifier')"
        :disabled="!ctx.editable"
        @update:model-value="emit('change', { force: $event })"
      />
    </template>
    <Pf2eRuleField
      v-else
      :ctx="ctx"
      :rule="rule"
      path="value"
      kind="value"
      class="rule-grow"
      :label="t('pf2e.rules.fields.value')"
      @change="emit('change', $event)"
    />
    <DuiSelect
      :model-value="type"
      :options="types"
      :aria-label="t('pf2e.rules.fields.type')"
      :disabled="!ctx.editable"
      size="sm"
      class="rule-short"
      data-testid="rule-type"
      @update:model-value="emit('change', modifierTypeChanges(rule, $event))"
    />
  </div>
  <Pf2eRuleField
    v-if="isDamage"
    :ctx="ctx"
    :rule="rule"
    path="damageType"
    :label="t('pf2e.rules.fields.damageType')"
    data-testid="rule-damage"
    @change="emit('change', $event)"
  >
    <DuiSelect
      :model-value="String(rule.damageCategory ?? '')"
      :options="categories"
      :aria-label="t('pf2e.rules.fields.damageCategory')"
      :disabled="!ctx.editable"
      size="sm"
      class="rule-short"
      data-testid="rule-damage-category"
      @update:model-value="emit('change', { damageCategory: $event || undefined })"
    />
    <DuiSelect
      :model-value="String(rule.critical ?? null)"
      :options="criticals"
      :aria-label="t('pf2e.rules.fields.critical')"
      :disabled="!ctx.editable"
      size="sm"
      class="rule-short"
      data-testid="rule-critical"
      @update:model-value="
        emit('change', { critical: $event === 'null' ? undefined : $event === 'true' })
      "
    />
  </Pf2eRuleField>
  <Pf2eRuleField
    :ctx="ctx"
    :rule="rule"
    path="predicate"
    kind="json"
    :label="t('pf2e.rules.fields.predicate')"
    @change="emit('change', $event)"
  />
</template>
