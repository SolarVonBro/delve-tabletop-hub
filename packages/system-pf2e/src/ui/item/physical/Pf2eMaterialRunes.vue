<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import { DuiCheckbox, DuiSelect, type SelectOption, useI18n } from '@delve/ui';
import type { BilingualLabel } from '../../../constants/index.js';
import { rec, text } from '../../../hud/shared.js';
import {
  ARMOR_POTENCY_RUNES,
  ARMOR_PROPERTY_RUNES,
  propertyRuneSlots,
  REINFORCING_RUNE_TABLE,
  RESILIENT_RUNE_SPECS,
  STRIKING_RUNE_SPECS,
  WEAPON_POTENCY_RUNES,
  WEAPON_PROPERTY_RUNES,
} from '../../../inventory/index.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import Pf2eInfo from './Pf2eInfo.vue';
import {
  choices,
  derivedOfItem,
  materialFrom,
  materialKey,
  materialOptions,
  runeSlots,
  strings,
  traitsIn,
  withRune,
} from './physicalForm.js';

/** The precious material and the runes of a weapon, of an armor and of a shield. */
const props = defineProps<{
  item: ItemDocument;
  prepared: ItemDocument;
  sys: Record<string, unknown>;
  editable: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ 'patch-system': [patch: Record<string, unknown>] }>();
const { t } = useI18n();

const type = computed(() => props.item.type);
const isShield = computed(() => type.value === 'shield');
/** A barding takes no runes. */
const isBarding = computed(() => text(props.sys.category).endsWith('-barding'));
/** The runes of a shield with a weapon in it are those of the weapon; others only take a reinforcing one. */
const takesRunes = computed(() =>
  isShield.value
    ? traitsIn(props.sys).some((trait) => trait.startsWith('integrated'))
    : !isBarding.value,
);

const material = computed(() => {
  const own = rec(props.sys.material);
  return materialKey(text(own.type) || null, text(own.grade) || null);
});
const isSpecific = computed(() => props.sys.specific === true);
/** A specific shield without a material stays so. */
const canChangeMaterial = computed(
  () => !isShield.value || !isSpecific.value || material.value !== '',
);
const setMaterial = (key: string): void =>
  emit('patch-system', { material: { ...rec(props.sys.material), ...materialFrom(key) } });

const runes = computed(() =>
  rec(isShield.value ? rec(props.sys.integrated).runes : props.sys.runes),
);
function setRunes(change: Record<string, unknown>): void {
  const next = { ...runes.value, ...change };
  emit(
    'patch-system',
    isShield.value
      ? { integrated: { ...rec(props.sys.integrated), runes: next } }
      : { runes: next },
  );
}

/** With Automatic Bonus Progression there are no fundamental runes. */
const automatic = computed(() => derivedOfItem(props.prepared).automaticPotency ?? null);
const potencies = computed<SelectOption<number>[]>(() =>
  (type.value === 'armor' ? ARMOR_POTENCY_RUNES : WEAPON_POTENCY_RUNES).map((spec, value) => ({
    value,
    label: spec?.[props.locale] ?? '—',
  })),
);
const named = (specs: Readonly<Record<string, BilingualLabel>>): SelectOption<string>[] => [
  { value: '', label: '—' },
  ...Object.entries(specs).map(([value, spec]) => ({ value, label: spec[props.locale] })),
];
/** The striking rune of a weapon, the resilient one of an armor. */
const second = computed(() =>
  type.value === 'armor'
    ? {
        key: 'resilient',
        label: t('pf2e.item.resilientRune'),
        options: named(RESILIENT_RUNE_SPECS),
      }
    : { key: 'striking', label: t('pf2e.item.strikingRune'), options: named(STRIKING_RUNE_SPECS) },
);
const reinforcing = computed(() => named(REINFORCING_RUNE_TABLE));

const property = computed(() => strings(runes.value.property));
const slots = computed(() => {
  const potency = type.value === 'armor' ? automatic.value?.defense : automatic.value?.attack;
  const count = isSpecific.value
    ? property.value.length
    : propertyRuneSlots(
        potency ?? (Number(runes.value.potency) || 0),
        text(rec(props.sys.material).type),
      );
  return runeSlots(property.value, Math.min(count, 4));
});
const propertyOptions = (own: string): SelectOption<string>[] =>
  choices(
    Object.entries(type.value === 'armor' ? ARMOR_PROPERTY_RUNES : WEAPON_PROPERTY_RUNES).map(
      ([value, { ru, en }]) => ({ value, ru, en }),
    ),
    props.locale,
    own,
  );
</script>

<template>
  <div class="pf2e-card" data-testid="pf2e-item-runes">
    <div class="pf2e-card-head">
      {{ t(isBarding ? 'pf2e.itemSheet.preciousMaterial' : 'pf2e.itemSheet.materialRunes') }}
    </div>
    <div class="pf2e-grid-2">
      <DuiSelect
        :model-value="material"
        :options="materialOptions(item, locale)"
        :label="t('pf2e.itemSheet.preciousMaterial')"
        :disabled="!editable || !canChangeMaterial"
        size="sm"
        data-testid="pf2e-item-material"
        @update:model-value="setMaterial"
      />
      <DuiSelect
        v-if="isShield"
        :model-value="text(rec(sys.runes).reinforcing)"
        :options="reinforcing"
        :label="t('pf2e.item.reinforcingRune')"
        :disabled="!editable"
        size="sm"
        data-testid="pf2e-item-reinforcing"
        @update:model-value="
          emit('patch-system', { runes: { ...rec(sys.runes), reinforcing: $event } })
        "
      />
      <template v-if="takesRunes">
        <template v-if="!automatic">
          <DuiSelect
            :model-value="Number(runes.potency) || 0"
            :options="potencies"
            :label="t('pf2e.item.potencyRune')"
            :disabled="!editable"
            size="sm"
            data-testid="pf2e-item-potency"
            @update:model-value="setRunes({ potency: $event })"
          />
          <DuiSelect
            :model-value="text(runes[second.key])"
            :options="second.options"
            :label="second.label"
            :disabled="!editable"
            size="sm"
            data-testid="pf2e-item-second-rune"
            @update:model-value="setRunes({ [second.key]: $event })"
          />
        </template>
        <DuiSelect
          v-for="slot in slots"
          :key="slot.index"
          :model-value="slot.slug"
          :options="propertyOptions(slot.slug)"
          :label="t('pf2e.itemSheet.propertyRune', { n: slot.index + 1 })"
          :disabled="!editable || slot.disabled || isSpecific"
          size="sm"
          data-testid="pf2e-item-property-rune"
          @update:model-value="setRunes({ property: withRune(property, slot.index, $event) })"
        />
      </template>
    </div>
    <div v-if="!isBarding" class="pf2e-row">
      <DuiCheckbox
        :model-value="isSpecific"
        :label="t(`pf2e.itemSheet.specific.${type}`)"
        :disabled="!editable"
        data-testid="pf2e-item-specific"
        @update:model-value="emit('patch-system', { specific: $event })"
      />
      <Pf2eInfo :text="t('pf2e.itemSheet.specificHint')" />
    </div>
  </div>
</template>
