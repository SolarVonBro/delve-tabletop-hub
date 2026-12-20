<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import { USER_ROLES, type UserDocument, type UserRole, type WorldDocument } from '@delve/shared';
import {
  DuiBadge,
  DuiButton,
  DuiColorPicker,
  DuiField,
  DuiIconButton,
  DuiSelect,
  DuiTextField,
  pushToast,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import type { DelveAccountService } from '../../state/delveAccount';
import type { WorldRepository } from '../../state/worldRepository';
import type { GameSettingsHost } from './settingsHost';

const props = defineProps<{
  host: GameSettingsHost;
  repo: WorldRepository;
  delve: DelveAccountService;
  world: WorldDocument;
}>();

const emit = defineEmits<{
  invite: [];
}>();

const { t } = useI18n();

const PLAYER_PALETTE = ['#82aee0', '#7fbf8e', '#e5806f', '#c9b07a', '#a98bd9', '#dcae62'];

interface Draft {
  name: string;
  role: UserRole;
  color: string;
  characterId: string;
  password: string;
  delveUid: string | null;
}

const users = shallowRef<UserDocument[]>([]);
const drafts = ref<Record<string, Draft>>({});
const busyId = ref<string | null>(null);
const importing = ref(false);

const newName = ref('');
const newRole = ref<UserRole>(USER_ROLES.PLAYER);
const newColor = ref(PLAYER_PALETTE[0]!);
const newPassword = ref('');

const roleOptions = computed<SelectOption<UserRole>[]>(() => [
  { value: USER_ROLES.PLAYER, label: t('app.common.playerRole') },
  { value: USER_ROLES.TRUSTED, label: t('app.common.trustedRole') },
  { value: USER_ROLES.ASSISTANT, label: t('app.common.assistantRole') },
]);

const characterOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('settings.players.characterNone') },
  ...props.host.actors.map((a) => ({ value: a.id, label: a.name })),
]);

const gm = computed(() => users.value.find((u) => u.role === USER_ROLES.GM) ?? null);
const players = computed(() => users.value.filter((u) => u.role !== USER_ROLES.GM));

function draftOf(u: UserDocument): Draft {
  return {
    name: u.name,
    role: u.role,
    color: u.color,
    characterId: u.characterId ?? '',
    password: '',
    delveUid: u.delveUid ?? null,
  };
}

function isDirty(u: UserDocument): boolean {
  const d = drafts.value[u.id];
  if (!d) return false;
  return (
    d.name.trim() !== u.name ||
    d.role !== u.role ||
    d.color !== u.color ||
    d.characterId !== (u.characterId ?? '') ||
    d.password.length > 0 ||
    d.delveUid !== (u.delveUid ?? null)
  );
}

async function reload(removedIds: string[] = []): Promise<void> {
  const list = await props.repo.listWorldUsers(props.world.id);
  users.value = list;
  const next: Record<string, Draft> = {};
  for (const u of list) next[u.id] = draftOf(u);
  drafts.value = next;
  props.host.publishUsers(list, removedIds);
}

onMounted(() => {
  void reload();
});

async function save(u: UserDocument): Promise<void> {
  const d = drafts.value[u.id];
  if (!d) return;
  busyId.value = u.id;
  try {
    await props.repo.saveWorldUser(props.world.id, {
      id: u.id,
      name: d.name,
      role: d.role,
      color: d.color,
      password: d.password.length > 0 ? d.password : undefined,
      characterId: d.characterId || null,
      delveUid: d.delveUid,
    });
    await reload();
    pushToast({
      tone: 'success',
      title: t('settings.players.saved', { name: d.name.trim() || u.name }),
    });
  } finally {
    busyId.value = null;
  }
}

async function clearPassword(u: UserDocument): Promise<void> {
  busyId.value = u.id;
  try {
    await props.repo.saveWorldUser(props.world.id, {
      id: u.id,
      name: u.name,
      role: u.role,
      color: u.color,
      password: '',
    });
    await reload();
  } finally {
    busyId.value = null;
  }
}

