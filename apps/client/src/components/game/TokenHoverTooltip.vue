<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { TokenDocument } from '@delve/shared';
import type {
  ConditionVisualSpec,
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudModel,
  TokenHudStatPill,
} from '@delve/sdk';
import { computeHealthEstimate, type TokenDisplayPolicy } from '@delve/engine';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import TokenHudSidebar from './TokenHudSidebar.vue';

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

const props = withDefaults(
  defineProps<{
    data: HoveredTokenTooltipData;
    isGm: boolean;
    policy: TokenDisplayPolicy;
    conditions: readonly ConditionVisualSpec[];
    locale: 'ru' | 'en';
    viewportWidth: number;
    viewportHeight: number;
    pinnedToPersistent?: boolean;
    fadeOnDrag?: boolean;
  }>(),
  {
    pinnedToPersistent: false,
    fadeOnDrag: false,
  },
);

const emit = defineEmits<{
  'hover-enter': [];
  'hover-leave': [];
  'commit-hp': [expr: string];
  'commit-shield': [expr: string];
  'trigger-stat': [pill: TokenHudStatPill];
  'trigger-drawer-item': [
    payload: {
      item: TokenHudDrawerItem;
      formulaOverride?: string;
      rollDamage?: boolean;
      rollCrit?: boolean;
      variantLabel?: string;
    },
  ];
  'trigger-section-roll': [payload: { label: string; formula: string }];
  'hud-action': [actionId: string];
  'pin-to-persistent': [];
  'open-sheet': [];
  'increment-status': [spec: ConditionVisualSpec];
  'decrement-status': [spec: ConditionVisualSpec];
}>();

const { t } = useI18n();

const openDrawerId = ref<TokenHudDrawerGroup['id'] | null>(null);
const hpDraft = ref(String(props.data.hpCurrent));
const shieldDraft = ref(props.data.shieldCurrent !== null ? String(props.data.shieldCurrent) : '');

watch(
  () => [props.data.token.id, props.data.hpCurrent, props.data.shieldCurrent] as const,
  ([id, hp, sh], [prevId]) => {
    hpDraft.value = String(hp);
    shieldDraft.value = sh !== null ? String(sh) : '';
    if (id !== prevId) openDrawerId.value = null;
  },
);

const isAlly = computed(() => props.data.token.disposition === 'friendly' || props.data.isOwner);
const showFullStats = computed(() => props.isGm || props.data.isOwner);
const isInteractive = computed(() => showFullStats.value && !props.fadeOnDrag);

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
    const spec = bySlug.get(slug) ?? null;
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

const statColumns = computed(() => {
  if (!showFullStats.value || !props.data.model) return { left: [], right: [] };
  const left = (props.data.model.saves ?? []).slice(0, 3);
  const right: TokenHudStatPill[] = [];
  if (props.data.model.perception) right.push(props.data.model.perception);
  for (const sk of props.data.model.quickSkills ?? []) right.push(sk);
  return { left, right: right.slice(0, 3) };
});

const heroResource = computed(
  () => props.data.model?.resources?.find((r) => r.id === 'hero-points') ?? null,
);
const raiseShieldToggle = computed(
  () => props.data.model?.toggles?.find((tg) => tg.id === 'toggle-raise-shield') ?? null,
);
const takeCoverToggle = computed(
  () => props.data.model?.toggles?.find((tg) => tg.id === 'toggle-take-cover') ?? null,
);

/** 5 Token HUD sidebars (matches pf2e-hud `_token.scss` — Feats stays in Persistent HUD). */
const drawers = computed<readonly TokenHudDrawerGroup[]>(() =>
  showFullStats.value
    ? (props.data.model?.drawers ?? []).filter((d) => d.id !== 'feats')
    : [],
);

const activeDrawer = computed<TokenHudDrawerGroup | null>(() => {
  if (!openDrawerId.value) return null;
  return drawers.value.find((d) => d.id === openDrawerId.value) ?? null;
});

const allianceIcon = computed(() => {
  if (props.data.model?.alliance === 'party') return 'shield-check';
  if (props.data.model?.alliance === 'opposition') return 'skull';
  return 'circle-dot';
});

