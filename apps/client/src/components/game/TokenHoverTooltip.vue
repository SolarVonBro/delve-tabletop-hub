<script setup lang="ts">
import { computed } from 'vue';
import type { TokenDocument } from '@delve/shared';
import type { ConditionVisualSpec, TokenHudModel } from '@delve/sdk';
import { computeHealthEstimate, type TokenDisplayPolicy } from '@delve/engine';
import { DuiIcon, useI18n } from '@delve/ui';

export interface HoveredTokenTooltipData {
  token: TokenDocument;
  portrait: string;
  hpCurrent: number;
  hpMax: number;
  hpTemp: number;
  shieldCurrent: number | null;
  shieldMax: number | null;
  isOwner: boolean;
  model: TokenHudModel | null;
  screenBounds: { x: number; y: number; width: number; height: number } | null;
}

const props = defineProps<{
  data: HoveredTokenTooltipData;
  isGm: boolean;
  policy: TokenDisplayPolicy;
  conditions: readonly ConditionVisualSpec[];
  locale: 'ru' | 'en';
  viewportWidth: number;
  viewportHeight: number;
}>();

const { t } = useI18n();

const isAlly = computed(() => props.data.token.disposition === 'friendly' || props.data.isOwner);
const showFullStats = computed(() => props.isGm || props.data.isOwner);

const showName = computed(() => {
  if (props.isGm) return true;
  const mode = isAlly.value ? props.policy.allyName : props.policy.enemyName;
  if (mode === 'always' || mode === 'hover') return true;
  if (mode === 'owner') return props.data.isOwner;
  return false;
});

const healthMode = computed(() => {
  if (props.isGm || props.data.isOwner) return 'numbers' as const;
  return isAlly.value ? props.policy.allyHealth : props.policy.enemyHealth;
});

const healthEstimate = computed(() =>
  computeHealthEstimate(props.data.hpCurrent, props.data.hpMax, props.locale),
);

const hpPercent = computed(() => {
  const max = Math.max(1, props.data.hpMax);
  return Math.max(0, Math.min(100, Math.round((props.data.hpCurrent / max) * 100)));
});

const showConditions = computed(() => {
  if (props.isGm) return true;
  const mode = isAlly.value ? props.policy.allyConditions : props.policy.enemyConditions;
  return mode === 'all' || (mode === 'owner' && props.data.isOwner);
});

const activeConditions = computed(() => {
  if (!showConditions.value) return [];
  const bySlug = new Map(props.conditions.map((c) => [c.slug, c]));
  const out: Array<{ slug: string; label: string; img: string; value: number | null }> = [];
  for (const raw of props.data.token.statusEffects) {
    const [slugRaw, valRaw] = raw.split(':');
    const slug = (slugRaw ?? '').trim().toLowerCase();
    if (!slug) continue;
    const spec = bySlug.get(slug);
    const parsed = valRaw ? Number(valRaw) : NaN;
    const value = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    out.push({
      slug,
      label: spec ? (props.locale === 'ru' ? spec.labelRu : spec.labelEn) : slug,
      img: spec?.img ?? '',
      value,
    });
  }
  return out;
});

const hasAnyContent = computed(
  () =>
    showName.value ||
    healthMode.value !== 'none' ||
    showFullStats.value ||
    activeConditions.value.length > 0,
);

