<script setup lang="ts">
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import { writeDragPayload } from '../../state/dragDrop';

export interface OwnedActorCard {
  id: string;
  name: string;
  img: string;
  tokenImg: string;
  favorite: boolean;
  ac: number | null;
  heroPoints: number | null;
  speed: number | null;
  statistics: ReadonlyArray<{ id: string; icon: string; label: string; value: string }>;
  hp: { value: number; max: number } | null;
}

export type PatchAction =
  | 'party-sheet'
  | 'check-prompt'
  | 'travel-sheet'
  | 'gm-screen'
  | 'browser'
  | 'journal'
  | 'clear-journal'
  | 'group-perception'
  | 'random-pick'
  | 'select-all';

/** Persistent HUD without an actor (`pf2e-hud` `persistent.hbs`): owned actors and the patch bar. */
const props = defineProps<{
  actors: readonly OwnedActorCard[];
  isGm: boolean;
  manualSelection: boolean;
  hasSavedActor: boolean;
  /** GM: clicks on the list do not change the persistent actor. */
  locked: boolean;
  partyName: string | null;
  journalName: string | null;
  tools: ReadonlySet<string>;
  middle: boolean;
}>();

const emit = defineEmits<{
  'set-actor': [];
  'select-actor': [actorId: string];
  'ping-actor': [actorId: string];
  unpin: [actorId: string];
  pin: [];
  'toggle-lock': [];
  patch: [action: PatchAction, event: MouseEvent];
}>();

const { t } = useI18n();

const PATCH: ReadonlyArray<{ id: PatchAction; icon: string; gm?: boolean; tool?: string }> = [
  { id: 'check-prompt', icon: 'dices', tool: 'check-prompt' },
  { id: 'travel-sheet', icon: 'compass', tool: 'travel-sheet' },
  { id: 'gm-screen', icon: 'monitor', tool: 'gm-screen' },
  { id: 'browser', icon: 'search' },
  { id: 'journal', icon: 'book-open' },
  { id: 'group-perception', icon: 'eye', gm: true },
  { id: 'random-pick', icon: 'crosshair', gm: true },
  { id: 'select-all', icon: 'maximize-2', gm: true },
];

function shownPatch(): typeof PATCH {
  return PATCH.filter((p) => (!p.gm || props.isGm) && (!p.tool || props.tools.has(p.tool)));
}

function patchLabel(id: PatchAction): string {
  if (id === 'journal') return props.journalName ?? t('game.ownedActors.setJournal');
  return t(`game.ownedActors.patch.${id}`);
}

function hpRatio(hp: { value: number; max: number }): number {
  return hp.max > 0 ? Math.min(1, Math.max(0, hp.value / hp.max)) : 0;
}

function onDrag(ev: DragEvent, actor: OwnedActorCard): void {
  writeDragPayload(ev, { kind: 'Actor', id: actor.id.replace(/^actor:/, ''), name: actor.name, img: actor.img });
}
</script>

