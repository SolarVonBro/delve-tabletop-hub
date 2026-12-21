<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { TokenVariant } from '@delve/shared';
import type {
  ConditionVisualSpec,
  SystemHudAction,
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudModel,
  TokenHudStatPill,
} from '@delve/sdk';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import { writeDragPayload } from '../../state/dragDrop';

export type QuickActionPayload = SystemHudAction;

const props = withDefaults(
  defineProps<{
    tokenId?: string;
    tokenName: string;
    portrait?: string;
    hpCurrent?: number | null;
    hpMax?: number | null;
    hpTemp?: number;
    shieldCurrent?: number | null;
    shieldMax?: number | null;
    canEdit?: boolean;
    pinned?: boolean;
    /** System-agnostic HUD model supplied by active GameSystemPlugin (`TokenHudModelProvider`). */
    model?: TokenHudModel | null;
    /** Active status effects on the token (`['frightened:2', 'encumbered']`). */
    statusEffects?: readonly string[];
    conditions?: readonly ConditionVisualSpec[];
    locale?: 'ru' | 'en';
    /** Alternate token appearances (shown as compact switcher ONLY when > 1). */
    variants?: readonly TokenVariant[];
    activeVariantId?: string | null;
    resolveVariantSrc?: (src: string) => string;
    /** Fallback actions list for systems without a full `TokenHudModelProvider`. */
    actions?: readonly QuickActionPayload[];
  }>(),
  {
    tokenId: '',
    portrait: '',
    hpCurrent: null,
    hpMax: null,
    hpTemp: 0,
    shieldCurrent: null,
    shieldMax: null,
    canEdit: false,
    pinned: false,
    model: null,
    statusEffects: () => [],
    conditions: () => [],
    locale: 'ru',
    variants: () => [],
    activeVariantId: null,
    resolveVariantSrc: (s: string) => s,
    actions: () => [],
  },
);

const emit = defineEmits<{
  'trigger-action': [payload: QuickActionPayload];
  'trigger-drawer-item': [payload: { item: TokenHudDrawerItem; formulaOverride?: string; rollDamage?: boolean }];
  'trigger-stat': [pill: TokenHudStatPill];
  'hud-action': [actionId: string];
  'commit-hp': [expr: string];
  'toggle-pin': [];
  'open-sheet': [];
  'select-variant': [variant: TokenVariant];
  'increment-status': [spec: ConditionVisualSpec];
  'decrement-status': [spec: ConditionVisualSpec];
}>();

const { t } = useI18n();

const openDrawerId = ref<TokenHudDrawerGroup['id'] | null>(null);
const drawerQuery = ref('');
const hpDraft = ref(props.hpCurrent !== null ? String(props.hpCurrent) : '');

watch(
  () => [props.tokenId, props.hpCurrent] as const,
  ([, hp]) => {
    hpDraft.value = hp !== null ? String(hp) : '';
  },
);

watch(
  () => props.tokenId,
  () => {
    drawerQuery.value = '';
  },
);

const drawers = computed<readonly TokenHudDrawerGroup[]>(() => {
  if (props.model?.drawers && props.model.drawers.length > 0) {
    return props.model.drawers;
  }
  if (props.actions.length > 0) {
    return [
      {
        id: 'actions',
        label: t('game.hud.groupActions'),
        icon: 'swords',
        sections: [
          {
            title: t('game.hud.groupActions'),
            items: props.actions.map((a) => ({
              id: a.id,
              label: a.label,
              subtitle: a.subtitle,
              img: a.img,
              formula: a.formula,
              damageFormula: a.damageFormula,
              damageType: a.damageType,
              traits: a.traits,
              kind: a.kind,
              itemId: a.itemId,
              actorId: a.actorId,
              description: a.description,
            })),
          },
        ],
      },
    ];
  }
  return [];
});

const hasContent = computed(() =>
  Boolean(
    props.model ||
      props.actions.length > 0 ||
      (props.hpMax !== null && props.hpMax > 0),
  ),
);

