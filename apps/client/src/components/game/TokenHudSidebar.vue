<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudDrawerSection,
  TokenHudDrawerVariantChip,
  TokenHudItemControl,
  TokenHudItemSelect,
} from '@delve/sdk';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import { hudDragPayload, readDragPayload, writeDragPayload } from '../../state/dragDrop';
import { drawerChipSource, drawerItemSource, isDraggableChip } from '../../state/hudShortcuts';
import { hudDragActive } from '../../state/hudSidebar';

const props = withDefaults(
  defineProps<{
    drawer: TokenHudDrawerGroup;
    compact?: boolean;
    /** Off: the filter field opens with its button or Ctrl+F, as in `pf2e-hud`. */
    alwaysFilter?: boolean;
    /** Grows with every press of the filter hotkey. */
    filterSignal?: number;
    /** Token of this HUD. */
    /** Whose menu it is: a card dragged out of it stays the card of this creature. */
    actorId?: string;
    tokenId?: string;
  }>(),
  {
    actorId: undefined,
    tokenId: undefined,
    compact: false,
    alwaysFilter: true,
    filterSignal: 0,
  },
);

const emit = defineEmits<{
  close: [];
  'trigger-item': [
    payload: {
      item: TokenHudDrawerItem;
      formulaOverride?: string;
      rollDamage?: boolean;
      rollCrit?: boolean;
      variantLabel?: string;
      show?: 'window' | 'chat';
    },
  ];
  'trigger-section-roll': [payload: { label: string; formula: string }];
  'hud-action': [actionId: string];
}>();

const { t } = useI18n();
/** Right button on a statistic action: choose another statistic, DC or penalty first. */
function openAlternates(actionId: string | undefined): void {
  if (actionId) emit('hud-action', actionId);
}

const query = ref('');
const filterOpen = ref(false);
const filterInput = ref<HTMLInputElement | null>(null);
async function toggleFilter(): Promise<void> {
  if (!props.alwaysFilter && filterOpen.value && query.value) {
    query.value = '';
    return;
  }
  filterOpen.value = props.alwaysFilter || !filterOpen.value;
  await nextTick();
  filterInput.value?.focus();
}
function closeFilter(clear: boolean): void {
  if (clear) query.value = '';
  filterOpen.value = false;
  filterInput.value?.blur();
}
watch(() => props.filterSignal, () => void toggleFilter());

/** As in the module, the filter is one setting for every actor, kept on this device. */
const HIDE_UNTRAINED_KEY = 'delve.hud.hideUntrained';
function readHideUntrained(): boolean {
  try {
    return localStorage.getItem(HIDE_UNTRAINED_KEY) === '1';
  } catch {
    return false;
  }
}
const hideUntrained = ref(readHideUntrained());
watch(hideUntrained, (on) => {
  try {
    localStorage.setItem(HIDE_UNTRAINED_KEY, on ? '1' : '0');
  } catch {
    // Storage may be blocked: the filter then lives until the page is closed
  }
});

/** During a drag the sidebar lets the pointer through to the slots below; Extras takes dropped macros itself. */
const faded = computed(() => hudDragActive.value && props.drawer.id !== 'extras');

const selectedInitiative = ref(props.drawer.initiativeBar?.selected ?? 'perception');

watch(
  () => props.drawer.id,
  () => {
    query.value = '';
  },
);
watch(
  () => [props.drawer.id, props.drawer.initiativeBar?.selected] as const,
  ([, selected]) => {
    selectedInitiative.value = selected ?? 'perception';
  },
);

/** Destructive controls need a second click within a few seconds. */
const CONFIRM_MS = 3000;
const armedControl = ref<string | null>(null);
let armedTimer: ReturnType<typeof setTimeout> | undefined;
function disarm(): void {
  clearTimeout(armedTimer);
  armedControl.value = null;
}
onBeforeUnmount(disarm);

function onControl(control: TokenHudItemControl): void {
  if (control.confirm && armedControl.value !== control.actionId) {
    disarm();
    armedControl.value = control.actionId;
    armedTimer = setTimeout(disarm, CONFIRM_MS);
    return;
  }
  disarm();
  emit('hud-action', control.actionId);
}

const controlLabel = (control: TokenHudItemControl): string =>
  armedControl.value === control.actionId
    ? t('game.hud.sidebar.confirm', { label: control.label })
    : control.label;

function onSelect(ev: Event, select: TokenHudItemSelect): void {
  const el = ev.target as HTMLSelectElement;
  const { value } = el;
  // The model decides what is selected: a refused change must not stay on screen
  el.value = select.selected;
  if (value !== select.selected) emit('hud-action', select.actionPrefix + value);
}

