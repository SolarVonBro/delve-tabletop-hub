<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { CONDITION_CATALOG, normalizeConditionSlug } from '../../conditions/index.js';
import { SAVE_TYPES } from '../../constants/index.js';
import {
  NEW_STAGE,
  stagesOf,
  type AfflictionStage,
  type StageCondition,
  type StageDamage,
} from '../../effects/index.js';
import { rec, text } from '../../hud/shared.js';
import { getConditionOptions, getSaveLabel, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eDamageParts, { type DamagePartRow } from './Pf2eDamageParts.vue';
import Pf2eDurationField from './Pf2eDurationField.vue';
import { useFormDrop } from './abstract/useFormDrop.js';
import { itemImageUrl } from './itemSheet.js';
import { sorted } from './physical/physicalForm.js';
import { isOfWorld, useReferences } from './references.js';

/** Saving throw and stages of an affliction (`affliction-details.hbs`). */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  item: ItemDocument;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ 'patch-system': [patch: Record<string, unknown>] }>();
const { t } = useI18n();

const save = computed(() => rec(props.item.system.save));
const saves = computed<SelectOption<string>[]>(() =>
  SAVE_TYPES.map((value) => ({ value, label: getSaveLabel(value, props.locale) })),
);

const UNITS = ['rounds', 'minutes', 'hours', 'days', 'unlimited'];
const stages = computed(() => stagesOf(props.item));
const setStages = (next: readonly AfflictionStage[]): void =>
  emit('patch-system', { stages: next });
const patchStage = (index: number, patch: Partial<AfflictionStage>): void =>
  setStages(stages.value.map((stage, i) => (i === index ? { ...stage, ...patch } : stage)));

const without = <T,>(list: readonly T[], index: number): T[] => list.filter((_, i) => i !== index);
const changed = <T extends object>(list: readonly T[], index: number, patch: Partial<T>): T[] =>
  list.map((it, i) => (i === index ? { ...it, ...patch } : it));

const partsOf = ({ damage }: AfflictionStage): DamagePartRow[] =>
  damage.map(({ formula, damageType, category }, i) => ({
    id: String(i),
    formula,
    type: damageType,
    category,
  }));
const NEW_DAMAGE: StageDamage = { formula: '', damageType: 'untyped', category: null };
const setDamage = (index: number, part: string, patch: Partial<DamagePartRow>): void =>
  patchStage(index, {
    damage: changed(stages.value[index]!.damage, Number(part), {
      ...(patch.formula === undefined ? {} : { formula: patch.formula }),
      ...(patch.type === undefined ? {} : { damageType: patch.type }),
      ...(patch.category === undefined
        ? {}
        : { category: patch.category as StageDamage['category'] }),
    }),
  });

/** Persistent damage has a formula: it stands among the damage. */
const conditionOptions = computed(() =>
  sorted(
    getConditionOptions(props.locale).filter(({ value }) => value !== 'persistent-damage'),
    props.locale,
  ),
);
const NEW_CONDITION: StageCondition = { slug: 'frightened', value: 1, linked: true };
const isValued = (raw: string): boolean => {
  const slug = normalizeConditionSlug(raw);
  return slug !== null && CONDITION_CATALOG[slug].valued;
};
const setCondition = (index: number, at: number, patch: Partial<StageCondition>): void =>
  patchStage(index, { conditions: changed(stages.value[index]!.conditions, at, patch) });
const pickCondition = (index: number, at: number, slug: string, value: number | null): void =>
  setCondition(index, at, { slug, value: isValued(slug) ? (value ?? 1) : null });

const { find } = useReferences(
  props.ctx,
  () => stages.value.flatMap(({ effects }) => effects.map(({ uuid }) => uuid)),
  () => props.locale,
);
const effectsOf = ({ effects }: AfflictionStage) =>
  effects.map(({ uuid }) => {
    const known = find.value(uuid);
    return { uuid, name: known?.name || uuid, img: itemImageUrl(props.ctx, known?.img, 'effect') };
  });
const { over, dropping } = useFormDrop(
  props.ctx,
  (item, uuid, place) => {
    const index = Number(place?.closest<HTMLElement>('[data-stage]')?.dataset.stage ?? Number.NaN);
    const stage = stages.value[index];
    if (!stage || item.type !== 'effect') return false;
    patchStage(index, { effects: [...stage.effects, { uuid }] });
    return true;
  },
  () => t('pf2e.itemSheet.affliction.onlyEffects'),
);
</script>

