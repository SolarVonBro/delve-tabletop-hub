<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  connectionQuality,
  connectionRoute,
  normalizeSignalingBase,
  type HostSessionInfo,
  type LobbyPlayerInfo,
} from '@delve/networking';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiDialog,
  DuiDivider,
  DuiIcon,
  DuiIconButton,
  DuiTextField,
  pushToast,
  useI18n,
} from '@delve/ui';
import ConnectionIndicator from './ConnectionIndicator.vue';
import QrCodeSvg from './QrCodeSvg.vue';

const props = defineProps<{
  open: boolean;
  worldTitle: string;
  isDesktop: boolean;
  hostInfo: HostSessionInfo | null;
  lanUrls: string[];
  players: LobbyPlayerInfo[];
  busy: boolean;
  error: string;
  /** Signaling server this device uses ('' = none configured: LAN only). */
  defaultSignalingUrl: string;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  startSession: [payload: { password: string; signalingUrl: string }];
  stopSession: [];
}>();

const { t } = useI18n();

const roomPassword = ref('');
const signalingUrl = ref(props.defaultSignalingUrl);
const showServerField = ref(!props.defaultSignalingUrl);

watch(
  () => props.defaultSignalingUrl,
  (next) => {
    signalingUrl.value = next;
    if (!next) showServerField.value = true;
  },
);

const serverHost = computed(() => {
  const base = normalizeSignalingBase(signalingUrl.value);
  return base ? base.replace(/^wss?:\/\//, '') : '';
});

const internetState = computed<'online' | 'reconnecting' | 'lan'>(() => {
  if (!props.hostInfo?.internet) return 'lan';
  return props.hostInfo.signalingConnected ? 'online' : 'reconnecting';
});

function playerQuality(p: LobbyPlayerInfo) {
  return p.quality ?? connectionQuality({ online: p.online, rttMs: p.rttMs });
}

function playerRoute(p: LobbyPlayerInfo) {
  return connectionRoute(p.transportKind, p.peerId === 'host');
}

const primaryQrUrl = computed(() => {
  if (!props.hostInfo) return '';
  if (props.lanUrls.length > 0) {
    return `${props.lanUrls[0]}#join/${props.hostInfo.roomCode}`;
  }
  return props.hostInfo.joinUrl;
});

function copyText(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => {});
  pushToast({ tone: 'success', title: t('app.invite.copySuccess') });
}

