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
  dragPayloadToHudShortcut,
  drawerItemToHudShortcut,
  loadActorHudShortcuts,
  saveActorHudShortcut,
  type HudShortcutEntry,
} from '../../state/hudShortcuts';
import TokenHudSidebar from './TokenHudSidebar.vue';

export type QuickActionPayload = SystemHudAction;

const SLOTS_PER_PAGE = 10; // 2 rows × 5 large square tiles (exact pf2e-hud look!)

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
    model?: TokenHudModel | null;
    statusEffects?: readonly string[];
    conditions?: readonly ConditionVisualSpec[];
    locale?: 'ru' | 'en';
    variants?: readonly TokenVariant[];
    activeVariantId?: string | null;
    resolveVariantSrc?: (src: string) => string;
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
    payload: {
      item: TokenHudDrawerItem;
      formulaOverride?: string;
      rollDamage?: boolean;
      rollCrit?: boolean;
      variantLabel?: string;
    },
  ];
  'trigger-section-roll': [payload: { label: string; formula: string }];
  'trigger-stat': [pill: TokenHudStatPill];
  'hud-action': [actionId: string];
  'commit-hp': [expr: string];
  'commit-shield': [expr: string];
  'toggle-pin': [];
  'toggle-follow': [];
  'open-sheet': [];
  'select-variant': [variant: TokenVariant];
  'increment-status': [spec: ConditionVisualSpec];
  'decrement-status': [spec: ConditionVisualSpec];
  'clear-statuses': [];
  'trigger-shortcut': [entry: HudShortcutEntry];
}>();

const { t } = useI18n();

