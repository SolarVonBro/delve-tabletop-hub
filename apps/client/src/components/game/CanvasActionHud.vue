<script setup lang="ts">
import { computed } from 'vue';
import type { ProceduralEffectType } from '@delve/engine';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';

export interface QuickActionPayload {
  id: string;
  label: string;
  icon?: string;
  formula?: string;
  effect?: ProceduralEffectType;
  deltaHp?: number;
}

const props = withDefaults(
  defineProps<{
    tokenName: string;
    /** The token is linked to an actor the viewer may open: shows the sheet button. */
    canOpenSheet?: boolean;
    /**
     * Real actor-derived actions supplied by the active game system (`HudActionProvider`).
     * Never fabricated/hardcoded — if empty and sheet cannot be opened, the toolbar stays hidden.
     */
    actions?: readonly QuickActionPayload[];
  }>(),
  { canOpenSheet: false, actions: () => [] },
);

const emit = defineEmits<{
  'trigger-action': [payload: QuickActionPayload];
  'open-sheet': [];
}>();

const { t } = useI18n();

const hasContent = computed(() => Boolean(props.canOpenSheet || props.actions.length > 0));
</script>

<template>
  <div v-if="hasContent" class="action-hud" role="toolbar" :aria-label="t('game.hud.actionsTitle')">
    <span class="action-actor">{{ tokenName }}</span>

    <button v-if="canOpenSheet" type="button" class="act-btn" @click="emit('open-sheet')">
      <DuiIcon name="scroll-text" :size="14" />
      <span>{{ t('sheets.openSheet') }}</span>
    </button>

    <button
      v-for="act in actions"
      :key="act.id"
      v-tooltip="act.formula ? `${act.label} (${act.formula})` : act.label"
      type="button"
      class="act-btn"
      @click="emit('trigger-action', act)"
    >
      <DuiIcon :name="act.icon || 'swords'" :size="14" />
      <span>{{ act.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.action-hud {
  position: absolute;
  left: 50%;
  bottom: 66px;
  transform: translateX(-50%);
  z-index: 21;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
  box-shadow: var(--dui-shadow-2);
  font-size: var(--dui-text-xs);
  max-width: calc(100% - 260px);
  overflow-x: auto;
}

@media (max-width: 1520px) {
  .action-hud {
    left: calc(244px + (100% - 256px) / 2);
    max-width: calc(100% - 256px);
  }
}

.action-actor {
  padding-right: 6px;
  border-right: 1px solid var(--dui-border);
  color: var(--dui-accent);
  font-weight: 600;
  white-space: nowrap;
}

.act-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
  white-space: nowrap;
  cursor: pointer;
}

.act-btn:hover {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  background: var(--dui-accent-soft);
}
</style>
