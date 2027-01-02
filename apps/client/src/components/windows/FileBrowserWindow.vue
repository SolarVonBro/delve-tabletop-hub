<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  DuiButton,
  DuiEmptyState,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiSegmented,
  DuiTextField,
  pushToast,
  useI18n,
  useWindows,
} from '@delve/ui';
import {
  acceptsMedia,
  assetRef,
  mediaKindOf,
  type AcceptedMedia,
  type AssetLibrary,
  type AssetLibraryIndex,
  type LibraryFile,
  type LibraryFolder,
} from '../../state/assetLibrary';
import { writeDragPayload } from '../../state/dragDrop';
import { readUpload } from '../../state/mediaFiles';

export interface FileBrowserHostApi {
  library: AssetLibrary;
  objectUrl: (hash: string) => Promise<string | null>;
  isGm: boolean;
  /** Opens «Create scene from image» for an image file. */
  onCreateScene: (file: LibraryFile) => void;
}

/** Foundry `TilesLayer` browser: a picker with the size of a square in the pictures. */
export interface TileBrowserApi {
  /** How many pixels of a picture go for a square of the map. */
  readonly tileSize: number;
  setTileSize(size: number): void;
  /** Puts the file in the middle of the view. */
  place(file: LibraryFile): void;
}

const props = withDefaults(
  defineProps<{
    host: FileBrowserHostApi;
    windowId: string;
    /** Media kinds the picker offers; `all` in plain browsing. */
    accept?: AcceptedMedia;
    /** Pick mode: called with `asset:<hash>` when the user confirms a file. */
    onPick?: ((ref: string, file: LibraryFile) => void) | null;
    /** The tile browser: files are dragged to the map as tiles. */
    tiles?: TileBrowserApi | null;
  }>(),
  { accept: 'all', onPick: null, tiles: null },
);

const { t } = useI18n();
const windows = useWindows();

const index = shallowRef<AssetLibraryIndex>(props.host.library.snapshot());
const folderId = ref<string | null>(null);
const query = ref('');
const kind = ref<AcceptedMedia>(props.accept);
const selectedKey = ref<string | null>(null);
const uploading = ref(false);
const dragOver = ref(false);
const newFolderName = ref('');
const renaming = ref('');
const thumbs = shallowRef<Record<string, string>>({});
const fileInput = ref<HTMLInputElement | null>(null);

const PAGE = 120;
const shown = ref(PAGE);

let unsub: (() => void) | null = null;
onMounted(async () => {
  index.value = await props.host.library.load();
  unsub = props.host.library.onChange((next) => {
    index.value = next;
  });
});
onUnmounted(() => unsub?.());

const fileKey = (f: LibraryFile) => `${f.folderId ?? ''}:${f.hash}`;

const kindOptions = computed(() =>
  (['all', 'picture', 'image', 'audio', 'video'] as const)
    .filter(
      (k) =>
        k === props.accept || (k !== 'picture' && k !== 'all' && acceptsMedia(props.accept, k)),
    )
    .map((k) => ({ value: k, label: t(`files.kind.${k === 'picture' ? 'all' : k}`) })),
);

const uploadTypes = computed(() =>
  (['image', 'audio', 'video'] as const)
    .filter((k) => acceptsMedia(props.accept, k))
    .map((k) => `${k}/*`)
    .join(),
);

const folders = computed<LibraryFolder[]>(() => {
  void index.value;
  return props.host.library.childFolders(folderId.value);
});

const path = computed<LibraryFolder[]>(() => {
  void index.value;
  return props.host.library.folderPath(folderId.value);
});

const files = computed<LibraryFile[]>(() => {
  void index.value;
  return props.host.library.list({
    folderId: folderId.value,
    kind: kind.value,
    query: query.value,
  });
});

const visibleFiles = computed(() => files.value.slice(0, shown.value));

const selected = computed<LibraryFile | null>(
  () => files.value.find((f) => fileKey(f) === selectedKey.value) ?? null,
);

watch([folderId, query, kind], () => {
  shown.value = PAGE;
});

watch(selected, (f) => {
  renaming.value = f?.name ?? '';
});

// Thumbnails / previews: object URLs for visible images and the selected file only.
watch(
  [visibleFiles, selected],
  async () => {
    const want = new Set(
      visibleFiles.value.filter((f) => mediaKindOf(f.mimeType) === 'image').map((f) => f.hash),
    );
    if (selected.value) want.add(selected.value.hash);
    const next = { ...thumbs.value };
    let changed = false;
    for (const hash of want) {
      if (next[hash]) continue;
      const url = await props.host.objectUrl(hash);
      if (url) {
        next[hash] = url;
        changed = true;
      }
    }
    if (changed) thumbs.value = next;
  },
  { immediate: true },
);

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return t('files.sizeMb', { n: (bytes / (1024 * 1024)).toFixed(1) });
  return t('files.sizeKb', { n: Math.max(1, Math.round(bytes / 1024)) });
}

