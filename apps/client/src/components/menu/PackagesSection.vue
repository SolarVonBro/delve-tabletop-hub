<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  localizeCatalogEntry,
  type CatalogPackageEntry,
  type CompatibilityIssue,
  type DelvePluginKind,
  type InstalledPluginRecord,
} from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiDialog,
  DuiEmptyState,
  DuiIcon,
  DuiTabs,
  DuiTextField,
  confirmDialog,
  pushToast,
  useI18n,
  type TabItem,
} from '@delve/ui';
import type { PackageHub } from '../../state/packageHub';

const props = defineProps<{
  kind: Extract<DelvePluginKind, 'system' | 'module'>;
  packages: PackageHub;
  catalogUrl?: string;
}>();

const { t, locale } = useI18n();

const activeTab = ref<'installed' | 'catalog'>('installed');
const search = ref('');
const zipInputRef = ref<HTMLInputElement | null>(null);
const urlDialogOpen = ref(false);
const manifestUrlInput = ref('');
const busyId = ref<string | null>(null);

const tabs = computed<TabItem[]>(() => [
  {
    id: 'installed',
    label: t('app.packages.tabInstalled'),
    icon: 'package',
    badge: installedList.value.length,
  },
  {
    id: 'catalog',
    label: t('app.packages.tabCatalog'),
    icon: 'globe',
    badge: catalogList.value.length,
  },
]);

onMounted(() => {
  if (props.packages.state.lastFetchedAt === null) {
    void props.packages.refreshCatalog(props.catalogUrl);
  }
});

const installedList = computed(() => {
  const q = search.value.trim().toLowerCase();
  return props.packages.listInstalledByKind(props.kind).filter((rec) => {
    if (!q) return true;
    const info = displayForInstalled(rec);
    return (
      info.name.toLowerCase().includes(q) ||
      info.description.toLowerCase().includes(q) ||
      rec.manifest.id.toLowerCase().includes(q) ||
      rec.manifest.author.toLowerCase().includes(q)
    );
  });
});

const catalogList = computed(() => {
  const q = search.value.trim().toLowerCase();
  return props.packages.listCatalogByKind(props.kind).filter((entry) => {
    if (!q) return true;
    const loc = localizeCatalogEntry(entry, locale.value);
    return (
      loc.name.toLowerCase().includes(q) ||
      loc.description.toLowerCase().includes(q) ||
      entry.id.toLowerCase().includes(q) ||
      entry.author.toLowerCase().includes(q) ||
      entry.tags.some((tag) => tag.toLowerCase().includes(q))
    );
  });
});

function displayForInstalled(rec: InstalledPluginRecord): { name: string; description: string } {
  return props.packages.getDisplayInfo(rec.manifest.id, locale.value, {
    name: rec.manifest.name,
    description: rec.manifest.description,
  });
}

function displayForCatalog(entry: CatalogPackageEntry): { name: string; description: string } {
  return localizeCatalogEntry(entry, locale.value);
}

function issueLabel(issue: CompatibilityIssue): string {
  switch (issue.code) {
    case 'CORE_TOO_OLD':
      return t('app.packages.issueCoreTooOld', { detail: issue.detail });
    case 'CORE_TOO_NEW':
      return t('app.packages.issueCoreTooNew', { detail: issue.detail });
    case 'MISSING_DEPENDENCY':
      return t('app.packages.issueMissingDep', { detail: issue.detail });
    case 'DEPENDENCY_VERSION_MISMATCH':
      return t('app.packages.issueDepMismatch', { detail: issue.detail });
    case 'CONFLICT':
      return t('app.packages.issueConflict', { detail: issue.detail });
  }
}

function catalogUpdateFor(rec: InstalledPluginRecord): CatalogPackageEntry | null {
  const entry = props.packages.getCatalogEntry(rec.manifest.id);
  if (!entry) return null;
  return props.packages.getCompatibility(entry).updateAvailable ? entry : null;
}

