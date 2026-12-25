<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { EncounterMetrics } from '@delve/sdk';
import type { CombatDocument } from '@delve/shared';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import { panelRows, type CombatRow } from '../../state/combatRows';
import type { SidebarCombatAction } from '../sidebar/combatActions';
import { combatantMenu } from '../sidebar/combatantMenu';
import { useCombatantDrag } from '../sidebar/combatantDrag';

/** The combat panel over the map (`pf2e-hud` `TrackerPF2eHUD`). */
const props = defineProps<{
  combat: CombatDocument;
  rows: readonly CombatRow[];
  isGm: boolean;
  mayPing: boolean;
  /** Only whose turn it is and who comes next. */
  collapsed: boolean;
  /** Pictures as large as on the tokens. */
  scaled: boolean;
  /** The second set of buttons, while its key is held. */
  alternate: boolean;
  defeatedImg: string;
  metrics?: EncounterMetrics | null;
}>();

const emit = defineEmits<{
  action: [action: SidebarCombatAction];
  'toggle-collapsed': [];
  height: [px: number];
}>();

const { t } = useI18n();
const act = (action: SidebarCombatAction): void => emit('action', action);

const canRoll = computed(() => props.rows.some((row) => row.own && row.initiative === null));
const canRollNpcs = computed(() =>
  props.rows.some((row) => row.own && row.initiative === null && !row.ofPlayer),
);
const ownTurn = computed(() => props.rows.find((row) => row.active && row.own));
const shown = computed(() => panelRows(props.rows, props.collapsed, props.isGm));
/** Somebody the players do not see has the turn. */
const secret = computed(
  () => props.collapsed && !props.isGm && props.combat.started && !props.rows.some((r) => r.active),
);

const metricsText = computed(() => {
  if (!props.metrics) return '';
  const { threat, award } = props.metrics;
  return [
    `${threat.label}: ${threat.value}`,
    `${award.label}: ${award.value} *`,
    threat.tooltip,
    `* ${award.tooltip}`,
  ].join('\n');
});

const isVideo = (src: string): boolean => /\.(webm|mp4|m4v)(\?|$)/i.test(src);

/** A large picture fades out at its rim instead of being cut (`getTextureMask`). */
function pictureStyle({ scale }: CombatRow): Record<string, string> {
  if (!props.scaled) return {};
  const largest = Math.max(scale.x, scale.y);
  const style = { transform: `scale(${scale.x}, ${scale.y})` };
  if (largest < 1.2) return style;
  const stop = (edge: number): number => 100 - Math.floor(((largest - edge) / largest) * 100);
  return {
    ...style,
    maskImage: `radial-gradient(circle at center, black ${stop(0.7)}%, rgba(0, 0, 0, 0.2) ${stop(0.8)}%)`,
  };
}

function healthText({ health }: CombatRow): string {
  if (!health) return '';
  if (health.value === null) return health.status;
  const { hp, max, temp } = health;
  return [
    ...(temp > 0 ? [t('docs.combat.panel.temp', { value: temp })] : []),
    t('docs.combat.panel.health', { value: hp, max }),
  ].join('\n');
}

const menuOf = (row: CombatRow) =>
  combatantMenu(row, props.rows.indexOf(row), props.rows, props.isGm, t, act).flatMap((entry) =>
    'id' in entry && !entry.disabled ? [entry] : [],
  );

const roll = (ev: MouseEvent, target: 'all' | 'npcs' | { id: string }): void =>
  act({ type: 'roll', target, secret: ev.ctrlKey || ev.metaKey });

const { draggedId, dropAt, onDragStart, onDragOver, onDrop, onDragEnd } = useCombatantDrag(
  () => props.rows,
  () => props.isGm && !props.collapsed,
  (action) => {
    keepScroll = true;
    act(action);
  },
);

// The one whose turn it is stays in sight, unless the order was changed by hand
const root = ref<HTMLElement | null>(null);
const list = ref<HTMLElement | null>(null);
let keepScroll = false;

async function showCurrent(): Promise<void> {
  await nextTick();
  const row = list.value?.querySelector<HTMLElement>('.combatant.active');
  if (keepScroll || !list.value || !row) {
    keepScroll = false;
    return;
  }
  list.value.scrollTop = row.offsetTop - list.value.clientHeight / 2;
}
watch(
  () => [props.rows.map((row) => `${row.id}:${row.active}`).join(), props.collapsed],
  showCurrent,
  { flush: 'post' },
);

