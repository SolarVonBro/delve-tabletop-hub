<script setup lang="ts">
import { computed, markRaw, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import {
  ClientSessionController,
  LanWebSocketPeerLink,
  normalizeSignalingBase,
  openInternetJoin,
  parseJoinCode,
  probeHostWorldInfo,
  type AuthMethod,
  type InternetJoin,
  type InternetJoinPhase,
  type JoinUserOption,
  type LobbyCharacterChoice,
  type PeerLink,
  type WorldJoinInfo,
} from '@delve/networking';
import { MemoryStorageAdapter, USER_ROLES, type UserRole } from '@delve/shared';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiDivider,
  DuiIcon,
  DuiLogo,
  DuiSegmented,
  DuiSpinner,
  DuiTextField,
  useI18n,
} from '@delve/ui';
import type { LanHostInfo } from '../desktop/lanJoin';
import type { ActivePlayerSession } from '../state/appRouter';
import type { DelveAccountService } from '../state/delveAccount';
import type { PackageHub } from '../state/packageHub';
import { COVER_PRESETS } from '../state/worldRepository';

const props = defineProps<{
  initialRoomCode: string;
  initialSignalingUrl: string;
  /** Signaling server this device uses ('' = none configured). */
  defaultSignalingUrl?: string;
  lanHost: LanHostInfo | null;
  delve: DelveAccountService;
  packages: PackageHub;
  /** Optional pre-connected link factory for automated tests. */
  connectLinkFactory?: () => Promise<PeerLink>;
}>();

const emit = defineEmits<{
  backToMenu: [];
  joined: [session: ActivePlayerSession];
}>();

const { t, locale } = useI18n();

const roomInput = ref(props.initialRoomCode || props.lanHost?.roomCode || '');
const signalingInput = ref(props.initialSignalingUrl || props.defaultSignalingUrl || '');
/** The server field stays folded while a server is known: invite links need no settings. */
const showServerField = ref(!signalingInput.value);
const joinPhase = ref<InternetJoinPhase | null>(null);
const serverHost = computed(() =>
  (normalizeSignalingBase(signalingInput.value) ?? '').replace(/^wss?:\/\//, ''),
);

const probeState = ref<'idle' | 'checking' | 'online' | 'offline'>('idle');
const probeError = ref('');
const worldInfo = shallowRef<WorldJoinInfo | null>(null);

const authMethod = ref<AuthMethod>('user');
const selectedUserId = ref<string>('');
const userPassword = ref('');
const roomPassword = ref('');
const guestName = ref('');
const delveEmail = ref('');
const delvePassword = ref('');

const joining = ref(false);
const joinError = ref('');

// Step 2 after authentication: character selection (when characters are available & unassigned)
const joinedController = shallowRef<ClientSessionController | null>(null);
const joinedCharacters = shallowRef<LobbyCharacterChoice[]>([]);
const selectedCharacterId = ref<string | null>(null);
const handedOff = ref(false);

let openLink: PeerLink | null = null;
let openInternet: InternetJoin | null = null;

function closePendingLink(): void {
  if (handedOff.value) return;
  openLink?.close('Join screen closed');
  openLink = null;
  openInternet?.close('Join screen closed');
  openInternet = null;
}

onUnmounted(() => {
  closePendingLink();
  if (!handedOff.value) {
    joinedController.value?.disconnect();
  }
});

const displayTitle = computed(
  () => worldInfo.value?.worldTitle || props.lanHost?.worldTitle || t('app.join.title'),
);

const displayDescription = computed(
  () => worldInfo.value?.worldDescription || props.lanHost?.worldDescription || '',
);

const displaySystemName = computed(() => {
  const sysId = worldInfo.value?.systemId || props.lanHost?.systemId;
  if (!sysId) return '';
  return props.packages.getDisplayInfo(sysId, locale.value).name;
});

const coverStyle = computed(() => {
  const raw = worldInfo.value?.worldCover || props.lanHost?.worldCover || COVER_PRESETS[0].id;
  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('data:')) {
    return { backgroundImage: `url(${raw})` };
  }
  if (raw.startsWith('asset:') && props.lanHost) {
    const hash = raw.slice('asset:'.length);
    return { backgroundImage: `url(/assets/${hash})` };
  }
  const preset = COVER_PRESETS.find((p) => p.id === raw) ?? COVER_PRESETS[0];
  return { background: preset.gradient };
});

