<script setup lang="ts">
import { computed } from 'vue';
import type { TokenDocument } from '@delve/shared';
import { DuiButton, DuiIcon, DuiIconButton, useI18n, vTooltip } from '@delve/ui';

export interface TokenHudSnapshot {
  document: TokenDocument;
  hpCurrent: number;
  hpMax: number;
  targeted: boolean;
}

const props = defineProps<{
  token: TokenHudSnapshot;
  isGm: boolean;
}>();

const emit = defineEmits<{
  'adjust-hp': [delta: number];
  'adjust-elevation': [delta: number];
  'toggle-status': [statusId: string, label: string, color: string, value?: number | null];
  'apply-light': [presetId: 'none' | 'torch' | 'hoodedLantern' | 'darkness'];
  'toggle-aura': [];
  'toggle-target': [];
  'toggle-hidden': [];
  configure: [];
}>();

const { t } = useI18n();

const hasAura = computed(() => props.token.document.auras.length > 0);
const statusSet = computed(
  () => new Set(props.token.document.statusEffects.map((s) => s.split(':')[0])),
);

const hpDisplay = computed(() => `${props.token.hpCurrent} / ${props.token.hpMax}`);
const elevDisplay = computed(() => `${props.token.document.elevation}`);
</script>

<template>
  <section class="token-hud" :aria-label="token.document.name">
    <div class="hud-head">
      <strong class="hud-name">{{ token.document.name }}</strong>
      <div class="hud-head-actions">
        <DuiIconButton
          icon="target"
          size="sm"
          :class="{ active: token.targeted }"
          :label="t('game.hud.target')"
          @click="emit('toggle-target')"
        />
        <DuiIconButton
          v-if="isGm"
          :icon="token.document.hidden ? 'eye-off' : 'eye'"
          size="sm"
          :class="{ active: token.document.hidden }"
          :label="token.document.hidden ? t('game.hud.visible') : t('game.hud.hidden')"
          @click="emit('toggle-hidden')"
        />
        <DuiIconButton
          v-if="isGm"
          icon="settings"
          size="sm"
          :label="t('game.hud.configure')"
          @click="emit('configure')"
        />
      </div>
    </div>

    <div class="hud-stat-row">
      <span class="stat-label">
        <DuiIcon name="heart" :size="13" />
        {{ t('game.hud.hp') }}
      </span>
      <div class="stepper">
        <button type="button" class="step-btn" @click="emit('adjust-hp', -5)">{{ `-5` }}</button>
        <button type="button" class="step-btn" @click="emit('adjust-hp', -1)">{{ `-1` }}</button>
        <span class="stat-val">{{ hpDisplay }}</span>
        <button type="button" class="step-btn" @click="emit('adjust-hp', 1)">{{ `+1` }}</button>
        <button type="button" class="step-btn" @click="emit('adjust-hp', 5)">{{ `+5` }}</button>
      </div>
    </div>

    <div class="hud-stat-row">
      <span class="stat-label">
        <DuiIcon name="arrow-up" :size="13" />
        {{ t('game.hud.elevation') }}
      </span>
      <div class="stepper">
        <button type="button" class="step-btn" @click="emit('adjust-elevation', -5)">
          {{ `-5` }}
        </button>
        <span class="stat-val">{{ elevDisplay }}</span>
        <button type="button" class="step-btn" @click="emit('adjust-elevation', 5)">
          {{ `+5` }}
        </button>
      </div>
    </div>

    <div class="hud-chip-row">
      <button
        type="button"
        class="chip-btn"
        :class="{ active: statusSet.has('prone') }"
        @click="emit('toggle-status', 'prone', t('game.hud.statusProne'), '#e09b52', null)"
      >
        <DuiIcon name="footprints" :size="12" />
        <span>{{ t('game.hud.statusProne') }}</span>
      </button>
      <button
        type="button"
        class="chip-btn"
        :class="{ active: statusSet.has('frightened') }"
        @click="emit('toggle-status', 'frightened', t('game.hud.statusFrightened'), '#d96b6b', 1)"
      >
        <DuiIcon name="skull" :size="12" />
        <span>{{ t('game.hud.statusFrightened') }}</span>
      </button>
      <button
        type="button"
        class="chip-btn"
        :class="{ active: statusSet.has('shield') }"
        @click="emit('toggle-status', 'shield', t('game.hud.statusShield'), '#6b9ed9', null)"
      >
        <DuiIcon name="shield" :size="12" />
        <span>{{ t('game.hud.statusShield') }}</span>
      </button>
    </div>

    <div class="hud-chip-row">
      <button
        v-tooltip="t('game.hud.lightNone')"
        type="button"
        class="chip-btn"
        @click="emit('apply-light', 'none')"
      >
        <DuiIcon name="circle-minus" :size="12" />
        <span>{{ t('game.hud.lightNone') }}</span>
      </button>
      <button
        v-tooltip="t('game.hud.lightTorch')"
        type="button"
        class="chip-btn"
        @click="emit('apply-light', 'torch')"
      >
        <DuiIcon name="flame" :size="12" />
        <span>{{ t('game.hud.lightTorch') }}</span>
      </button>
      <button
        v-tooltip="t('game.hud.lightLantern')"
        type="button"
        class="chip-btn"
        @click="emit('apply-light', 'hoodedLantern')"
      >
        <DuiIcon name="sun" :size="12" />
        <span>{{ t('game.hud.lightLantern') }}</span>
      </button>
      <button
        v-tooltip="t('game.hud.lightDarkness')"
        type="button"
        class="chip-btn"
        @click="emit('apply-light', 'darkness')"
      >
        <DuiIcon name="moon" :size="12" />
        <span>{{ t('game.hud.lightDarkness') }}</span>
      </button>
      <DuiButton
        variant="secondary"
        icon="sparkles"
        size="sm"
        :class="{ active: hasAura }"
        @click="emit('toggle-aura')"
      >
        {{ t('game.hud.aura') }}
      </DuiButton>
    </div>
  </section>
</template>

<style scoped>
.token-hud {
  position: absolute;
  top: calc(var(--game-topbar-h, 44px) + var(--game-params-h, 38px) + 10px);
  right: 12px;
  z-index: 22;
  width: 288px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-bg-surface);
  border: 1px solid var(--dui-border);
  box-shadow: var(--dui-shadow-md);
  font-size: var(--dui-text-xs);
  color: var(--dui-text);
}

.hud-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.hud-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hud-head-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.hud-stat-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.stat-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--dui-text-muted);
}

.stepper {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.step-btn {
  height: 22px;
  min-width: 26px;
  padding: 0 5px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  color: var(--dui-text);
  font-size: 11px;
  cursor: pointer;
}

.step-btn:hover {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.stat-val {
  min-width: 48px;
  text-align: center;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.hud-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.chip-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 7px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  color: var(--dui-text-muted);
  font-size: 11px;
  cursor: pointer;
}

.chip-btn:hover {
  color: var(--dui-text);
  border-color: var(--dui-border-strong);
}

.chip-btn.active {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  border-color: var(--dui-accent);
}
</style>
