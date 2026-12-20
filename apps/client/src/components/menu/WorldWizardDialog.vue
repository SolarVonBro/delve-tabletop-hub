<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { USER_ROLES, type UserRole, type WorldDocument } from '@delve/shared';
import {
  DuiBadge,
  DuiButton,
  DuiCheckbox,
  DuiColorPicker,
  DuiDialog,
  DuiDivider,
  DuiField,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  DuiSwitch,
  DuiTextArea,
  DuiTextField,
  pushToast,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import type { DelveAccountService } from '../../state/delveAccount';
import type { PackageHub } from '../../state/packageHub';
import {
  COVER_PRESETS,
  type CreateWorldPlayerInput,
  type WorldRepository,
} from '../../state/worldRepository';

const props = defineProps<{
  open: boolean;
  repo: WorldRepository;
  packages: PackageHub;
  delve: DelveAccountService;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  created: [payload: { world: WorldDocument; openImmediately: boolean }];
}>();

const { t, locale } = useI18n();

const TOTAL_STEPS = 5;
const step = ref(1);
const busy = ref(false);
const titleError = ref('');

// Step 1: Basics & Cover
const title = ref('');
const description = ref('');
const coverPresetId = ref<string>(COVER_PRESETS[0].id);
const uploadedCoverHash = ref<string | null>(null);
const uploadedCoverPreview = ref<string | null>(null);
const fileInputRef = ref<HTMLInputElement | null>(null);

// Step 2: Game System
const systemId = ref('pf2e');

// Step 3: Delve Link
const delveWorldId = ref<string>('');
const delveCampaignId = ref<string>('');
const delveRoomId = ref<string>('');

// Step 4: Players
const allowGuests = ref(false);
const players = ref<CreateWorldPlayerInput[]>([]);
const draftName = ref('');
const draftRole = ref<UserRole>(USER_ROLES.PLAYER);
const draftPassword = ref('');
const draftColor = ref('#82aee0');
const importingRoster = ref(false);

// Step 5: Starter content
const includeStarter = ref(true);

const PLAYER_PALETTE = ['#82aee0', '#7fbf8e', '#e5806f', '#c9b07a', '#a98bd9', '#dcae62'];

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return;
    step.value = 1;
    title.value = '';
    description.value = '';
    titleError.value = '';
    coverPresetId.value = COVER_PRESETS[0].id;
    uploadedCoverHash.value = null;
    uploadedCoverPreview.value = null;
    systemId.value = 'pf2e';
    delveWorldId.value = '';
    delveCampaignId.value = '';
    delveRoomId.value = '';
    allowGuests.value = false;
    players.value = [];
    draftName.value = '';
    draftRole.value = USER_ROLES.PLAYER;
    draftPassword.value = '';
    draftColor.value = PLAYER_PALETTE[0]!;
    includeStarter.value = true;
  },
);

const installedSystems = computed(() =>
  props.packages.listInstalledByKind('system').map((rec) => {
    const info = props.packages.getDisplayInfo(rec.manifest.id, locale.value, {
      name: rec.manifest.name,
      description: rec.manifest.description,
    });
    return {
      id: rec.manifest.id,
      version: rec.manifest.version,
      name: info.name,
      description: info.description,
      bundled: props.packages.isBundledSystem(rec.manifest.id),
    };
  }),
);

const selectedSystem = computed(
  () => installedSystems.value.find((s) => s.id === systemId.value) ?? installedSystems.value[0],
);

const delveWorldOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('app.wizard.delveNone') },
  ...props.delve.state.worlds.map((w) => ({
    value: w.id,
    label: w.name,
    description: t('app.account.roleLabel', { role: w.role }),
  })),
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

const roleOptions = computed<SelectOption<UserRole>[]>(() => [
  { value: USER_ROLES.PLAYER, label: t('app.common.playerRole') },
  { value: USER_ROLES.TRUSTED, label: t('app.common.trustedRole') },
  { value: USER_ROLES.ASSISTANT, label: t('app.common.assistantRole') },
]);

const stepNames = computed(() => [
  t('app.wizard.steps.basics'),
  t('app.wizard.steps.system'),
  t('app.wizard.steps.delve'),
  t('app.wizard.steps.players'),
  t('app.wizard.steps.starter'),
]);

