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
import { readDragPayload, writeDragPayload } from '../../state/dragDrop';
import {
  HUD_SHORTCUT_PAGES,
  HUD_SHORTCUT_SLOTS_PER_PAGE,
  dragPayloadToHudShortcut,
  drawerItemToHudShortcut,
  loadActorHudShortcuts,
  saveActorHudShortcut,
  type HudShortcutEntry,
} from '../../state/hudShortcuts';
import TokenHudSidebar from './TokenHudSidebar.vue';

export type QuickActionPayload = SystemHudAction;

const props = withDefaults(
  defineProps<{
    tokenId?: string;
    actorKey?: string;
    tokenName: string;
    portrait?: string;
    hpCurrent?: number | null;
    hpMax?: number | null;
    hpTemp?: number;
    shieldCurrent?: number | null;
    shieldMax?: number | null;
    canEdit?: boolean;
    pinned?: boolean;
    autoFollow?: boolean;
    fadeOnDrag?: boolean;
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
    actorKey: '',
    portrait: '',
    hpCurrent: null,
    hpMax: null,
    hpTemp: 0,
    shieldCurrent: null,
    shieldMax: null,
    canEdit: false,
    pinned: false,
    autoFollow: true,
    fadeOnDrag: false,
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
  'trigger-drawer-item': [
    payload: { item: TokenHudDrawerItem; formulaOverride?: string; rollDamage?: boolean },
  ];
  'trigger-stat': [pill: TokenHudStatPill];
  'hud-action': [actionId: string];
  'commit-hp': [expr: string];
  'toggle-pin': [];
  'toggle-follow': [];
  'open-sheet': [];
  'select-variant': [variant: TokenVariant];
  'increment-status': [spec: ConditionVisualSpec];
  'decrement-status': [spec: ConditionVisualSpec];
  'trigger-shortcut': [entry: HudShortcutEntry];
}>();

const { t } = useI18n();

const openDrawerId = ref<TokenHudDrawerGroup['id'] | null>(null);
const hpDraft = ref(props.hpCurrent !== null ? String(props.hpCurrent) : '');
const shortcutPage = ref(0);
const dragOverSlot = ref<number | null>(null);
const customShortcuts = ref<Record<number, HudShortcutEntry>>({});
const hoveringShortcuts = ref(false);

const effectiveActorKey = computed(() => props.actorKey || props.tokenId || props.tokenName);

watch(
  effectiveActorKey,
  (key) => {
    customShortcuts.value = loadActorHudShortcuts(key);
  },
  { immediate: true },
);

watch(
  () => [props.tokenId, props.hpCurrent] as const,
  ([, hp]) => {
    hpDraft.value = hp !== null ? String(hp) : '';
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

const hpPercent = computed(() => {
  if (props.hpCurrent === null || props.hpMax === null || props.hpMax <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((props.hpCurrent / props.hpMax) * 100)));
});

const heroResource = computed(
  () => props.model?.resources?.find((r) => r.id === 'hero-points') ?? null,
);
const otherResources = computed(
  () => (props.model?.resources ?? []).filter((r) => r.id !== 'hero-points'),
);

/** All 6 PF2e HUD face stats: Perception + 3 Saves + Stealth & Athletics (or system quickSkills). */
const statGridPills = computed<TokenHudStatPill[]>(() => {
  const out: TokenHudStatPill[] = [];
  if (props.model?.perception) out.push(props.model.perception);
  for (const sv of props.model?.saves ?? []) out.push(sv);
  for (const sk of props.model?.quickSkills ?? []) out.push(sk);
  return out.slice(0, 6);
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

/** Default suggested shortcuts for page 1 when user has not populated a slot yet. */
const suggestedShortcuts = computed<HudShortcutEntry[]>(() => {
  const out: HudShortcutEntry[] = [];
  const actionsDr = drawers.value.find((d) => d.id === 'actions');
  if (actionsDr) {
    for (const sec of actionsDr.sections) {
      for (const it of sec.items) {
        if (it.kind === 'strike' || it.kind === 'action') {
          out.push(drawerItemToHudShortcut(it));
          if (out.length >= 3) break;
        }
      }
      if (out.length >= 3) break;
    }
  }
  const spellsDr = drawers.value.find((d) => d.id === 'spells');
  if (spellsDr) {
    for (const sec of spellsDr.sections) {
      for (const it of sec.items) {
        out.push(drawerItemToHudShortcut(it));
        if (out.length >= 4) break;
      }
      if (out.length >= 4) break;
    }
  }
  return out;
});

const visibleShortcuts = computed(() => {
  const start = shortcutPage.value * HUD_SHORTCUT_SLOTS_PER_PAGE;
  const hasAnyCustom = Object.keys(customShortcuts.value).length > 0;
  const slots: Array<{ slotIndex: number; entry: HudShortcutEntry | null; isSuggested: boolean }> = [];
  for (let i = 0; i < HUD_SHORTCUT_SLOTS_PER_PAGE; i++) {
    const slotIndex = start + i;
    const custom = customShortcuts.value[slotIndex] ?? null;
    if (custom) {
      slots.push({ slotIndex, entry: custom, isSuggested: false });
    } else if (!hasAnyCustom && shortcutPage.value === 0 && suggestedShortcuts.value[i]) {
      slots.push({ slotIndex, entry: suggestedShortcuts.value[i]!, isSuggested: true });
    } else {
      slots.push({ slotIndex, entry: null, isSuggested: false });
    }
  }
  return slots;
});

const isFaded = computed(
  () => props.fadeOnDrag && !hoveringShortcuts.value && openDrawerId.value !== 'extras',
);

const raiseShieldToggle = computed(
  () => props.model?.toggles?.find((t) => t.id === 'toggle-raise-shield') ?? null,
);
const takeCoverToggle = computed(
  () => props.model?.toggles?.find((t) => t.id === 'toggle-take-cover') ?? null,
);

function toggleDrawer(id: TokenHudDrawerGroup['id']): void {
  openDrawerId.value = openDrawerId.value === id ? null : id;
}

function commitHp(): void {
  const expr = hpDraft.value.trim();
  if (!expr) {
    hpDraft.value = props.hpCurrent !== null ? String(props.hpCurrent) : '';
    return;
  }
  emit('commit-hp', expr);
}

function onHeroPipClick(idx: number): void {
  if (!heroResource.value) return;
  const next = heroResource.value.value === idx ? idx - 1 : idx;
  emit('hud-action', `set-hero-point:${Math.max(0, next)}`);
}

function onConditionDragStart(
  ev: DragEvent,
  slug: string,
  label: string,
  value: number | null,
  img: string,
): void {
  writeDragPayload(ev, {
    kind: 'Condition',
    id: slug,
    slug,
    name: label,
    img,
    conditionValue: value,
  });
}

function onShortcutDrop(ev: DragEvent, slotIndex: number): void {
  dragOverSlot.value = null;
  const payload = readDragPayload(ev);
  if (!payload) return;
  const entry = dragPayloadToHudShortcut(payload);
  if (!entry) return;
  customShortcuts.value = saveActorHudShortcut(effectiveActorKey.value, slotIndex, entry);
}

function onShortcutClear(slotIndex: number): void {
  if (!customShortcuts.value[slotIndex]) return;
  customShortcuts.value = saveActorHudShortcut(effectiveActorKey.value, slotIndex, null);
}

function shortcutFallbackIcon(kind: HudShortcutEntry['kind']): string {
  if (kind === 'strike') return 'swords';
  if (kind === 'spell') return 'sparkles';
  if (kind === 'skill') return 'compass';
  if (kind === 'item') return 'backpack';
  if (kind === 'macro') return 'terminal';
  if (kind === 'condition') return 'flame';
  return 'zap';
}
</script>

<template>
  <section
    v-if="hasContent"
    class="pf2e-persistent-hud"
    :class="{ faded: isFaded }"
    role="region"
    :aria-label="t('game.hud.actionsTitle')"
    data-testid="canvas-action-hud"
    @pointerdown.stop
  >
    <!-- Popout PF2e HUD Sidebar Drawer anchored cleanly above the bottom-left Persistent HUD -->
    <div v-if="activeDrawer" class="persistent-drawer-anchor">
      <TokenHudSidebar
        :drawer="activeDrawer"
        placement="above"
        @close="openDrawerId = null"
        @trigger-item="(p) => emit('trigger-drawer-item', p)"
        @hud-action="(id) => emit('hud-action', id)"
      />
    </div>

    <!-- Floating Active Effects & Conditions Strip right above the Portrait & Stats -->
    <div
      v-if="activeConditionEntries.length > 0 || (model?.activeEffects && model.activeEffects.length > 0)"
      class="hud-effects-bar"
      data-testid="persistent-hud-effects"
    >
      <button
        v-for="c in activeConditionEntries"
        :key="`cond-${c.spec.slug}`"
        v-tooltip="c.value !== null ? `${c.label} ${c.value}` : c.label"
        type="button"
        class="eff-chip"
        draggable="true"
        @dragstart="onConditionDragStart($event, c.spec.slug, c.label, c.value, c.spec.img)"
        @click.left="emit('increment-status', c.spec)"
        @contextmenu.prevent="emit('decrement-status', c.spec)"
      >
        <img :src="c.spec.img" :alt="c.label" class="eff-img" draggable="false" />
        <span v-if="c.value !== null" class="eff-badge">{{ c.value }}</span>
      </button>

      <button
        v-for="ef in model?.activeEffects ?? []"
        :key="`ef-${ef.id}`"
        v-tooltip="ef.tooltip || ef.label"
        type="button"
        class="eff-chip is-effect"
        @contextmenu.prevent="ef.removeActionId && emit('hud-action', ef.removeActionId)"
      >
        <img v-if="ef.img" :src="ef.img" :alt="ef.label" class="eff-img" draggable="false" />
        <DuiIcon v-else name="sparkles" :size="14" />
        <span v-if="ef.duration || ef.badge" class="eff-badge">{{ ef.duration || ef.badge }}</span>
      </button>
    </div>

    <!-- Main Iconic PF2e HUD Persistent Body (Portrait + Stats Matrix + 5 Sidebars + 2-Row Shortcuts) -->
    <div class="hud-body">
      <!-- 1. Framed Square Character Portrait with Corner Overlays -->
      <div class="hud-portrait-col">
        <div
          class="hud-portrait-frame"
          :class="model?.alliance ? `alliance-${model.alliance}` : ''"
          :title="t('game.hud.doubleClickSheet')"
          @dblclick="emit('open-sheet')"
        >
          <img v-if="portrait" :src="portrait" :alt="tokenName" class="hud-portrait-img" draggable="false" />
          <DuiIcon v-else name="user" :size="28" class="hud-portrait-fallback" />

          <!-- Top-Left: Level badge -->
          <span v-if="model?.level !== undefined && model?.level !== null" class="port-lvl">
            {{ model.level }}
          </span>

          <!-- Top-Right: Pin / Lock to this actor -->
          <button
            v-tooltip="pinned ? t('game.hud.unpinHud') : t('game.hud.pinHud')"
            type="button"
            class="port-btn port-tr"
            :class="{ active: pinned }"
            :aria-label="pinned ? t('game.hud.unpinHud') : t('game.hud.pinHud')"
            data-testid="persistent-hud-pin"
            @click.stop="emit('toggle-pin')"
          >
            <DuiIcon :name="pinned ? 'lock' : 'lock-open'" :size="10" />
          </button>

          <!-- Bottom-Left: Auto-Follow Selected Token vs Free Mode -->
          <button
            v-tooltip="autoFollow ? t('game.hud.followSelected') : t('game.hud.freeMode')"
            type="button"
            class="port-btn port-bl"
            :class="{ active: autoFollow && !pinned }"
            :aria-label="autoFollow ? t('game.hud.followSelected') : t('game.hud.freeMode')"
            data-testid="persistent-hud-follow"
            @click.stop="emit('toggle-follow')"
          >
            <DuiIcon name="crosshair" :size="10" />
          </button>

          <!-- Bottom-Right: Rest for the Night -->
          <button
            v-if="model?.canRest && canEdit"
            v-tooltip="t('game.hud.restNight')"
            type="button"
            class="port-btn port-br"
            :aria-label="t('game.hud.restNight')"
            @click.stop="emit('hud-action', 'rest-for-night')"
          >
            <DuiIcon name="moon" :size="10" />
          </button>
        </div>

        <!-- Multi-token appearance switcher dots (ONLY when > 1 variant exists) -->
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

      <!-- 2. Structured PF2e Stats Block -->
      <div class="hud-stats-block">
        <!-- Row 1: Name + Hero Points pips + Focus + Dying -->
        <div class="hud-top-row">
          <span class="hud-actor-name" :title="tokenName">{{ tokenName }}</span>

          <!-- Clickable PF2e Hero Points pips -->
          <div
            v-if="heroResource"
            v-tooltip="heroResource.tooltip || heroResource.label"
            class="hero-pips"
            data-testid="persistent-hud-hero-points"
          >
            <button
              v-for="n in heroResource.max"
              :key="n"
              type="button"
              class="hero-pip"
              :class="{ filled: n <= heroResource.value }"
              :aria-label="`${heroResource.label} ${n}`"
              @click="onHeroPipClick(n)"
            />
          </div>

          <!-- Focus / Other compact resources -->
          <button
            v-for="res in otherResources"
            :key="res.id"
            v-tooltip="res.tooltip || `${res.label}: ${res.value}/${res.max}`"
            type="button"
            class="res-mini"
            @click="res.actionId && emit('hud-action', res.actionId)"
          >
            <DuiIcon :name="res.icon" :size="10" />
            <span>{{ `${res.value}/${res.max}` }}</span>
          </button>

          <!-- Dying / Wounded Recovery skull button -->
          <button
            v-if="model?.dying"
            v-tooltip="t('game.hud.recoveryCheck')"
            type="button"
            class="dying-pill"
            @click="emit('hud-action', 'dying-recovery')"
          >
            <DuiIcon name="skull" :size="11" />
            <span>{{ `${model.dying.value}/${model.dying.max}` }}</span>
          </button>
        </div>

        <!-- Row 2: Editable HP bar + AC + Raise Shield / Take Cover toggles -->
        <div class="hud-vitals-row">
          <div v-if="hpMax !== null && hpMax > 0" class="hud-hp-bar" :title="t('game.hud.hpInputHint')">
            <div class="hud-hp-fill" :style="{ width: `${hpPercent}%` }" />
            <DuiIcon name="heart" :size="11" class="hp-ico" />
            <input
              v-model="hpDraft"
              type="text"
              inputmode="decimal"
              class="hp-in"
              :disabled="!canEdit"
              :aria-label="t('game.hud.hp')"
              @focus="($event.target as HTMLInputElement).select()"
              @keydown.enter.prevent="
                commitHp();
                ($event.target as HTMLInputElement).blur();
              "
              @blur="commitHp"
            />
            <span class="hp-max">{{ `/ ${hpMax}` }}</span>
            <span v-if="hpTemp > 0" class="hp-temp">{{ `+${hpTemp}` }}</span>
          </div>

          <span
            v-if="model?.ac"
            v-tooltip="model.ac.tooltip || String(model.ac.value)"
            class="hud-ac-box"
            data-testid="persistent-hud-ac"
          >
            <DuiIcon name="shield" :size="12" />
            <strong>{{ model.ac.value }}</strong>
          </span>

          <button
            v-if="raiseShieldToggle"
            v-tooltip="raiseShieldToggle.tooltip || raiseShieldToggle.label"
            type="button"
            class="hud-ico-tog"
            :class="{ active: raiseShieldToggle.active }"
            :aria-label="raiseShieldToggle.label"
            @click="emit('hud-action', raiseShieldToggle.id)"
          >
            <DuiIcon name="shield-plus" :size="12" />
            <span v-if="model?.shield" class="sh-mini">{{ model.shield.current }}</span>
          </button>

          <button
            v-if="takeCoverToggle"
            v-tooltip="takeCoverToggle.tooltip || takeCoverToggle.label"
            type="button"
            class="hud-ico-tog"
            :class="{ active: takeCoverToggle.active }"
            :aria-label="takeCoverToggle.label"
            @click="emit('hud-action', takeCoverToggle.id)"
          >
            <DuiIcon name="brick-wall" :size="12" />
          </button>

          <span
            v-if="model?.speeds && model.speeds.length > 0"
            v-tooltip="model.speeds.map((s) => `${s.label}: ${s.value}`).join(' · ')"
            class="hud-speed-badge"
          >
            <DuiIcon name="footprints" :size="11" />
            {{ `${model.speeds[0]!.value} ${t('game.hud.feetShort')}` }}
          </span>
        </div>

        <!-- Row 3: Iconic 6-Stat PF2e Clickable Matrix (Per / Fort / Ref / Will / Stealth / Athletics) -->
        <div v-if="statGridPills.length > 0" class="hud-stat-grid">
          <button
            v-for="st in statGridPills"
            :key="st.id"
            v-tooltip="st.tooltip || st.label"
            type="button"
            class="stat-cell"
            @click="emit('trigger-stat', st)"
          >
            <span class="stat-k">{{ st.shortLabel }}</span>
            <strong class="stat-v">{{ st.value }}</strong>
          </button>
        </div>
      </div>

      <!-- 3. Vertical 5-Icon PF2e HUD Sidebar Launcher Strip -->
      <div v-if="drawers.length > 0" class="hud-sb-strip">
        <button
          v-for="dr in drawers"
          :key="dr.id"
          v-tooltip="dr.label"
          type="button"
          class="sb-tab-ico"
          :class="{ active: openDrawerId === dr.id }"
          :aria-label="dr.label"
          :data-testid="`persistent-hud-tab-${dr.id}`"
          @click="toggleDrawer(dr.id)"
        >
          <DuiIcon :name="dr.icon" :size="13" />
        </button>
      </div>

      <!-- 4. Integrated 2-Row Actor Shortcuts Grid (PF2e HUD Shortcuts — 2×4 + 3 pages) -->
      <div
        class="hud-shortcuts-col"
        data-testid="persistent-hud-shortcuts"
        @dragenter="hoveringShortcuts = true"
        @dragleave="hoveringShortcuts = false"
        @drop="hoveringShortcuts = false"
      >
        <div class="sc-grid">
          <button
            v-for="slot in visibleShortcuts"
            :key="slot.slotIndex"
            v-tooltip="
              slot.entry
                ? `${slot.entry.label}${slot.entry.subtitle ? ` (${slot.entry.subtitle})` : ''}`
                : t('game.hud.shortcutEmpty')
            "
            type="button"
            class="sc-slot"
            :class="{
              filled: Boolean(slot.entry),
              suggested: slot.isSuggested,
              'drag-over': dragOverSlot === slot.slotIndex,
            }"
            :data-shortcut-slot="slot.slotIndex"
            @click="slot.entry && emit('trigger-shortcut', slot.entry)"
            @contextmenu.prevent="onShortcutClear(slot.slotIndex)"
            @dragover.prevent="dragOverSlot = slot.slotIndex"
            @dragleave="dragOverSlot = null"
            @drop.prevent="onShortcutDrop($event, slot.slotIndex)"
          >
            <template v-if="slot.entry">
              <img
                v-if="slot.entry.img"
                :src="slot.entry.img"
                :alt="slot.entry.label"
                class="sc-img"
                draggable="false"
              />
              <DuiIcon v-else :name="shortcutFallbackIcon(slot.entry.kind)" :size="14" class="sc-ico" />
              <span class="sc-lbl">{{ slot.entry.label }}</span>
            </template>
          </button>
        </div>

        <div class="sc-pager">
          <button
            type="button"
            class="sc-pg-btn"
            :aria-label="t('game.hud.prevPage')"
            @click="shortcutPage = (shortcutPage + HUD_SHORTCUT_PAGES - 1) % HUD_SHORTCUT_PAGES"
          >
            <DuiIcon name="chevron-up" :size="10" />
          </button>
          <span class="sc-pg-num">{{ shortcutPage + 1 }}</span>
          <button
            type="button"
            class="sc-pg-btn"
            :aria-label="t('game.hud.nextPage')"
            @click="shortcutPage = (shortcutPage + 1) % HUD_SHORTCUT_PAGES"
          >
            <DuiIcon name="chevron-down" :size="10" />
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.pf2e-persistent-hud {
  position: absolute;
  left: 10px;
  bottom: 10px;
  z-index: 22;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
  font-size: var(--dui-text-xs);
  color: var(--dui-text);
  transition: opacity 150ms ease;
}

.pf2e-persistent-hud.faded {
  opacity: 0.22;
  pointer-events: none;
}

.persistent-drawer-anchor {
  position: relative;
  z-index: 25;
}

/* Floating Active Conditions & Effects Strip */
.hud-effects-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  max-width: 520px;
}

.eff-chip {
  position: relative;
  width: 26px;
  height: 26px;
  padding: 1px;
  border-radius: 4px;
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  box-shadow: var(--dui-shadow-1);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.eff-chip.is-effect {
  border-color: var(--dui-info);
}

.eff-img {
  width: 100%;
  height: 100%;
  border-radius: 3px;
  object-fit: cover;
  display: block;
}

.eff-badge {
  position: absolute;
  right: -2px;
  bottom: -2px;
  padding: 0 3px;
  border-radius: 3px;
  background: var(--dui-bg);
  border: 1px solid var(--dui-border-brass);
  color: var(--dui-accent);
  font-size: 9px;
  font-weight: 800;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
}

/* Main PF2e HUD Persistent Body */
.hud-body {
  display: flex;
  align-items: stretch;
  gap: 7px;
  padding: 6px 7px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
}

/* 1. Large Square Portrait */
.hud-portrait-col {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.hud-portrait-frame {
  position: relative;
  width: 84px;
  height: 84px;
  border-radius: var(--dui-radius-sm);
  border: 2px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: var(--dui-shadow-1);
}

.hud-portrait-frame.alliance-party {
  border-color: var(--dui-success);
}

.hud-portrait-frame.alliance-opposition {
  border-color: var(--dui-danger);
}

.hud-portrait-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.hud-portrait-fallback {
  color: var(--dui-text-muted);
}

.port-lvl {
  position: absolute;
  left: 3px;
  top: 3px;
  min-width: 18px;
  height: 16px;
  padding: 0 4px;
  border-radius: 3px;
  background: rgba(18, 18, 22, 0.86);
  border: 1px solid var(--dui-border-brass);
  color: var(--dui-accent);
  font-size: 10px;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-variant-numeric: tabular-nums;
}

.port-btn {
  position: absolute;
  width: 18px;
  height: 18px;
  padding: 0;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: rgba(20, 21, 26, 0.85);
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: color 120ms ease, border-color 120ms ease, background 120ms ease;
}

.port-btn:hover,
.port-btn.active {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  background: rgba(34, 30, 22, 0.94);
}

.port-tr {
  top: 3px;
  right: 3px;
}

.port-bl {
  bottom: 3px;
  left: 3px;
}

.port-br {
  bottom: 3px;
  right: 3px;
}

.hud-variants {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.hud-var-dot {
  width: 20px;
  height: 20px;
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

/* 2. PF2e Stats Matrix */
.hud-stats-block {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 4px;
  width: 224px;
  min-width: 0;
}

.hud-top-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.hud-actor-name {
  flex: 1 1 auto;
  min-width: 0;
  font-family: var(--dui-font-heading);
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--dui-accent);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hero-pips {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
}

.hero-pip {
  width: 9px;
  height: 9px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  cursor: pointer;
}

.hero-pip.filled {
  background: var(--dui-accent);
  border-color: var(--dui-accent);
}

.res-mini,
.dying-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 17px;
  padding: 0 5px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-info);
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}

.dying-pill {
  border-color: var(--dui-danger);
  color: var(--dui-danger);
  background: var(--dui-danger-soft);
}

.hud-vitals-row {
  display: flex;
  align-items: center;
  gap: 4px;
}

.hud-hp-bar {
  position: relative;
  flex: 1 1 auto;
  min-width: 78px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0 5px;
  border-radius: 3px;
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
  opacity: 0.24;
  pointer-events: none;
}

.hp-ico {
  position: relative;
  color: var(--dui-success);
  flex: none;
}

.hp-in {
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

.hp-max {
  position: relative;
  font-size: 10px;
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.hp-temp {
  position: relative;
  font-size: 10px;
  font-weight: 700;
  color: var(--dui-info);
}

.hud-ac-box {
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
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.hud-ico-tog {
  flex: none;
  height: 22px;
  min-width: 22px;
  padding: 0 4px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
}

.hud-ico-tog:hover,
.hud-ico-tog.active {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.sh-mini {
  font-variant-numeric: tabular-nums;
}

.hud-speed-badge {
  flex: none;
  height: 22px;
  padding: 0 4px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text-secondary);
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.hud-stat-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px;
}

.stat-cell {
  height: 19px;
  padding: 0 5px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3px;
  font-size: 10px;
  cursor: pointer;
  transition: border-color 100ms ease, background 100ms ease;
}

.stat-cell:hover {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.stat-k {
  color: var(--dui-text-muted);
  font-weight: 600;
}

.stat-v {
  color: var(--dui-text);
  font-variant-numeric: tabular-nums;
}

/* 3. Vertical 5-Icon Sidebar Strip */
.hud-sb-strip {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 2px;
  padding: 0 2px;
  border-left: 1px solid var(--dui-divider);
  border-right: 1px solid var(--dui-divider);
  flex: none;
}

.sb-tab-ico {
  width: 24px;
  height: 16px;
  flex: 1 1 auto;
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

.sb-tab-ico:hover {
  color: var(--dui-text);
  background: var(--dui-hover);
}

.sb-tab-ico.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

/* 4. Integrated 2-Row Actor Shortcuts Grid (2×4) */
.hud-shortcuts-col {
  display: flex;
  align-items: stretch;
  gap: 4px;
  flex: none;
}

.sc-grid {
  display: grid;
  grid-template-columns: repeat(4, 38px);
  grid-template-rows: repeat(2, 38px);
  gap: 4px;
}

.sc-slot {
  position: relative;
  width: 38px;
  height: 38px;
  padding: 0;
  border-radius: 4px;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  cursor: pointer;
  transition: border-color 110ms ease, transform 90ms ease;
}

.sc-slot.filled {
  border-color: var(--dui-border-strong);
  background: var(--dui-panel);
  color: var(--dui-text);
}

.sc-slot.suggested {
  border-style: dashed;
  border-color: var(--dui-border-brass);
}

.sc-slot:hover {
  border-color: var(--dui-accent);
}

.sc-slot.drag-over {
  border-color: var(--dui-success);
  box-shadow: 0 0 0 1px var(--dui-success);
}

.sc-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.sc-ico {
  color: var(--dui-accent);
}

.sc-lbl {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 1px 2px;
  background: rgba(16, 16, 20, 0.82);
  color: var(--dui-text);
  font-size: 8px;
  font-weight: 600;
  line-height: 1.1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sc-pager {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  width: 16px;
}

.sc-pg-btn {
  width: 16px;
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

.sc-pg-btn:hover {
  border-color: var(--dui-border);
  color: var(--dui-accent);
}

.sc-pg-num {
  font-size: 10px;
  font-weight: 700;
  color: var(--dui-accent);
  font-variant-numeric: tabular-nums;
}

@media (max-width: 1520px) {
  .hud-body {
    gap: 5px;
    padding: 5px 6px;
  }

  .hud-portrait-frame {
    width: 74px;
    height: 74px;
  }

  .hud-stats-block {
    width: 206px;
  }

  .sc-grid {
    grid-template-columns: repeat(4, 34px);
    grid-template-rows: repeat(2, 34px);
    gap: 3px;
  }

  .sc-slot {
    width: 34px;
    height: 34px;
  }
}
</style>
