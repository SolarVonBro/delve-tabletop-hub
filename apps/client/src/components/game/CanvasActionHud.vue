<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { TokenVariant } from '@delve/shared';
import type {
  ConditionVisualSpec,
  SheetRollRequest,
  SystemHudAction,
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudModel,
  TokenHudStatPill,
} from '@delve/sdk';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import { readDragPayload, writeDragPayload } from '../../state/dragDrop';
import {
  HUD_SHORTCUT_TABS,
  generateFillShortcuts,
  hudShortcutCount,
  putShortcut,
  resolveShortcut,
  swapShortcuts,
  withHudCard,
  type HudShortcutMacro,
  type HudShortcutRun,
  type HudShortcutSets,
  type HudShortcutSlots,
  type HudShortcutView,
} from '../../state/hudShortcuts';
import { useHudSidebar } from '../../state/hudSidebar';
import { readPoolInput } from '../../state/poolInput';
import { avatarImageStyle, type AvatarData } from '../../state/avatar';
import HudShortcutGrid from './HudShortcutGrid.vue';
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
    /** `pf2e-hud` persistent selection mode: `manual` shows the set-actor button. */
    selectionMode?: 'manual' | 'select' | 'combat';
    display?: 'left' | 'middle';
    showEffects?: boolean;
    alwaysFilter?: boolean;
    filterSignal?: number;
    /** Clicks on effects work only while Shift is held. */
    shiftEffect?: boolean;
    /** Portrait statistics appear only on hover. */
    cleanPortrait?: boolean;
    /** Custom portrait framing from the avatar editor. */
    avatar?: AvatarData | null;
    /** Every increase flashes the portrait (the user clicked a token of this actor). */
    flash?: number;
    model?: TokenHudModel | null;
    statusEffects?: readonly string[];
    conditions?: readonly ConditionVisualSpec[];
    locale?: 'ru' | 'en';
    variants?: readonly TokenVariant[];
    activeVariantId?: string | null;
    resolveVariantSrc?: (src: string) => string;
    actions?: readonly QuickActionPayload[];
    /** Shortcut sets of this user for this actor. */
    shortcuts?: HudShortcutSets;
    /** Wanted number of slots, 0 = as many as fit. */
    shortcutSlots?: number;
    /** An NPC without shortcuts gets its strikes, actions, consumables and spells. */
    autoFill?: boolean;
    /** Locked together with the hotbar. */
    shortcutsLocked?: boolean;
    macros?: readonly HudShortcutMacro[];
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
    selectionMode: 'manual',
    display: 'left',
    showEffects: true,
    alwaysFilter: false,
    filterSignal: 0,
    shiftEffect: false,
    cleanPortrait: false,
    avatar: null,
    flash: 0,
    model: null,
    statusEffects: () => [],
    conditions: () => [],
    locale: 'ru',
    variants: () => [],
    activeVariantId: null,
    resolveVariantSrc: (s: string) => s,
    actions: () => [],
    shortcuts: () => ({}),
    shortcutSlots: 0,
    autoFill: false,
    shortcutsLocked: false,
    macros: () => [],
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
      show?: 'window' | 'chat';
    },
  ];
  'trigger-section-roll': [payload: Pick<SheetRollRequest, 'label' | 'formula' | 'check'>];
  'trigger-stat': [pill: TokenHudStatPill];
  'hud-action': [actionId: string];
  'commit-hp': [expr: string];
  'commit-shield': [expr: string];
  'set-actor': [];
  'unset-actor': [];
  'edit-avatar': [];
  'toggle-clean': [];
  'toggle-effects': [];
  'pan-to-token': [];
  'next-speed': [];
  'use-resolve': [event: MouseEvent];
  'pick-alliance': [event: MouseEvent];
  'show-notes': [];
  'drop-item': [event: DragEvent];
  'open-sheet': [];
  'select-variant': [variant: TokenVariant];
  'increment-status': [spec: ConditionVisualSpec];
  'decrement-status': [spec: ConditionVisualSpec];
  'clear-statuses': [];
  'run-macro': [macroId: string];
  'save-shortcuts': [tab: number, slots: HudShortcutSlots];
  'copy-shortcuts': [event: MouseEvent];
  'fill-shortcuts': [slots: HudShortcutSlots];
  'clear-shortcuts': [tab: number, event: MouseEvent];
  'open-shortcut': [view: HudShortcutView, tab: number, slots: HudShortcutSlots];
  'shortcut-refused': [reason: 'locked' | 'notHud' | 'wrongActor'];
}>();

