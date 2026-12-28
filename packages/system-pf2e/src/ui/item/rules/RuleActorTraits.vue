<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '@delve/ui';
import Pf2eTagField from '../Pf2eTagField.vue';
import Pf2eRuleField from './Pf2eRuleField.vue';
import { creatureTraitOptions } from './ruleOptions.js';
import { stringsOf, type RuleFormEmits, type RuleFormProps } from './ruleForm.js';

/** `actor-traits.hbs` */
const props = defineProps<RuleFormProps>();
const emit = defineEmits<RuleFormEmits>();
const { t } = useI18n();
const options = computed(() => creatureTraitOptions(props.locale));
</script>

<template>
  <Pf2eTagField
    v-for="path in ['add', 'remove'] as const"
    :key="path"
    :values="stringsOf(rule[path])"
    :options="options"
    :placeholder="t('pf2e.rules.addTrait')"
    :label="t(`pf2e.rules.fields.${path}`)"
    :editable="ctx.editable"
    :locale="locale"
    custom
    :test-id="`rule-${path}`"
    @change="emit('change', { [path]: $event })"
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
