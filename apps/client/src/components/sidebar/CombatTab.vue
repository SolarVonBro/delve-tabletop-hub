<script setup lang="ts">
import { computed } from 'vue';
import type { CombatDocument } from '@delve/shared';
import {
  DuiBadge,
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  useI18n,
  type SelectOption,
} from '@delve/ui';

const props = defineProps<{
  combats: readonly CombatDocument[];
  activeCombat: CombatDocument | null;
  isGm: boolean;
  /** By combatant: whether players can read its name. Missing when the world does not hide names. */
  nameVisibility?: Readonly<Record<string, boolean>> | null;
}>();

const emit = defineEmits<{
  'create-combat': [];
  'select-combat': [id: string];
  /** Everybody without initiative, the NPCs among them, or one combatant. */
  'roll-init': [target: 'all' | 'npcs' | { id: string }];
  'reset-init': [];
  'start-combat': [];
  'next-turn': [];
  'prev-turn': [];
  'end-combat': [];
  'delay-turn': [combatantId: string];
  'resume-turn': [combatantId: string];
  'move-combatant': [payload: { id: string; toIndex: number }];
  'toggle-hidden': [combatantId: string];
  'toggle-name': [combatantId: string];
  'toggle-defeated': [combatantId: string];
}>();

const { t } = useI18n();

const combatOptions = computed<SelectOption<string>[]>(() =>
  props.combats.map((c, idx) => ({
    value: c.id,
    label: `${t('docs.combat.heading')} #${idx + 1}`,
  })),
);

const visibleCombatants = computed(() => {
  if (!props.activeCombat) return [];
  return props.activeCombat.combatants.filter((c) => props.isGm || !c.hidden);
});
</script>