const hasAnyContent = computed(
  () =>
    showName.value ||
    healthMode.value !== 'none' ||
    showFullStats.value ||
    activeConditions.value.length > 0,
);

/** Anchor wrapper directly over the token's screen bounds (exact exploded PF2e HUD geometry!). */
const anchorStyle = computed(() => {
  const b = props.data.screenBounds;
  if (!b) return { display: 'none' };
  const vw = Math.max(360, props.viewportWidth || 1280);
  const vh = Math.max(260, props.viewportHeight || 720);
  const x = Math.max(150, Math.min(vw - 190, b.x));
  const y = Math.max(96, Math.min(vh - 150, b.y));
  return {
    left: `${Math.round(x)}px`,
    top: `${Math.round(y)}px`,
    width: `${Math.max(44, Math.round(b.width))}px`,
    height: `${Math.max(44, Math.round(b.height))}px`,
  };
});

const sidebarSide = computed<'side-right' | 'side-left'>(() => {
  const b = props.data.screenBounds;
  const vw = Math.max(360, props.viewportWidth || 1280);
  if (!b) return 'side-right';
  return b.x + b.width + 520 > vw ? 'side-left' : 'side-right';
});

function commitHp(): void {
  const expr = hpDraft.value.trim();
  if (!expr) {
    hpDraft.value = String(props.data.hpCurrent);
    return;
  }
  emit('commit-hp', expr);
}

function commitShield(): void {
  const expr = shieldDraft.value.trim();
  if (!expr) {
    shieldDraft.value =
      props.data.shieldCurrent !== null ? String(props.data.shieldCurrent) : '';
    return;
  }
  emit('commit-shield', expr);
}

function toggleDrawer(id: TokenHudDrawerGroup['id']): void {
  openDrawerId.value = openDrawerId.value === id ? null : id;
}
</script>