async function remove(u: UserDocument): Promise<void> {
  await props.repo.deleteWorldUser(props.world.id, u.id);
  await reload([u.id]);
  pushToast({ tone: 'info', title: t('settings.players.removed', { name: u.name }) });
}

async function add(): Promise<void> {
  const name = newName.value.trim();
  if (!name) return;
  const created = await props.repo.saveWorldUser(props.world.id, {
    name,
    role: newRole.value,
    color: newColor.value,
    password: newPassword.value || undefined,
  });
  newName.value = '';
  newPassword.value = '';
  newColor.value = PLAYER_PALETTE[(players.value.length + 1) % PLAYER_PALETTE.length]!;
  await reload();
  pushToast({ tone: 'success', title: t('settings.players.added', { name: created.name }) });
}

const importBlocker = computed(() => {
  if (!props.world.delveWorldId) return t('settings.players.importNeedsWorld');
  if (!props.delve.state.user) return t('settings.players.importNeedsLogin');
  return '';
});

async function importRoster(): Promise<void> {
  const delveWorldId = props.world.delveWorldId;
  if (!delveWorldId || importBlocker.value) return;
  importing.value = true;
  try {
    const candidates = await props.delve.fetchRosterCandidates(
      delveWorldId,
      props.world.delveCampaignId ?? null,
    );
    const linked = new Set(users.value.map((u) => u.delveUid).filter(Boolean));
    let added = 0;
    for (const c of candidates) {
      if (linked.has(c.uid)) continue;
      await props.repo.saveWorldUser(props.world.id, {
        name: c.name,
        role: c.isMaster ? USER_ROLES.ASSISTANT : USER_ROLES.PLAYER,
        color: PLAYER_PALETTE[(players.value.length + added) % PLAYER_PALETTE.length]!,
        delveUid: c.uid,
      });
      linked.add(c.uid);
      added += 1;
    }
    await reload();
    pushToast({ tone: 'success', title: t('settings.players.importDone', { count: added }) });
  } catch (err) {
    pushToast({ tone: 'danger', title: err instanceof Error ? err.message : String(err) });
  } finally {
    importing.value = false;
  }
}
</script>

