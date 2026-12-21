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
  'trigger-stat': [pill: TokenHudStatPill];
  'trigger-drawer-item': [
    payload: { item: TokenHudDrawerItem; formulaOverride?: string; rollDamage?: boolean },
  ];
  'hud-action': [actionId: string];
  'pin-to-persistent': [];
  'increment-status': [spec: ConditionVisualSpec];
  'decrement-status': [spec: ConditionVisualSpec];
}>();

const { t } = useI18n();

const openDrawerId = ref<TokenHudDrawerGroup['id'] | null>(null);
const hpDraft = ref(String(props.data.hpCurrent));

watch(
  () => [props.data.token.id, props.data.hpCurrent] as const,
  ([id, hp], [prevId]) => {
    hpDraft.value = String(hp);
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
  const out: Array<{ spec: ConditionVisualSpec | null; slug: string; label: string; img: string; value: number | null }> = [];
  for (const raw of props.data.token.statusEffects) {
    const [slugRaw, valRaw] = raw.split(':');
    const slug = (slugRaw ?? '').trim().toLowerCase();
    if (!slug) continue;
    const spec = bySlug.get(slug) ?? null;
    const parsed = valRaw ? Number(valRaw) : NaN;
    const value = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    out.push({
      spec,
      slug,
      label: spec ? (props.locale === 'ru' ? spec.labelRu : spec.labelEn) : slug,
      img: spec?.img ?? '',
      value,
    });
  }
  return out;
});