const activeDrawer = computed<TokenHudDrawerGroup | null>(() => {
  if (!openDrawerId.value) return null;
  return drawers.value.find((d) => d.id === openDrawerId.value) ?? null;
});

const filteredDrawerSections = computed(() => {
  const dr = activeDrawer.value;
  if (!dr) return [];
  const q = drawerQuery.value.trim().toLowerCase();
  if (!q) return dr.sections;
  return dr.sections
    .map((sec) => ({
      title: sec.title,
      items: sec.items.filter(
        (it) =>
          it.label.toLowerCase().includes(q) ||
          (it.subtitle ?? '').toLowerCase().includes(q) ||
          (it.traits ?? []).some((tr) => tr.toLowerCase().includes(q)),
      ),
    }))
    .filter((sec) => sec.items.length > 0);
});

const hpPercent = computed(() => {
  if (props.hpCurrent === null || props.hpMax === null || props.hpMax <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((props.hpCurrent / props.hpMax) * 100)));
});

const activeConditionEntries = computed(() => {
  const bySlug = new Map(props.conditions.map((c) => [c.slug, c]));
  const out: Array<{ spec: ConditionVisualSpec; value: number | null; label: string }> = [];
  for (const raw of props.statusEffects) {
    const [slugRaw, valRaw] = raw.split(':');
    const slug = (slugRaw ?? '').trim().toLowerCase();
    const spec = bySlug.get(slug);
    if (!spec) continue;
    const parsed = valRaw ? Number(valRaw) : NaN;
    const value = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    out.push({
      spec,
      value,
      label: props.locale === 'ru' ? spec.labelRu : spec.labelEn,
    });
  }
  return out;
});

function toggleDrawer(id: TokenHudDrawerGroup['id']): void {
  if (openDrawerId.value === id) {
    openDrawerId.value = null;
    return;
  }
  openDrawerId.value = id;
  drawerQuery.value = '';
}

function commitHp(): void {
  const expr = hpDraft.value.trim();
  if (!expr) {
    hpDraft.value = props.hpCurrent !== null ? String(props.hpCurrent) : '';
    return;
  }
  emit('commit-hp', expr);
}

function onDrawerItemDragStart(ev: DragEvent, item: TokenHudDrawerItem): void {
  if (item.kind === 'condition' && item.conditionSlug) {
    const [slug, valRaw] = item.conditionSlug.split(':');
    const parsedVal = valRaw ? Number(valRaw) : null;
    writeDragPayload(ev, {
      kind: 'Condition',
      id: slug ?? item.conditionSlug,
      slug: slug ?? item.conditionSlug,
      name: item.label,
      img: item.img ?? null,
      conditionValue: parsedVal && Number.isFinite(parsedVal) ? parsedVal : null,
    });
    return;
  }
  writeDragPayload(ev, {
    kind: 'SystemAction',
    id: item.id,
    name: item.label,
    img: item.img ?? null,
    actorId: item.actorId,
    itemId: item.itemId,
    actionKind: item.kind === 'condition' ? 'action' : item.kind,
    formula: item.formula,
    damageFormula: item.damageFormula,
    subtitle: item.subtitle,
  });
}

function onConditionDragStart(ev: DragEvent, slug: string, label: string, value: number | null, img: string): void {
  writeDragPayload(ev, {
    kind: 'Condition',
    id: slug,
    slug,
    name: label,
    img,
    conditionValue: value,
  });
}
</script>

