<script setup lang="ts">
import { computed } from 'vue';
import type { EncounterMetrics } from '@delve/sdk';
import type { CombatDocument } from '@delve/shared';
import {
  DuiButton,
  DuiEmptyState,
  DuiIcon,
  DuiIconButton,
  openContextMenu,
  openMenuAt,
  useI18n,
  vTooltip,
  type MenuEntry,
} from '@delve/ui';
import type { CombatRow } from '../../state/combatRows';
import type { SidebarCombatAction } from './combatActions';
import { useCombatantDrag } from './combatantDrag';
import { combatantMenu } from './combatantMenu';

/** The combat tracker of the sidebar (Foundry `CombatTracker` with what PF2e adds to it). */
const props = defineProps<{
  combats: readonly CombatDocument[];
  activeCombat: CombatDocument | null;
  rows: readonly CombatRow[];
  isGm: boolean;
  mayPing: boolean;
  /** Threat and award, for the GM. */
  metrics?: EncounterMetrics | null;
}>();

const emit = defineEmits<{ action: [action: SidebarCombatAction] }>();

const { t } = useI18n();
const act = (action: SidebarCombatAction): void => emit('action', action);

const title = computed(() => {
  if (!props.activeCombat) return t('docs.combat.empty');
  return props.activeCombat.started
    ? t('docs.combat.roundLabel', { round: props.activeCombat.round })
    : t('docs.combat.notStarted');
});

/** The player whose creature acts now may end its turn. */
const ownTurn = computed(() => !props.isGm && props.rows.find((row) => row.active && row.own));

const isVideo = (src: string): boolean => /\.(webm|mp4|m4v)(\?|$)/i.test(src);

function openEncounterMenu(ev: MouseEvent): void {
  const combat = props.activeCombat;
  if (!combat) return;
  const entries: MenuEntry[] = [
    {
      id: 'reset',
      label: t('docs.combat.resetInitiative'),
      icon: 'undo-2',
      onSelect: () => act({ type: 'reset' }),
    },
    {
      id: 'movement',
      label: t('docs.combat.clearMovement'),
      icon: 'footprints',
      onSelect: () => act({ type: 'clear-movement' }),
    },
    combat.sceneId
      ? {
          id: 'unlink',
          label: t('docs.combat.unlink'),
          icon: 'unlink',
          onSelect: () => act({ type: 'link', linked: false }),
        }
      : {
          id: 'link',
          label: t('docs.combat.link'),
          icon: 'link',
          onSelect: () => act({ type: 'link', linked: true }),
        },
    { separator: true },
    {
      id: 'end',
      label: t('docs.combat.endCombat'),
      icon: 'trash-2',
      danger: true,
      onSelect: () => act({ type: 'end' }),
    },
  ];
  openMenuAt(ev.currentTarget as HTMLElement, entries, 'bottom-end');
}

function openRowMenu(ev: MouseEvent, row: CombatRow, index: number): void {
  const entries = combatantMenu(row, index, props.rows, props.isGm, t, act);
  if (entries.length === 0) return;
  ev.preventDefault();
  openContextMenu(ev, entries);
}

const roll = (ev: MouseEvent, target: 'all' | 'npcs' | { id: string }): void =>
  act({ type: 'roll', target, secret: ev.ctrlKey || ev.metaKey });

function commitInitiative(ev: Event, row: CombatRow): void {
  const input = ev.target as HTMLInputElement;
  const text = input.value;
  input.value = String(row.initiative ?? '');
  if (text !== input.value) act({ type: 'initiative', id: row.id, text });
}

const { draggedId, dropAt, onDragStart, onDragOver, onDrop, onDragEnd } = useCombatantDrag(
  () => props.rows,
  () => props.isGm,
  act,
);
</script>

