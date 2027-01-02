<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSlider,
  DuiSwitch,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import { OWNERSHIP_LEVELS, type SceneDocument } from '@delve/shared';
import type { SceneEditorContext, ScenePatch } from './editorContext';

/** Name, access, pictures and size of the scene, and where everybody begins (Foundry, tab «Basics»). */
const props = defineProps<{ scene: SceneDocument; editor: SceneEditorContext }>();
const emit = defineEmits<{ patch: [patch: ScenePatch, coalesceKey?: string] }>();
const { t } = useI18n();

// --- Who sees the scene in the bar
type Access = 'gm' | 'all' | 'some';
const access = computed<Access>(() => {
  const { default: everybody, users } = props.scene.ownership;
  if (everybody >= OWNERSHIP_LEVELS.LIMITED) return 'all';
  const some = Object.values(users).some((level) => level >= OWNERSHIP_LEVELS.LIMITED);
  return some ? 'some' : 'gm';
});
const accessOptions = computed<SelectOption<Access>[]>(() =>
  (['gm', 'all', 'some'] as const)
    .filter((value) => value !== 'some' || access.value === 'some')
    .map((value) => ({ value, label: t(`game.windows.scene.access.${value}`) })),
);
function setAccess(value: Access): void {
  if (value === 'some') return;
  const level = value === 'all' ? OWNERSHIP_LEVELS.OBSERVER : OWNERSHIP_LEVELS.NONE;
  emit('patch', { ownership: { default: level, users: {} } });
}

// --- Pictures
const background = computed(() => props.scene.background);
function patchBackground(patch: Partial<SceneDocument['background']>, key?: string): void {
  emit('patch', { background: { ...background.value, ...patch } }, key && `scene:bg:${key}`);
}

const picture = ref<{ width: number; height: number } | null>(null);
const measure = async (ref: string) => (await props.editor.measurePicture?.(ref)) ?? null;
watch(
  () => background.value.src,
  async (src) => {
    picture.value = null;
    const size = src ? await measure(src) : null;
    if (src === background.value.src) picture.value = size;
  },
  { immediate: true },
);
const isOfPicture = computed(
  () =>
    !picture.value ||
    (picture.value.width === props.scene.width && picture.value.height === props.scene.height),
);
/** The scene is as large as its map. */
function takePictureSize(): void {
  if (picture.value) emit('patch', { ...picture.value });
}

function pickBackground(): void {
  props.editor.pickAsset?.('image', (ref) => {
    void measure(ref).then((size) => {
      const assetHash = ref.slice('asset:'.length);
      emit('patch', { background: { ...background.value, src: ref, assetHash }, ...size });
    });
  });
}

function pickForeground(): void {
  props.editor.pickAsset?.('image', (ref) => emit('patch', { foreground: ref }));
}

// --- Size
const isLinked = ref(true);
function resize(side: 'width' | 'height', value: number | null): void {
  if (!value) return;
  const other = side === 'width' ? 'height' : 'width';
  const share = props.scene[other] / props.scene[side];
  emit(
    'patch',
    { [side]: value, ...(isLinked.value ? { [other]: Math.round(value * share) } : {}) },
    `scene:${side}`,
  );
}

// --- Where everybody begins
const initial = computed(() => props.scene.initialView);
function patchInitial(patch: Partial<SceneDocument['initialView']>): void {
  emit('patch', { initialView: { ...initial.value, ...patch } }, 'scene:initialView');
}
function takeView(): void {
  const { x, y, scale } = props.editor.engine.camera.getState();
  patchInitial({ x: Math.round(x), y: Math.round(y), scale: Math.round(scale * 100) / 100 });
}
const percent = (value: number): string => `${Math.round(value * 100)}%`;
</script>

