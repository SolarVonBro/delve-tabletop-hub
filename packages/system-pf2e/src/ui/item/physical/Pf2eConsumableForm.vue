<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiCheckbox,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { CONSUMABLE_CATEGORIES } from '../../../constants/index.js';
import { formatTraitLabel } from '../../../compendium/index.js';
import { DAMAGE_KINDS, DAMAGE_MATERIALS } from '../../../damage/index.js';
import { rec, text } from '../../../hud/shared.js';
import { embeddedSpell } from '../../../magic/index.js';
import { consumableRank } from '../../../spells/index.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import { CONSUMABLE_CATEGORY_LABELS } from '../../compendiumBrowserConfig.js';
import { itemImageUrl } from '../itemSheet.js';
import Pf2eTagField from '../Pf2eTagField.vue';
import Pf2eInfo from './Pf2eInfo.vue';
import Pf2eOtherTags from './Pf2eOtherTags.vue';
import { canHaveDamage, canHeal, damageTypeOptions, sorted, strings } from './physicalForm.js';

/** Details of a consumable (`consumable-details.hbs`). */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  item: ItemDocument;
  sys: Record<string, unknown>;
  editable: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-nested': [key: string, patch: Record<string, unknown>];
}>();
const { t } = useI18n();

const category = computed(() => text(props.sys.category) || 'other');
const categories = computed<SelectOption<string>[]>(() =>
  sorted(
    CONSUMABLE_CATEGORIES.map((c) => ({
      value: c,
      label: CONSUMABLE_CATEGORY_LABELS[c][props.locale],
    })),
    props.locale,
  ),
);
const uses = computed(() => rec(props.sys.uses));

// Damage or healing
const damage = computed(() => {
  const own = rec(props.sys.damage);
  return text(own.formula)
    ? {
        formula: text(own.formula),
        type: text(own.type) || 'untyped',
        kind: text(own.kind) || 'damage',
      }
    : null;
});
const heals = computed(() => damage.value !== null && canHeal(category.value, damage.value.type));
const damageTypes = computed(() => damageTypeOptions(props.locale));
const kinds = computed<SelectOption<string>[]>(() =>
  DAMAGE_KINDS.map((kind) => ({ value: kind, label: t(`pf2e.item.damageKinds.${kind}`) })),
);
function setDamage(change: Partial<{ formula: string; type: string; kind: string }>): void {
  // An empty formula is still being typed
  if (change.formula !== undefined && !change.formula.trim()) return;
  const next = { formula: '1d4', type: 'untyped', kind: 'damage', ...damage.value, ...change };
  if (!canHeal(category.value, next.type)) next.kind = 'damage';
  emit('patch-system', { damage: next });
}

const effects = computed(() => strings(rec(props.sys.material).effects));
const materials = computed<SelectOption<string>[]>(() =>
  sorted(
    DAMAGE_MATERIALS.map((m) => ({ value: m, label: formatTraitLabel(m, props.locale) })),
    props.locale,
  ),
);

/** The spell of a scroll or a wand. */
const spell = computed<{ name: string; img: string; rank: number } | null>(() => {
  void props.ctx.revision.value;
  const item = props.ctx.getRawDocument();
  const found = item && embeddedSpell(item);
  if (!item || !found) return null;
  return {
    name: found.name,
    img: itemImageUrl(props.ctx, found.img, 'spell'),
    rank: consumableRank(item),
  };
});
const holdsSpell = computed(
  () => spell.value !== null || ['scroll', 'wand'].includes(category.value),
);
</script>

<template>
  <div class="pf2e-card" data-testid="pf2e-item-form-consumable">
    <div class="pf2e-card-head">{{ t('pf2e.itemSheet.basics') }}</div>
    <div class="pf2e-grid-3">
      <DuiSelect
        :model-value="category"
        :options="categories"
        :label="t('pf2e.item.category')"
        :disabled="!editable"
        size="sm"
        @update:model-value="emit('patch-system', { category: $event })"
      />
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
    </div>
    <DuiCheckbox
      :model-value="uses.autoDestroy !== false"
      :label="t('pf2e.item.autoDestroy')"
      :disabled="!editable"
      @update:model-value="emit('patch-nested', 'uses', { autoDestroy: $event })"
    />
  </div>

  <div v-if="canHaveDamage(category)" class="pf2e-card" data-testid="pf2e-item-consumable-damage">
    <div class="pf2e-card-head">{{ t('pf2e.itemSheet.damageOrHealing') }}</div>
    <div v-if="damage" class="damage">
      <DuiTextField
        :model-value="damage.formula"
        :label="t('pf2e.item.damageFormula')"
        :disabled="!editable"
        size="sm"
        @update:model-value="setDamage({ formula: $event })"
      />
      <DuiSelect
        :model-value="damage.type"
        :options="damageTypes"
        :label="t('pf2e.item.damageType')"
        :disabled="!editable"
        size="sm"
        @update:model-value="setDamage({ type: $event })"
      />
      <DuiSelect
        :model-value="damage.kind"
        :options="kinds"
        :label="t('pf2e.item.damageKind')"
        :disabled="!editable || !heals"
        size="sm"
        @update:model-value="setDamage({ kind: $event })"
      />
      <DuiIconButton
        v-if="editable"
        icon="trash-2"
        size="sm"
        :label="t('pf2e.common.delete')"
        data-testid="pf2e-item-remove-damage"
        @click="emit('patch-system', { damage: null })"
      />
    </div>
    <DuiButton
      v-else-if="editable"
      class="add"
      variant="secondary"
      icon="plus"
      size="sm"
      data-testid="pf2e-item-add-damage"
      @click="setDamage({})"
    >
      {{ t('pf2e.common.add') }}
    </DuiButton>
  </div>

  <div v-if="damage?.kind !== 'healing'" class="pf2e-card">
    <div class="pf2e-card-head">
      {{ t('pf2e.itemSheet.materialEffects') }}
      <Pf2eInfo :text="t('pf2e.itemSheet.materialEffectsHint')" />
    </div>
    <Pf2eTagField
      :values="effects"
      :options="materials"
      :placeholder="t('pf2e.itemSheet.addMaterial')"
      :editable="editable"
      :locale="locale"
      test-id="pf2e-item-material-effects"
      @change="emit('patch-nested', 'material', { effects: $event })"
    />
  </div>

  <div v-if="holdsSpell" class="pf2e-card" data-testid="pf2e-item-embedded-spell">
    <div class="pf2e-card-head">{{ t('pf2e.item.embeddedSpell') }}</div>
    <div v-if="spell" class="pf2e-row">
      <img :src="spell.img" alt="" class="pf2e-entity-icon" />
      <strong>{{ spell.name }}</strong>
      <span class="pf2e-muted">{{ `${t('pf2e.character.rank')} ${spell.rank}` }}</span>
    </div>
    <span v-else class="pf2e-muted">{{ t('pf2e.itemSheet.noSpell') }}</span>
  </div>

  <Pf2eOtherTags
    :item="item"
    :editable="editable"
    :locale="locale"
    @patch-system="emit('patch-system', $event)"
  />
</template>

<style scoped>
.damage {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) auto;
  align-items: end;
  gap: 8px;
}
.add {
  justify-self: start;
  align-self: flex-start;
}
</style>
