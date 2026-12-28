<script setup lang="ts">
import { computed } from 'vue';
import { DuiCheckbox, DuiSelect, useI18n } from '@delve/ui';
import { granterLink } from '../../../effects/grants.js';
import { sourceIdOf } from '../../../effects/index.js';
import { isFeatureCategory, isSubclassFeature } from '../../../feats/index.js';
import Pf2eTagField from '../Pf2eTagField.vue';
import { strings, traitsIn } from '../physical/physicalForm.js';
import { refuseDrop, type AbstractFormEmits, type AbstractFormProps } from './abstractForm.js';
import Pf2eActivation from './Pf2eActivation.vue';
import Pf2eSelfEffect from './Pf2eSelfEffect.vue';
import Pf2eSubfeatures from './Pf2eSubfeatures.vue';
import { readSubfeatures } from './subfeatures.js';
import { useFormDrop } from './useFormDrop.js';

/** `feat-details.hbs` */
const props = defineProps<AbstractFormProps>();
const emit = defineEmits<AbstractFormEmits>();
const { t } = useI18n();

const isPassive = computed(() => props.sys.actionType === 'passive');
const isFeature = computed(() => isFeatureCategory(props.sys.category));

// How often it can be taken
const hasLineage = computed(() => traitsIn(props.sys).includes('lineage'));
const onlyLevel1 = computed(() => props.sys.onlyLevel1 === true || hasLineage.value);
/** `null` in the data = as often as one wants. */
const maxTakable = computed(() =>
  onlyLevel1.value ? 1 : props.sys.maxTakable === null ? 0 : Number(props.sys.maxTakable ?? 1),
);
const timesOptions = computed(() => [
  { value: 1, label: t('pf2e.itemSheet.takeOnce') },
  ...[2, 3, 4, 5].map((n) => ({ value: n, label: t('pf2e.itemSheet.takeTimes', { n }) })),
  ...(maxTakable.value > 5
    ? [{ value: maxTakable.value, label: t('pf2e.itemSheet.takeTimes', { n: maxTakable.value }) }]
    : []),
  { value: 0, label: t('pf2e.itemSheet.takeAnyTimes') },
]);

// Subclasses also change the key attribute and put other features out of use
const isSubclass = computed(() => {
  const granter = granterLink(props.item)?.id;
  const owner = props.ctx.ownerSheet?.().getRawDocument();
  return isSubclassFeature(
    { ...props.item, system: props.sys },
    owner?.items.find((it) => it.id === granter),
  );
});

const { over, dropping } = useFormDrop(props.ctx, (item, uuid) => {
  if (item.type === 'effect') {
    if (isPassive.value) return false;
    emit('patch-system', { selfEffect: { uuid, name: item.name } });
    return true;
  }
  if (!isSubclass.value || item.type !== 'feat' || item.system.category !== 'classfeature') {
    return false;
  }
  const subfeatures = readSubfeatures(props.sys);
  if (uuid === sourceIdOf(props.item) || uuid === `Item.${props.item.id}`) {
    refuseDrop(t('pf2e.itemSheet.suppressItself'));
  } else if (!subfeatures.suppressedFeatures.includes(uuid)) {
    const suppressedFeatures = [...subfeatures.suppressedFeatures, uuid];
    emit('patch-system', { subfeatures: { ...subfeatures, suppressedFeatures } });
  }
  return true;
});
</script>

<template>
  <div class="pf2e-form" data-testid="pf2e-item-form-feat" v-on="dropping">
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.item.featProperties') }}</div>
      <Pf2eActivation
        :sys="sys"
        :editable="ctx.editable"
        @patch-system="emit('patch-system', $event)"
      />
      <div v-if="!isFeature" class="pf2e-grid-2">
        <DuiSelect
          :model-value="maxTakable"
          :options="timesOptions"
          :label="t('pf2e.itemSheet.takeMultiple')"
          :disabled="!ctx.editable || onlyLevel1"
          size="sm"
          data-testid="pf2e-item-max-takable"
          @update:model-value="emit('patch-system', { maxTakable: $event || null })"
        />
        <DuiCheckbox
          v-if="sys.level === 1"
          class="check"
          :model-value="onlyLevel1"
          :label="t('pf2e.itemSheet.onlyLevel1')"
          :disabled="!ctx.editable || hasLineage"
          data-testid="pf2e-item-only-level-1"
          @update:model-value="emit('patch-system', { onlyLevel1: $event })"
        />
      </div>
      <Pf2eTagField
        :values="strings(sys.prerequisites)"
        :label="t('pf2e.item.prerequisites')"
        :placeholder="t('pf2e.itemSheet.addPrerequisite')"
        :editable="ctx.editable"
        :locale="locale"
        :max="6"
        sentences
        test-id="pf2e-item-prerequisites"
        @change="emit('patch-system', { prerequisites: $event })"
      />
    </div>
    <Pf2eSubfeatures
      :ctx="ctx"
      :sys="sys"
      :locale="locale"
      :subclass="isSubclass"
      :over="over"
      @change="emit('patch-system', { subfeatures: $event })"
    />
    <Pf2eSelfEffect
      v-if="!isPassive"
      :ctx="ctx"
      :sys="sys"
      :locale="locale"
      :over="over"
      @remove="emit('patch-system', { selfEffect: null })"
    />
  </div>
</template>

<style scoped>
.check {
  align-self: end;
  min-height: 30px;
}
</style>
