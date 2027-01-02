<script setup lang="ts">
import { computed, ref } from 'vue';
import { lightAnimationsFor } from '@delve/shared';
import { DuiCheckbox, DuiSelect, DuiTabs, useI18n } from '@delve/ui';
import { fieldValue } from '../../../rules/elements/index.js';
import Pf2eRuleField from './Pf2eRuleField.vue';
import { asNumber, type RuleFormEmits, type RuleFormProps } from './ruleForm.js';

/** `token-light.hbs`; the names of lights are those of the core, as in Foundry. */
const props = defineProps<RuleFormProps>();
const emit = defineEmits<RuleFormEmits>();
const { t } = useI18n();
const light = (name: string): string => t(`game.windows.light.${name}`);

const tab = ref('basic');
const tabs = computed(() => [
  { id: 'basic', label: light('tabs.basic'), icon: 'lightbulb' },
  { id: 'animation', label: light('tabs.animation'), icon: 'play' },
  { id: 'advanced', label: light('tabs.advanced'), icon: 'sliders-horizontal' },
]);
const animations = computed(() =>
  lightAnimationsFor(fieldValue(props.rule, 'value.negative') === true).map((value) => ({
    value,
    label: light(`animations.${value}`),
  })),
);
/** `AdaptiveLightingShader.SHADER_TECHNIQUES`, in the order of their ids. */
const TECHNIQUES = [
  'legacy',
  'adaptiveLuminance',
  'internalHalo',
  'externalHalo',
  'colorBurn',
  'internalBurn',
  'externalBurn',
  'lowAbsorption',
  'highAbsorption',
  'invertAbsorption',
  'naturalLight',
];
const techniques = computed(() =>
  TECHNIQUES.map((key, id) => ({ value: String(id), label: light(`colorations.${key}`) })),
);
const FULL = [
  { path: 'luminosity', min: -1 },
  { path: 'attenuation', min: 0 },
  { path: 'saturation', min: -1 },
  { path: 'contrast', min: -1 },
  { path: 'shadows', min: 0 },
];
const animation = computed(() => String(fieldValue(props.rule, 'value.animation.type') ?? 'none'));
const technique = computed(() => String(asNumber(fieldValue(props.rule, 'value.coloration'), 1)));
</script>

<template>
  <DuiTabs v-model="tab" :tabs="tabs" :label="t('pf2e.rules.names.TokenLight')">
    <div v-if="tab === 'basic'" class="rule-fields">
      <Pf2eRuleField
        v-for="path in ['dim', 'bright']"
        :key="path"
        :ctx="ctx"
        :rule="rule"
        :path="`value.${path}`"
        kind="value"
        :label="light(path)"
        @change="emit('change', $event)"
      />
      <Pf2eRuleField
        :ctx="ctx"
        :rule="rule"
        path="value.angle"
        kind="number"
        :min="0"
        :max="360"
        placeholder="360"
        :label="light('angle')"
        @change="emit('change', $event)"
      />
      <Pf2eRuleField
        :ctx="ctx"
        :rule="rule"
        path="value.color"
        kind="color"
        :label="light('color')"
        @change="emit('change', $event)"
      />
      <Pf2eRuleField
        :ctx="ctx"
        :rule="rule"
        path="value.alpha"
        kind="slider"
        :min="0"
        :max="1"
        :step="0.05"
        :fallback="0.5"
        :label="light('alpha')"
        @change="emit('change', $event)"
      />
      <Pf2eRuleField
        :ctx="ctx"
        :rule="rule"
        path="predicate"
        kind="json"
        :label="t('pf2e.rules.fields.predicate')"
        @change="emit('change', $event)"
      />
    </div>
    <div v-else-if="tab === 'animation'" class="rule-fields">
      <div class="rule-row">
        <span class="rule-label">{{ light('animType') }}</span>
        <DuiSelect
          :model-value="animation"
          :options="animations"
          :aria-label="light('animType')"
          :disabled="!ctx.editable"
          size="sm"
          class="rule-grow"
          data-testid="rule-animation"
          @update:model-value="
            emit('change', { 'value.animation.type': $event === 'none' ? undefined : $event })
          "
        />
      </div>
      <Pf2eRuleField
        v-for="slider in [
          { path: 'speed', min: 0, label: light('animSpeed') },
          { path: 'intensity', min: 1, label: light('animIntensity') },
        ]"
        :key="slider.path"
        :ctx="ctx"
        :rule="rule"
        :path="`value.animation.${slider.path}`"
        kind="slider"
        :min="slider.min"
        :max="10"
        :fallback="5"
        :label="slider.label"
        @change="emit('change', $event)"
      />
      <DuiCheckbox
        :model-value="fieldValue(rule, 'value.animation.reverse') === true"
        :label="light('animReverse')"
        :disabled="!ctx.editable"
        @update:model-value="emit('change', { 'value.animation.reverse': $event })"
      />
    </div>
    <div v-else class="rule-fields">
      <div class="rule-row">
        <span class="rule-label">{{ light('coloration') }}</span>
        <DuiSelect
          :model-value="technique"
          :options="techniques"
          :aria-label="light('coloration')"
          :disabled="!ctx.editable"
          size="sm"
          class="rule-grow"
          data-testid="rule-coloration"
          @update:model-value="emit('change', { 'value.coloration': Number($event) })"
        />
      </div>
      <Pf2eRuleField
        v-for="slider in FULL"
        :key="slider.path"
        :ctx="ctx"
        :rule="rule"
        :path="`value.${slider.path}`"
        kind="slider"
        :min="slider.min"
        :max="1"
        :step="0.05"
        :label="light(slider.path)"
        @change="emit('change', $event)"
      />
    </div>
  </DuiTabs>
</template>
