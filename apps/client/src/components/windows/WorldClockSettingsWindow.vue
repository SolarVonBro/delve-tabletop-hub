<script setup lang="ts">
import type { CalendarRegistration } from '@delve/sdk';
import { DuiButton, DuiField, DuiSelect, DuiSwitch, useI18n } from '@delve/ui';
import type { ClockTime, WorldClockSettings } from '../../state/worldClock';

/** PF2e `WorldClockSettings`. */
export interface WorldClockSettingsHost {
  readonly settings: WorldClockSettings;
  readonly calendar: string;
  readonly calendars: readonly CalendarRegistration[];
  readonly locale: 'ru' | 'en';
  change(patch: Partial<WorldClockSettings>): void;
  /** Sets the elapsed time of the world to zero, once the GM has confirmed it. */
  resetTime(): void;
}

const props = defineProps<{ host: WorldClockSettingsHost; windowId: string }>();

const { t } = useI18n();

const textOf = (time: ClockTime): string =>
  time.map((part) => String(part).padStart(2, '0')).join(':');

function setTime(key: 'dawn' | 'dusk', event: Event): void {
  const [hour, minute] = (event.target as HTMLInputElement).value.split(':').map(Number);
  if (hour === undefined || minute === undefined || Number.isNaN(hour + minute)) return;
  props.host.change({ [key]: [hour, minute] });
}
</script>

<template>
  <div class="cfg-win" data-testid="world-clock-settings">
    <DuiSelect
      :model-value="host.calendar"
      :options="host.calendars.map(({ id, label }) => ({ value: id, label: label[host.locale] }))"
      :label="t('game.clock.calendar')"
      @update:model-value="host.change({ calendar: $event })"
    />
    <DuiSelect
      :model-value="String(host.settings.hours)"
      :options="[
        { value: '24', label: t('game.clock.hours24') },
        { value: '12', label: t('game.clock.hours12') },
      ]"
      :label="t('game.clock.hours')"
      @update:model-value="host.change({ hours: $event === '12' ? 12 : 24 })"
    />
    <DuiSwitch
      :model-value="host.settings.playersCanView"
      :label="t('game.clock.playersCanView')"
      :description="t('game.clock.playersCanViewHint')"
      @update:model-value="host.change({ playersCanView: $event })"
    />
    <DuiSwitch
      :model-value="host.settings.showButton"
      :label="t('game.clock.showButton')"
      :description="t('game.clock.showButtonHint')"
      @update:model-value="host.change({ showButton: $event })"
    />
    <DuiSwitch
      :model-value="host.settings.syncDarkness"
      :label="t('game.clock.syncDarkness')"
      :description="t('game.clock.syncDarknessHint')"
      @update:model-value="host.change({ syncDarkness: $event })"
    />
    <DuiField :label="t('game.clock.dawn')" :hint="t('game.clock.dawnHint')" inline>
      <input
        type="time"
        class="time"
        required
        :value="textOf(host.settings.dawn)"
        :aria-label="t('game.clock.dawn')"
        @change="setTime('dawn', $event)"
      />
    </DuiField>
    <DuiField :label="t('game.clock.dusk')" :hint="t('game.clock.duskHint')" inline>
      <input
        type="time"
        class="time"
        required
        :value="textOf(host.settings.dusk)"
        :aria-label="t('game.clock.dusk')"
        @change="setTime('dusk', $event)"
      />
    </DuiField>
    <div class="cfg-footer">
      <DuiButton variant="danger" size="sm" icon="undo-2" @click="host.resetTime()">
        {{ t('game.clock.reset') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
<style scoped>
.time {
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text);
  color-scheme: dark;
}
</style>