const hasCoverImage = computed(() => {
  const raw = worldInfo.value?.worldCover || props.lanHost?.worldCover || '';
  return (
    raw.startsWith('http://') ||
    raw.startsWith('https://') ||
    raw.startsWith('data:') ||
    (raw.startsWith('asset:') && Boolean(props.lanHost))
  );
});

const selectedUser = computed<JoinUserOption | null>(
  () => worldInfo.value?.users.find((u) => u.userId === selectedUserId.value) ?? null,
);

const methodOptions = computed(() => [
  { value: 'delve' as AuthMethod, label: t('app.join.methodDelve'), icon: 'link' },
  { value: 'user' as AuthMethod, label: t('app.join.methodUser'), icon: 'users' },
  { value: 'guest' as AuthMethod, label: t('app.join.methodGuest'), icon: 'user' },
]);

function roleLabel(role: UserRole): string {
  if (role === USER_ROLES.ASSISTANT) return t('app.common.assistantRole');
  if (role === USER_ROLES.TRUSTED) return t('app.common.trustedRole');
  return t('app.common.playerRole');
}

function mapJoinError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const code = raw.split(':')[0]?.trim() ?? '';
  const known = [
    'BAD_PASSWORD',
    'GUESTS_DISABLED',
    'USER_NOT_FOUND',
    'USER_IN_USE',
    'DELVE_AUTH_REQUIRED',
    'WORLD_FULL',
    'PROTOCOL_MISMATCH',
    'INVALID_NAME',
    'HOST_OFFLINE',
    'NO_TRANSPORT',
    'ROOM_NOT_FOUND',
    'ROOM_FULL',
    'INVALID_ROOM_CODE',
    'SIGNALING_UNREACHABLE',
    'SIGNALING_TIMEOUT',
    'NO_SIGNALING',
  ];
  if (known.includes(code)) {
    return t(`app.join.errors.${code}`);
  }
  return t('app.join.errors.UNKNOWN', { detail: raw });
}

function pickInitialMethod(info: WorldJoinInfo): void {
  if (info.delveWorldId && props.delve.state.user) {
    authMethod.value = 'delve';
    return;
  }
  if (info.users.length > 0) {
    authMethod.value = 'user';
    const firstFree = info.users.find((u) => !u.online) ?? info.users[0]!;
    selectedUserId.value = firstFree.userId;
    return;
  }
  if (info.allowGuests) {
    authMethod.value = 'guest';
  } else {
    authMethod.value = 'delve';
  }
}

async function openTransportLink(): Promise<PeerLink> {
  if (props.connectLinkFactory) {
    return props.connectLinkFactory();
  }
  const code = parseJoinCode(roomInput.value) ?? props.lanHost?.roomCode ?? null;
  if (props.lanHost && !signalingInput.value.trim()) {
    const lanLink = new LanWebSocketPeerLink({
      peerId: `lan_${Date.now().toString(36)}`,
      url: props.lanHost.wsUrl,
    });
    await lanLink.connect();
    return lanLink;
  }
  if (!code) throw new Error('INVALID_ROOM_CODE');
  const base = normalizeSignalingBase(signalingInput.value);
  if (!base) throw new Error('NO_SIGNALING');
  openInternet?.close('Retrying');
  openInternet = await openInternetJoin({
    signalingBase: base,
    roomCode: code,
    displayName: guestName.value.trim() || 'Player',
    onPhase: (phase) => {
      joinPhase.value = phase;
    },
  });
  return openInternet.link;
}

async function probeHost(): Promise<void> {
  closePendingLink();
  probeState.value = 'checking';
  probeError.value = '';
  joinError.value = '';
  joinPhase.value = null;
  try {
    const link = await openTransportLink();
    openLink = link;
    const info = await probeHostWorldInfo(link);
    worldInfo.value = info;
    probeState.value = 'online';
    pickInitialMethod(info);
  } catch (err) {
    closePendingLink();
    probeState.value = 'offline';
    probeError.value = mapJoinError(err);
    // A wrong or missing server is the likely cause: show the field.
    const code = (err instanceof Error ? err.message : '').split(':')[0];
    if (code === 'SIGNALING_UNREACHABLE' || code === 'NO_SIGNALING') showServerField.value = true;
  }
}

onMounted(() => {
  props.delve.preloadGoogle();
  if (props.connectLinkFactory || props.lanHost || (roomInput.value && signalingInput.value)) {
    void probeHost();
  }
});