async function handleInstallOrUpdate(entry: CatalogPackageEntry): Promise<void> {
  busyId.value = entry.id;
  try {
    const res = await props.packages.installFromCatalog(entry);
    const loc = displayForCatalog(entry);
    pushToast({
      tone: 'success',
      title: res.updated
        ? t('app.packages.updateSuccess', { name: loc.name, version: res.record.manifest.version })
        : t('app.packages.installSuccess', {
            name: loc.name,
            version: res.record.manifest.version,
          }),
    });
  } catch (err) {
    pushToast({
      tone: 'danger',
      title: t('app.packages.installError', {
        error: err instanceof Error ? err.message : String(err),
      }),
    });
  } finally {
    busyId.value = null;
  }
}

async function handleUninstall(rec: InstalledPluginRecord): Promise<void> {
  const info = displayForInstalled(rec);
  const ok = await confirmDialog({
    title: t('app.packages.uninstallConfirmTitle', { name: info.name }),
    message: t('app.packages.uninstallConfirmBody'),
    confirmLabel: t('app.packages.uninstall'),
    danger: true,
  });
  if (!ok) return;
  await props.packages.uninstall(rec.manifest.id);
  pushToast({ tone: 'info', title: t('app.packages.uninstallSuccess', { name: info.name }) });
}

async function handleZipUpload(ev: Event): Promise<void> {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const rec = await props.packages.installFromZip(bytes);
    pushToast({
      tone: 'success',
      title: t('app.packages.installSuccess', {
        name: rec.manifest.name,
        version: rec.manifest.version,
      }),
    });
  } catch (err) {
    pushToast({
      tone: 'danger',
      title: t('app.packages.installError', {
        error: err instanceof Error ? err.message : String(err),
      }),
    });
  }
}

async function handleUrlSubmit(): Promise<void> {
  const url = manifestUrlInput.value.trim();
  if (!url) return;
  try {
    const rec = await props.packages.installFromUrl(url);
    urlDialogOpen.value = false;
    manifestUrlInput.value = '';
    pushToast({
      tone: 'success',
      title: t('app.packages.installSuccess', {
        name: rec.manifest.name,
        version: rec.manifest.version,
      }),
    });
  } catch (err) {
    pushToast({
      tone: 'danger',
      title: t('app.packages.installError', {
        error: err instanceof Error ? err.message : String(err),
      }),
    });
  }
}
</script>

