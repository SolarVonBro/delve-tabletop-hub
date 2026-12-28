<script setup lang="ts">
import { computed, type Component } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, DuiIconButton, DuiNumberField, useI18n, vTooltip } from '@delve/ui';
import {
  changedRule,
  defaultPriority,
  ruleFailures,
  schemaOf,
  type RawRule,
} from '../../../rules/elements/index.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import RuleActorTraits from './RuleActorTraits.vue';
import RuleAura from './RuleAura.vue';
import RuleFastHealing from './RuleFastHealing.vue';
import RuleFlatModifier from './RuleFlatModifier.vue';
import RuleGenerated from './RuleGenerated.vue';
import RuleGrantItem from './RuleGrantItem.vue';
import RuleJson from './RuleJson.vue';
import RuleTokenImage from './RuleTokenImage.vue';
import RuleTokenLight from './RuleTokenLight.vue';
import { isGenerated, type RuleChanges } from './ruleForm.js';

/** One rule element of an item (`partials/outer.hbs`). */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  item: ItemDocument;
  rule: RawRule;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  update: [rule: RawRule];
  edit: [];
  remove: [ev: MouseEvent];
  /** The handle was taken, or moved with the arrow keys. */
  grab: [ev: DragEvent];
  move: [by: -1 | 1];
}>();
const { t } = useI18n();

const OWN_FORMS: Readonly<Record<string, Component>> = {
  ActorTraits: RuleActorTraits,
  Aura: RuleAura,
  FastHealing: RuleFastHealing,
  FlatModifier: RuleFlatModifier,
  GrantItem: RuleGrantItem,
  TokenImage: RuleTokenImage,
  TokenLight: RuleTokenLight,
};
const schema = computed(() => schemaOf(props.rule));
const form = computed(() => {
  const key = String(props.rule.key);
  return OWN_FORMS[key] ?? (isGenerated(key) ? RuleGenerated : null);
});
const name = computed(() => schema.value?.name[props.locale] ?? t('pf2e.rules.unrecognized'));
const priority = computed(() =>
  typeof props.rule.priority === 'number' ? props.rule.priority : null,
);
const failures = computed(() =>
  ruleFailures(props.rule).map((it) => {
    const message = it[props.locale];
    return it.path ? `${it.path}: ${message}` : message;
  }),
);

const change = (changes: RuleChanges): void => emit('update', changedRule(props.rule, changes));
/** It is given only once the field is left: a new number at each key would move the rule about. */
const setPriority = (value: number | null): void => change({ priority: value ?? undefined });
</script>

<template>
  <section class="pf2e-card rule" :data-key="rule.key" data-testid="rule-card">
    <header>
      <button
        v-if="ctx.editable"
        type="button"
        class="handle"
        draggable="true"
        :aria-label="t('pf2e.rules.move', { name })"
        @dragstart="emit('grab', $event)"
        @keydown.up.prevent="emit('move', -1)"
        @keydown.down.prevent="emit('move', 1)"
      >
        <DuiIcon name="grip-vertical" :size="16" />
      </button>
      <h3 :class="{ unrecognized: !schema }">{{ name }}</h3>
      <span v-tooltip="t('pf2e.rules.hints.priority')" class="priority">
        <DuiIcon name="list-ordered" :size="14" />
        <DuiNumberField
          :model-value="priority"
          :placeholder="String(defaultPriority(rule))"
          :aria-label="t('pf2e.rules.priority')"
          :disabled="!ctx.editable"
          :steppers="false"
          nullable
          size="sm"
          data-testid="rule-priority"
          @update:model-value="setPriority"
        />
      </span>
      <template v-if="ctx.editable">
        <DuiIconButton
          icon="pencil"
          size="sm"
          :label="t('pf2e.rules.editJson')"
          data-testid="rule-edit"
          @click="emit('edit')"
        />
        <DuiIconButton
          icon="trash-2"
          size="sm"
          :label="t('pf2e.rules.remove')"
          data-testid="rule-remove"
          @click="emit('remove', $event)"
        />
      </template>
    </header>
    <div class="rule-fields">
      <component
        :is="form"
        v-if="form"
        :rule="rule"
        :item="item"
        :ctx="ctx"
        :locale="locale"
        @change="change"
      />
      <RuleJson
        v-else
        :rule="rule"
        :item="item"
        :ctx="ctx"
        :locale="locale"
        @replace="emit('update', $event)"
      />
    </div>
    <ul v-if="failures.length > 0" class="failures" data-testid="rule-failures">
      <li v-for="failure in failures" :key="failure">{{ failure }}</li>
    </ul>
  </section>
</template>

<style src="./rules.css"></style>
<style scoped>
.rule {
  gap: 4px;
}

header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--dui-divider);
}

h3 {
  flex: 1;
  min-width: 0;
  margin: 0;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 0.98rem;
}

h3.unrecognized {
  color: var(--dui-danger);
}

.handle {
  display: inline-flex;
  padding: 4px 2px;
  border: 0;
  background: none;
  color: var(--dui-text-muted);
  cursor: grab;
}

.priority {
  display: inline-flex;
  flex: none;
  align-items: center;
  width: 5.5rem;
  gap: 6px;
  color: var(--dui-text-muted);
}

.failures {
  display: grid;
  gap: 2px;
  margin: 6px 0 0;
  padding: 6px 10px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-danger-soft);
  color: var(--dui-danger);
  font-size: var(--dui-text-sm);
  list-style: none;
}
</style>
