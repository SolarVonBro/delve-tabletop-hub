<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { TokenDocument } from '@delve/shared';
import type { ConditionVisualSpec } from '@delve/sdk';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';

export interface TokenHudSnapshot {
  document: TokenDocument;
  hpCurrent: number;
  hpMax: number;
  hpTemp: number;
  shieldCurrent: number | null;
  shieldMax: number | null;
  targeted: boolean;
  inCombat: boolean;
  canEdit: boolean;
  canOpenSheet: boolean;
  /** Token bounding rectangle in canvas-container local pixels (null = fallback centered). */
  screenBounds: { x: number; y: number; width: number; height: number } | null;
}

const props = defineProps<{
  token: TokenHudSnapshot;
  isGm: boolean;
  conditions: readonly ConditionVisualSpec[];
  locale: 'ru' | 'en';
  viewportWidth: number;
  viewportHeight: number;
}>();

const emit = defineEmits<{
  'commit-hp': [expr: string];
  'commit-shield': [expr: string];
  'commit-elevation': [elevation: number];
  'increment-status': [spec: ConditionVisualSpec];
  'decrement-status': [spec: ConditionVisualSpec];
  'clear-statuses': [];
  'toggle-combat': [];
  'toggle-target': [];
  'toggle-hidden': [];
  'open-sheet': [];
  configure: [];
  close: [];
}>();

const { t } = useI18n();

const hpDraft = ref(String(props.token.hpCurrent));
const shieldDraft = ref(
  props.token.shieldCurrent !== null ? String(props.token.shieldCurrent) : '',
);
const elevDraft = ref(String(props.token.document.elevation));
const statusOpen = ref(false);
const statusQuery = ref('');

watch(
  () => [props.token.document.id, props.token.hpCurrent] as const,
  ([, hp]) => {
    hpDraft.value = String(hp);
  },
);

