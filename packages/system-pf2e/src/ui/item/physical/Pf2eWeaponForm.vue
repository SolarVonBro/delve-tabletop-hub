<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import {
  DuiCheckbox,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import {
  BASE_SHIELDS,
  BASE_WEAPONS,
  WEAPON_CATEGORIES,
  WEAPON_GROUPS,
} from '../../../constants/index.js';
import { rec, text } from '../../../hud/shared.js';
import { weaponAmmoRules } from '../../../inventory/index.js';
import { WEAPON_GROUP_LABELS } from '../../compendiumBrowserConfig.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import { traitOptions } from '../itemSheet.js';
import Pf2eTagField from '../Pf2eTagField.vue';
import Pf2eApexField from './Pf2eApexField.vue';
import Pf2eInfo from './Pf2eInfo.vue';
import Pf2eMaterialRunes from './Pf2eMaterialRunes.vue';
import Pf2eOtherTags from './Pf2eOtherTags.vue';
import {
  ammoOptions,
  choices,
  damageTypeOptions,
  derivedOfItem,
  dieOptions,
  isMagazine,
  isThrowable,
  rangeOptions,
  rangeRules,
  reloadOptions,
  sorted,
  strings,
  traitsIn,
} from './physicalForm.js';

/** Details of a weapon (`weapon-details.hbs`). */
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

const categories = computed<SelectOption<string>[]>(() =>
  WEAPON_CATEGORIES.map((c) => ({ value: c, label: t(`pf2e.character.weaponCats.${c}`) })),
);
const groupLabels = (groups: readonly string[]): SelectOption<string>[] =>
  sorted(
    groups.map((value) => ({
      value,
      label:
        (WEAPON_GROUP_LABELS as Record<string, Record<Pf2eLocale, string>>)[value]?.[
          props.locale
        ] ?? value,
    })),
    props.locale,
  );
const groups = computed(() => [{ value: '', label: '—' }, ...groupLabels(WEAPON_GROUPS)]);
const baseTypes = computed(() =>
  choices([...BASE_WEAPONS, ...BASE_SHIELDS], props.locale, text(props.sys.baseItem)),
);

// Range and ammunition
const range = computed(() => rangeRules(props.sys));
const ranges = computed(() =>
  rangeOptions(props.sys, { none: t('pf2e.itemSheet.noRange'), feet: t('pf2e.itemSheet.feet') }),
);
const reload = computed(() => text(props.sys.reload) || '-');
const reloads = computed(() => reloadOptions(reload.value, t('pf2e.itemSheet.oneMinute')));
const ammo = computed(() => weaponAmmoRules(props.item));
const ammoTypes = computed(() =>
  ammoOptions(props.locale, {
    any: t('pf2e.itemSheet.anyAmmo'),
    weaponSpecific: t('pf2e.itemSheet.ammoGroups.weaponSpecific'),
    weapons: t('pf2e.itemSheet.ammoGroups.weapons'),
  }),
);
function setAmmo(change: Record<string, unknown>): void {
  const { baseType = null, builtIn = false } = ammo.value ?? {};
  emit('patch-system', {
    ammo: { baseType, builtIn, capacity: null, ...rec(props.sys.ammo), ...change },
  });
}
const hasCapacity = computed(
  () => ammo.value?.capacity !== null && !isMagazine(ammo.value?.baseType ?? ''),
);
/** What the game counts with, where runes, rules or the owner have changed the number of the document. */
const adjusted = (now: unknown, own: unknown): string | undefined =>
  now === undefined || now === null || Number(now) === Number(own)
    ? undefined
    : t('pf2e.itemSheet.now', { value: String(now) });

// Damage
const damage = computed(() => rec(props.sys.damage));
const damageTypes = computed(() => damageTypeOptions(props.locale, { bleed: false }));
const persistentTypes = computed(() => damageTypeOptions(props.locale));
const persistent = computed(() => {
  const own = rec(damage.value.persistent);
  return {
    number: Number(own.number) || 0,
    faces: Number(own.faces) || null,
    type: text(own.type) || text(damage.value.damageType),
  };
});
function setPersistent(
  change: Partial<{ number: number; faces: number | null; type: string }>,
): void {
  const next = { ...persistent.value, ...change };
  // Without a number there is no persistent damage; the die or the type alone give one
  const isWiped = change.number !== undefined && change.number < 1;
  emit('patch-nested', 'damage', {
    persistent: isWiped ? null : { ...next, number: Math.max(1, next.number) },
  });
}

// Modular weapons
const isModular = computed(() => traitsIn(props.sys).includes('modular'));
const forms = computed(() =>
  (Array.isArray(props.sys.modular) ? props.sys.modular : []).map((raw) => {
    const form = rec(raw);
    return { damageType: text(form.damageType), traits: strings(form.traits) };
  }),
);
const setForm = (index: number, change: Record<string, unknown>): void =>
  emit('patch-system', {
    modular: forms.value.map((form, i) => (i === index ? { ...form, ...change } : form)),
  });

// Combination weapons
const isCombination = computed(() => traitsIn(props.sys).includes('combination'));
const MELEE_GROUPS = [
  'axe',
  'brawling',
  'club',
  'dart',
  'flail',
  'hammer',
  'knife',
  'pick',
  'polearm',
  'shield',
  'spear',
  'sword',
];
const melee = computed(() => {
  const own = rec(props.sys.meleeUsage);
  const dealt = rec(own.damage);
  return {
    group: text(own.group) || 'knife',
    damage: { type: text(dealt.type) || 'piercing', die: text(dealt.die) || 'd4' },
    traits: strings(own.traits),
  };
});
const meleeDice = dieOptions
  .filter(({ value }) => value)
  .map(({ value, label }) => ({ value, label: `1${label}` }));
const setMelee = (change: Record<string, unknown>): void =>
  emit('patch-system', { meleeUsage: { ...melee.value, ...change } });
</script>

<template>
  <div class="pf2e-card" data-testid="pf2e-item-form-weapon">
    <div class="pf2e-card-head">{{ t('pf2e.itemSheet.basics') }}</div>
    <div class="pf2e-grid-2">
      <Pf2eApexField
        :sys="sys"
        :editable="editable"
        :locale="locale"
        @patch-system="emit('patch-system', $event)"
      />
      <DuiSelect
        :model-value="text(sys.category) || 'martial'"
        :options="categories"
        :label="t('pf2e.item.category')"
        :disabled="!editable"
        size="sm"
        @update:model-value="emit('patch-system', { category: $event })"
      />
      <DuiSelect
        :model-value="text(sys.group)"
        :options="groups"
        :label="t('pf2e.browser.weaponGroup')"
        :disabled="!editable"
        size="sm"
        @update:model-value="emit('patch-system', { group: $event || null })"
      />
      <DuiSelect
        :model-value="text(sys.baseItem)"
        :options="baseTypes"
        :label="t('pf2e.itemSheet.baseItem')"
        :disabled="!editable"
        size="sm"
        data-testid="pf2e-item-base"
        @update:model-value="emit('patch-system', { baseItem: $event || null })"
      />
      <DuiSelect
        :model-value="range.mandatoryMelee ? 0 : Number(sys.range) || 0"
        :options="ranges"
        :label="t('pf2e.item.range')"
        :hint="range.mandatoryMelee ? t('pf2e.itemSheet.mandatoryMelee') : undefined"
        :disabled="!editable || range.mandatoryMelee"
        size="sm"
        data-testid="pf2e-item-range"
        @update:model-value="emit('patch-system', { range: $event || null })"
      />
      <template v-if="Number(sys.range) > 0">
        <DuiSelect
          :model-value="reload"
          :options="reloads"
          :label="t('pf2e.character.reload')"
          :disabled="!editable"
          size="sm"
          data-testid="pf2e-item-reload"
          @update:model-value="emit('patch-system', { reload: $event })"
        />
        <template v-if="ammo">
          <DuiSelect
            v-if="!ammo.builtIn"
            :model-value="ammo.baseType ?? ''"
            :options="ammoTypes"
            :label="t('pf2e.itemSheet.ammoType')"
            :disabled="!editable"
            size="sm"
            data-testid="pf2e-item-ammo-type"
            @update:model-value="setAmmo({ baseType: $event || null })"
          />
          <DuiNumberField
            :model-value="Math.max(1, Number(sys.expend ?? 1) || 1)"
            :label="t('pf2e.itemSheet.expend')"
            :title="t('pf2e.itemSheet.expendHint')"
            :hint="adjusted(rec(prepared.system).expend, sys.expend ?? 1)"
            :disabled="!editable"
            :min="1"
            size="sm"
            @update:model-value="$event !== null && emit('patch-system', { expend: $event })"
          />
          <DuiNumberField
            v-if="hasCapacity"
            :model-value="ammo.capacity"
            :label="t('pf2e.itemSheet.capacity')"
            :disabled="!editable"
            :min="1"
            size="sm"
            @update:model-value="$event !== null && setAmmo({ capacity: $event })"
          />
        </template>
      </template>
      <DuiNumberField
        v-if="sys.group === 'bomb'"
        :model-value="Number(rec(sys.bonus).value) || 0"
        :label="t('pf2e.itemSheet.attackBonus')"
        :disabled="!editable"
        size="sm"
        data-testid="pf2e-item-bonus"
        @update:model-value="$event !== null && emit('patch-system', { bonus: { value: $event } })"
      />
    </div>
    <DuiCheckbox
      v-if="Number(sys.range) > 0 && ammo"
      :model-value="ammo.builtIn"
      :label="t('pf2e.itemSheet.builtInAmmo')"
      :disabled="!editable"
      @update:model-value="setAmmo({ builtIn: $event })"
    />
  </div>

  <Pf2eMaterialRunes
    v-if="sys.group !== 'bomb'"
    :item="item"
    :prepared="prepared"
    :sys="sys"
    :editable="editable"
    :locale="locale"
    @patch-system="emit('patch-system', $event)"
  />

  <div v-if="isModular" class="pf2e-card" data-testid="pf2e-item-modular">
    <div class="pf2e-card-head">
      {{ t('pf2e.itemSheet.modularForms') }}
      <DuiIconButton
        v-if="editable"
        icon="plus"
        size="sm"
        :label="t('pf2e.itemSheet.addForm')"
        @click="
          emit('patch-system', { modular: [...forms, { damageType: 'bludgeoning', traits: [] }] })
        "
      />
    </div>
    <span v-if="forms.length === 0" class="pf2e-muted">{{
      t('pf2e.itemSheet.modularDefault')
    }}</span>
    <div v-for="(form, i) in forms" :key="i" class="form">
      <DuiSelect
        :model-value="form.damageType"
        :options="persistentTypes"
        :aria-label="t('pf2e.item.damageType')"
        :disabled="!editable"
        size="sm"
        @update:model-value="setForm(i, { damageType: $event })"
      />
      <Pf2eTagField
        :values="form.traits"
        :options="traitOptions('weapon', locale)"
        :placeholder="t('pf2e.itemSheet.addTrait')"
        :editable="editable"
        :locale="locale"
        test-id="pf2e-item-form-traits"
        @change="setForm(i, { traits: $event })"
      />
      <DuiIconButton
        v-if="editable"
        icon="trash-2"
        size="sm"
        :label="t('pf2e.common.delete')"
        @click="emit('patch-system', { modular: forms.filter((_, at) => at !== i) })"
      />
    </div>
  </div>

  <div class="pf2e-card" data-testid="pf2e-item-damage">
    <div class="pf2e-card-head">
      {{ t('pf2e.itemSheet.damage') }}
      <Pf2eInfo :text="t('pf2e.itemSheet.damageHint')" />
    </div>
    <div class="pf2e-grid-3">
      <DuiNumberField
        :model-value="Number(damage.dice ?? 1)"
        :label="t('pf2e.item.damageDice')"
        :hint="adjusted(derivedOfItem(prepared).weapon?.effectiveDice, damage.dice ?? 1)"
        :disabled="!editable"
        :min="0"
        :max="12"
        size="sm"
        @update:model-value="$event !== null && emit('patch-nested', 'damage', { dice: $event })"
      />
      <DuiSelect
        :model-value="text(damage.die)"
        :options="dieOptions"
        :label="t('pf2e.item.die')"
        :disabled="!editable"
        size="sm"
        @update:model-value="emit('patch-nested', 'damage', { die: $event || null })"
      />
      <DuiSelect
        :model-value="text(damage.damageType) || 'slashing'"
        :options="damageTypes"
        :label="t('pf2e.item.damageType')"
        :disabled="!editable"
        size="sm"
        @update:model-value="emit('patch-nested', 'damage', { damageType: $event })"
      />
      <DuiNumberField
        :model-value="persistent.number"
        :label="t('pf2e.item.persistentDamage')"
        :disabled="!editable"
        :min="0"
        size="sm"
        data-testid="pf2e-item-persistent"
        @update:model-value="setPersistent({ number: $event ?? 0 })"
      />
      <DuiSelect
        :model-value="persistent.faces ? `d${persistent.faces}` : ''"
        :options="dieOptions"
        :label="t('pf2e.item.die')"
        :disabled="!editable"
        size="sm"
        @update:model-value="setPersistent({ faces: Number($event.slice(1)) || null })"
      />
      <DuiSelect
        :model-value="persistent.type"
        :options="persistentTypes"
        :label="t('pf2e.item.damageType')"
        :disabled="!editable"
        size="sm"
        @update:model-value="setPersistent({ type: $event })"
      />
      <DuiNumberField
        :model-value="Number(rec(sys.splashDamage).value) || 0"
        :label="t('pf2e.item.splashDamage')"
        :disabled="!editable"
        :min="0"
        size="sm"
        data-testid="pf2e-item-splash"
        @update:model-value="emit('patch-system', { splashDamage: { value: $event ?? 0 } })"
      />
    </div>
  </div>

  <div v-if="isCombination" class="pf2e-card" data-testid="pf2e-item-melee-usage">
    <div class="pf2e-card-head">
      {{ t('pf2e.itemSheet.meleeUsage') }}
      <Pf2eInfo :text="t('pf2e.itemSheet.meleeUsageHint')" />
    </div>
    <div class="pf2e-grid-3">
      <DuiSelect
        :model-value="melee.group"
        :options="groupLabels(MELEE_GROUPS)"
        :label="t('pf2e.browser.weaponGroup')"
        :disabled="!editable"
        size="sm"
        @update:model-value="setMelee({ group: $event })"
      />
      <DuiSelect
        :model-value="melee.damage.die"
        :options="meleeDice"
        :label="t('pf2e.itemSheet.baseDamage')"
        :disabled="!editable"
        size="sm"
        @update:model-value="setMelee({ damage: { ...melee.damage, die: $event } })"
      />
      <DuiSelect
        :model-value="melee.damage.type"
        :options="persistentTypes"
        :label="t('pf2e.item.damageType')"
        :disabled="!editable"
        size="sm"
        @update:model-value="setMelee({ damage: { ...melee.damage, type: $event } })"
      />
    </div>
    <Pf2eTagField
      :values="melee.traits"
      :options="traitOptions('weapon', locale)"
      :placeholder="t('pf2e.itemSheet.addTrait')"
      :editable="editable"
      :locale="locale"
      test-id="pf2e-item-melee-traits"
      @change="setMelee({ traits: $event })"
    />
  </div>

  <Pf2eOtherTags
    :item="item"
    :editable="editable"
    :locale="locale"
    @patch-system="emit('patch-system', $event)"
  />

  <div v-if="isThrowable(sys)" class="pf2e-card">
    <div class="pf2e-row">
      <DuiCheckbox
        :model-value="sys.canBeAmmo === true"
        :label="t('pf2e.itemSheet.canBeAmmo')"
        :disabled="!editable"
        data-testid="pf2e-item-can-be-ammo"
        @update:model-value="emit('patch-system', { canBeAmmo: $event })"
      />
      <Pf2eInfo :text="t('pf2e.itemSheet.canBeAmmoHint')" />
    </div>
  </div>
</template>

<style scoped>
.form {
  display: grid;
  grid-template-columns: 180px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}
</style>
