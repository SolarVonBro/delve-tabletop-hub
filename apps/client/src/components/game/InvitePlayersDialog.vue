<script setup lang="ts">
import { computed, ref } from 'vue';
import type { HostSessionInfo, LobbyPlayerInfo } from '@delve/networking';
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
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  startSession: [payload: { password: string; signalingUrl: string }];
  stopSession: [];
}>();

const { t } = useI18n();

const roomPassword = ref('');
const signalingUrl = ref('');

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

        <DuiTextField
          v-model="signalingUrl"
          type="url"
          icon="globe"
          :label="t('app.invite.signalingUrlLabel')"
          :placeholder="t('app.invite.signalingUrlPlaceholder')"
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
              <DuiBadge tone="neutral" size="sm">{{ p.transportKind }}</DuiBadge>
              <span class="dui-caption dui-tabular">{{ `${p.rttMs} ms` }}</span>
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
