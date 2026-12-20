<script setup lang="ts">
import type { ProceduralEffectType } from '@delve/engine';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';

export interface QuickActionPayload {
  id: string;
  label: string;
  formula: string;
  effect: ProceduralEffectType;
  deltaHp?: number;
}

defineProps<{
  tokenName: string;
  /** The token is linked to an actor the viewer may open: shows the sheet button. */
  canOpenSheet?: boolean;
}>();

const emit = defineEmits<{
  'trigger-action': [payload: QuickActionPayload];
  'open-sheet': [];
}>();

const { t } = useI18n();

function run(
  id: string,
  labelKey: string,
  formula: string,
  effect: ProceduralEffectType,
  deltaHp?: number,
): void {
  emit('trigger-action', {
    id,
    label: t(labelKey),
    formula,
    effect,
    deltaHp,
  });
}
</script>

<template>
  <div class="action-hud" role="toolbar" :aria-label="t('game.hud.actionsTitle')">
    <span class="action-actor">{{ tokenName }}</span>

    <button v-if="canOpenSheet" type="button" class="act-btn" @click="emit('open-sheet')">
      <DuiIcon name="scroll-text" :size="14" />
      <span>{{ t('sheets.openSheet') }}</span>
    </button>

    <button
      v-tooltip="t('game.hud.actionVfxHint')"
      type="button"
      class="act-btn"
      @click="run('strike', 'game.hud.actionStrike', '1d20+9', 'slash', -8)"
    >
      <DuiIcon name="sword" :size="14" />
      <span>{{ t('game.hud.actionStrike') }}</span>
    </button>

    <button
      v-tooltip="t('game.hud.actionVfxHint')"
      type="button"
      class="act-btn"
      @click="run('fireball', 'game.hud.actionFireball', '6d6', 'fire', -14)"
    >
      <DuiIcon name="flame" :size="14" />
      <span>{{ t('game.hud.actionFireball') }}</span>
    </button>

    <button
      v-tooltip="t('game.hud.actionVfxHint')"
      type="button"
      class="act-btn"
      @click="run('frost', 'game.hud.actionFrost', '2d4+4', 'ice', -6)"
    >
      <DuiIcon name="snowflake" :size="14" />
      <span>{{ t('game.hud.actionFrost') }}</span>
    </button>

    <button
      v-tooltip="t('game.hud.actionVfxHint')"
      type="button"
      class="act-btn"
      @click="run('shield', 'game.hud.actionShield', '1d20', 'shield')"
    >
      <DuiIcon name="shield-plus" :size="14" />
      <span>{{ t('game.hud.actionShield') }}</span>
    </button>

    <button
      v-tooltip="t('game.hud.actionVfxHint')"
      type="button"
      class="act-btn"
      @click="run('heal', 'game.hud.actionHeal', '1d8+8', 'heal', 10)"
    >
      <DuiIcon name="heart-pulse" :size="14" />
      <span>{{ t('game.hud.actionHeal') }}</span>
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
  background: var(--dui-bg-surface);
  border: 1px solid var(--dui-border);
  box-shadow: var(--dui-shadow-md);
  font-size: var(--dui-text-xs);
  max-width: calc(100% - 480px);
  overflow-x: auto;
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