const { t } = useI18n();

const openDrawerId = useHudSidebar('persistent');
const conditionPickerOpen = ref(false);
const conditionQuery = ref('');
const portraitEl = ref<HTMLElement | null>(null);
const avatarRatio = ref(1);
const hpDraft = ref(props.hpCurrent !== null ? String(props.hpCurrent) : '');
const shieldDraft = ref(props.shieldCurrent !== null ? String(props.shieldCurrent) : '');
const shortcutTab = ref(1);
const shortcutDragging = ref(false);
const hudRoot = ref<HTMLElement | null>(null);
const stageWidth = ref(0);

const effectiveActorKey = computed(() => props.actorKey || props.tokenId || props.tokenName);

watch(effectiveActorKey, () => {
  shortcutTab.value = 1;
});

let stageObserver: ResizeObserver | null = null;
onMounted(() => {
  const stage = hudRoot.value?.parentElement;
  if (!stage) return;
  stageWidth.value = stage.clientWidth;
  if (typeof ResizeObserver === 'undefined') return;
  stageObserver = new ResizeObserver(() => {
    stageWidth.value = stage.clientWidth;
  });
  stageObserver.observe(stage);
});
onBeforeUnmount(() => stageObserver?.disconnect());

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

watch(
  () => props.flash,
  () => {
    const off = { boxShadow: '0 0 0 transparent' };
    const on = {
      boxShadow: '0 0 14px 3px var(--dui-accent), inset 0 0 14px 3px var(--dui-accent)',
    };
    portraitEl.value?.animate?.([off, on, on, on, off], { duration: 200, iterations: 2 });
  },
);

function onAvatarLoad(ev: Event): void {
  const img = ev.target as HTMLImageElement;
  avatarRatio.value = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
}

function effectClick(ev: MouseEvent, run: () => void): void {
  if (!props.shiftEffect || ev.shiftKey) run();
}

/** Number field of a pool (temporary HP, stamina, resolve): sends `<action>:<value>` once, on blur. */
function commitPool(action: string, current: number, ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const next = readPoolInput(input.value, current);
  input.value = String(current);
  if (next !== null) emit('hud-action', `${action}:${next}`);
}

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
  Boolean(props.model || props.actions.length > 0 || (props.hpMax !== null && props.hpMax > 0)),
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

/** Conditions the system tells more about than their value: they have chips of their own. */
const toldConditions = computed(
  () =>
    new Set(
      (props.model?.activeEffects ?? []).flatMap((e) => (e.group === 'condition' ? [e.slug] : [])),
    ),
);