<template>
  <section class="combat-tab" data-testid="combat-tracker">
    <header class="head">
      <nav v-if="isGm" class="encounters" :aria-label="t('docs.combat.encounters')">
        <DuiIconButton
          icon="plus"
          size="sm"
          :label="t('docs.combat.create')"
          data-testid="combat-create"
          @click="act({ type: 'create' })"
        />
        <div class="tabs">
          <template v-if="combats.length > 1">
            <button
              v-for="(combat, index) in combats"
              :key="combat.id"
              type="button"
              class="tab"
              :class="{ active: combat.id === activeCombat?.id }"
              :aria-pressed="combat.id === activeCombat?.id"
              :aria-label="t('docs.combat.encounterNumber', { number: index + 1 })"
              @click="act({ type: 'select', id: combat.id })"
            >
              {{ index + 1 }}
            </button>
          </template>
        </div>
        <DuiIconButton
          icon="settings"
          size="sm"
          :label="t('docs.combat.settings')"
          data-testid="combat-settings"
          @click="act({ type: 'settings' })"
        />
      </nav>
      <div v-if="metrics" class="metrics" data-testid="combat-metrics">
        <span v-tooltip="metrics.threat.tooltip">
          {{ metrics.threat.label }}:
          <strong :style="{ color: metrics.threat.color }">{{ metrics.threat.value }}</strong>
        </span>
        <span v-tooltip="metrics.award.tooltip">
          {{ metrics.award.label }}: <strong>{{ metrics.award.value }}</strong>
        </span>
      </div>

      <div class="encounter">
        <div class="side">
          <template v-if="isGm && activeCombat">
            <DuiIconButton
              icon="users"
              size="sm"
              :label="t('docs.combat.rollAll')"
              data-testid="combat-roll-all"
              @click="roll($event, 'all')"
            />
            <DuiIconButton
              icon="user-cog"
              size="sm"
              :label="t('docs.combat.rollNpc')"
              data-testid="combat-roll-npcs"
              @click="roll($event, 'npcs')"
            />
          </template>
        </div>
        <strong class="title" data-testid="combat-title">
          {{ title }}
          <DuiIcon
            v-if="activeCombat?.sceneId"
            v-tooltip="t('docs.combat.linked')"
            name="link"
            :size="12"
          />
        </strong>
        <div class="side end">
          <DuiIconButton
            v-if="isGm && activeCombat"
            icon="ellipsis-vertical"
            size="sm"
            :label="t('docs.combat.menu')"
            data-testid="combat-menu"
            @click="openEncounterMenu"
          />
        </div>
      </div>
    </header>

    <DuiEmptyState
      v-if="rows.length === 0"
      class="empty"
      icon="swords"
      :title="t(activeCombat ? 'docs.combat.nobody' : 'docs.combat.empty')"
      :description="isGm ? t('docs.combat.emptyHint') : undefined"
    />

    <ol v-else class="rows" @drop.prevent.stop="onDrop" @dragover="draggedId && $event.preventDefault()">
      <li
        v-for="(row, index) in rows"
        :key="row.id"
        class="row"
        :class="{
          active: row.active,
          defeated: row.defeated,
          'is-hidden': row.hidden,
          hovered: row.hovered,
          dragged: draggedId === row.id,
          'drop-before': dropAt === index,
          'drop-after': dropAt === rows.length && index === rows.length - 1,
          movable: isGm,
        }"
        :style="{ '--relation': row.color }"
        :draggable="isGm"
        :aria-current="row.active ? 'true' : undefined"
        :data-combatant="row.id"
        @dragstart="onDragStart($event, row)"
        @dragover="onDragOver($event, index)"
        @dragend="onDragEnd"
        @mouseenter="act({ type: 'hover', id: row.id })"
        @mouseleave="act({ type: 'hover', id: null })"
        @contextmenu="openRowMenu($event, row, index)"
      >
        <button
          type="button"
          class="portrait"
          :aria-label="t('docs.combat.showToken', { name: row.name || t('docs.combat.unknown') })"
          @click="act({ type: 'token', id: row.id })"
          @dblclick="act({ type: 'sheet', id: row.id })"
        >
          <video v-if="isVideo(row.img)" :src="row.img" muted preload="metadata" />
          <img v-else-if="row.img" :src="row.img" alt="" loading="lazy" draggable="false" />
          <DuiIcon v-else name="user" :size="18" />
        </button>

        <div class="body">
          <div class="name-line">
            <!-- The portrait button does the same for the keyboard -->
            <strong
              class="name"
              :class="{ unread: row.nameShown === false }"
              @click="act({ type: 'token', id: row.id })"
              @dblclick="act({ type: 'sheet', id: row.id })"
              >{{ row.name }}</strong
            >
            <DuiIcon
              v-if="row.delayed"
              v-tooltip="t('docs.combat.delayedTag')"
              name="hourglass"
              :size="12"
              class="delayed"
            />
            <span
              v-if="row.targetedBy.length > 0"
              v-tooltip="
                t('docs.combat.targetedBy', { list: row.targetedBy.map((u) => u.name).join(', ') })
              "
              class="targeting"
            >
              <DuiIcon
                v-for="user in row.targetedBy"
                :key="user.name"
                name="crosshair"
                :size="12"
                :style="{ color: user.color }"
              />
            </span>
          </div>
          <div class="controls">
            <button
              v-if="isGm"
              v-tooltip="t('docs.combat.toggleHidden')"
              type="button"
              class="control"
              :class="{ on: row.hidden }"
              :aria-pressed="row.hidden"
              :aria-label="t('docs.combat.toggleHidden')"
              data-control="hidden"
              @click="act({ type: 'toggle', id: row.id, what: 'hidden' })"
            >
              <DuiIcon name="eye-off" :size="13" />
            </button>
            <button
              v-if="row.nameShown !== null"
              v-tooltip="t(row.nameShown ? 'docs.combat.hideName' : 'docs.combat.revealName')"
              type="button"
              class="control"
              :class="{ on: row.nameShown }"
              :aria-pressed="row.nameShown"
              :aria-label="t(row.nameShown ? 'docs.combat.hideName' : 'docs.combat.revealName')"
              data-testid="toggle-name"
              data-control="name"
              @click="act({ type: 'toggle', id: row.id, what: 'name' })"
            >
              <DuiIcon name="signature" :size="13" />
            </button>
            <button
              v-if="isGm"
              v-tooltip="t('docs.combat.toggleDefeated')"
              type="button"
              class="control"
              :class="{ on: row.defeated }"
              :aria-pressed="row.defeated"
              :aria-label="t('docs.combat.toggleDefeated')"
              data-control="defeated"
              @click="act({ type: 'toggle', id: row.id, what: 'defeated' })"
            >
              <DuiIcon name="skull" :size="13" />
            </button>
            <template v-if="row.onScene">
              <button
                v-tooltip="t('docs.combat.toggleTarget')"
                type="button"
                class="control"
                :class="{ on: row.targeted }"
                :aria-pressed="row.targeted"
                :aria-label="t('docs.combat.toggleTarget')"
                data-control="target"
                @click="act({ type: 'target', id: row.id, add: $event.shiftKey })"
              >
                <DuiIcon name="crosshair" :size="13" />
              </button>
              <button
                v-if="mayPing"
                v-tooltip="t('docs.combat.ping')"
                type="button"
                class="control"
                :aria-label="t('docs.combat.ping')"
                data-control="ping"
                @click="act({ type: 'ping', id: row.id })"
              >
                <DuiIcon name="radio" :size="13" />
              </button>
              <button
                v-if="!isGm"
                v-tooltip="t('docs.combat.pan')"
                type="button"
                class="control"
                :aria-label="t('docs.combat.pan')"
                data-control="pan"
                @click="act({ type: 'pan', id: row.id })"
              >
                <DuiIcon name="map-pin" :size="13" />
              </button>
            </template>
            <span
              v-if="row.effects.length > 0"
              v-tooltip="
                row.effects.map((e) => (e.value ? `${e.name} ${e.value}` : e.name)).join(', ')
              "
              class="effects"
            >
              <img
                v-for="effect in row.effects"
                :key="effect.key"
                :src="effect.img"
                :alt="effect.name"
                draggable="false"
              />
            </span>
          </div>
        </div>

        <span v-if="row.resource !== null" class="resource">{{ row.resource }}</span>

        <div class="initiative">
          <input
            v-if="isGm && row.initiative !== null"
            type="text"
            inputmode="numeric"
            :value="row.initiative"
            :aria-label="t('docs.combat.initiativeOf', { name: row.name })"
            data-testid="initiative-input"
            @focus="($event.target as HTMLInputElement).select()"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
            @change="commitInitiative($event, row)"
          />
          <span v-else-if="row.initiative !== null">{{ row.initiative }}</span>
          <DuiIconButton
            v-else-if="row.own"
            icon="dices"
            size="sm"
            :label="t('docs.combat.rollOne')"
            data-testid="roll-initiative"
            @click="roll($event, { id: row.id })"
          />
        </div>
      </li>
    </ol>

    <footer v-if="activeCombat && (isGm || ownTurn)" class="foot">
      <DuiButton
        v-if="isGm && !activeCombat.started"
        class="wide"
        variant="primary"
        icon="swords"
        size="sm"
        :disabled="rows.length === 0"
        data-testid="combat-start"
        @click="act({ type: 'turn', move: 'start' })"
      >
        {{ t('docs.combat.start') }}
      </DuiButton>
      <template v-else-if="isGm">
        <DuiIconButton
          icon="chevrons-left"
          size="sm"
          :label="t('docs.combat.prevRound')"
          @click="act({ type: 'turn', move: 'previousRound' })"
        />
        <DuiIconButton
          icon="arrow-left"
          size="sm"
          :label="t('docs.combat.prevTurn')"
          @click="act({ type: 'turn', move: 'previousTurn' })"
        />
        <DuiButton
          class="wide"
          variant="secondary"
          size="sm"
          data-testid="combat-end"
          @click="act({ type: 'end' })"
        >
          {{ t('docs.combat.endCombat') }}
        </DuiButton>
        <DuiIconButton
          icon="arrow-right"
          size="sm"
          :label="t('docs.combat.nextTurn')"
          data-testid="combat-next-turn"
          @click="act({ type: 'turn', move: 'nextTurn' })"
        />
        <DuiIconButton
          icon="chevrons-right"
          size="sm"
          :label="t('docs.combat.nextRound')"
          @click="act({ type: 'turn', move: 'nextRound' })"
        />
      </template>
      <template v-else-if="ownTurn">
        <DuiIconButton
          icon="arrow-left"
          size="sm"
          :label="t('docs.combat.prevTurn')"
          @click="act({ type: 'act', id: ownTurn.id, act: 'previousTurn' })"
        />
        <DuiButton
          class="wide"
          variant="primary"
          size="sm"
          data-testid="combat-end-turn"
          @click="act({ type: 'act', id: ownTurn.id, act: 'endTurn' })"
        >
          {{ t('docs.combat.endTurn') }}
        </DuiButton>
        <DuiIconButton
          icon="arrow-right"
          size="sm"
          :label="t('docs.combat.nextTurn')"
          @click="act({ type: 'act', id: ownTurn.id, act: 'endTurn' })"
        />
      </template>
    </footer>
  </section>