const openDrawerId = ref<TokenHudDrawerGroup['id'] | null>(null);
const effectsExpanded = ref(true);
const conditionPickerOpen = ref(false);
const conditionQuery = ref('');
const hpDraft = ref(props.hpCurrent !== null ? String(props.hpCurrent) : '');
const shieldDraft = ref(props.shieldCurrent !== null ? String(props.shieldCurrent) : '');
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
  () => [props.tokenId, props.hpCurrent, props.shieldCurrent] as const,
  ([id, hp, sh], [prevId]) => {
    hpDraft.value = hp !== null ? String(hp) : '';
    shieldDraft.value = sh !== null ? String(sh) : '';
    if (id !== prevId) {
      conditionPickerOpen.value = false;
    }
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
        columns: 2,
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

/** Exact pf2e-hud 3×2 column-first order: Col1 = Fort/Ref/Will, Col2 = Per/Stealth/Athletics! */
const statColumns = computed(() => {
  const saves = props.model?.saves ?? [];
  const right: TokenHudStatPill[] = [];
  if (props.model?.perception) right.push(props.model.perception);
  for (const sk of props.model?.quickSkills ?? []) right.push(sk);
  return {
    left: saves.slice(0, 3),
    right: right.slice(0, 3),
  };
});

const heroResource = computed(
  () => props.model?.resources?.find((r) => r.id === 'hero-points') ?? null,
);

const raiseShieldToggle = computed(
  () => props.model?.toggles?.find((tg) => tg.id === 'toggle-raise-shield') ?? null,
);
const takeCoverToggle = computed(
  () => props.model?.toggles?.find((tg) => tg.id === 'toggle-take-cover') ?? null,
);

const activeStatusMap = computed(() => {
  const map = new Map<string, number | null>();
  for (const raw of props.statusEffects) {
    const [slugRaw, valRaw] = raw.split(':');
    const slug = (slugRaw ?? '').trim().toLowerCase();
    if (!slug) continue;
    const parsed = valRaw ? Number(valRaw) : NaN;
    map.set(slug, Number.isFinite(parsed) && parsed > 0 ? parsed : null);
  }
  return map;
});

const activeConditionEntries = computed(() => {
  const bySlug = new Map(props.conditions.map((c) => [c.slug, c]));
  const out: Array<{ spec: ConditionVisualSpec; value: number | null; label: string }> = [];
  for (const [slug, value] of activeStatusMap.value.entries()) {
    const spec = bySlug.get(slug);
    if (!spec) continue;
    out.push({
      spec,
      value,
      label: props.locale === 'ru' ? spec.labelRu : spec.labelEn,
    });
  }
  return out;
});

const filteredConditions = computed(() => {
  const q = conditionQuery.value.trim().toLowerCase();
  if (!q) return props.conditions;
  return props.conditions.filter(
    (c) =>
      c.labelRu.toLowerCase().includes(q) ||
      c.labelEn.toLowerCase().includes(q) ||
      c.slug.includes(q),
  );
});

const suggestedShortcuts = computed<HudShortcutEntry[]>(() => {
  const out: HudShortcutEntry[] = [];
  const actionsDr = drawers.value.find((d) => d.id === 'actions');
  if (actionsDr) {
    for (const sec of actionsDr.sections) {
      for (const it of sec.items) {
        if (it.kind === 'strike' || it.kind === 'action') {
          out.push(drawerItemToHudShortcut(it));
          if (out.length >= 4) break;
        }
      }
      if (out.length >= 4) break;
    }
  }
  const spellsDr = drawers.value.find((d) => d.id === 'spells');
  if (spellsDr) {
    for (const sec of spellsDr.sections) {
      for (const it of sec.items) {
        out.push(drawerItemToHudShortcut(it));
        if (out.length >= 6) break;
      }
      if (out.length >= 6) break;
    }
  }
  return out;
});

const visibleShortcuts = computed(() => {
  const start = shortcutPage.value * SLOTS_PER_PAGE;
  const hasAnyCustom = Object.keys(customShortcuts.value).length > 0;
  const slots: Array<{ slotIndex: number; entry: HudShortcutEntry | null; isSuggested: boolean }> = [];
  for (let i = 0; i < SLOTS_PER_PAGE; i++) {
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

const allianceIcon = computed(() => {
  if (props.model?.alliance === 'party') return 'shield-check';
  if (props.model?.alliance === 'opposition') return 'skull';
  return 'circle-dot';
});

function toggleDrawer(id: TokenHudDrawerGroup['id']): void {
  conditionPickerOpen.value = false;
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

function commitShield(): void {
  const expr = shieldDraft.value.trim();
  if (!expr) {
    shieldDraft.value = props.shieldCurrent !== null ? String(props.shieldCurrent) : '';
    return;
  }
  emit('commit-shield', expr);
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

function clearAllShortcutsOnPage(): void {
  const start = shortcutPage.value * SLOTS_PER_PAGE;
  let updated = customShortcuts.value;
  for (let i = 0; i < SLOTS_PER_PAGE; i++) {
    updated = saveActorHudShortcut(effectiveActorKey.value, start + i, null);
  }
  customShortcuts.value = updated;
}

function shortcutFallbackIcon(kind: HudShortcutEntry['kind']): string {
  if (kind === 'strike') return 'swords';
  if (kind === 'spell') return 'wand-sparkles';
  if (kind === 'skill') return 'hand';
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
    <!-- Multi-Column Block Sidebar Drawer floating cleanly above the Persistent HUD -->
    <div v-if="activeDrawer" class="persistent-drawer-anchor">
      <TokenHudSidebar
        :drawer="activeDrawer"
        placement="above"
        @close="openDrawerId = null"
        @trigger-item="(p) => emit('trigger-drawer-item', p)"
        @trigger-section-roll="(p) => emit('trigger-section-roll', p)"
        @hud-action="(id) => emit('hud-action', id)"
      />
    </div>

    <!-- Single Unified Full 42-Condition Picker Popover (triggered from Effects bar `+`, zero duplication!) -->
    <div
      v-if="conditionPickerOpen && conditions.length > 0"
      class="unified-cond-picker"
      data-testid="hud-condition-picker"
      @pointerdown.stop
    >
      <div class="cp-head">
        <input
          v-model="conditionQuery"
          type="search"
          class="cp-search"
          :placeholder="t('game.hud.filterConditions')"
        />
        <button
          v-tooltip="t('game.hud.clearConditions')"
          type="button"
          class="cp-clear"
          :aria-label="t('game.hud.clearConditions')"
          @click="emit('clear-statuses')"
        >
          <DuiIcon name="trash-2" :size="13" />
        </button>
        <button
          type="button"
          class="cp-close"
          :aria-label="t('game.windows.close')"
          @click="conditionPickerOpen = false"
        >
          <DuiIcon name="x" :size="14" />
        </button>
      </div>
      <div class="cp-grid">
        <button
          v-for="c in filteredConditions"
          :key="c.slug"
          v-tooltip="locale === 'ru' ? c.labelRu : c.labelEn"
          type="button"
          class="cp-tile"
          :class="{ active: activeStatusMap.has(c.slug) }"
          :data-condition-slug="c.slug"
          draggable="true"
          @dragstart="
            onConditionDragStart(
              $event,
              c.slug,
              locale === 'ru' ? c.labelRu : c.labelEn,
              activeStatusMap.get(c.slug) ?? (c.valued ? 1 : null),
              c.img,
            )
          "
          @click.left="emit('increment-status', c)"
          @contextmenu.prevent="emit('decrement-status', c)"
        >
          <img :src="c.img" :alt="locale === 'ru' ? c.labelRu : c.labelEn" class="cp-img" draggable="false" />
          <span v-if="activeStatusMap.get(c.slug)" class="cp-val">
            {{ activeStatusMap.get(c.slug) }}
          </span>
        </button>
      </div>
      <div class="cp-hint">{{ t('game.hud.conditionsHint') }}</div>
    </div>

    <!-- Floating Row 0: Large 32×32 Active Conditions & Effects Strip (right above Portrait!) -->
    <div v-if="effectsExpanded" class="hud-effects-row" data-testid="persistent-hud-effects">
      <button
        v-for="c in activeConditionEntries"
        :key="`cond-${c.spec.slug}`"
        v-tooltip="c.value !== null ? `${c.label} ${c.value}` : c.label"
        type="button"
        class="eff-orb"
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
        class="eff-orb is-effect"
        @contextmenu.prevent="ef.removeActionId && emit('hud-action', ef.removeActionId)"
      >
        <img v-if="ef.img" :src="ef.img" :alt="ef.label" class="eff-img" draggable="false" />
        <DuiIcon v-else name="sparkles" :size="16" />
        <span v-if="ef.duration || ef.badge" class="eff-badge">{{ ef.duration || ef.badge }}</span>
      </button>

      <button
        v-if="canEdit && conditions.length > 0"
        v-tooltip="t('game.hud.statusEffects')"
        type="button"
        class="eff-add-btn"
        :class="{ active: conditionPickerOpen }"
        :aria-label="t('game.hud.statusEffects')"
        data-testid="hud-add-condition-btn"
        @click="
          openDrawerId = null;
          conditionPickerOpen = !conditionPickerOpen;
        "
      >
        <DuiIcon name="plus" :size="14" />
      </button>
    </div>

    <!-- EXACT reonZ/pf2e-hud 3-Row Persistent Grid (Portrait spans all 3 rows, Hotbar fits cleanly in Row 3!) -->
    <div class="hud-grid">
      <!-- Col 1: Left Utility Rail -->
      <div class="p-menu">
        <div class="p-card p-menu-grp">
          <button
            v-tooltip="t('game.hud.statusEffects')"
            type="button"
            class="m-ico"
            :class="{ active: effectsExpanded }"
            :aria-label="t('game.hud.statusEffects')"
            @click="effectsExpanded = !effectsExpanded"
          >
            <DuiIcon name="sparkles" :size="14" />
          </button>
          <button
            v-tooltip="pinned ? t('game.hud.unpinHud') : t('game.hud.pinHud')"
            type="button"
            class="m-ico"
            :class="{ active: pinned }"
            :aria-label="pinned ? t('game.hud.unpinHud') : t('game.hud.pinHud')"
            data-testid="persistent-hud-pin"
            @click="emit('toggle-pin')"
          >
            <DuiIcon :name="pinned ? 'lock' : 'lock-open'" :size="14" />
          </button>
          <button
            v-tooltip="autoFollow ? t('game.hud.followSelected') : t('game.hud.freeMode')"
            type="button"
            class="m-ico"
            :class="{ active: autoFollow && !pinned }"
            :aria-label="autoFollow ? t('game.hud.followSelected') : t('game.hud.freeMode')"
            data-testid="persistent-hud-follow"
            @click="emit('toggle-follow')"
          >
            <DuiIcon name="crosshair" :size="14" />
          </button>
          <button
            v-if="model?.canRest && canEdit"
            v-tooltip="t('game.hud.restNight')"
            type="button"
            class="m-ico"
            :aria-label="t('game.hud.restNight')"
            @click="emit('hud-action', 'rest-for-night')"
          >
            <DuiIcon name="moon" :size="14" />
          </button>
        </div>

        <!-- Variant switcher mini-dots (ONLY when > 1 token variant exists!) -->
        <div
          v-if="variants.length > 1"
          class="p-card p-menu-grp"
          data-testid="persistent-hud-variants"
        >
          <button
            v-for="v in variants"
            :key="v.id"
            v-tooltip="v.name || t('game.windows.token.variantDefaultName')"
            type="button"
            class="var-dot"
            :class="{ active: activeVariantId === v.id }"
            @click="emit('select-variant', v)"
          >
            <img v-if="v.src" :src="resolveVariantSrc(v.src)" alt="" class="var-img" />
            <DuiIcon v-else name="user" :size="11" />
          </button>
        </div>
      </div>

      <!-- Col 2 (Rows 1-3): LARGE Framed Portrait with Top Name & Bottom HP/AC/Shield Overlay (exact home-page.webp!) -->
      <div
        class="p-card p-portrait"
        :class="model?.alliance ? `alliance-${model.alliance}` : ''"
        :title="t('game.hud.doubleClickSheet')"
        @dblclick="emit('open-sheet')"
      >
        <img v-if="portrait" :src="portrait" :alt="tokenName" class="port-img" draggable="false" />
        <DuiIcon v-else name="user" :size="44" class="port-fallback" />

        <!-- Name Banner overlaid across top of Portrait -->
        <div class="port-name">{{ tokenName }}</div>

        <!-- Vitals Strip overlaid across bottom of Portrait (Temp, HP, AC/Cover, Shield/Raise) -->
        <div class="port-vitals" @dblclick.stop>
          <div class="pv-row">
            <span v-if="hpTemp > 0" class="pv-cell pv-temp" :title="t('game.hud.hp')">
              <DuiIcon name="heart-pulse" :size="12" class="ico-temp" />
              <strong>{{ hpTemp }}</strong>
            </span>
            <div v-if="hpMax !== null && hpMax > 0" class="pv-cell pv-hp" :title="t('game.hud.hpInputHint')">
              <DuiIcon name="heart" :size="12" class="ico-hp" />
              <input
                v-model="hpDraft"
                type="text"
                inputmode="decimal"
                class="pv-in"
                :disabled="!canEdit"
                :aria-label="t('game.hud.hp')"
                @focus="($event.target as HTMLInputElement).select()"
                @keydown.enter.prevent="
                  commitHp();
                  ($event.target as HTMLInputElement).blur();
                "
                @blur="commitHp"
              />
              <span class="pv-sep">/</span>
              <span class="pv-max">{{ hpMax }}</span>
            </div>
          </div>

          <div class="pv-row">
            <button
              v-if="model?.ac"
              v-tooltip="`${model.ac.tooltip || model.ac.value}${takeCoverToggle ? ` · ${takeCoverToggle.label}` : ''}`"
              type="button"
              class="pv-btn pv-ac"
              :class="{ active: takeCoverToggle?.active }"
              data-testid="persistent-hud-ac"
              @click="takeCoverToggle && emit('hud-action', takeCoverToggle.id)"
            >
              <DuiIcon :name="takeCoverToggle?.active ? 'brick-wall' : 'shield'" :size="13" class="ico-ac" />
              <strong>{{ model.ac.value }}</strong>
            </button>

            <div
              v-if="model?.shield || (shieldMax !== null && shieldMax > 0)"
              class="pv-cell pv-sh"
            >
              <button
                v-tooltip="raiseShieldToggle?.tooltip || raiseShieldToggle?.label || ''"
                type="button"
                class="pv-sh-btn"
                :class="{ active: raiseShieldToggle?.active || model?.shield?.raised }"
                @click="raiseShieldToggle && emit('hud-action', raiseShieldToggle.id)"
              >
                <DuiIcon name="shield-plus" :size="13" />
              </button>
              <span v-if="model?.shield" class="pv-hard">{{ `(${model.shield.hardness})` }}</span>
              <input
                v-model="shieldDraft"
                type="text"
                inputmode="decimal"
                class="pv-in sm"
                :disabled="!canEdit"
                :aria-label="t('game.hud.shieldInputHint')"
                @focus="($event.target as HTMLInputElement).select()"
                @keydown.enter.prevent="
                  commitShield();
                  ($event.target as HTMLInputElement).blur();
                "
                @blur="commitShield"
              />
            </div>
          </div>
        </div>
      </div>

      <!-- Col 3 (Rows 1-2): Vertical 5-Icon Info Bar (Languages, Senses, I, R, W) -->
      <div class="p-card p-info">
        <div
          v-for="inf in model?.infoBadges ?? []"
          :key="inf.id"
          v-tooltip="inf.tooltip || inf.label"
          class="info-ico"
          :class="{ active: inf.active }"
        >
          <DuiIcon :name="inf.icon" :size="13" />
        </div>
      </div>

      <!-- Col 4 Row 1: Level & Speed -->
      <div class="p-card p-details">
        <span v-if="model?.level !== undefined && model?.level !== null" class="det-item">
          <DuiIcon name="crown" :size="13" class="ico-accent" />
          <strong>{{ model.level }}</strong>
        </span>
        <span
          v-if="model?.speeds && model.speeds.length > 0"
          v-tooltip="model.speeds.map((s) => `${s.label}: ${s.value}`).join(' · ')"
          class="det-item hud-speed-badge"
        >
          <DuiIcon name="footprints" :size="13" class="ico-muted" />
          <strong>{{ `${model.speeds[0]!.value} ${t('game.hud.feetShort')}` }}</strong>
        </span>
      </div>

      <!-- Col 4 Row 2: 3×2 Colored Minimalist-Icon Stat Matrix (Fort/Ref/Will | Per/Stealth/Athletics) -->
      <div class="p-card p-stats">
        <div class="st-col">
          <button
            v-for="st in statColumns.left"
            :key="st.id"
            v-tooltip="st.tooltip || st.label"
            type="button"
            class="stat-cell"
            :style="{ '--st-col': st.color || 'var(--dui-accent)' }"
            @click="emit('trigger-stat', st)"
          >
            <DuiIcon v-if="st.icon" :name="st.icon" :size="14" class="st-ico" />
            <strong class="st-val">{{ st.value }}</strong>
          </button>
        </div>
        <div class="st-col">
          <button
            v-for="st in statColumns.right"
            :key="st.id"
            v-tooltip="st.tooltip || st.label"
            type="button"
            class="stat-cell"
            :style="{ '--st-col': st.color || 'var(--dui-accent)' }"
            @click="emit('trigger-stat', st)"
          >
            <DuiIcon v-if="st.icon" :name="st.icon" :size="14" class="st-ico" />
            <strong class="st-val">{{ st.value }}</strong>
          </button>
        </div>
      </div>

      <!-- Col 5 Row 1: Alliance Switcher -->
      <div class="p-card p-alliance">
        <button
          v-tooltip="t('game.hud.cycleAlliance')"
          type="button"
          class="all-btn"
          :class="model?.alliance ? `alliance-${model.alliance}` : ''"
          :disabled="!canEdit"
          @click="emit('hud-action', `cycle-alliance:${model?.alliance ?? 'neutral'}`)"
        >
          <DuiIcon :name="allianceIcon" :size="14" />
          <DuiIcon name="rotate-cw" :size="11" class="all-spin" />
        </button>
      </div>

      <!-- Col 5 Row 2: PC Sliders (Hero / Dying / Wounded) OR NPC Extras (Recall Knowledge / Traits / Notes) -->
      <div class="p-card p-resources">
        <template v-if="model?.npcExtras">
          <button
            v-tooltip="model.npcExtras.recallKnowledgeTooltip || ''"
            type="button"
            class="npc-ex-row"
            @click="emit('hud-action', 'roll-recall-knowledge')"
          >
            <DuiIcon name="book-open" :size="13" class="ico-accent" />
            <strong>{{ model.npcExtras.recallKnowledgeDc ?? '—' }}</strong>
          </button>
          <div v-tooltip="model.npcExtras.traitsTooltip || ''" class="npc-ex-row muted">
            <DuiIcon name="filter" :size="13" />
            <span>{{ t('game.hud.traitsShort') }}</span>
          </div>
          <button
            type="button"
            class="npc-ex-row"
            @click="emit('open-sheet')"
          >
            <DuiIcon name="file-text" :size="13" />
            <span>...</span>
          </button>
        </template>

        <template v-else>
          <!-- Hero Points Slider (< 1 >) -->
          <div
            v-if="heroResource"
            v-tooltip="heroResource.label"
            class="res-slider"
            data-testid="persistent-hud-hero-points"
          >
            <DuiIcon name="sparkles" :size="13" class="ico-accent" />
            <button
              type="button"
              class="sl-arr"
              :disabled="!canEdit || heroResource.value <= 0"
              :aria-label="t('game.hud.prevPage')"
              @click="emit('hud-action', 'dec-hero-point')"
            >
              <DuiIcon name="chevron-left" :size="11" />
            </button>
            <strong class="sl-num">{{ heroResource.value }}</strong>
            <button
              type="button"
              class="sl-arr"
              :disabled="!canEdit || heroResource.value >= heroResource.max"
              :aria-label="t('game.hud.nextPage')"
              @click="emit('hud-action', 'inc-hero-point')"
            >
              <DuiIcon name="chevron-right" :size="11" />
            </button>
          </div>

          <!-- Dying Slider (click skull -> Recovery Check!) -->
          <div v-if="model?.dying" v-tooltip="t('game.hud.recoveryCheck')" class="res-slider">
            <button
              type="button"
              class="sl-ico-btn"
              :class="{ danger: model.dying.value > 0 }"
              :aria-label="t('game.hud.recoveryCheck')"
              @click="emit('hud-action', 'dying-recovery')"
            >
              <DuiIcon name="skull" :size="13" />
            </button>
            <button
              type="button"
              class="sl-arr"
              :disabled="!canEdit || model.dying.value <= 0"
              @click="emit('hud-action', 'dec-dying')"
            >
              <DuiIcon name="chevron-left" :size="11" />
            </button>
            <strong class="sl-num" :class="{ danger: model.dying.value > 0 }">
              {{ model.dying.value }}
            </strong>
            <button
              type="button"
              class="sl-arr"
              :disabled="!canEdit || model.dying.value >= model.dying.max"
              @click="emit('hud-action', 'inc-dying')"
            >
              <DuiIcon name="chevron-right" :size="11" />
            </button>
          </div>

          <!-- Wounded Slider -->
          <div v-if="model?.dying" v-tooltip="t('game.hud.woundedLabel')" class="res-slider">
            <DuiIcon name="heart-pulse" :size="13" :class="model.dying.wounded > 0 ? 'ico-danger' : 'ico-muted'" />
            <button
              type="button"
              class="sl-arr"
              :disabled="!canEdit || model.dying.wounded <= 0"
              @click="emit('hud-action', 'dec-wounded')"
            >
              <DuiIcon name="chevron-left" :size="11" />
            </button>
            <strong class="sl-num">{{ model.dying.wounded }}</strong>
            <button
              type="button"
              class="sl-arr"
              :disabled="!canEdit || model.dying.wounded >= 4"
              @click="emit('hud-action', 'inc-wounded')"
            >
              <DuiIcon name="chevron-right" :size="11" />
            </button>
          </div>
        </template>
      </div>

      <!-- Col 6 Row 1: 6 Sidebar Tabs + Shortcuts Page Menu (exact home-page.webp!) -->
      <div class="p-top-right">
        <div v-if="drawers.length > 0" class="p-card p-sidebars">
          <button
            v-for="dr in drawers"
            :key="dr.id"
            v-tooltip="dr.label"
            type="button"
            class="sb-btn"
            :class="{ active: openDrawerId === dr.id, disabled: dr.disabled }"
            :disabled="dr.disabled"
            :aria-label="dr.label"
            :data-testid="`persistent-hud-tab-${dr.id}`"
            @click="toggleDrawer(dr.id)"
          >
            <DuiIcon :name="dr.icon" :size="16" />
          </button>
        </div>

        <div class="p-card p-sc-menu">
          <DuiIcon name="grid-3x3" :size="13" class="ico-muted" />
          <button
            type="button"
            class="sl-arr"
            :aria-label="t('game.hud.prevPage')"
            @click="shortcutPage = (shortcutPage + HUD_SHORTCUT_PAGES - 1) % HUD_SHORTCUT_PAGES"
          >
            <DuiIcon name="chevron-left" :size="12" />
          </button>
          <strong class="sl-num">{{ shortcutPage + 1 }}</strong>
          <button
            type="button"
            class="sl-arr"
            :aria-label="t('game.hud.nextPage')"
            @click="shortcutPage = (shortcutPage + 1) % HUD_SHORTCUT_PAGES"
          >
            <DuiIcon name="chevron-right" :size="12" />
          </button>
          <button
            v-tooltip="t('game.hud.clearShortcuts')"
            type="button"
            class="sl-arr"
            :aria-label="t('game.hud.clearShortcuts')"
            @click="clearAllShortcutsOnPage"
          >
            <DuiIcon name="circle-x" :size="13" />
          </button>
        </div>
      </div>

      <!-- Col 6 Row 2: LARGE 2×5 Square Shortcuts Grid (42–46px Foundry tiles!) -->
      <div
        class="p-shortcuts"
        data-testid="persistent-hud-shortcuts"
        @dragenter="hoveringShortcuts = true"
        @dragleave="hoveringShortcuts = false"
        @drop="hoveringShortcuts = false"
      >
        <button
          v-for="slot in visibleShortcuts"
          :key="slot.slotIndex"
          v-tooltip="
            slot.entry
              ? `${slot.entry.label}${slot.entry.subtitle ? ` (${slot.entry.subtitle})` : ''}`
              : t('game.hud.shortcutEmpty')
          "
          type="button"
          class="sc-tile"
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
            <DuiIcon v-else :name="shortcutFallbackIcon(slot.entry.kind)" :size="18" class="sc-ico" />
            <span class="sc-lbl">{{ slot.entry.label }}</span>
          </template>
        </button>
      </div>

      <!-- Row 3 (Cols 3-6): Docked Classic Hotbar (1–0) flush with bottom of Portrait! -->
      <div v-if="$slots.hotbar" class="p-hotbar-slot">
        <slot name="hotbar" />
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
  gap: 6px;
  font-size: 13px;
  color: var(--dui-text);
  transition: opacity 160ms ease;
}

.pf2e-persistent-hud.faded {
  opacity: 0.16;
  pointer-events: none;
}

.persistent-drawer-anchor {
  position: relative;
  z-index: 26;
}

/* Single Unified 42-Condition Picker Popover */
.unified-cond-picker {
  width: 340px;
  padding: 8px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-3), var(--dui-brass-outline);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cp-head {
  display: flex;
  align-items: center;
  gap: 5px;
}

.cp-search {
  flex: 1 1 auto;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 12px;
  outline: none;
}

.cp-clear,
.cp-close {
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.cp-clear:hover {
  border-color: var(--dui-danger);
  color: var(--dui-danger);
}

.cp-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
  max-height: 240px;
  overflow-y: auto;
}

.cp-tile {
  position: relative;
  aspect-ratio: 1 / 1;
  padding: 2px;
  border-radius: 4px;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  cursor: pointer;
}

.cp-tile:hover {
  border-color: var(--dui-accent);
}

.cp-tile.active {
  border-color: var(--dui-accent);
  box-shadow: 0 0 0 1px var(--dui-accent);
  background: var(--dui-accent-soft);
}

.cp-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 2px;
  display: block;
}

.cp-val {
  position: absolute;
  right: 1px;
  bottom: 0;
  padding: 0 3px;
  border-radius: 2px;
  background: var(--dui-bg);
  color: var(--dui-accent);
  font-size: 10px;
  font-weight: 800;
}

.cp-hint {
  font-size: 11px;
  color: var(--dui-text-muted);
  text-align: center;
}

/* Row 0: Floating Large Active Effects & Conditions Bar */
.hud-effects-row {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  padding-left: 34px;
  max-width: 680px;
}

.eff-orb {
  position: relative;
  width: 34px;
  height: 34px;
  padding: 2px;
  border-radius: 50%;
  border: 2px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  box-shadow: var(--dui-shadow-2);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.eff-orb.is-effect {
  border-color: var(--dui-info);
}

.eff-img {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
  display: block;
}

.eff-badge {
  position: absolute;
  right: -2px;
  bottom: -2px;
  padding: 0 4px;
  border-radius: 4px;
  background: var(--dui-bg);
  border: 1px solid var(--dui-border-brass);
  color: var(--dui-accent);
  font-size: 10px;
  font-weight: 800;
  line-height: 1.2;
}

.eff-add-btn {
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 50%;
  border: 1px dashed var(--dui-border-brass);
  background: var(--dui-panel);
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.eff-add-btn:hover,
.eff-add-btn.active {
  border-style: solid;
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

/* Exact 3-Row Persistent Grid (matching styles/persistent/_main.scss!) */
.hud-grid {
  --port-size: 148px;
  --tile-size: 44px;
  display: grid;
  grid-template-columns: 30px var(--port-size) 30px 146px 86px auto;
  grid-template-rows: 32px calc(var(--tile-size) * 2 + 4px) auto;
  gap: 4px;
  align-items: stretch;
}

.p-card {
  border-radius: var(--dui-radius-sm);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
}

/* Col 1: Left Utility Rail */
.p-menu {
  grid-column: 1;
  grid-row: 1 / 4;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 4px;
}

.p-menu-grp {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 4px 2px;
}

.m-ico {
  width: 24px;
  height: 24px;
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

.m-ico:hover {
  color: var(--dui-text);
  background: var(--dui-hover);
}

.m-ico.active {
  color: var(--dui-accent);
  border-color: var(--dui-border-brass);
  background: var(--dui-accent-soft);
}

.var-dot {
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  overflow: hidden;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.var-dot.active {
  border-color: var(--dui-accent);
  box-shadow: 0 0 0 1px var(--dui-accent);
}

.var-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* Col 2 (Rows 1-3): Large Framed Portrait */
.p-portrait {
  grid-column: 2;
  grid-row: 1 / 4;
  position: relative;
  width: var(--port-size);
  min-height: var(--port-size);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border-width: 2px;
}

.p-portrait.alliance-party {
  border-color: var(--dui-success);
}

.p-portrait.alliance-opposition {
  border-color: var(--dui-danger);
}

.port-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.port-fallback {
  color: var(--dui-text-muted);
}

.port-name {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  padding: 3px 6px;
  text-align: center;
  font-family: var(--dui-font-heading);
  font-size: 0.96rem;
  font-weight: 700;
  color: #f6eedc;
  background: linear-gradient(90deg, rgba(0, 0, 0, 0.25), rgba(0, 0, 0, 0.78) 50%, rgba(0, 0, 0, 0.25));
  text-shadow: 0 1px 3px #000;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.port-vitals {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 4px 5px;
  background: rgba(12, 13, 16, 0.84);
  border-top: 1px solid rgba(255, 255, 255, 0.12);
  display: flex;
  flex-direction: column;
  gap: 3px;
  cursor: default;
}

.pv-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.pv-cell,
.pv-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: #f2ede4;
}

.pv-btn,
.pv-sh-btn {
  padding: 1px 4px;
  border-radius: 3px;
  border: 1px solid transparent;
  background: transparent;
  color: #f2ede4;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.pv-btn:hover,
.pv-btn.active,
.pv-sh-btn:hover,
.pv-sh-btn.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.pv-in {
  width: 30px;
  height: 18px;
  padding: 0 2px;
  border: none;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  text-align: center;
  font-variant-numeric: tabular-nums;
  outline: none;
}

.pv-in.sm {
  width: 26px;
}

.pv-in:focus {
  background: rgba(201, 176, 122, 0.25);
}

.pv-sep,
.pv-hard {
  color: var(--dui-text-muted);
  font-size: 11px;
}

.pv-max {
  font-weight: 700;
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

.ico-accent {
  color: var(--dui-accent);
}

.ico-muted {
  color: var(--dui-text-muted);
}

.ico-danger {
  color: var(--dui-danger);
}

/* Col 3: Vertical 5-Icon Info Bar */
.p-info {
  grid-column: 3;
  grid-row: 1 / 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-evenly;
  padding: 4px 2px;
}

.info-ico {
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dui-text-muted);
  opacity: 0.34;
}

.info-ico.active {
  color: var(--dui-accent);
  opacity: 1;
}

/* Col 4 Row 1: Level & Speed */
.p-details {
  grid-column: 4;
  grid-row: 1;
  display: flex;
  align-items: center;
  justify-content: space-around;
  padding: 0 6px;
  gap: 6px;
}

.det-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* Col 4 Row 2: 3×2 Colored Minimalist-Icon Stats */
.p-stats {
  grid-column: 4;
  grid-row: 2;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 4px;
}

.st-col {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 3px;
}

.stat-cell {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 0 7px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  border-left: 3px solid var(--st-col);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 13px;
  cursor: pointer;
  transition: background 110ms ease, border-color 110ms ease;
}

.stat-cell:hover {
  background: var(--dui-raised);
  border-color: var(--st-col);
}

.st-ico {
  color: var(--st-col);
  flex: none;
}

.st-val {
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

/* Col 5 Row 1: Alliance */
.p-alliance {
  grid-column: 5;
  grid-row: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 4px;
}

.all-btn {
  width: 100%;
  height: 100%;
  border: none;
  background: transparent;
  color: var(--dui-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
}

.all-btn.alliance-party {
  color: var(--dui-success);
}

.all-btn.alliance-opposition {
  color: var(--dui-danger);
}

.all-btn.alliance-neutral {
  color: var(--dui-accent);
}

.all-spin {
  opacity: 0.7;
}

/* Col 5 Row 2: Resources / NPC Extras */
.p-resources {
  grid-column: 5;
  grid-row: 2;
  display: flex;
  flex-direction: column;
  justify-content: space-evenly;
  padding: 4px;
  gap: 2px;
}

.res-slider {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2px;
}

.sl-ico-btn,
.sl-arr {
  width: 18px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.sl-ico-btn:hover,
.sl-arr:hover:not(:disabled) {
  color: var(--dui-accent);
  background: var(--dui-hover);
}

.sl-arr:disabled {
  opacity: 0.3;
  cursor: default;
}

.sl-ico-btn.danger,
.sl-num.danger {
  color: var(--dui-danger);
}

.sl-num {
  min-width: 16px;
  text-align: center;
  font-size: 13px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.npc-ex-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 5px;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--dui-text);
  font-size: 12px;
  cursor: pointer;
}

.npc-ex-row:hover {
  background: var(--dui-hover);
  color: var(--dui-accent);
}

.npc-ex-row.muted {
  color: var(--dui-text-muted);
  cursor: help;
}

/* Col 6 Row 1: 6 Sidebar Tabs + Shortcuts Menu */
.p-top-right {
  grid-column: 6;
  grid-row: 1;
  display: flex;
  align-items: stretch;
  gap: 4px;
}

.p-sidebars {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px 4px;
}

.sb-btn {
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

.sb-btn:hover:not(:disabled) {
  color: var(--dui-text);
  background: var(--dui-hover);
}

.sb-btn.active {
  color: #e84848;
  border-color: rgba(232, 72, 72, 0.55);
  background: rgba(232, 72, 72, 0.14);
}

.sb-btn.disabled {
  opacity: 0.3;
  cursor: default;
}

.p-sc-menu {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px 6px;
}

/* Col 6 Row 2: Large 2×5 Square Shortcuts Tiles */
.p-shortcuts {
  grid-column: 6;
  grid-row: 2;
  display: grid;
  grid-template-columns: repeat(5, var(--tile-size));
  grid-template-rows: repeat(2, var(--tile-size));
  gap: 4px;
}

.sc-tile {
  position: relative;
  width: var(--tile-size);
  height: var(--tile-size);
  padding: 0;
  border-radius: 4px;
  border: 1px solid var(--dui-border);
  background: rgba(16, 17, 21, 0.72);
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  cursor: pointer;
  transition: border-color 110ms ease, filter 110ms ease;
}

.sc-tile.filled {
  border-color: var(--dui-border-brass);
  background: var(--dui-panel);
  color: var(--dui-text);
}

.sc-tile.suggested {
  border-style: dashed;
}

.sc-tile:hover {
  border-color: var(--dui-accent);
  filter: brightness(1.14);
}

.sc-tile.drag-over {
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
  padding: 1px 3px;
  background: rgba(12, 12, 16, 0.84);
  color: #f4eee0;
  font-size: 9px;
  font-weight: 700;
  line-height: 1.15;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Row 3 (Cols 3-6): Docked Classic Hotbar flush with bottom of Portrait */
.p-hotbar-slot {
  grid-column: 3 / 7;
  grid-row: 3;
  display: flex;
  align-items: center;
}

@media (max-width: 1460px) {
  .hud-grid {
    --port-size: 138px;
    --tile-size: 40px;
    grid-template-columns: 28px var(--port-size) 28px 136px 80px auto;
  }
}
</style>