function iconFor(f: LibraryFile): string {
  const k = mediaKindOf(f.mimeType);
  return k === 'audio' ? 'music' : k === 'video' ? 'film' : k === 'image' ? 'image' : 'file';
}

async function uploadFiles(list: FileList | readonly File[] | null): Promise<void> {
  if (!list || list.length === 0 || !props.host.isGm) return;
  uploading.value = true;
  try {
    const uploads = await Promise.all(Array.from(list, readUpload));
    const res = await props.host.library.addFiles(uploads, folderId.value);
    if (res.added.length > 0) {
      pushToast({ title: t('files.uploaded', { n: res.added.length }), tone: 'success' });
      selectedKey.value = fileKey(res.added[0]!);
    }
    if (res.rejected.length > 0) {
      pushToast({ title: t('files.rejected', { list: res.rejected.join(', ') }), tone: 'warning' });
    }
  } catch (err) {
    pushToast({
      title: t('files.uploadFailed', { message: err instanceof Error ? err.message : String(err) }),
      tone: 'danger',
    });
  } finally {
    uploading.value = false;
    if (fileInput.value) fileInput.value.value = '';
  }
}

function onDrop(ev: DragEvent): void {
  dragOver.value = false;
  void uploadFiles(ev.dataTransfer?.files ?? null);
}

async function createFolder(): Promise<void> {
  const name = newFolderName.value.trim();
  if (!name) return;
  await props.host.library.createFolder(name, folderId.value);
  newFolderName.value = '';
}

async function deleteCurrentFolder(): Promise<void> {
  const id = folderId.value;
  if (!id) return;
  const parent = path.value.at(-2)?.id ?? null;
  await props.host.library.deleteFolder(id);
  folderId.value = parent;
}

async function commitRename(): Promise<void> {
  const f = selected.value;
  if (!f || !renaming.value.trim() || renaming.value === f.name) return;
  await props.host.library.renameFile(f.hash, f.folderId, renaming.value);
}

async function removeSelected(): Promise<void> {
  const f = selected.value;
  if (!f) return;
  await props.host.library.removeFile(f.hash, f.folderId);
  selectedKey.value = null;
}

async function copyRef(): Promise<void> {
  const f = selected.value;
  if (!f) return;
  try {
    await navigator.clipboard.writeText(assetRef(f.hash));
    pushToast({ title: t('files.refCopied'), tone: 'success' });
  } catch {
    pushToast({ title: assetRef(f.hash), tone: 'info' });
  }
}

function pick(file: LibraryFile | null = selected.value): void {
  if (!file || !props.onPick) return;
  props.onPick(assetRef(file.hash), file);
  void windows.close(props.windowId);
}

function onFileDragStart(ev: DragEvent, f: LibraryFile): void {
  writeDragPayload(ev, {
    kind: 'File',
    id: f.hash,
    name: f.name,
    ...(props.tiles ? { tileSize: props.tiles.tileSize } : {}),
  });
  // A text field takes the reference
  ev.dataTransfer?.setData('text/plain', assetRef(f.hash));
}
</script>