</template>

<style scoped>
.combat-tab {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.head {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--dui-border);
}

.encounters,
.encounter {
  display: flex;
  align-items: center;
  gap: 4px;
}

.metrics {
  display: flex;
  justify-content: space-around;
  gap: 8px;
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-sm);
}

.tabs {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  justify-content: center;
  gap: 4px;
}

.tab {
  min-width: 26px;
  height: 24px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text-secondary);
  font: inherit;
  font-size: var(--dui-text-sm);
  cursor: pointer;
}

.tab.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.side {
  display: flex;
  flex: 0 0 60px;
}

.side.end {
  justify-content: flex-end;
}

.title {
  display: inline-flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-family: var(--dui-font-heading);
  font-size: 1.25rem;
}

.empty {
  flex: 1 1 auto;
}

.rows {
  flex: 1 1 auto;
  min-height: 0;
  margin: 0;
  padding: 4px 0;
  overflow-y: auto;
  list-style: none;
}

.row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border: 1px solid transparent;
  border-bottom-color: var(--dui-border);
}

.row.movable {
  cursor: grab;
}

.row.hovered,
.row:hover {
  background: var(--dui-hover);
}

.row.active {
  border-color: var(--relation);
  background: color-mix(in srgb, var(--relation) 12%, transparent);
}