<template>
  <!-- 1. GM / OWNER: EXACT 4-SIDE EXPLODED PF2e HUD AROUND THE TOKEN (matches home-page.webp!) -->
  <div
    v-if="hasAnyContent && showFullStats"
    class="exploded-hud-anchor"
    :class="{ interactive: isInteractive, faded: fadeOnDrag }"
    :style="anchorStyle"
    role="region"
    data-testid="token-hover-tooltip"
    @pointerenter="emit('hover-enter')"
    @pointerleave="emit('hover-leave')"
  >
    <!-- TOP PANEL: Name + Temp/HP + AC/Cover + Shield/Raise -->
    <div class="ex-panel ex-top" @pointerdown.stop>
      <div class="ex-name-row">
        <strong class="ex-name">{{ data.token.name }}</strong>
        <button
          v-tooltip="pinnedToPersistent ? t('game.hud.unpinHud') : t('game.hud.pinHud')"
          type="button"
          class="ex-mini-btn"
          :class="{ active: pinnedToPersistent }"
          :aria-label="pinnedToPersistent ? t('game.hud.unpinHud') : t('game.hud.pinHud')"
          @click="emit('pin-to-persistent')"
        >
          <DuiIcon :name="pinnedToPersistent ? 'lock' : 'lock-open'" :size="11" />
        </button>
      </div>

      <div class="ex-vitals-grid">
        <div class="ex-cell" :title="t('game.hud.hp')">
          <DuiIcon name="heart-pulse" :size="12" class="ico-temp" />
          <span class="ex-num">{{ data.hpTemp }}</span>
        </div>
        <div class="ex-cell ex-hp-cell" :title="t('game.hud.hpInputHint')">
          <DuiIcon name="heart" :size="12" class="ico-hp" />
          <input
            v-model="hpDraft"
            type="text"
            inputmode="decimal"
            class="ex-in"
            :aria-label="t('game.hud.hp')"
            @focus="($event.target as HTMLInputElement).select()"
            @keydown.enter.prevent="
              commitHp();
              ($event.target as HTMLInputElement).blur();
            "
            @blur="commitHp"
          />
          <span class="ex-sep">/</span>
          <strong class="ex-num">{{ data.hpMax }}</strong>
        </div>

        <button
          v-if="data.model?.ac"
          v-tooltip="data.model.ac.tooltip || String(data.model.ac.value)"
          type="button"
          class="ex-btn"
          :class="{ active: takeCoverToggle?.active }"
          @click="takeCoverToggle && emit('hud-action', takeCoverToggle.id)"
        >
          <DuiIcon :name="takeCoverToggle?.active ? 'brick-wall' : 'shield'" :size="13" class="ico-ac" />
          <strong>{{ data.model.ac.value }}</strong>
        </button>
        <div v-else class="ex-cell" />

        <div class="ex-cell ex-sh-cell">
          <button
            v-tooltip="raiseShieldToggle?.tooltip || raiseShieldToggle?.label || ''"
            type="button"
            class="ex-mini-btn"
            :class="{ active: raiseShieldToggle?.active || data.model?.shield?.raised }"
            :disabled="!raiseShieldToggle"
            @click="raiseShieldToggle && emit('hud-action', raiseShieldToggle.id)"
          >
            <DuiIcon name="shield-plus" :size="13" />
          </button>
          <span class="ex-sep">{{ `(${data.model?.shield?.hardness ?? 0})` }}</span>
          <input
            v-if="data.model?.shield || (data.shieldMax !== null && data.shieldMax > 0)"
            v-model="shieldDraft"
            type="text"
            inputmode="decimal"
            class="ex-in sm"
            :aria-label="t('game.hud.shieldInputHint')"
            @focus="($event.target as HTMLInputElement).select()"
            @keydown.enter.prevent="
              commitShield();
              ($event.target as HTMLInputElement).blur();
            "
            @blur="commitShield"
          />
          <span v-else class="ex-sep">—</span>
        </div>
      </div>
    </div>

    <!-- LEFT PANEL: Hero/Dying/Wounded (or NPC RK/Traits/Notes) + Level/Speed/Alliance -->
    <div v-if="data.model" class="ex-panel ex-left" @pointerdown.stop>
      <div class="ex-lcol">
        <template v-if="data.model.npcExtras">
          <button
            v-tooltip="data.model.npcExtras.recallKnowledgeTooltip || ''"
            type="button"
            class="ex-btn"
            @click="emit('hud-action', 'roll-recall-knowledge')"
          >
            <DuiIcon name="book-open" :size="13" class="ico-ac" />
            <strong>{{ data.model.npcExtras.recallKnowledgeDc ?? '—' }}</strong>
          </button>
          <div v-tooltip="data.model.npcExtras.traitsTooltip || ''" class="ex-cell muted">
            <DuiIcon name="filter" :size="12" />
            <span>{{ t('game.hud.traitsShort') }}</span>
          </div>
          <button type="button" class="ex-btn" @click="emit('open-sheet')">
            <DuiIcon name="file-text" :size="12" />
            <span>...</span>
          </button>
        </template>
        <template v-else>
          <div v-if="heroResource" class="ex-slider">
            <DuiIcon name="sparkles" :size="12" class="ico-ac" />
            <button type="button" class="ex-arr" @click="emit('hud-action', 'dec-hero-point')">
              <DuiIcon name="chevron-left" :size="11" />
            </button>
            <strong>{{ heroResource.value }}</strong>
            <button type="button" class="ex-arr" @click="emit('hud-action', 'inc-hero-point')">
              <DuiIcon name="chevron-right" :size="11" />
            </button>
          </div>
          <div v-if="data.model.dying" class="ex-slider">
            <button
              type="button"
              class="ex-mini-btn"
              :class="{ danger: data.model.dying.value > 0 }"
              @click="emit('hud-action', 'dying-recovery')"
            >
              <DuiIcon name="skull" :size="12" />
            </button>
            <button type="button" class="ex-arr" @click="emit('hud-action', 'dec-dying')">
              <DuiIcon name="chevron-left" :size="11" />
            </button>
            <strong>{{ data.model.dying.value }}</strong>
            <button type="button" class="ex-arr" @click="emit('hud-action', 'inc-dying')">
              <DuiIcon name="chevron-right" :size="11" />
            </button>
          </div>
          <div v-if="data.model.dying" class="ex-slider">
            <DuiIcon name="heart-pulse" :size="12" class="ico-muted" />
            <button type="button" class="ex-arr" @click="emit('hud-action', 'dec-wounded')">
              <DuiIcon name="chevron-left" :size="11" />
            </button>
            <strong>{{ data.model.dying.wounded }}</strong>
            <button type="button" class="ex-arr" @click="emit('hud-action', 'inc-wounded')">
              <DuiIcon name="chevron-right" :size="11" />
            </button>
          </div>
        </template>
      </div>

      <div class="ex-lcol">
        <div class="ex-cell">
          <DuiIcon name="crown" :size="12" class="ico-ac" />
          <strong>{{ data.model.level ?? 0 }}</strong>
        </div>
        <div
          v-tooltip="(data.model.speeds ?? []).map((s) => `${s.label}: ${s.value}`).join(' · ')"
          class="ex-cell"
        >
          <DuiIcon name="footprints" :size="12" class="ico-muted" />
          <strong>{{ data.model.speeds?.[0]?.value ?? 25 }}</strong>
        </div>
        <button
          v-tooltip="t('game.hud.cycleAlliance')"
          type="button"
          class="ex-btn"
          :class="data.model.alliance ? `alliance-${data.model.alliance}` : ''"
          @click="emit('hud-action', `cycle-alliance:${data.model.alliance ?? 'neutral'}`)"
        >
          <DuiIcon :name="allianceIcon" :size="13" />
          <DuiIcon name="rotate-cw" :size="10" />
        </button>
      </div>
    </div>

    <!-- RIGHT PANEL: 3×2 Colored Minimalist-Icon Stats (Fort/Ref/Will | Per/Stealth/Athletics) -->
    <div v-if="statColumns.left.length > 0 || statColumns.right.length > 0" class="ex-panel ex-right" @pointerdown.stop>
      <div class="ex-scol">
        <button
          v-for="st in statColumns.left"
          :key="st.id"
          v-tooltip="st.tooltip || st.label"
          type="button"
          class="tt-stat-btn"
          :style="{ '--st-col': st.color || 'var(--dui-accent)' }"
          @click="emit('trigger-stat', st)"
        >
          <DuiIcon v-if="st.icon" :name="st.icon" :size="13" class="st-ico" />
          <strong>{{ st.value }}</strong>
        </button>
      </div>
      <div class="ex-scol">
        <button
          v-for="st in statColumns.right"
          :key="st.id"
          v-tooltip="st.tooltip || st.label"
          type="button"
          class="tt-stat-btn"
          :style="{ '--st-col': st.color || 'var(--dui-accent)' }"
          @click="emit('trigger-stat', st)"
        >
          <DuiIcon v-if="st.icon" :name="st.icon" :size="13" class="st-ico" />
          <strong>{{ st.value }}</strong>
        </button>
      </div>
    </div>

    <!-- BOTTOM PANEL: 5 Info Icons + Divider + 5 Sidebar Launcher Buttons -->
    <div v-if="data.model" class="ex-panel ex-bottom" @pointerdown.stop>
      <div v-if="data.model.infoBadges && data.model.infoBadges.length > 0" class="ex-icon-row">
        <span
          v-for="inf in data.model.infoBadges"
          :key="inf.id"
          v-tooltip="inf.tooltip || inf.label"
          class="ex-info-ico"
          :class="{ active: inf.active }"
        >
          <DuiIcon :name="inf.icon" :size="13" />
        </span>
      </div>
      <div v-if="drawers.length > 0" class="ex-divider" />
      <div v-if="drawers.length > 0" class="ex-icon-row" data-testid="token-hud-sidebars">
        <button
          v-for="dr in drawers"
          :key="dr.id"
          v-tooltip="dr.label"
          type="button"
          class="ex-sb-btn"
          :class="{ active: openDrawerId === dr.id, disabled: dr.disabled }"
          :disabled="dr.disabled"
          :aria-label="dr.label"
          :data-testid="`token-hud-tab-${dr.id}`"
          @click="toggleDrawer(dr.id)"
        >
          <DuiIcon :name="dr.icon" :size="15" />
        </button>
      </div>
    </div>

    <!-- Attached Multi-Column PF2e HUD Sidebar opening cleanly beside the Exploded Token HUD -->
    <div
      v-if="activeDrawer"
      class="ex-sidebar-float"
      :class="sidebarSide"
      @pointerdown.stop
    >
      <TokenHudSidebar
        :drawer="activeDrawer"
        :placement="sidebarSide"
        compact
        @close="openDrawerId = null"
        @trigger-item="(p) => emit('trigger-drawer-item', p)"
        @trigger-section-roll="(p) => emit('trigger-section-roll', p)"
        @hud-action="(id) => emit('hud-action', id)"
      />
    </div>
  </div>

  <!-- 2. NON-OWNER PLAYER VIEW: Compact Token Tooltip (Health Estimate + Policy-gated Name/Conditions) -->
  <aside
    v-else-if="hasAnyContent"
    class="player-token-tooltip"
    :style="anchorStyle"
    role="status"
    data-testid="token-hover-tooltip"
  >
    <div class="pt-card">
      <strong class="pt-name">{{ showName ? data.token.name : t('game.hud.unknownCreature') }}</strong>
      <div v-if="healthMode === 'estimate'" class="pt-est" :style="{ color: healthEstimate.colorHex }">
        {{ healthEstimate.label }}
      </div>
      <template v-else-if="healthMode !== 'none'">
        <div class="pt-bar"><div class="pt-fill" :style="{ width: `${hpPercent}%` }" /></div>
        <span v-if="healthMode === 'numbers'" class="pt-nums">
          {{ `${data.hpCurrent} / ${data.hpMax}` }}
        </span>
      </template>
      <div v-if="activeConditions.length > 0" class="pt-conds">
        <span v-for="c in activeConditions" :key="c.slug" class="pt-cond">
          <img v-if="c.img" :src="c.img" :alt="c.label" class="pt-cimg" />
          <span>{{ c.value !== null ? `${c.label} ${c.value}` : c.label }}</span>
        </span>
      </div>
    </div>
  </aside>
