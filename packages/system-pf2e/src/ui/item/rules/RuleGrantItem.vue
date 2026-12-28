<script setup lang="ts">
import { computed } from 'vue';
import { DuiCheckbox, useI18n } from '@delve/ui';
import { fieldValue } from '../../../rules/elements/index.js';
import { itemImageUrl } from '../itemSheet.js';
import { useReferences } from '../references.js';
import Pf2eRuleField from './Pf2eRuleField.vue';
import type { RuleFormEmits, RuleFormProps } from './ruleForm.js';

/** `grant-item.hbs` */
const props = defineProps<RuleFormProps>();
const emit = defineEmits<RuleFormEmits>();
const { t } = useI18n();

const uuid = computed(() => (typeof props.rule.uuid === 'string' ? props.rule.uuid : ''));
const { find } = useReferences(
  props.ctx,
  () => (uuid.value && !uuid.value.includes('{') ? [uuid.value] : []),
  () => props.locale,
);
const granted = computed(() => (uuid.value ? find.value(uuid.value) : null));
</script>

<template>
  <Pf2eRuleField
    :ctx="ctx"
    :rule="rule"
    path="uuid"
    :label="t('pf2e.rules.fields.uuid')"
    @change="emit('change', $event)"
  >
    <button
      v-if="granted"
      type="button"
      class="rule-link"
      :disabled="!ctx.viewItem"
      :title="t('pf2e.itemSheet.openItem', { name: granted.name })"
      data-testid="rule-granted"
      @click="ctx.viewItem?.(uuid)"
    >
      <img :src="itemImageUrl(ctx, granted.img, 'feat')" alt="" class="pf2e-entity-icon" />
      {{ granted.name }}
    </button>
  </Pf2eRuleField>
  <Pf2eRuleField
    :ctx="ctx"
    :rule="rule"
    path="predicate"
    kind="json"
    :label="t('pf2e.rules.fields.predicate')"
    @change="emit('change', $event)"
  />
  <DuiCheckbox
    v-for="path in ['allowDuplicate', 'reevaluateOnUpdate'] as const"
    :key="path"
    :model-value="fieldValue(rule, path) === true"
    :label="t(`pf2e.rules.fields.${path}`)"
    :disabled="!ctx.editable"
    @update:model-value="emit('change', { [path]: $event })"
  />
</template>