function onStrikeRoll(item: TokenHudDrawerItem, index: number): void {
  const button = item.mapButtons?.[index];
  if (button?.actionId) emit('hud-action', button.actionId);
  else if (button) emit('trigger-item', { item, formulaOverride: button.formula });
}

// --- Card (`statistic-action.hbs`): the name opens the description, the icon sends it to the chat ------
const hasText = (item: TokenHudDrawerItem): boolean =>
  item.kind === 'strike' ||
  Boolean(item.describeActionId || item.description || (item.itemId && item.kind !== 'toggle'));

function onIcon(item: TokenHudDrawerItem): void {
  if (item.chatActionId) emit('hud-action', item.chatActionId);
  else if (hasText(item)) emit('trigger-item', { item, show: 'chat' });
  else run(item);
}

function onName(item: TokenHudDrawerItem): void {
  if (item.describeActionId) emit('hud-action', item.describeActionId);
  else if (hasText(item)) emit('trigger-item', { item, show: 'window' });
  else run(item);
}

/** A statistic action with nothing to choose has a d20 at its right end. */
const canRoll = (item: TokenHudDrawerItem): boolean =>
  item.kind !== 'toggle' &&
  item.kind !== 'macro' &&
  item.proficient !== false &&
  Boolean(item.actionId ?? item.formula) &&
  (!item.variantChips?.length || !item.chooseVariant && !item.variantChips.some((c) => c.tone === 'attack'));

const columnCount = computed<number>(() => {
  const pref = props.drawer.columns ?? 2;
  if (props.compact) return Math.min(2, pref);
  const totalItems = filteredSections.value.reduce((acc, s) => acc + s.items.length, 0);
  if (pref === 3 && totalItems >= 14) return 3;
  if (pref >= 2 && (filteredSections.value.length >= 2 || totalItems >= 6)) return 2;
  return 1;
});

const filteredSections = computed<readonly TokenHudDrawerSection[]>(() => {
  const q = query.value.trim().toLowerCase();
  const out: TokenHudDrawerSection[] = [];
  for (const sec of props.drawer.sections) {
    const titleMatches = Boolean(q) && sec.title.toLowerCase().includes(q);
    const items = sec.items.filter((it) => {
      if (hideUntrained.value && it.proficient === false) return false;
      if (!q || titleMatches) return true;
      return (
        it.label.toLowerCase().includes(q) ||
        (it.subtitle ?? '').toLowerCase().includes(q) ||
        [...(it.traits ?? []), ...(it.traitLabels ?? [])].some((tr) => tr.toLowerCase().includes(q)) ||
        (it.variantChips ?? []).some((vc) => vc.label.toLowerCase().includes(q))
      );
    });
    if (items.length > 0 || (titleMatches && sec.headerFormula)) {
      out.push({ ...sec, items });
    }
  }
  return out;
});

function run(item: TokenHudDrawerItem): void {
  if (item.proficient === false) return;
  if (item.actionId) {
    emit('hud-action', item.actionId);
    return;
  }
  emit('trigger-item', { item });
}

function onVariantClick(item: TokenHudDrawerItem, chip: TokenHudDrawerVariantChip): void {
  if (item.proficient === false) return;
  if (chip.actionId) {
    emit('hud-action', chip.actionId);
    return;
  }
  emit('trigger-item', {
    item,
    formulaOverride: chip.formula,
    variantLabel: chip.label,
  });
}

function onDropMacro(ev: DragEvent): void {
  if (props.drawer.id !== 'extras') return;
  const payload = readDragPayload(ev);
  if (payload?.kind === 'Macro') emit('hud-action', `pin-macro:${payload.id}`);
}

function onChipDrag(ev: DragEvent, item: TokenHudDrawerItem, chip: TokenHudDrawerVariantChip): void {
  writeDragPayload(ev, hudDragPayload(drawerChipSource(item, chip), props, item));
}

function onDragStart(ev: DragEvent, item: TokenHudDrawerItem): void {
  if (item.proficient === false) {
    ev.preventDefault();
    return;
  }
  if (item.kind === 'macro') {
    writeDragPayload(ev, {
      kind: 'Macro',
      id: item.id.replace(/^macro-/, ''),
      name: item.label,
      img: item.img ?? null,
    });
    return;
  }
  if (item.kind === 'condition' && item.conditionSlug) {
    const [slug, valRaw] = item.conditionSlug.split(':');
    const parsedVal = valRaw ? Number(valRaw) : null;
    writeDragPayload(ev, {
      kind: 'Condition',
      id: slug ?? item.conditionSlug,
      slug: slug ?? item.conditionSlug,
      name: item.label,
      img: item.img ?? null,
      conditionValue: Number.isFinite(parsedVal) ? parsedVal : null,
    });
    return;
  }
  writeDragPayload(ev, hudDragPayload(drawerItemSource(item), props, item));
}
</script>