const selectedDelveWorldName = computed(() => {
  if (!delveWorldId.value) return null;
  return (
    props.delve.state.worlds.find((w) => w.id === delveWorldId.value)?.name ?? delveWorldId.value
  );
});

function roleLabel(role: UserRole): string {
  if (role === USER_ROLES.ASSISTANT) return t('app.common.assistantRole');
  if (role === USER_ROLES.TRUSTED) return t('app.common.trustedRole');
  return t('app.common.playerRole');
}

function goNext(): void {
  if (step.value === 1 && !title.value.trim()) {
    titleError.value = t('app.wizard.validationTitle');
    return;
  }
  titleError.value = '';
  if (step.value < TOTAL_STEPS) step.value += 1;
}

function goBack(): void {
  if (step.value > 1) step.value -= 1;
}

async function onCoverFilePicked(ev: Event): Promise<void> {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const stored = await props.repo.storeCoverImage(bytes, file.type || 'image/png', file.name);
    uploadedCoverHash.value = stored.hash;
    uploadedCoverPreview.value = stored.url;
  } catch (err) {
    pushToast({
      tone: 'danger',
      title: err instanceof Error ? err.message : String(err),
    });
  }
}

function clearUploadedCover(): void {
  uploadedCoverHash.value = null;
  uploadedCoverPreview.value = null;
}

function addPlayer(): void {
  const name = draftName.value.trim();
  if (!name) return;
  players.value = [
    ...players.value,
    {
      name,
      role: draftRole.value,
      color: draftColor.value,
      password: draftPassword.value || undefined,
      delveUid: null,
    },
  ];
  draftName.value = '';
  draftPassword.value = '';
  draftColor.value = PLAYER_PALETTE[players.value.length % PLAYER_PALETTE.length]!;
}

function removePlayer(idx: number): void {
  players.value = players.value.filter((_, i) => i !== idx);
}

async function importDelveRoster(): Promise<void> {
  if (!delveWorldId.value) return;
  importingRoster.value = true;
  try {
    const candidates = await props.delve.fetchRosterCandidates(
      delveWorldId.value,
      delveCampaignId.value || null,
    );
    const existingUids = new Set(players.value.map((p) => p.delveUid).filter(Boolean));
    let added = 0;
    for (const c of candidates) {
      if (existingUids.has(c.uid)) continue;
      players.value.push({
        name: c.name,
        role: c.isMaster ? USER_ROLES.ASSISTANT : USER_ROLES.PLAYER,
        color: PLAYER_PALETTE[(players.value.length + added) % PLAYER_PALETTE.length]!,
        delveUid: c.uid,
      });
      existingUids.add(c.uid);
      added += 1;
    }
    players.value = [...players.value];
    pushToast({ tone: 'success', title: t('app.wizard.importFromDelveDone', { count: added }) });
  } catch (err) {
    pushToast({
      tone: 'danger',
      title: err instanceof Error ? err.message : String(err),
    });
  } finally {
    importingRoster.value = false;
  }
}