async function handleDelveEmailSignIn(): Promise<void> {
  if (!delveEmail.value.trim() || !delvePassword.value) return;
  await props.delve.signInWithEmail(delveEmail.value.trim(), delvePassword.value);
  if (!props.delve.state.error) delvePassword.value = '';
}

async function submitJoin(): Promise<void> {
  joinError.value = '';
  const info = worldInfo.value;
  if (!info) {
    await probeHost();
    return;
  }

  if (authMethod.value === 'guest') {
    if (!info.allowGuests) {
      joinError.value = t('app.join.errors.GUESTS_DISABLED');
      return;
    }
    if (!guestName.value.trim()) {
      joinError.value = t('app.join.errors.INVALID_NAME');
      return;
    }
  } else if (authMethod.value === 'user') {
    if (!selectedUser.value) {
      joinError.value = t('app.join.errors.USER_NOT_FOUND');
      return;
    }
  } else if (authMethod.value === 'delve') {
    if (!props.delve.uid) {
      joinError.value = t('app.join.errors.DELVE_AUTH_REQUIRED');
      return;
    }
  }

  joining.value = true;
  try {
    if (!openLink || openLink.getState() !== 'connected') {
      openLink = await openTransportLink();
    }
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const roomCode = parseJoinCode(roomInput.value) || props.lanHost?.roomCode || 'DLV-0000';
    const displayName =
      authMethod.value === 'user'
        ? selectedUser.value!.name
        : authMethod.value === 'delve'
          ? props.delve.state.user?.displayName || props.delve.state.user?.email || 'Delve'
          : guestName.value.trim();

    const internet = openInternet;
    const controller = markRaw(
      new ClientSessionController({
        roomCodeOrUrl: roomCode,
        storage,
        directLink: openLink,
        // The signaling client stays alive with the session: it heals dropped links.
        onDisconnect: internet ? () => internet.close('Left session') : undefined,
        auth: {
          displayName,
          authMethod: authMethod.value,
          targetUserId: authMethod.value === 'user' ? selectedUser.value!.userId : undefined,
          userPassword: authMethod.value === 'user' ? userPassword.value : undefined,
          password: roomPassword.value || undefined,
          delveUid: authMethod.value === 'delve' ? (props.delve.uid ?? undefined) : undefined,
          proveDelveIdentity:
            authMethod.value === 'delve' ? (w, n) => props.delve.proveVttIdentity(w, n) : undefined,
        },
      }),
    );

    let status;
    try {
      status = await controller.connect();
    } catch (connectErr) {
      // Detach the failed attempt's listeners while keeping `openLink` reusable for retry.
      controller.assets.dispose();
      controller.state.dispose();
      throw connectErr;
    }
    const myUser = status.players.find((p) => p.userId === status.userId);
    const chars = status.availableCharacters;
    if (!myUser?.characterId && chars.length > 0) {
      joinedController.value = controller;
      joinedCharacters.value = chars;
      selectedCharacterId.value =
        chars.find((c) => !c.claimedByUserId)?.actorId ?? chars[0]?.actorId ?? null;
      return;
    }
    finishEnter(controller, status.roomCode, status.worldTitle, myUser?.characterId ?? null);
  } catch (err) {
    joinError.value = mapJoinError(err);
  } finally {
    joining.value = false;
  }
}

async function confirmCharacterAndEnter(): Promise<void> {
  const ctrl = joinedController.value;
  if (!ctrl) return;
  joining.value = true;
  try {
    if (selectedCharacterId.value) {
      await ctrl.state.selectCharacter(selectedCharacterId.value).catch(() => undefined);
    }
    const status = ctrl.getStatus();
    finishEnter(ctrl, status.roomCode, status.worldTitle, selectedCharacterId.value);
  } finally {
    joining.value = false;
  }
}

function finishEnter(
  controller: ClientSessionController,
  roomCode: string,
  worldTitle: string,
  characterId: string | null,
): void {
  handedOff.value = true;
  emit('joined', {
    controller,
    roomCode,
    worldTitle,
    systemId: worldInfo.value?.systemId || props.lanHost?.systemId || null,
    selectedCharacterId: characterId,
  });
}
</script>

