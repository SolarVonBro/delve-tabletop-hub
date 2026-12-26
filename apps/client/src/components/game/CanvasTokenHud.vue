<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { TokenDocument } from '@delve/shared';
import type { ConditionVisualSpec } from '@delve/sdk';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import type { TokenHudBar } from '../../state/tokenResourceSync';

export interface TokenHudSnapshot {
  document: TokenDocument;
  actorType?: string;
  /** Values of the attributes chosen as Bar 1 (bottom) and Bar 2 (top). */
  bars: [TokenHudBar | null, TokenHudBar | null];
  hpCurrent: number;
  hpMax: number;
  hpTemp: number;
  shieldCurrent: number | null;
  shieldMax: number | null;
  targeted: boolean;
  inCombat: boolean;
  canEdit: boolean;
  canConfigure?: boolean;
  canOpenSheet: boolean;
  selectedCount?: number;
  /** Party token action (`PartyClownCar`): deposit members around the token or retrieve them into it. */
  partyClownCar?: 'deposit' | 'retrieve' | null;
  /** Token bounding rectangle in canvas-container local pixels (null = fallback centered). */
  screenBounds: { x: number; y: number; width: number; height: number } | null;
}

const props = withDefaults(
  defineProps<{
    token: TokenHudSnapshot;
    isGm: boolean;
    gamePaused?: boolean;
    conditions: readonly ConditionVisualSpec[];
    deadIconUrl?: string;
    locale: 'ru' | 'en';
    viewportWidth: number;
    viewportHeight: number;
  }>(),
  {
    gamePaused: false,
    deadIconUrl: '',
  },
);

const emit = defineEmits<{
  'commit-bar': [attribute: string, expr: string];
  'commit-elevation': [elevation: number];
  'bring-to-front': [];
  'send-to-back': [];
  'toggle-lock': [];
  'set-movement-action': [action: TokenDocument['movementAction']];
  'increment-status': [spec: ConditionVisualSpec];
  'decrement-status': [spec: ConditionVisualSpec, opts?: { clearAll?: boolean }];
  'toggle-overlay': [slug: string];
  'add-persistent-damage': [expr: string];
  'clear-statuses': [];
  'toggle-combat': [];
  'toggle-target': [];
  'toggle-hidden': [];
  'party-clown-car': [];
  configure: [];
  close: [];
}>();

const { t } = useI18n();

const barText = (index: 0 | 1): string => String(props.token.bars[index]?.value ?? '');
const barDrafts = ref([barText(0), barText(1)]);
/** Bar 2 is drawn above the token, Bar 1 below it. */
const barRows = computed(() =>
  ([1, 0] as const).flatMap((index) => {
    const bar = props.token.bars[index];
    if (!bar) return [];
    const kind =
      bar.attribute === 'attributes.hp'
        ? 'hp'
        : bar.attribute === 'attributes.shield.hp'
          ? 'shield'
          : 'other';
    return [{ index, bar, kind }];
  }),
);
const elevDraft = ref(String(props.token.document.elevation));
const statusOpen = ref(false);
const movementOpen = ref(false);
const statusQuery = ref('');
const hoveredStatusTitle = ref('');
const persistentPromptOpen = ref(false);
const persistentExpr = ref('1d6 bleed');

const MOVEMENT_ACTIONS: readonly TokenDocument['movementAction'][] = [
  'walk',
  'crawl',
  'climb',
  'swim',
  'fly',
  'burrow',
  'blink',
];

watch(
  () => [props.token.document.id, barText(0), barText(1)] as const,
  ([, first, second]) => {
    barDrafts.value = [first, second];
  },
);

watch(
  () => [props.token.document.id, props.token.document.elevation] as const,
  ([, elev]) => {
    elevDraft.value = String(elev);
  },
);

watch(
  () => props.token.document.id,
  () => {
    statusOpen.value = false;
    movementOpen.value = false;
    persistentPromptOpen.value = false;
    statusQuery.value = '';
    hoveredStatusTitle.value = '';
  },
);

const elevationDisabled = computed(
  () => !props.token.canEdit || props.token.document.locked || (props.gamePaused && !props.isGm),
);

const canConfigureToken = computed(
  () => props.isGm || Boolean(props.token.canConfigure),
);

