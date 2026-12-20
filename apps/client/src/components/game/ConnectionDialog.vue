<script setup lang="ts">
import {
  connectionQuality,
  connectionRoute,
  type ConnectionQuality,
  type ConnectionRoute,
  type ConnectionState,
  type LobbyPlayerInfo,
} from '@delve/networking';
import { DuiAvatar, DuiBadge, DuiButton, DuiDialog, useI18n } from '@delve/ui';
import ConnectionIndicator from './ConnectionIndicator.vue';

/** A player's view of the session link: route, quality, who else is here, reconnect. */
defineProps<{
  open: boolean;
  roomCode: string;
  selfConnection: {
    state: ConnectionState;
    quality: ConnectionQuality;
    route: ConnectionRoute;
    rttMs: number;
  } | null;
  players: LobbyPlayerInfo[];
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  retry: [];
}>();

const { t } = useI18n();

function stateTone(state: ConnectionState): 'success' | 'warning' | 'danger' | 'neutral' {
  if (state === 'connected') return 'success';
  if (state === 'reconnecting' || state === 'connecting') return 'warning';
  if (state === 'failed') return 'danger';
  return 'neutral';
}
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('net.dialog.title')"
    :description="roomCode"
    size="md"
    @update:open="emit('update:open', $event)"
  >
    <div class="conn-body" data-testid="connection-dialog">
      <div v-if="selfConnection" class="self-card">
        <div class="self-head">
          <DuiBadge :tone="stateTone(selfConnection.state)" size="sm">
            {{ t(`net.state.${selfConnection.state}`) }}
          </DuiBadge>
          <ConnectionIndicator
            :quality="selfConnection.quality"
            :route="selfConnection.route"
            :rtt-ms="selfConnection.rttMs"
            show-label
          />
        </div>
        <dl class="facts">
          <dt>{{ t('net.dialog.route') }}</dt>
          <dd>{{ t(`net.routeHint.${selfConnection.route}`) }}</dd>
          <template v-if="selfConnection.rttMs > 0">
            <dt>{{ t('net.dialog.delay') }}</dt>
            <dd class="dui-tabular">
              {{ t('net.rtt', { ms: Math.round(selfConnection.rttMs) }) }}
            </dd>
          </template>
        </dl>
        <DuiButton
          v-if="selfConnection.state !== 'connected'"
          variant="primary"
          size="sm"
          icon="refresh-cw"
          @click="emit('retry')"
        >
          {{ t('net.banner.retry') }}
        </DuiButton>
      </div>

      <h3 class="list-title">{{ t('app.invite.playersLabel', { count: players.length }) }}</h3>
      <ul class="players">
        <li v-for="p in players" :key="p.userId" class="player">
          <DuiAvatar
            :name="p.name"
            :color="p.color"
            size="sm"
            :status="p.online ? 'online' : 'offline'"
          />
          <span class="name">{{ p.name }}</span>
          <ConnectionIndicator
            :quality="p.quality ?? connectionQuality({ online: p.online, rttMs: p.rttMs })"
            :route="connectionRoute(p.transportKind, p.peerId === 'host')"
            :rtt-ms="p.rttMs"
            show-label
          />
        </li>
      </ul>
    </div>

    <template #footer>
      <DuiButton variant="secondary" @click="emit('update:open', false)">
        {{ t('app.common.close') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.conn-body {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
}

.self-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--dui-space-3);
  padding: var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
}

.self-head {
  display: flex;
  align-items: center;
  gap: var(--dui-space-3);
}

.facts {
  margin: 0;
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--dui-space-1-5) var(--dui-space-4);
  font-size: var(--dui-text-sm);
}

.facts dt {
  color: var(--dui-text-muted);
}

.facts dd {
  margin: 0;
  color: var(--dui-text);
}

.list-title {
  margin: 0;
  font-size: var(--dui-text-md);
  font-weight: var(--dui-weight-semibold);
}

.players {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1-5);
}

.player {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2-5);
  padding: var(--dui-space-2) var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
}

.name {
  margin-right: auto;
  font-weight: var(--dui-weight-medium);
}
</style>