<template>
  <section
    v-if="hasContent"
    class="pf2e-persistent-hud"
    role="region"
    :aria-label="t('game.hud.actionsTitle')"
    data-testid="canvas-action-hud"
    @pointerdown.stop
  >
    <!-- Popout PF2e-HUD Sidebar Drawer (opens cleanly above the bottom dock) -->
    <div
      v-if="activeDrawer"
      class="hud-drawer"
      :data-drawer-id="activeDrawer.id"
      data-testid="persistent-hud-drawer"
    >
      <div class="drawer-head">
        <DuiIcon :name="activeDrawer.icon" :size="14" />
        <strong class="drawer-title">{{ activeDrawer.label }}</strong>
        <input
          v-model="drawerQuery"
          type="search"
          class="drawer-search"
          :placeholder="t('game.hud.drawerSearch')"
        />
        <button
          type="button"
          class="drawer-close"
          :aria-label="t('game.windows.close')"
          @click="openDrawerId = null"
        >
          <DuiIcon name="x" :size="14" />
        </button>
      </div>

      <div class="drawer-body">
        <div v-if="filteredDrawerSections.length === 0" class="drawer-empty">
          {{ t('game.hud.drawerEmpty') }}
        </div>
        <div v-for="sec in filteredDrawerSections" :key="sec.title" class="drawer-section">
          <div class="drawer-sec-title">{{ sec.title }}</div>
          <div
            v-for="item in sec.items"
            :key="item.id"
            class="drawer-row"
            draggable="true"
            :data-drawer-item="item.id"
            @dragstart="onDrawerItemDragStart($event, item)"
          >
            <img v-if="item.img" :src="item.img" alt="" class="drawer-icon" draggable="false" />
            <button
              type="button"
              class="drawer-main-btn"
              @click="emit('trigger-drawer-item', { item })"
            >
              <span class="drawer-label">{{ item.label }}</span>
              <span v-if="item.actionCost" class="drawer-cost">{{ item.actionCost }}</span>
              <span v-for="b in item.badges ?? []" :key="b" class="drawer-badge">{{ b }}</span>
              <span v-if="item.subtitle" class="drawer-sub">{{ item.subtitle }}</span>
            </button>

            <!-- Direct PF2e MAP strike buttons (+11 / +6 / +1) + Damage button -->
            <div v-if="item.mapButtons && item.mapButtons.length > 0" class="drawer-map-btns">
              <button
                v-for="(mb, idx) in item.mapButtons"
                :key="idx"
                type="button"
                class="map-btn"
                @click="emit('trigger-drawer-item', { item, formulaOverride: mb.formula })"
              >
                {{ mb.label }}
              </button>
              <button
                v-if="item.damageFormula"
                v-tooltip="item.damageFormula"
                type="button"
                class="map-btn dmg"
                @click="emit('trigger-drawer-item', { item, rollDamage: true })"
              >
                <DuiIcon name="flame" :size="11" />
              </button>
            </div>
            <button
              v-else-if="item.damageFormula"
              v-tooltip="item.damageFormula"
              type="button"
              class="map-btn dmg"
              @click="emit('trigger-drawer-item', { item, rollDamage: true })"
            >
              <DuiIcon name="flame" :size="11" />
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Main Persistent HUD Dock (PF2e HUD style) -->
    <div class="hud-dock">
      <!-- Left: Portrait (double-click opens sheet) + Pin Lock + Variant Mini-Icons -->
      <div class="hud-portrait-wrap">
        <div
          v-tooltip="t('game.hud.doubleClickPortraitHint')"
          class="hud-portrait"
          @dblclick="emit('open-sheet')"
        >
          <img v-if="portrait" :src="portrait" :alt="tokenName" class="hud-portrait-img" />
          <DuiIcon v-else name="user" :size="20" />
          <button
            v-tooltip="pinned ? t('game.hud.unpinHud') : t('game.hud.pinHud')"
            type="button"
            class="pin-btn"
            :class="{ active: pinned }"
            :aria-label="pinned ? t('game.hud.unpinHud') : t('game.hud.pinHud')"
            data-testid="persistent-hud-pin"
            @click.stop="emit('toggle-pin')"
          >
            <DuiIcon :name="pinned ? 'lock' : 'lock-open'" :size="10" />
          </button>
        </div>

        <!-- Compact multi-token variant switcher (shown ONLY when > 1 variant exists) -->
        <div v-if="variants.length > 1" class="hud-variants" data-testid="persistent-hud-variants">
          <button
            v-for="v in variants"
            :key="v.id"
            v-tooltip="v.name || t('game.windows.token.variantDefaultName')"
            type="button"
            class="hud-var-dot"
            :class="{ active: activeVariantId === v.id }"
            @click="emit('select-variant', v)"
          >
            <img v-if="v.src" :src="resolveVariantSrc(v.src)" alt="" class="hud-var-img" />
            <DuiIcon v-else name="user" :size="10" />
          </button>
        </div>
      </div>

      <!-- Center-Left: Name, Vitals (HP/Temp/Shield), AC & Resources -->
      <div class="hud-vitals-col">
        <div class="hud-name-line">
          <span class="hud-actor-name">{{ tokenName }}</span>
          <span v-if="model?.subtitle" class="hud-actor-sub">{{ model.subtitle }}</span>
          <span
            v-if="model?.ac"
            v-tooltip="model.ac.tooltip || String(model.ac.value)"
            class="hud-ac-badge"
            data-testid="persistent-hud-ac"
          >
            <DuiIcon name="shield" :size="13" />
            {{ model.ac.value }}
          </span>
          <span
            v-if="model?.speeds && model.speeds.length > 0"
            class="hud-speed-badge"
          >
            <DuiIcon name="footprints" :size="11" />
            {{ `${model.speeds[0]!.value} ${t('game.hud.feetShort')}` }}
          </span>
        </div>

        <div class="hud-bar-line">
          <div v-if="hpMax !== null && hpMax > 0" class="hud-hp-box" :title="t('game.hud.hpInputHint')">
            <div class="hud-hp-fill" :style="{ width: `${hpPercent}%` }" />
            <DuiIcon name="heart" :size="11" class="hud-hp-ico" />
            <input
              v-model="hpDraft"
              type="text"
              inputmode="decimal"
              class="hud-hp-in"
              :disabled="!canEdit"
              :aria-label="t('game.hud.hp')"
              @focus="($event.target as HTMLInputElement).select()"
              @keydown.enter.prevent="
                commitHp();
                ($event.target as HTMLInputElement).blur();
              "
              @blur="commitHp"
            />
            <span class="hud-hp-max">{{ `/ ${hpMax}` }}</span>
            <span v-if="hpTemp > 0" class="hud-temp-tag">{{ `+${hpTemp}` }}</span>
          </div>

          <!-- Resource Counters (Hero Points, Focus, Dying Recovery) -->
          <button
            v-for="res in model?.resources ?? []"
            :key="res.id"
            v-tooltip="res.tooltip || `${res.label}: ${res.value}/${res.max}`"
            type="button"
            class="hud-res-pill"
            :class="`tone-${res.tone ?? 'accent'}`"
            @click="res.actionId && emit('hud-action', res.actionId)"
          >
            <DuiIcon :name="res.icon" :size="11" />
            <span>{{ `${res.value}/${res.max}` }}</span>
          </button>

          <!-- System Toggles (Raise Shield, Take Cover) -->
          <button
            v-for="tog in model?.toggles ?? []"
            :key="tog.id"
            v-tooltip="tog.tooltip || tog.label"
            type="button"
            class="hud-tog-pill"
            :class="{ active: tog.active }"
            @click="emit('hud-action', tog.id)"
          >
            <DuiIcon v-if="tog.icon" :name="tog.icon" :size="11" />
            <span>{{ tog.label }}</span>
          </button>
        </div>
      </div>

      <!-- Center: Clickable Perception + Saves + Active Condition Icons -->
      <div v-if="model?.perception || (model?.saves && model.saves.length > 0) || activeConditionEntries.length > 0" class="hud-stats-col">
        <div class="hud-stat-row">
          <button
            v-if="model?.perception"
            v-tooltip="model.perception.tooltip || model.perception.label"
            type="button"
            class="stat-roll-btn"
            @click="emit('trigger-stat', model.perception)"
          >
            <span class="stat-k">{{ model.perception.shortLabel }}</span>
            <strong class="stat-v">{{ model.perception.value }}</strong>
          </button>
          <button
            v-for="sv in model?.saves ?? []"
            :key="sv.id"
            v-tooltip="sv.tooltip || sv.label"
            type="button"
            class="stat-roll-btn"
            @click="emit('trigger-stat', sv)"
          >
            <span class="stat-k">{{ sv.shortLabel }}</span>
            <strong class="stat-v">{{ sv.value }}</strong>
          </button>
        </div>

        <div v-if="activeConditionEntries.length > 0" class="hud-cond-strip">
          <button
            v-for="c in activeConditionEntries"
            :key="c.spec.slug"
            v-tooltip="c.value !== null ? `${c.label} ${c.value}` : c.label"
            type="button"
            class="hud-cond-btn"
            draggable="true"
            @dragstart="onConditionDragStart($event, c.spec.slug, c.label, c.value, c.spec.img)"
            @click.left="emit('increment-status', c.spec)"
            @contextmenu.prevent="emit('decrement-status', c.spec)"
          >
            <img :src="c.spec.img" :alt="c.label" class="hud-cond-img" draggable="false" />
            <span v-if="c.value !== null" class="hud-cond-val">{{ c.value }}</span>
          </button>
        </div>
      </div>

      <!-- Right: PF2e HUD Popout Drawer Tabs -->
      <div v-if="drawers.length > 0" class="hud-drawer-tabs">
        <button
          v-for="dr in drawers"
          :key="dr.id"
          v-tooltip="dr.label"
          type="button"
          class="drawer-tab-btn"
          :class="{ active: openDrawerId === dr.id }"
          :data-testid="`persistent-hud-tab-${dr.id}`"
          @click="toggleDrawer(dr.id)"
        >
          <DuiIcon :name="dr.icon" :size="15" />
          <span class="drawer-tab-lbl">{{ dr.label }}</span>
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.pf2e-persistent-hud {
  position: absolute;
  left: 50%;
  bottom: 66px;
  transform: translateX(-50%);
  z-index: 22;
  max-width: calc(100% - 20px);
  font-size: var(--dui-text-xs);
  color: var(--dui-text);
}