</template>

<style scoped>
/* Invisible anchor aligned over the hovered token's exact screen rect; 4 exploded panels attach cleanly to its 4 sides! */
.exploded-hud-anchor {
  position: absolute;
  z-index: 25;
  pointer-events: none;
  color: var(--dui-text);
  font-size: 13px;
  transition: opacity 150ms ease;
}

.exploded-hud-anchor.faded {
  opacity: 0.14;
  pointer-events: none;
}

.ex-panel {
  position: absolute;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-3), var(--dui-brass-outline);
  padding: 5px 7px;
  white-space: nowrap;
}

.exploded-hud-anchor.interactive .ex-panel,
.exploded-hud-anchor.interactive .ex-sidebar-float {
  pointer-events: auto;
}

/* Invisible hover bridge under each panel so moving cursor from token to panel NEVER drops hover! */
.ex-panel::before {
  content: '';
  position: absolute;
  inset: -16px;
  z-index: -1;
}

/* TOP PANEL — sits cleanly above BOTH the token AND the taller LEFT/RIGHT panels at any zoom! */
.ex-top {
  left: 50%;
  bottom: calc(50% + max(50%, 54px) + 6px);
  transform: translateX(-50%);
  min-width: 176px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ex-name-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-bottom: 3px;
  border-bottom: 1px solid var(--dui-divider);
}