const activeConditionEntries = computed(() => {
  const bySlug = new Map(props.conditions.map((c) => [c.slug, c]));
  const out: Array<{ spec: ConditionVisualSpec; value: number | null; label: string }> = [];
  for (const [slug, value] of activeStatusMap.value.entries()) {
    const spec = bySlug.get(slug);
    if (!spec || toldConditions.value.has(slug)) continue;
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

/** Width of the HUD left of the shortcuts, and the free canvas kept beside them in automatic mode. */
const HUD_LEFT_WIDTH = 470;
const HUD_FREE_WIDTH = 250;
const HUD_TILE_WIDTH = 48;

const shortcutCount = computed(() =>
  hudShortcutCount(
    props.shortcutSlots,
    stageWidth.value - HUD_LEFT_WIDTH,
    HUD_TILE_WIDTH,
    HUD_FREE_WIDTH,
  ),
);
const isNpc = computed(() => props.model?.actorType === 'npc');
const fillShortcuts = (): HudShortcutSlots =>
  generateFillShortcuts(drawers.value, shortcutCount.value);

/** Stored slots of the open set, or the automatic ones. A change saves everything that is shown. */
const currentSlots = computed<HudShortcutSlots>(() => {
  const stored = props.shortcuts[shortcutTab.value] ?? [];
  if (stored.length === 0 && shortcutTab.value === 1 && isNpc.value && props.autoFill) {
    return fillShortcuts();
  }
  return stored;
});

const shortcutViews = computed<(HudShortcutView | null)[]>(() => {
  const labels = {
    strike: t('game.hudShortcuts.strike'),
    damage: t('game.hudShortcuts.damage'),
    crit: t('game.hudShortcuts.crit'),
  };
  return Array.from({ length: shortcutCount.value }, (_, slot) => {
    const source = currentSlots.value[slot];
    return source ? resolveShortcut(slot, source, drawers.value, props.macros, labels) : null;
  });
});

const allianceIcon = computed(() => {
  if (props.model?.alliance === 'party') return 'shield-check';
  if (props.model?.alliance === 'opposition') return 'skull';
  return 'circle-dot';
});

function toggleDrawer(id: TokenHudDrawerGroup['id']): void {
  conditionPickerOpen.value = false;
  openDrawerId.value = openDrawerId.value === id ? null : id;
}

/** Commits on blur only (Enter blurs), so a relative value such as "-5" is applied exactly once. */
function commitHp(): void {
  const expr = hpDraft.value.trim();
  const current = props.hpCurrent === null ? '' : String(props.hpCurrent);
  hpDraft.value = current;
  if (expr && expr !== current) emit('commit-hp', expr);
}

function commitShield(): void {
  const expr = shieldDraft.value.trim();
  const current = props.shieldCurrent === null ? '' : String(props.shieldCurrent);
  shieldDraft.value = current;
  if (expr && expr !== current) emit('commit-shield', expr);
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

function saveSlots(slots: HudShortcutSlots): void {
  if (props.canEdit) emit('save-shortcuts', shortcutTab.value, slots);
}

function onShortcutAssign(slot: number, ev: DragEvent): void {
  const payload = withHudCard(readDragPayload(ev), props.model?.drawers ?? []);
  if (payload?.kind === 'Macro') {
    const { id: ref, name, img } = payload;
    saveSlots(
      putShortcut(currentSlots.value, slot, { type: 'macro', ref, name, img: img ?? null }),
    );
  } else if (!payload?.hud) {
    emit('shortcut-refused', 'notHud');
  } else if (payload.actorId !== props.actorKey) {
    emit('shortcut-refused', 'wrongActor');
  } else {
    saveSlots(putShortcut(currentSlots.value, slot, payload.hud));
  }
}

function onShortcutBin(ev: DragEvent): void {
  shortcutDragging.value = false;
  const from = readDragPayload(ev)?.fromShortcut;
  if (typeof from === 'number') saveSlots(putShortcut(currentSlots.value, from, null));
}

function onShortcutRun(run: HudShortcutRun): void {
  if (run.type === 'action') emit('hud-action', run.actionId);
  else if (run.type === 'macro') emit('run-macro', run.macroId);
  else emit('trigger-drawer-item', run.payload);
}
</script>

<template>
  <section
    v-if="hasContent"
    ref="hudRoot"
    class="pf2e-persistent-hud"
    :class="{ middle: display === 'middle' }"
    role="region"
    :aria-label="t('game.hud.actionsTitle')"
    data-testid="canvas-action-hud"
    @pointerdown.stop
  >
    <!-- Multi-Column Block Sidebar Drawer floating cleanly above the Persistent HUD -->
    <div v-if="activeDrawer" class="persistent-drawer-anchor">
      <TokenHudSidebar
        :drawer="activeDrawer"
        :actor-id="actorKey || undefined"
        :token-id="tokenId"
        :always-filter="alwaysFilter"
        :filter-signal="filterSignal"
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
          :class="{ active: activeStatusMap.has(c.slug) || toldConditions.has(c.slug) }"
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
          <img
            :src="c.img"
            :alt="locale === 'ru' ? c.labelRu : c.labelEn"
            class="cp-img"
            draggable="false"
          />
          <span v-if="activeStatusMap.get(c.slug)" class="cp-val">
            {{ activeStatusMap.get(c.slug) }}
          </span>
        </button>
      </div>
      <div class="cp-hint">{{ t('game.hud.conditionsHint') }}</div>
    </div>

    <!-- Floating Row 0: Large 32×32 Active Conditions & Effects Strip (right above Portrait!) -->
    <div v-if="showEffects" class="hud-effects-row" data-testid="persistent-hud-effects">
      <button
        v-for="c in activeConditionEntries"
        :key="`cond-${c.spec.slug}`"
        v-tooltip="c.value !== null ? `${c.label} ${c.value}` : c.label"
        type="button"
        class="eff-orb"
        draggable="true"
        @dragstart="onConditionDragStart($event, c.spec.slug, c.label, c.value, c.spec.img)"
        @click.left="effectClick($event, () => c.spec.valued && emit('increment-status', c.spec))"
        @contextmenu.prevent="effectClick($event, () => emit('decrement-status', c.spec))"
      >
        <img :src="c.spec.img" :alt="c.label" class="eff-img" draggable="false" />
        <span v-if="c.value !== null" class="eff-badge">{{ c.value }}</span>
      </button>

      <button
        v-for="ef in model?.activeEffects ?? []"
        :key="`ef-${ef.id}`"
        v-tooltip="ef.tooltip || ef.label"
        type="button"
        class="eff-orb"
        :class="{ 'is-effect': ef.group !== 'condition' }"
        @click.left="
          effectClick($event, () => {
            const action = ef.rollActionId ?? ef.increaseActionId;
            if (action) emit('hud-action', action);
          })
        "
        @contextmenu.prevent="
          effectClick($event, () => {
            const action = ef.decreaseActionId ?? ef.removeActionId;
            if (action) emit('hud-action', action);
          })
        "
      >
        <img v-if="ef.img" :src="ef.img" :alt="ef.label" class="eff-img" draggable="false" />
        <DuiIcon v-else name="sparkles" :size="16" />
        <span v-if="ef.badge || ef.duration" class="eff-badge">{{ ef.badge || ef.duration }}</span>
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
            :class="{ active: showEffects }"
            :aria-label="t('game.hud.statusEffects')"
            @click="emit('toggle-effects')"
          >
            <DuiIcon name="sparkles" :size="14" />
          </button>
          <button
            v-if="selectionMode === 'manual'"
            v-tooltip="t('game.ownedActors.setActorHint')"
            type="button"
            class="m-ico active"
            :aria-label="t('game.ownedActors.setActorHint')"
            data-testid="persistent-hud-set-actor"
            @click="emit('set-actor')"
            @contextmenu.prevent="emit('unset-actor')"
          >
            <DuiIcon name="user" :size="14" />
          </button>
          <button
            v-if="canEdit"
            v-tooltip="t('game.ownedActors.editAvatar')"
            type="button"
            class="m-ico"
            :aria-label="t('game.ownedActors.editAvatar')"
            data-testid="persistent-hud-avatar"
            @click="emit('edit-avatar')"
          >
            <DuiIcon name="image" :size="14" />
          </button>
          <button
            v-tooltip="t('game.ownedActors.cleanPortrait')"
            type="button"
            class="m-ico"
            :class="{ active: cleanPortrait }"
            :aria-label="t('game.ownedActors.cleanPortrait')"
            @click="emit('toggle-clean')"
          >
            <DuiIcon :name="cleanPortrait ? 'eye-off' : 'eye'" :size="14" />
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
        ref="portraitEl"
        class="p-card p-portrait"
        :class="[model?.alliance ? `alliance-${model.alliance}` : '', { clean: cleanPortrait }]"
        :style="{ backgroundColor: avatar?.color.enabled ? avatar.color.value : undefined }"
        data-testid="persistent-hud-portrait"
        @click="emit('open-sheet')"
        @contextmenu.prevent="emit('pan-to-token')"
        @dragover.prevent
        @drop.prevent.stop="emit('drop-item', $event)"
      >
        <img
          v-if="portrait && avatar"
          :src="portrait"
          :alt="tokenName"
          class="port-img framed"
          :style="avatarImageStyle(avatar, avatarRatio)"
          draggable="false"
          @load="onAvatarLoad"
        />
        <img
          v-else-if="portrait"
          :src="portrait"
          :alt="tokenName"
          class="port-img"
          draggable="false"
        />
        <DuiIcon v-else name="user" :size="44" class="port-fallback" />

        <!-- Name Banner overlaid across top of Portrait -->
        <div class="port-name">{{ tokenName }}</div>

        <!-- Vitals Strip overlaid across bottom of Portrait (Temp, HP, AC/Cover, Shield/Raise) -->
        <div class="port-vitals" @click.stop>
          <div v-if="model?.stamina" class="pv-row" data-testid="persistent-hud-stamina">
            <div v-if="model.resolve" v-tooltip="t('game.hud.resolve')" class="pv-cell">
              <button
                type="button"
                class="pv-sh-btn"
                :disabled="!canEdit"
                :aria-label="t('game.hud.useResolve')"
                @click="emit('use-resolve', $event)"
              >
                <DuiIcon name="flame" :size="12" />
              </button>
              <input
                :value="model.resolve.value"
                type="text"
                inputmode="numeric"
                class="pv-in sm"
                :disabled="!canEdit"
                :aria-label="t('game.hud.resolve')"
                @focus="($event.target as HTMLInputElement).select()"
                @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
                @blur="commitPool('set-resolve', model.resolve.value, $event)"
              />
            </div>
            <div v-tooltip="t('game.hud.stamina')" class="pv-cell">
              <DuiIcon name="activity" :size="12" class="ico-temp" />
              <input
                :value="model.stamina.value"
                type="text"
                inputmode="numeric"
                class="pv-in sm"
                :disabled="!canEdit"
                :aria-label="t('game.hud.stamina')"
                @focus="($event.target as HTMLInputElement).select()"
                @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
                @blur="commitPool('set-stamina', model.stamina.value, $event)"
              />
              <span class="pv-max">{{ `/ ${model.stamina.max}` }}</span>
            </div>
          </div>
          <div class="pv-row">
            <span
              v-if="typeof model?.hardness === 'number'"
              v-tooltip="t('game.hud.hardness')"
              class="pv-cell"
              data-testid="persistent-hud-hardness"
            >
              <DuiIcon name="shield-half" :size="12" />
              <strong>{{ model.hardness }}</strong>
            </span>
            <div v-else v-tooltip="t('game.hud.tempHp')" class="pv-cell pv-temp">
              <DuiIcon name="heart-pulse" :size="12" class="ico-temp" />
              <input
                :value="hpTemp"
                type="text"
                inputmode="numeric"
                class="pv-in xs"
                :disabled="!canEdit"
                :aria-label="t('game.hud.tempHp')"
                data-testid="persistent-hud-temp-hp"
                @focus="($event.target as HTMLInputElement).select()"
                @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
                @blur="commitPool('set-temp-hp', hpTemp, $event)"
              />
            </div>
            <div
              v-if="hpMax !== null && hpMax > 0"
              class="pv-cell pv-hp"
              :title="t('game.hud.hpInputHint')"
            >
              <DuiIcon name="heart" :size="12" class="ico-hp" />
              <input
                v-model="hpDraft"
                type="text"
                inputmode="decimal"
                class="pv-in"
                :disabled="!canEdit"
                :aria-label="t('game.hud.hp')"
                @focus="($event.target as HTMLInputElement).select()"
                @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
                @blur="commitHp"
              />
              <span class="pv-sep">/</span>
              <span class="pv-max">{{ hpMax }}</span>
            </div>
          </div>

          <div class="pv-row">
            <button
              v-if="model?.ac"
              v-tooltip="
                `${model.ac.tooltip || model.ac.value}${takeCoverToggle ? ` · ${takeCoverToggle.label}` : ''}`
              "
              type="button"
              class="pv-btn pv-ac"
              :class="{ active: takeCoverToggle?.active }"
              data-testid="persistent-hud-ac"
              @click="takeCoverToggle && emit('hud-action', takeCoverToggle.id)"
            >
              <DuiIcon
                :name="takeCoverToggle?.active ? 'brick-wall' : 'shield'"
                :size="13"
                class="ico-ac"
              />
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
                @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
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
        <button
          v-if="model?.speeds && model.speeds.length > 0"
          v-tooltip="model.speeds.map((s) => `${s.label}: ${s.value}`).join(' · ')"
          type="button"
          class="det-item hud-speed-badge"
          :disabled="model.speeds.length < 2"
          :aria-label="t('game.hud.changeSpeed')"
          data-testid="persistent-hud-speed"
          @click="emit('next-speed')"
        >
          <DuiIcon name="footprints" :size="13" class="ico-muted" />
          <strong>{{ `${model.speeds[0]!.value} ${t('game.hud.feetShort')}` }}</strong>
        </button>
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
          @click="emit('pick-alliance', $event)"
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
            v-tooltip="t('game.hud.npcNotes')"
            type="button"
            class="npc-ex-row"
            :aria-label="t('game.hud.npcNotes')"
            :disabled="!model.npcExtras.hasNotes"
            data-testid="persistent-hud-notes"
            @click="emit('show-notes')"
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
            <DuiIcon :name="heroResource.icon" :size="13" class="ico-accent" />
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
            <DuiIcon
              name="heart-pulse"
              :size="13"
              :class="model.dying.wounded > 0 ? 'ico-danger' : 'ico-muted'"
            />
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
            :disabled="shortcutTab <= 1"
            :aria-label="t('game.hud.prevPage')"
            @click="shortcutTab -= 1"
          >
            <DuiIcon name="chevron-left" :size="12" />
          </button>
          <strong class="sl-num">{{ shortcutTab }}</strong>
          <button
            type="button"
            class="sl-arr"
            :disabled="shortcutTab >= HUD_SHORTCUT_TABS"
            :aria-label="t('game.hud.nextPage')"
            @click="shortcutTab += 1"
          >
            <DuiIcon name="chevron-right" :size="12" />
          </button>
          <template v-if="canEdit">
            <button
              v-if="isNpc"
              v-tooltip="t('game.hudShortcuts.fill')"
              type="button"
              class="sl-arr"
              :aria-label="t('game.hudShortcuts.fill')"
              data-testid="shortcuts-fill"
              @click="emit('fill-shortcuts', fillShortcuts())"
            >
              <DuiIcon name="sparkles" :size="13" />
            </button>
            <button
              v-else
              v-tooltip="t('game.hudShortcuts.copy')"
              type="button"
              class="sl-arr"
              :aria-label="t('game.hudShortcuts.copy')"
              data-testid="shortcuts-copy"
              @click="emit('copy-shortcuts', $event)"
            >
              <DuiIcon name="copy" :size="13" />
            </button>
            <button
              v-tooltip="t('game.hud.clearShortcuts')"
              type="button"
              class="sl-arr"
              :aria-label="t('game.hud.clearShortcuts')"
              data-testid="shortcuts-clear"
              @click="emit('clear-shortcuts', shortcutTab, $event)"
            >
              <DuiIcon name="circle-x" :size="13" />
            </button>
          </template>
          <div
            v-if="shortcutDragging"
            class="sc-bin"
            :title="t('game.hudShortcuts.bin')"
            data-testid="shortcut-bin"
            @dragover.prevent
            @drop.prevent.stop="onShortcutBin"
          >
            <DuiIcon name="trash-2" :size="16" />
          </div>
        </div>
      </div>

      <!-- Col 6 Row 2: two rows of live shortcuts -->
      <HudShortcutGrid
        :slots="shortcutViews"
        :locked="shortcutsLocked || !canEdit"
        :actor-id="actorKey"
        :token-id="tokenId"
        @run="onShortcutRun"
        @popup="(view) => emit('open-shortcut', view, shortcutTab, currentSlots)"
        @assign="onShortcutAssign"
        @swap="(from, to) => saveSlots(swapShortcuts(currentSlots, from, to))"
        @dragging="shortcutDragging = $event"
        @refused="emit('shortcut-refused', $event)"
      />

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
  /* Above the token HUDs: its sidebars must never be covered by them */
  z-index: 26;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  font-size: 13px;
  color: var(--dui-text);
  /* Only the panels take the pointer: the canvas keeps working between and beside them */
  pointer-events: none;
}

.unified-cond-picker,
.hud-effects-row > *,
.p-card,
.p-hotbar-slot {
  pointer-events: auto;
}

.pf2e-persistent-hud.middle {
  left: 50%;
  transform: translateX(-50%);
}

.persistent-drawer-anchor {
  position: relative;
  z-index: 1;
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

.pv-in.xs {
  width: 24px;
}

button.det-item {
  border: 0;
  padding: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

button.det-item:disabled {
  cursor: default;
}

.port-img.framed {
  inset: auto;
  width: auto;
  max-width: none;
}

.p-portrait.clean:not(:hover, :focus-within) .port-vitals {
  opacity: 0;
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
  background: linear-gradient(
    90deg,
    rgba(0, 0, 0, 0.25),
    rgba(0, 0, 0, 0.78) 50%,
    rgba(0, 0, 0, 0.25)
  );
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
  transition:
    background 110ms ease,
    border-color 110ms ease;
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

.p-sc-menu {
  position: relative;
}

.sl-arr:disabled {
  opacity: 0.35;
  cursor: default;
}

/* Covers the shortcuts menu while a shortcut is dragged */
.sc-bin {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: inherit;
  background: var(--dui-danger);
  color: var(--dui-bg);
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
