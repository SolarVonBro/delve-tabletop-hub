<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import {
  DuiButton,
  DuiIcon,
  DuiNumberField,
  DuiSelect,
  useI18n,
  vTooltip,
  type SelectOption,
} from '@delve/ui';
import { TIMES_OF_DAY, type TimeOfDay } from '../../state/worldClock';

/** The clock of the world (PF2e `WorldClock`): everybody reads it, the GM moves it. */
export interface WorldClockHost {
  readonly isGm: boolean;
  readonly date: string;
  readonly time: string;
  advance(seconds: number): void;
  /** Moves to the next dawn, noon, dusk or midnight, or back to the last one. */
  advanceTo(target: TimeOfDay, back: boolean): void;
  openSettings(): void;
}

const props = defineProps<{ host: WorldClockHost; windowId: string }>();

const { t } = useI18n();

const STEPS = [
  { key: 'round', seconds: 6 },
  { key: 'minute', seconds: 60 },
  { key: 'tenMinutes', seconds: 600 },
  { key: 'hour', seconds: 3600 },
  { key: 'day', seconds: 86_400 },
  { key: 'week', seconds: 604_800 },
] as const;
const UNITS = ['second', 'round', 'minute', 'hour', 'day', 'week'] as const;
const UNIT_SECONDS: Record<(typeof UNITS)[number], number> = {
  second: 1,
  round: 6,
  minute: 60,
  hour: 3600,
  day: 86_400,
  week: 604_800,
};
const TIME_ICONS: Record<TimeOfDay, string> = {
  dawn: 'sunrise',
  noon: 'sun',
  dusk: 'sunset',
  midnight: 'moon',
};

// Held Ctrl turns every button back in time
const back = ref(false);
const followCtrl = (event: KeyboardEvent): void => {
  if (event.key === 'Control' || event.key === 'Meta') back.value = event.type === 'keydown';
};
const letGo = (): void => {
  back.value = false;
};
onMounted(() => {
  window.addEventListener('keydown', followCtrl);
  window.addEventListener('keyup', followCtrl);
  window.addEventListener('blur', letGo);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', followCtrl);
  window.removeEventListener('keyup', followCtrl);
  window.removeEventListener('blur', letGo);
});

const amount = ref<number | null>(null);
const unit = ref<(typeof UNITS)[number]>('second');
const unitOptions = (): SelectOption<(typeof UNITS)[number]>[] =>
  UNITS.map((value) => ({ value, label: t(`game.clock.units.${value}`) }));

const step = (seconds: number): void => props.host.advance(back.value ? -seconds : seconds);
</script>

<template>
  <div class="clock" data-testid="world-clock">
    <header>
      <span data-testid="world-clock-date">{{ host.date }}</span>
      <strong data-testid="world-clock-time">{{ host.time }}</strong>
    </header>
    <template v-if="host.isGm">
      <div class="steps">
        <DuiButton
          v-for="{ key, seconds } in STEPS"
          :key="key"
          variant="secondary"
          size="sm"
          :data-testid="`world-clock-${key}`"
          @click="step(seconds)"
        >
          {{ `${back ? '−' : '+'}${t(`game.clock.steps.${key}`)}` }}
        </DuiButton>
      </div>
      <div class="steps times">
        <button
          v-for="time in TIMES_OF_DAY"
          :key="time"
          v-tooltip="t(`game.clock.${back ? 'backTo' : 'to'}.${time}`)"
          type="button"
          class="time-btn"
          :aria-label="t(`game.clock.${back ? 'backTo' : 'to'}.${time}`)"
          :data-testid="`world-clock-${time}`"
          @click="host.advanceTo(time, back)"
        >
          <span>{{ back ? '−' : '+' }}</span>
          <DuiIcon :name="TIME_ICONS[time]" :size="16" />
        </button>
      </div>
      <form class="custom" @submit.prevent="amount && step(amount * UNIT_SECONDS[unit])">
        <DuiNumberField
          v-model="amount"
          nullable
          :min="1"
          :aria-label="t('game.clock.amount')"
          :placeholder="t('game.clock.amount')"
          size="sm"
        />
        <DuiSelect v-model="unit" :options="unitOptions()" size="sm" />
        <DuiButton type="submit" size="sm" :disabled="!amount">
          {{ t(back ? 'game.clock.retract' : 'game.clock.advance') }}
        </DuiButton>
      </form>
      <footer>
        <span>{{ t('game.clock.ctrlHint') }}</span>
        <DuiButton variant="ghost" size="sm" icon="settings" @click="host.openSettings()">
          {{ t('game.clock.settings') }}
        </DuiButton>
      </footer>
    </template>
  </div>
</template>

<style scoped>
.clock {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  padding: var(--dui-space-3);
  color: var(--dui-text);
  font-size: var(--dui-text-sm);
}

header {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  text-align: center;
}

header strong {
  color: var(--dui-accent);
  font-size: var(--dui-text-xl, 22px);
  font-variant-numeric: tabular-nums;
}

.steps {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}

.times {
  grid-template-columns: repeat(4, 1fr);
}

.time-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 32px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-raised);
  color: var(--dui-text);
  cursor: pointer;
}

.time-btn:hover {
  border-color: var(--dui-border-brass-strong);
  color: var(--dui-accent);
}

.custom {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  align-items: end;
  gap: 6px;
}

footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
}
</style>
