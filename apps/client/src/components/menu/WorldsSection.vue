<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import type { WorldDocument } from '@delve/shared';
import {
  DuiBadge,
  DuiButton,
  DuiEmptyState,
  DuiIcon,
  DuiTextField,
  confirmDialog,
  pushToast,
  useI18n,
} from '@delve/ui';
import type { DelveAccountService } from '../../state/delveAccount';
import type { PackageHub } from '../../state/packageHub';
import type { WorldRepository } from '../../state/worldRepository';
import WorldCard from './WorldCard.vue';
import WorldConfigDialog from './WorldConfigDialog.vue';
import WorldWizardDialog from './WorldWizardDialog.vue';

const props = defineProps<{
  repo: WorldRepository;
  packages: PackageHub;
  delve: DelveAccountService;
  isDesktop: boolean;
}>();

const emit = defineEmits<{
  openWorld: [world: WorldDocument];
  startTrial: [];
  openJoin: [roomCodeOrUrl: string];
}>();

const { t, locale } = useI18n();

const worlds = shallowRef<WorldDocument[]>([]);
const coverUrls = shallowRef<Record<string, string>>({});
const search = ref('');
const wizardOpen = ref(false);
const configWorld = shallowRef<WorldDocument | null>(null);
const configOpen = ref(false);
const importInputRef = ref<HTMLInputElement | null>(null);
const joinCodeInput = ref('');

const RELEASES_URL = 'https://github.com/SolarVonBro/delve-tabletop-hub/releases/latest';

async function loadWorlds(): Promise<void> {
  worlds.value = await props.repo.listWorlds();
  const nextUrls: Record<string, string> = {};
  for (const w of worlds.value) {
    if (w.coverAssetHash) {
      const url = await props.repo.getAssetObjectUrl(w.coverAssetHash);
      if (url) nextUrls[w.id] = url;
    }
  }
  coverUrls.value = nextUrls;
}

onMounted(() => {
  void loadWorlds();
});

watch(
  () => props.repo,
  () => {
    void loadWorlds();
  },
);

const filteredWorlds = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return worlds.value;
  return worlds.value.filter((w) => {
    const sys = systemName(w.system).toLowerCase();
    return (
      w.title.toLowerCase().includes(q) ||
      w.description.toLowerCase().includes(q) ||
      sys.includes(q)
    );
  });
});

function systemName(systemId: string): string {
  return props.packages.getDisplayInfo(systemId, locale.value).name;
}

function triggerDownload(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function handleBackupOrExport(world: WorldDocument, isBackup: boolean): Promise<void> {
  try {
    const res = await props.repo.exportWorld(world.id);
    const stamp = new Date().toISOString().slice(0, 10);
    const name = isBackup
      ? res.filename.replace(/\.delveworld\.zip$/, `-${stamp}.delveworld.zip`)
      : res.filename;
    triggerDownload(res.bytes, name);
    pushToast({ tone: 'success', title: t('app.worlds.backupToast', { file: name }) });
  } catch (err) {
    pushToast({ tone: 'danger', title: err instanceof Error ? err.message : String(err) });
  }
}

async function handleImportFile(ev: Event): Promise<void> {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const res = await props.repo.importWorld(bytes);
    await loadWorlds();
    pushToast({
      tone: 'success',
      title: t('app.worlds.importSuccess', {
        title: res.world.title,
        docs: res.documentsImported,
        assets: res.assetsImported,
      }),
    });
  } catch (err) {
    pushToast({
      tone: 'danger',
      title: t('app.worlds.importError', {
        error: err instanceof Error ? err.message : String(err),
      }),
    });
  }
}

async function handleDelete(world: WorldDocument): Promise<void> {
  const ok = await confirmDialog({
    title: t('app.worlds.deleteConfirmTitle', { title: world.title }),
    message: t('app.worlds.deleteConfirmBody'),
    confirmLabel: t('app.worlds.delete'),
    danger: true,
  });
  if (!ok) return;
  await props.repo.deleteWorld(world.id);
  await loadWorlds();
  pushToast({ tone: 'info', title: t('app.worlds.deletedToast', { title: world.title }) });
}

function handleConfigure(world: WorldDocument): void {
  configWorld.value = world;
  configOpen.value = true;
}

async function handleCreated(payload: {
  world: WorldDocument;
  openImmediately: boolean;
}): Promise<void> {
  await loadWorlds();
  if (payload.openImmediately) {
    emit('openWorld', payload.world);
  }
}

function submitJoin(): void {
  emit('openJoin', joinCodeInput.value.trim());
}

defineExpose({ reload: loadWorlds });
</script>

