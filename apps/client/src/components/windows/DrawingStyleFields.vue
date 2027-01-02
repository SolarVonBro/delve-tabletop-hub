<script setup lang="ts">
import { computed, ref } from 'vue';
import type { DrawingStyle } from '@delve/engine';
import {
  DuiColorPicker,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSlider,
  DuiTabs,
  DuiTextField,
  useI18n,
  type SelectOption,
  type TabItem,
} from '@delve/ui';
import { NOTE_FONTS } from '../../state/mapPins';
import type { SceneEditorContext } from './editorContext';

/** The look of a drawing: of one that is there, or of those the person will draw. */
const props = defineProps<{
  look: DrawingStyle;
  label: string;
  /** Tabs of the window itself before those of the look; it fills them by the slot of their name. */
  ownTabs?: readonly TabItem[];
  pickAsset?: SceneEditorContext['pickAsset'];
}>();
const emit = defineEmits<{ patch: [patch: Partial<DrawingStyle>, key: string] }>();

const { t } = useI18n();

const tabs = computed<TabItem[]>(() => [
  ...(props.ownTabs ?? []),
  { id: 'lines', label: t('game.windows.drawing.tabs.lines'), icon: 'pencil' },
  { id: 'fill', label: t('game.windows.drawing.tabs.fill'), icon: 'palette' },
  { id: 'text', label: t('game.windows.drawing.tabs.text'), icon: 'type' },
]);
const activeTab = ref(props.ownTabs?.[0]?.id ?? 'lines');

const fillTypeOptions = computed<SelectOption<DrawingStyle['fillType']>[]>(() => [
  { value: 'none', label: t('game.windows.drawing.fillTypes.none') },
  { value: 'solid', label: t('game.windows.drawing.fillTypes.solid') },
  { value: 'pattern', label: t('game.windows.drawing.fillTypes.pattern') },
]);

const fontOptions = computed<SelectOption<string>[]>(() => {
  const options = NOTE_FONTS.map(({ family, label }) => ({
    value: family as string,
    label: label || t('game.windows.note.defaultFont'),
  }));
  // A font that came with an imported scene
  const own = props.look.fontFamily;
  return options.some(({ value }) => value === own)
    ? options
    : [...options, { value: own, label: own }];
});
</script>

<template>
  <DuiTabs v-model="activeTab" :tabs="tabs" :label="label">
    <div v-if="activeTab === 'lines'" class="cfg-stack">
      <div class="cfg-grid-2">
        <DuiNumberField
          :model-value="look.strokeWidth"
          :label="t('game.windows.drawing.strokeWidth')"
          :min="0"
          :max="64"
          :step="1"
          size="sm"
          @update:model-value="$event !== null && emit('patch', { strokeWidth: $event }, 'sw')"
        />
        <DuiColorPicker
          :model-value="look.strokeColor"
          :label="t('game.windows.drawing.strokeColor')"
          @update:model-value="emit('patch', { strokeColor: $event }, 'sc')"
        />
      </div>
      <DuiSlider
        :model-value="look.strokeAlpha"
        :label="t('game.windows.drawing.strokeAlpha')"
        :min="0"
        :max="1"
        :step="0.05"
        @update:model-value="emit('patch', { strokeAlpha: $event }, 'sa')"
      />
      <DuiSlider
        :model-value="look.bezierFactor"
        :label="t('game.windows.drawing.smoothing')"
        :min="0"
        :max="1"
        :step="0.05"
        @update:model-value="emit('patch', { bezierFactor: $event }, 'bf')"
      />
      <p class="cfg-note">{{ t('game.windows.drawing.smoothingHint') }}</p>
    </div>

    <div v-else-if="activeTab === 'fill'" class="cfg-stack">
      <div class="cfg-grid-2">
        <DuiSelect
          :model-value="look.fillType"
          :options="fillTypeOptions"
          :label="t('game.windows.drawing.fillType')"
          size="sm"
          @update:model-value="emit('patch', { fillType: $event }, 'ft')"
        />
        <DuiColorPicker
          :model-value="look.fillColor"
          :label="t('game.windows.drawing.fillColor')"
          @update:model-value="emit('patch', { fillColor: $event }, 'fc')"
        />
      </div>
      <DuiSlider
        :model-value="look.fillAlpha"
        :label="t('game.windows.drawing.fillAlpha')"
        :disabled="look.fillType === 'none'"
        :min="0"
        :max="1"
        :step="0.05"
        @update:model-value="emit('patch', { fillAlpha: $event }, 'fa')"
      />
      <div v-if="look.fillType === 'pattern'" class="cfg-pick-row">
        <DuiTextField
          :model-value="look.texture ?? ''"
          :label="t('game.windows.drawing.texture')"
          size="sm"
          @update:model-value="emit('patch', { texture: $event || null }, 'tex')"
        />
        <DuiIconButton
          v-if="pickAsset"
          icon="folder-open"
          size="sm"
          :label="t('files.pickFromLibrary')"
          @click="pickAsset('image', (texture) => emit('patch', { texture }, 'pick'))"
        />
      </div>
    </div>

    <div v-else-if="activeTab === 'text'" class="cfg-stack">
      <slot name="text" />
      <div class="cfg-grid-3">
        <DuiSelect
          :model-value="look.fontFamily"
          :options="fontOptions"
          :label="t('game.windows.drawing.fontFamily')"
          size="sm"
          @update:model-value="emit('patch', { fontFamily: $event }, 'ff')"
        />
        <DuiNumberField
          :model-value="look.fontSize"
          :label="t('game.windows.drawing.fontSize')"
          :min="8"
          :max="256"
          :step="2"
          size="sm"
          @update:model-value="$event !== null && emit('patch', { fontSize: $event }, 'fs')"
        />
        <DuiColorPicker
          :model-value="look.textColor"
          :label="t('game.windows.drawing.textColor')"
          @update:model-value="emit('patch', { textColor: $event }, 'tc')"
        />
      </div>
      <DuiSlider
        :model-value="look.textAlpha"
        :label="t('game.windows.drawing.textAlpha')"
        :min="0"
        :max="1"
        :step="0.05"
        @update:model-value="emit('patch', { textAlpha: $event }, 'ta')"
      />
    </div>

    <template v-else>
      <slot :name="activeTab" />
    </template>
  </DuiTabs>
</template>

<style scoped src="./configWindow.css"></style>
