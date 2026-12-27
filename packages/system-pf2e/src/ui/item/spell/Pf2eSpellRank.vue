<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import {
  DuiButton,
  DuiIconButton,
  DuiSelect,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { rec, text } from '../../../hud/shared.js';
import {
  freeRanks,
  LAYER_FIELDS,
  moveHeightenLevel,
  patchHeightenLevel,
  removeHeightenLevel,
  startingValue,
  type LayerField,
  type SpellDamagePart,
  type SpellHeightening,
  type SpellLayer,
} from '../../../magic/index.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import Pf2eDamageParts, { type DamagePartRow } from '../Pf2eDamageParts.vue';
import { traitOptions } from '../itemSheet.js';
import Pf2eTagField from '../Pf2eTagField.vue';
import Pf2eAreaField from './Pf2eAreaField.vue';
import { newDamagePart } from './spellForm.js';

/** What a spell becomes at a fixed rank (`spell-overlay.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  item: ItemDocument;
  rank: number;
  layer: SpellLayer;
  editable: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ change: [heightening: SpellHeightening | null] }>();
const { t } = useI18n();

const ranks = computed<SelectOption<number>[]>(() =>
  [...freeRanks(props.item), props.rank]
    .sort((a, b) => a - b)
    .map((value) => ({ value, label: String(value) })),
);
const has = (field: LayerField): boolean => {
  const value = props.layer[field];
  return value !== undefined && value !== null;
};
const missing = computed(() => LAYER_FIELDS.filter((field) => !has(field)));
const plain = computed(() => (['time', 'target', 'range'] as const).filter(has));

const patch = (change: Partial<Record<keyof SpellLayer, unknown>>): void =>
  emit('change', patchHeightenLevel(props.item, props.rank, change));
const drop = (field: LayerField): void =>
  patch({ [field]: undefined, ...(field === 'damage' ? { heightening: undefined } : {}) });

const own = computed(() => rec(rec(props.item.system).damage) as Record<string, SpellDamagePart>);
const damage = computed(() => props.layer.damage ?? {});
const parts = computed<DamagePartRow[]>(() =>
  Object.entries(damage.value).flatMap(([id, part]) =>
    part ? [{ ...own.value[id], ...part, id } as DamagePartRow] : [],
  ),
);
const updatePart = (id: string, { id: _id, ...change }: Partial<DamagePartRow>): void =>
  patch({ damage: { ...damage.value, [id]: { ...damage.value[id], ...change } } });
function removePart(id: string): void {
  const { [id]: _part, ...rest } = damage.value;
  patch({ damage: rest });
}
</script>

<template>
  <div class="rank" :data-testid="`pf2e-heighten-rank-${rank}`">
    <div class="pf2e-row-between">
      <DuiSelect
        :model-value="rank"
        :options="ranks"
        :label="t('pf2e.itemSheet.spell.rank')"
        :disabled="!editable"
        inline
        size="sm"
        data-testid="pf2e-heighten-rank"
        @update:model-value="emit('change', moveHeightenLevel(item, rank, Number($event)))"
      />
      <DuiIconButton
        v-if="editable"
        icon="trash-2"
        size="sm"
        :label="t('pf2e.itemSheet.spell.removeRank', { n: rank })"
        @click="emit('change', removeHeightenLevel(item, rank))"
      />
    </div>
    <div v-if="editable && missing.length > 0" class="pf2e-row">
      <DuiButton
        v-for="field in missing"
        :key="field"
        variant="ghost"
        icon="plus"
        size="sm"
        :data-testid="`pf2e-heighten-add-${field}`"
        @click="patch({ [field]: startingValue(item, field) })"
      >
        {{ t(`pf2e.itemSheet.spell.fields.${field}`) }}
      </DuiButton>
    </div>

    <div v-if="has('traits')" class="field">
      <Pf2eTagField
        :values="layer.traits ?? []"
        :options="traitOptions('spell', locale)"
        :placeholder="t('pf2e.itemSheet.addTrait')"
        :editable="editable"
        :locale="locale"
        test-id="pf2e-heighten-traits"
        @change="patch({ traits: $event })"
      />
      <DuiIconButton
        v-if="editable"
        icon="x"
        size="sm"
        :label="
          t('pf2e.itemSheet.spell.dropField', { name: t('pf2e.itemSheet.spell.fields.traits') })
        "
        @click="drop('traits')"
      />
    </div>
    <div v-for="field in plain" :key="field" class="field">
      <DuiTextField
        :model-value="text(layer[field])"
        :label="t(`pf2e.itemSheet.spell.fields.${field}`)"
        :disabled="!editable"
        size="sm"
        :data-testid="`pf2e-heighten-${field}`"
        @update:model-value="patch({ [field]: $event })"
      />
      <DuiIconButton
        v-if="editable"
        icon="x"
        size="sm"
        :label="
          t('pf2e.itemSheet.spell.dropField', { name: t(`pf2e.itemSheet.spell.fields.${field}`) })
        "
        @click="drop(field)"
      />
    </div>
    <div v-if="has('area')" class="field">
      <Pf2eAreaField
        :area="layer.area"
        :editable="editable"
        :locale="locale"
        required
        @change="patch({ area: $event })"
      />
      <DuiIconButton
        v-if="editable"
        icon="x"
        size="sm"
        :label="
          t('pf2e.itemSheet.spell.dropField', { name: t('pf2e.itemSheet.spell.fields.area') })
        "
        @click="drop('area')"
      />
    </div>
    <div v-if="has('damage')" class="field">
      <Pf2eDamageParts
        :parts="parts"
        :locale="locale"
        :editable="editable"
        spell
        layer
        @add="patch({ damage: { ...damage, ...newDamagePart({ ...own, ...damage }) } })"
        @update="updatePart"
        @remove="removePart"
      />
      <DuiIconButton
        v-if="editable"
        icon="x"
        size="sm"
        :label="
          t('pf2e.itemSheet.spell.dropField', { name: t('pf2e.itemSheet.spell.fields.damage') })
        "
        @click="drop('damage')"
      />
    </div>
  </div>
</template>

<style scoped>
.rank {
  display: grid;
  gap: 8px;
  padding: 8px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
}

.field {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: 6px;
}
</style>