<template>
  <div
    class="fb"
    :class="{ 'is-drop': dragOver }"
    data-testid="file-browser"
    @dragover.prevent="host.isGm && (dragOver = true)"
    @dragleave.self="dragOver = false"
    @drop.prevent.stop="onDrop"
  >
    <header class="fb-toolbar">
      <DuiTextField
        v-model="query"
        size="sm"
        :placeholder="t('files.search')"
        data-testid="file-browser-search"
      />
      <DuiSegmented v-model="kind" :options="kindOptions" :label="t('files.kindLabel')" size="sm" />
      <template v-if="host.isGm">
        <input
          ref="fileInput"
          type="file"
          class="fb-hidden-input"
          multiple
          :accept="uploadTypes"
          data-testid="file-browser-input"
          @change="uploadFiles(($event.target as HTMLInputElement).files)"
        />
        <DuiButton
          size="sm"
          variant="primary"
          :loading="uploading"
          data-testid="file-browser-upload"
          @click="fileInput?.click()"
        >
          <DuiIcon name="upload" :size="14" />
          {{ t('files.upload') }}
        </DuiButton>
      </template>
    </header>

    <nav class="fb-path" :aria-label="t('files.pathLabel')">
      <button type="button" class="fb-crumb" @click="folderId = null">
        <DuiIcon name="hard-drive" :size="13" />
        {{ t('files.root') }}
      </button>
      <template v-for="f in path" :key="f.id">
        <DuiIcon name="chevron-right" :size="12" />
        <button type="button" class="fb-crumb" @click="folderId = f.id">{{ f.name }}</button>
      </template>
      <span class="fb-spacer" />
      <template v-if="host.isGm">
        <DuiTextField
          v-model="newFolderName"
          size="sm"
          :placeholder="t('files.newFolder')"
          data-testid="file-browser-folder-name"
          @keydown.enter="createFolder"
        />
        <DuiIconButton
          icon="folder-plus"
          size="sm"
          :label="t('files.createFolder')"
          :disabled="!newFolderName.trim()"
          @click="createFolder"
        />
        <DuiIconButton
          v-if="folderId"
          icon="trash-2"
          size="sm"
          :label="t('files.deleteFolder')"
          @click="deleteCurrentFolder"
        />
      </template>
    </nav>

    <div v-if="tiles" class="fb-tiles" data-testid="tile-browser">
      <DuiNumberField
        :model-value="tiles.tileSize"
        :label="t('files.tileSize')"
        :min="8"
        :max="1024"
        :step="1"
        size="sm"
        data-testid="tile-browser-size"
        @update:model-value="$event !== null && tiles.setTileSize($event)"
      />
      <p class="fb-hint">{{ t('files.tileHint') }}</p>
    </div>

    <div class="fb-body">
      <div class="fb-grid" role="listbox" :aria-label="t('files.listLabel')">
        <button
          v-for="f in query ? [] : folders"
          :key="`d:${f.id}`"
          type="button"
          class="fb-cell fb-folder"
          @dblclick="folderId = f.id"
          @click="folderId = f.id"
        >
          <span class="fb-thumb"><DuiIcon name="folder" :size="34" /></span>
          <span class="fb-name">{{ f.name }}</span>
        </button>
        <button
          v-for="f in visibleFiles"
          :key="fileKey(f)"
          type="button"
          role="option"
          class="fb-cell"
          :class="{ 'is-selected': fileKey(f) === selectedKey }"
          :aria-selected="fileKey(f) === selectedKey"
          :data-testid="`file-${f.hash.slice(0, 12)}`"
          draggable="true"
          @click="selectedKey = fileKey(f)"
          @dblclick="tiles ? tiles.place(f) : onPick ? pick(f) : undefined"
          @dragstart="onFileDragStart($event, f)"
        >
          <span class="fb-thumb">
            <img
              v-if="mediaKindOf(f.mimeType) === 'image' && thumbs[f.hash]"
              :src="thumbs[f.hash]"
              alt=""
              loading="lazy"
            />
            <DuiIcon v-else :name="iconFor(f)" :size="30" />
          </span>
          <span class="fb-name">{{ f.name }}</span>
        </button>
        <DuiButton
          v-if="files.length > shown"
          size="sm"
          variant="ghost"
          class="fb-more"
          @click="shown += PAGE"
        >
          {{ t('files.showMore', { n: files.length - shown }) }}
        </DuiButton>
        <DuiEmptyState
          v-if="files.length === 0 && (query || folders.length === 0)"
          class="fb-empty"
          icon="image"
          :title="query ? t('files.noMatches') : t('files.emptyTitle')"
          :description="host.isGm ? t('files.emptyHint') : ''"
        />
      </div>

      <aside class="fb-preview" :aria-label="t('files.previewLabel')">
        <template v-if="selected">
          <div class="fb-preview-media">
            <img
              v-if="mediaKindOf(selected.mimeType) === 'image' && thumbs[selected.hash]"
              :src="thumbs[selected.hash]"
              alt=""
            />
            <audio
              v-else-if="mediaKindOf(selected.mimeType) === 'audio' && thumbs[selected.hash]"
              :src="thumbs[selected.hash]"
              controls
              preload="none"
            />
            <video
              v-else-if="mediaKindOf(selected.mimeType) === 'video' && thumbs[selected.hash]"
              :src="thumbs[selected.hash]"
              controls
              muted
              preload="metadata"
            />
            <DuiIcon v-else :name="iconFor(selected)" :size="42" />
          </div>
          <DuiTextField
            v-model="renaming"
            size="sm"
            :label="t('files.name')"
            :disabled="!host.isGm"
            @blur="commitRename"
            @keydown.enter="commitRename"
          />
          <dl class="fb-meta">
            <dt>{{ t('files.type') }}</dt>
            <dd>{{ selected.mimeType }}</dd>
            <dt>{{ t('files.size') }}</dt>
            <dd>{{ formatSize(selected.size) }}</dd>
            <template v-if="selected.width && selected.height">
              <dt>{{ t('files.dimensions') }}</dt>
              <dd>{{ selected.width }} × {{ selected.height }}</dd>
            </template>
          </dl>
          <div class="fb-actions">
            <DuiButton
              v-if="onPick"
              size="sm"
              variant="primary"
              data-testid="file-browser-pick"
              @click="pick()"
            >
              {{ t('files.pick') }}
            </DuiButton>
            <DuiButton
              v-if="tiles"
              size="sm"
              variant="primary"
              data-testid="tile-browser-place"
              @click="tiles.place(selected)"
            >
              <DuiIcon name="plus" :size="14" />
              {{ t('files.placeTile') }}
            </DuiButton>
            <DuiButton
              v-if="host.isGm && !tiles && mediaKindOf(selected.mimeType) === 'image'"
              size="sm"
              variant="secondary"
              data-testid="file-browser-create-scene"
              @click="host.onCreateScene(selected)"
            >
              <DuiIcon name="map" :size="14" />
              {{ t('files.createScene') }}
            </DuiButton>
            <DuiButton size="sm" variant="ghost" @click="copyRef">
              <DuiIcon name="copy" :size="14" />
              {{ t('files.copyRef') }}
            </DuiButton>
            <DuiButton v-if="host.isGm" size="sm" variant="ghost" @click="removeSelected">
              <DuiIcon name="trash-2" :size="14" />
              {{ t('files.remove') }}
            </DuiButton>
          </div>
        </template>
        <p v-else class="fb-hint">{{ t('files.selectHint') }}</p>
      </aside>
    </div>
    <div v-if="dragOver" class="fb-drop-hint" aria-hidden="true">
      <DuiIcon name="upload" :size="28" />
      <span>{{ t('files.dropHint') }}</span>
    </div>
  </div>