<template>
  <section
    class="hud-empty"
    :class="{ middle }"
    :aria-label="t('game.ownedActors.title')"
    data-testid="persistent-hud-empty"
    @pointerdown.stop
  >
    <div class="he-main">
      <div class="he-menu">
        <button
          v-if="manualSelection"
          v-tooltip="t(hasSavedActor ? 'game.ownedActors.restoreActor' : 'game.ownedActors.setActor')"
          type="button"
          :aria-label="t('game.ownedActors.setActor')"
          data-testid="hud-set-actor"
          @click="emit('set-actor')"
        >
          <DuiIcon name="user-plus" :size="15" />
        </button>
        <button
          v-tooltip="t('game.ownedActors.pin')"
          type="button"
          :aria-label="t('game.ownedActors.pin')"
          @click="emit('pin')"
        >
          <DuiIcon name="book-marked" :size="15" />
        </button>
        <button
          v-if="isGm"
          v-tooltip="t(locked ? 'game.ownedActors.unlock' : 'game.ownedActors.lock')"
          type="button"
          :aria-label="t(locked ? 'game.ownedActors.unlock' : 'game.ownedActors.lock')"
          :aria-pressed="locked"
          @click="emit('toggle-lock')"
        >
          <DuiIcon :name="locked ? 'lock' : 'lock-open'" :size="15" />
        </button>
      </div>

      <div v-if="actors.length > 0" class="he-actors" data-testid="owned-actors">
        <div
          v-for="actor in actors"
          :key="actor.id"
          v-tooltip="actor.name"
          class="he-card"
          role="button"
          tabindex="0"
          :aria-label="actor.name"
          :data-actor-id="actor.id"
          draggable="true"
          @dragstart="onDrag($event, actor)"
          @click="emit('select-actor', actor.id)"
          @keydown.enter="emit('select-actor', actor.id)"
          @contextmenu.prevent="emit('ping-actor', actor.id)"
        >
          <img v-if="actor.img" :src="actor.img" alt="" class="he-img" draggable="false" />
          <DuiIcon v-else name="user" :size="34" class="he-img" />
          <img v-if="actor.tokenImg" :src="actor.tokenImg" alt="" class="he-token" draggable="false" />
          <span v-if="actor.ac !== null" class="he-ac">
            <DuiIcon name="shield" :size="11" />{{ actor.ac }}
          </span>
          <div class="he-stats">
            <span v-if="actor.heroPoints !== null">
              <DuiIcon name="sparkles" :size="10" />{{ actor.heroPoints }}
            </span>
            <span v-if="actor.speed !== null">
              <DuiIcon name="footprints" :size="10" />{{ actor.speed }}
            </span>
            <span v-for="stat in actor.statistics" :key="stat.id" :title="stat.label">
              <DuiIcon :name="stat.icon" :size="10" />{{ stat.value }}
            </span>
          </div>
          <div v-if="actor.hp" class="he-hp">
            <span
              :style="{
                width: `${hpRatio(actor.hp) * 100}%`,
                background: `hsl(${hpRatio(actor.hp) ** 2 * 122 + 3} 55% 38%)`,
              }"
            />
            <strong><DuiIcon name="heart" :size="10" />{{ actor.hp.value }}</strong>
          </div>
          <button
            v-if="actor.favorite"
            v-tooltip="t('game.ownedActors.unpin')"
            type="button"
            class="he-unpin"
            :aria-label="t('game.ownedActors.unpin')"
            @click.stop="emit('unpin', actor.id)"
          >
            <DuiIcon name="x" :size="11" />
          </button>
        </div>
      </div>
      <p v-else class="he-none">{{ t('game.ownedActors.empty') }}</p>
    </div>

    <div class="he-patch" data-testid="hud-patch">
      <button
        v-if="partyName"
        v-tooltip="partyName"
        type="button"
        :aria-label="partyName"
        @click="emit('patch', 'party-sheet', $event)"
      >
        <DuiIcon name="users" :size="16" />
      </button>
      <button
        v-for="p in shownPatch()"
        :key="p.id"
        v-tooltip="patchLabel(p.id)"
        type="button"
        :class="{ unset: p.id === 'journal' && !journalName }"
        :aria-label="patchLabel(p.id)"
        :data-patch="p.id"
        @click="emit('patch', p.id, $event)"
        @contextmenu.prevent="p.id === 'journal' && emit('patch', 'clear-journal', $event)"
      >
        <DuiIcon :name="p.icon" :size="16" />
      </button>
    </div>

    <div class="he-hotbar"><slot name="hotbar" /></div>
  </section>
</template>

<style scoped>
.hud-empty {
  position: absolute;
  bottom: 10px;
  left: 10px;
  z-index: 22;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  color: var(--dui-text);
  pointer-events: none;
}

.he-menu,
.he-card,
.he-patch,
.he-hotbar {
  pointer-events: auto;
}

.hud-empty.middle {
  left: 50%;
  transform: translateX(-50%);
}

.he-main {
  display: flex;
  gap: 6px;
}

.he-menu,
.he-patch {
  display: flex;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-surface-grad);
  box-shadow: var(--dui-shadow-2);
}

.he-menu {
  flex-direction: column;
  justify-content: center;
}

.he-menu button,
.he-patch button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 3px;
  background: none;
  color: var(--dui-text-secondary);
  cursor: pointer;
}

.he-menu button:hover,
.he-patch button:hover {
  border-color: var(--dui-border-brass);
  background: var(--dui-hover);
  color: var(--dui-accent);
}

.he-patch button.unset {
  opacity: 0.55;
}

.he-actors {
  display: flex;
  gap: 5px;
}

.he-card {
  position: relative;
  width: 78px;
  height: 112px;
  overflow: hidden;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  box-shadow: var(--dui-shadow-2);
  cursor: pointer;
}

.he-card:hover,
.he-card:focus-visible {
  border-color: var(--dui-accent);
}

.he-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: top;
}

.he-token {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 24px;
  height: 24px;
  object-fit: contain;
}

.he-ac,
.he-stats span,
.he-hp strong {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 10.5px;
  font-weight: 700;
}

.he-ac {
  position: absolute;
  top: 2px;
  right: 2px;
  padding: 1px 4px;
  border-radius: 3px;
  background: rgba(12, 13, 16, 0.82);
  color: #f2ede4;
}

.he-stats {
  position: absolute;
  right: 0;
  bottom: 15px;
  left: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 2px 4px;
  background: rgba(12, 13, 16, 0.78);
  color: #f2ede4;
}

.he-hp {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 15px;
  background: #0c0d10;
}

.he-hp > span {
  position: absolute;
  inset: 0 auto 0 0;
}

.he-hp strong {
  position: relative;
  justify-content: center;
  width: 100%;
  line-height: 15px;
  color: #fff;
}

.he-unpin {
  position: absolute;
  top: 20px;
  right: 2px;
  padding: 2px;
  border: none;
  border-radius: 3px;
  background: rgba(12, 13, 16, 0.82);
  color: #f2ede4;
  line-height: 0;
  opacity: 0;
  cursor: pointer;
}

.he-card:hover .he-unpin,
.he-unpin:focus-visible {
  opacity: 1;
}

.he-none {
  max-width: 260px;
  margin: 0;
  padding: 8px 12px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  color: var(--dui-text-muted);
  font-size: 12.5px;
}
</style>
