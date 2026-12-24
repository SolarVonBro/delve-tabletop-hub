<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { TokenDocument } from '@delve/shared';
import type {
  SheetRollRequest,
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudModel,
  TokenHudStatPill,
} from '@delve/sdk';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import { hudDragActive, useHudSidebar } from '../../state/hudSidebar';
import { readPoolInput } from '../../state/poolInput';
import TokenHudSidebar from './TokenHudSidebar.vue';

/** Data of the token the HUD is open for. */
export interface TokenActionHudData {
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
    data: TokenActionHudData;
    /** `pf2e-hud` Token HUD layout: around the token, or stacked on one side of it. */
    mode?: 'exploded' | 'left' | 'right';
    viewportWidth: number;
    viewportHeight: number;
    pinnedToPersistent?: boolean;
    /** Opened by hovering: the gaps between the token and the panels hold the pointer. */
    bridged?: boolean;
    alwaysFilter?: boolean;
    filterSignal?: number;
  }>(),
  {
    mode: 'exploded',
    pinnedToPersistent: false,
    bridged: false,
    alwaysFilter: false,
    filterSignal: 0,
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
      show?: 'window' | 'chat';
    },
  ];
  'trigger-section-roll': [payload: Pick<SheetRollRequest, 'label' | 'formula' | 'check'>];
  'hud-action': [actionId: string];
  'pin-to-persistent': [];
  'open-sheet': [];
  'next-speed': [];
  'use-resolve': [event: MouseEvent];
  'pick-alliance': [event: MouseEvent];
  'show-notes': [];
}>();

const { t } = useI18n();

const openDrawerId = useHudSidebar('token');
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

