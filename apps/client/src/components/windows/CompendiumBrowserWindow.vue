<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ShallowRef } from 'vue';
import type { CompendiumPackDocument, GlobalSearchIndex, SearchHit } from '@delve/shared';
import {
  DuiBadge,
  DuiButton,
  DuiIcon,
  DuiSelect,
  DuiTextField,
  pushToast,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import { writeDragPayload } from '../../state/dragDrop';

export interface CompendiumBrowserHostApi {
  searchIdx: GlobalSearchIndex;
  revision: Readonly<ShallowRef<number>>;
  isGm: boolean;
  onImportEntry: (entry: SearchHit['entry']) => void;
  onOpenWorldEntry: (entry: SearchHit['entry']) => void;
}

const props = withDefaults(
  defineProps<{
    host: CompendiumBrowserHostApi;
    initialPackId?: string | null;
    windowId: string;
  }>(),
  {
    initialPackId: null,
  },
);

const { t } = useI18n();

const query = ref('');
const selectedPackId = ref<string>(props.initialPackId ?? '');
const selectedDocType = ref<string>('');
const selectedSource = ref<'' | 'world' | 'compendium'>(props.initialPackId ? 'compendium' : '');
const activeHitKey = ref<string | null>(null);

const packs = computed<CompendiumPackDocument[]>(() => {
  void props.host.revision.value;
  return props.host.searchIdx.listPacks();
});

const packOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('docs.compendium.allPacks') },
  ...packs.value.map((p) => ({ value: p.id, label: p.label })),
]);

const docTypeOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('docs.compendium.allTypes') },
  { value: 'Actor', label: t('docs.tabs.actors') },
  { value: 'Item', label: t('docs.tabs.items') },
  { value: 'JournalEntry', label: t('docs.tabs.journals') },
  { value: 'Scene', label: t('docs.tabs.scenes') },
  { value: 'Macro', label: t('docs.tabs.macros') },
  { value: 'RollTable', label: t('docs.tabs.tables') },
]);

const sourceOptions = computed<SelectOption<'' | 'world' | 'compendium'>[]>(() => [
  { value: '', label: t('docs.compendium.allSources') },
  { value: 'compendium', label: t('docs.compendium.sourceCompendium') },
  { value: 'world', label: t('docs.compendium.sourceWorld') },
]);

const hits = computed<SearchHit[]>(() => {
  void props.host.revision.value;
  return props.host.searchIdx.search(query.value, {
    packId: selectedPackId.value || undefined,
    documentTypes: selectedDocType.value ? [selectedDocType.value] : undefined,
    source: selectedSource.value || undefined,
    limit: 200,
  });
});

function hitKey(h: SearchHit): string {
  return `${h.entry.source}:${h.entry.packId ?? ''}:${h.entry.documentType}:${h.entry.id}`;
}

const activeHit = computed<SearchHit | null>(() => {
  if (hits.value.length === 0) return null;
  return hits.value.find((h) => hitKey(h) === activeHitKey.value) ?? hits.value[0] ?? null;
});

function handleImport(hit: SearchHit): void {
  props.host.onImportEntry(hit.entry);
  pushToast({
    tone: 'success',
    title: t('docs.compendium.importedToast', { name: hit.entry.name }),
  });
}

function onEntryDragStart(ev: DragEvent, hit: SearchHit): void {
  writeDragPayload(ev, {
    kind:
      hit.entry.source === 'compendium' ? 'CompendiumEntry' : (hit.entry.documentType as 'Item'),
    id: hit.entry.id,
    name: hit.entry.name,
    img: hit.entry.img ?? null,
    packId: hit.entry.packId,
    documentType: hit.entry.documentType,
  });
}
</script>