<template>
  <div class="join-screen">
    <header class="top-bar">
      <div class="brand">
        <DuiLogo :size="28" />
        <span class="brand-name">{{ t('app.brand') }}</span>
      </div>
      <DuiButton variant="ghost" size="sm" icon="arrow-left" @click="emit('backToMenu')">
        {{ t('app.join.backToMenu') }}
      </DuiButton>
    </header>

    <main class="stage">
      <section class="join-card">
        <div class="hero" :class="{ hasImage: hasCoverImage }" :style="coverStyle">
          <div class="hero-content">
            <div class="hero-badges">
              <DuiBadge
                v-if="probeState === 'online'"
                tone="success"
                variant="solid"
                size="sm"
                icon="wifi"
              >
                {{ t('app.join.hostOnline') }}
              </DuiBadge>
              <DuiBadge v-else-if="probeState === 'checking'" tone="info" variant="solid" size="sm">
                {{ t('app.join.hostChecking') }}
              </DuiBadge>
              <DuiBadge
                v-else-if="probeState === 'offline'"
                tone="danger"
                variant="solid"
                size="sm"
                icon="wifi-off"
              >
                {{ t('app.join.hostOffline') }}
              </DuiBadge>
              <DuiBadge
                v-if="displaySystemName"
                tone="accent"
                variant="solid"
                size="sm"
                icon="swords"
              >
                {{ displaySystemName }}
              </DuiBadge>
            </div>
            <h1 class="world-title">{{ displayTitle }}</h1>
            <p v-if="displayDescription" class="world-desc">{{ displayDescription }}</p>
          </div>
        </div>

        <div class="card-body">
          <!-- Step 2: Character picker after authentication -->
          <template v-if="joinedController">
            <div class="step-head">
              <h2 class="dui-title-md">{{ t('app.join.characterStepTitle') }}</h2>
              <p class="sub">
                {{ t('app.join.characterStepSubtitle', { world: displayTitle }) }}
              </p>
            </div>

            <div class="choice-list">
              <button
                v-for="ch in joinedCharacters"
                :key="ch.actorId"
                type="button"
                class="choice-row"
                :class="{ selected: selectedCharacterId === ch.actorId }"
                @click="selectedCharacterId = ch.actorId"
              >
                <DuiAvatar :name="ch.name" :src="ch.img || undefined" size="sm" shape="rounded" />
                <span class="choice-name">{{ ch.name }}</span>
                <DuiBadge v-if="ch.claimedByUserId" tone="warning" size="sm">
                  {{ t('app.join.characterClaimed') }}
                </DuiBadge>
              </button>
              <button
                type="button"
                class="choice-row"
                :class="{ selected: selectedCharacterId === null }"
                @click="selectedCharacterId = null"
              >
                <DuiIcon name="eye" :size="18" />
                <span class="choice-name">{{ t('app.join.characterNone') }}</span>
              </button>
            </div>

            <DuiButton
              variant="primary"
              icon="play"
              block
              :loading="joining"
              @click="confirmCharacterAndEnter"
            >
              {{ t('app.join.enterTable') }}
            </DuiButton>
          </template>

          <!-- Probing host -->
          <div v-else-if="probeState === 'checking'" class="center-state">
            <DuiSpinner :size="28" />
            <p class="sub" data-testid="join-phase">
              {{ joinPhase ? t(`net.phase.${joinPhase}`) : t('app.join.connecting') }}
            </p>
          </div>

          <!-- Not connected yet or host offline -->
          <form
            v-else-if="probeState !== 'online' || !worldInfo"
            class="form-stack"
            @submit.prevent="probeHost"
          >
            <div v-if="probeState === 'offline'" class="error-box" role="alert">
              <DuiIcon name="triangle-alert" :size="18" />
              <div>
                <strong>{{ probeError || t('app.join.hostOffline') }}</strong>
                <p class="error-hint">{{ t('app.join.hostUnavailableHint') }}</p>
              </div>
            </div>

            <DuiTextField
              v-model="roomInput"
              icon="link"
              :label="t('app.join.roomLabel')"
              :placeholder="t('app.join.roomPlaceholder')"
            />

            <template v-if="!lanHost">
              <div v-if="!showServerField" class="server-row" data-testid="join-server">
                <DuiIcon name="globe" :size="14" />
                <span>{{ t('net.invite.viaServer', { host: serverHost }) }}</span>
                <button type="button" class="link-btn" @click="showServerField = true">
                  {{ t('net.invite.otherServer') }}
                </button>
              </div>
              <DuiTextField
                v-else
                v-model="signalingInput"
                type="url"
                icon="server"
                :label="t('app.join.signalingLabel')"
                :placeholder="t('app.join.signalingPlaceholder')"
                :hint="t('net.invite.serverHint')"
              />
            </template>

            <DuiButton type="submit" variant="primary" icon="wifi" block>
              {{ probeState === 'offline' ? t('app.common.retry') : t('app.join.connectHost') }}
            </DuiButton>
          </form>

          <!-- Host online: authentication options -->
          <form v-else class="form-stack" @submit.prevent="submitJoin">
            <DuiSegmented
              v-model="authMethod"
              :options="methodOptions"
              :label="t('app.join.title')"
              full-width
            />

            <DuiTextField
              v-if="worldInfo.hasRoomPassword"
              v-model="roomPassword"
              type="password"
              icon="key-round"
              :label="t('app.join.roomPasswordLabel')"
              :placeholder="t('app.join.roomPasswordPlaceholder')"
            />

            <!-- Delve auth -->
            <template v-if="authMethod === 'delve'">
              <p v-if="worldInfo.delveWorldId" class="sub">{{ t('app.join.delveWorldHint') }}</p>
              <div v-if="delve.state.user" class="delve-user-card">
                <DuiAvatar
                  :name="delve.state.user.displayName || delve.state.user.email || 'Delve'"
                  :src="delve.state.user.photoUrl || undefined"
                  size="sm"
                />
                <span class="choice-name">
                  {{
                    t('app.join.delveSignedIn', {
                      name: delve.state.user.displayName || delve.state.user.email || '',
                    })
                  }}
                </span>
                <DuiButton variant="ghost" size="sm" @click="delve.signOut()">
                  {{ t('app.account.signOut') }}
                </DuiButton>
              </div>

              <div v-else-if="delve.state.configured" class="delve-login-box">
                <p class="sub">{{ t('app.join.delveSignInPrompt') }}</p>
                <DuiButton
                  variant="secondary"
                  icon="globe"
                  block
                  :loading="delve.state.busy"
                  @click="delve.signInWithGoogle()"
                >
                  {{ t('app.account.googleSignIn') }}
                </DuiButton>
                <DuiDivider />
                <div class="inline-auth">
                  <DuiTextField
                    v-model="delveEmail"
                    type="email"
                    size="sm"
                    :placeholder="t('app.account.emailLabel')"
                  />
                  <DuiTextField
                    v-model="delvePassword"
                    type="password"
                    size="sm"
                    :placeholder="t('app.account.passwordLabel')"
                  />
                  <DuiButton
                    variant="secondary"
                    size="sm"
                    :loading="delve.state.busy"
                    @click="handleDelveEmailSignIn"
                  >
                    {{ t('app.account.signInEmail') }}
                  </DuiButton>
                </div>
                <p v-if="delve.state.error" class="err" role="alert">{{ delve.state.error }}</p>
              </div>

              <p v-else class="sub">{{ t('app.account.notConfiguredTitle') }}</p>
            </template>

            <!-- World user roster with PBKDF2/HMAC password -->
            <template v-else-if="authMethod === 'user'">
              <p v-if="worldInfo.users.length === 0" class="sub">{{ t('app.join.usersEmpty') }}</p>
              <template v-else>
                <span class="dui-label">{{ t('app.join.userSelectLabel') }}</span>
                <div class="choice-list">
                  <button
                    v-for="u in worldInfo.users"
                    :key="u.userId"
                    type="button"
                    class="choice-row"
                    :class="{ selected: selectedUserId === u.userId }"
                    :disabled="u.online"
                    @click="selectedUserId = u.userId"
                  >
                    <DuiAvatar
                      :name="u.name"
                      :color="u.color"
                      size="sm"
                      :status="u.online ? 'online' : 'offline'"
                    />
                    <div class="user-meta">
                      <span class="choice-name">{{ u.name }}</span>
                      <span v-if="u.characterName" class="dui-caption">{{ u.characterName }}</span>
                    </div>
                    <DuiBadge tone="neutral" size="sm">{{ roleLabel(u.role) }}</DuiBadge>
                    <DuiBadge v-if="u.online" tone="warning" size="sm">
                      {{ t('app.join.userOnlineTag') }}
                    </DuiBadge>
                    <DuiIcon v-if="u.hasPassword" name="lock" :size="15" />
                  </button>
                </div>

                <DuiTextField
                  v-if="selectedUser?.hasPassword"
                  v-model="userPassword"
                  type="password"
                  icon="lock"
                  :label="t('app.join.userPasswordLabel')"
                  :placeholder="t('app.join.userPasswordPlaceholder')"
                  autofocus
                />
              </template>
            </template>

            <!-- Guest sign-in (only when allowed by GM) -->
            <template v-else>
              <div v-if="!worldInfo.allowGuests" class="info-box">
                <DuiIcon name="lock" :size="18" />
                <span>{{ t('app.join.guestsDisabledHint') }}</span>
              </div>
              <DuiTextField
                v-else
                v-model="guestName"
                icon="user"
                :label="t('app.join.guestNameLabel')"
                :placeholder="t('app.join.guestNamePlaceholder')"
                autofocus
              />
            </template>

            <p v-if="joinError" class="err" role="alert">{{ joinError }}</p>

            <DuiButton
              type="submit"
              variant="primary"
              icon="log-in"
              block
              :loading="joining"
              :disabled="
                (authMethod === 'guest' && !worldInfo.allowGuests) ||
                (authMethod === 'user' && !selectedUser) ||
                (authMethod === 'delve' && !delve.state.user)
              "
            >
              {{ joining ? t('app.join.joining') : t('app.join.enterGame') }}
            </DuiButton>
          </form>
        </div>
      </section>
    </main>
  </div>
