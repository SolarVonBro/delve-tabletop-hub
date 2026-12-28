<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import type { ShallowRef } from 'vue';
import {
  OWNERSHIP_LEVELS,
  USER_ROLES,
  buildJournalToc,
  resolveOwnership,
  type JournalController,
  type JournalEntryDocument,
  type JournalPageDocument,
  type ParsedCheckEnricher,
  type ParsedDamageEnricher,
} from '@delve/shared';
import { resolveDelveImages, sanitizeDelveHtml } from '@delve/delve-sync';
import {
  DuiBadge,
  DuiButton,
  DuiEnrichedText,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiSegmented,
  DuiSpinner,
  DuiSwitch,
  DuiTextField,
  provideEnricherOrigin,
  pushToast,
  useEnricherHandlers,
  useI18n,
} from '@delve/ui';

const LazyTipTapEditor = defineAsyncComponent({
  loader: () => import('./TipTapJournalEditor.vue'),
  loadingComponent: DuiSpinner,
});

export interface JournalWindowHostApi {
  journalCtrl: JournalController;
  revision: Readonly<ShallowRef<number>>;
  isGm: boolean;
  viewerUserId: string;
  delveImageUrls: Readonly<ShallowRef<Record<string, string>>>;
  delveBound: Readonly<ShallowRef<boolean>>;
  onMutated: (entryId: string) => void;
  /** Called when a page becomes the visible page of this window (player clients may refresh it from the host). */
  onPageOpened?: (entryId: string, pageId: string) => void;
  onInlineRoll: (formula: string) => void;
  onUuidClick?: (uuid: string) => void;
  onOpenOwnership: (entryId: string) => void;
  onPublishToDelve?: (entryId: string) => void;
}

const props = withDefaults(
  defineProps<{
    host: JournalWindowHostApi;
    entryId: string;
    initialPageId?: string | null;
    readOnly?: boolean;
    windowId: string;
  }>(),
  {
    initialPageId: null,
    readOnly: false,
  },
);

const { t } = useI18n();
const enricherBus = useEnricherHandlers();

const mode = ref<'read' | 'edit'>('read');
const activePageId = ref<string | null>(props.initialPageId ?? null);

const viewer = computed(() => ({
  id: props.host.viewerUserId,
  role: props.host.isGm ? USER_ROLES.GM : USER_ROLES.PLAYER,
}));

const entry = computed<JournalEntryDocument | null>(() => {
  void props.host.revision.value;
  return props.host.journalCtrl.getEntry(props.entryId, viewer.value);
});

const canEditEntry = computed(() => !props.readOnly && props.host.isGm);

const toc = computed(() => (entry.value ? buildJournalToc(entry.value) : []));

watch(
  toc,
  (list) => {
    if (list.length === 0) {
      activePageId.value = null;
      return;
    }
    if (!activePageId.value || !list.some((item) => item.pageId === activePageId.value)) {
      activePageId.value = list[0]!.pageId;
    }
  },
  { immediate: true },
);

const activePage = computed<JournalPageDocument | null>(() => {
  if (!entry.value || !activePageId.value) return null;
  return entry.value.pages.find((p) => p.id === activePageId.value) ?? null;
});

const viewerIsOwner = computed(() => {
  const current = entry.value;
  const page = activePage.value;
  if (!current || !page) return false;
  return (
    resolveOwnership(page.ownership, viewer.value, current.ownership) >= OWNERSHIP_LEVELS.OWNER
  );
});

provideEnricherOrigin(
  () => {
    const current = entry.value;
    const page = activePage.value;
    return {
      ...(current?.id ?? props.entryId
        ? { journalEntryId: current?.id ?? props.entryId }
        : {}),
      ...(page?.id ? { pageId: page.id } : {}),
    };
  },
  () => false,
  () => false,
  () => viewerIsOwner.value,
);

const pageVisitKey = computed(() => {
  const current = entry.value;
  const page = activePage.value;
  return current && page ? `${current.id}\u0000${page.id}` : '';
});