<template>
  <div class="players-panel">
    <p class="hint">{{ t('settings.players.hint') }}</p>

    <div class="top-actions">
      <div class="top-buttons">
        <DuiButton
          variant="secondary"
          size="sm"
          icon="download"
          :loading="importing"
          :disabled="Boolean(importBlocker)"
          :title="importBlocker || undefined"
          @click="importRoster"
        >
          {{ t('settings.players.importRoster') }}
        </DuiButton>
        <DuiButton variant="secondary" size="sm" icon="user-plus" @click="emit('invite')">
          {{ t('settings.players.invite') }}
        </DuiButton>
      </div>
    </div>
    <p v-if="importBlocker" class="note">{{ importBlocker }}</p>

    <div v-if="gm" class="user-card gm-card">
      <span class="swatch" :style="{ background: gm.color }" />
      <span class="user-name">{{ gm.name }}</span>
      <DuiBadge size="sm" tone="accent">{{ t('app.common.gmRole') }}</DuiBadge>
    </div>

    <div v-for="u in players" :key="u.id" class="user-card" :data-user-id="u.id">
      <template v-if="drafts[u.id]">
        <div class="user-head">
          <span class="swatch" :style="{ background: drafts[u.id]!.color }" />
          <span class="user-name">{{ u.name }}</span>
          <DuiBadge v-if="host.onlineUserIds.has(u.id)" size="sm" tone="success">
            {{ t('settings.players.online') }}
          </DuiBadge>
          <DuiBadge size="sm" :tone="u.delveUid ? 'info' : 'neutral'" icon="link">
            {{ u.delveUid ? t('settings.players.delveLinked') : t('settings.players.delveNone') }}
          </DuiBadge>
          <DuiBadge size="sm" :tone="u.passwordHash ? 'neutral' : 'warning'" icon="key-round">
            {{
              `${t('settings.players.password')}: ${
                u.passwordHash
                  ? t('settings.players.passwordSet')
                  : t('settings.players.passwordNone')
              }`
            }}
          </DuiBadge>
          <DuiIconButton
            class="remove"
            icon="trash-2"
            size="sm"
            variant="ghost"
            :label="t('settings.players.remove')"
            tooltip
            @click="remove(u)"
          />
        </div>
        <div class="user-grid">
          <DuiField :label="t('settings.players.name')">
            <DuiTextField v-model="drafts[u.id]!.name" />
          </DuiField>
          <DuiField :label="t('settings.players.role')">
            <DuiSelect v-model="drafts[u.id]!.role" :options="roleOptions" />
          </DuiField>
          <DuiField :label="t('settings.players.character')">
            <DuiSelect v-model="drafts[u.id]!.characterId" :options="characterOptions" />
          </DuiField>
          <DuiField :label="t('settings.players.newPassword')">
            <DuiTextField
              v-model="drafts[u.id]!.password"
              type="password"
              autocomplete="new-password"
            />
          </DuiField>
          <DuiField :label="t('settings.players.color')" class="color-field">
            <DuiColorPicker v-model="drafts[u.id]!.color" :presets="PLAYER_PALETTE" />
          </DuiField>
        </div>
        <div class="user-actions">
          <DuiButton
            v-if="u.passwordHash"
            variant="ghost"
            size="sm"
            icon="lock-open"
            @click="clearPassword(u)"
          >
            {{ t('settings.players.clearPassword') }}
          </DuiButton>
          <DuiButton
            v-if="drafts[u.id]!.delveUid"
            variant="ghost"
            size="sm"
            icon="x"
            @click="drafts[u.id]!.delveUid = null"
          >
            {{ t('settings.players.unlinkDelve') }}
          </DuiButton>
          <DuiButton
            variant="primary"
            size="sm"
            icon="check"
            :disabled="!isDirty(u)"
            :loading="busyId === u.id"
            @click="save(u)"
          >
            {{ t('app.common.save') }}
          </DuiButton>
        </div>
      </template>
    </div>
    <p v-if="players.length === 0" class="note">{{ t('settings.players.empty') }}</p>

    <div class="user-card add-card">
      <h3 class="add-title">{{ t('settings.players.addHeading') }}</h3>
      <div class="user-grid">
        <DuiField :label="t('settings.players.name')">
          <DuiTextField v-model="newName" data-testid="new-player-name" @enter="add" />
        </DuiField>
        <DuiField :label="t('settings.players.role')">
          <DuiSelect v-model="newRole" :options="roleOptions" />
        </DuiField>
        <DuiField :label="t('settings.players.password')">
          <DuiTextField v-model="newPassword" type="password" autocomplete="new-password" />
        </DuiField>
        <DuiField :label="t('settings.players.color')" class="color-field">
          <DuiColorPicker v-model="newColor" :presets="PLAYER_PALETTE" />
        </DuiField>
      </div>
      <div class="user-actions">
        <DuiButton
          variant="primary"
          size="sm"
          icon="user-plus"
          :disabled="!newName.trim()"
          @click="add"
        >
          {{ t('settings.players.add') }}
        </DuiButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.players-panel {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
}

.hint,
.note {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.top-actions {
  display: flex;
  justify-content: flex-end;
}

.top-buttons {
  display: flex;
  gap: var(--dui-space-2);
  flex: none;
}

.user-card {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  padding: var(--dui-space-3) var(--dui-space-4);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-lg);
  background: var(--dui-bg);
}

.gm-card {
  flex-direction: row;
  align-items: center;
}

.user-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--dui-space-2);
}

.user-name {
  font-weight: var(--dui-weight-semibold);
}

.remove {
  margin-left: auto;
}

.swatch {
  width: 0.875rem;
  height: 0.875rem;
  border-radius: 50%;
  flex: none;
  border: 1px solid var(--dui-border);
}

.user-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
  gap: var(--dui-space-3);
}

.color-field {
  grid-column: 1 / -1;
}

.user-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--dui-space-2);
}

.add-title {
  margin: 0;
  font-size: var(--dui-text-sm);
  font-weight: var(--dui-weight-semibold);
}
</style>