<template>
  <aside
    class="pf2e-sidebar-panel"
    :class="[`cols-${columnCount}`, { compact, faded }]"
    :data-drawer-id="drawer.id"
    data-testid="persistent-hud-drawer"
    @pointerdown.stop
    @dragover="drawer.id === 'extras' && $event.preventDefault()"
    @drop.prevent.stop="onDropMacro"
  >
    <!-- Header Bar -->
    <header class="sb-top">
      <div class="sb-title-row">
        <DuiIcon :name="drawer.icon" :size="15" class="sb-ico" />
        <strong class="sb-title">{{ drawer.label }}</strong>

        <span v-if="drawer.headerSummary" class="sb-head-meta">{{ drawer.headerSummary }}</span>

        <button
          v-if="drawer.headerAction"
          type="button"
          class="sb-head-act"
          @click="emit('hud-action', drawer.headerAction.actionId)"
        >
          <DuiIcon v-if="drawer.headerAction.icon" :name="drawer.headerAction.icon" :size="12" />
          <span>{{ drawer.headerAction.label }}</span>
        </button>

        <label v-if="drawer.supportsHideUntrained" class="sb-check-lbl">
          <input v-model="hideUntrained" type="checkbox" class="sb-chk" />
          <span>{{ t('game.hud.hideUntrained') }}</span>
        </label>

        <button
          v-if="!alwaysFilter && !filterOpen"
          v-tooltip="t('game.hud.drawerSearch')"
          type="button"
          class="sb-close"
          :class="{ active: query !== '' }"
          :aria-label="t('game.hud.drawerSearch')"
          @click="toggleFilter"
        >
          <DuiIcon name="search" :size="14" />
        </button>
        <div v-else class="sb-search-box">
          <DuiIcon name="search" :size="12" class="sb-search-ico" />
          <input
            ref="filterInput"
            v-model="query"
            type="search"
            class="sb-search"
            :placeholder="t('game.hud.drawerSearch')"
            @keydown.enter.prevent="closeFilter(false)"
            @keydown.escape.prevent.stop="closeFilter(true)"
          />
        </div>

        <button
          type="button"
          class="sb-close"
          :aria-label="t('game.windows.close')"
          @click="emit('close')"
        >
          <DuiIcon name="x" :size="15" />
        </button>
      </div>

      <!-- Items Wealth & Encumbrance Progress Bar (exact pf2e-hud items.hbs!) -->
      <div v-if="drawer.wealth || drawer.bulkBar" class="sb-inv-strip">
        <div v-if="drawer.wealth" class="sb-wealth">
          <span class="wealth-pill">
            <DuiIcon name="coins" :size="13" class="ico-gold" />
            <strong>{{ drawer.wealth.coinsGp }}</strong>
          </span>
          <span class="wealth-pill muted">
            <DuiIcon name="gem" :size="12" />
            <span>{{ drawer.wealth.totalGp }}</span>
          </span>
        </div>

        <div v-if="drawer.bulkBar" class="sb-bulk-bar">
          <div
            class="sb-bulk-fill"
            :class="{
              encumbered: drawer.bulkBar.isEncumbered,
              over: drawer.bulkBar.isOverMax,
            }"
            :style="{ width: `${drawer.bulkBar.pct}%` }"
          />
          <span class="bulk-left">
            {{ `${drawer.bulkBar.carried} / ${drawer.bulkBar.encumberedAfter}` }}
          </span>
          <span class="bulk-right">
            {{ `${t('game.hud.bulkMax')}: ${drawer.bulkBar.max}` }}
          </span>
        </div>
      </div>

      <!-- Extras Initiative Bar (exact pf2e-hud extras.hbs!) -->
      <div v-if="drawer.initiativeBar" class="sb-init-bar">
        <button
          type="button"
          class="sb-init-btn"
          @click="emit('hud-action', `roll-initiative:${selectedInitiative}`)"
        >
          <DuiIcon name="dices" :size="14" />
          <span>{{ t('game.hud.rollInitiative') }}</span>
        </button>
        <select
          v-model="selectedInitiative"
          class="sb-init-sel"
          :aria-label="t('game.hud.rollInitiative')"
          @change="emit('hud-action', `set-initiative-stat:${selectedInitiative}`)"
        >
          <option v-for="opt in drawer.initiativeBar.options" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
        </select>
      </div>
    </header>

    <!-- Multi-Column Block Content (exact pf2e-hud .item-list masonry blocks!) -->
    <div class="sb-scroll">
      <div v-if="filteredSections.length === 0" class="sb-empty">
        {{ t('game.hud.drawerEmpty') }}
      </div>

      <div v-else class="sb-columns" :class="`cols-${columnCount}`">
        <section v-for="sec in filteredSections" :key="sec.title" class="sb-block">
          <!-- Block Header (Clickable for Skills -> rolls skill directly!) -->
          <div class="blk-head">
            <button
              v-if="sec.headerFormula"
              type="button"
              class="blk-head-roll"
              @click="emit('trigger-section-roll', { label: sec.title, formula: sec.headerFormula })"
            >
              <span class="blk-mod">{{ sec.headerMod }}</span>
              <span class="blk-title">{{ sec.title }}</span>
            </button>
            <strong v-else class="blk-title">{{ sec.title }}</strong>

            <span
              v-if="sec.headerRankLabel"
              class="teml-badge"
              :class="sec.headerRankCode ? `rank-${sec.headerRankCode}` : ''"
            >
              {{ sec.headerRankLabel }}
            </span>

            <span v-else-if="sec.badge" class="blk-badge">{{ sec.badge }}</span>

            <div v-if="sec.headerCounter" class="blk-counter">
              <button
                type="button"
                class="cnt-btn"
                :aria-label="t('game.hud.prevPage')"
                @click="emit('hud-action', sec.headerCounter.decActionId)"
              >
                <DuiIcon name="chevron-left" :size="11" />
              </button>
              <span class="cnt-val">{{ `${sec.headerCounter.value}/${sec.headerCounter.max}` }}</span>
              <button
                type="button"
                class="cnt-btn"
                :aria-label="t('game.hud.nextPage')"
                @click="emit('hud-action', sec.headerCounter.incActionId)"
              >
                <DuiIcon name="chevron-right" :size="11" />
              </button>
            </div>
          </div>

          <!-- Items / Cards inside this Block -->
          <div class="blk-items">
            <div
              v-for="item in sec.items"
              :key="item.id"
              class="blk-card"
              :class="[
                `kind-${item.kind ?? 'action'}`,
                {
                  untrained: item.proficient === false,
                  inactive: item.inactive,
                  'toggle-on': item.kind === 'toggle' && item.toggleActive,
                },
              ]"
              :style="item.depth ? { marginLeft: `${Math.min(item.depth, 4) * 14}px` } : undefined"
              :draggable="item.proficient !== false"
              :data-drawer-item="item.id"
              @dragstart="onDragStart($event, item)"
            >
              <!-- STRIKE CARD (exact pf2e-hud actions.hbs attack block!) -->
              <template v-if="item.kind === 'strike'">
                <div class="strike-top">
                  <button
                    type="button"
                    class="card-icon-wrap"
                    :aria-label="t('game.hudShortcuts.toChat')"
                    @click="onIcon(item)"
                  >
                    <img v-if="item.img" :src="item.img" alt="" class="card-img-sm" draggable="false" />
                    <DuiIcon name="message-square" :size="14" class="card-ico-chat" />
                  </button>
                  <button
                    type="button"
                    class="strike-name-btn"
                    @click="onName(item)"
                  >
                    {{ item.label }}
                  </button>
                  <span v-if="item.subtitle" class="strike-dmg-sub">{{ item.subtitle }}</span>
                </div>

                <div v-if="item.traits && item.traits.length > 0" class="chip-row traits">
                  <span v-for="tr in (item.traitLabels ?? item.traits).slice(0, 5)" :key="tr" class="v-chip tone-trait">
                    {{ tr }}
                  </span>
                </div>

                <div v-if="item.mapButtons?.length || item.damageFormula" class="chip-row">
                  <button
                    v-for="(mb, idx) in item.mapButtons ?? []"
                    :key="idx"
                    type="button"
                    class="v-chip tone-attack sb-map-btn"
                    @click="onStrikeRoll(item, idx)"
                  >
                    {{ mb.label }}
                  </button>
                  <button
                    v-if="item.damageFormula"
                    type="button"
                    class="v-chip tone-damage"
                    @click="emit('trigger-item', { item, rollDamage: true })"
                  >
                    {{ item.damageFormula }}
                  </button>
                  <button
                    v-if="item.critDamageFormula"
                    type="button"
                    class="v-chip tone-crit"
                    @click="emit('trigger-item', { item, rollDamage: true, rollCrit: true })"
                  >
                    {{ t('game.hud.critShort') }}
                  </button>
                </div>
              </template>

              <!-- STANDARD / SKILL ACTION / ITEM / SPELL / FEAT CARD -->
              <template v-else>
                <div class="card-row">
                  <button
                    type="button"
                    class="card-icon-wrap"
                    :aria-label="hasText(item) ? t('game.hudShortcuts.toChat') : item.label"
                    @click="onIcon(item)"
                  >
                    <img
                      v-if="item.img"
                      :src="item.img"
                      alt=""
                      class="card-img"
                      :class="{ large: item.kind === 'item' || item.kind === 'spell' }"
                      draggable="false"
                    />
                    <DuiIcon v-else name="zap" :size="15" class="card-ico-fb" />
                    <DuiIcon
                      v-if="hasText(item)"
                      name="message-square"
                      :size="14"
                      class="card-ico-chat"
                    />
                  </button>

                  <button
                    type="button"
                    class="card-main-btn"
                    @click="onName(item)"
                    @contextmenu.prevent="openAlternates(item.alternateActionId)"
                  >
                    <span
                      class="card-lbl"
                      :class="item.rarity && item.rarity !== 'common' ? `rarity-${item.rarity}` : ''"
                    >
                      {{ item.label }}
                    </span>

                    <!-- Crisp SVG PF2e Action Glyph -->
                    <span
                      v-if="item.actionGlyph && item.actionGlyph !== 'P'"
                      class="act-glyph"
                      aria-hidden="true"
                    >
                      <svg v-if="item.actionGlyph === '1'" viewBox="0 0 12 12" width="11" height="11">
                        <polygon points="6,1 11,6 6,11 1,6" fill="currentColor" />
                      </svg>
                      <svg v-else-if="item.actionGlyph === '2'" viewBox="0 0 20 12" width="18" height="11">
                        <polygon points="5,1 9.5,6 5,11 0.5,6" fill="currentColor" />
                        <polygon points="14,1 18.5,6 14,11 9.5,6" fill="currentColor" />
                      </svg>
                      <svg v-else-if="item.actionGlyph === '3'" viewBox="0 0 28 12" width="24" height="11">
                        <polygon points="4.5,1 8.5,6 4.5,11 0.5,6" fill="currentColor" />
                        <polygon points="13.5,1 17.5,6 13.5,11 9.5,6" fill="currentColor" />
                        <polygon points="22.5,1 26.5,6 22.5,11 18.5,6" fill="currentColor" />
                      </svg>
                      <svg v-else-if="item.actionGlyph === 'F'" viewBox="0 0 12 12" width="11" height="11">
                        <polygon points="6,1.5 10.5,6 6,10.5 1.5,6" fill="none" stroke="currentColor" stroke-width="1.6" />
                      </svg>
                      <svg v-else-if="item.actionGlyph === 'R'" viewBox="0 0 14 14" width="12" height="12">
                        <path d="M9.5 3.5A4.2 4.2 0 1 0 11 7h-2l2.5-3.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
                      </svg>
                    </span>

                    <span
                      v-for="b in item.badges ?? []"
                      :key="b"
                      class="teml-badge sb-rank"
                      :class="item.rankCode ? `rank-${item.rankCode}` : ''"
                    >
                      {{ b }}
                    </span>

                    <span v-if="item.subtitle" class="card-sub">{{ item.subtitle }}</span>
                  </button>

                  <!-- Right controls: Toggle switch, Secondary action (Use/Cast), or quick d20 -->
                  <button
                    v-if="item.kind === 'toggle'"
                    type="button"
                    class="toggle-sw"
                    role="switch"
                    :class="{ on: item.toggleActive }"
                    :aria-checked="item.toggleActive === true"
                    :aria-label="item.label"
                    @click="run(item)"
                  />

                  <button
                    v-else-if="item.secondaryAction"
                    type="button"
                    class="v-chip tone-accent"
                    @click="emit('hud-action', item.secondaryAction.actionId)"
                  >
                    {{ item.secondaryAction.label }}
                  </button>

                  <button
                    v-else-if="canRoll(item)"
                    v-tooltip="item.formula ?? t(`game.hud.sidebar.${item.noRoll ? 'use' : 'roll'}`)"
                    type="button"
                    class="card-roll-ico"
                    data-testid="card-roll"
                    :aria-label="
                      item.noRoll
                        ? `${t('game.hud.sidebar.use')}: ${item.label}`
                        : t('game.hud.sidebar.rollNamed', { label: item.label })
                    "
                    @click="run(item)"
                    @contextmenu.prevent="openAlternates(item.alternateActionId)"
                  >
                    <DuiIcon :name="item.noRoll ? 'play' : 'dices'" :size="13" />
                  </button>
                </div>

                <!-- Sub-action / MAP Variant Chips (e.g. Grapple +7/+3/-1; Create Diversion: Words/Gesture/Trick) -->
                <div
                  v-if="item.proficient !== false && item.variantChips && item.variantChips.length > 0"
                  class="chip-row indent"
                >
                  <button
                    v-for="vc in item.variantChips"
                    :key="vc.id"
                    type="button"
                    class="v-chip"
                    :class="`tone-${vc.tone ?? 'default'}`"
                    :draggable="isDraggableChip(item, vc)"
                    :data-chip="vc.id"
                    @dragstart.stop="onChipDrag($event, item, vc)"
                    @click="onVariantClick(item, vc)"
                    @contextmenu.prevent="openAlternates(vc.alternateActionId)"
                  >
                    {{ vc.label }}
                  </button>
                </div>
              </template>

              <!-- Extra chip lines: versatile types, grip, draw / sheathe, extra damage -->
              <div v-for="row in item.chipRows ?? []" :key="row.id" class="chip-row">
                <span v-if="row.label" class="row-lbl">{{ row.label }}</span>
                <button
                  v-for="chip in row.chips"
                  :key="chip.id"
                  v-tooltip="chip.tooltip ?? ''"
                  type="button"
                  class="v-chip"
                  :class="[`tone-${chip.tone ?? 'default'}`, { active: chip.active }]"
                  :aria-pressed="chip.active === undefined ? undefined : chip.active"
                  :disabled="chip.disabled"
                  :data-chip-action="chip.actionId"
                  @click="onVariantClick(item, chip)"
                >
                  {{ chip.label }}
                </button>
              </div>

              <!-- Selects, counters and icon controls -->
              <div
                v-if="item.selects?.length || item.counters?.length || item.controls?.length"
                class="ctl-row"
              >
                <select
                  v-for="sel in item.selects ?? []"
                  :key="sel.id"
                  class="ctl-select"
                  :value="sel.selected"
                  :aria-label="sel.label"
                  :data-select="sel.id"
                  @change="onSelect($event, sel)"
                >
                  <option v-for="opt in sel.options" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </select>

                <div
                  v-for="cnt in item.counters ?? []"
                  :key="cnt.id"
                  v-tooltip="cnt.label"
                  class="blk-counter"
                >
                  <button
                    type="button"
                    class="cnt-btn"
                    :aria-label="t('game.hud.sidebar.decrease', { label: cnt.label })"
                    :disabled="cnt.value <= 0"
                    @click="emit('hud-action', cnt.decActionId)"
                  >
                    <DuiIcon name="minus" :size="11" />
                  </button>
                  <span class="cnt-val">
                    {{ cnt.max === undefined ? cnt.value : `${cnt.value}/${cnt.max}` }}
                  </span>
                  <button
                    type="button"
                    class="cnt-btn"
                    :aria-label="t('game.hud.sidebar.increase', { label: cnt.label })"
                    :disabled="cnt.max !== undefined && cnt.max > 0 && cnt.value >= cnt.max"
                    @click="emit('hud-action', cnt.incActionId)"
                  >
                    <DuiIcon name="plus" :size="11" />
                  </button>
                </div>

                <span v-if="item.controls?.length" class="ctl-icons">
                  <button
                    v-for="ctl in item.controls"
                    :key="ctl.id"
                    v-tooltip="controlLabel(ctl)"
                    type="button"
                    class="ctl-btn"
                    :class="{
                      active: ctl.active,
                      danger: ctl.tone === 'danger',
                      armed: armedControl === ctl.actionId,
                    }"
                    :aria-label="controlLabel(ctl)"
                    :aria-pressed="ctl.active === undefined ? undefined : ctl.active"
                    :disabled="ctl.disabled"
                    :data-control="ctl.id"
                    @click="onControl(ctl)"
                  >
                    <DuiIcon :name="ctl.icon" :size="13" />
                  </button>
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.pf2e-sidebar-panel {
  width: max-content;
  min-width: 310px;
  max-width: min(860px, calc(100vw - 380px));
  max-height: min(560px, calc(100vh - 324px));
  display: flex;
  flex-direction: column;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-3), var(--dui-brass-outline);
  overflow: hidden;
  color: var(--dui-text);
  font-size: 13px;
  pointer-events: auto;
  transition: opacity 150ms ease;
}

