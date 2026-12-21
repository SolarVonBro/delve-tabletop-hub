<script setup lang="ts">
import type { ConnectionQuality, ConnectionRoute } from '@delve/networking';
import { DuiAvatar, DuiButton, DuiIcon, DuiProgressBar, useI18n } from '@delve/ui';
import ConnectionIndicator from './ConnectionIndicator.vue';

export interface DockPlayerItem {
  id: string;
  name: string;
  color: string;
  isGm: boolean;
  characterName: string | null;
  status: 'connected' | 'reconnecting' | 'offline';
  rttMs: number | null;
  /** Measured link quality and route (null in offline play). */
  quality: ConnectionQuality | null;
  route: ConnectionRoute | null;
  speaking: boolean;
}

export interface PinnedCharacterCard {
  tokenId: string | null;
  actorId?: string | null;
  name: string;
  portraitSrc: string | null;
  hpCurrent: number;
  hpMax: number;
}

defineProps<{
  players: readonly DockPlayerItem[];
  pinnedCharacter: PinnedCharacterCard | null;
  hasPersistentHud?: boolean;
}>();

const emit = defineEmits<{
  'focus-character': [tokenId: string];
  'open-sheet': [actorId: string];
  'quick-roll': [];
}>();

const { t } = useI18n();
</script>

<template>
  <aside
    class="players-dock"
    :class="{ 'with-hud': hasPersistentHud }"
    :aria-label="t('game.players.dockTitle')"
  >
    <div v-if="pinnedCharacter" class="char-card" data-testid="pinned-character-card">
      <div class="char-head">
        <DuiAvatar
          :name="pinnedCharacter.name"
          :src="pinnedCharacter.portraitSrc ?? undefined"
          size="sm"
        />
        <div class="char-meta">
          <span class="char-tag">{{ t('game.players.myCharacter') }}</span>
          <strong class="char-name">{{ pinnedCharacter.name }}</strong>
        </div>
      </div>

      <DuiProgressBar
        :value="pinnedCharacter.hpCurrent"
        :max="Math.max(1, pinnedCharacter.hpMax)"
        tone="success"
      />
      <div class="char-hp-row">
        <span>{{ t('game.players.hpLabel') }}</span>
        <span class="hp-val">{{ `${pinnedCharacter.hpCurrent} / ${pinnedCharacter.hpMax}` }}</span>
      </div>

      <div class="char-actions">
        <DuiButton
          v-if="pinnedCharacter.actorId"
          variant="secondary"
          icon="user"
          size="sm"
          @click="emit('open-sheet', pinnedCharacter.actorId)"
        >
          {{ t('sheets.openSheet') }}
        </DuiButton>
        <DuiButton
          v-if="pinnedCharacter.tokenId"
          variant="secondary"
          icon="locate"
          size="sm"
          @click="emit('focus-character', pinnedCharacter.tokenId)"
        >
          {{ t('game.players.focusCamera') }}
        </DuiButton>
        <DuiButton variant="primary" icon="dices" size="sm" @click="emit('quick-roll')">
          {{ t('game.players.quickRoll') }}
        </DuiButton>
      </div>
    </div>

    <div class="roster-card">
      <div class="roster-head">
        <DuiIcon name="users" :size="13" />
        <span>{{ t('game.players.dockTitle') }}</span>
      </div>
      <div v-if="players.length === 0" class="roster-empty">
        {{ t('game.players.empty') }}
      </div>
      <ul v-else class="roster-list">
        <li v-for="p in players" :key="p.id" class="roster-row" :class="{ speaking: p.speaking }">
          <span class="player-dot" :style="{ background: p.color }" aria-hidden="true" />
          <div class="player-info">
            <span class="player-name">{{ p.name }}</span>
            <span v-if="p.characterName" class="player-char">{{ p.characterName }}</span>
          </div>
          <span v-if="p.speaking" class="speaking-tag">{{ t('game.players.speaking') }}</span>
          <ConnectionIndicator
            v-if="p.quality && p.route"
            :quality="p.quality"
            :route="p.route"
            :rtt-ms="p.rttMs"
          />
          <span v-else class="conn-dot" :class="p.status" :title="t(`game.players.${p.status}`)" />
        </li>
      </ul>
    </div>
  </aside>
</template>

<style scoped>
.players-dock {
  position: absolute;
  left: 10px;
  bottom: 10px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 224px;
  pointer-events: none;
  transition: bottom 140ms ease;
}

.players-dock.with-hud {
  bottom: 244px;
}

@media (max-width: 1460px) {
  .players-dock.with-hud {
    bottom: 220px;
  }
}

.char-card,
.roster-card {
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
  font-size: var(--dui-text-xs);
}

.char-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.char-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.char-tag {
  color: var(--dui-text-muted);
  font-size: 11px;
}

.char-name {
  color: var(--dui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.char-hp-row {
  display: flex;
  justify-content: space-between;
  color: var(--dui-text-muted);
}

.hp-val {
  color: var(--dui-text);
  font-variant-numeric: tabular-nums;
}

.char-actions {
  display: flex;
  gap: 6px;
}

.roster-head {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--dui-text-muted);
  font-weight: 600;
}

.roster-empty {
  color: var(--dui-text-muted);
}

.roster-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.roster-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 4px;
  border-radius: var(--dui-radius-sm);
}

.roster-row.speaking {
  background: var(--dui-accent-soft);
}

.player-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}

.player-info {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1 1 auto;
}

.player-name {
  color: var(--dui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.player-char {
  color: var(--dui-text-muted);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.speaking-tag {
  color: var(--dui-accent);
  font-size: 10px;
  font-weight: 600;
}

.conn-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
}

.conn-dot.connected {
  background: var(--dui-success);
}

.conn-dot.reconnecting {
  background: var(--dui-warning);
}

.conn-dot.offline {
  background: var(--dui-danger);
}
</style>