</template>

<style scoped>
.join-screen {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background: var(--dui-bg);
}

.top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--dui-space-3) var(--dui-space-6);
  background: var(--dui-panel);
  border-bottom: 1px solid var(--dui-border);
}

.brand {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2-5);
}

.brand-name {
  font-weight: var(--dui-weight-semibold);
}

.stage {
  flex: 1;
  display: grid;
  place-items: center;
  padding: var(--dui-space-6);
}

.join-card {
  width: 100%;
  max-width: 34rem;
  border-radius: var(--dui-radius-lg);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
  box-shadow: var(--dui-shadow-3);
  overflow: hidden;
}

.hero {
  position: relative;
  min-height: 10rem;
  padding: var(--dui-space-6);
  background-size: cover;
  background-position: center;
  display: flex;
  align-items: flex-end;
  border-bottom: 1px solid var(--dui-border);
}

.hero.hasImage::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(to top, rgba(16, 16, 18, 0.82) 0%, rgba(16, 16, 18, 0.2) 70%);
}

.hero-content {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
}

.hero-badges {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-1-5);
}

.world-title {
  margin: 0;
  font-family: var(--dui-font-heading);
  font-size: var(--dui-text-4xl);
  line-height: var(--dui-leading-4xl);
  font-weight: var(--dui-weight-semibold);
  color: #e6e4e0;
}