.pf2e-sidebar-panel.faded {
  opacity: 0.1;
  pointer-events: none;
}

.pf2e-sidebar-panel.cols-1 {
  width: 340px;
}

.pf2e-sidebar-panel.cols-2 {
  width: min(610px, calc(100vw - 380px));
}

.pf2e-sidebar-panel.cols-3 {
  width: min(850px, calc(100vw - 380px));
}

.pf2e-sidebar-panel.compact {
  max-width: min(560px, calc(100vw - 400px));
  max-height: min(440px, calc(100vh - 180px));
}

.sb-top {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  flex: none;
}

.sb-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.sb-ico {
  color: var(--dui-accent);
  flex: none;
}

.sb-title {
  font-family: var(--dui-font-heading);
  font-size: 1rem;
  color: var(--dui-accent);
  letter-spacing: 0.02em;
}

.sb-head-meta {
  font-size: 12px;
  color: var(--dui-text-secondary);
  font-variant-numeric: tabular-nums;
}

.sb-head-act {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.sb-check-lbl {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--dui-text-secondary);
  cursor: pointer;
  user-select: none;
}

.sb-chk {
  accent-color: var(--dui-accent);
}

.sb-search-box {
  position: relative;
  margin-left: auto;
  display: flex;
  align-items: center;
  width: 170px;
}

