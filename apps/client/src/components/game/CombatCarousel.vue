<script setup lang="ts">
import { computed } from 'vue';
import type { CombatDocument } from '@delve/shared';
import { DuiBadge, DuiIconButton, useI18n } from '@delve/ui';

const props = defineProps<{
  combat: CombatDocument | null;
  isGm: boolean;
}>();

const emit = defineEmits<{
  'next-turn': [];
  'prev-turn': [];
  delay: [];
  'resume-delayed': [id: string];
}>();

const { t } = useI18n();

const visibleCombatants = computed(() => {
  if (!props.combat || !props.combat.started) return [];
  return props.combat.combatants.filter((c) => props.isGm || !c.hidden);
});
</script>

<template>
  <section
    v-if="combat && combat.started && visibleCombatants.length > 0"
    class="combat-carousel"
    :aria-label="t('docs.combat.carouselLabel')"
  >
    <DuiBadge tone="accent">{{ t('docs.combat.roundLabel', { round: combat.round }) }}</DuiBadge>

    <DuiIconButton
      v-if="isGm"
      icon="chevron-left"
      size="sm"
      :label="t('docs.combat.prevTurn')"
      @click="emit('prev-turn')"
    />

    <div class="carousel-track">
      <button
        v-for="(cb, idx) in visibleCombatants"
        :key="cb.id"
        type="button"
        class="cb-chip"
        :class="{
          active: combat.turn === idx,
          delayed: cb.delayed,
          defeated: cb.defeated,
        }"
        @click="cb.delayed && emit('resume-delayed', cb.id)"
      >
        <span class="chip-init">{{ cb.initiative ?? '—' }}</span>
        <span class="chip-name">{{ cb.name }}</span>
      </button>
    </div>

    <DuiIconButton
      icon="hourglass"
      size="sm"
      :label="t('docs.combat.delay')"
      @click="emit('delay')"
    />

    <DuiIconButton
      v-if="isGm"
      icon="skip-forward"
      size="sm"
      :label="t('docs.combat.nextTurn')"
      @click="emit('next-turn')"
    />
  </section>
</template>

<style scoped>
.combat-carousel {
  position: absolute;
  top: calc(var(--game-topbar-h, 44px) + var(--game-params-h, 38px) + 10px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 22;
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: calc(100% - 540px);
  padding: 4px 8px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-bg-surface);
  border: 1px solid var(--dui-border);
  box-shadow: var(--dui-shadow-md);
}

.carousel-track {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
}

.cb-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  color: var(--dui-text);
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
}

.cb-chip.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-weight: 600;
}

.cb-chip.delayed {
  border-style: dashed;
  color: var(--dui-warning);
}

.cb-chip.defeated {
  opacity: 0.45;
  text-decoration: line-through;
}

.chip-init {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
</style>
