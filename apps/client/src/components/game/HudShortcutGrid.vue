<script setup lang="ts">
import { computed, ref } from 'vue';
import { DuiIcon, useI18n } from '@delve/ui';
import { hudDragPayload, readDragPayload, writeDragPayload } from '../../state/dragDrop';
import type { HudShortcutRun, HudShortcutUse, HudShortcutView } from '../../state/hudShortcuts';
import HudRadialMenu from './HudRadialMenu.vue';

/** Two rows of live shortcuts with the radial menu (`pf2e-hud` `persistent/shortcuts.ts`). */
const props = defineProps<{
  /** One entry per slot, `null` = empty. */
  slots: readonly (HudShortcutView | null)[];
  /** Locked together with the hotbar: slots work, but cannot be changed. */
  locked: boolean;
  /** Whose shortcuts these are, for slots of the hotbar. */
  actorId?: string;
  tokenId?: string;
}>();

const emit = defineEmits<{
  run: [run: HudShortcutRun];
  popup: [view: HudShortcutView];
  assign: [slot: number, ev: DragEvent];
  swap: [from: number, to: number];
  /** A shortcut is being dragged: the bin is shown. */
  dragging: [active: boolean];
  refused: [reason: 'locked'];
}>();

const { t } = useI18n();
const root = ref<HTMLElement | null>(null);
const dragOver = ref<number | null>(null);

const radial = ref<InstanceType<typeof HudRadialMenu> | null>(null);

const slotElement = (slot: number): HTMLElement | null =>
  root.value?.querySelector<HTMLElement>(`[data-shortcut-slot="${slot}"]`) ?? null;

function perform(slot: number, use: HudShortcutUse | null): void {
  if (!use) return;
  hovered.value = null;
  if (use.type === 'radial') void radial.value?.open(slotElement(slot), use.sections);
  else emit('run', use);
}

// --- Clicks ------------------------------------------------------------------------------------------
function onContext(view: HudShortcutView, ev: MouseEvent): void {
  if (ev.ctrlKey || !view.alt) {
    if (!view.inactive) {
      hovered.value = null;
      emit('popup', view);
    }
    return;
  }
  perform(view.slot, view.alt);
}

// --- Drag and drop -----------------------------------------------------------------------------------
function onDragStart(view: HudShortcutView, ev: DragEvent): void {
  if (props.locked) {
    ev.preventDefault();
    emit('refused', 'locked');
    return;
  }
  hovered.value = null;
  const { source } = view;
  writeDragPayload(
    ev,
    source.type === 'macro'
      ? { kind: 'Macro', id: source.ref, name: view.title, img: view.img, fromShortcut: view.slot }
      : {
          ...hudDragPayload(source, props, view.item),
          name: view.title,
          img: view.img,
          fromShortcut: view.slot,
        },
  );
  emit('dragging', true);
}

function onDrop(slot: number, ev: DragEvent): void {
  dragOver.value = null;
  if (props.locked) {
    emit('refused', 'locked');
    return;
  }
  const from = readDragPayload(ev)?.fromShortcut;
  if (typeof from === 'number') emit('swap', from, slot);
  else emit('assign', slot, ev);
}

// --- Tooltip -----------------------------------------------------------------------------------------
const hovered = ref<number | null>(null);
const tip = computed(() => (hovered.value === null ? null : (props.slots[hovered.value] ?? null)));
const columns = computed(() => Math.ceil(props.slots.length / 2));

const TYPE_ICONS: Readonly<Record<string, string>> = {
  strike: 'swords',
  spell: 'wand-sparkles',
  skill: 'hand',
  save: 'shield',
  feat: 'sparkles',
  item: 'backpack',
  toggle: 'settings',
  macro: 'terminal',
};
const iconOf = (view: HudShortcutView): string =>
  TYPE_ICONS[view.source.type === 'macro' ? 'macro' : (view.item?.kind ?? '')] ?? 'play';

const usesText = (view: HudShortcutView): string =>
  view.uses?.max !== undefined ? `${view.uses.value} / ${view.uses.max}` : `${view.uses?.value ?? ''}`;

const subtitleOf = (view: HudShortcutView): string => {
  const parts = [view.subtitle ?? view.item?.subtitle];
  if (view.checked !== null) {
    parts.push(t(view.checked ? 'game.hudShortcuts.enabled' : 'game.hudShortcuts.disabled'));
  }
  return parts.filter(Boolean).join(' · ');
};
</script>

