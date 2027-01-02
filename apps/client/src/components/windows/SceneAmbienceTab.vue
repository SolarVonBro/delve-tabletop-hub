<script setup lang="ts">
import { computed } from 'vue';
import { DuiSelect, DuiSlider, useI18n, type SelectOption } from '@delve/ui';
import { SCENE_WEATHER, type SceneDocument } from '@delve/shared';
import type { SceneEditorContext, ScenePatch } from './editorContext';

/** What belongs to the scene besides its map: notes, music and weather (Foundry, tab «Ambience»). */
const props = defineProps<{ scene: SceneDocument; editor: SceneEditorContext }>();
const emit = defineEmits<{ patch: [patch: ScenePatch, coalesceKey?: string] }>();
const { t } = useI18n();

const orNone = (docs: readonly { id: string; name: string }[], none = t('game.windows.none')) => [
  { value: '', label: none },
  ...docs.map(({ id, name }) => ({ value: id, label: name })),
];

const journals = computed(() => {
  void props.editor.revision.value;
  return props.editor.getOwnJournals();
});
const pages = computed(
  () => journals.value.find(({ id }) => id === props.scene.journalId)?.pages ?? [],
);
const playlists = computed(() => {
  void props.editor.revision.value;
  return props.editor.getPlaylists();
});
const tracks = computed(
  () => playlists.value.find(({ id }) => id === props.scene.playlistId)?.sounds ?? [],
);
const weatherOptions = computed<SelectOption<SceneDocument['weather']>[]>(() =>
  SCENE_WEATHER.map((value) => ({ value, label: t(`game.windows.scene.weatherTypes.${value}`) })),
);
</script>

<template>
  <div class="cfg-card" data-testid="scene-journal">
    <div class="cfg-grid-2">
      <DuiSelect
        :model-value="scene.journalId ?? ''"
        :options="orNone(journals)"
        :label="t('game.windows.scene.journal')"
        size="sm"
        @update:model-value="emit('patch', { journalId: $event || null, journalPageId: null })"
      />
      <DuiSelect
        :model-value="scene.journalPageId ?? ''"
        :options="orNone(pages, t('game.windows.scene.journalFirstPage'))"
        :label="t('game.windows.scene.journalPage')"
        :disabled="pages.length === 0"
        size="sm"
        @update:model-value="emit('patch', { journalPageId: $event || null })"
      />
    </div>
    <span class="cfg-hint">{{ t('game.windows.scene.journalHint') }}</span>
  </div>

  <div class="cfg-card" data-testid="scene-music">
    <div class="cfg-grid-2">
      <DuiSelect
        :model-value="scene.playlistId ?? ''"
        :options="orNone(playlists)"
        :label="t('game.windows.scene.playlist')"
        size="sm"
        @update:model-value="emit('patch', { playlistId: $event || null, playlistSoundId: null })"
      />
      <DuiSelect
        :model-value="scene.playlistSoundId ?? ''"
        :options="orNone(tracks, t('game.windows.scene.playlistWhole'))"
        :label="t('game.windows.scene.playlistSound')"
        :disabled="tracks.length === 0"
        size="sm"
        @update:model-value="emit('patch', { playlistSoundId: $event || null })"
      />
    </div>
    <span class="cfg-hint">{{ t('game.windows.scene.playlistHint') }}</span>
  </div>

  <div class="cfg-card" data-testid="scene-weather">
    <DuiSelect
      :model-value="scene.weather"
      :options="weatherOptions"
      :label="t('game.windows.scene.weatherPreset')"
      size="sm"
      data-testid="scene-weather-select"
      @update:model-value="emit('patch', { weather: $event })"
    />
    <DuiSlider
      v-if="scene.weather !== 'none'"
      :model-value="scene.weatherIntensity"
      :label="t('game.windows.scene.weatherIntensity')"
      :min="0.1"
      :max="1"
      :step="0.05"
      @update:model-value="emit('patch', { weatherIntensity: $event }, 'scene:weatherIntensity')"
    />
    <span class="cfg-hint">{{ t('game.windows.scene.weatherEcoHint') }}</span>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