.row.is-hidden .portrait,
.row.is-hidden .name {
  opacity: 0.55;
}

.row.defeated .portrait {
  filter: grayscale(1);
}

.row.defeated .name {
  color: var(--dui-text-muted);
  text-decoration: line-through;
}

.row.dragged {
  opacity: 0.4;
}

.row.drop-before::before,
.row.drop-after::after {
  position: absolute;
  right: 0;
  left: 0;
  height: 2px;
  background: var(--dui-accent);
  content: '';
}

.row.drop-before::before {
  top: -1px;
}

.row.drop-after::after {
  bottom: -1px;
}

.portrait {
  display: grid;
  flex: 0 0 36px;
  place-items: center;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text-muted);
  cursor: pointer;
}

.portrait img,
.portrait video {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.name-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-height: 18px;
}

.name {
  overflow: hidden;
  font-size: var(--dui-text-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.name.unread {
  color: var(--dui-text-muted);
}

.delayed {
  flex: none;
  color: var(--dui-accent);
}

.targeting {
  display: inline-flex;
  flex: none;
}

.controls {
  display: flex;
  align-items: center;
  gap: 1px;
  min-height: 20px;
}

.control {
  display: grid;
  flex: 0 0 20px;
  place-items: center;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text-muted);
  cursor: pointer;
}

.control:hover {
  color: var(--dui-text);
}

.control.on {
  color: var(--dui-accent);
}

.effects {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 2px;
  height: 18px;
  overflow: hidden;
}

.effects img {
  width: 16px;
  height: 16px;
  object-fit: contain;
}

.resource {
  flex: none;
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-sm);
  font-variant-numeric: tabular-nums;
}

.initiative {
  display: grid;
  flex: 0 0 34px;
  place-items: center;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.initiative input {
  width: 34px;
  height: 26px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text);
  font: inherit;
  text-align: center;
}

.initiative input:hover,
.initiative input:focus {
  border-color: var(--dui-border-strong);
  background: var(--dui-bg);
}

.foot {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
  border-top: 1px solid var(--dui-border);
}

.wide {
  flex: 1 1 auto;
}
</style>