watch(
  pageVisitKey,
  (key) => {
    if (!key) return;
    const split = key.indexOf('\u0000');
    const entryId = key.slice(0, split);
    const pageId = key.slice(split + 1);
    props.host.onPageOpened?.(entryId, pageId);
  },
  { immediate: true },
);

const modeOptions = computed(() => [
  { value: 'read', label: t('docs.journal.modeRead'), icon: 'book-open' },
  { value: 'edit', label: t('docs.journal.modeEdit'), icon: 'pencil' },
]);

const isDelveSynced = computed(() =>
  Boolean(entry.value?.delveSync && entry.value.delveSync.syncDirection !== 'none'),
);

const sanitizedPageHtml = computed(() => {
  const page = activePage.value;
  if (!page || page.type !== 'text') return '';
  const resolved = resolveDelveImages(
    page.content,
    (imageId) => props.host.delveImageUrls.value[imageId] ?? null,
  );
  return sanitizeDelveHtml(resolved);
});

const pdfViewerUrl = computed(() => {
  const page = activePage.value;
  if (!page || page.type !== 'pdf' || !page.src.trim()) return '';
  return page.pageNumber > 1 ? `${page.src.trim()}#page=${page.pageNumber}` : page.src.trim();
});

function pageIcon(type: JournalPageDocument['type']): string {
  switch (type) {
    case 'image':
      return 'image';
    case 'pdf':
      return 'file';
    case 'video':
      return 'film';
    default:
      return 'file-text';
  }
}

function addPage(type: JournalPageDocument['type']): void {
  if (!entry.value || !canEditEntry.value) return;
  const label = `${t(`docs.journal.pageTypes.${type}`)} ${entry.value.pages.length + 1}`;
  const created =
    type === 'text'
      ? props.host.journalCtrl.addPage(entry.value.id, { type: 'text', name: label, content: '' })
      : type === 'image'
        ? props.host.journalCtrl.addPage(entry.value.id, { type: 'image', name: label, src: '' })
        : type === 'pdf'
          ? props.host.journalCtrl.addPage(entry.value.id, { type: 'pdf', name: label, src: '' })
          : props.host.journalCtrl.addPage(entry.value.id, { type: 'video', name: label, src: '' });
  activePageId.value = created.id;
  mode.value = 'edit';
  props.host.onMutated(entry.value.id);
}

function renameEntry(name: string): void {
  if (!entry.value || !canEditEntry.value) return;
  props.host.journalCtrl.updateEntry(entry.value.id, { name });
  props.host.onMutated(entry.value.id);
}

function updateTextPage(patch: { name?: string; content?: string; level?: number }): void {
  if (!entry.value || !activePage.value || activePage.value.type !== 'text') return;
  props.host.journalCtrl.updateTextPage(entry.value.id, activePage.value.id, patch);
  props.host.onMutated(entry.value.id);
}

function updateMediaPage(patch: {
  name?: string;
  src?: string;
  caption?: string;
  pageNumber?: number;
  loop?: boolean;
  level?: number;
}): void {
  if (!entry.value || !activePage.value || activePage.value.type === 'text') return;
  props.host.journalCtrl.updateMediaPage(entry.value.id, activePage.value.id, patch);
  props.host.onMutated(entry.value.id);
}

function movePage(pageId: string, delta: -1 | 1): void {
  if (!entry.value || !canEditEntry.value) return;
  const idx = toc.value.findIndex((i) => i.pageId === pageId);
  if (idx < 0) return;
  const target = idx + delta;
  if (target < 0 || target >= toc.value.length) return;
  props.host.journalCtrl.reorderPage(entry.value.id, pageId, target);
  props.host.onMutated(entry.value.id);
}

function removePage(pageId: string): void {
  if (!entry.value || !canEditEntry.value) return;
  props.host.journalCtrl.removePage(entry.value.id, pageId);
  props.host.onMutated(entry.value.id);
}

