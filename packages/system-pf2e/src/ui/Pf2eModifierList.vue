<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import {
  DuiButton,
  DuiIconButton,
  DuiPopover,
  DuiSelect,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import { slugifyPf2e } from '../constants/index.js';
import {
  MODIFIER_TYPES,
  type ModifierType,
  type ResolvedPf2eModifier,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';
import type { Pf2eCustomModifierData } from '../schemas/index.js';
import { formatSigned, type Pf2eLocale } from './pf2eSheetHelpers.js';

/**
 * What a statistic is made of, with the modifiers that the player adds by hand
 * (`modifiers-tooltip.hbs` and `ActorPF2e#addCustomModifier` of `foundryvtt/pf2e`).
 */
const props = defineProps<{
  report: RollInspectionReport;
  title: string;
  /** Modifiers written on the actor: `system.customModifiers`. */
  stored: readonly Pf2eCustomModifierData[];
  editable: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ change: [stored: Pf2eCustomModifierData[]] }>();
const { t } = useI18n();

const open = ref(false);
const panel = ref<HTMLElement | null>(null);
const value = ref(1);
const name = ref('');
const type = ref<ModifierType | null>(null);

const rows = computed(() =>
  [...props.report.appliedModifiers, ...props.report.suppressedModifiers]
    .filter((mod) => !(mod.ignored && mod.hideIfDisabled))
    .map((mod, index) => ({
      key: `${index}-${mod.slug}`,
      mod,
      label: (props.locale === 'ru' ? mod.labelRu : mod.labelEn) || mod.label,
      off: mod.ignored,
      own: mod.source === 'actor',
    })),
);

const typeOptions = computed<SelectOption<ModifierType>[]>(() =>
  MODIFIER_TYPES.map((slug) => ({ value: slug, label: t(`pf2e.modifierTypes.${slug}`) })),
);

/** Modifiers are removed by their slug, so two of one statistic must not share it. */
function freeSlug(base: string, selector: string): string {
  const taken = new Set(props.stored.filter((m) => m.selector === selector).map((m) => m.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

function add(): void {
  if (!props.editable || !type.value) return;
  const label = name.value.trim() || t(`pf2e.modifierTypes.${type.value}`);
  const selector = props.report.selector;
  // The same name twice for one statistic is a mistake, as in the reference
  if (!props.stored.some((mod) => mod.selector === selector && mod.label === label)) {
    emit('change', [
      ...props.stored,
      {
        slug: freeSlug(slugifyPf2e(label) || 'custom', selector),
        label,
        selector,
        modifier: Math.trunc(value.value) || 1,
        type: type.value,
        ability: null,
        predicate: [],
        enabled: true,
        stackable: false,
        damageType: null,
        damageCategory: null,
        critical: null,
      },
    ]);
  }
  value.value = 1;
  name.value = '';
  type.value = null;
}

/** Initiative also shows the modifiers of its statistic, so each one is removed from where it is. */
function remove(mod: ResolvedPf2eModifier): void {
  const index = props.stored.findIndex(
    (own) => own.slug === mod.slug && own.selector === (mod.selector ?? props.report.selector),
  );
  if (!props.editable || index < 0) return;
  emit(
    'change',
    props.stored.filter((_, i) => i !== index),
  );
  // The pressed button is gone; without focus in the list Escape would close the whole sheet
  void nextTick(() => panel.value?.focus());
}
</script>

<template>
  <DuiPopover v-model:open="open" :label="title" placement="right-start">
    <template #trigger>
      <slot :open="open" :toggle="() => (open = !open)" />
    </template>
    <div ref="panel" class="list" tabindex="-1" data-testid="pf2e-modifier-list">
      <h3>{{ title }}</h3>
      <ul>
        <li v-for="row in rows" :key="row.key" :class="{ off: row.off }">
          <span class="type">{{ t(`pf2e.modifierTypes.${row.mod.type}`) }}</span>
          <span class="label">{{ row.label }}</span>
          <strong>{{ formatSigned(row.mod.modifier) }}</strong>
          <DuiIconButton
            v-if="row.own && editable"
            icon="circle-x"
            size="sm"
            :label="t('pf2e.modifiers.remove', { name: row.label })"
            data-testid="pf2e-modifier-remove"
            @click="remove(row.mod)"
          />
        </li>
        <li v-if="rows.length === 0" class="off">—</li>
      </ul>
      <form v-if="editable" @submit.prevent="add">
        <div class="value">
          <DuiIconButton
            icon="minus"
            size="sm"
            :label="t('pf2e.modifiers.decrease')"
            @click="value--"
          />
          <input
            v-model.number="value"
            type="number"
            class="pf2e-mini-num"
            :aria-label="t('pf2e.modifiers.value')"
            data-testid="pf2e-modifier-value"
          />
          <DuiIconButton
            icon="plus"
            size="sm"
            :label="t('pf2e.modifiers.increase')"
            @click="value++"
          />
        </div>
        <DuiTextField
          v-model="name"
          size="sm"
          :placeholder="t('pf2e.modifiers.name')"
          data-testid="pf2e-modifier-name"
        />
        <DuiSelect
          v-model="type"
          size="sm"
          :options="typeOptions"
          :placeholder="t('pf2e.modifiers.type')"
          data-testid="pf2e-modifier-type"
        />
        <DuiButton
          type="submit"
          variant="secondary"
          size="sm"
          :disabled="!type"
          data-testid="pf2e-modifier-add"
        >
          {{ t('pf2e.modifiers.add') }}
        </DuiButton>
      </form>
    </div>
  </DuiPopover>
</template>

<style scoped>
.list {
  outline: none;
  display: grid;
  gap: 8px;
  width: 300px;
  padding: 6px;
  font-size: 0.82rem;
}

h3 {
  margin: 0;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1rem;
}

ul {
  display: grid;
  gap: 3px;
  margin: 0;
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 24px;
}

li.off {
  color: var(--dui-text-disabled);
}

.off .label {
  text-decoration: line-through;
}

.type {
  flex: none;
  padding: 1px 5px;
  border: 1px solid var(--dui-border-brass);
  border-radius: 3px;
  background: var(--dui-panel);
  color: var(--dui-text-muted);
  font-size: 0.66rem;
}

.label {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

form {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 6px;
  align-items: center;
  padding-top: 8px;
  border-top: 1px solid var(--dui-divider);
}

form > :nth-child(3) {
  grid-column: 1 / 2;
  min-width: 120px;
}

.value {
  display: flex;
  align-items: center;
}
</style>
