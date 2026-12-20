<script setup lang="ts">
import { DuiIcon } from '@delve/ui';
import { computed, ref } from 'vue';
import type { TokenDocument } from '@delve/shared';
import {
  RING_EFFECT_FLAGS,
  RING_STYLE_PRESETS,
  generateRingPreviewSvg,
  resolveRingStyle,
  type RingStylePreset,
  type TokenResourceValue,
} from '@delve/engine';

const props = defineProps<{
  token: TokenDocument | null;
  hp: TokenResourceValue | null;
  statuses: Array<{ id: string; label: string; color: string; value?: number | null }>;
  targeted: boolean;
  isGm: boolean;
}>();

const emit = defineEmits<{
  (e: 'adjustHp', delta: number): void;
  (e: 'adjustElevation', delta: number): void;
  (
    e: 'toggleStatus',
    status: { id: string; label: string; color: string; value?: number | null },
  ): void;
  (e: 'setLight', preset: 'none' | 'torch' | 'lantern'): void;
  (e: 'toggleAura'): void;
  (e: 'toggleTarget'): void;
  (e: 'toggleHidden'): void;
  (
    e: 'updateRing',
    patch: {
      enabled: boolean;
      style: RingStylePreset;
      ringColor: string;
      backgroundColor: string;
      subjectScale: number;
      effects: number;
    },
  ): void;
}>();

const showRingEditor = ref(false);
const QUICK_STATUSES = [
  { id: 'frightened', label: 'Напуган 1', color: '#9b5de5', value: 1 },
  { id: 'off-guard', label: 'Врасплох', color: '#e07a5f', value: null },
  { id: 'prone', label: 'Сбит с ног', color: '#c9b07a', value: null },
  { id: 'slowed', label: 'Замедлен 1', color: '#5fa8d3', value: 1 },
  { id: 'hidden', label: 'Скрыт', color: '#81b29a', value: null },
  { id: 'dying', label: 'При смерти 1', color: '#d9534f', value: 1 },
];

const RING_STYLES: RingStylePreset[] = ['brass', 'obsidian', 'runic', 'double', 'ornate'];

const activeStatusIds = computed(() => new Set(props.statuses.map((s) => s.id)));
const currentRingStyle = computed<RingStylePreset>(() =>
  props.token ? resolveRingStyle(props.token) : 'brass',
);
const currentPopOut = computed(() =>
  Boolean(props.token && props.token.ring.effects & RING_EFFECT_FLAGS.POP_OUT),
);

const ringPreviewUrl = computed(() => {
  if (!props.token) return '';
  return generateRingPreviewSvg({
    style: currentRingStyle.value,
    ringColor: props.token.ring.ringColor,
    backgroundColor: props.token.ring.backgroundColor,
    initials: props.token.name || 'T',
    popOut: currentPopOut.value,
  });
});

function applyRingStyle(style: RingStylePreset): void {
  if (!props.token) return;
  const preset = RING_STYLE_PRESETS[style];
  emit('updateRing', {
    enabled: true,
    style,
    ringColor: preset.ringColor,
    backgroundColor: preset.backgroundColor,
    subjectScale: preset.subjectScale,
    effects: preset.effects,
  });
}

function togglePopOut(): void {
  if (!props.token) return;
  const nextEffects =
    (props.token.ring.effects ^ RING_EFFECT_FLAGS.POP_OUT) | RING_EFFECT_FLAGS.ENABLED;
  emit('updateRing', {
    enabled: true,
    style: currentRingStyle.value,
    ringColor: props.token.ring.ringColor,
    backgroundColor: props.token.ring.backgroundColor,
    subjectScale: props.token.ring.subjectScale,
    effects: nextEffects,
  });
}

function updateColor(field: 'ringColor' | 'backgroundColor', color: string): void {
  if (!props.token) return;
  emit('updateRing', {
    enabled: true,
    style: currentRingStyle.value,
    ringColor: field === 'ringColor' ? color : props.token.ring.ringColor,
    backgroundColor: field === 'backgroundColor' ? color : props.token.ring.backgroundColor,
    subjectScale: props.token.ring.subjectScale,
    effects: props.token.ring.effects | RING_EFFECT_FLAGS.ENABLED,
  });
}
</script>