const statColumns = computed(() => {
  if (!props.data.model) return { left: [], right: [] };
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
  (props.data.model?.drawers ?? []).filter((d) => d.id !== 'feats'),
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

/** The token on the screen, kept far enough from the edges for the panels around it. */
const anchorBox = computed(() => {
  const b = props.data.screenBounds;
  if (!b) return null;
  const viewportWidth = Math.max(360, props.viewportWidth || 1280);
  const viewportHeight = Math.max(260, props.viewportHeight || 720);
  return {
    left: Math.round(Math.max(150, Math.min(viewportWidth - 190, b.x))),
    top: Math.round(Math.max(96, Math.min(viewportHeight - 150, b.y))),
    width: Math.max(44, Math.round(b.width)),
    height: Math.max(44, Math.round(b.height)),
    viewportWidth,
    viewportHeight,
  };
});
const anchorStyle = computed(() => {
  const box = anchorBox.value;
  return box
    ? {
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      }
    : { display: 'none' };
});

// --- Sidebar: centred over the token and kept inside the canvas, with its own tabs (`sidebarCeption`) -----
const SIDEBAR_MARGIN = 6;
const TABS_WIDTH = 40;
const sidebarEl = ref<HTMLElement | null>(null);
const sidebarSize = ref({ width: 0, height: 0 });
let sidebarObserver: ResizeObserver | null = null;
watch(sidebarEl, (el) => {
  sidebarObserver?.disconnect();
  sidebarObserver = null;
  if (!el) return;
  const measure = (): void => {
    sidebarSize.value = { width: el.offsetWidth, height: el.offsetHeight };
  };
  measure();
  if (typeof ResizeObserver === 'undefined') return;
  sidebarObserver = new ResizeObserver(measure);
  sidebarObserver.observe(el);
});
onBeforeUnmount(() => sidebarObserver?.disconnect());

const TAB_HEIGHT = 30;
/** A list shorter than the column of tabs carries them on its top edge. */
const tabsOnTop = computed(() => sidebarSize.value.height < drawers.value.length * TAB_HEIGHT + 8);

const sidebarStyle = computed(() => {
  const box = anchorBox.value;
  if (!box) return undefined;
  const { width, height } = sidebarSize.value;
  const place = (center: number, size: number, min: number, max: number): number =>
    Math.max(min, Math.min(max - size - SIDEBAR_MARGIN, center - size / 2));
  const beside = tabsOnTop.value ? SIDEBAR_MARGIN : TABS_WIDTH + SIDEBAR_MARGIN;
  const above = tabsOnTop.value ? TABS_WIDTH + SIDEBAR_MARGIN : SIDEBAR_MARGIN;
  const left = place(box.left + box.width / 2, width, beside, box.viewportWidth);
  const top = place(box.top + box.height / 2, height, above, box.viewportHeight);
  return {
    left: `${Math.round(left - box.left)}px`,
    top: `${Math.round(top - box.top)}px`,
    visibility: width > 0 ? undefined : ('hidden' as const),
  };
});

/** Commits on blur only (Enter blurs), so a relative value such as "-5" is applied exactly once. */
function commitHp(): void {
  const expr = hpDraft.value.trim();
  const current = String(props.data.hpCurrent);
  hpDraft.value = current;
  if (expr && expr !== current) emit('commit-hp', expr);
}

function commitShield(): void {
  const expr = shieldDraft.value.trim();
  const current = props.data.shieldCurrent === null ? '' : String(props.data.shieldCurrent);
  shieldDraft.value = current;
  if (expr && expr !== current) emit('commit-shield', expr);
}

/** Number field of a pool (temporary HP, stamina, resolve): sends `<action>:<value>` once, on blur. */
function commitPool(action: string, current: number, ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const next = readPoolInput(input.value, current);
  input.value = String(current);
  if (next !== null) emit('hud-action', `${action}:${next}`);
}

function toggleDrawer(id: TokenHudDrawerGroup['id']): void {
  openDrawerId.value = openDrawerId.value === id ? null : id;
}
</script>

<template>
  <!-- `pf2e-hud` Token HUD (left click): panels around the token, or one column beside it -->
  <div
    class="exploded-hud-anchor"
    :class="[`mode-${mode}`, { bridged, 'has-sidebar': activeDrawer, faded: hudDragActive }]"
    :style="anchorStyle"
    role="region"
    data-testid="token-action-hud"
    @pointerenter="emit('hover-enter')"
    @pointerleave="emit('hover-leave')"
  >
    <div class="ex-panels">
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
        <div
          v-if="typeof data.model?.hardness === 'number'"
          v-tooltip="t('game.hud.hardness')"
          class="ex-cell"
        >
          <DuiIcon name="shield-half" :size="12" />
          <strong class="ex-num">{{ data.model.hardness }}</strong>
        </div>
        <div v-else v-tooltip="t('game.hud.tempHp')" class="ex-cell">
          <DuiIcon name="heart-pulse" :size="12" class="ico-temp" />
          <input
            :value="data.hpTemp"
            type="text"
            inputmode="numeric"
            class="ex-in sm"
            :disabled="!data.isOwner"
            :aria-label="t('game.hud.tempHp')"
            @focus="($event.target as HTMLInputElement).select()"
            @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
            @blur="commitPool('set-temp-hp', data.hpTemp, $event)"
          />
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
            @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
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
            @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
            @blur="commitShield"
          />
          <span v-else class="ex-sep">—</span>
        </div>

        <template v-if="data.model?.stamina">
          <div v-tooltip="t('game.hud.stamina')" class="ex-cell" data-testid="token-hud-stamina">
            <DuiIcon name="activity" :size="12" class="ico-temp" />
            <input
              :value="data.model.stamina.value"
              type="text"
              inputmode="numeric"
              class="ex-in sm"
              :disabled="!data.isOwner"
              :aria-label="t('game.hud.stamina')"
              @focus="($event.target as HTMLInputElement).select()"
              @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
              @blur="commitPool('set-stamina', data.model.stamina.value, $event)"
            />
            <span class="ex-sep">{{ `/ ${data.model.stamina.max}` }}</span>
          </div>
          <div v-if="data.model.resolve" v-tooltip="t('game.hud.resolve')" class="ex-cell">
            <button
              type="button"
              class="ex-mini-btn"
              :disabled="!data.isOwner"
              :aria-label="t('game.hud.useResolve')"
              @click="emit('use-resolve', $event)"
            >
              <DuiIcon name="flame" :size="12" />
            </button>
            <strong class="ex-num">{{ `${data.model.resolve.value}/${data.model.resolve.max}` }}</strong>
          </div>
        </template>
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
          <button
            v-tooltip="t('game.hud.npcNotes')"
            type="button"
            class="ex-btn"
            :disabled="!data.model.npcExtras.hasNotes"
            :aria-label="t('game.hud.npcNotes')"
            @click="emit('show-notes')"
          >
            <DuiIcon name="file-text" :size="12" />
          </button>
        </template>
        <template v-else>
          <div v-if="heroResource" class="ex-slider">
            <DuiIcon :name="heroResource.icon" :size="12" class="ico-ac" />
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
        <button
          v-if="data.model.speeds?.length"
          v-tooltip="data.model.speeds.map((s) => `${s.label}: ${s.value}`).join(' · ')"
          type="button"
          class="ex-btn"
          :disabled="data.model.speeds.length < 2 || !data.isOwner"
          :aria-label="t('game.hud.changeSpeed')"
          @click="emit('next-speed')"
        >
          <DuiIcon name="footprints" :size="12" class="ico-muted" />
          <strong>{{ data.model.speeds[0]!.value }}</strong>
        </button>
        <button
          v-tooltip="t('game.hud.cycleAlliance')"
          type="button"
          class="ex-btn"
          :class="data.model.alliance ? `alliance-${data.model.alliance}` : ''"
          @click="emit('pick-alliance', $event)"
        >
          <DuiIcon :name="allianceIcon" :size="13" />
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

    </div>

    <!-- Sidebar over the token; the tabs on its edge switch it without going back to the panels -->
    <div
      v-if="activeDrawer"
      ref="sidebarEl"
      class="ex-sidebar-float"
      :style="sidebarStyle"
      @pointerdown.stop
    >
      <div
        class="ex-sidebar-tabs"
        :class="{ top: tabsOnTop, faded: hudDragActive }"
        data-testid="token-hud-sidebar-tabs"
      >
        <button
          v-for="dr in drawers"
          :key="dr.id"
          v-tooltip="dr.label"
          type="button"
          class="ex-sb-btn"
          :class="{ active: openDrawerId === dr.id, disabled: dr.disabled }"
          :disabled="dr.disabled"
          :aria-label="dr.label"
          @click="toggleDrawer(dr.id)"
        >
          <DuiIcon :name="dr.icon" :size="15" />
        </button>
      </div>
      <TokenHudSidebar
        :drawer="activeDrawer"
        :actor-id="data.token.actorId ?? undefined"
        :token-id="data.token.id"
        compact
        :always-filter="alwaysFilter"
        :filter-signal="filterSignal"
        @close="openDrawerId = null"
        @trigger-item="(p) => emit('trigger-drawer-item', p)"
        @trigger-section-roll="(p) => emit('trigger-section-roll', p)"
        @hud-action="(id) => emit('hud-action', id)"
      />
    </div>
  </div>
</template>

<style scoped>
/* Invisible anchor aligned over the token's exact screen rect; 4 exploded panels attach cleanly to its 4 sides! */
.exploded-hud-anchor {
  position: absolute;
  z-index: 25;
  pointer-events: none;
  color: var(--dui-text);
  font-size: 13px;
  transition: opacity 150ms ease;
}

.exploded-hud-anchor.faded .ex-panel {
  opacity: 0.1;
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

.exploded-hud-anchor:not(.faded) .ex-panel {
  pointer-events: auto;
}

/* Its open sidebar lies above the Persistent HUD, otherwise the Token HUD stays below it */
.exploded-hud-anchor.has-sidebar {
  z-index: 27;
}

/* Opened by hovering, the HUD stays open while the pointer crosses the gap between the token and a panel */
.bridged .ex-panel::before {
  content: '';
  position: absolute;
  inset: -16px;
  z-index: -1;
}

/* Exploded: the wrapper has no box, every panel is placed against the token itself. */
.ex-panels {
  display: contents;
}

.mode-left .ex-panels,
.mode-right .ex-panels {
  position: absolute;
  top: 50%;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transform: translateY(-50%);
}

.mode-left .ex-panels {
  right: calc(100% + 8px);
}

.mode-right .ex-panels {
  left: calc(100% + 8px);
}

.mode-left .ex-panels > .ex-panel,
.mode-right .ex-panels > .ex-panel {
  position: relative;
  inset: auto;
  transform: none;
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

/* The sidebar covers the panels it was opened from, as in the module */
.ex-sidebar-float {
  position: absolute;
  z-index: 2;
}

.ex-sidebar-tabs {
  position: absolute;
  top: 0;
  right: calc(100% - 1px);
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm) 0 0 var(--dui-radius-sm);
  background: var(--dui-surface-grad);
  box-shadow: var(--dui-shadow-2);
  pointer-events: auto;
  transition: opacity 150ms ease;
}

.ex-sidebar-tabs.top {
  right: auto;
  left: 8px;
  top: auto;
  bottom: calc(100% - 1px);
  flex-direction: row;
  border-radius: var(--dui-radius-sm) var(--dui-radius-sm) 0 0;
}

.ex-sidebar-tabs.faded {
  opacity: 0.1;
  pointer-events: none;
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
</style>