let observer: ResizeObserver | null = null;
onMounted(() => {
  void showCurrent();
  if (typeof ResizeObserver === 'undefined' || !root.value) return;
  observer = new ResizeObserver(() => emit('height', root.value?.offsetHeight ?? 0));
  observer.observe(root.value);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  emit('height', 0);
});
</script>

<template>
  <section
    ref="root"
    class="combat-panel"
    :class="{ collapsed, alternate }"
    :aria-label="t('docs.combat.panel.label')"
    data-testid="combat-panel"
  >
    <header v-if="isGm">
      <template v-if="combat.started">
        <button
          v-tooltip="t('docs.combat.prevRound')"
          type="button"
          class="tool"
          :aria-label="t('docs.combat.prevRound')"
          @click="act({ type: 'turn', move: 'previousRound' })"
        >
          <DuiIcon name="chevrons-left" :size="14" />
        </button>
        <button
          v-tooltip="t('docs.combat.prevTurn')"
          type="button"
          class="tool"
          :aria-label="t('docs.combat.prevTurn')"
          @click="act({ type: 'turn', move: 'previousTurn' })"
        >
          <DuiIcon name="arrow-left" :size="14" />
        </button>
        <button type="button" class="tool word" data-testid="panel-end" @click="act({ type: 'end' })">
          {{ t('docs.combat.endCombat') }}
        </button>
        <button
          v-tooltip="t('docs.combat.nextTurn')"
          type="button"
          class="tool"
          :aria-label="t('docs.combat.nextTurn')"
          data-testid="panel-next-turn"
          @click="act({ type: 'turn', move: 'nextTurn' })"
        >
          <DuiIcon name="arrow-right" :size="14" />
        </button>
        <button
          v-tooltip="t('docs.combat.nextRound')"
          type="button"
          class="tool"
          :aria-label="t('docs.combat.nextRound')"
          @click="act({ type: 'turn', move: 'nextRound' })"
        >
          <DuiIcon name="chevrons-right" :size="14" />
        </button>
      </template>
      <button
        v-else
        type="button"
        class="tool word"
        data-testid="panel-start"
        @click="act({ type: 'turn', move: 'start' })"
      >
        {{ t('docs.combat.start') }}
      </button>
    </header>

    <ol
      ref="list"
      class="combatants"
      @drop.prevent.stop="onDrop"
      @dragover="draggedId && $event.preventDefault()"
    >
      <li v-if="secret" class="notice" data-testid="panel-secret">
        {{ t('docs.combat.panel.secret') }}
      </li>
      <li
        v-for="(row, index) in shown"
        :key="row.id"
        class="combatant"
        :class="{
          active: row.active,
          defeated: row.defeated,
          'is-hidden': row.hidden,
          hovered: row.hovered,
          dragged: draggedId === row.id,
          'drop-before': dropAt === index,
          'drop-after': dropAt === shown.length && index === shown.length - 1,
        }"
        :style="{ '--relation': row.color }"
        :draggable="isGm && !collapsed"
        :aria-current="row.active ? 'true' : undefined"
        :data-combatant="row.id"
        @dragstart="onDragStart($event, row)"
        @dragover="onDragOver($event, index)"
        @dragend="onDragEnd"
        @mouseenter="act({ type: 'hover', id: row.id })"
        @mouseleave="act({ type: 'hover', id: null })"
      >
        <div class="avatar">
          <video v-if="isVideo(row.img)" :src="row.img" :style="pictureStyle(row)" muted preload="metadata" />
          <img v-else-if="row.img" :src="row.img" :style="pictureStyle(row)" alt="" draggable="false" />
          <DuiIcon v-else name="user" :size="22" />
          <template v-if="row.defeated">
            <img v-if="defeatedImg" class="defeated-img" :src="defeatedImg" alt="" draggable="false" />
            <DuiIcon v-else class="defeated-img" name="skull" :size="30" />
          </template>
          <button
            v-if="isGm && alternate && combat.started"
            v-tooltip="t('docs.combat.panel.forceTurn')"
            type="button"
            class="force"
            :aria-label="t('docs.combat.panel.forceTurn')"
            data-testid="panel-force-turn"
            @click="act({ type: 'turn', move: { to: row.id } })"
          >
            <DuiIcon name="log-in" :size="22" />
          </button>
          <span class="targets">
            <i
              v-for="user in row.targetedBy.filter((other) => !other.self)"
              :key="user.name"
              v-tooltip="user.name"
              :style="{ background: user.color }"
            />
          </span>
        </div>

        <div class="details">
          <button
            v-if="isGm"
            type="button"
            class="name"
            :class="{ unread: row.nameShown === false }"
            @click="act({ type: 'token', id: row.id })"
            @dblclick="act({ type: 'sheet', id: row.id })"
          >
            {{ row.name }}
          </button>
          <span v-else class="name">{{ row.name || t('docs.combat.panel.unknown') }}</span>

          <div v-if="isGm && alternate" class="controls" data-testid="panel-alternate">
            <button
              v-for="entry in menuOf(row)"
              :key="entry.id"
              v-tooltip="entry.label"
              type="button"
              class="control"
              :aria-label="entry.label"
              :data-control="entry.id"
              @click="entry.onSelect?.()"
            >
              <DuiIcon :name="entry.icon!" :size="13" />
            </button>
          </div>
          <div v-else class="controls">
            <template v-if="isGm">
              <button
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
            </template>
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
              v-if="mayPing && row.onScene"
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
              v-if="row.nameShown !== null"
              v-tooltip="t(row.nameShown ? 'docs.combat.hideName' : 'docs.combat.revealName')"
              type="button"
              class="control"
              :class="{ on: row.nameShown }"
              :aria-pressed="row.nameShown"
              :aria-label="t(row.nameShown ? 'docs.combat.hideName' : 'docs.combat.revealName')"
              data-control="name"
              @click="act({ type: 'toggle', id: row.id, what: 'name' })"
            >
              <DuiIcon name="signature" :size="13" />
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
          </div>
        </div>

        <div v-if="!alternate" class="extras">
          <template v-if="row.initiative !== null">
            <span v-tooltip="t('docs.combat.initiative')" class="entry" data-testid="panel-initiative">
              {{ Math.floor(row.initiative) }}
              <button
                v-if="isGm || row.own"
                v-tooltip="t(row.delayed ? 'docs.combat.resume' : 'docs.combat.delay')"
                type="button"
                class="mark"
                :aria-label="t(row.delayed ? 'docs.combat.resume' : 'docs.combat.delay')"
                data-testid="panel-delay"
                @click="act({ type: 'act', id: row.id, act: row.delayed ? 'join' : 'delay' })"
              >
                <DuiIcon :name="row.delayed ? 'hourglass' : 'dice-d20'" :size="13" />
              </button>
              <DuiIcon v-else :name="row.delayed ? 'hourglass' : 'dice-d20'" :size="13" />
            </span>
            <span v-if="row.health" class="group">
              <span
                v-if="row.health.stamina"
                v-tooltip="
                  t('docs.combat.panel.stamina', {
                    value: row.health.stamina.value,
                    max: row.health.stamina.max,
                  })
                "
                class="entry"
                data-testid="panel-stamina"
              >
                <b :style="{ '--hue': row.health.stamina.hue }">{{ row.health.stamina.value }}</b>
                <DuiIcon name="heart-pulse" :size="12" />
              </span>
              <span v-tooltip="healthText(row)" class="entry" data-testid="panel-health">
                <b :style="{ '--hue': row.health.hue }">{{ row.health.value ?? '???' }}</b>
                <DuiIcon name="heart" :size="12" />
              </span>
            </span>
          </template>
          <button
            v-else-if="row.own"
            v-tooltip="t('docs.combat.panel.roll')"
            type="button"
            class="roll"
            :aria-label="t('docs.combat.rollOne')"
            data-testid="panel-roll"
            @click="roll($event, { id: row.id })"
            @contextmenu.prevent="act({ type: 'roll-with', id: row.id })"
          >
            <DuiIcon name="dice-d20" :size="28" />
          </button>
          <span v-else class="roll idle"><DuiIcon name="dice-d20" :size="28" /></span>
        </div>
      </li>
      <li
        v-if="collapsed && !combat.started && shown.length === 0"
        class="notice"
        data-testid="panel-nothing"
      >
        {{ t('docs.combat.notStarted') }}
      </li>
    </ol>

    <footer>
      <button
        v-tooltip="t('docs.combat.rollAll')"
        type="button"
        class="tool"
        :disabled="!canRoll"
        :aria-label="t('docs.combat.rollAll')"
        data-testid="panel-roll-all"
        @click="roll($event, 'all')"
      >
        <DuiIcon name="users" :size="14" />
      </button>
      <template v-if="isGm">
        <button
          v-tooltip="t('docs.combat.rollNpc')"
          type="button"
          class="tool"
          :disabled="!canRollNpcs"
          :aria-label="t('docs.combat.rollNpc')"
          data-testid="panel-roll-npcs"
          @click="roll($event, 'npcs')"
        >
          <DuiIcon name="user-cog" :size="14" />
        </button>
        <button
          v-tooltip="t('docs.combat.resetInitiative')"
          type="button"
          class="tool"
          :aria-label="t('docs.combat.resetInitiative')"
          @click="act({ type: 'reset' })"
        >
          <DuiIcon name="undo-2" :size="14" />
        </button>
      </template>
      <strong class="title" data-testid="panel-title">
        {{ combat.started ? t('docs.combat.roundLabel', { round: combat.round }) : t('docs.combat.notStarted') }}
      </strong>
      <template v-if="isGm">
        <template v-if="alternate">
          <button
            v-tooltip="t(combat.sceneId ? 'docs.combat.unlink' : 'docs.combat.link')"
            type="button"
            class="tool"
            :aria-label="t(combat.sceneId ? 'docs.combat.unlink' : 'docs.combat.link')"
            data-testid="panel-link"
            @click="act({ type: 'link', linked: !combat.sceneId })"
          >
            <DuiIcon :name="combat.sceneId ? 'link' : 'unlink'" :size="14" />
          </button>
          <button
            v-tooltip="t('docs.combat.clearMovement')"
            type="button"
            class="tool"
            :aria-label="t('docs.combat.clearMovement')"
            data-testid="panel-clear-movement"
            @click="act({ type: 'clear-movement' })"
          >
            <DuiIcon name="footprints" :size="14" />
          </button>
        </template>
        <template v-else>
          <span
            v-if="metrics"
            v-tooltip="metricsText"
            class="tool metrics"
            :style="{ color: metrics.threat.color }"
            role="img"
            :aria-label="metricsText"
            data-testid="panel-metrics"
          >
            <DuiIcon name="graduation-cap" :size="14" />
          </span>
          <button
            v-tooltip="t('docs.combat.settings')"
            type="button"
            class="tool"
            :aria-label="t('docs.combat.settings')"
            @click="act({ type: 'settings' })"
          >
            <DuiIcon name="settings" :size="14" />
          </button>
        </template>
      </template>
      <button
        v-else
        v-tooltip="t('docs.combat.endTurn')"
        type="button"
        class="tool"
        :disabled="!ownTurn"
        :aria-label="t('docs.combat.endTurn')"
        data-testid="panel-end-turn"
        @click="ownTurn && act({ type: 'act', id: ownTurn.id, act: 'endTurn' })"
      >
        <DuiIcon name="hourglass" :size="14" />
      </button>
      <button
        v-tooltip="t(collapsed ? 'docs.combat.panel.expand' : 'docs.combat.panel.collapse')"
        type="button"
        class="tool"
        :aria-label="t(collapsed ? 'docs.combat.panel.expand' : 'docs.combat.panel.collapse')"
        :aria-expanded="!collapsed"
        data-testid="panel-expand"
        @click="emit('toggle-collapsed')"
      >
        <DuiIcon :name="collapsed ? 'maximize-2' : 'minimize-2'" :size="14" />
      </button>
    </footer>
  </section>
