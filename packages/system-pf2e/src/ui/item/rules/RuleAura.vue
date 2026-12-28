<script setup lang="ts">
import { computed, ref } from 'vue';
import { DuiCheckbox, DuiIconButton, DuiSelect, DuiTabs, useI18n } from '@delve/ui';
import {
  auraIncludesSelf,
  fieldValue,
  isObject,
  type RawRule,
} from '../../../rules/elements/index.js';
import { useFormDrop } from '../abstract/useFormDrop.js';
import { itemImageUrl } from '../itemSheet.js';
import { useReferences } from '../references.js';
import Pf2eInfo from '../physical/Pf2eInfo.vue';
import Pf2eTagField from '../Pf2eTagField.vue';
import Pf2eRuleField from './Pf2eRuleField.vue';
import { auraTraitOptions } from './ruleOptions.js';
import { stringsOf, type RuleChanges, type RuleFormEmits, type RuleFormProps } from './ruleForm.js';

/** `aura.hbs` */
const props = defineProps<RuleFormProps>();
const emit = defineEmits<RuleFormEmits>();
const { t } = useI18n();
const at = (path: string): unknown => fieldValue(props.rule, path);

const tab = ref('basics');
const tabs = computed(() => [
  { id: 'basics', label: t('pf2e.rules.tabs.basics'), icon: 'settings' },
  { id: 'effects', label: t('pf2e.rules.tabs.effects'), icon: 'play' },
  { id: 'appearance', label: t('pf2e.rules.tabs.appearance'), icon: 'image' },
]);

// Effects
const effects = computed<RawRule[]>(() =>
  Array.isArray(props.rule.effects) ? props.rule.effects.filter(isObject) : [],
);
const { find } = useReferences(
  props.ctx,
  () => effects.value.map((it) => String(it.uuid ?? '')).filter((uuid) => !uuid.includes('{')),
  () => props.locale,
);
const nameOf = (uuid: unknown): string =>
  find.value(String(uuid ?? ''))?.name ?? String(uuid ?? '');
const affected = computed(() =>
  ['all', 'allies', 'enemies']
    .map((value) => ({ value, label: t(`pf2e.rules.affects.${value}`) }))
    .sort((a, b) => a.label.localeCompare(b.label, props.locale)),
);
const setEffects = (next: readonly RawRule[]): void => emit('change', { effects: next });
const changeEffect = (index: number, changes: RuleChanges): void =>
  setEffects(effects.value.map((it, i) => (i === index ? { ...it, ...changes } : it)));

const { over, dropping } = useFormDrop(
  props.ctx,
  (item, uuid) => {
    if (item.type !== 'effect') return false;
    setEffects([...effects.value, { uuid }]);
    return true;
  },
  () => t('pf2e.rules.onlyEffect'),
);

// Appearance
const src = computed(() => String(at('appearance.texture.src') ?? ''));
const VIDEO = /\.(?:webm|mp4|m4v|ogv)(?:\?.*)?$/i;
const isVideo = computed(() => VIDEO.test(src.value));
/** Without a file there is no picture; one that does not move has nothing to play. */
function setTexture(changes: RuleChanges): void {
  const file = changes['appearance.texture.src'];
  if (!file) emit('change', { 'appearance.texture': undefined });
  else if (VIDEO.test(String(file))) emit('change', changes);
  else
    emit('change', {
      ...changes,
      'appearance.texture.loop': undefined,
      'appearance.texture.playbackRate': undefined,
    });
}
/** The first of the two that is typed is taken for the other as well; without both there is none. */
function setTranslation(axis: 'x' | 'y', value: unknown): void {
  const now = at('appearance.texture.translation');
  const other = axis === 'x' ? 'y' : 'x';
  const kept = isObject(now) ? now[other] : undefined;
  const pair = { [axis]: value ?? 0, [other]: kept ?? value };
  const isNone = !value && !kept;
  emit('change', { 'appearance.texture.translation': isNone ? undefined : pair });
}
const isUserColor = (part: string): boolean => at(`appearance.${part}.color`) === 'user-color';
/** Another color starts from that of the user. */
const setUserColor = (part: string, on: boolean): void =>
  emit('change', {
    [`appearance.${part}.color`]: on ? 'user-color' : (props.ctx.getUserColor?.() ?? '#000000'),
  });