const tooltipStyle = computed(() => {
  const b = props.data.screenBounds;
  const vw = Math.max(320, props.viewportWidth || 1280);
  const vh = Math.max(240, props.viewportHeight || 720);
  if (!b) return { display: 'none' };
  const placeLeft = b.x + b.width + 260 > vw;
  const left = placeLeft ? Math.max(12, b.x - 246) : Math.min(vw - 246, b.x + b.width + 12);
  const top = Math.max(54, Math.min(vh - 220, b.y));
  return {
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`,
  };
});
</script>

<template>
  <aside
    v-if="hasAnyContent"
    class="tok-tooltip"
    :style="tooltipStyle"
    role="status"
    data-testid="token-hover-tooltip"
  >
    <div class="tt-head">
      <img v-if="data.portrait" :src="data.portrait" alt="" class="tt-avatar" />
      <div class="tt-titles">
        <strong v-if="showName" class="tt-name">{{ data.token.name }}</strong>
        <strong v-else class="tt-name">{{ t('game.hud.unknownCreature') }}</strong>
        <span v-if="showFullStats && data.model?.subtitle" class="tt-sub">
          {{ data.model.subtitle }}
        </span>
      </div>
      <div v-if="showFullStats && data.model?.ac" class="tt-ac">
        <DuiIcon name="shield" :size="14" />
        <span>{{ data.model.ac.value }}</span>
      </div>
    </div>

    <!-- Health (Exact Numbers, Bar Only, or Qualitative Estimate) -->
    <div v-if="healthMode !== 'none'" class="tt-hp">
      <template v-if="healthMode === 'estimate'">
        <span class="tt-estimate" :style="{ color: healthEstimate.colorHex }">
          {{ healthEstimate.label }}
        </span>
      </template>
      <template v-else>
        <div class="tt-bar-track">
          <div class="tt-bar-fill" :style="{ width: `${hpPercent}%` }" />
        </div>
        <div v-if="healthMode === 'numbers'" class="tt-hp-nums">
          <span>{{ `${data.hpCurrent} / ${data.hpMax}` }}</span>
          <span v-if="data.hpTemp > 0" class="tt-temp">{{ `+${data.hpTemp}` }}</span>
          <span v-if="data.shieldMax !== null && data.shieldCurrent !== null" class="tt-sh">
            {{ `${data.shieldCurrent}/${data.shieldMax}` }}
          </span>
        </div>
      </template>
    </div>

    <!-- Saves, Perception & Speeds (GM & Owner) -->
    <div v-if="showFullStats && data.model" class="tt-stats">
      <span v-if="data.model.perception" class="tt-pill">
        {{ `${data.model.perception.shortLabel} ${data.model.perception.value}` }}
      </span>
      <span v-for="sv in data.model.saves ?? []" :key="sv.id" class="tt-pill">
        {{ `${sv.shortLabel} ${sv.value}` }}
      </span>
      <span v-for="sp in (data.model.speeds ?? []).slice(0, 2)" :key="sp.label" class="tt-pill muted">
        {{ `${sp.value} ${t('game.hud.feetShort')}` }}
      </span>
    </div>

    <!-- IWR (GM & Owner) -->
    <div v-if="showFullStats && data.model?.iwr" class="tt-iwr">
      <span v-if="data.model.iwr.immunities.length > 0" class="tt-iwr-row">
        <strong>{{ t('game.hud.iwrImm') }}:</strong>
        {{ data.model.iwr.immunities.slice(0, 3).join(', ') }}
      </span>
      <span v-if="data.model.iwr.weaknesses.length > 0" class="tt-iwr-row warn">
        <strong>{{ t('game.hud.iwrWeak') }}:</strong>
        {{ data.model.iwr.weaknesses.slice(0, 3).join(', ') }}
      </span>
      <span v-if="data.model.iwr.resistances.length > 0" class="tt-iwr-row info">
        <strong>{{ t('game.hud.iwrRes') }}:</strong>
        {{ data.model.iwr.resistances.slice(0, 3).join(', ') }}
      </span>
    </div>

    <!-- Active Conditions -->
    <div v-if="activeConditions.length > 0" class="tt-conds">
      <span v-for="c in activeConditions" :key="c.slug" class="tt-cond-chip">
        <img v-if="c.img" :src="c.img" alt="" class="tt-cond-img" />
        <span>{{ c.value !== null ? `${c.label} ${c.value}` : c.label }}</span>
      </span>
    </div>
  </aside>
</template>

<style scoped>
.tok-tooltip {
  position: absolute;
  z-index: 24;
  width: 236px;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
}

.tt-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tt-avatar {
  width: 30px;
  height: 30px;
  border-radius: 999px;
  object-fit: cover;
  border: 1px solid var(--dui-border-brass);
  flex: none;
}

.tt-titles {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.tt-name {
  font-family: var(--dui-font-heading);
  font-size: 0.92rem;
  color: var(--dui-accent);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tt-sub {
  font-size: 10px;
  color: var(--dui-text-muted);
}

.tt-ac {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  color: var(--dui-accent);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.tt-hp {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.tt-estimate {
  font-size: 12px;
  font-weight: 700;
}

.tt-bar-track {
  height: 6px;
  border-radius: 999px;
  background: var(--dui-sunken);
  overflow: hidden;
  border: 1px solid var(--dui-border);
}

.tt-bar-fill {
  height: 100%;
  background: var(--dui-success);
}

.tt-hp-nums {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.tt-temp {
  color: var(--dui-info);
}

.tt-sh {
  color: var(--dui-accent);
  margin-left: auto;
}

.tt-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.tt-pill {
  padding: 2px 5px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.tt-pill.muted {
  color: var(--dui-text-muted);
}

.tt-iwr {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 10px;
  color: var(--dui-text-muted);
}

.tt-iwr-row.warn strong {
  color: var(--dui-warning);
}

.tt-iwr-row.info strong {
  color: var(--dui-info);
}

.tt-conds {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.tt-cond-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 5px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  font-size: 10px;
  font-weight: 600;
}

.tt-cond-img {
  width: 14px;
  height: 14px;
  border-radius: 2px;
  object-fit: cover;
}
</style>