</template>

<style scoped>
.combat-panel {
  --row: 46px;

  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 21;
  display: flex;
  flex-direction: column;
  width: 17em;
  max-height: 51%;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-md);
  background: var(--dui-panel);
  box-shadow: var(--dui-shadow-2);
  font-size: 14px;
}

button {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

header,
footer {
  position: relative;
  display: flex;
  flex: none;
  align-items: center;
  gap: 1px;
  padding: 3px;
}

header {
  border-bottom: 1px solid var(--dui-border);
}

footer {
  border-top: 1px solid var(--dui-border);
}

.tool {
  display: grid;
  flex: 0 0 22px;
  place-items: center;
  height: 24px;
  border-radius: var(--dui-radius-sm);
  color: var(--dui-text-secondary);
}

.tool.word {
  flex: 1 1 auto;
  color: var(--dui-text);
  font-weight: 600;
}

button.tool:hover:not(:disabled) {
  background: var(--dui-hover);
  color: var(--dui-accent);
}

.tool:disabled {
  opacity: 0.35;
  cursor: default;
}

.title {
  flex: 1 1 auto;
  overflow: hidden;
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.combatants {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  margin: 0;
  padding: 0;
  overflow: hidden auto;
  list-style: none;
}

/* Folded or not, the buttons below do not jump from turn to turn */
.collapsed .combatants {
  height: calc(var(--row) * 2);
}

.combatant,
.notice {
  position: relative;
  display: flex;
  align-items: center;
  gap: 5px;
  height: var(--row);
  padding: 0 5px 0 3px;
  border: 1px solid transparent;
  border-bottom-color: var(--dui-border);
}

.notice {
  justify-content: center;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
  text-align: center;
}

.combatant[draggable='true'] {
  cursor: grab;
}

.combatant.hovered,
.combatant:hover {
  background: color-mix(in srgb, var(--relation) 16%, transparent);
}

.combatant.active {
  border-color: var(--relation);
  background: color-mix(in srgb, var(--relation) 12%, transparent);
}

.combatant.dragged {
  opacity: 0.4;
}

.combatant.drop-before::before,
.combatant.drop-after::after {
  position: absolute;
  right: 0;
  left: 0;
  z-index: 4;
  height: 2px;
  background: var(--dui-accent);
  content: '';
}

.combatant.drop-before::before {
  top: -1px;
}

.combatant.drop-after::after {
  bottom: -1px;
}

.avatar {
  position: relative;
  display: grid;
  flex: 0 0 42px;
  place-items: center;
  height: 42px;
  overflow: hidden;
  color: var(--dui-text-muted);
}

.avatar > img,
.avatar > video,
.defeated-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}

.alternate .avatar > img,
.alternate .avatar > video {
  opacity: 0.35;
}

.force {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--dui-text);
}

