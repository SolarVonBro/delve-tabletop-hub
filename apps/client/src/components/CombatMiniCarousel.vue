<script setup lang="ts">
import { DuiIcon } from '@delve/ui';
import type { CombatDocument } from '@delve/shared';

defineProps<{
  combat: CombatDocument | null;
  isGm: boolean;
}>();

const emit = defineEmits<{
  (e: 'nextTurn'): void;
  (e: 'prevTurn'): void;
  (e: 'delay'): void;
  (e: 'resumeDelayed', combatantId: string): void;
}>();
</script>

<template>
  <div v-if="combat && combat.started && combat.combatants.length > 0" class="combat-carousel">
    <div class="round-tag">
      <span>Раунд</span>
      <strong>{{ combat.round }}</strong>
    </div>

    <div class="cards-strip">
      <div
        v-for="(c, idx) in combat.combatants"
        v-show="isGm || !c.hidden"
        :key="c.id"
        class="turn-chip"
        :class="{
          current: combat.turn === idx,
          defeated: c.defeated,
          delayed: c.delayed,
          npc: c.isNpc,
        }"
      >
        <span class="init">{{ c.initiative ?? '—' }}</span>
        <span class="cname">{{ c.name }}</span>
        <button
          v-if="c.delayed"
          class="resume-btn"
          title="Вернуть отложенный ход сейчас"
          @click="emit('resumeDelayed', c.id)"
        >
          ↩
        </button>
      </div>
    </div>

    <div class="turn-controls">
      <button class="ctrl-btn" title="Предыдущий ход" @click="emit('prevTurn')">
        <DuiIcon name="chevron-left" :size="16" />
      </button>
      <button class="ctrl-btn" title="Отложить ход (Delay)" @click="emit('delay')">
        <DuiIcon name="hourglass" :size="16" />
      </button>
      <button class="ctrl-btn primary" title="Следующий ход" @click="emit('nextTurn')">
        <DuiIcon name="chevron-right" :size="16" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.combat-carousel {
  position: absolute;
  top: 12px;
  left: 14px;
  max-width: calc(100% - 390px);
  display: flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.35rem 0.55rem;
  border-radius: 10px;
  background: color-mix(in srgb, var(--delve-surface) 92%, transparent);
  border: 1px solid var(--delve-border);
  backdrop-filter: blur(8px);
  z-index: 18;
}

.round-tag {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0.1rem 0.45rem;
  border-right: 1px solid var(--delve-border);
  font-size: 0.65rem;
  color: var(--delve-text-muted);
}

.round-tag strong {
  font-size: 0.92rem;
  color: var(--delve-accent);
}

.cards-strip {
  display: flex;
  align-items: center;
  gap: 0.32rem;
  overflow-x: auto;
  max-width: 520px;
}

.turn-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.24rem 0.5rem;
  border-radius: 7px;
  border: 1px solid var(--delve-border);
  background: var(--delve-surface-elevated);
  color: var(--delve-text);
  font-size: 0.74rem;
  white-space: nowrap;
}

.turn-chip.current {
  border-color: var(--delve-accent);
  background: rgba(201, 176, 122, 0.2);
  font-weight: 600;
}

.turn-chip.defeated {
  opacity: 0.45;
  text-decoration: line-through;
}

.turn-chip.delayed {
  border-style: dashed;
  border-color: #d9a057;
}

.init {
  font-weight: 700;
  color: var(--delve-accent);
}

.resume-btn {
  background: transparent;
  border: none;
  color: var(--delve-accent);
  cursor: pointer;
  padding: 0;
}

.turn-controls {
  display: inline-flex;
  gap: 0.22rem;
  padding-left: 0.35rem;
  border-left: 1px solid var(--delve-border);
}

.ctrl-btn {
  padding: 0.22rem 0.42rem;
  border-radius: 6px;
  border: 1px solid var(--delve-border);
  background: var(--delve-surface-elevated);
  color: var(--delve-text);
  font-size: 0.72rem;
  cursor: pointer;
}

.ctrl-btn.primary {
  background: var(--delve-accent);
  color: #1c1c1e;
  border-color: var(--delve-accent);
  font-weight: 600;
}
</style>