/** Maps normalized condition slug -> numeric value (or `null` for unvalued active condition). */
const activeStatusMap = computed(() => {
  const map = new Map<string, number | null>();
  for (const raw of props.token.document.statusEffects) {
    const [slugRaw, valRaw] = raw.split(':');
    const slug = (slugRaw ?? '').trim().toLowerCase();
    if (!slug) continue;
    const parsed = valRaw !== undefined && valRaw !== '' ? Number(valRaw) : null;
    map.set(slug, parsed !== null && Number.isFinite(parsed) ? parsed : null);
  }
  return map;
});

/** Slugs automatically granted/locked by an active parent condition (e.g. dying -> unconscious -> prone/blinded/off-guard). */
const lockedSlugs = computed(() => {
  const locked = new Set<string>();
  const active = activeStatusMap.value;
  if (active.has('dying')) locked.add('unconscious');
  if (active.has('unconscious')) {
    locked.add('blinded');
    locked.add('off-guard');
    locked.add('prone');
  }
  if (active.has('paralyzed') || active.has('restrained')) {
    locked.add('off-guard');
    locked.add('immobilized');
  }
  if (active.has('grabbed')) {
    locked.add('off-guard');
    locked.add('immobilized');
  }
  if (active.has('prone') || active.has('hidden') || active.has('undetected')) {
    locked.add('off-guard');
  }
  return locked;
});

const visibleConditions = computed(() => {
  const actorType = (props.token.actorType ?? '').toLowerCase();
  const isLootOrVehicle = actorType === 'loot' || actorType === 'vehicle';
  const q = statusQuery.value.trim().toLowerCase();
  return props.conditions.filter((c) => {
    // 1-to-1 PF2e `StatusEffects.onRenderTokenHUD` loot/vehicle filter:
    if (c.slug === 'hidden' && isLootOrVehicle) return false;
    if (c.slug === 'broken' && !isLootOrVehicle) return false;
    if (!q) return true;
    return (
      c.labelRu.toLowerCase().includes(q) ||
      c.labelEn.toLowerCase().includes(q) ||
      c.slug.includes(q)
    );
  });
});

const isDeadActive = computed(
  () => props.token.document.overlayEffect === 'dead' || activeStatusMap.value.has('dead'),
);

const anchorStyle = computed(() => {
  const b = props.token.screenBounds;
  const vw = Math.max(320, props.viewportWidth || 1280);
  const vh = Math.max(240, props.viewportHeight || 720);

  if (!b) {
    return {
      left: `${Math.round(vw * 0.5)}px`,
      top: `${Math.round(vh * 0.45)}px`,
      '--tok-w': '84px',
      '--tok-h': '84px',
    };
  }

  const cx = Math.min(vw - 110, Math.max(110, b.x + b.width * 0.5));
  const cy = Math.min(vh - 110, Math.max(120, b.y + b.height * 0.5));
  const clampedW = Math.min(220, Math.max(48, Math.round(b.width)));
  const clampedH = Math.min(220, Math.max(48, Math.round(b.height)));

  return {
    left: `${Math.round(cx)}px`,
    top: `${Math.round(cy)}px`,
    '--tok-w': `${clampedW}px`,
    '--tok-h': `${clampedH}px`,
  };
});

/** Open popovers on the side with more free screen space. */
const statusSideClass = computed(() => {
  const b = props.token.screenBounds;
  const vw = Math.max(320, props.viewportWidth || 1280);
  const cx = b ? b.x + b.width * 0.5 : vw * 0.5;
  return cx > vw * 0.56 ? 'open-left' : 'open-right';
});

/** Commits on blur only (Enter blurs), so a relative value such as "-5" is applied exactly once. */
function commitBar(index: 0 | 1): void {
  const bar = props.token.bars[index];
  const expr = barDrafts.value[index]!.trim();
  barDrafts.value[index] = barText(index);
  if (bar && expr && expr !== barText(index)) emit('commit-bar', bar.attribute, expr);
}

function onBarWheel(index: 0 | 1, ev: WheelEvent): void {
  const bar = props.token.bars[index];
  if (!props.token.canEdit || !bar?.editable) return;
  const step = ev.shiftKey ? 5 : 1;
  emit('commit-bar', bar.attribute, ev.deltaY < 0 ? `+${step}` : `-${step}`);
}