.force:hover {
  color: var(--dui-accent);
}

.targets {
  position: absolute;
  inset: 1px 0 auto;
  display: flex;
  justify-content: center;
  gap: 1px;
}

.targets i {
  width: 8px;
  height: 8px;
  border: 1px solid var(--dui-accent);
  border-radius: 50%;
}

.details {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
}

.name {
  max-width: 100%;
  overflow: hidden;
  color: var(--dui-text);
  font-size: var(--dui-text-sm);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The players do not know this name */
.name.unread {
  color: var(--dui-text-muted);
  font-style: italic;
}

.defeated .name {
  color: var(--dui-danger);
}

.is-hidden .avatar > img,
.is-hidden .avatar > video,
.is-hidden .name,
.is-hidden .extras {
  opacity: 0.4;
}

.controls {
  display: flex;
  gap: 1px;
  height: 18px;
}

.control {
  display: grid;
  flex: 0 0 19px;
  place-items: center;
  height: 18px;
  border-radius: var(--dui-radius-sm);
  color: var(--dui-text-muted);
}

.control:hover {
  color: var(--dui-text);
}

.control.on {
  color: var(--dui-accent);
}

.extras {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  min-width: 34px;
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-sm);
  font-variant-numeric: tabular-nums;
}

.group {
  display: flex;
  gap: 6px;
}

.entry {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.entry b {
  color: hsl(var(--hue) 70% 52%);
}

.mark {
  display: grid;
  place-items: center;
}

.mark:hover,
button.roll:hover {
  color: var(--dui-accent);
}

.roll {
  display: grid;
  place-items: center;
}

.roll.idle {
  opacity: 0.2;
}

@media (max-width: 900px) {
  .combat-panel {
    bottom: 58px;
    max-height: 34%;
  }
}
</style>