function handleStart(): void {
  emit('startSession', {
    password: roomPassword.value,
    signalingUrl: signalingUrl.value.trim(),
  });
}
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('app.invite.title')"
    :description="worldTitle"
    size="lg"
    @update:open="emit('update:open', $event)"
  >
    <div class="invite-body">
      <template v-if="!hostInfo">
        <p class="lead">{{ t('app.invite.sessionClosed') }}</p>

        <DuiTextField
          v-model="roomPassword"
          type="password"
          icon="lock"
          :label="t('app.invite.roomPasswordLabel')"
          :placeholder="t('app.invite.roomPasswordPlaceholder')"
        />

        <div v-if="signalingUrl && !showServerField" class="reach-row" data-testid="invite-reach">
          <DuiIcon name="globe" :size="16" />
          <div class="reach-text">
            <span>{{ t('net.invite.anyNetwork') }}</span>
            <span class="dui-caption">{{ t('net.invite.viaServer', { host: serverHost }) }}</span>
          </div>
          <DuiButton variant="ghost" size="sm" @click="showServerField = true">
            {{ t('net.invite.otherServer') }}
          </DuiButton>
        </div>
        <p v-else-if="!signalingUrl" class="warn-row" role="note" data-testid="invite-lan-only">
          <DuiIcon name="triangle-alert" :size="16" />
          <span>{{ t('net.invite.noServer') }}</span>
        </p>

        <DuiTextField
          v-if="showServerField"
          v-model="signalingUrl"
          type="url"
          icon="server"
          :label="t('app.invite.signalingUrlLabel')"
          :placeholder="t('app.invite.signalingUrlPlaceholder')"
          :hint="t('net.invite.serverHint')"
        />

        <p v-if="!isDesktop" class="hint-row">
          <DuiIcon name="info" :size="16" />
          <span>{{ t('app.invite.desktopLanNote') }}</span>
        </p>

        <p v-if="error" class="err" role="alert">{{ error }}</p>

        <div class="start-row">
          <DuiButton variant="primary" icon="wifi" :loading="busy" @click="handleStart">
            {{ t('app.invite.startSession') }}
          </DuiButton>
        </div>
      </template>

      <template v-else>
        <div class="status-banner">
          <DuiBadge tone="success" variant="solid" icon="wifi">
            {{ t('app.invite.sessionOpen', { code: hostInfo.roomCode }) }}
          </DuiBadge>
          <DuiButton variant="danger" size="sm" icon="wifi-off" @click="emit('stopSession')">
            {{ t('app.invite.stopSession') }}
          </DuiButton>
        </div>

        <div class="chips" data-testid="invite-status">
          <DuiBadge
            :tone="
              internetState === 'online'
                ? 'success'
                : internetState === 'reconnecting'
                  ? 'warning'
                  : 'neutral'
            "
            size="sm"
            :icon="internetState === 'lan' ? 'house' : 'globe'"
            :data-state="internetState"
          >
            {{ t(`net.invite.state.${internetState}`) }}
          </DuiBadge>
          <DuiBadge
            v-if="hostInfo.internet"
            :tone="hostInfo.hasTurn ? 'success' : 'neutral'"
            size="sm"
            icon="radio"
            :title="hostInfo.hasTurn ? t('net.invite.turnOnHint') : t('net.invite.turnOffHint')"
          >
            {{ hostInfo.hasTurn ? t('net.invite.turnOn') : t('net.invite.turnOff') }}
          </DuiBadge>
        </div>

        <div class="share-grid">
          <div class="links-col">
            <div class="copy-block">
              <span class="dui-label">{{ t('app.invite.roomCodeLabel') }}</span>
              <div class="code-row">
                <code class="room-code">{{ hostInfo.roomCode }}</code>
                <DuiIconButton
                  icon="copy"
                  size="sm"
                  :label="t('app.common.copy')"
                  @click="copyText(hostInfo.roomCode)"
                />
              </div>
            </div>

            <div class="copy-block">
              <span class="dui-label">{{ t('app.invite.internetLinkLabel') }}</span>
              <div class="url-row">
                <code class="url-text">{{ hostInfo.joinUrl }}</code>
                <DuiIconButton
                  icon="copy"
                  size="sm"
                  :label="t('app.common.copy')"
                  @click="copyText(hostInfo.joinUrl)"
                />
              </div>
            </div>

            <div v-if="lanUrls.length > 0" class="copy-block">
              <span class="dui-label">{{ t('app.invite.lanLinksLabel') }}</span>
              <span class="dui-caption">{{ t('app.invite.lanLinksHint') }}</span>
              <div v-for="url in lanUrls" :key="url" class="url-row">
                <code class="url-text">{{ `${url}#join/${hostInfo.roomCode}` }}</code>
                <DuiIconButton
                  icon="copy"
                  size="sm"
                  :label="t('app.common.copy')"
                  @click="copyText(`${url}#join/${hostInfo.roomCode}`)"
                />
              </div>
            </div>
          </div>

          <div v-if="primaryQrUrl" class="qr-col">
            <QrCodeSvg :value="primaryQrUrl" :size="172" :label="t('app.invite.qrCaption')" />
            <span class="dui-caption qr-caption">{{ t('app.invite.qrCaption') }}</span>
          </div>
        </div>

        <DuiDivider />

        <div class="players-block">
          <h3 class="players-title">
            {{ t('app.invite.playersLabel', { count: players.length }) }}
          </h3>
          <p v-if="players.length === 0" class="lead">{{ t('app.invite.noPlayersYet') }}</p>
          <ul v-else class="players-list">
            <li v-for="p in players" :key="p.userId" class="player-row">
              <DuiAvatar
                :name="p.name"
                :color="p.color"
                size="sm"
                :status="p.online ? 'online' : 'offline'"
              />
              <span class="p-name">{{ p.name }}</span>
              <ConnectionIndicator
                :quality="playerQuality(p)"
                :route="playerRoute(p)"
                :rtt-ms="p.rttMs"
                show-label
              />
              <span v-if="p.peerId !== 'host' && p.online" class="dui-caption dui-tabular rtt">
                {{ t('net.rtt', { ms: Math.round(p.rttMs) }) }}
              </span>
            </li>
          </ul>
        </div>
      </template>
    </div>

    <template #footer>
      <DuiButton variant="secondary" @click="emit('update:open', false)">
        {{ t('app.common.close') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.invite-body {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
}

.lead {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.hint-row {
  margin: 0;
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}

.reach-row {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2-5);
  padding: var(--dui-space-2-5) var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
  color: var(--dui-success);
}

.reach-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-right: auto;
  color: var(--dui-text);
  font-size: var(--dui-text-sm);
  min-width: 0;
}

.warn-row {
  margin: 0;
  display: flex;
  align-items: flex-start;
  gap: var(--dui-space-2);
  padding: var(--dui-space-2-5) var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-warning-soft);
  color: var(--dui-text);
  font-size: var(--dui-text-sm);
}

.warn-row :deep(svg) {
  color: var(--dui-warning);
  flex-shrink: 0;
  margin-top: 1px;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-2);
}

.rtt {
  min-width: 3.5rem;
  text-align: right;
}

.err {
  margin: 0;
  color: var(--dui-danger);
  font-size: var(--dui-text-sm);
}

.start-row {
  display: flex;
  justify-content: flex-start;
}

.status-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--dui-space-3);
  padding: var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
}

.share-grid {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: var(--dui-space-5);
  align-items: start;
}

@media (max-width: 680px) {
  .share-grid {
    grid-template-columns: 1fr;
  }
}

.links-col {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  min-width: 0;
}

.copy-block {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1);
}

.code-row,
.url-row {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  padding: var(--dui-space-1-5) var(--dui-space-2-5);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
}

.room-code {
  font-family: var(--dui-font-mono);
  font-size: var(--dui-text-xl);
  font-weight: var(--dui-weight-bold);
  letter-spacing: 0.08em;
  color: var(--dui-accent);
  margin-right: auto;
}

.url-text {
  font-family: var(--dui-font-mono);
  font-size: var(--dui-text-xs);
  color: var(--dui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-right: auto;
}

.qr-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--dui-space-2);
}

.qr-caption {
  max-width: 11rem;
  text-align: center;
}

.players-block {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
}

.players-title {
  margin: 0;
  font-size: var(--dui-text-md);
  font-weight: var(--dui-weight-semibold);
}

.players-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1-5);
}

.player-row {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2-5);
  padding: var(--dui-space-2) var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
}

.p-name {
  margin-right: auto;
  font-weight: var(--dui-weight-medium);
}
</style>