<template>
  <div
    ref="root"
    class="shortcut-grid"
    :style="{ '--sc-columns': columns }"
    data-testid="persistent-hud-shortcuts"
  >
    <template v-for="(view, slot) in slots" :key="slot">
      <button
        v-if="view"
        type="button"
        class="sc-tile filled"
        :class="{ inactive: view.inactive, greyed: !view.use, 'drag-over': dragOver === slot }"
        :data-shortcut-slot="slot"
        :data-shortcut-ref="view.source.ref"
        :aria-label="view.title"
        :aria-disabled="!view.use"
        :aria-pressed="view.checked ?? undefined"
        draggable="true"
        @click="perform(slot, view.use)"
        @contextmenu.prevent.stop="onContext(view, $event)"
        @pointerenter="hovered = slot"
        @pointerleave="hovered = null"
        @dragstart="onDragStart(view, $event)"
        @dragend="emit('dragging', false)"
        @dragover.prevent="dragOver = slot"
        @dragleave="dragOver = null"
        @drop.prevent.stop="onDrop(slot, $event)"
      >
        <img v-if="view.img" :src="view.img" alt="" class="sc-img" draggable="false" />
        <DuiIcon v-else :name="iconOf(view)" :size="18" class="sc-ico" />
        <template v-if="!view.inactive">
          <span v-if="view.item?.actionGlyph && view.item.actionGlyph !== 'P'" class="sc-cost">
            {{ view.item.actionGlyph }}
          </span>
          <span v-if="view.corner" class="sc-corner" :class="view.corner.kind">
            {{ view.corner.value }}
          </span>
          <DuiIcon v-if="view.img" :name="iconOf(view)" :size="11" class="sc-kind" />
          <DuiIcon
            v-if="view.checked !== null"
            :name="view.checked ? 'circle-check' : 'circle'"
            :size="13"
            class="sc-check"
          />
          <span v-else-if="view.uses" class="sc-uses">{{ view.uses.value }}</span>
        </template>
      </button>
      <div
        v-else
        class="sc-tile"
        :class="{ 'drag-over': dragOver === slot }"
        :data-shortcut-slot="slot"
        @dragover.prevent="dragOver = slot"
        @dragleave="dragOver = null"
        @drop.prevent.stop="onDrop(slot, $event)"
      />
    </template>

    <div v-if="tip" class="sc-tip" role="tooltip" data-testid="shortcut-tooltip">
      <strong>{{ tip.title }}</strong>
      <span v-if="tip.uses" class="tip-uses">{{ usesText(tip) }}</span>
      <span v-if="subtitleOf(tip)" class="tip-sub">{{ subtitleOf(tip) }}</span>
      <span v-if="tip.reason" class="tip-reason">{{ t(`game.hudShortcuts.reason.${tip.reason}`) }}</span>
      <template v-if="!tip.inactive">
        <span v-if="tip.altKind" class="tip-hint">{{ t(`game.hudShortcuts.alt.${tip.altKind}`) }}</span>
        <span class="tip-hint">
          {{ t(tip.altKind ? 'game.hudShortcuts.popupCtrl' : 'game.hudShortcuts.popupClick') }}
        </span>
      </template>
    </div>

    <HudRadialMenu ref="radial" @run="(run) => emit('run', run)" />
  </div>
</template>

<style scoped>
.shortcut-grid {
  position: relative;
  grid-column: 6;
  grid-row: 2;
  display: grid;
  grid-auto-flow: column;
  grid-template-columns: repeat(var(--sc-columns), var(--tile-size));
  grid-template-rows: repeat(2, var(--tile-size));
  gap: 4px;
}

.sc-tile {
  position: relative;
  pointer-events: auto;
  width: var(--tile-size);
  height: var(--tile-size);
  padding: 0;
  border: 1px dashed var(--dui-border);
  border-radius: 4px;
  background: rgba(16, 17, 21, 0.72);
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.sc-tile.filled {
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-panel);
  color: var(--dui-text);
  cursor: pointer;
}

.sc-tile.filled:hover,
.sc-tile.filled:focus-visible {
  border-color: var(--dui-accent);
}

.sc-tile:hover .sc-img {
  filter: brightness(1.3);
}

.sc-tile.greyed .sc-img,
.sc-tile.inactive .sc-img {
  filter: grayscale(1) contrast(0.7);
}

.sc-tile.greyed,
.sc-tile.inactive {
  cursor: default;
}

.sc-tile.drag-over {
  border-color: var(--dui-success);
  box-shadow: 0 0 0 1px var(--dui-success);
}

.sc-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 3px;
}

.sc-ico {
  color: var(--dui-accent);
}

.sc-cost,
.sc-corner,
.sc-uses,
.sc-kind,
.sc-check {
  position: absolute;
  pointer-events: none;
  border-radius: 3px;
  background: rgba(12, 12, 16, 0.84);
  color: #f4eee0;
}

.sc-cost,
.sc-corner,
.sc-uses {
  padding: 0 3px;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.25;
}

.sc-cost {
  top: 0;
  left: 0;
  color: var(--dui-accent);
}

.sc-corner {
  top: 0;
  right: 0;
}

.sc-uses,
.sc-check {
  right: 0;
  bottom: 0;
}

.sc-kind {
  left: 0;
  bottom: 0;
  padding: 1px;
}

.sc-tip {
  position: absolute;
  left: 0;
  bottom: calc(100% + 44px);
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 200px;
  max-width: 320px;
  padding: 6px 10px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  box-shadow: var(--dui-shadow-2);
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
  pointer-events: none;
}

.sc-tip strong {
  font-size: var(--dui-text-sm);
}

.tip-uses {
  color: var(--dui-accent);
  font-weight: 700;
}

.tip-reason {
  color: var(--dui-danger);
}

.tip-hint,
.tip-sub {
  color: var(--dui-text-muted);
}

</style>