.sb-search-ico {
  position: absolute;
  left: 7px;
  color: var(--dui-text-muted);
  pointer-events: none;
}

.sb-search {
  width: 100%;
  height: 26px;
  padding: 0 8px 0 24px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text);
  font-size: 12px;
  outline: none;
}

.sb-search:focus {
  border-color: var(--dui-accent);
}

.sb-close {
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: var(--dui-radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.sb-close:hover {
  border-color: var(--dui-border);
  color: var(--dui-text);
}

/* Items Wealth + Encumbrance Bar */
.sb-inv-strip {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.sb-wealth {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.wealth-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.wealth-pill.muted {
  color: var(--dui-text-muted);
}

.ico-gold {
  color: var(--dui-accent);
}

.sb-bulk-bar {
  position: relative;
  flex: 1 1 180px;
  height: 22px;
  padding: 0 8px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  overflow: hidden;
}

.sb-bulk-fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background: rgba(111, 179, 217, 0.28);
  pointer-events: none;
}

.sb-bulk-fill.encumbered {
  background: rgba(220, 174, 98, 0.36);
}

.sb-bulk-fill.over {
  background: rgba(229, 128, 111, 0.42);
}

.bulk-left,
.bulk-right {
  position: relative;
  z-index: 1;
  font-variant-numeric: tabular-nums;
}

/* Extras Initiative Bar */
.sb-init-bar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sb-init-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.sb-init-sel {
  flex: 1 1 auto;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text);
  font-size: 12px;
}

/* Multi-Column Masonry Block Body */
.sb-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 10px 10px;
}

.sb-empty {
  padding: 24px 10px;
  text-align: center;
  color: var(--dui-text-muted);
}

.sb-columns {
  column-gap: 10px;
}

.sb-columns.cols-1 {
  columns: 1;
}

.sb-columns.cols-2 {
  columns: 2;
}

.sb-columns.cols-3 {
  columns: 3;
}

/* Individual Visual Card Block (e.g., Athletics block, Strikes block, Rank 1 Spells block) */
.sb-block {
  break-inside: avoid;
  margin-bottom: 10px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  overflow: hidden;
}

.blk-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 8px;
  background: var(--dui-sunken);
  border-bottom: 1px solid var(--dui-border);
}

