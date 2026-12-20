<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { USER_ROLES, type UserDocument, type UserRole, type WorldDocument } from '@delve/shared';
import {
  DuiBadge,
  DuiButton,
  DuiColorPicker,
  DuiDialog,
  DuiDivider,
  DuiField,
  DuiIconButton,
  DuiSelect,
  DuiSwitch,
  DuiTabs,
  DuiTextArea,
  DuiTextField,
  pushToast,
  useI18n,
  type SelectOption,
  type TabItem,
} from '@delve/ui';
import type { DelveAccountService } from '../../state/delveAccount';
import { COVER_PRESETS, type WorldRepository } from '../../state/worldRepository';

const props = defineProps<{
  open: boolean;
  world: WorldDocument | null;
  repo: WorldRepository;
  delve: DelveAccountService;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  updated: [world: WorldDocument];
}>();

const { t } = useI18n();

const activeTab = ref('general');
const busy = ref(false);
const title = ref('');
const description = ref('');
const coverPresetId = ref<string>(COVER_PRESETS[0].id);
const coverAssetHash = ref<string | null>(null);
const coverPreview = ref<string | null>(null);
const allowGuests = ref(false);
const delveWorldId = ref('');
const delveCampaignId = ref('');
const delveRoomId = ref('');
const users = ref<UserDocument[]>([]);

const newUserName = ref('');
const newUserRole = ref<UserRole>(USER_ROLES.PLAYER);
const newUserColor = ref('#82aee0');
const newUserPassword = ref('');
const fileInputRef = ref<HTMLInputElement | null>(null);

const tabs = computed<TabItem[]>(() => [
  { id: 'general', label: t('app.worldConfig.tabs.general'), icon: 'settings' },
  { id: 'players', label: t('app.worldConfig.tabs.players'), icon: 'users' },
  { id: 'delve', label: t('app.worldConfig.tabs.delve'), icon: 'link' },
]);

const roleOptions = computed<SelectOption<UserRole>[]>(() => [
  { value: USER_ROLES.PLAYER, label: t('app.common.playerRole') },
  { value: USER_ROLES.TRUSTED, label: t('app.common.trustedRole') },
  { value: USER_ROLES.ASSISTANT, label: t('app.common.assistantRole') },
]);

const delveWorldOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('app.wizard.delveNone') },
  ...props.delve.state.worlds.map((w) => ({ value: w.id, label: w.name })),
]);

const delveCampaignOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('app.wizard.delveCampaignNone') },
  ...props.delve.state.campaigns
    .filter((c) => !delveWorldId.value || c.worldId === delveWorldId.value)
    .map((c) => ({ value: c.id, label: c.name })),
]);

const delveRoomOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('app.wizard.delveRoomNone') },
  ...props.delve.state.rooms.map((r) => ({ value: r.id, label: r.name })),
]);

const nonGmUsers = computed(() => users.value.filter((u) => u.role !== USER_ROLES.GM));

watch(
  () => [props.open, props.world] as const,
  async ([isOpen, world]) => {
    if (!isOpen || !world) return;
    activeTab.value = 'general';
    title.value = world.title;
    description.value = world.description;
    coverAssetHash.value = world.coverAssetHash ?? null;
    coverPresetId.value = world.cover?.startsWith('preset:') ? world.cover : COVER_PRESETS[0].id;
    coverPreview.value = coverAssetHash.value
      ? await props.repo.getAssetObjectUrl(coverAssetHash.value)
      : null;
    allowGuests.value = world.allowGuests ?? true;
    delveWorldId.value = world.delveWorldId ?? '';
    delveCampaignId.value = world.delveCampaignId ?? '';
    delveRoomId.value = world.delveRoomId ?? '';
    users.value = await props.repo.listWorldUsers(world.id);
  },
  { immediate: true },
);

function roleLabel(role: UserRole): string {
  if (role === USER_ROLES.ASSISTANT) return t('app.common.assistantRole');
  if (role === USER_ROLES.TRUSTED) return t('app.common.trustedRole');
  return t('app.common.playerRole');
}

async function onCoverUpload(ev: Event): Promise<void> {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const stored = await props.repo.storeCoverImage(bytes, file.type || 'image/png', file.name);
  coverAssetHash.value = stored.hash;
  coverPreview.value = stored.url;
}