function showToPlayers(): void {
  if (!entry.value) return;
  props.host.journalCtrl.showToPlayers(entry.value.id, {
    pageId: activePageId.value,
    shownByUserId: props.host.viewerUserId,
  });
  pushToast({ tone: 'info', title: t('docs.journal.shownToast') });
}

/**
 * Fallback handlers when JournalWindow is rendered standalone without a parent `provideEnricherHandlers`
 * (e.g., unit tests). When inside GameWorkspace, `DuiEnrichedText` routes directly through the global bus.
 */
function onFallbackInlineRoll(formula: string): void {
  if (!enricherBus?.onInlineRoll) props.host.onInlineRoll(formula);
}

function onFallbackCheck(_check: ParsedCheckEnricher): void {
  if (!enricherBus?.onCheck) props.host.onInlineRoll('1d20');
}

function onFallbackDamage(damage: ParsedDamageEnricher): void {
  if (!enricherBus?.onDamage) props.host.onInlineRoll(damage.formula);
}

function onFallbackUuid(uuid: string): void {
  if (!enricherBus?.onUuid) props.host.onUuidClick?.(uuid);
}
</script>

<template>
  <div v-if="entry" class="journal-win">
    <header class="journal-head">
      <div class="head-title">
        <DuiTextField
          v-if="mode === 'edit' && canEditEntry"
          :model-value="entry.name"
          size="sm"
          @update:model-value="renameEntry"
        />
        <strong v-else class="entry-name">{{ entry.name }}</strong>

        <DuiBadge v-if="isDelveSynced" tone="accent">
          <DuiIcon name="globe" :size="12" />
          <span>{{ t('docs.journal.delveSynced') }}</span>
        </DuiBadge>
      </div>

      <div class="head-actions">
        <DuiSegmented
          v-if="canEditEntry"
          v-model="mode"
          :options="modeOptions"
          size="sm"
          :label="t('docs.journal.modeRead')"
        />

        <DuiButton
          v-if="host.isGm"
          variant="secondary"
          icon="share-2"
          size="sm"
          @click="showToPlayers"
        >
          {{ t('docs.journal.showPlayers') }}
        </DuiButton>

        <DuiButton
          v-if="host.isGm && host.delveBound.value && !isDelveSynced && host.onPublishToDelve"
          variant="secondary"
          icon="globe"
          size="sm"
          @click="host.onPublishToDelve(entry.id)"
        >
          {{ t('docs.journal.delvePublish') }}
        </DuiButton>

        <DuiIconButton
          v-if="host.isGm"
          icon="key-round"
          size="sm"
          :label="t('docs.journal.ownershipBtn')"
          @click="host.onOpenOwnership(entry.id)"
        />
      </div>
    </header>

    <div class="journal-body">
      <aside class="toc-pane" :aria-label="t('docs.journal.tocHeading')">
        <div class="toc-head">{{ t('docs.journal.tocHeading') }}</div>

        <ul class="toc-list">
          <li
            v-for="item in toc"
            :key="item.pageId"
            class="toc-item"
            :class="{ active: item.pageId === activePageId }"
            :style="{ paddingLeft: `${8 + (item.level - 1) * 12}px` }"
            @click="activePageId = item.pageId"
          >
            <DuiIcon :name="pageIcon(item.type)" :size="14" />
            <span class="toc-name">{{ item.name }}</span>
            <span v-if="canEditEntry && mode === 'edit'" class="toc-edit-btns">
              <DuiIconButton
                icon="chevron-up"
                size="sm"
                :label="t('docs.journal.moveUp')"
                @click.stop="movePage(item.pageId, -1)"
              />
              <DuiIconButton
                icon="chevron-down"
                size="sm"
                :label="t('docs.journal.moveDown')"
                @click.stop="movePage(item.pageId, 1)"
              />
              <DuiIconButton
                icon="trash-2"
                size="sm"
                :label="t('docs.journal.removePage')"
                @click.stop="removePage(item.pageId)"
              />
            </span>
          </li>
        </ul>

        <div v-if="canEditEntry" class="toc-add">
          <DuiButton variant="secondary" icon="file-text" size="sm" @click="addPage('text')">
            {{ t('docs.journal.pageTypes.text') }}
          </DuiButton>
          <DuiButton variant="secondary" icon="image" size="sm" @click="addPage('image')">
            {{ t('docs.journal.pageTypes.image') }}
          </DuiButton>
          <DuiButton variant="secondary" icon="file" size="sm" @click="addPage('pdf')">
            {{ t('docs.journal.pageTypes.pdf') }}
          </DuiButton>
          <DuiButton variant="secondary" icon="film" size="sm" @click="addPage('video')">
            {{ t('docs.journal.pageTypes.video') }}
          </DuiButton>
        </div>
      </aside>

      <main class="page-pane">
        <div v-if="!activePage" class="empty-page">{{ t('docs.journal.noPages') }}</div>

        <template v-else-if="mode === 'edit' && canEditEntry">
          <div class="page-meta-row">
            <DuiTextField
              :model-value="activePage.name"
              :label="t('docs.journal.pageTitle')"
              size="sm"
              @update:model-value="
                activePage.type === 'text'
                  ? updateTextPage({ name: $event })
                  : updateMediaPage({ name: $event })
              "
            />
            <DuiNumberField
              :model-value="activePage.title.level"
              :label="t('docs.journal.pageLevel')"
              :min="1"
              :max="3"
              :step="1"
              size="sm"
              @update:model-value="
                $event !== null &&
                (activePage.type === 'text'
                  ? updateTextPage({ level: $event })
                  : updateMediaPage({ level: $event }))
              "
            />
          </div>

          <LazyTipTapEditor
            v-if="activePage.type === 'text'"
            :model-value="activePage.content"
            @update:model-value="updateTextPage({ content: $event })"
          />

          <div v-else-if="activePage.type === 'image'" class="media-editor">
            <DuiTextField
              :model-value="activePage.src"
              :label="t('docs.journal.mediaUrl')"
              size="sm"
              @update:model-value="updateMediaPage({ src: $event })"
            />
            <DuiTextField
              :model-value="activePage.caption"
              :label="t('docs.journal.imageCaption')"
              size="sm"
              @update:model-value="updateMediaPage({ caption: $event })"
            />
            <img
              v-if="activePage.src"
              :src="activePage.src"
              :alt="activePage.name"
              class="media-img"
            />
          </div>

          <div v-else-if="activePage.type === 'pdf'" class="media-editor">
            <DuiTextField
              :model-value="activePage.src"
              :label="t('docs.journal.mediaUrl')"
              size="sm"
              @update:model-value="updateMediaPage({ src: $event })"
            />
            <DuiNumberField
              :model-value="activePage.pageNumber"
              :label="t('docs.journal.pdfPage')"
              :min="1"
              :step="1"
              size="sm"
              @update:model-value="$event !== null && updateMediaPage({ pageNumber: $event })"
            />
          </div>

          <div v-else-if="activePage.type === 'video'" class="media-editor">
            <DuiTextField
              :model-value="activePage.src"
              :label="t('docs.journal.mediaUrl')"
              size="sm"
              @update:model-value="updateMediaPage({ src: $event })"
            />
            <DuiSwitch
              :model-value="activePage.loop"
              :label="t('docs.journal.videoLoop')"
              @update:model-value="updateMediaPage({ loop: $event })"
            />
          </div>
        </template>

        <template v-else>
          <h2 class="page-heading">{{ activePage.name }}</h2>

          <DuiEnrichedText
            v-if="activePage.type === 'text'"
            :content="sanitizedPageHtml"
            :is-gm="host.isGm"
            :viewer-is-owner="viewerIsOwner"
            class="journal-article"
            @inline-roll="onFallbackInlineRoll"
            @check="onFallbackCheck"
            @damage="onFallbackDamage"
            @uuid="onFallbackUuid"
          />

          <figure v-else-if="activePage.type === 'image'" class="media-figure">
            <img
              v-if="activePage.src"
              :src="activePage.src"
              :alt="activePage.name"
              class="media-img"
            />
            <p v-else class="empty-page">{{ t('docs.journal.emptyMedia') }}</p>
            <figcaption v-if="activePage.caption">{{ activePage.caption }}</figcaption>
          </figure>

          <div v-else-if="activePage.type === 'pdf'" class="media-frame-wrap">
            <iframe
              v-if="pdfViewerUrl"
              :src="pdfViewerUrl"
              :title="activePage.name"
              class="pdf-frame"
            />
            <p v-else class="empty-page">{{ t('docs.journal.emptyMedia') }}</p>
          </div>

          <div v-else-if="activePage.type === 'video'" class="media-frame-wrap">
            <video
              v-if="activePage.src"
              :src="activePage.src"
              :loop="activePage.loop"
              controls
              class="video-player"
            />
            <p v-else class="empty-page">{{ t('docs.journal.emptyMedia') }}</p>
          </div>
        </template>
      </main>
    </div>
  </div>