async function submit(openImmediately: boolean): Promise<void> {
  if (!title.value.trim()) {
    step.value = 1;
    titleError.value = t('app.wizard.validationTitle');
    return;
  }
  busy.value = true;
  try {
    const world = await props.repo.createWorld({
      title: title.value.trim(),
      description: description.value.trim(),
      cover: uploadedCoverHash.value ? `asset:${uploadedCoverHash.value}` : coverPresetId.value,
      coverAssetHash: uploadedCoverHash.value,
      system: selectedSystem.value?.id ?? 'pf2e',
      systemVersion: selectedSystem.value?.version,
      allowGuests: allowGuests.value,
      includeStarterContent: includeStarter.value,
      locale: locale.value === 'en' ? 'en' : 'ru',
      delveWorldId: delveWorldId.value || null,
      delveWorldName: selectedDelveWorldName.value,
      delveCampaignId: delveCampaignId.value || null,
      delveRoomId: delveRoomId.value || null,
      players: players.value,
    });
    emit('update:open', false);
    emit('created', { world, openImmediately });
  } catch (err) {
    pushToast({
      tone: 'danger',
      title: err instanceof Error ? err.message : String(err),
    });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('app.wizard.title')"
    :description="t('app.wizard.stepIndicator', { current: step, total: TOTAL_STEPS })"
    size="lg"
    @update:open="emit('update:open', $event)"
  >
    <div class="stepper" role="list">
      <button
        v-for="(label, idx) in stepNames"
        :key="idx"
        type="button"
        class="step-pill"
        :class="{ active: step === idx + 1, done: step > idx + 1 }"
        :disabled="idx + 1 > step && !title.trim()"
        @click="step = idx + 1"
      >
        <span class="step-num">{{ idx + 1 }}</span>
        <span class="step-label">{{ label }}</span>
      </button>
    </div>

    <!-- Step 1: Basics & Cover -->
    <div v-if="step === 1" class="step-body">
      <DuiTextField
        v-model="title"
        :label="t('app.wizard.worldTitle')"
        :placeholder="t('app.wizard.worldTitlePlaceholder')"
        :error="titleError"
        required
        autofocus
        @update:model-value="titleError = ''"
      />

      <DuiTextArea
        v-model="description"
        :label="t('app.wizard.worldDescription')"
        :placeholder="t('app.wizard.worldDescriptionPlaceholder')"
        :rows="3"
      />

      <DuiField :label="t('app.wizard.coverLabel')">
        <div class="cover-picker">
          <div class="preset-grid">
            <button
              v-for="preset in COVER_PRESETS"
              :key="preset.id"
              type="button"
              class="preset-swatch"
              :class="{ selected: !uploadedCoverHash && coverPresetId === preset.id }"
              :style="{ background: preset.gradient }"
              @click="
                clearUploadedCover();
                coverPresetId = preset.id;
              "
            >
              <span class="preset-name">{{ t(preset.key) }}</span>
            </button>
          </div>
          <div class="cover-upload-row">
            <input
              ref="fileInputRef"
              type="file"
              accept="image/*"
              class="dui-visually-hidden"
              @change="onCoverFilePicked"
            />
            <DuiButton variant="secondary" size="sm" icon="image" @click="fileInputRef?.click()">
              {{ t('app.wizard.coverUpload') }}
            </DuiButton>
            <DuiButton
              v-if="uploadedCoverHash"
              variant="ghost"
              size="sm"
              icon="x"
              @click="clearUploadedCover"
            >
              {{ t('app.wizard.coverClear') }}
            </DuiButton>
            <img
              v-if="uploadedCoverPreview"
              :src="uploadedCoverPreview"
              :alt="t('app.wizard.coverLabel')"
              class="cover-thumb"
            />
          </div>
        </div>
      </DuiField>
    </div>

    <!-- Step 2: Game System -->
    <div v-else-if="step === 2" class="step-body">
      <p class="step-hint">{{ t('app.wizard.systemHelp') }}</p>
      <div class="system-grid">
        <button
          v-for="sys in installedSystems"
          :key="sys.id"
          type="button"
          class="system-option"
          :class="{ selected: systemId === sys.id }"
          @click="systemId = sys.id"
        >
          <div class="sys-head">
            <strong class="sys-name">{{ sys.name }}</strong>
            <div class="sys-badges">
              <DuiBadge v-if="sys.id === 'pf2e'" tone="accent" size="sm">
                {{ t('app.common.recommended') }}
              </DuiBadge>
              <DuiBadge tone="neutral" size="sm">{{ `v${sys.version}` }}</DuiBadge>
            </div>
          </div>
          <p class="sys-desc">{{ sys.description }}</p>
        </button>
      </div>
    </div>

    <!-- Step 3: Delve Link -->
    <div v-else-if="step === 3" class="step-body">
      <p class="step-hint">{{ t('app.wizard.delveHelp') }}</p>

      <div v-if="!delve.state.user" class="info-box">
        <DuiIcon name="info" :size="18" />
        <span>{{ t('app.wizard.delveNotSignedIn') }}</span>
      </div>

      <template v-else>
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
    </div>

    <!-- Step 4: Players -->
    <div v-else-if="step === 4" class="step-body">
      <DuiSwitch
        v-model="allowGuests"
        :label="t('app.wizard.allowGuestsLabel')"
        :description="t('app.wizard.allowGuestsHint')"
      />

      <DuiDivider />

      <div v-if="delveWorldId && delve.state.user" class="roster-bar">
        <DuiButton
          variant="secondary"
          size="sm"
          icon="users"
          :loading="importingRoster"
          @click="importDelveRoster"
        >
          {{ t('app.wizard.importFromDelve') }}
        </DuiButton>
      </div>

      <div class="player-form">
        <DuiTextField
          v-model="draftName"
          :label="t('app.wizard.playerName')"
          :placeholder="t('app.wizard.playerNamePlaceholder')"
          size="sm"
          @keydown.enter.prevent="addPlayer"
        />
        <DuiSelect
          v-model="draftRole"
          :label="t('app.wizard.playerRole')"
          :options="roleOptions"
          size="sm"
        />
        <DuiTextField
          v-model="draftPassword"
          type="password"
          :label="t('app.wizard.playerPassword')"
          :placeholder="t('app.wizard.playerPasswordPlaceholder')"
          size="sm"
          @keydown.enter.prevent="addPlayer"
        />
        <DuiColorPicker v-model="draftColor" :label="t('app.wizard.playerColor')" size="sm" />
        <div class="player-add-btn">
          <DuiButton variant="secondary" size="sm" icon="user-plus" @click="addPlayer">
            {{ t('app.wizard.addPlayerButton') }}
          </DuiButton>
        </div>
      </div>

      <p v-if="players.length === 0" class="step-hint">{{ t('app.wizard.playersEmpty') }}</p>
      <ul v-else class="player-list">
        <li v-for="(p, idx) in players" :key="idx" class="player-row">
          <span class="color-dot" :style="{ background: p.color }" />
          <span class="player-row-name">{{ p.name }}</span>
          <DuiBadge tone="neutral" size="sm">{{ roleLabel(p.role) }}</DuiBadge>
          <DuiBadge v-if="p.delveUid" tone="info" size="sm" icon="link">{{
            t('app.worldConfig.tabs.delve')
          }}</DuiBadge>
          <DuiBadge
            :tone="p.password ? 'accent' : 'neutral'"
            size="sm"
            :icon="p.password ? 'lock' : 'lock-open'"
          >
            {{ p.password ? t('app.wizard.hasPasswordBadge') : t('app.wizard.noPasswordBadge') }}
          </DuiBadge>
          <DuiIconButton
            icon="trash-2"
            size="sm"
            :label="t('app.common.delete')"
            @click="removePlayer(idx)"
          />
        </li>
      </ul>
    </div>

    <!-- Step 5: Starter content & Summary -->
    <div v-else class="step-body">
      <DuiCheckbox
        v-model="includeStarter"
        :label="t('app.wizard.starterCheckbox')"
        :description="t('app.wizard.starterHint')"
      />

      <DuiDivider />

      <div class="summary-card">
        <h4 class="summary-heading">{{ t('app.wizard.summaryTitle') }}</h4>
        <dl class="summary-grid">
          <dt>{{ t('app.wizard.worldTitle') }}</dt>
          <dd>{{ title }}</dd>
          <dt>{{ t('app.wizard.summarySystem') }}</dt>
          <dd>{{ selectedSystem?.name }}</dd>
          <dt>{{ t('app.wizard.summaryDelve') }}</dt>
          <dd>{{ selectedDelveWorldName || t('app.wizard.delveNone') }}</dd>
          <dt>{{ t('app.wizard.summaryPlayers') }}</dt>
          <dd class="dui-tabular">{{ players.length }}</dd>
          <dt>{{ t('app.wizard.summaryGuests') }}</dt>
          <dd>{{ allowGuests ? t('app.common.enabled') : t('app.common.disabled') }}</dd>
          <dt>{{ t('app.wizard.summaryStarter') }}</dt>
          <dd>{{ includeStarter ? t('app.common.enabled') : t('app.common.disabled') }}</dd>
        </dl>
      </div>
    </div>

    <template #footer>
      <div class="wizard-footer">
        <DuiButton v-if="step > 1" variant="ghost" icon="arrow-left" @click="goBack">
          {{ t('app.common.back') }}
        </DuiButton>
        <div class="footer-right">
          <DuiButton variant="ghost" @click="emit('update:open', false)">
            {{ t('app.common.cancel') }}
          </DuiButton>
          <DuiButton
            v-if="step < TOTAL_STEPS"
            variant="primary"
            icon-end="arrow-right"
            @click="goNext"
          >
            {{ t('app.common.next') }}
          </DuiButton>
          <template v-else>
            <DuiButton variant="secondary" :loading="busy" @click="submit(false)">
              {{ t('app.wizard.createOnly') }}
            </DuiButton>
            <DuiButton variant="primary" icon="play" :loading="busy" @click="submit(true)">
              {{ t('app.wizard.createAndOpen') }}
            </DuiButton>
          </template>
        </div>
      </div>
    </template>
  </DuiDialog>
</template>

<style scoped>
.stepper {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-1-5);
  margin-bottom: var(--dui-space-5);
}

.step-pill {
  display: inline-flex;
  align-items: center;
  gap: var(--dui-space-1-5);
  padding: var(--dui-space-1) var(--dui-space-2-5);
  border-radius: var(--dui-radius-full);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
  cursor: pointer;
}

.step-pill.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-text);
}