<template>
  <section class="section">
    <header class="section-head">
      <div>
        <h1 class="dui-title-lg section-title">
          {{ kind === 'system' ? t('app.packages.systemsTitle') : t('app.packages.modulesTitle') }}
        </h1>
        <p class="section-sub">
          {{
            kind === 'system'
              ? t('app.packages.systemsSubtitle')
              : t('app.packages.modulesSubtitle')
          }}
        </p>
      </div>
      <div class="head-actions">
        <input
          ref="zipInputRef"
          type="file"
          accept=".zip"
          class="dui-visually-hidden"
          @change="handleZipUpload"
        />
        <DuiButton variant="secondary" size="sm" icon="upload" @click="zipInputRef?.click()">
          {{ t('app.packages.installZip') }}
        </DuiButton>
        <DuiButton variant="secondary" size="sm" icon="link" @click="urlDialogOpen = true">
          {{ t('app.packages.installUrl') }}
        </DuiButton>
        <DuiButton
          variant="ghost"
          size="sm"
          icon="refresh-cw"
          :loading="packages.state.busy"
          @click="packages.refreshCatalog(catalogUrl)"
        >
          {{ t('app.packages.refreshCatalog') }}
        </DuiButton>
      </div>
    </header>

    <div class="toolbar">
      <DuiTabs
        v-model="activeTab"
        :tabs="tabs"
        :label="kind === 'system' ? t('app.packages.systemsTitle') : t('app.packages.modulesTitle')"
      />
      <div class="search-box">
        <DuiTextField
          v-model="search"
          type="search"
          size="sm"
          icon="search"
          clearable
          :placeholder="t('app.packages.searchPlaceholder')"
        />
      </div>
    </div>

    <div v-if="activeTab === 'catalog' && packages.state.catalogError" class="notice">
      <DuiIcon name="info" :size="16" />
      <span>{{ t('app.packages.offlineNotice', { error: packages.state.catalogError }) }}</span>
    </div>

    <!-- Installed list -->
    <template v-if="activeTab === 'installed'">
      <div v-if="installedList.length > 0" class="pkg-list">
        <article v-for="rec in installedList" :key="rec.manifest.id" class="pkg-card">
          <div class="pkg-main">
            <div class="pkg-head">
              <h3 class="pkg-name">{{ displayForInstalled(rec).name }}</h3>
              <DuiBadge tone="neutral" size="sm">{{ `v${rec.manifest.version}` }}</DuiBadge>
              <DuiBadge v-if="packages.isBundledPackage(rec.manifest.id)" tone="accent" size="sm">
                {{ t('app.packages.bundledBadge') }}
              </DuiBadge>
              <DuiBadge
                v-if="packages.manager.checkCompatibility(rec.manifest.id).ok"
                tone="success"
                size="sm"
                icon="shield-check"
              >
                {{ t('app.packages.compatibleBadge') }}
              </DuiBadge>
              <DuiBadge v-else tone="danger" size="sm" icon="triangle-alert">
                {{ t('app.packages.incompatibleBadge') }}
              </DuiBadge>
              <DuiBadge v-if="catalogUpdateFor(rec)" tone="info" size="sm" icon="download">
                {{ t('app.packages.updateBadge', { version: catalogUpdateFor(rec)!.version }) }}
              </DuiBadge>
            </div>

            <p v-if="displayForInstalled(rec).description" class="pkg-desc">
              {{ displayForInstalled(rec).description }}
            </p>

            <div class="pkg-meta">
              <span v-if="rec.manifest.author">
                {{ t('app.packages.authorBy', { author: rec.manifest.author }) }}
              </span>
              <span>{{ t('app.packages.minCore', { version: rec.manifest.minCoreVersion }) }}</span>
              <span v-if="Object.keys(rec.manifest.dependencies).length">
                {{
                  t('app.packages.dependencies', {
                    list: Object.keys(rec.manifest.dependencies).join(', '),
                  })
                }}
              </span>
              <span v-if="rec.manifest.conflicts.length">
                {{ t('app.packages.conflicts', { list: rec.manifest.conflicts.join(', ') }) }}
              </span>
            </div>
          </div>

          <div class="pkg-actions">
            <DuiButton
              v-if="catalogUpdateFor(rec)"
              variant="primary"
              size="sm"
              icon="download"
              :loading="busyId === rec.manifest.id"
              @click="handleInstallOrUpdate(catalogUpdateFor(rec)!)"
            >
              {{ t('app.packages.update') }}
            </DuiButton>
            <DuiButton
              v-if="!packages.isBundledSystem(rec.manifest.id)"
              variant="ghost"
              size="sm"
              icon="trash-2"
              @click="handleUninstall(rec)"
            >
              {{ t('app.packages.uninstall') }}
            </DuiButton>
          </div>
        </article>
      </div>

      <DuiEmptyState
        v-else
        :icon="kind === 'system' ? 'swords' : 'puzzle'"
        :title="t('app.packages.emptyInstalled')"
      >
        <DuiButton variant="primary" icon="globe" @click="activeTab = 'catalog'">
          {{ t('app.packages.tabCatalog') }}
        </DuiButton>
      </DuiEmptyState>
    </template>

    <!-- GitHub Catalog list -->
    <template v-else>
      <div v-if="catalogList.length > 0" class="pkg-list">
        <article v-for="entry in catalogList" :key="entry.id" class="pkg-card">
          <div class="pkg-main">
            <div class="pkg-head">
              <h3 class="pkg-name">{{ displayForCatalog(entry).name }}</h3>
              <DuiBadge tone="neutral" size="sm">{{ `v${entry.version}` }}</DuiBadge>
              <DuiBadge v-if="entry.official" tone="accent" size="sm" icon="shield-check">
                {{ t('app.packages.officialBadge') }}
              </DuiBadge>
              <DuiBadge
                v-if="packages.getCompatibility(entry).installedVersion"
                tone="success"
                size="sm"
              >
                {{
                  t('app.packages.installedBadge', {
                    version: packages.getCompatibility(entry).installedVersion!,
                  })
                }}
              </DuiBadge>
            </div>

            <p class="pkg-desc">{{ displayForCatalog(entry).description }}</p>

            <div class="pkg-meta">
              <span v-if="entry.author">{{
                t('app.packages.authorBy', { author: entry.author })
              }}</span>
              <span>{{ t('app.packages.minCore', { version: entry.minCoreVersion }) }}</span>
              <span v-if="entry.languages.length">
                {{
                  t('app.packages.languages', { list: entry.languages.join(', ').toUpperCase() })
                }}
              </span>
            </div>

            <ul v-if="packages.getCompatibility(entry).issues.length" class="issue-list">
              <li
                v-for="(issue, idx) in packages.getCompatibility(entry).issues"
                :key="idx"
                class="issue-item"
              >
                <DuiIcon name="triangle-alert" :size="14" />
                <span>{{ issueLabel(issue) }}</span>
              </li>
            </ul>
          </div>

          <div class="pkg-actions">
            <DuiButton
              v-if="
                !packages.getCompatibility(entry).installedVersion ||
                packages.getCompatibility(entry).updateAvailable
              "
              variant="primary"
              size="sm"
              icon="download"
              :disabled="!packages.getCompatibility(entry).compatible"
              :loading="busyId === entry.id"
              @click="handleInstallOrUpdate(entry)"
            >
              {{
                packages.getCompatibility(entry).updateAvailable
                  ? t('app.packages.update')
                  : t('app.packages.install')
              }}
            </DuiButton>
          </div>
        </article>
      </div>

      <DuiEmptyState v-else icon="search" :title="t('app.packages.emptyCatalog')" />

      <p class="pr-note">{{ t('app.packages.prNote') }}</p>
    </template>

    <DuiDialog
      v-model:open="urlDialogOpen"
      :title="t('app.packages.installUrl')"
      :description="t('app.packages.installUrlPrompt')"
      size="sm"
    >
      <DuiTextField
        v-model="manifestUrlInput"
        type="url"
        icon="link"
        autofocus
        @keydown.enter.prevent="handleUrlSubmit"
      />
      <template #footer>
        <DuiButton variant="ghost" @click="urlDialogOpen = false">
          {{ t('app.common.cancel') }}
        </DuiButton>
        <DuiButton
          variant="primary"
          icon="download"
          :loading="packages.state.busy"
          @click="handleUrlSubmit"
        >
          {{ t('app.packages.install') }}
        </DuiButton>
      </template>
    </DuiDialog>
  </section>
</template>

<style scoped>
.section {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-5);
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

.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--dui-space-4);
  flex-wrap: wrap;
}

.search-box {
  width: 18rem;
  max-width: 100%;
}

.notice {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  padding: var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.pkg-list {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
}

.pkg-card {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--dui-space-4);
  padding: var(--dui-space-4);
  border-radius: var(--dui-radius-lg);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
}

.pkg-main {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
  min-width: 0;
}

.pkg-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--dui-space-2);
}

.pkg-name {
  margin: 0;
  font-size: var(--dui-text-lg);
  font-weight: var(--dui-weight-semibold);
}

.pkg-desc {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
  line-height: var(--dui-leading-md);
}

.pkg-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-3);
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}

.issue-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1);
}

.issue-item {
  display: inline-flex;
  align-items: center;
  gap: var(--dui-space-1-5);
  color: var(--dui-danger);
  font-size: var(--dui-text-xs);
}

.pkg-actions {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  flex: none;
}

.pr-note {
  margin: 0;
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}
</style>