<template>
  <div class="cfg-grid-2">
    <DuiTextField
      :model-value="scene.name"
      :label="t('game.windows.scene.name')"
      size="sm"
      @update:model-value="emit('patch', { name: $event }, 'scene:name')"
    />
    <DuiTextField
      :model-value="scene.navName"
      :label="t('game.windows.scene.navName')"
      size="sm"
      @update:model-value="emit('patch', { navName: $event }, 'scene:navName')"
    />
  </div>
  <div class="cfg-card" data-testid="scene-access">
    <DuiSwitch
      :model-value="scene.navigation"
      :label="t('game.windows.scene.showInNav')"
      @update:model-value="emit('patch', { navigation: $event })"
    />
    <div class="cfg-pick-row">
      <DuiSelect
        :model-value="access"
        :options="accessOptions"
        :label="t('game.windows.scene.access.label')"
        size="sm"
        @update:model-value="setAccess"
      />
      <DuiButton
        v-if="editor.configureSceneOwnership"
        size="sm"
        variant="secondary"
        icon="users"
        @click="editor.configureSceneOwnership()"
      >
        {{ t('game.windows.scene.access.configure') }}
      </DuiButton>
    </div>
    <span class="cfg-hint">{{ t('game.windows.scene.access.hint') }}</span>
  </div>

  <div class="cfg-card" data-testid="scene-pictures">
    <div class="cfg-section-head">
      <span>{{ t('game.windows.scene.picturesHeading') }}</span>
    </div>
    <div class="cfg-pick-row">
      <DuiTextField
        :model-value="background.src"
        :label="t('game.windows.scene.bgSrc')"
        size="sm"
        @update:model-value="patchBackground({ src: $event, assetHash: null }, 'src')"
      />
      <DuiButton
        v-if="editor.pickAsset"
        size="sm"
        variant="secondary"
        data-testid="scene-pick-background"
        @click="pickBackground"
      >
        <DuiIcon name="folder-open" :size="14" />
        {{ t('files.pickFromLibrary') }}
      </DuiButton>
    </div>
    <div class="cfg-pick-row">
      <DuiTextField
        :model-value="scene.foreground ?? ''"
        :label="t('game.windows.scene.fgSrc')"
        :hint="t('game.windows.scene.fgHint')"
        size="sm"
        @update:model-value="emit('patch', { foreground: $event || null }, 'scene:fgSrc')"
      />
      <DuiButton
        v-if="editor.pickAsset"
        size="sm"
        variant="secondary"
        class="beside-hint"
        data-testid="scene-pick-foreground"
        @click="pickForeground"
      >
        <DuiIcon name="folder-open" :size="14" />
        {{ t('files.pickFromLibrary') }}
      </DuiButton>
    </div>
    <div class="cfg-grid-2">
      <DuiNumberField
        :model-value="scene.foregroundElevation"
        :label="t('game.windows.scene.fgElevation')"
        :step="5"
        size="sm"
        @update:model-value="
          $event !== null && emit('patch', { foregroundElevation: $event }, 'scene:fgEl')
        "
      />
      <DuiColorPicker
        :model-value="background.color"
        :label="t('game.windows.scene.bgColor')"
        :presets="['#1c1c1e', '#111216', '#24211c', '#18211b', '#1b2029']"
        @update:model-value="patchBackground({ color: $event }, 'color')"
      />
    </div>
  </div>

  <div class="cfg-card" data-testid="scene-size">
    <div class="cfg-section-head">
      <span>{{ t('game.windows.scene.sizeHeading') }}</span>
      <DuiButton
        v-if="!isOfPicture"
        size="sm"
        variant="ghost"
        icon="image"
        @click="takePictureSize"
      >
        {{ t('game.windows.scene.sizeOfPicture') }}
      </DuiButton>
    </div>
    <div class="size-row">
      <DuiNumberField
        :model-value="scene.width"
        :label="t('game.windows.scene.width')"
        :min="100"
        :max="16384"
        :step="100"
        size="sm"
        @update:model-value="resize('width', $event)"
      />
      <DuiIconButton
        :icon="isLinked ? 'link' : 'unlink'"
        size="sm"
        :label="t('game.windows.scene.sizeLinked')"
        :aria-pressed="isLinked"
        @click="isLinked = !isLinked"
      />
      <DuiNumberField
        :model-value="scene.height"
        :label="t('game.windows.scene.height')"
        :min="100"
        :max="16384"
        :step="100"
        size="sm"
        @update:model-value="resize('height', $event)"
      />
      <DuiNumberField
        :model-value="scene.padding"
        :label="t('game.windows.scene.padding')"
        :min="0"
        :max="0.5"
        :step="0.05"
        size="sm"
        @update:model-value="$event !== null && emit('patch', { padding: $event }, 'scene:pad')"
      />
    </div>
  </div>

  <div class="cfg-card" data-testid="scene-background-place">
    <div class="cfg-section-head">
      <span>{{ t('game.windows.scene.placeHeading') }}</span>
    </div>
    <div class="cfg-grid-2">
      <DuiNumberField
        :model-value="background.offsetX"
        :label="t('game.windows.scene.bgOffsetX')"
        size="sm"
        @update:model-value="patchBackground({ offsetX: $event ?? 0 }, 'offsetX')"
      />
      <DuiNumberField
        :model-value="background.offsetY"
        :label="t('game.windows.scene.bgOffsetY')"
        size="sm"
        @update:model-value="patchBackground({ offsetY: $event ?? 0 }, 'offsetY')"
      />
      <DuiNumberField
        :model-value="background.scaleX"
        :label="t('game.windows.scene.bgScaleX')"
        :min="0.1"
        :max="10"
        :step="0.05"
        size="sm"
        @update:model-value="patchBackground({ scaleX: $event ?? 1 }, 'scaleX')"
      />
      <DuiNumberField
        :model-value="background.scaleY"
        :label="t('game.windows.scene.bgScaleY')"
        :min="0.1"
        :max="10"
        :step="0.05"
        size="sm"
        @update:model-value="patchBackground({ scaleY: $event ?? 1 }, 'scaleY')"
      />
    </div>
    <DuiSlider
      :model-value="background.rotation"
      :label="t('game.windows.scene.bgRotation')"
      :min="0"
      :max="359"
      :step="1"
      :format="(value: number) => `${value}°`"
      @update:model-value="patchBackground({ rotation: $event }, 'rotation')"
    />
  </div>

  <div class="cfg-card" data-testid="scene-initial-view">
    <div class="cfg-section-head">
      <span>{{ t('game.windows.scene.initialHeading') }}</span>
      <div class="cfg-row">
        <DuiButton size="sm" variant="secondary" icon="crosshair" @click="takeView">
          {{ t('game.windows.scene.initialTake') }}
        </DuiButton>
        <DuiIconButton
          v-if="initial.x !== null"
          icon="x"
          size="sm"
          :label="t('game.windows.scene.initialClear')"
          @click="patchInitial({ x: null, y: null, scale: 1 })"
        />
      </div>
    </div>
    <div class="cfg-grid-3">
      <DuiNumberField
        :model-value="initial.x"
        :label="t('game.windows.scene.initialX')"
        :placeholder="t('game.windows.scene.initialNone')"
        :step="50"
        nullable
        size="sm"
        @update:model-value="patchInitial({ x: $event })"
      />
      <DuiNumberField
        :model-value="initial.y"
        :label="t('game.windows.scene.initialY')"
        :placeholder="t('game.windows.scene.initialNone')"
        :step="50"
        nullable
        size="sm"
        @update:model-value="patchInitial({ y: $event })"
      />
      <DuiSlider
        :model-value="initial.scale"
        :label="t('game.windows.scene.initialScale')"
        :min="0.1"
        :max="3"
        :step="0.05"
        :format="percent"
        :disabled="initial.x === null || initial.y === null"
        @update:model-value="patchInitial({ scale: $event })"
      />
    </div>
    <span class="cfg-hint">{{ t('game.windows.scene.initialHint') }}</span>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
<style scoped>
.size-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--dui-space-2);
  align-items: end;
}
/* The hint is under the field: the button stays at the field */
.beside-hint {
  align-self: start;
  margin-top: 22px;
}
</style>