.step-pill.done {
  color: var(--dui-text-secondary);
}

.step-num {
  display: inline-grid;
  place-items: center;
  width: 1.125rem;
  height: 1.125rem;
  border-radius: 50%;
  background: var(--dui-raised);
  font-variant-numeric: tabular-nums;
  font-weight: var(--dui-weight-semibold);
}

.step-pill.active .step-num {
  background: var(--dui-accent);
  color: var(--dui-on-accent);
}

.step-body {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
}

.step-hint {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.cover-picker {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
}

.preset-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
  gap: var(--dui-space-2);
}

.preset-swatch {
  height: 4rem;
  border-radius: var(--dui-radius-md);
  border: 2px solid var(--dui-border);
  display: flex;
  align-items: flex-end;
  padding: var(--dui-space-2);
  cursor: pointer;
  text-align: left;
}

.preset-swatch.selected {
  border-color: var(--dui-accent);
  box-shadow: 0 0 0 1px var(--dui-accent);
}

.preset-name {
  font-size: var(--dui-text-xs);
  color: #e6e4e0;
  font-weight: var(--dui-weight-medium);
}

.cover-upload-row {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
}

.cover-thumb {
  height: 2.5rem;
  width: 4.5rem;
  object-fit: cover;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
}

.system-grid {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2-5);
}