function commitElevation(): void {
  if (elevationDisabled.value) {
    elevDraft.value = String(props.token.document.elevation);
    return;
  }
  const raw = elevDraft.value.trim().replace(',', '.');
  if (!raw) {
    elevDraft.value = String(props.token.document.elevation);
    return;
  }
  if (raw.startsWith('=')) {
    const n = Number(raw.slice(1).trim());
    if (Number.isFinite(n)) emit('commit-elevation', Math.round(n));
    return;
  }
  if (raw.startsWith('+') || raw.startsWith('-')) {
    const d = Number(raw);
    if (Number.isFinite(d)) emit('commit-elevation', Math.round(props.token.document.elevation + d));
    return;
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    elevDraft.value = String(props.token.document.elevation);
    return;
  }
  emit('commit-elevation', Math.round(n));
}

function onElevWheel(ev: WheelEvent): void {
  if (elevationDisabled.value) return;
  const step = ev.shiftKey ? 10 : 5;
  emit('commit-elevation', props.token.document.elevation + (ev.deltaY < 0 ? step : -step));
}

function conditionLabel(c: ConditionVisualSpec): string {
  return props.locale === 'ru' ? c.labelRu : c.labelEn;
}

function conditionTooltip(c: ConditionVisualSpec): string {
  const title = conditionLabel(c);
  const val = activeStatusMap.value.get(c.slug);
  const badge = val !== undefined && val !== null ? ` ${val}` : '';
  const desc = props.locale === 'ru' ? c.descriptionRu : c.descriptionEn;
  return desc && desc !== title ? `${title}${badge} — ${desc}` : `${title}${badge}`;
}

function onConditionLeftClick(c: ConditionVisualSpec): void {
  if (c.slug === 'persistent-damage') {
    persistentPromptOpen.value = true;
    return;
  }
  emit('increment-status', c);
}

function onConditionRightClick(c: ConditionVisualSpec, ev: MouseEvent): void {
  if (ev.shiftKey) {
    emit('toggle-overlay', c.slug);
    return;
  }
  emit('decrement-status', c, { clearAll: ev.ctrlKey || ev.metaKey });
}

function submitPersistentDamage(): void {
  const clean = persistentExpr.value.trim();
  if (clean) {
    emit('add-persistent-damage', clean);
  }
  persistentPromptOpen.value = false;
}

function toggleStatusPalette(): void {
  movementOpen.value = false;
  statusOpen.value = !statusOpen.value;
}

function toggleMovementPalette(): void {
  statusOpen.value = false;
  movementOpen.value = !movementOpen.value;
}
</script>

