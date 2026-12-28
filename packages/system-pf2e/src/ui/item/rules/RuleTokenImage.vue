<script setup lang="ts">
import { computed, ref } from 'vue';
import { DuiCheckbox, DuiTabs, useI18n } from '@delve/ui';
import Pf2eRuleField from './Pf2eRuleField.vue';
import type { RuleChanges, RuleFormEmits, RuleFormProps } from './ruleForm.js';

/** `token-image.hbs` */
const props = defineProps<RuleFormProps>();
const emit = defineEmits<RuleFormEmits>();
const { t } = useI18n();

const tab = ref('basics');
const tabs = computed(() => [
  { id: 'basics', label: t('pf2e.rules.tabs.basics'), icon: 'image' },
  { id: 'ring', label: t('pf2e.rules.tabs.ring'), icon: 'circle' },
]);

/** A size and an opacity count only once they are switched on. */
const switched = [
  { path: 'scale', min: 0.2, max: 3, step: 0.1 },
  { path: 'alpha', min: 0, max: 1, step: 0.05 },
] as const;

/** Without a picture of its own there is no ring. */
function setRing(changes: RuleChanges): void {
  const texture = changes['ring.subject.texture'];
  const isEmptied = 'ring.subject.texture' in changes && !texture;
  emit('change', isEmptied ? { ring: undefined } : changes);
}
const hasRing = computed(() => Boolean(props.rule.ring));
</script>

<template>
  <DuiTabs v-model="tab" :tabs="tabs" :label="t('pf2e.rules.names.TokenImage')">
    <div v-if="tab === 'basics'" class="rule-fields">
      <Pf2eRuleField
        :ctx="ctx"
        :rule="rule"
        path="value"
        kind="file"
        accept="all"
        :label="t('pf2e.rules.fields.image')"
        @change="emit('change', $event)"
      />
      <Pf2eRuleField
        :ctx="ctx"
        :rule="rule"
        path="tint"
        kind="color"
        :label="t('pf2e.rules.fields.tint')"
        @change="emit('change', $event)"
      />
      <Pf2eRuleField
        v-for="slider in switched"
        :key="slider.path"
        :ctx="ctx"
        :rule="rule"
        :path="slider.path"
        kind="slider"
        :min="slider.min"
        :max="slider.max"
        :step="slider.step"
        :fallback="1"
        :disabled="typeof rule[slider.path] !== 'number'"
        :label="t(`pf2e.rules.fields.${slider.path}`)"
        @change="emit('change', $event)"
      >
        <DuiCheckbox
          :model-value="typeof rule[slider.path] === 'number'"
          :label="t('pf2e.rules.change', { name: t(`pf2e.rules.fields.${slider.path}`) })"
          hide-label
          :disabled="!ctx.editable"
          @update:model-value="emit('change', { [slider.path]: $event ? 1 : undefined })"
        />
      </Pf2eRuleField>
      <Pf2eRuleField
        :ctx="ctx"
        :rule="rule"
        path="predicate"
        kind="json"
        :label="t('pf2e.rules.fields.predicate')"
        @change="emit('change', $event)"
      />
    </div>
    <div v-else class="rule-fields">
      <Pf2eRuleField
        :ctx="ctx"
        :rule="rule"
        path="ring.subject.texture"
        kind="file"
        :label="t('pf2e.rules.fields.subjectTexture')"
        @change="setRing"
      />
      <Pf2eRuleField
        :ctx="ctx"
        :rule="rule"
        path="ring.subject.scale"
        kind="slider"
        :min="0.8"
        :max="3"
        :step="0.02"
        :fallback="1"
        :disabled="!hasRing"
        :label="t('pf2e.rules.fields.scaleCorrection')"
        @change="setRing"
      />
      <Pf2eRuleField
        v-for="part in ['background', 'ring']"
        :key="part"
        :ctx="ctx"
        :rule="rule"
        :path="`ring.colors.${part}`"
        kind="color"
        :disabled="!hasRing"
        :label="t(`pf2e.rules.fields.${part}Color`)"
        @change="setRing"
      />
    </div>
  </DuiTabs>
</template>