</template>

<style scoped>
.journal-win {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  color: var(--dui-text);
}

.journal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--dui-border);
  background: var(--dui-raised);
  flex-wrap: wrap;
}

.head-title,
.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.entry-name {
  font-family: var(--dui-font-heading, 'Cormorant Garamond', serif);
  font-size: var(--dui-text-xl);
}

.journal-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
}

.toc-pane {
  width: 210px;
  flex: none;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--dui-border);
  background: var(--dui-panel);
}

.toc-head {
  padding: 8px 10px;
  font-size: var(--dui-text-xs);
  font-weight: 600;
  color: var(--dui-text-muted);
  border-bottom: 1px solid var(--dui-border);
}

.toc-list {
  flex: 1 1 auto;
  overflow-y: auto;
  list-style: none;
  margin: 0;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.toc-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: var(--dui-radius-sm);
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
  cursor: pointer;
}

.toc-item:hover {
  background: var(--dui-raised);
  color: var(--dui-text);
}

.toc-item.active {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-weight: 600;
}

.toc-name {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.toc-edit-btns {
  display: inline-flex;
  align-items: center;
  gap: 1px;
}

.toc-add {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding: 8px;
  border-top: 1px solid var(--dui-border);
}

.page-pane {
  flex: 1 1 auto;
  min-width: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 18px;
}

.page-meta-row {
  display: grid;
  grid-template-columns: 1fr 120px;
  gap: 10px;
}

.page-heading {
  margin: 0;
  font-family: var(--dui-font-heading, 'Cormorant Garamond', serif);
  font-size: var(--dui-text-2xl);
  border-bottom: 1px solid var(--dui-border);
  padding-bottom: 6px;
}

.journal-article {
  font-family: var(--dui-font-text, Literata, Georgia, serif);
  font-size: var(--dui-text-md);
  line-height: 1.65;
}

.journal-article :deep(section.secret) {
  margin: 12px 0;
  padding: 10px 14px;
  border-left: 3px solid var(--dui-warning);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-warning-soft);
}

.journal-article :deep(.delve-inline-roll),
.journal-article :deep(.delve-check-btn),
.journal-article :deep(.delve-damage-btn) {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  margin: 0 2px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-family: var(--dui-font-ui, Inter, sans-serif);
  font-size: var(--dui-text-xs);
  font-weight: 600;
  cursor: pointer;
}

.journal-article :deep(.delve-uuid-link),
.journal-article :deep(.delve-mention) {
  color: var(--dui-accent);
  text-decoration: underline;
  cursor: pointer;
}

.media-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.media-figure {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.media-img {
  max-width: 100%;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border);
}

.media-frame-wrap {
  flex: 1 1 auto;
  min-height: 320px;
  display: flex;
}

.pdf-frame,
.video-player {
  width: 100%;
  min-height: 360px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-md);
  background: #000;
}

.empty-page {
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
}
</style>