<template>
  <div class="pf2e-form" data-testid="pf2e-item-form-affliction" v-on="dropping">
    <div class="pf2e-card pf2e-grid-3">
      <DuiNumberField
        :model-value="Number(save.value ?? 15)"
        :label="t('pf2e.itemSheet.affliction.saveDc')"
        :disabled="!ctx.editable"
        :min="0"
        size="sm"
        data-testid="pf2e-affliction-dc"
        @update:model-value="
          $event !== null && emit('patch-system', { save: { ...save, value: $event } })
        "
      />
      <DuiSelect
        :model-value="text(save.type) || 'fortitude'"
        :options="saves"
        :label="t('pf2e.itemSheet.affliction.saveType')"
        :disabled="!ctx.editable"
        size="sm"
        @update:model-value="emit('patch-system', { save: { ...save, type: $event } })"
      />
    </div>

    <section
      v-for="(stage, index) in stages"
      :key="index"
      class="pf2e-card stage"
      :data-stage="index"
      data-testid="pf2e-affliction-stage"
    >
      <div class="pf2e-card-head">
        <span>{{ t('pf2e.itemSheet.affliction.stage', { n: index + 1 }) }}</span>
        <DuiIconButton
          v-if="ctx.editable"
          icon="trash-2"
          size="sm"
          :label="t('pf2e.itemSheet.affliction.removeStage', { n: index + 1 })"
          data-testid="pf2e-stage-remove"
          @click="setStages(without(stages, index))"
        />
      </div>

      <h4>{{ t('pf2e.common.damage') }}</h4>
      <Pf2eDamageParts
        :parts="partsOf(stage)"
        :locale="locale"
        :editable="ctx.editable"
        @add="patchStage(index, { damage: [...stage.damage, NEW_DAMAGE] })"
        @update="(part, patch) => setDamage(index, part, patch)"
        @remove="patchStage(index, { damage: without(stage.damage, Number($event)) })"
      />

      <h4>
        {{ t('pf2e.itemSheet.affliction.conditions') }}
        <DuiIconButton
          v-if="ctx.editable"
          icon="plus"
          size="sm"
          :label="t('pf2e.itemSheet.affliction.addCondition')"
          data-testid="pf2e-stage-condition-add"
          @click="patchStage(index, { conditions: [...stage.conditions, NEW_CONDITION] })"
        />
      </h4>
      <div v-if="stage.conditions.length > 0" class="conditions">
        <div
          v-for="(condition, at) in stage.conditions"
          :key="at"
          class="condition"
          data-testid="pf2e-stage-condition"
        >
          <DuiSelect
            class="grow"
            :model-value="condition.slug"
            :options="conditionOptions"
            :aria-label="t('pf2e.itemSheet.affliction.condition')"
            :disabled="!ctx.editable"
            size="sm"
            @update:model-value="pickCondition(index, at, $event, condition.value)"
          />
          <DuiNumberField
            v-if="isValued(condition.slug)"
            class="value"
            :model-value="condition.value ?? 1"
            :aria-label="t('pf2e.itemSheet.affliction.conditionValue')"
            :disabled="!ctx.editable"
            :min="1"
            :steppers="false"
            size="sm"
            @update:model-value="$event !== null && setCondition(index, at, { value: $event })"
          />
          <template v-if="ctx.editable">
            <DuiIconButton
              :icon="condition.linked ? 'link' : 'unlink'"
              :pressed="condition.linked"
              size="sm"
              :label="t(`pf2e.itemSheet.affliction.${condition.linked ? 'linked' : 'unlinked'}`)"
              data-testid="pf2e-stage-condition-link"
              @click="setCondition(index, at, { linked: !condition.linked })"
            />
            <DuiIconButton
              icon="x"
              size="sm"
              :label="t('pf2e.common.delete')"
              data-testid="pf2e-stage-condition-remove"
              @click="patchStage(index, { conditions: without(stage.conditions, at) })"
            />
          </template>
        </div>
      </div>

      <h4>{{ t('pf2e.itemSheet.affliction.effects') }}</h4>
      <div class="effects" :class="{ over }" data-testid="pf2e-stage-effects">
        <div v-for="(effect, at) in effectsOf(stage)" :key="at" class="pf2e-row">
          <img :src="effect.img" alt="" class="pf2e-entity-icon" loading="lazy" />
          <button
            type="button"
            class="pf2e-link-btn grow name"
            :disabled="!ctx.viewItem"
            :title="t('pf2e.itemSheet.openItem', { name: effect.name })"
            @click="ctx.viewItem?.(effect.uuid)"
          >
            {{ effect.name }}
          </button>
          <span v-if="isOfWorld(effect.uuid)" :title="t('pf2e.itemSheet.kitWorldItem')">
            <DuiIcon name="globe" :size="14" />
          </span>
          <DuiIconButton
            v-if="ctx.editable"
            icon="x"
            size="sm"
            :label="t('pf2e.itemSheet.removeTag', { name: effect.name })"
            data-testid="pf2e-stage-effect-remove"
            @click="patchStage(index, { effects: without(stage.effects, at) })"
          />
        </div>
        <span v-if="stage.effects.length === 0" class="pf2e-muted">
          {{ t(ctx.editable ? 'pf2e.itemSheet.dropEffect' : 'pf2e.itemSheet.noEffect') }}
        </span>
      </div>

      <Pf2eDurationField
        class="duration"
        :value="stage.duration.value"
        :unit="stage.duration.unit"
        :units="UNITS"
        :label="t('pf2e.item.duration')"
        :editable="ctx.editable"
        @change="patchStage(index, { duration: $event })"
      />
    </section>

    <DuiButton
      v-if="ctx.editable"
      variant="secondary"
      icon="plus"
      size="sm"
      data-testid="pf2e-add-stage-btn"
      @click="setStages([...stages, NEW_STAGE])"
    >
      {{ t('pf2e.itemSheet.affliction.addStage') }}
    </DuiButton>
  </div>
</template>

<style scoped>
.stage {
  display: grid;
  gap: 8px;
}

h4 {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 24px;
  margin: 0;
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-sm);
  font-weight: 600;
}

.conditions {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 6px 12px;
}

.condition {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.grow {
  flex: 1;
  min-width: 0;
}

.value {
  flex: 0 0 52px;
}

.name {
  padding: 0;
  overflow-wrap: anywhere;
  text-align: left;
  color: inherit;
  font: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}

.name:disabled {
  cursor: default;
}

.effects {
  display: grid;
  gap: 4px;
  padding: 6px 8px;
  border: 1px dashed var(--dui-border-strong);
  border-radius: var(--dui-radius-sm);
}

.effects.over {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.duration {
  max-width: 280px;
}
</style>
