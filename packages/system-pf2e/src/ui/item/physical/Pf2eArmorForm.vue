<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import { DuiNumberField, DuiSelect, type SelectOption, useI18n } from '@delve/ui';
import {
  ARMOR_GROUPS,
  ARMOR_ITEM_CATEGORIES,
  BASE_ARMORS,
  BASE_SHIELDS,
} from '../../../constants/index.js';
import { rec, text } from '../../../hud/shared.js';
import { objectState } from '../../../inventory/index.js';
import { ARMOR_GROUP_LABELS } from '../../compendiumBrowserConfig.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import Pf2eApexField from './Pf2eApexField.vue';
import Pf2eMaterialRunes from './Pf2eMaterialRunes.vue';
import Pf2eOtherTags from './Pf2eOtherTags.vue';
import { choices, derivedOfItem, sorted } from './physicalForm.js';

/** Details of an armor and of a shield (`armor-details.hbs`, `shield-details.hbs`). */
const props = defineProps<{
  item: ItemDocument;
  prepared: ItemDocument;
  sys: Record<string, unknown>;
  editable: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-nested': [key: string, patch: Record<string, unknown>];
}>();
const { t } = useI18n();

const isArmor = computed(() => props.item.type === 'armor');
const isBarding = computed(() => text(props.sys.category).endsWith('-barding'));
const categories = computed<SelectOption<string>[]>(() =>
  ARMOR_ITEM_CATEGORIES.map((c) => ({ value: c, label: t(`pf2e.itemSheet.armorCategories.${c}`) })),
);
const groups = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...sorted(
    ARMOR_GROUPS.map((value) => ({ value, label: ARMOR_GROUP_LABELS[value][props.locale] })),
    props.locale,
  ),
]);
const baseTypes = computed(() =>
  choices(isArmor.value ? BASE_ARMORS : BASE_SHIELDS, props.locale, text(props.sys.baseItem)),
);

const state = computed(() => objectState(props.prepared));
/** What the game counts with, where material, runes or rules have changed the number of the document. */
const adjusted = (now: number | undefined, own: unknown): string | undefined =>
  now === undefined || now === (Number(own) || 0)
    ? undefined
    : t('pf2e.itemSheet.now', { value: String(now) });

interface NumberRow {
  readonly key: 'acBonus' | 'dexCap' | 'checkPenalty' | 'speedPenalty';
  readonly label: string;
  readonly min?: number;
  readonly max?: number;
}
const numbers = computed<NumberRow[]>(() => [
  { key: 'acBonus', label: t('pf2e.item.acBonus'), min: 0, max: isArmor.value ? 12 : 6 },
  ...(isArmor.value
    ? ([
        { key: 'dexCap', label: t('pf2e.item.dexCap'), min: 0, max: 10 },
        { key: 'checkPenalty', label: t('pf2e.item.checkPenalty'), max: 0 },
      ] as const)
    : []),
  { key: 'speedPenalty', label: t('pf2e.item.speedPenalty'), max: 0 },
]);
const nowOf = (key: NumberRow['key']): number | undefined => {
  const total = derivedOfItem(props.prepared).armor?.totalAcBonus;
  const now = key === 'acBonus' && isArmor.value ? total : rec(props.prepared.system)[key];
  return typeof now === 'number' ? now : undefined;
};
</script>

<template>
  <div class="pf2e-card" :data-testid="`pf2e-item-form-${item.type}`">
    <div class="pf2e-card-head">{{ t('pf2e.itemSheet.basics') }}</div>
    <div class="pf2e-grid-2">
      <Pf2eApexField
        :sys="sys"
        :editable="editable"
        :locale="locale"
        @patch-system="emit('patch-system', $event)"
      />
      <DuiSelect
        v-if="isArmor"
        :model-value="text(sys.category) || 'light'"
        :options="categories"
        :label="t('pf2e.item.category')"
        :disabled="!editable"
        size="sm"
        data-testid="pf2e-item-armor-category"
        @update:model-value="emit('patch-system', { category: $event })"
      />
      <DuiSelect
        v-if="isArmor && !isBarding"
        :model-value="text(sys.group)"
        :options="groups"
        :label="t('pf2e.browser.armorGroup')"
        :disabled="!editable"
        size="sm"
        @update:model-value="emit('patch-system', { group: $event || null })"
      />
      <DuiSelect
        v-if="!isBarding"
        :model-value="text(sys.baseItem)"
        :options="baseTypes"
        :label="t('pf2e.itemSheet.baseItem')"
        :disabled="!editable"
        size="sm"
        data-testid="pf2e-item-base"
        @update:model-value="emit('patch-system', { baseItem: $event || null })"
      />
      <DuiNumberField
        v-for="row in numbers"
        :key="row.key"
        :model-value="Number(sys[row.key]) || 0"
        :label="row.label"
        :hint="adjusted(nowOf(row.key), sys[row.key])"
        :disabled="!editable"
        :min="row.min"
        :max="row.max"
        size="sm"
        @update:model-value="$event !== null && emit('patch-system', { [row.key]: $event })"
      />
      <DuiNumberField
        v-if="isArmor"
        :model-value="typeof sys.strength === 'number' ? sys.strength : null"
        :label="t('pf2e.item.strengthReq')"
        :disabled="!editable"
        nullable
        :min="-5"
        :max="10"
        size="sm"
        @update:model-value="emit('patch-system', { strength: $event })"
      />
      <DuiNumberField
        :model-value="Number(sys.hardness) || 0"
        :label="t('pf2e.common.hardness')"
        :hint="adjusted(state.hardness, sys.hardness)"
        :disabled="!editable"
        :min="0"
        size="sm"
        data-testid="pf2e-item-hardness"
        @update:model-value="$event !== null && emit('patch-system', { hardness: $event })"
      />
      <DuiNumberField
        :model-value="Number(rec(sys.hp).value) || 0"
        :label="t('pf2e.itemSheet.hitPoints')"
        :disabled="!editable"
        :min="0"
        :max="state.maxHp"
        size="sm"
        data-testid="pf2e-item-hp"
        @update:model-value="$event !== null && emit('patch-nested', 'hp', { value: $event })"
      />
      <DuiNumberField
        :model-value="Number(rec(sys.hp).max) || 0"
        :label="t('pf2e.item.maxHp')"
        :hint="adjusted(state.maxHp, rec(sys.hp).max)"
        :disabled="!editable"
        :min="isArmor ? 0 : 1"
        size="sm"
        data-testid="pf2e-item-max-hp"
        @update:model-value="$event !== null && emit('patch-nested', 'hp', { max: $event })"
      />
    </div>
  </div>

  <Pf2eMaterialRunes
    :item="item"
    :prepared="prepared"
    :sys="sys"
    :editable="editable"
    :locale="locale"
    @patch-system="emit('patch-system', $event)"
  />

  <Pf2eOtherTags
    v-if="isArmor"
    :item="item"
    :editable="editable"
    :locale="locale"
    @patch-system="emit('patch-system', $event)"
  />
</template>