<template>
  <section class="section">
    <header class="section-head">
      <div>
        <h1 class="dui-title-lg section-title">{{ t('app.worlds.title') }}</h1>
        <p class="section-sub">{{ t('app.worlds.subtitle') }}</p>
      </div>
      <div class="head-actions">
        <input
          ref="importInputRef"
          type="file"
          accept=".zip,.delveworld"
          class="dui-visually-hidden"
          @change="handleImportFile"
        />
        <DuiButton variant="secondary" icon="upload" @click="importInputRef?.click()">
          {{ t('app.worlds.import') }}
        </DuiButton>
        <DuiButton
          variant="primary"
          icon="plus"
          data-tour="menu-create-world"
          @click="wizardOpen = true"
        >
          {{ t('app.worlds.create') }}
        </DuiButton>
      </div>
    </header>

    <!-- Browser mode: join card + explicit trial mode explanation -->
    <div v-if="!isDesktop" class="browser-cards">
      <div class="join-panel">
        <div class="panel-head">
          <DuiIcon name="log-in" :size="20" />
          <h2 class="dui-title-sm">{{ t('app.trial.joinCardTitle') }}</h2>
        </div>
        <p class="panel-text">{{ t('app.trial.joinCardBody') }}</p>
        <form class="join-form" @submit.prevent="submitJoin">
          <DuiTextField
            v-model="joinCodeInput"
            :placeholder="t('app.trial.joinPlaceholder')"
            icon="link"
          />
          <DuiButton type="submit" variant="primary" icon="arrow-right">
            {{ t('app.trial.joinButton') }}
          </DuiButton>
        </form>
      </div>

      <div class="trial-panel">
        <div class="panel-head">
          <DuiIcon name="triangle-alert" :size="20" />
          <h2 class="dui-title-sm">{{ t('app.trial.bannerTitle') }}</h2>
          <DuiBadge tone="warning" size="sm">{{ t('app.common.trialBadge') }}</DuiBadge>
        </div>
        <p class="panel-text">{{ t('app.trial.bannerBody') }}</p>
        <div class="trial-actions">
          <DuiButton variant="secondary" icon="play" @click="emit('startTrial')">
            {{ t('app.trial.tryButton') }}
          </DuiButton>
          <a class="download-link" :href="RELEASES_URL" target="_blank" rel="noopener">
            <DuiIcon name="download" :size="16" />
            <span>{{ t('app.trial.downloadDesktop') }}</span>
          </a>
        </div>
      </div>
    </div>

    <div v-if="worlds.length > 0" class="search-bar">
      <DuiTextField
        v-model="search"
        type="search"
        icon="search"
        clearable
        :placeholder="t('app.worlds.searchPlaceholder')"
      />
    </div>

    <div v-if="filteredWorlds.length > 0" class="worlds-grid">
      <WorldCard
        v-for="w in filteredWorlds"
        :key="w.id"
        :world="w"
        :system-name="systemName(w.system)"
        :cover-url="coverUrls[w.id] ?? null"
        @open="emit('openWorld', $event)"
        @configure="handleConfigure"
        @backup="handleBackupOrExport($event, true)"
        @export="handleBackupOrExport($event, false)"
        @delete="handleDelete"
      />
    </div>

    <DuiEmptyState
      v-else
      icon="globe"
      :title="t('app.worlds.emptyTitle')"
      :description="t('app.worlds.emptyDescription')"
    >
      <DuiButton
        variant="primary"
        icon="plus"
        data-tour="menu-create-world"
        @click="wizardOpen = true"
      >
        {{ t('app.worlds.create') }}
      </DuiButton>
      <DuiButton variant="secondary" icon="upload" @click="importInputRef?.click()">
        {{ t('app.worlds.import') }}
      </DuiButton>
    </DuiEmptyState>

    <WorldWizardDialog
      v-model:open="wizardOpen"
      :repo="repo"
      :packages="packages"
      :delve="delve"
      @created="handleCreated"
    />

    <WorldConfigDialog
      v-model:open="configOpen"
      :world="configWorld"
      :repo="repo"
      :delve="delve"
      @updated="loadWorlds"
    />
  </section>
</template>

<style scoped>
.section {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-6);
}

.section-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--dui-space-4);
  flex-wrap: wrap;
}

.section-title {
  margin: 0 0 var(--dui-space-1);
}

.section-sub {
  margin: 0;
  color: var(--dui-text-secondary);
}

.head-actions {
  display: flex;
  gap: var(--dui-space-2);
  flex-wrap: wrap;
}

.browser-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(21rem, 1fr));
  gap: var(--dui-space-4);
}

.join-panel,
.trial-panel {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  padding: var(--dui-space-4);
  border-radius: var(--dui-radius-lg);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
}

.trial-panel {
  border-color: var(--dui-warning-soft);
}

.panel-head {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  color: var(--dui-accent);
}

.panel-head h2 {
  margin: 0;
  color: var(--dui-text);
}

.panel-text {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
  line-height: var(--dui-leading-md);
}

.join-form {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: var(--dui-space-2);
  align-items: start;
}

.trial-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--dui-space-3);
  margin-top: auto;
}

.download-link {
  display: inline-flex;
  align-items: center;
  gap: var(--dui-space-1-5);
  color: var(--dui-accent);
  font-size: var(--dui-text-sm);
  text-decoration: none;
  font-weight: var(--dui-weight-medium);
}

.download-link:hover {
  text-decoration: underline;
}

.search-bar {
  max-width: 24rem;
}

.worlds-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(20rem, 1fr));
  gap: var(--dui-space-4);
}
</style>