async function addUser(): Promise<void> {
  if (!props.world || !newUserName.value.trim()) return;
  const created = await props.repo.saveWorldUser(props.world.id, {
    name: newUserName.value.trim(),
    role: newUserRole.value,
    color: newUserColor.value,
    password: newUserPassword.value,
  });
  users.value = await props.repo.listWorldUsers(props.world.id);
  newUserName.value = '';
  newUserPassword.value = '';
  pushToast({
    tone: 'success',
    title: t('app.worldConfig.userAddedToast', { name: created.name }),
  });
}

async function clearUserPassword(u: UserDocument): Promise<void> {
  if (!props.world) return;
  await props.repo.saveWorldUser(props.world.id, {
    id: u.id,
    name: u.name,
    role: u.role,
    color: u.color,
    password: '',
  });
  users.value = await props.repo.listWorldUsers(props.world.id);
}

async function removeUser(u: UserDocument): Promise<void> {
  if (!props.world) return;
  await props.repo.deleteWorldUser(props.world.id, u.id);
  users.value = await props.repo.listWorldUsers(props.world.id);
  pushToast({ tone: 'info', title: t('app.worldConfig.userRemovedToast', { name: u.name }) });
}

async function save(): Promise<void> {
  if (!props.world) return;
  busy.value = true;
  try {
    const delveName = delveWorldId.value
      ? (props.delve.state.worlds.find((w) => w.id === delveWorldId.value)?.name ??
        props.world.delveWorldName ??
        delveWorldId.value)
      : null;
    const updated = await props.repo.updateWorld(props.world.id, {
      title: title.value.trim() || props.world.title,
      description: description.value.trim(),
      cover: coverAssetHash.value ? `asset:${coverAssetHash.value}` : coverPresetId.value,
      coverAssetHash: coverAssetHash.value,
      allowGuests: allowGuests.value,
      delveWorldId: delveWorldId.value || null,
      delveWorldName: delveName,
      delveCampaignId: delveCampaignId.value || null,
      delveRoomId: delveRoomId.value || null,
    });
    pushToast({ tone: 'success', title: t('app.worldConfig.savedToast') });
    emit('updated', updated);
    emit('update:open', false);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('app.worldConfig.title', { title: world?.title ?? '' })"
    size="lg"
    @update:open="emit('update:open', $event)"
  >
    <DuiTabs v-model="activeTab" :tabs="tabs" :label="t('app.worlds.configure')">
      <div v-if="activeTab === 'general'" class="tab-body">
        <DuiTextField v-model="title" :label="t('app.wizard.worldTitle')" required />
        <DuiTextArea v-model="description" :label="t('app.wizard.worldDescription')" :rows="3" />
        <DuiField :label="t('app.wizard.coverLabel')">
          <div class="preset-grid">
            <button
              v-for="preset in COVER_PRESETS"
              :key="preset.id"
              type="button"
              class="preset-swatch"
              :class="{ selected: !coverAssetHash && coverPresetId === preset.id }"
              :style="{ background: preset.gradient }"
              @click="
                coverAssetHash = null;
                coverPreview = null;
                coverPresetId = preset.id;
              "
            >
              <span class="preset-name">{{ t(preset.key) }}</span>
            </button>
          </div>
          <div class="upload-row">
            <input
              ref="fileInputRef"
              type="file"
              accept="image/*"
              class="dui-visually-hidden"
              @change="onCoverUpload"
            />
            <DuiButton variant="secondary" size="sm" icon="image" @click="fileInputRef?.click()">
              {{ t('app.wizard.coverUpload') }}
            </DuiButton>
            <img
              v-if="coverPreview"
              :src="coverPreview"
              :alt="t('app.wizard.coverLabel')"
              class="thumb"
            />
          </div>
        </DuiField>
      </div>

      <div v-else-if="activeTab === 'players'" class="tab-body">
        <DuiSwitch
          v-model="allowGuests"
          :label="t('app.wizard.allowGuestsLabel')"
          :description="t('app.wizard.allowGuestsHint')"
        />
        <DuiDivider />
        <div class="add-row">
          <DuiTextField
            v-model="newUserName"
            :label="t('app.wizard.playerName')"
            :placeholder="t('app.wizard.playerNamePlaceholder')"
            size="sm"
            @keydown.enter.prevent="addUser"
          />
          <DuiSelect
            v-model="newUserRole"
            :label="t('app.wizard.playerRole')"
            :options="roleOptions"
            size="sm"
          />
          <DuiTextField
            v-model="newUserPassword"
            type="password"
            :label="t('app.wizard.playerPassword')"
            :placeholder="t('app.wizard.playerPasswordPlaceholder')"
            size="sm"
            @keydown.enter.prevent="addUser"
          />
          <DuiColorPicker v-model="newUserColor" :label="t('app.wizard.playerColor')" size="sm" />
          <DuiButton variant="secondary" size="sm" icon="user-plus" @click="addUser">
            {{ t('app.wizard.addPlayerButton') }}
          </DuiButton>
        </div>

        <p v-if="nonGmUsers.length === 0" class="muted">{{ t('app.wizard.playersEmpty') }}</p>
        <ul v-else class="user-list">
          <li v-for="u in nonGmUsers" :key="u.id" class="user-item">
            <span class="dot" :style="{ background: u.color }" />
            <span class="uname">{{ u.name }}</span>
            <DuiBadge tone="neutral" size="sm">{{ roleLabel(u.role) }}</DuiBadge>
            <DuiBadge v-if="u.delveUid" tone="info" size="sm" icon="link">{{
              t('app.worldConfig.tabs.delve')
            }}</DuiBadge>
            <DuiBadge
              :tone="u.passwordHash ? 'accent' : 'neutral'"
              size="sm"
              :icon="u.passwordHash ? 'lock' : 'lock-open'"
            >
              {{
                u.passwordHash ? t('app.wizard.hasPasswordBadge') : t('app.wizard.noPasswordBadge')
              }}
            </DuiBadge>
            <DuiButton
              v-if="u.passwordHash"
              variant="ghost"
              size="sm"
              @click="clearUserPassword(u)"
            >
              {{ t('app.worldConfig.clearPassword') }}
            </DuiButton>
            <DuiIconButton
              icon="trash-2"
              size="sm"
              :label="t('app.common.delete')"
              @click="removeUser(u)"
            />
          </li>
        </ul>
      </div>

      <div v-else class="tab-body">
        <p class="muted">
          {{
            delveWorldId
              ? t('app.worldConfig.delveBound', {
                  name: world?.delveWorldName || delveWorldId,
                })
              : t('app.worldConfig.delveUnbound')
          }}
        </p>
        <template v-if="delve.state.user">
          <DuiSelect
            v-model="delveWorldId"
            :label="t('app.wizard.delveWorldLabel')"
            :options="delveWorldOptions"
          />
          <DuiSelect
            v-if="delveWorldId"
            v-model="delveCampaignId"
            :label="t('app.wizard.delveCampaignLabel')"
            :options="delveCampaignOptions"
          />
          <DuiSelect
            v-if="delve.state.rooms.length > 0"
            v-model="delveRoomId"
            :label="t('app.wizard.delveRoomLabel')"
            :options="delveRoomOptions"
          />
        </template>
        <p v-else class="muted">{{ t('app.wizard.delveNotSignedIn') }}</p>
      </div>
    </DuiTabs>

    <template #footer>
      <DuiButton variant="ghost" @click="emit('update:open', false)">
        {{ t('app.common.cancel') }}
      </DuiButton>
      <DuiButton variant="primary" icon="check" :loading="busy" @click="save">
        {{ t('app.common.save') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.tab-body {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
  padding-top: var(--dui-space-4);
}

.preset-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
  gap: var(--dui-space-2);
  margin-bottom: var(--dui-space-2);
}

.preset-swatch {
  height: 3.5rem;
  border-radius: var(--dui-radius-md);
  border: 2px solid var(--dui-border);
  display: flex;
  align-items: flex-end;
  padding: var(--dui-space-1-5) var(--dui-space-2);
  cursor: pointer;
}

.preset-swatch.selected {
  border-color: var(--dui-accent);
}

.preset-name {
  font-size: var(--dui-text-xs);
  color: #e6e4e0;
}

.upload-row {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
}

.thumb {
  height: 2.25rem;
  width: 4rem;
  object-fit: cover;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
}

.add-row {
  display: grid;
  grid-template-columns: 1.2fr 0.9fr 1.2fr 0.8fr auto;
  gap: var(--dui-space-2);
  align-items: end;
}

.muted {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.user-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1-5);
}

.user-item {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  padding: var(--dui-space-2) var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
}

.dot {
  width: 0.75rem;
  height: 0.75rem;
  border-radius: 50%;
}

.uname {
  margin-right: auto;
  font-weight: var(--dui-weight-medium);
}
</style>