.blk-head-roll {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dui-text);
  font: inherit;
  font-weight: 700;
  text-align: left;
  cursor: pointer;
}

.blk-head-roll:hover .blk-title {
  color: var(--dui-accent);
}

.blk-mod {
  min-width: 26px;
  color: var(--dui-danger);
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.blk-title {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--dui-text);
}

.blk-badge {
  padding: 1px 6px;
  border-radius: 3px;
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.blk-counter {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.cnt-btn {
  width: 20px;
  height: 20px;
  padding: 0;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.cnt-val {
  font-size: 12px;
  font-weight: 700;
  color: var(--dui-info);
  font-variant-numeric: tabular-nums;
}

/* Official Foundry PF2e TEML Rank Colors (from styles/pf2e-hud.scss!) */
.teml-badge {
  flex: none;
  min-width: 20px;
  height: 19px;
  padding: 0 5px;
  border-radius: 3px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 800;
  background: var(--dui-bg);
  border: 1px solid var(--dui-border);
  color: #8b8b94;
}

.teml-badge.rank-T {
  border-color: #6070ff;
  color: #7c8bff;
}

.teml-badge.rank-E {
  border-color: #b739ff;
  color: #cc6eff;
}

.teml-badge.rank-M {
  border-color: #bc7f05;
  color: #e4a62c;
}

.teml-badge.rank-L {
  border-color: #db2020;
  color: #f25555;
}

.blk-items {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
}

.blk-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 3px;
  border: 1px solid var(--dui-divider);
  background: var(--dui-bg);
  transition: border-color 110ms ease, background 110ms ease;
}

.blk-card:hover {
  border-color: var(--dui-border-brass);
  background: var(--dui-raised);
}

.blk-card.untrained {
  opacity: 0.44;
  filter: grayscale(0.75);
}

.blk-card.inactive {
  opacity: 0.68;
}

.blk-card.toggle-on {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

/* Strike Card Block */
.strike-top {
  display: flex;
  align-items: center;
  gap: 6px;
}

.card-img-sm {
  width: 24px;
  height: 24px;
  border-radius: 3px;
  object-fit: cover;
  border: 1px solid var(--dui-border);
  flex: none;
}

.strike-name-btn {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dui-text);
  font: inherit;
  font-weight: 700;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.strike-name-btn:disabled {
  cursor: default;
}

.strike-name-btn:hover:not(:disabled) {
  color: var(--dui-accent);
}

.strike-dmg-sub {
  font-size: 11px;
  color: var(--dui-text-muted);
  white-space: nowrap;
}

/* Standard / Skill Action / Item / Spell Card Row */
.card-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.card-icon-wrap {
  position: relative;
  padding: 0;
  border: none;
  background: transparent;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.card-img {
  width: 24px;
  height: 24px;
  border-radius: 3px;
  object-fit: cover;
  border: 1px solid var(--dui-border);
  display: block;
}

.card-img.large {
  width: 34px;
  height: 34px;
}

.card-ico-chat {
  position: absolute;
  inset: 0;
  margin: auto;
  color: var(--dui-accent);
  opacity: 0;
}

.card-icon-wrap:hover .card-ico-chat,
.card-icon-wrap:focus-visible .card-ico-chat {
  opacity: 1;
}

.card-icon-wrap:hover img:has(~ .card-ico-chat),
.card-icon-wrap:focus-visible img:has(~ .card-ico-chat) {
  opacity: 0.35;
}

.card-ico-fb {
  color: var(--dui-accent);
}

.card-main-btn {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 2px 0;
  border: none;
  background: transparent;
  color: var(--dui-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.card-main-btn:disabled {
  cursor: default;
}

.card-lbl {
  flex: 1 1 auto;
  min-width: 0;
  display: -webkit-box;
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-height: 1.25;
  font-weight: 600;
}

.card-lbl.rarity-uncommon {
  color: #cb8470;
}

.card-lbl.rarity-rare {
  color: #5996f7;
}

.card-lbl.rarity-unique {
  color: #d05fff;
}

.act-glyph {
  display: inline-flex;
  align-items: center;
  color: var(--dui-accent);
  flex: none;
}

.card-sub {
  flex: none;
  font-size: 11.5px;
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.card-roll-ico {
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.card-roll-ico:hover {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.toggle-sw {
  width: 28px;
  height: 15px;
  padding: 0;
  cursor: pointer;
  border-radius: 999px;
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
  position: relative;
  flex: none;
}

.toggle-sw::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--dui-text-muted);
  transition: transform 120ms ease, background 120ms ease;
}

.toggle-sw.on {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.toggle-sw.on::after {
  transform: translateX(13px);
  background: var(--dui-accent);
}

/* Variant Chips (MAP sapphire blue, Damage crimson, Crit, Sub-action chips!) */
.chip-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.chip-row.indent {
  padding-left: 30px;
}

.v-chip {
  height: 22px;
  padding: 0 7px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  white-space: nowrap;
}

.v-chip:hover:not(:disabled),
.v-chip.active {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.v-chip.active {
  background: var(--dui-accent-soft);
}

.v-chip:disabled,
.cnt-btn:disabled,
.ctl-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.row-lbl {
  min-width: 52px;
  font-size: 11px;
  color: var(--dui-text-muted);
}

/* Selects, counters and icon controls of a card */
.ctl-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.ctl-select {
  height: 22px;
  max-width: 150px;
  padding: 0 4px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text);
  font-size: 11px;
}

.ctl-icons {
  margin-left: auto;
  display: inline-flex;
  flex-wrap: wrap;
  gap: 3px;
}

.ctl-btn {
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.ctl-btn:hover:not(:disabled),
.ctl-btn.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.ctl-btn.danger:hover:not(:disabled),
.ctl-btn.armed {
  border-color: var(--dui-danger);
  background: transparent;
  color: var(--dui-danger);
}

/* Exact pf2e-hud attack blue & damage crimson chips! */
.v-chip.tone-attack {
  background: rgba(29, 44, 134, 0.36);
  border-color: #4653a8;
  color: #dfe6ff;
}

.v-chip.tone-attack:hover {
  background: rgba(45, 66, 178, 0.56);
  border-color: #7c8bff;
  color: #ffffff;
}

.v-chip.tone-damage,
.v-chip.tone-crit {
  background: rgba(122, 18, 18, 0.42);
  border-color: #8c3838;
  color: #ffdcd6;
}

.v-chip.tone-damage:hover,
.v-chip.tone-crit:hover {
  background: rgba(160, 26, 26, 0.62);
  border-color: #e5806f;
  color: #ffffff;
}

.v-chip.tone-accent {
  background: var(--dui-accent-soft);
  border-color: var(--dui-border-brass);
  color: var(--dui-accent);
}

.v-chip.tone-trait {
  height: 18px;
  padding: 0 5px;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  cursor: default;
}
</style>