.world-desc {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: #cfcbc2;
}

.card-body {
  padding: var(--dui-space-6);
}

.form-stack {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
}

.step-head {
  margin-bottom: var(--dui-space-4);
}

.step-head h2 {
  margin: 0 0 var(--dui-space-1);
}

.sub {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.server-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}

.link-btn {
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  color: var(--dui-accent);
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.center-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--dui-space-3);
  padding: var(--dui-space-8) 0;
}

.error-box,
.info-box {
  display: flex;
  align-items: flex-start;
  gap: var(--dui-space-2-5);
  padding: var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  font-size: var(--dui-text-sm);
}

.error-box {
  background: var(--dui-danger-soft);
  color: var(--dui-danger);
}

.error-hint {
  margin: var(--dui-space-1) 0 0;
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-xs);
}

.info-box {
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
  color: var(--dui-text-secondary);
}

.choice-list {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1-5);
  max-height: 15rem;
  overflow-y: auto;
}

.choice-row {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2-5);
  padding: var(--dui-space-2-5) var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  text-align: left;
  cursor: pointer;
}

.choice-row.selected {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.choice-row:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.user-meta {
  display: flex;
  flex-direction: column;
  margin-right: auto;
  min-width: 0;
}

.choice-name {
  font-weight: var(--dui-weight-medium);
  margin-right: auto;
}

.delve-user-card {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2-5);
  padding: var(--dui-space-2-5) var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
}

.delve-login-box {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
}

.inline-auth {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
}

.err {
  margin: 0;
  color: var(--dui-danger);
  font-size: var(--dui-text-sm);
}
</style>