const statGridPills = computed<TokenHudStatPill[]>(() => {
  if (!showFullStats.value || !props.data.model) return [];
  const out: TokenHudStatPill[] = [];
  if (props.data.model.perception) out.push(props.data.model.perception);
  for (const sv of props.data.model.saves ?? []) out.push(sv);
  for (const sk of props.data.model.quickSkills ?? []) out.push(sk);
  return out.slice(0, 6);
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

const drawers = computed<readonly TokenHudDrawerGroup[]>(() =>
  showFullStats.value ? (props.data.model?.drawers ?? []) : [],
);

const activeDrawer = computed<TokenHudDrawerGroup | null>(() => {
  if (!openDrawerId.value) return null;
  return drawers.value.find((d) => d.id === openDrawerId.value) ?? null;
});

const hasAnyContent = computed(
  () =>
    showName.value ||
    healthMode.value !== 'none' ||
    showFullStats.value ||
    activeConditions.value.length > 0,
);

const placeOnLeft = computed(() => {
  const b = props.data.screenBounds;
  const vw = Math.max(320, props.viewportWidth || 1280);
  if (!b) return false;
  return b.x + b.width + 320 > vw;
});

const tooltipStyle = computed(() => {
  const b = props.data.screenBounds;
  const vw = Math.max(320, props.viewportWidth || 1280);
  const vh = Math.max(240, props.viewportHeight || 720);
  if (!b) return { display: 'none' };
  const cardW = showFullStats.value ? 276 : 210;
  const left = placeOnLeft.value
    ? Math.max(12, b.x - cardW - 10)
    : Math.min(vw - cardW - 12, b.x + b.width + 10);
  const top = Math.max(54, Math.min(vh - 240, b.y - 6));
  return {
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`,
  };
});

function commitHp(): void {
  const expr = hpDraft.value.trim();
  if (!expr) {
    hpDraft.value = String(props.data.hpCurrent);
    return;
  }
  emit('commit-hp', expr);
}

function onHeroPipClick(idx: number): void {
  if (!heroResource.value) return;
  const next = heroResource.value.value === idx ? idx - 1 : idx;
  emit('hud-action', `set-hero-point:${Math.max(0, next)}`);
}

function toggleDrawer(id: TokenHudDrawerGroup['id']): void {
  openDrawerId.value = openDrawerId.value === id ? null : id;
}
</script>

<template>
  <aside
    v-if="hasAnyContent"
    class="tok-hud-wrap"
    :class="{ interactive: isInteractive, faded: fadeOnDrag, 'open-left': placeOnLeft }"
    :style="tooltipStyle"
    role="region"
    data-testid="token-hover-tooltip"
    @pointerenter="emit('hover-enter')"
    @pointerleave="emit('hover-leave')"
    @pointerdown.stop
  >
    <!-- Main Interactive Token HUD Card -->
    <div class="tok-hud-card" :class="{ full: showFullStats }">
      <div class="tt-main">
        <!-- Header -->
        <div class="tt-head">
          <img v-if="data.portrait" :src="data.portrait" alt="" class="tt-avatar" draggable="false" />
          <div class="tt-titles">
            <strong v-if="showName" class="tt-name">{{ data.token.name }}</strong>
            <strong v-else class="tt-name">{{ t('game.hud.unknownCreature') }}</strong>
            <span v-if="showFullStats && data.model?.subtitle" class="tt-sub">
              {{ data.model.subtitle }}
            </span>
          </div>

          <div v-if="showFullStats && heroResource" class="tt-hero-pips">
            <button
              v-for="n in heroResource.max"
              :key="n"
              type="button"
              class="tt-pip"
              :class="{ filled: n <= heroResource.value }"
              :aria-label="`${heroResource.label} ${n}`"
              @click="onHeroPipClick(n)"
            />
          </div>

          <button
            v-if="showFullStats"
            v-tooltip="pinnedToPersistent ? t('game.hud.unpinHud') : t('game.hud.pinHud')"
            type="button"
            class="tt-pin-btn"
            :class="{ active: pinnedToPersistent }"
            :aria-label="pinnedToPersistent ? t('game.hud.unpinHud') : t('game.hud.pinHud')"
            @click="emit('pin-to-persistent')"
          >
            <DuiIcon :name="pinnedToPersistent ? 'lock' : 'lock-open'" :size="11" />
          </button>
        </div>

        <!-- Vitals: Interactive HP/Temp + AC + Raise Shield + Take Cover (GM/Owner) or Policy Health -->
        <div v-if="healthMode !== 'none'" class="tt-vitals">
          <template v-if="healthMode === 'estimate'">
            <span class="tt-estimate" :style="{ color: healthEstimate.colorHex }">
              {{ healthEstimate.label }}
            </span>
          </template>
          <template v-else-if="showFullStats">
            <div class="tt-hp-edit" :title="t('game.hud.hpInputHint')">
              <div class="tt-hp-fill" :style="{ width: `${hpPercent}%` }" />
              <DuiIcon name="heart" :size="11" class="tt-hp-ico" />
              <input
                v-model="hpDraft"
                type="text"
                inputmode="decimal"
                class="tt-hp-in"
                :aria-label="t('game.hud.hp')"
                @focus="($event.target as HTMLInputElement).select()"
                @keydown.enter.prevent="
                  commitHp();
                  ($event.target as HTMLInputElement).blur();
                "
                @blur="commitHp"
              />
              <span class="tt-hp-max">{{ `/ ${data.hpMax}` }}</span>
              <span v-if="data.hpTemp > 0" class="tt-temp">{{ `+${data.hpTemp}` }}</span>
            </div>

            <span
              v-if="data.model?.ac"
              v-tooltip="data.model.ac.tooltip || String(data.model.ac.value)"
              class="tt-ac"
            >
              <DuiIcon name="shield" :size="12" />
              <span>{{ data.model.ac.value }}</span>
            </span>

            <button
              v-if="raiseShieldToggle"
              v-tooltip="raiseShieldToggle.tooltip || raiseShieldToggle.label"
              type="button"
              class="tt-tog"
              :class="{ active: raiseShieldToggle.active }"
              :aria-label="raiseShieldToggle.label"
              @click="emit('hud-action', raiseShieldToggle.id)"
            >
              <DuiIcon name="shield-plus" :size="12" />
            </button>

            <button
              v-if="takeCoverToggle"
              v-tooltip="takeCoverToggle.tooltip || takeCoverToggle.label"
              type="button"
              class="tt-tog"
              :class="{ active: takeCoverToggle.active }"
              :aria-label="takeCoverToggle.label"
              @click="emit('hud-action', takeCoverToggle.id)"
            >
              <DuiIcon name="brick-wall" :size="12" />
            </button>
          </template>
          <template v-else>
            <div class="tt-bar-track">
              <div class="tt-bar-fill" :style="{ width: `${hpPercent}%` }" />
            </div>
            <div v-if="healthMode === 'numbers'" class="tt-hp-nums">
              <span>{{ `${data.hpCurrent} / ${data.hpMax}` }}</span>
              <span v-if="data.hpTemp > 0" class="tt-temp">{{ `+${data.hpTemp}` }}</span>
            </div>
          </template>
        </div>

        <!-- Dying / Recovery indicator -->
        <button
          v-if="showFullStats && data.model?.dying"
          type="button"
          class="tt-dying"
          @click="emit('hud-action', 'dying-recovery')"
        >
          <DuiIcon name="skull" :size="11" />
          <span>{{ `${t('game.hud.recoveryCheck')} (${data.model.dying.value}/${data.model.dying.max})` }}</span>
        </button>

        <!-- Clickable 6-Stat Grid (Per / Fort / Ref / Will / Stealth / Athletics) -->
        <div v-if="statGridPills.length > 0" class="tt-stat-grid">
          <button
            v-for="st in statGridPills"
            :key="st.id"
            v-tooltip="st.tooltip || st.label"
            type="button"
            class="tt-stat-btn"
            @click="emit('trigger-stat', st)"
          >
            <span class="tt-sk">{{ st.shortLabel }}</span>
            <strong class="tt-sv">{{ st.value }}</strong>
          </button>
        </div>

        <!-- Speeds & IWR -->
        <div
          v-if="showFullStats && data.model && ((data.model.speeds?.length ?? 0) > 0 || data.model.iwr)"
          class="tt-meta-row"
        >
          <span
            v-for="sp in (data.model.speeds ?? []).slice(0, 2)"
            :key="sp.label"
            class="tt-meta-pill"
          >
            <DuiIcon name="footprints" :size="10" />
            {{ `${sp.value} ${t('game.hud.feetShort')}` }}
          </span>
          <span v-if="data.model.iwr?.immunities.length" class="tt-iwr-tag">
            {{ `${t('game.hud.iwrImm')}: ${data.model.iwr.immunities.slice(0, 2).join(', ')}` }}
          </span>
          <span v-if="data.model.iwr?.weaknesses.length" class="tt-iwr-tag warn">
            {{ `${t('game.hud.iwrWeak')}: ${data.model.iwr.weaknesses.slice(0, 2).join(', ')}` }}
          </span>
          <span v-if="data.model.iwr?.resistances.length" class="tt-iwr-tag info">
            {{ `${t('game.hud.iwrRes')}: ${data.model.iwr.resistances.slice(0, 2).join(', ')}` }}
          </span>
        </div>

        <!-- Active Conditions -->
        <div v-if="activeConditions.length > 0" class="tt-conds">
          <button
            v-for="c in activeConditions"
            :key="c.slug"
            v-tooltip="c.value !== null ? `${c.label} ${c.value}` : c.label"
            type="button"
            class="tt-cond"
            :disabled="!showFullStats || !c.spec"
            @click.left="c.spec && emit('increment-status', c.spec)"
            @contextmenu.prevent="c.spec && emit('decrement-status', c.spec)"
          >
            <img v-if="c.img" :src="c.img" :alt="c.label" class="tt-cond-img" draggable="false" />
            <span>{{ c.value !== null ? `${c.label} ${c.value}` : c.label }}</span>
          </button>
        </div>
      </div>

      <!-- Vertical 5-Sidebar Icon Strip right on the Interactive Token HUD -->
      <div v-if="drawers.length > 0" class="tt-sb-strip" data-testid="token-hud-sidebars">
        <button
          v-for="dr in drawers"
          :key="dr.id"
          v-tooltip="dr.label"
          type="button"
          class="tt-sb-btn"
          :class="{ active: openDrawerId === dr.id }"
          :aria-label="dr.label"
          :data-testid="`token-hud-tab-${dr.id}`"
          @click="toggleDrawer(dr.id)"
        >
          <DuiIcon :name="dr.icon" :size="13" />
        </button>
      </div>
    </div>

    <!-- Attached PF2e HUD Sidebar opening cleanly beside the Token HUD -->
    <TokenHudSidebar
      v-if="activeDrawer"
      :drawer="activeDrawer"
      :placement="placeOnLeft ? 'side-left' : 'side-right'"
      compact
      @close="openDrawerId = null"
      @trigger-item="(p) => emit('trigger-drawer-item', p)"
      @hud-action="(id) => emit('hud-action', id)"
    />
  </aside>
</template>

<style scoped>
.tok-hud-wrap {
  position: absolute;
  z-index: 24;
  display: flex;
  align-items: flex-start;
  gap: 6px;
  pointer-events: none;
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
  transition: opacity 150ms ease;
}

.tok-hud-wrap.interactive {
  pointer-events: auto;
}

.tok-hud-wrap.open-left {
  flex-direction: row-reverse;
}

.tok-hud-wrap.faded {
  opacity: 0.16;
  pointer-events: none;
}

.tok-hud-card {
  display: flex;
  align-items: stretch;
  width: 210px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
  overflow: hidden;
}

.tok-hud-card.full {
  width: 274px;
}

.tt-main {
  flex: 1 1 auto;
  min-width: 0;
  padding: 7px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tt-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.tt-avatar {
  width: 30px;
  height: 30px;
  border-radius: 4px;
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
  font-size: 0.9rem;
  color: var(--dui-accent);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tt-sub {
  font-size: 10px;
  color: var(--dui-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tt-hero-pips {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.tt-pip {
  width: 8px;
  height: 8px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  cursor: pointer;
}

.tt-pip.filled {
  background: var(--dui-accent);
  border-color: var(--dui-accent);
}

.tt-pin-btn {
  width: 20px;
  height: 20px;
  padding: 0;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex: none;
}

.tt-pin-btn:hover,
.tt-pin-btn.active {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.tt-vitals {
  display: flex;
  align-items: center;
  gap: 4px;
}

.tt-estimate {
  font-size: 12px;
  font-weight: 700;
}

.tt-hp-edit {
  position: relative;
  flex: 1 1 auto;
  min-width: 78px;
  height: 22px;
  padding: 0 5px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  display: inline-flex;
  align-items: center;
  gap: 2px;
  overflow: hidden;
}

.tt-hp-fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background: var(--dui-success);
  opacity: 0.24;
  pointer-events: none;
}

.tt-hp-ico {
  position: relative;
  color: var(--dui-success);
  flex: none;
}

.tt-hp-in {
  position: relative;
  width: 28px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dui-text);
  font-size: 11px;
  font-weight: 700;
  text-align: right;
  font-variant-numeric: tabular-nums;
  outline: none;
}

.tt-hp-max {
  position: relative;
  font-size: 10px;
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
}

.tt-ac {
  flex: none;
  height: 22px;
  padding: 0 5px;
  border-radius: 3px;
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  color: var(--dui-accent);
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.tt-tog {
  flex: none;
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.tt-tog:hover,
.tt-tog.active {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.tt-bar-track {
  flex: 1 1 auto;
  height: 7px;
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
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.tt-temp {
  position: relative;
  color: var(--dui-info);
  font-weight: 700;
}

.tt-dying {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 6px;
  border-radius: 3px;
  border: 1px solid var(--dui-danger);
  background: var(--dui-danger-soft);
  color: var(--dui-danger);
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
}

.tt-stat-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px;
}

.tt-stat-btn {
  height: 20px;
  padding: 0 5px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10px;
  cursor: pointer;
}

.tt-stat-btn:hover {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.tt-sk {
  color: var(--dui-text-muted);
  font-weight: 600;
}

.tt-sv {
  font-variant-numeric: tabular-nums;
}

.tt-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}

.tt-meta-pill,
.tt-iwr-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text-secondary);
  font-size: 10px;
}

.tt-iwr-tag.warn {
  border-color: var(--dui-warning);
  color: var(--dui-warning);
}

.tt-iwr-tag.info {
  border-color: var(--dui-info);
  color: var(--dui-info);
}

.tt-conds {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
}

.tt-cond {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px 1px 2px;
  border-radius: 3px;
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 10px;
  cursor: pointer;
}

.tt-cond:disabled {
  cursor: default;
}

.tt-cond-img {
  width: 14px;
  height: 14px;
  border-radius: 2px;
  object-fit: cover;
}

.tt-sb-strip {
  width: 28px;
  flex: none;
  display: flex;
  flex-direction: column;
  justify-content: space-evenly;
  align-items: center;
  gap: 2px;
  padding: 4px 2px;
  background: var(--dui-sunken);
  border-left: 1px solid var(--dui-border);
}

.tt-sb-btn {
  width: 22px;
  height: 22px;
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

.tt-sb-btn:hover {
  color: var(--dui-text);
  background: var(--dui-hover);
}

.tt-sb-btn.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}
</style>