.ex-name {
  font-family: var(--dui-font-heading);
  font-size: 0.94rem;
  color: var(--dui-accent);
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 150px;
}

.ex-vitals-grid {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 8px;
  align-items: center;
}

.ex-cell,
.ex-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.ex-cell.muted {
  color: var(--dui-text-muted);
}

.ex-btn {
  padding: 2px 5px;
  border-radius: 3px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--dui-text);
  cursor: pointer;
}

.ex-btn:hover,
.ex-btn.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.ex-btn.alliance-party {
  color: var(--dui-success);
}

.ex-btn.alliance-opposition {
  color: var(--dui-danger);
}

.ex-btn.alliance-neutral {
  color: var(--dui-accent);
}

.ex-in {
  width: 34px;
  height: 20px;
  padding: 0 2px;
  border: none;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.1);
  color: var(--dui-text);
  font-size: 12.5px;
  font-weight: 700;
  text-align: center;
  font-variant-numeric: tabular-nums;
  outline: none;
}

.ex-in.sm {
  width: 28px;
}

.ex-sep {
  color: var(--dui-text-muted);
  font-size: 11px;
}

.ex-mini-btn,
.ex-arr {
  width: 20px;
  height: 20px;
  padding: 0;
  border-radius: 3px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.ex-mini-btn:hover:not(:disabled),
.ex-mini-btn.active,
.ex-arr:hover {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.ex-mini-btn.danger {
  color: var(--dui-danger);
}

/* LEFT PANEL */
.ex-left {
  right: calc(100% + 6px);
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: stretch;
  gap: 8px;
}

.ex-lcol {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 4px;
}

.ex-slider {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-variant-numeric: tabular-nums;
}

/* RIGHT PANEL: 3×2 Colored Stat Buttons */
.ex-right {
  left: calc(100% + 6px);
  top: 50%;
  transform: translateY(-50%);
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
}

.ex-scol {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.tt-stat-btn {
  min-width: 62px;
  height: 26px;
  padding: 0 7px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  border-left: 3px solid var(--st-col);
  background: var(--dui-sunken);
  color: var(--dui-text);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  font-size: 13px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}

.tt-stat-btn:hover {
  background: var(--dui-raised);
  border-color: var(--st-col);
}

.st-ico {
  color: var(--st-col);
}

/* BOTTOM PANEL: 5 Info Icons + 5 Sidebar Launchers — sits cleanly below BOTH token AND LEFT/RIGHT panels! */
.ex-bottom {
  left: 50%;
  top: calc(50% + max(50%, 54px) + 6px);
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ex-icon-row {
  display: grid;
  grid-template-columns: repeat(5, 28px);
  gap: 3px;
  justify-items: center;
  align-items: center;
}

.ex-info-ico {
  width: 24px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dui-text-muted);
  opacity: 0.35;
}

.ex-info-ico.active {
  color: var(--dui-accent);
  opacity: 1;
}

.ex-divider {
  height: 1px;
  background: var(--dui-divider);
}

.ex-sb-btn {
  width: 28px;
  height: 26px;
  padding: 0;
  border-radius: 3px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--dui-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.ex-sb-btn:hover:not(:disabled) {
  color: var(--dui-text);
  background: var(--dui-hover);
}

.ex-sb-btn.active {
  color: #e84848;
  border-color: rgba(232, 72, 72, 0.55);
  background: rgba(232, 72, 72, 0.14);
}

.ex-sb-btn.disabled {
  opacity: 0.3;
  cursor: default;
}

/* Floating Multi-Column Sidebar next to the Exploded Token HUD */
.ex-sidebar-float {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  z-index: 28;
}

.ex-sidebar-float.side-right {
  left: calc(100% + 148px);
}

.ex-sidebar-float.side-left {
  right: calc(100% + 148px);
}

.ico-hp {
  color: #6fd492;
}

.ico-temp {
  color: #72b8e8;
}

.ico-ac {
  color: var(--dui-accent);
}

.ico-muted {
  color: var(--dui-text-muted);
}

/* Non-owner Enemy Token Tooltip (compact Health Estimate badge above token) */
.player-token-tooltip {
  position: absolute;
  z-index: 24;
  pointer-events: none;
}

.pt-card {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 8px);
  transform: translateX(-50%);
  min-width: 150px;
  padding: 6px 10px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.pt-name {
  font-family: var(--dui-font-heading);
  font-size: 0.92rem;
  color: var(--dui-accent);
}

.pt-est {
  font-size: 13px;
  font-weight: 800;
}

.pt-bar {
  width: 120px;
  height: 7px;
  border-radius: 999px;
  background: var(--dui-sunken);
  overflow: hidden;
  border: 1px solid var(--dui-border);
}

.pt-fill {
  height: 100%;
  background: var(--dui-success);
}

.pt-nums {
  font-size: 12px;
  font-weight: 700;
}

.pt-conds {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 3px;
}

.pt-cond {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px;
  border-radius: 3px;
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border-brass);
  font-size: 10.5px;
}

.pt-cimg {
  width: 14px;
  height: 14px;
  border-radius: 2px;
}
</style>
