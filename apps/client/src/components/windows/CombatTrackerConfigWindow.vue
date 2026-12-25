<script setup lang="ts">
import type { TurnMarkerSettings } from '@delve/engine';
import {
  DuiFilePicker,
  DuiIconButton,
  DuiSelect,
  DuiSwitch,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import { COMBAT_SOUND_EVENTS, type CombatSounds } from '../../state/combatSettings';
import SettingFieldList, { type SettingEntry } from '../settings/SettingFieldList.vue';

/** Foundry `CombatTrackerConfig` with what the game system adds to it. */
export interface CombatTrackerConfigHost {
  /** Settings shown as they are: `before` the marker, and `after` it those of the system. */
  readonly entries: { readonly before: SettingEntry[]; readonly after: SettingEntry[] };
  readonly resource: string;
  readonly resources: SelectOption<string>[];
  readonly marker: TurnMarkerSettings;
  readonly sounds: CombatSounds;
  change(payload: { pluginId: string; key: string; value: unknown }): void;
  setResource(attribute: string): void;
  setMarker(patch: Partial<TurnMarkerSettings>): void;
  setSounds(patch: Partial<CombatSounds>): void;
  pickFile(accept: 'image' | 'audio' | 'all', onPick: (src: string) => void): void;
  play(src: string): void;
}

defineProps<{ windowId: string; host: CombatTrackerConfigHost }>();

const { t } = useI18n();
const ANIMATIONS = ['spin', 'pulse', 'spinPulse', 'none'] as const;
</script>

<template>
  <div class="cfg-win" data-testid="combat-tracker-config">
    <DuiSelect
      :model-value="host.resource"
      :options="host.resources"
      :label="t('docs.combat.tracker.resource')"
      :hint="t('docs.combat.tracker.resourceHint')"
      data-field="resource"
      @update:model-value="host.setResource($event)"
    />
    <SettingFieldList :entries="host.entries.before" @change="host.change($event)" />

    <h3>{{ t('docs.combat.tracker.marker') }}</h3>
    <DuiSwitch
      :model-value="host.marker.enabled"
      :label="t('docs.combat.tracker.markerEnabled')"
      :description="t('docs.combat.tracker.markerHint')"
      data-field="marker"
      @update:model-value="host.setMarker({ enabled: $event })"
    />
    <template v-if="host.marker.enabled">
      <DuiSelect
        :model-value="host.marker.animation"
        :options="
          ANIMATIONS.map((value) => ({
            value,
            label: t(`game.windows.token.turnMarkerAnims.${value}`),
          }))
        "
        :label="t('game.windows.token.turnMarkerAnim')"
        @update:model-value="host.setMarker({ animation: $event })"
      />
      <DuiFilePicker
        :model-value="host.marker.src ?? ''"
        :label="t('game.windows.token.turnMarkerSrc')"
        :hint="t('docs.combat.tracker.markerSrcHint')"
        @update:model-value="host.setMarker({ src: $event.trim() || null })"
        @browse="host.pickFile('all', (src) => host.setMarker({ src }))"
      />
      <DuiSwitch
        :model-value="host.marker.disposition"
        :label="t('game.windows.token.turnMarkerDisposition')"
        @update:model-value="host.setMarker({ disposition: $event })"
      />
    </template>

    <h3>{{ t('docs.combat.tracker.sounds') }}</h3>
    <p class="hint">{{ t('docs.combat.tracker.soundsHint') }}</p>
    <div v-for="event in COMBAT_SOUND_EVENTS" :key="event" class="sound" :data-sound="event">
      <DuiFilePicker
        :model-value="host.sounds[event]"
        :label="t(`docs.combat.tracker.${event}`)"
        accept="audio/*"
        @update:model-value="host.setSounds({ [event]: $event.trim() })"
        @browse="host.pickFile('audio', (src) => host.setSounds({ [event]: src }))"
      />
      <DuiIconButton
        icon="play"
        size="md"
        :label="t('docs.combat.tracker.play')"
        :disabled="!host.sounds[event]"
        @click="host.play(host.sounds[event])"
      />
    </div>

    <template v-if="host.entries.after.length > 0">
      <h3>{{ t('docs.combat.tracker.system') }}</h3>
      <SettingFieldList
        :entries="host.entries.after"
        :pick-file="host.pickFile"
        @change="host.change($event)"
      />
    </template>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
<style scoped>
h3 {
  margin: var(--dui-space-2) 0 0;
  padding-top: var(--dui-space-3);
  border-top: 1px solid var(--dui-border);
  font-family: var(--dui-font-heading);
  font-size: var(--dui-text-lg);
}

.hint {
  margin: 0;
  color: var(--dui-text-muted);
}

.sound {
  display: flex;
  align-items: flex-end;
  gap: var(--dui-space-2);
}

.sound > :first-child {
  flex: 1 1 auto;
}
</style>
