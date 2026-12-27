<script setup lang="ts">
import { computed } from 'vue';
import { DuiSelect, DuiSwitch, useI18n, type SelectOption } from '@delve/ui';
import type { CharacterDerivedData } from '../../actors/index.js';
import type { MagicTradition, SpellcastingType } from '../../constants/index.js';
import { MAX_RANK } from '../../spells/index.js';
import { getAttributeOptions, getTraditionOptions, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import type { EntrySettings } from './spellSheet.js';

/** Settings of a spellcasting entry, in its dialog and on its own sheet. */
const props = defineProps<{
  settings: EntrySettings;
  /** Class DCs of a character; `null` = a creature, whose numbers are written by hand. */
  classDCs: CharacterDerivedData['classDCs'] | null;
  /** The type of an existing entry stays: its spells are kept in the way of that type. */
  isNew: boolean;
  editable: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ change: [patch: Partial<EntrySettings>] }>();
const { t } = useI18n();

// Rituals belong to no entry, and scrolls and wands of a character need none
const TYPES = ['prepared', 'spontaneous', 'innate', 'focus'] as const;
const typeOptions = computed<SelectOption<SpellcastingType>[]>(() => {
  const withItems = props.classDCs === null || props.settings.preparedType === 'items';
  return [...TYPES, ...(withItems ? (['items'] as const) : [])].map((value) => ({
    value,
    label: t(`pf2e.character.castingTypes.${value}`),
  }));
});
const validItemOptions = computed<SelectOption<'' | 'scroll'>[]>(() => [
  { value: '', label: t('pf2e.spellbook.allItems') },
  { value: 'scroll', label: t('pf2e.spellbook.scrollsOnly') },
]);
const traditionOptions = computed<SelectOption<MagicTradition | ''>[]>(() => [
  ...(props.settings.preparedType === 'items'
    ? [{ value: '' as const, label: t('pf2e.spellbook.traditionOfSpell') }]
    : []),
  ...getTraditionOptions(props.locale),
]);
const trained = computed(() => (props.classDCs ?? []).filter(({ rank }) => rank > 0));
const className = (dc: { labelRu: string; labelEn: string }): string =>
  props.locale === 'ru' ? dc.labelRu : dc.labelEn;
const statisticOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.proficiency.spellcasting') },
  ...trained.value.map((dc) => ({
    value: dc.slug,
    label: t('pf2e.spellbook.classDc', { name: className(dc) }),
  })),
]);
const rankOptions = computed<SelectOption<string>[]>(() => [
  {
    value: '',
    label: t(props.classDCs ? 'pf2e.spellbook.byLevel' : 'pf2e.spellbook.byLevelCreature'),
  },
  ...Array.from({ length: MAX_RANK }, (_, i) => ({
    value: String(i + 1),
    label: t('pf2e.spellbook.rank', { n: i + 1 }),
  })),
]);
const source = computed(
  () => trained.value.find((dc) => dc.slug === props.settings.proficiencySlug) ?? null,
);

function setType(preparedType: SpellcastingType): void {
  const { preparedType: own, tradition } = props.settings;
  emit('change', {
    preparedType,
    ...(preparedType === 'innate' && own !== 'innate' ? { attribute: 'cha' } : {}),
    tradition: preparedType === 'items' ? null : (tradition ?? 'arcane'),
  });
}
function setStatistic(proficiencySlug: string): void {
  const dc = trained.value.find((it) => it.slug === proficiencySlug);
  emit('change', { proficiencySlug, ...(dc ? { attribute: dc.attribute } : {}) });
}
</script>

<template>
  <div class="entry-form">
    <h4>{{ t('pf2e.spellbook.preparation') }}</h4>
    <DuiSelect
      :model-value="settings.preparedType"
      :options="typeOptions"
      :label="t('pf2e.spellbook.type')"
      :disabled="!editable || !isNew"
      inline
      data-testid="pf2e-entry-type"
      @update:model-value="setType($event)"
    />
    <DuiSwitch
      v-if="settings.preparedType === 'prepared'"
      :model-value="settings.flexible"
      :label="t('pf2e.spellbook.flexible')"
      :disabled="!editable"
      data-testid="pf2e-entry-flexible"
      @update:model-value="emit('change', { flexible: $event })"
    />
    <DuiSelect
      v-if="settings.preparedType === 'items'"
      :model-value="settings.validItems"
      :options="validItemOptions"
      :label="t('pf2e.spellbook.validItems')"
      :disabled="!editable"
      inline
      data-testid="pf2e-entry-valid-items"
      @update:model-value="emit('change', { validItems: $event })"
    />
    <h4>{{ t('pf2e.spellbook.casting') }}</h4>
    <DuiSelect
      v-if="classDCs"
      :model-value="source?.slug ?? ''"
      :options="statisticOptions"
      :label="t('pf2e.spellbook.proficiency')"
      :hint="t('pf2e.spellbook.proficiencyHint')"
      :disabled="!editable"
      inline
      data-testid="pf2e-entry-statistic"
      @update:model-value="setStatistic($event)"
    />
    <DuiSelect
      :model-value="settings.tradition ?? ''"
      :options="traditionOptions"
      :label="t('pf2e.item.tradition')"
      :disabled="!editable"
      inline
      data-testid="pf2e-entry-tradition"
      @update:model-value="emit('change', { tradition: $event || null })"
    />
    <DuiSelect
      :model-value="source?.attribute ?? settings.attribute"
      :options="getAttributeOptions(locale)"
      :label="t('pf2e.spellbook.attribute')"
      :hint="source ? t('pf2e.spellbook.attributeSetBy', { name: className(source) }) : undefined"
      :disabled="!editable || source !== null"
      inline
      data-testid="pf2e-entry-attribute"
      @update:model-value="emit('change', { attribute: $event })"
    />
    <DuiSelect
      :model-value="String(settings.autoHeightenRank ?? '')"
      :options="rankOptions"
      :label="t('pf2e.spellbook.autoRank')"
      :disabled="!editable"
      inline
      data-testid="pf2e-entry-auto-rank"
      @update:model-value="emit('change', { autoHeightenRank: Number($event) || null })"
    />
    <slot />
  </div>
</template>

<style scoped>
.entry-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

h4 {
  margin: 4px 0 0;
  padding-bottom: 2px;
  border-bottom: 1px solid var(--dui-divider);
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 0.95rem;
}
</style>