<template>
  <section class="combat-tab">
    <div class="combat-head">
      <div class="head-row">
        <DuiSelect
          v-if="combats.length > 0"
          :model-value="activeCombat?.id ?? ''"
          :options="combatOptions"
          size="sm"
          @update:model-value="emit('select-combat', $event)"
        />
        <DuiButton
          v-if="isGm"
          variant="primary"
          icon="plus"
          size="sm"
          @click="emit('create-combat')"
        >
          {{ t('docs.combat.create') }}
        </DuiButton>
      </div>

      <div v-if="activeCombat" class="round-row">
        <DuiBadge tone="accent">
          {{
            activeCombat.started
              ? t('docs.combat.roundLabel', { round: activeCombat.round })
              : t('docs.combat.notStarted')
          }}
        </DuiBadge>
        <div v-if="isGm" class="roll-row">
          <DuiButton variant="secondary" icon="dices" size="sm" @click="emit('roll-init', 'all')">
            {{ t('docs.combat.rollAll') }}
          </DuiButton>
          <DuiButton variant="ghost" size="sm" @click="emit('roll-init', 'npcs')">
            {{ t('docs.combat.rollNpc') }}
          </DuiButton>
          <DuiIconButton
            icon="undo-2"
            size="sm"
            :label="t('docs.combat.resetInitiative')"
            data-testid="reset-initiative"
            @click="emit('reset-init')"
          />
        </div>
      </div>
    </div>

    <div class="combat-list">
      <div v-if="!activeCombat || visibleCombatants.length === 0" class="combat-empty">
        <DuiIcon name="swords" :size="20" />
        <span>{{ t('docs.combat.empty') }}</span>
      </div>

      <div
        v-for="(cb, idx) in visibleCombatants"
        :key="cb.id"
        class="cb-row"
        :class="{
          active: activeCombat && activeCombat.turn === idx && activeCombat.started,
          defeated: cb.defeated,
          hidden: cb.hidden,
        }"
      >
        <DuiIconButton
          v-if="cb.initiative === null && isGm"
          icon="dices"
          size="sm"
          :label="t('docs.combat.rollOne')"
          data-testid="roll-initiative"
          @click="emit('roll-init', { id: cb.id })"
        />
        <span v-else class="cb-init">{{ cb.initiative ?? '—' }}</span>
        <div class="cb-meta">
          <strong class="cb-name">{{ cb.name }}</strong>
          <div class="cb-tags">
            <DuiBadge v-if="cb.delayed" tone="warning">{{ t('docs.combat.delayedTag') }}</DuiBadge>
            <DuiBadge v-if="cb.hidden">{{ t('docs.combat.hiddenTag') }}</DuiBadge>
            <DuiBadge v-if="cb.defeated" tone="danger">{{ t('docs.combat.defeatedTag') }}</DuiBadge>
          </div>
        </div>

        <div class="cb-actions">
          <DuiIconButton
            v-if="cb.delayed"
            icon="play"
            size="sm"
            :label="t('docs.combat.resume')"
            @click="emit('resume-turn', cb.id)"
          />
          <DuiIconButton
            v-else-if="activeCombat?.started && activeCombat.turn === idx"
            icon="hourglass"
            size="sm"
            :label="t('docs.combat.delay')"
            @click="emit('delay-turn', cb.id)"
          />
          <template v-if="isGm">
            <DuiIconButton
              icon="chevron-up"
              size="sm"
              :label="t('docs.combat.moveUp')"
              @click="emit('move-combatant', { id: cb.id, toIndex: Math.max(0, idx - 1) })"
            />
            <DuiIconButton
              icon="chevron-down"
              size="sm"
              :label="t('docs.combat.moveDown')"
              @click="emit('move-combatant', { id: cb.id, toIndex: idx + 1 })"
            />
            <DuiIconButton
              :icon="cb.hidden ? 'eye-off' : 'eye'"
              size="sm"
              :label="t('docs.combat.toggleHidden')"
              @click="emit('toggle-hidden', cb.id)"
            />
            <DuiIconButton
              v-if="nameVisibility?.[cb.id] !== undefined"
              icon="signature"
              size="sm"
              :pressed="nameVisibility[cb.id]"
              :label="t(nameVisibility[cb.id] ? 'docs.combat.hideName' : 'docs.combat.revealName')"
              data-testid="toggle-name"
              @click="emit('toggle-name', cb.id)"
            />
            <DuiIconButton
              icon="skull"
              size="sm"
              :label="t('docs.combat.toggleDefeated')"
              @click="emit('toggle-defeated', cb.id)"
            />
          </template>
        </div>
      </div>
    </div>

    <footer v-if="activeCombat && isGm" class="combat-foot">
      <DuiButton
        v-if="!activeCombat.started"
        variant="primary"
        icon="play"
        size="sm"
        @click="emit('start-combat')"
      >
        {{ t('docs.combat.start') }}
      </DuiButton>
      <template v-else>
        <DuiButton variant="secondary" icon="chevron-left" size="sm" @click="emit('prev-turn')">
          {{ t('docs.combat.prevTurn') }}
        </DuiButton>
        <DuiButton variant="primary" icon="skip-forward" size="sm" @click="emit('next-turn')">
          {{ t('docs.combat.nextTurn') }}
        </DuiButton>
        <DuiIconButton
          icon="power"
          size="sm"
          :label="t('docs.combat.endCombat')"
          @click="emit('end-combat')"
        />
      </template>
    </footer>
  </section>
</template>

<style scoped>
.combat-tab {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.combat-head {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  border-bottom: 1px solid var(--dui-border);
}

.head-row,
.round-row,
.roll-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.round-row {
  flex-wrap: wrap;
}

.combat-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.combat-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px 12px;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
}

.cb-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
}

.cb-row.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.cb-row.defeated {
  opacity: 0.55;
}

.cb-row.hidden {
  border-style: dashed;
}

.cb-init {
  width: 28px;
  text-align: center;
  font-weight: 700;
  color: var(--dui-accent);
  font-variant-numeric: tabular-nums;
}

.cb-meta {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.cb-name {
  font-size: var(--dui-text-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cb-tags,
.cb-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.combat-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 8px;
  border-top: 1px solid var(--dui-border);
  background: var(--dui-raised);
}
</style>