<template>
  <section
    class="foundry-token-hud"
    :style="anchorStyle"
    :aria-label="token.document.name"
    data-testid="foundry-token-hud"
    @pointerdown.stop
    @contextmenu.prevent.stop
  >
    <!-- Foundry bars: Bar 2 above, Bar 1 below; input takes `15`, `+5`, `-5`, `=5`, `50%`, or the wheel -->
    <div
      v-for="row in barRows"
      :key="row.index"
      class="hud-bar"
      :class="row.index === 0 ? 'hud-bar-bottom' : 'hud-bar-top'"
    >
      <div
        class="bar-pill"
        :class="`${row.kind}-pill`"
        :title="t(row.kind === 'shield' ? 'game.hud.shieldInputHint' : 'game.hud.hpInputHint')"
        @wheel.prevent="onBarWheel(row.index, $event)"
      >
        <DuiIcon v-if="row.kind === 'hp'" name="heart" :size="12" class="hp-icon" />
        <DuiIcon v-else-if="row.kind === 'shield'" name="shield" :size="12" class="shield-icon" />
        <input
          v-model="barDrafts[row.index]"
          class="bar-input"
          type="text"
          inputmode="decimal"
          :disabled="!token.canEdit || !row.bar.editable"
          :aria-label="
            t(row.index === 0 ? 'game.windows.token.bar1Attribute' : 'game.windows.token.bar2Attribute')
          "
          :data-testid="row.index === 0 ? 'token-hud-hp-input' : 'token-hud-bar2-input'"
          @focus="($event.target as HTMLInputElement).select()"
          @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
          @blur="commitBar(row.index)"
        />
        <span class="bar-max">{{ `/ ${row.bar.max}` }}</span>
        <span v-if="row.bar.temp > 0" class="temp-pill">{{ `+${row.bar.temp}` }}</span>
      </div>
    </div>

    <!-- Canonical Foundry Left Column: Elevation, Sort (Front/Back), Configure, Lock -->
    <div class="hud-col hud-col-left">
      <div
        v-tooltip="t('game.hud.elevation')"
        class="elev-box"
        :class="{ disabled: elevationDisabled }"
        @wheel.prevent="onElevWheel"
      >
        <DuiIcon name="arrow-up" :size="11" class="elev-icon" />
        <input
          v-model="elevDraft"
          class="elev-input"
          type="text"
          inputmode="numeric"
          :disabled="elevationDisabled"
          :aria-label="t('game.hud.elevation')"
          data-testid="token-hud-elevation-input"
          @focus="($event.target as HTMLInputElement).select()"
          @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
          @blur="commitElevation"
        />
      </div>

      <div v-if="isGm" class="sort-pair">
        <button
          v-tooltip="t('game.hud.bringToFront')"
          type="button"
          class="hud-btn hud-btn-sm"
          :aria-label="t('game.hud.bringToFront')"
          data-testid="token-hud-sort-front"
          @click="emit('bring-to-front')"
        >
          <DuiIcon name="chevrons-up" :size="14" />
        </button>
        <button
          v-tooltip="t('game.hud.sendToBack')"
          type="button"
          class="hud-btn hud-btn-sm"
          :aria-label="t('game.hud.sendToBack')"
          data-testid="token-hud-sort-back"
          @click="emit('send-to-back')"
        >
          <DuiIcon name="chevrons-down" :size="14" />
        </button>
      </div>

      <button
        v-if="canConfigureToken"
        v-tooltip="t('game.hud.configure')"
        type="button"
        class="hud-btn"
        :aria-label="t('game.hud.configure')"
        data-testid="token-hud-configure"
        @click="emit('configure')"
      >
        <DuiIcon name="settings" :size="16" />
      </button>

      <button
        v-if="isGm"
        v-tooltip="token.document.locked ? t('game.hud.unlockToken') : t('game.hud.lockToken')"
        type="button"
        class="hud-btn"
        :class="{ active: token.document.locked }"
        :aria-label="t('game.hud.lockToken')"
        data-testid="token-hud-lock-toggle"
        @click="emit('toggle-lock')"
      >
        <DuiIcon :name="token.document.locked ? 'lock' : 'lock-open'" :size="15" />
      </button>
    </div>

    <!-- Canonical Foundry v13 Right Column: Visibility, Status Effects, Target, Combat, Movement Action -->
    <div class="hud-col hud-col-right">
      <button
        v-if="isGm"
        v-tooltip="token.document.hidden ? t('game.hud.visible') : t('game.hud.hidden')"
        type="button"
        class="hud-btn"
        :class="{ active: token.document.hidden }"
        :aria-label="t('game.hud.hidden')"
        data-testid="token-hud-visibility-toggle"
        @click="emit('toggle-hidden')"
      >
        <DuiIcon :name="token.document.hidden ? 'eye-off' : 'eye'" :size="16" />
      </button>

      <button
        v-if="isGm && token.partyClownCar"
        v-tooltip="
          token.partyClownCar === 'retrieve'
            ? t('game.hud.clownCarRetrieve')
            : t('game.hud.clownCarDeposit')
        "
        type="button"
        class="hud-btn"
        :class="{ active: token.partyClownCar === 'retrieve' }"
        :aria-label="
          token.partyClownCar === 'retrieve'
            ? t('game.hud.clownCarRetrieve')
            : t('game.hud.clownCarDeposit')
        "
        data-testid="token-hud-clown-car"
        @click="emit('party-clown-car')"
      >
        <DuiIcon :name="token.partyClownCar === 'retrieve' ? 'log-in' : 'log-out'" :size="16" />
      </button>

      <button
        v-else
        v-tooltip="t('game.hud.statusEffects')"
        type="button"
        class="hud-btn"
        :class="{ active: statusOpen || activeStatusMap.size > 0 || isDeadActive }"
        :aria-label="t('game.hud.statusEffects')"
        data-testid="token-hud-status-toggle"
        @click="toggleStatusPalette"
      >
        <DuiIcon name="sparkles" :size="16" />
        <span v-if="activeStatusMap.size > 0" class="btn-count">{{ activeStatusMap.size }}</span>
      </button>

      <button
        v-tooltip="t('game.hud.target')"
        type="button"
        class="hud-btn"
        :class="{ active: token.targeted }"
        :aria-label="t('game.hud.target')"
        data-testid="token-hud-target-toggle"
        @click="emit('toggle-target')"
      >
        <DuiIcon name="target" :size="16" />
      </button>

      <button
        v-if="token.canEdit"
        v-tooltip="token.inCombat ? t('game.hud.removeCombat') : t('game.hud.addCombat')"
        type="button"
        class="hud-btn"
        :class="{ active: token.inCombat }"
        :aria-label="t('game.hud.addCombat')"
        data-testid="token-hud-combat-toggle"
        @click="emit('toggle-combat')"
      >
        <DuiIcon name="swords" :size="16" />
      </button>

      <button
        v-if="token.canEdit"
        v-tooltip="t('game.hud.movementAction')"
        type="button"
        class="hud-btn"
        :class="{ active: movementOpen || token.document.movementAction !== 'walk' }"
        :aria-label="t('game.hud.movementAction')"
        data-testid="token-hud-movement-toggle"
        @click="toggleMovementPalette"
      >
        <DuiIcon name="footprints" :size="15" />
      </button>
    </div>

    <!-- v13 Movement Action Palette -->
    <div
      v-if="movementOpen"
      class="movement-palette"
      :class="statusSideClass"
      data-testid="token-hud-movement-palette"
    >
      <div class="palette-title-bar">{{ t('game.hud.movementAction') }}</div>
      <button
        v-for="act in MOVEMENT_ACTIONS"
        :key="act"
        type="button"
        class="move-item"
        :class="{ active: token.document.movementAction === act }"
        :data-movement-action="act"
        @click="
          emit('set-movement-action', act);
          movementOpen = false;
        "
      >
        <span>{{ t(`game.hud.movementActions.${act}`) }}</span>
        <DuiIcon v-if="token.document.movementAction === act" name="check" :size="12" />
      </button>
    </div>

    <!-- Foundry + PF2e 42-Condition + Dead Overlay Grid (LMB +1, RMB -1, Ctrl+RMB all, Shift+RMB 60% Overlay) -->
    <div
      v-if="statusOpen"
      class="status-palette"
      :class="statusSideClass"
      data-testid="token-hud-status-palette"
    >
      <div class="palette-title-bar" :class="{ active: Boolean(hoveredStatusTitle) }">
        <span>{{ hoveredStatusTitle || t('game.hud.statusEffects') }}</span>
        <span v-if="(token.selectedCount ?? 1) > 1" class="multi-badge">
          {{ t('game.hud.multiTokenCount', { count: token.selectedCount ?? 1 }) }}
        </span>
      </div>

      <div class="palette-head">
        <input
          v-model="statusQuery"
          class="palette-search"
          type="search"
          :placeholder="t('game.hud.filterConditions')"
        />
        <button
          v-if="isGm && (activeStatusMap.size > 0 || isDeadActive)"
          type="button"
          class="clear-btn"
          :title="t('game.hud.clearConditions')"
          @click="emit('clear-statuses')"
        >
          <DuiIcon name="trash-2" :size="13" />
        </button>
      </div>

      <div v-if="persistentPromptOpen" class="persistent-box">
        <label class="persistent-label">{{ t('game.hud.persistentDamagePrompt') }}</label>
        <div class="persistent-row">
          <input
            v-model="persistentExpr"
            class="palette-search"
            type="text"
            @keydown.enter.prevent="submitPersistentDamage"
          />
          <button type="button" class="confirm-btn" @click="submitPersistentDamage">
            <DuiIcon name="check" :size="13" />
          </button>
        </div>
      </div>

      <div class="condition-grid">
        <!-- Canonical PF2e Dead Overlay tile -->
        <button
          v-tooltip="t('game.hud.deadOverlay')"
          type="button"
          class="cond-tile"
          :class="{ active: isDeadActive, overlay: token.document.overlayEffect === 'dead' }"
          data-condition-slug="dead"
          @mouseenter="hoveredStatusTitle = t('game.hud.deadOverlay')"
          @mouseleave="hoveredStatusTitle = ''"
          @click.left="emit('toggle-overlay', 'dead')"
          @contextmenu.prevent="emit('toggle-overlay', 'dead')"
        >
          <img
            v-if="deadIconUrl"
            :src="deadIconUrl"
            :alt="t('game.hud.deadOverlay')"
            class="cond-img"
            loading="lazy"
          />
          <DuiIcon v-else name="skull" :size="18" />
        </button>

        <button
          v-for="cond in visibleConditions"
          :key="cond.slug"
          v-tooltip="conditionTooltip(cond)"
          type="button"
          class="cond-tile"
          :class="{
            active: activeStatusMap.has(cond.slug),
            overlay: token.document.overlayEffect === cond.slug,
            locked: lockedSlugs.has(cond.slug),
          }"
          :data-condition-slug="cond.slug"
          @mouseenter="hoveredStatusTitle = conditionLabel(cond)"
          @mouseleave="hoveredStatusTitle = ''"
          @click.left="onConditionLeftClick(cond)"
          @contextmenu.prevent="onConditionRightClick(cond, $event)"
        >
          <img :src="cond.img" :alt="conditionLabel(cond)" class="cond-img" loading="lazy" />
          <span
            v-if="activeStatusMap.has(cond.slug) && activeStatusMap.get(cond.slug) !== null"
            class="cond-val"
          >
            {{ activeStatusMap.get(cond.slug) }}
          </span>
          <span v-else-if="lockedSlugs.has(cond.slug)" class="cond-lock">
            <DuiIcon name="lock" :size="9" />
          </span>
        </button>
      </div>
      <div class="palette-hint">{{ t('game.hud.conditionsHintFull') }}</div>
    </div>
  </section>
