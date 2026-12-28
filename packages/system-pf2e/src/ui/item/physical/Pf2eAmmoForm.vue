<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import { DuiCheckbox, DuiNumberField, DuiSelect, type SelectOption, useI18n } from '@delve/ui';
import { rec, text } from '../../../hud/shared.js';
import { AMMO_TYPES } from '../../../inventory/index.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import Pf2eTagField from '../Pf2eTagField.vue';
import Pf2eInfo from './Pf2eInfo.vue';
import { ammoOptions, isMagazine, sorted, strings } from './physicalForm.js';

/** Details of ammunition (`ammo-details.hbs`). */
const props = defineProps<{
  item: ItemDocument;
  sys: Record<string, unknown>;
  /** Loaded into a weapon: what it is can no longer be changed. */
  attached: boolean;
  editable: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-nested': [key: string, patch: Record<string, unknown>];
}>();
const { t } = useI18n();

const isSpecial = computed(() => Array.isArray(props.sys.craftableAs));
const baseItem = computed(() => text(props.sys.baseItem));
/** Special ammunition is of no kind until it is chosen; ordinary one always is of some. */
const setSpecial = (on: boolean): void =>
  emit(
    'patch-system',
    on
      ? { craftableAs: [], baseItem: null }
      : { craftableAs: null, baseItem: baseItem.value || 'arrows' },
  );

const types = computed(() =>
  ammoOptions(props.locale, {
    any: '—',
    weaponSpecific: t('pf2e.itemSheet.ammoGroups.weaponSpecific'),
  }),
);
function setBase(slug: string): void {
  const isOfKinds = strings(props.sys.craftableAs).length > 0;
  const magazine = isOfKinds ? 0 : (AMMO_TYPES[slug]?.magazine ?? 0);
  const own = rec(props.sys.uses);
  emit('patch-system', {
    baseItem: slug || null,
    // A magazine is full of shots; a loose piece is used up at once
    uses:
      magazine > 0 && !isMagazine(baseItem.value)
        ? { ...own, value: magazine, max: magazine }
        : magazine > 0
          ? own
          : { ...own, value: 1, max: 1 },
  });
}

const craftable = computed<SelectOption<string>[]>(() =>
  sorted(
    Object.values(AMMO_TYPES)
      .filter((it) => it.magazine === 0 && !it.parent)
      .map((it) => ({ value: it.slug, label: it[props.locale] })),
    props.locale,
  ),
);
const uses = computed(() => rec(props.sys.uses));
</script>

<template>
  <div class="pf2e-card" data-testid="pf2e-item-form-ammo">
    <div class="pf2e-card-head">{{ t('pf2e.itemSheet.basics') }}</div>
    <div class="pf2e-row">
      <DuiCheckbox
        :model-value="isSpecial"
        :label="t('pf2e.itemSheet.specialAmmo')"
        :disabled="!editable || attached"
        data-testid="pf2e-item-special-ammo"
        @update:model-value="setSpecial"
      />
      <Pf2eInfo :text="t('pf2e.itemSheet.specialAmmoHint')" />
    </div>
    <div v-if="isSpecial" class="craftable">
      <span class="pf2e-row pf2e-muted">
        {{ t('pf2e.itemSheet.craftableAs') }}
        <Pf2eInfo :text="t('pf2e.itemSheet.craftableAsHint')" />
      </span>
      <Pf2eTagField
        :values="strings(sys.craftableAs)"
        :options="craftable"
        :placeholder="t('pf2e.itemSheet.anyKind')"
        :editable="editable && !attached"
        :locale="locale"
        test-id="pf2e-item-craftable"
        @change="emit('patch-system', { craftableAs: $event })"
      />
    </div>
    <div class="pf2e-grid-3">
      <DuiSelect
        :model-value="baseItem"
        :options="types"
        :label="t('pf2e.itemSheet.ammoType')"
        :disabled="!editable || attached"
        size="sm"
        data-testid="pf2e-item-ammo-type"
        @update:model-value="setBase"
      />
      <template v-if="isMagazine(baseItem)">
        <DuiNumberField
          :model-value="Number(uses.value ?? 1)"
          :label="t('pf2e.item.usesRemaining')"
          :disabled="!editable"
          :min="0"
          size="sm"
          data-testid="pf2e-item-uses"
          @update:model-value="$event !== null && emit('patch-nested', 'uses', { value: $event })"
        />
        <DuiNumberField
          :model-value="Number(uses.max ?? 1)"
          :label="t('pf2e.item.maxUses')"
          :disabled="!editable"
          :min="1"
          size="sm"
          @update:model-value="$event !== null && emit('patch-nested', 'uses', { max: $event })"
        />
      </template>
    </div>
    <DuiCheckbox
      :model-value="uses.autoDestroy !== false"
      :label="t('pf2e.item.autoDestroy')"
      :disabled="!editable"
      @update:model-value="emit('patch-nested', 'uses', { autoDestroy: $event })"
    />
  </div>
</template>

<style scoped>
.craftable {
  display: grid;
  gap: 4px;
}
</style>