.hud-dock {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
}

.hud-portrait-wrap {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.hud-portrait {
  position: relative;
  width: 44px;
  height: 44px;
  border-radius: 999px;
  border: 2px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: visible;
  cursor: pointer;
}

.hud-portrait-img {
  width: 100%;
  height: 100%;
  border-radius: 999px;
  object-fit: cover;
  display: block;
}

.pin-btn {
  position: absolute;
  right: -4px;
  bottom: -4px;
  width: 18px;
  height: 18px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.pin-btn.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.hud-variants {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.hud-var-dot {
  width: 18px;
  height: 18px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  overflow: hidden;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.hud-var-dot.active {
  border-color: var(--dui-accent);
  box-shadow: 0 0 0 1px var(--dui-accent);
}

.hud-var-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.hud-vitals-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.hud-name-line {
  display: flex;
  align-items: center;
  gap: 6px;
}

.hud-actor-name {
  flex: 0 0 auto;
  font-family: var(--dui-font-heading);
  font-size: 0.94rem;
  font-weight: 700;
  color: var(--dui-accent);
  white-space: nowrap;
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hud-actor-sub {
  min-width: 0;
  font-size: 10px;
  color: var(--dui-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hud-ac-badge,
.hud-speed-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.hud-ac-badge {
  border-color: var(--dui-border-brass);
  color: var(--dui-accent);
}

.hud-bar-line {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: nowrap;
}

.hud-hp-box {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  padding: 0 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  overflow: hidden;
}

.hud-hp-fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background: var(--dui-success);
  opacity: 0.22;
  pointer-events: none;
}

.hud-hp-ico {
  position: relative;
  color: var(--dui-success);
  flex: none;
}

.hud-hp-in {
  position: relative;
  width: 34px;
  border: none;
  background: transparent;
  color: var(--dui-text);
  font-size: 11px;
  font-weight: 700;
  text-align: right;
  font-variant-numeric: tabular-nums;
  outline: none;
}

.hud-hp-max {
  position: relative;
  font-size: 10px;
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
}

.hud-temp-tag {
  position: relative;
  font-size: 10px;
  font-weight: 700;
  color: var(--dui-info);
}

.hud-res-pill,
.hud-tog-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  padding: 0 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 10px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.hud-res-pill.tone-accent {
  color: var(--dui-accent);
  border-color: var(--dui-border-brass);
}
.hud-res-pill.tone-danger {
  color: var(--dui-danger);
  border-color: var(--dui-danger);
}
.hud-res-pill.tone-info {
  color: var(--dui-info);
  border-color: var(--dui-info);
}

.hud-tog-pill.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.hud-stats-col {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-left: 8px;
  border-left: 1px solid var(--dui-border);
}

.hud-stat-row {
  display: flex;
  align-items: center;
  gap: 4px;
}

.stat-roll-btn {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  height: 22px;
  padding: 0 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}

.stat-roll-btn:hover {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.stat-k {
  font-size: 10px;
  color: var(--dui-text-muted);
}

.stat-v {
  font-variant-numeric: tabular-nums;
}

.hud-cond-strip {
  display: flex;
  align-items: center;
  gap: 3px;
}

.hud-cond-btn {
  position: relative;
  width: 20px;
  height: 20px;
  padding: 0;
  border-radius: 4px;
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  cursor: pointer;
  overflow: hidden;
}

.hud-cond-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.hud-cond-val {
  position: absolute;
  right: 0;
  bottom: 0;
  padding: 0 2px;
  font-size: 9px;
  font-weight: 800;
  line-height: 1.1;
  background: var(--dui-bg);
  color: var(--dui-accent);
}

.hud-drawer-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding-left: 8px;
  border-left: 1px solid var(--dui-border);
}

.drawer-tab-btn {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 46px;
  height: 40px;
  padding: 3px 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  cursor: pointer;
  transition:
    border-color var(--dui-duration-fast) var(--dui-ease),
    color var(--dui-duration-fast) var(--dui-ease);
}

.drawer-tab-btn:hover,
.drawer-tab-btn.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.drawer-tab-lbl {
  font-size: 9px;
  font-weight: 600;
  white-space: nowrap;
}

/* Popout Drawer Panel */
.hud-drawer {
  position: absolute;
  right: 0;
  bottom: calc(100% + 8px);
  width: 360px;
  max-width: 92vw;
  max-height: 360px;
  display: flex;
  flex-direction: column;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
  overflow: hidden;
}

.drawer-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--dui-border);
  background: var(--dui-panel);
}

.drawer-title {
  font-size: 12px;
  color: var(--dui-accent);
  white-space: nowrap;
}

.drawer-search {
  flex: 1 1 auto;
  min-width: 0;
  height: 24px;
  padding: 0 7px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 11px;
  outline: none;
}

.drawer-close {
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dui-text-muted);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.drawer-close:hover {
  color: var(--dui-text);
}

.drawer-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.drawer-empty {
  padding: 16px;
  text-align: center;
  color: var(--dui-text-muted);
}

.drawer-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.drawer-sec-title {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--dui-text-muted);
  padding: 0 2px;
}

.drawer-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
}

.drawer-row:hover {
  border-color: var(--dui-border-brass);
}

.drawer-icon {
  width: 22px;
  height: 22px;
  border-radius: 4px;
  object-fit: cover;
  flex: none;
}

.drawer-main-btn {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dui-text);
  font-size: 11px;
  text-align: left;
  cursor: pointer;
}

.drawer-label {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.drawer-cost {
  padding: 0 4px;
  border-radius: 3px;
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-size: 9px;
  font-weight: 700;
  flex: none;
}

.drawer-badge {
  padding: 0 4px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  font-size: 9px;
  font-weight: 700;
  color: var(--dui-text-muted);
  flex: none;
}

.drawer-sub {
  margin-left: auto;
  font-size: 10px;
  color: var(--dui-text-muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.drawer-map-btns {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
}

.map-btn {
  height: 20px;
  padding: 0 5px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text);
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.map-btn:hover {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.map-btn.dmg:hover {
  border-color: var(--dui-danger);
  color: var(--dui-danger);
}
</style>