</template>

<style scoped>
.foundry-token-hud {
  position: absolute;
  z-index: 24;
  width: var(--tok-w, 84px);
  height: var(--tok-h, 84px);
  transform: translate(-50%, -50%);
  pointer-events: none;
  font-size: var(--dui-text-xs);
  color: var(--dui-text);
}

.hud-bar {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  pointer-events: auto;
  z-index: 27;
}

.hud-bar-top {
  bottom: calc(100% + 14px);
}

.hud-bar-bottom {
  top: calc(100% + 14px);
}

.bar-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass-strong);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
  white-space: nowrap;
}

.hp-icon {
  color: var(--dui-success);
  flex: none;
}

.shield-icon {
  color: var(--dui-info);
  flex: none;
}

.bar-input {
  width: 44px;
  height: 20px;
  padding: 0 4px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.bar-input:focus {
  outline: none;
  border-color: var(--dui-accent);
}

.bar-max {
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
}

.temp-pill {
  padding: 1px 5px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-info-soft);
  color: var(--dui-info);
  font-weight: 700;
  font-size: 10px;
}

.hud-col {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  gap: 4px;
  pointer-events: auto;
}

.hud-col-left {
  /* Clear of the bar inputs, which are wider than a small token. */
  right: max(100% + 14px, 50% + 68px);
  align-items: flex-end;
}

