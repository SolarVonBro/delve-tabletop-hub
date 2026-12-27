<script setup lang="ts">
import { computed } from 'vue';
import {
  DuiButton,
  DuiCheckbox,
  DuiIconButton,
  DuiSelect,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import { DAMAGE_CATEGORIES, DAMAGE_TYPES } from '../../constants/index.js';
import { DAMAGE_MATERIALS } from '../../damage/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eTagField from './Pf2eTagField.vue';

export interface DamagePartRow {
  readonly id: string;
  readonly formula: string;
  readonly type: string;
  readonly category?: string | null;
  readonly kinds?: readonly string[];
  readonly materials?: readonly string[];
  readonly applyMod?: boolean;
  /** Added with every step of heightening. */
  readonly step?: string;
}

/** Damage of a spell or of a creature's attack: one row per part. */
const props = defineProps<{
  parts: readonly DamagePartRow[];
  locale: Pf2eLocale;
  editable: boolean;
  /** A spell also has healing, materials and the attribute modifier. */
  spell?: boolean;
  /** Shows what every part gains with a step of heightening. */
  steps?: boolean;
}>();

const emit = defineEmits<{
  add: [];
  remove: [id: string];
  update: [id: string, patch: Partial<Omit<DamagePartRow, 'id'>>];
}>();

const { t } = useI18n();

const typeOptions = computed<SelectOption<string>[]>(() =>
  DAMAGE_TYPES.map((d) => ({ value: d, label: formatTraitLabel(d, props.locale) })),
);
const categoryOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...DAMAGE_CATEGORIES.map((c) => ({ value: c, label: t(`pf2e.item.damageCategories.${c}`) })),
]);
const materialOptions = computed<SelectOption<string>[]>(() =>
  DAMAGE_MATERIALS.map((m) => ({ value: m, label: formatTraitLabel(m, props.locale) })),
);
const kindOptions = computed<SelectOption<string>[]>(() =>
  ['damage', 'healing', 'damage,healing'].map((kinds) => ({
    value: kinds,
    label: kinds
      .split(',')
      .map((kind) => t(`pf2e.item.damageKinds.${kind}`))
      .join(' + '),
  })),
);
</script>

<template>
  <div class="damage-parts">
    <div v-for="part in parts" :key="part.id" class="part">
      <DuiTextField
        :model-value="part.formula"
        :label="t('pf2e.item.damageFormula')"
        :disabled="!editable"
        size="sm"
        @update:model-value="emit('update', part.id, { formula: $event })"
      />
      <DuiSelect
        :model-value="part.type"
        :options="typeOptions"
        :label="t('pf2e.item.damageType')"
        :disabled="!editable"
        size="sm"
        @update:model-value="emit('update', part.id, { type: String($event) })"
      />
      <DuiSelect
        :model-value="part.category ?? ''"
        :options="categoryOptions"
        :label="t('pf2e.item.damageCategory')"
        :disabled="!editable"
        size="sm"
        @update:model-value="emit('update', part.id, { category: $event ? String($event) : null })"
      />
      <template v-if="spell">
        <DuiSelect
          :model-value="(part.kinds ?? ['damage']).join(',')"
          :options="kindOptions"
          :label="t('pf2e.item.damageKind')"
          :disabled="!editable"
          size="sm"
          @update:model-value="emit('update', part.id, { kinds: String($event).split(',') })"
        />
        <DuiTextField
          v-if="steps"
          :model-value="part.step ?? ''"
          :label="t('pf2e.item.heightenDamageDelta')"
          :disabled="!editable"
          size="sm"
          @update:model-value="emit('update', part.id, { step: $event })"
        />
        <DuiCheckbox
          :model-value="part.applyMod === true"
          :label="t('pf2e.item.applyMod')"
          :disabled="!editable"
          @update:model-value="emit('update', part.id, { applyMod: Boolean($event) })"
        />
        <div class="materials">
          <span class="pf2e-muted">{{ t('pf2e.item.material') }}</span>
          <Pf2eTagField
            :values="part.materials ?? []"
            :options="materialOptions"
            :placeholder="t('pf2e.itemSheet.addMaterial')"
            :editable="editable"
            :locale="locale"
            test-id="pf2e-damage-materials"
            @change="emit('update', part.id, { materials: $event })"
          />
        </div>
      </template>
      <DuiIconButton
        v-if="editable"
        class="remove"
        icon="trash-2"
        size="sm"
        :label="t('pf2e.common.delete')"
        @click="emit('remove', part.id)"
      />
    </div>
    <DuiButton v-if="editable" variant="secondary" icon="plus" size="sm" @click="emit('add')">
      {{ t('pf2e.item.addDamagePart') }}
    </DuiButton>
  </div>
</template>

<style scoped>
.damage-parts {
  display: grid;
  gap: 8px;
  justify-items: start;
}
.part {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  align-items: end;
  gap: 8px;
  width: 100%;
  padding: 8px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
}
.materials {
  display: grid;
  grid-column: 1 / -1;
  gap: 4px;
}
.remove {
  justify-self: end;
}
</style>