<template>
  <aside v-if="token" class="token-mini-hud">
    <header class="hud-head">
      <strong>{{ token.name }}</strong>
      <span class="elev-pill">{{ token.elevation }} фт</span>
    </header>

    <div class="hp-row">
      <span class="hp-label">HP {{ hp ? `${hp.value}/${hp.max}` : '40/40' }}</span>
      <div class="hp-btns">
        <button class="hbtn dmg" @click="emit('adjustHp', -10)">−10</button>
        <button class="hbtn dmg" @click="emit('adjustHp', -5)">−5</button>
        <button class="hbtn dmg" @click="emit('adjustHp', -1)">−1</button>
        <button class="hbtn heal" @click="emit('adjustHp', 1)">+1</button>
        <button class="hbtn heal" @click="emit('adjustHp', 5)">+5</button>
        <button class="hbtn heal" @click="emit('adjustHp', 10)">+10</button>
      </div>
    </div>

    <div class="quick-row">
      <button class="hbtn" title="Опустить на 5 фт" @click="emit('adjustElevation', -5)">
        <DuiIcon name="arrow-down" :size="14" /> 5фт
      </button>
      <button class="hbtn" title="Поднять на 5 фт" @click="emit('adjustElevation', 5)">
        <DuiIcon name="arrow-up" :size="14" /> 5фт
      </button>
      <button class="hbtn" :class="{ active: targeted }" @click="emit('toggleTarget')">
        <DuiIcon name="crosshair" :size="14" /> Цель
      </button>
      <button class="hbtn" :class="{ active: token.auras.length > 0 }" @click="emit('toggleAura')">
        <DuiIcon name="circle-dot" :size="14" /> Аура
      </button>
      <button
        v-if="isGm"
        class="hbtn"
        :class="{ active: token.hidden }"
        @click="emit('toggleHidden')"
      >
        <DuiIcon :name="token.hidden ? 'eye-off' : 'eye'" :size="14" />
        {{ token.hidden ? 'Скрыт' : 'Виден' }}
      </button>
      <button
        class="hbtn"
        :class="{ active: showRingEditor }"
        @click="showRingEditor = !showRingEditor"
      >
        <DuiIcon name="token" :size="14" /> Кольцо
      </button>
    </div>

    <div class="quick-row">
      <span class="mini-label">Свет:</span>
      <button class="hbtn" @click="emit('setLight', 'none')">Выкл</button>
      <button class="hbtn" @click="emit('setLight', 'torch')">
        <DuiIcon name="flame" :size="14" /> Факел
      </button>
      <button class="hbtn" @click="emit('setLight', 'lantern')">
        <DuiIcon name="lightbulb" :size="14" /> Фонарь
      </button>
    </div>

    <div class="status-grid">
      <button
        v-for="st in QUICK_STATUSES"
        :key="st.id"
        class="status-pill"
        :class="{ active: activeStatusIds.has(st.id) }"
        @click="emit('toggleStatus', st)"
      >
        {{ st.label }}
      </button>
    </div>

    <!-- Built-in Dynamic Ring Generator / Editor -->
    <div v-if="showRingEditor" class="ring-editor">
      <div class="ring-preview-row">
        <img :src="ringPreviewUrl" alt="Ring preview" class="ring-thumb" />
        <div class="ring-controls">
          <div class="style-btns">
            <button
              v-for="st in RING_STYLES"
              :key="st"
              class="hbtn"
              :class="{ active: currentRingStyle === st }"
              @click="applyRingStyle(st)"
            >
              {{ RING_STYLE_PRESETS[st].label }}
            </button>
          </div>
          <div class="color-row">
            <label>
              Кольцо
              <input
                type="color"
                :value="token.ring.ringColor"
                @input="updateColor('ringColor', ($event.target as HTMLInputElement).value)"
              />
            </label>
            <label>
              Фон
              <input
                type="color"
                :value="token.ring.backgroundColor"
                @input="updateColor('backgroundColor', ($event.target as HTMLInputElement).value)"
              />
            </label>
            <button class="hbtn" :class="{ active: currentPopOut }" @click="togglePopOut">
              Pop-out
            </button>
          </div>
        </div>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.token-mini-hud {
  position: absolute;
  left: 14px;
  top: 64px;
  width: 282px;
  padding: 0.6rem 0.7rem;
  border-radius: 10px;
  background: color-mix(in srgb, var(--delve-surface) 94%, transparent);
  border: 1px solid var(--delve-accent);
  backdrop-filter: blur(8px);
  color: var(--delve-text);
  font-size: 0.74rem;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  z-index: 22;
}

.hud-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: var(--delve-accent);
}

.elev-pill {
  font-size: 0.68rem;
  padding: 0.1rem 0.4rem;
  border-radius: 999px;
  background: var(--delve-surface-elevated);
  border: 1px solid var(--delve-border);
  color: var(--delve-text);
}

.hp-row {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.hp-label,
.mini-label {
  font-size: 0.7rem;
  color: var(--delve-text-muted);
}

.hp-btns,
.quick-row,
.style-btns,
.color-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.22rem;
  align-items: center;
}

.hbtn {
  padding: 0.16rem 0.38rem;
  border-radius: 5px;
  border: 1px solid var(--delve-border);
  background: var(--delve-surface-elevated);
  color: var(--delve-text);
  font-size: 0.69rem;
  cursor: pointer;
}

.hbtn:hover,
.hbtn.active {
  border-color: var(--delve-accent);
  color: var(--delve-accent);
}

.hbtn.dmg {
  color: #f09494;
}

.hbtn.heal {
  color: #82d99b;
}

.status-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 0.22rem;
}

.status-pill {
  padding: 0.14rem 0.36rem;
  border-radius: 999px;
  border: 1px solid var(--delve-border);
  background: var(--delve-bg);
  color: var(--delve-text-muted);
  font-size: 0.66rem;
  cursor: pointer;
}

.status-pill.active {
  border-color: var(--delve-accent);
  background: rgba(201, 176, 122, 0.18);
  color: var(--delve-text);
}

.ring-editor {
  border-top: 1px solid var(--delve-border);
  padding-top: 0.45rem;
}

.ring-preview-row {
  display: flex;
  gap: 0.55rem;
  align-items: center;
}

.ring-thumb {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  flex-shrink: 0;
}

.ring-controls {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.color-row label {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  font-size: 0.68rem;
  color: var(--delve-text-muted);
}

.color-row input[type='color'] {
  width: 22px;
  height: 18px;
  padding: 0;
  border: none;
  background: transparent;
}
</style>