.hud-col-right {
  left: max(100% + 14px, 50% + 68px);
  align-items: flex-start;
}

.sort-pair {
  display: flex;
  gap: 3px;
}

.elev-box {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 30px;
  padding: 0 5px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
}

.elev-box.disabled {
  opacity: 0.55;
}

.elev-icon {
  color: var(--dui-accent);
  flex: none;
}

.elev-input {
  width: 34px;
  height: 20px;
  padding: 0 2px;
  border: none;
  background: transparent;
  color: var(--dui-text);
  font-size: 11px;
  font-weight: 700;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.elev-input:focus {
  outline: none;
}

.hud-btn {
  position: relative;
  width: 34px;
  height: 34px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-surface-grad);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
  color: var(--dui-text-secondary);
  cursor: pointer;
  transition:
    border-color var(--dui-duration-fast) var(--dui-ease),
    color var(--dui-duration-fast) var(--dui-ease),
    background-color var(--dui-duration-fast) var(--dui-ease);
}

.hud-btn-sm {
  width: 26px;
  height: 24px;
}

.hud-btn:hover {
  border-color: var(--dui-border-brass-strong);
  color: var(--dui-text);
}

.hud-btn.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft-strong);
  color: var(--dui-accent);
}

.btn-count {
  position: absolute;
  right: -4px;
  top: -4px;
  min-width: 15px;
  height: 15px;
  padding: 0 3px;
  border-radius: var(--dui-radius-full);
  background: var(--dui-accent);
  color: var(--dui-on-accent);
  font-size: 9px;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.status-palette,
.movement-palette {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-radius: var(--dui-radius-lg);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass-strong);
  box-shadow: var(--dui-shadow-3), var(--dui-brass-outline);
  pointer-events: auto;
  z-index: 28;
}