watch(
  () => [props.token.document.id, props.token.shieldCurrent] as const,
  ([, sh]) => {
    shieldDraft.value = sh !== null ? String(sh) : '';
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
    statusQuery.value = '';
  },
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

const filteredConditions = computed(() => {
  const q = statusQuery.value.trim().toLowerCase();
  if (!q) return props.conditions;
  return props.conditions.filter(
    (c) =>
      c.labelRu.toLowerCase().includes(q) ||
      c.labelEn.toLowerCase().includes(q) ||
      c.slug.includes(q),
  );
});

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

/** Open the condition palette on the side with more free screen space. */
const statusSideClass = computed(() => {
  const b = props.token.screenBounds;
  const vw = Math.max(320, props.viewportWidth || 1280);
  const cx = b ? b.x + b.width * 0.5 : vw * 0.5;
  return cx > vw * 0.56 ? 'open-left' : 'open-right';
});

function commitHp(): void {
  const expr = hpDraft.value.trim();
  if (!expr) {
    hpDraft.value = String(props.token.hpCurrent);
    return;
  }
  emit('commit-hp', expr);
}

function commitShield(): void {
  const expr = shieldDraft.value.trim();
  if (!expr) {
    shieldDraft.value = props.token.shieldCurrent !== null ? String(props.token.shieldCurrent) : '';
    return;
  }
  emit('commit-shield', expr);
}

function commitElevation(): void {
  const n = Number(elevDraft.value.trim().replace(',', '.'));
  if (!Number.isFinite(n)) {
    elevDraft.value = String(props.token.document.elevation);
    return;
  }
  emit('commit-elevation', Math.round(n));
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
    <!-- Top Bar 1: HP input (accepts absolute "15" or relative "-8" / "+5") + Temp HP -->
    <div class="hud-bar hud-bar-top">
      <div class="bar-pill hp-pill" :title="t('game.hud.hpInputHint')">
        <DuiIcon name="heart" :size="12" class="hp-icon" />
        <input
          v-model="hpDraft"
          class="bar-input"
          type="text"
          inputmode="decimal"
          :disabled="!token.canEdit"
          :aria-label="t('game.hud.hp')"
          data-testid="token-hud-hp-input"
          @focus="($event.target as HTMLInputElement).select()"
          @keydown.enter.prevent="
            commitHp();
            ($event.target as HTMLInputElement).blur();
          "
          @blur="commitHp"
        />
        <span class="bar-max">{{ `/ ${token.hpMax}` }}</span>
        <span v-if="token.hpTemp > 0" class="temp-pill">{{ `+${token.hpTemp}` }}</span>
      </div>
    </div>

    <!-- Bottom Bar 2: Shield HP (shown when actor carries a shield) -->
    <div v-if="token.shieldMax !== null" class="hud-bar hud-bar-bottom">
      <div class="bar-pill shield-pill" :title="t('game.hud.shieldInputHint')">
        <DuiIcon name="shield" :size="12" class="shield-icon" />
        <input
          v-model="shieldDraft"
          class="bar-input"
          type="text"
          inputmode="decimal"
          :disabled="!token.canEdit"
          :aria-label="t('game.hud.statusShield')"
          @focus="($event.target as HTMLInputElement).select()"
          @keydown.enter.prevent="
            commitShield();
            ($event.target as HTMLInputElement).blur();
          "
          @blur="commitShield"
        />
        <span class="bar-max">{{ `/ ${token.shieldMax}` }}</span>
      </div>
    </div>

    <!-- Left Column: Elevation, Configure Token, Status Effects Grid, Toggle Combat -->
    <div class="hud-col hud-col-left">
      <div v-tooltip="t('game.hud.elevation')" class="elev-box">
        <DuiIcon name="arrow-up" :size="11" class="elev-icon" />
        <input
          v-model="elevDraft"
          class="elev-input"
          type="text"
          inputmode="numeric"
          :disabled="!token.canEdit"
          :aria-label="t('game.hud.elevation')"
          data-testid="token-hud-elevation-input"
          @focus="($event.target as HTMLInputElement).select()"
          @keydown.enter.prevent="
            commitElevation();
            ($event.target as HTMLInputElement).blur();
          "
          @blur="commitElevation"
        />
      </div>

      <button
        v-if="isGm"
        v-tooltip="t('game.hud.configure')"
        type="button"
        class="hud-btn"
        :aria-label="t('game.hud.configure')"
        @click="emit('configure')"
      >
        <DuiIcon name="settings" :size="16" />
      </button>

      <button
        v-tooltip="t('game.hud.statusEffects')"
        type="button"
        class="hud-btn"
        :class="{ active: statusOpen || activeStatusMap.size > 0 }"
        :aria-label="t('game.hud.statusEffects')"
        data-testid="token-hud-status-toggle"
        @click="statusOpen = !statusOpen"
      >
        <DuiIcon name="sparkles" :size="16" />
        <span v-if="activeStatusMap.size > 0" class="btn-count">{{ activeStatusMap.size }}</span>
      </button>

      <button
        v-if="isGm"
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
    </div>

    <!-- Right Column: Toggle Visibility (GM), Toggle Target, Open Actor Sheet -->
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
        v-if="token.canOpenSheet"
        v-tooltip="t('sheets.openSheet')"
        type="button"
        class="hud-btn"
        :aria-label="t('sheets.openSheet')"
        @click="emit('open-sheet')"
      >
        <DuiIcon name="scroll-text" :size="16" />
      </button>
    </div>

    <!-- Foundry 42-Condition Color Icon Grid Popover (LMB = +1/toggle, RMB = -1/remove) -->
    <div
      v-if="statusOpen"
      class="status-palette"
      :class="statusSideClass"
      data-testid="token-hud-status-palette"
    >
      <div class="palette-head">
        <input
          v-model="statusQuery"
          class="palette-search"
          type="search"
          :placeholder="t('game.hud.filterConditions')"
        />
        <button
          v-if="isGm && activeStatusMap.size > 0"
          type="button"
          class="clear-btn"
          :title="t('game.hud.clearConditions')"
          @click="emit('clear-statuses')"
        >
          <DuiIcon name="trash-2" :size="13" />
        </button>
      </div>

      <div class="condition-grid">
        <button
          v-for="cond in filteredConditions"
          :key="cond.slug"
          v-tooltip="conditionTooltip(cond)"
          type="button"
          class="cond-tile"
          :class="{ active: activeStatusMap.has(cond.slug) }"
          :data-condition-slug="cond.slug"
          @click.left="emit('increment-status', cond)"
          @contextmenu.prevent="emit('decrement-status', cond)"
        >
          <img :src="cond.img" :alt="conditionLabel(cond)" class="cond-img" loading="lazy" />
          <span
            v-if="activeStatusMap.has(cond.slug) && activeStatusMap.get(cond.slug) !== null"
            class="cond-val"
          >
            {{ activeStatusMap.get(cond.slug) }}
          </span>
        </button>
      </div>
      <div class="palette-hint">{{ t('game.hud.conditionsHint') }}</div>
    </div>
  </section>
</template>

<style scoped>
.foundry-token-hud {
  position: absolute;
  z-index: 26;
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
  bottom: calc(100% + 16px);
}

.hud-bar-bottom {
  top: calc(100% + 16px);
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
  color: var(--dui-accent);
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
  gap: 5px;
  pointer-events: auto;
}

.hud-col-left {
  right: calc(100% + 14px);
  align-items: flex-end;
}

.hud-col-right {
  left: calc(100% + 14px);
  align-items: flex-start;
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

.status-palette {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 268px;
  max-height: 320px;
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

.status-palette.open-right {
  left: calc(100% + 52px);
}

.status-palette.open-left {
  right: calc(100% + 52px);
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

.clear-btn {
  width: 26px;
  height: 26px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-danger-soft);
  color: var(--dui-danger);
  cursor: pointer;
}

.clear-btn:hover {
  background: var(--dui-danger);
  color: var(--dui-on-danger);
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
  width: 36px;
  height: 36px;
  padding: 2px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  cursor: pointer;
  overflow: hidden;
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

.cond-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 2px;
  display: block;
}

.cond-val {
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
  text-align: center;
}

.palette-hint {
  font-size: 10px;
  color: var(--dui-text-muted);
  text-align: center;
}
</style>