.system-option {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1-5);
  padding: var(--dui-space-3-5, 0.875rem);
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  text-align: left;
  cursor: pointer;
}

.system-option.selected {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.sys-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--dui-space-2);
}

.sys-name {
  font-size: var(--dui-text-md);
  color: var(--dui-text);
}

.sys-badges {
  display: flex;
  gap: var(--dui-space-1-5);
}

.sys-desc {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.info-box {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2-5);
  padding: var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-sm);
}

.roster-bar {
  display: flex;
  justify-content: flex-start;
}

.player-form {
  display: grid;
  grid-template-columns: 1.2fr 0.9fr 1.2fr 0.8fr auto;
  gap: var(--dui-space-2);
  align-items: end;
}

@media (max-width: 760px) {
  .player-form {
    grid-template-columns: 1fr 1fr;
  }
}

.player-add-btn {
  display: flex;
  align-items: flex-end;
}

.player-list {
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
  gap: var(--dui-space-2);
  padding: var(--dui-space-2) var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
}

.color-dot {
  width: 0.75rem;
  height: 0.75rem;
  border-radius: 50%;
  flex: none;
}

.player-row-name {
  margin-right: auto;
  font-weight: var(--dui-weight-medium);
}

.summary-card {
  padding: var(--dui-space-4);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
}

.summary-heading {
  margin: 0 0 var(--dui-space-3);
  font-size: var(--dui-text-md);
}

.summary-grid {
  margin: 0;
  display: grid;
  grid-template-columns: 12rem 1fr;
  gap: var(--dui-space-2) var(--dui-space-4);
  font-size: var(--dui-text-sm);
}

.summary-grid dt {
  color: var(--dui-text-muted);
}

.summary-grid dd {
  margin: 0;
  color: var(--dui-text);
  font-weight: var(--dui-weight-medium);
}

.wizard-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  gap: var(--dui-space-2);
}

.footer-right {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  margin-left: auto;
}
</style>