const hasPart = (part: string): boolean => isObject(at(`appearance.${part}`));
</script>

<template>
  <DuiTabs v-model="tab" :tabs="tabs" :label="t('pf2e.rules.names.Aura')">
    <div v-if="tab === 'basics'" class="rule-fields">
      <Pf2eRuleField
        :ctx="ctx"
        :rule="rule"
        path="radius"
        kind="value"
        :label="t('pf2e.rules.fields.radius')"
        @change="emit('change', $event)"
      />
      <Pf2eRuleField
        :ctx="ctx"
        :rule="rule"
        path="level"
        kind="value"
        :label="t('pf2e.rules.fields.level')"
        :hint="t('pf2e.rules.hints.level')"
        @change="emit('change', $event)"
      />
      <Pf2eTagField
        :values="stringsOf(rule.traits)"
        :options="auraTraitOptions(locale)"
        :placeholder="t('pf2e.rules.addTrait')"
        :label="t('pf2e.rules.fields.traits')"
        :editable="ctx.editable"
        :locale="locale"
        custom
        test-id="rule-traits"
        @change="emit('change', { traits: $event })"
      />
      <div class="rule-row">
        <DuiCheckbox
          :model-value="at('mergeExisting') === true"
          :label="t('pf2e.rules.fields.mergeExisting')"
          :disabled="!ctx.editable"
          @update:model-value="emit('change', { mergeExisting: $event })"
        />
        <Pf2eInfo :text="t('pf2e.rules.hints.mergeExisting')" />
      </div>
      <Pf2eRuleField
        :ctx="ctx"
        :rule="rule"
        path="predicate"
        kind="json"
        :label="t('pf2e.rules.fields.predicate')"
        @change="emit('change', $event)"
      />
    </div>

    <div v-else-if="tab === 'effects'" class="rule-fields">
      <div v-for="(effect, index) in effects" :key="index" class="effect" data-testid="rule-effect">
        <div class="rule-row">
          <button
            type="button"
            class="rule-link rule-grow"
            :disabled="!ctx.viewItem"
            :title="t('pf2e.itemSheet.openItem', { name: nameOf(effect.uuid) })"
            @click="ctx.viewItem?.(String(effect.uuid))"
          >
            <img
              :src="itemImageUrl(ctx, find(String(effect.uuid))?.img, 'effect')"
              alt=""
              class="pf2e-entity-icon"
            />
            {{ nameOf(effect.uuid) }}
          </button>
          <DuiIconButton
            v-if="ctx.editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.rules.removeEffect')"
            @click="setEffects(effects.filter((_, i) => i !== index))"
          />
        </div>
        <div class="rule-row wrap">
          <span class="rule-label">{{ t('pf2e.rules.fields.affects') }}</span>
          <DuiSelect
            :model-value="String(effect.affects ?? 'all')"
            :options="affected"
            :aria-label="t('pf2e.rules.fields.affects')"
            :disabled="!ctx.editable"
            size="sm"
            class="rule-short"
            data-testid="rule-affects"
            @update:model-value="changeEffect(index, { affects: $event })"
          />
          <DuiCheckbox
            :model-value="effect.removeOnExit !== false"
            :label="t('pf2e.rules.fields.removeOnExit')"
            :disabled="!ctx.editable"
            @update:model-value="changeEffect(index, { removeOnExit: $event })"
          />
          <DuiCheckbox
            :model-value="
              typeof effect.includesSelf === 'boolean'
                ? effect.includesSelf
                : auraIncludesSelf(effect)
            "
            :label="t('pf2e.rules.fields.includesSelf')"
            :disabled="!ctx.editable"
            @update:model-value="changeEffect(index, { includesSelf: $event })"
          />
        </div>
        <Pf2eRuleField
          :ctx="ctx"
          :rule="effect"
          path="predicate"
          kind="json"
          :label="t('pf2e.rules.fields.predicate')"
          @change="changeEffect(index, $event)"
        />
      </div>
      <div
        v-if="ctx.editable"
        class="drop"
        :class="{ over }"
        data-testid="rule-effect-drop"
        v-on="dropping"
      >
        <Pf2eInfo :text="t('pf2e.rules.hints.dropEffect')" />
        {{ t('pf2e.rules.dropEffect') }}
      </div>
    </div>

    <div v-else class="rule-fields">
      <fieldset v-for="part in ['border', 'highlight']" :key="part" class="part">
        <legend>{{ t(`pf2e.rules.fields.${part}`) }}</legend>
        <Pf2eRuleField
          v-if="hasPart(part) && !isUserColor(part)"
          :ctx="ctx"
          :rule="rule"
          :path="`appearance.${part}.color`"
          kind="color"
          :label="t('pf2e.rules.fields.color')"
          @change="emit('change', $event)"
        >
          <DuiCheckbox
            :model-value="false"
            :label="t('pf2e.rules.userColor')"
            :disabled="!ctx.editable"
            @update:model-value="setUserColor(part, $event)"
          />
        </Pf2eRuleField>
        <div v-else class="rule-row">
          <span class="rule-label">{{ t('pf2e.rules.fields.color') }}</span>
          <span v-if="!hasPart(part)" class="rule-grow pf2e-muted">
            {{ t('pf2e.rules.notApplicable') }}
          </span>
          <DuiCheckbox
            :model-value="isUserColor(part)"
            :label="t('pf2e.rules.userColor')"
            :disabled="!ctx.editable"
            @update:model-value="setUserColor(part, $event)"
          />
        </div>
        <Pf2eRuleField
          :ctx="ctx"
          :rule="rule"
          :path="`appearance.${part}.alpha`"
          kind="slider"
          :min="0"
          :max="1"
          :step="0.05"
          :label="t('pf2e.rules.fields.alpha')"
          @change="emit('change', $event)"
        />
      </fieldset>
      <fieldset class="part">
        <legend>{{ t('pf2e.rules.fields.texture') }}</legend>
        <Pf2eRuleField
          :ctx="ctx"
          :rule="rule"
          path="appearance.texture.src"
          kind="file"
          accept="all"
          :label="t('pf2e.rules.fields.file')"
          @change="setTexture"
        />
        <template v-if="src">
          <Pf2eRuleField
            v-for="slider in [
              { path: 'alpha', max: 1, step: 0.05 },
              { path: 'scale', max: 5, step: 0.01 },
              ...(isVideo ? [{ path: 'playbackRate', max: 4, step: 0.05 }] : []),
            ]"
            :key="slider.path"
            :ctx="ctx"
            :rule="rule"
            :path="`appearance.texture.${slider.path}`"
            kind="slider"
            :min="0"
            :max="slider.max"
            :step="slider.step"
            :fallback="1"
            :label="t(`pf2e.rules.fields.${slider.path}`)"
            :hint="slider.path === 'playbackRate' ? t('pf2e.rules.hints.playbackRate') : undefined"
            @change="emit('change', $event)"
          />
          <Pf2eRuleField
            v-for="axis in ['x', 'y'] as const"
            :key="axis"
            :ctx="ctx"
            :rule="rule"
            :path="`appearance.texture.translation.${axis}`"
            kind="number"
            :label="t(`pf2e.rules.fields.translation.${axis}`)"
            :hint="t('pf2e.rules.hints.translation')"
            @change="setTranslation(axis, $event[`appearance.texture.translation.${axis}`])"
          />
          <div v-if="isVideo" class="rule-row">
            <DuiCheckbox
              :model-value="at('appearance.texture.loop') === true"
              :label="t('pf2e.rules.fields.loop')"
              :disabled="!ctx.editable"
              @update:model-value="emit('change', { 'appearance.texture.loop': $event })"
            />
            <Pf2eInfo :text="t('pf2e.rules.hints.loop')" />
          </div>
        </template>
      </fieldset>
    </div>
  </DuiTabs>
</template>

<style scoped>
.effect {
  display: grid;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--dui-divider);
}

.wrap {
  flex-wrap: wrap;
}

.drop {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 10px;
  border: 1px dashed var(--dui-border-strong);
  border-radius: var(--dui-radius-md);
  color: var(--dui-text-muted);
}

.drop.over {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.part {
  display: grid;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--dui-divider);
  border-radius: var(--dui-radius-md);
}

.part legend {
  padding: 0 4px;
  color: var(--dui-accent);
  font-size: var(--dui-text-sm);
}
</style>
