<script setup lang="ts">
import { computed } from 'vue';
import type { TokenDocument } from '@delve/shared';
import { computeHealthEstimate, type TokenDisplayPolicy } from '@delve/engine';
import { DuiIcon, useI18n } from '@delve/ui';

/** Which token the distance is measured to (`pf2e-hud` `TARGET_CHECKS`). */
export type TooltipTarget = 'selected' | 'targeted' | 'persistent' | 'character';

export interface HoveredTokenTooltipData {
  token: TokenDocument;
  hpCurrent: number;
  hpMax: number;
  hpTemp: number;
  isOwner: boolean;
  distance: {
    target: TooltipTarget;
    value: string;
    /** Known unit, or the scene's own unit as plain text. */
    unit: 'feet' | 'meter' | 'square' | null;
    gridUnits: string;
  } | null;
  screenBounds: { x: number; y: number; width: number; height: number } | null;
}

/** `pf2e-hud` `TooltipPF2eHUD`: distance and Health Status of the hovered token. Never interactive. */
const props = defineProps<{
  data: HoveredTokenTooltipData;
  isGm: boolean;
  policy: TokenDisplayPolicy;
  showStatus: boolean;
}>();

const { t } = useI18n();

const TARGET_ICONS: Record<TooltipTarget, string> = {
  selected: 'maximize-2',
  targeted: 'crosshair',
  persistent: 'image',
  character: 'user',
};

/** The world token display matrix can hide the health of allies or enemies from players. */
const status = computed(() => {
  if (!props.showStatus || props.data.hpMax <= 0) return null;
  if (!props.isGm && !props.data.isOwner) {
    const ally = props.data.token.disposition === 'friendly';
    if ((ally ? props.policy.allyHealth : props.policy.enemyHealth) === 'none') return null;
  }
  return computeHealthEstimate(
    props.data.hpCurrent + props.data.hpTemp,
    props.data.hpMax,
    props.policy.locale,
    props.policy.healthStatuses,
  );
});

const LABEL_HEIGHT = 58;
const style = computed(() => {
  const b = props.data.screenBounds;
  if (!b) return { display: 'none' };
  const below = b.y - LABEL_HEIGHT < 0;
  return {
    left: `${Math.round(b.x + b.width / 2)}px`,
    top: `${Math.round(below ? b.y + b.height + 6 : b.y - 6)}px`,
    transform: below ? 'translateX(-50%)' : 'translate(-50%, -100%)',
  };
});
</script>

<template>
  <div
    v-if="data.distance || status"
    class="token-tooltip"
    :style="style"
    role="status"
    data-testid="token-hover-tooltip"
  >
    <span v-if="data.distance" class="tt-line" data-testid="tooltip-distance">
      <DuiIcon :name="TARGET_ICONS[data.distance.target]" :size="13" />
      {{ data.distance.value }}
      {{ data.distance.unit ? t(`game.tooltip.${data.distance.unit}`) : data.distance.gridUnits }}
    </span>
    <span
      v-if="status"
      class="tt-line"
      :style="{ color: status.colorHex }"
      data-testid="tooltip-status"
    >
      {{ status.label }}
    </span>
  </div>
</template>

<style scoped>
.token-tooltip {
  position: absolute;
  z-index: 24;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  pointer-events: none;
}

.tt-line {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  color: var(--dui-text);
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  box-shadow: var(--dui-shadow-2);
}
</style>