<template>
  <div class="comp-win">
    <div class="comp-filters">
      <DuiTextField
        v-model="query"
        type="search"
        icon="search"
        size="sm"
        clearable
        :placeholder="t('docs.compendium.searchPlaceholder')"
      />
      <div class="filter-row">
        <DuiSelect v-model="selectedPackId" :options="packOptions" size="sm" />
        <DuiSelect v-model="selectedDocType" :options="docTypeOptions" size="sm" />
        <DuiSelect v-model="selectedSource" :options="sourceOptions" size="sm" />
      </div>
    </div>

    <div class="comp-body">
      <div class="comp-list">
        <div v-if="hits.length === 0" class="comp-empty">{{ t('docs.compendium.empty') }}</div>
        <button
          v-for="hit in hits"
          :key="hitKey(hit)"
          type="button"
          class="comp-row"
          :class="{ active: activeHit && hitKey(activeHit) === hitKey(hit) }"
          draggable="true"
          @click="activeHitKey = hitKey(hit)"
          @dragstart="onEntryDragStart($event, hit)"
        >
          <div class="row-main">
            <strong class="row-name">{{ hit.entry.name }}</strong>
            <span v-if="hit.entry.altName" class="row-alt">{{ hit.entry.altName }}</span>
            <span v-if="hit.entry.subtitle" class="row-sub">{{ hit.entry.subtitle }}</span>
          </div>
          <DuiBadge :tone="hit.entry.source === 'world' ? 'accent' : 'neutral'">
            {{ hit.entry.documentType }}
          </DuiBadge>
        </button>
      </div>

      <aside class="comp-preview">
        <template v-if="activeHit">
          <div class="preview-head">
            <h3>{{ activeHit.entry.name }}</h3>
            <span v-if="activeHit.entry.altName" class="preview-alt">
              {{ activeHit.entry.altName }}
            </span>
          </div>

          <div class="preview-badges">
            <DuiBadge tone="accent">{{ activeHit.entry.documentType }}</DuiBadge>
            <DuiBadge>
              {{
                activeHit.entry.source === 'world'
                  ? t('docs.compendium.sourceWorld')
                  : t('docs.compendium.sourceCompendium')
              }}
            </DuiBadge>
            <DuiBadge v-for="tag in activeHit.entry.tags ?? []" :key="tag">
              {{ tag }}
            </DuiBadge>
          </div>

          <p v-if="activeHit.entry.subtitle" class="preview-sub">{{ activeHit.entry.subtitle }}</p>
          <p v-if="activeHit.entry.body" class="preview-body">{{ activeHit.entry.body }}</p>

          <div class="preview-actions">
            <DuiButton
              v-if="activeHit.entry.source === 'compendium' && host.isGm"
              variant="primary"
              icon="download"
              size="sm"
              @click="handleImport(activeHit)"
            >
              {{ t('docs.compendium.importToWorld') }}
            </DuiButton>
            <DuiButton
              v-else-if="activeHit.entry.source === 'world'"
              variant="primary"
              icon="external-link"
              size="sm"
              @click="host.onOpenWorldEntry(activeHit.entry)"
            >
              {{ t('docs.directory.open') }}
            </DuiButton>
          </div>
        </template>
        <div v-else class="comp-empty">
          <DuiIcon name="library" :size="20" />
          <span>{{ t('docs.compendium.selectEntryHint') }}</span>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.comp-win {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  color: var(--dui-text);
}

.comp-filters {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--dui-border);
  background: var(--dui-bg-elevated);
}

.filter-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.comp-body {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(240px, 1.1fr) 1fr;
}

.comp-list {
  overflow-y: auto;
  border-right: 1px solid var(--dui-border);
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.comp-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid transparent;
  background: var(--dui-bg);
  color: var(--dui-text);
  text-align: left;
  cursor: pointer;
}

.comp-row:hover {
  background: var(--dui-bg-elevated);
  border-color: var(--dui-border);
}

.comp-row.active {
  background: var(--dui-accent-soft);
  border-color: var(--dui-accent);
}

.row-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.row-name {
  font-size: var(--dui-text-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-alt,
.row-sub {
  font-size: 11px;
  color: var(--dui-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.comp-preview {
  overflow-y: auto;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.preview-head h3 {
  margin: 0;
  font-family: var(--dui-font-display, 'Cormorant Garamond', serif);
  font-size: var(--dui-text-2xl);
}

.preview-alt {
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}

.preview-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.preview-sub {
  margin: 0;
  font-weight: 600;
  color: var(--dui-accent);
  font-size: var(--dui-text-sm);
}

.preview-body {
  margin: 0;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
  line-height: 1.5;
}

.preview-actions {
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid var(--dui-border);
  display: flex;
  gap: 8px;
}

.comp-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 32px 12px;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
  text-align: center;
}
</style>