.status-palette {
  width: 274px;
  max-height: 356px;
}

.movement-palette {
  width: 162px;
}

.status-palette.open-right,
.movement-palette.open-right {
  /* Beside the button column (34px), which itself starts 14px from the token or bar */
  left: calc(max(100% + 14px, 50% + 68px) + 40px);
}

.status-palette.open-left,
.movement-palette.open-left {
  right: calc(max(100% + 14px, 50% + 68px) + 40px);
}

.palette-title-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 22px;
  padding: 2px 6px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
  font-size: 11px;
  font-weight: 700;
  color: var(--dui-text-secondary);
}

.palette-title-bar.active {
  color: var(--dui-accent);
  border-color: var(--dui-border-brass);
}

.multi-badge {
  font-size: 10px;
  color: var(--dui-accent);
}

.move-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid transparent;
  background: var(--dui-sunken);
  color: var(--dui-text-secondary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.move-item:hover {
  border-color: var(--dui-border-brass);
  color: var(--dui-text);
}

.move-item.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.palette-head {
  display: flex;
  align-items: center;
  gap: 5px;
}

.palette-search {
  flex: 1 1 auto;
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 11px;
}

.palette-search:focus {
  outline: none;
  border-color: var(--dui-accent);
}

.clear-btn,
.confirm-btn {
  width: 26px;
  height: 26px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  cursor: pointer;
}

.clear-btn {
  background: var(--dui-danger-soft);
  color: var(--dui-danger);
}

.clear-btn:hover {
  background: var(--dui-danger);
  color: var(--dui-on-danger);
}

.confirm-btn {
  background: var(--dui-accent-soft-strong);
  color: var(--dui-accent);
}

.persistent-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border-brass);
}

.persistent-label {
  font-size: 10px;
  color: var(--dui-text-muted);
}

.persistent-row {
  display: flex;
  gap: 4px;
}

.condition-grid {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
  overflow-y: auto;
  padding-right: 2px;
}

.cond-tile {
  position: relative;
  width: 37px;
  height: 37px;
  padding: 2px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text);
  cursor: pointer;
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition:
    border-color var(--dui-duration-fast) var(--dui-ease),
    transform var(--dui-duration-fast) var(--dui-ease);
}

.cond-tile:hover {
  border-color: var(--dui-border-brass-strong);
  transform: scale(1.06);
}

.cond-tile.active {
  border-color: var(--dui-accent);
  box-shadow: 0 0 0 1px var(--dui-accent);
  background: var(--dui-accent-soft);
}

.cond-tile.overlay {
  border-color: var(--dui-danger);
  box-shadow: 0 0 0 1px var(--dui-danger);
}

.cond-tile.locked {
  opacity: 0.78;
}

.cond-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 2px;
  display: block;
}

.cond-val,
.cond-lock {
  position: absolute;
  right: 1px;
  bottom: 1px;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 3px;
  background: var(--dui-crimson);
  border: 1px solid var(--dui-accent);
  color: var(--dui-text);
  font-size: 9px;
  font-weight: 800;
  line-height: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.palette-hint {
  font-size: 10px;
  color: var(--dui-text-muted);
  text-align: center;
}
</style>
