<script setup lang="ts">
import { computed } from 'vue';
import type { ConnectionQuality, ConnectionRoute } from '@delve/networking';
import { useI18n } from '@delve/ui';

/**
 * Signal bars + route of one connection. Colour and bar count say the quality; the tooltip
 * (and the optional label) say how the traffic flows: local network, direct, TURN or relay.
 */
const props = withDefaults(
  defineProps<{
    quality: ConnectionQuality;
    route: ConnectionRoute;
    rttMs?: number | null;
    /** Show the route text next to the bars. */
    showLabel?: boolean;
  }>(),
  { rttMs: null, showLabel: false },
);

const { t } = useI18n();

const bars = computed(() => {
  switch (props.quality) {
    case 'good':
      return 3;
    case 'fair':
      return 2;
    case 'poor':
      return 1;
    default:
      return 0;
  }
});

const routeText = computed(() => t(`net.route.${props.route}`));

const tooltip = computed(() => {
  const parts = [t(`net.quality.${props.quality}`), routeText.value];
  if (props.rttMs !== null && props.rttMs > 0 && props.quality !== 'offline') {
    parts.push(t('net.rtt', { ms: Math.round(props.rttMs) }));
  }
  return parts.join(' · ');
});
</script>

<template>
  <span
    class="conn-indicator"
    :class="`q-${quality}`"
    :title="tooltip"
    :aria-label="tooltip"
    role="img"
    :data-quality="quality"
    :data-route="route"
  >
    <svg class="bars" viewBox="0 0 14 12" width="14" height="12" aria-hidden="true">
      <rect x="0" y="8" width="3" height="4" rx="0.6" :class="{ on: bars >= 1 }" />
      <rect x="5" y="4.5" width="3" height="7.5" rx="0.6" :class="{ on: bars >= 2 }" />
      <rect x="10" y="1" width="3" height="11" rx="0.6" :class="{ on: bars >= 3 }" />
    </svg>
    <span v-if="showLabel" class="route">{{ routeText }}</span>
  </span>
</template>

<style scoped>
.conn-indicator {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
  line-height: 1;
  white-space: nowrap;
}

.bars rect {
  fill: currentColor;
  opacity: 0.22;
}

.bars rect.on {
  opacity: 1;
}

.q-good .bars {
  color: var(--dui-success);
}

.q-fair .bars {
  color: var(--dui-warning);
}

.q-poor .bars {
  color: var(--dui-danger);
}

.q-offline .bars {
  color: var(--dui-text-muted);
}

.route {
  color: var(--dui-text-secondary);
}
</style>
