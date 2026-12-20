<script setup lang="ts">
import { DuiIcon } from '@delve/ui';
import type { SceneNavItem } from '@delve/shared';

defineProps<{
  scenes: SceneNavItem[];
  isGm: boolean;
  paused: boolean;
}>();

const emit = defineEmits<{
  (e: 'viewScene', sceneId: string): void;
  (e: 'activateScene', sceneId: string): void;
  (e: 'preloadScene', sceneId: string): void;
  (e: 'togglePause'): void;
  (e: 'openQuickInsert'): void;
}>();
</script>

<template>
  <nav class="scene-nav">
    <div class="scene-tabs">
      <div
        v-for="scene in scenes"
        :key="scene.id"
        class="scene-pill"
        :class="{ active: scene.active, viewed: scene.viewed }"
      >
        <button class="scene-name" @click="emit('viewScene', scene.id)">
          <span v-if="scene.active" class="active-dot" title="Активна для игроков" />
          {{ scene.name }}
        </button>
        <button
          v-if="isGm && !scene.active"
          class="mini-action"
          title="Активировать сцену для всех игроков"
          @click="emit('activateScene', scene.id)"
        >
          <DuiIcon name="play" :size="14" />
        </button>
        <button
          v-if="isGm && !scene.preloaded"
          class="mini-action"
          title="Предзагрузить ассеты сцены игрокам"
          @click="emit('preloadScene', scene.id)"
        >
          <DuiIcon name="download" :size="16" />
        </button>
      </div>
    </div>

    <div class="nav-right">
      <button class="nav-btn" title="Быстрый поиск (Ctrl+K)" @click="emit('openQuickInsert')">
        <DuiIcon name="search" :size="14" /> Поиск <kbd>Ctrl+K</kbd>
      </button>
      <button
        class="nav-btn pause-btn"
        :class="{ paused }"
        :disabled="!isGm"
        title="Синхронная пауза (Space)"
        @click="emit('togglePause')"
      >
        <DuiIcon :name="paused ? 'pause' : 'play'" :size="14" />
        {{ paused ? 'ПАУЗА' : 'Идёт игра' }} <kbd>Space</kbd>
      </button>
    </div>
  </nav>
</template>

<style scoped>
.scene-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  padding: 0.28rem 0.75rem;
  background: color-mix(in srgb, var(--delve-surface) 92%, var(--delve-bg));
  border-bottom: 1px solid var(--delve-border);
  font-size: 0.76rem;
  z-index: 9;
}

.scene-tabs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
}

.scene-pill {
  display: inline-flex;
  align-items: center;
  border-radius: 7px;
  border: 1px solid var(--delve-border);
  background: var(--delve-surface-elevated);
  overflow: hidden;
}

.scene-pill.viewed {
  border-color: var(--delve-accent);
}

.scene-pill.active {
  box-shadow: inset 0 -2px 0 var(--delve-accent);
}

.scene-name {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.22rem 0.55rem;
  background: transparent;
  border: none;
  color: var(--delve-text);
  font-size: 0.75rem;
  cursor: pointer;
}

.active-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--delve-success);
}

.mini-action {
  padding: 0.2rem 0.35rem;
  background: transparent;
  border: none;
  border-left: 1px solid var(--delve-border);
  color: var(--delve-text-muted);
  font-size: 0.7rem;
  cursor: pointer;
}

.mini-action:hover {
  color: var(--delve-accent);
}

.nav-right {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.nav-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.22rem 0.55rem;
  border-radius: 6px;
  border: 1px solid var(--delve-border);
  background: var(--delve-surface-elevated);
  color: var(--delve-text);
  font-size: 0.74rem;
  cursor: pointer;
}

.nav-btn:hover:not(:disabled) {
  border-color: var(--delve-accent);
}

.nav-btn:disabled {
  opacity: 0.7;
  cursor: default;
}

.pause-btn.paused {
  border-color: #d97757;
  background: rgba(217, 119, 87, 0.18);
  color: #f3b099;
  font-weight: 600;
}

kbd {
  font-family: inherit;
  font-size: 0.66rem;
  padding: 0.05rem 0.28rem;
  border-radius: 4px;
  border: 1px solid var(--delve-border);
  color: var(--delve-text-muted);
}
</style>