</template>

<style scoped>
.fb {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: 100%;
  min-height: 0;
  padding: 10px;
  box-sizing: border-box;
}
.fb-toolbar,
.fb-path {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.fb-toolbar > :first-child {
  flex: 1 1 180px;
}
.fb-tiles {
  display: grid;
  grid-template-columns: 200px 1fr;
  gap: 12px;
  align-items: end;
}
.fb-tiles .fb-hint {
  margin: 0;
}
.fb-hidden-input {
  display: none;
}
.fb-path {
  font-size: 12px;
  color: var(--dui-text-muted);
}
.fb-crumb {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 0;
  background: none;
  color: var(--dui-text);
  font: inherit;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 4px;
}
.fb-crumb:hover {
  background: var(--dui-sunken);
}
.fb-spacer {
  flex: 1;
}
.fb-body {
  display: grid;
  grid-template-columns: 1fr 240px;
  gap: 10px;
  flex: 1;
  min-height: 0;
}
.fb-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  grid-auto-rows: max-content;
  gap: 8px;
  overflow: auto;
  align-content: start;
  padding: 2px;
}
.fb-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-items: stretch;
  padding: 6px;
  border: 1px solid var(--dui-border);
  border-radius: 8px;
  background: var(--dui-raised);
  color: var(--dui-text);
  cursor: pointer;
  font: inherit;
  text-align: left;
}
.fb-cell:hover {
  border-color: var(--dui-accent-soft-strong);
}
.fb-cell.is-selected {
  border-color: var(--dui-accent);
  box-shadow: 0 0 0 1px var(--dui-accent);
}
.fb-thumb {
  display: grid;
  place-items: center;
  aspect-ratio: 1;
  border-radius: 6px;
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  overflow: hidden;
}
.fb-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.fb-name {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fb-more,
.fb-empty {
  grid-column: 1 / -1;
}
.fb-preview {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: auto;
  border-left: 1px solid var(--dui-border);
  padding-left: 10px;
}
.fb-preview-media {
  display: grid;
  place-items: center;
  min-height: 140px;
  border-radius: 8px;
  background: var(--dui-sunken);
  overflow: hidden;
  color: var(--dui-text-muted);
}
.fb-preview-media img,
.fb-preview-media video {
  max-width: 100%;
  max-height: 220px;
}
.fb-preview-media audio {
  width: 100%;
}
.fb-meta {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 8px;
  margin: 0;
  font-size: 12px;
}
.fb-meta dt {
  color: var(--dui-text-muted);
}
.fb-meta dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.fb-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.fb-hint {
  color: var(--dui-text-muted);
  font-size: 12px;
}
.fb-drop-hint {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  border: 2px dashed var(--dui-accent);
  border-radius: 10px;
  background: color-mix(in srgb, var(--dui-raised) 85%, transparent);
  color: var(--dui-accent);
  pointer-events: none;
}
</style>
