<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { SearchHit } from '@delve/shared';
import { DuiBadge, DuiDialog, DuiIcon, DuiTextField, useI18n } from '@delve/ui';

const props = defineProps<{
  open: boolean;
  results: readonly SearchHit[];
  searchDurationMs: number;
  totalIndexed: number;
}>();

const emit = defineEmits<{
  close: [];
  query: [payload: { text: string; documentType: string | null }];
  select: [hit: SearchHit];
}>();

const { t } = useI18n();
const text = ref('');
const docType = ref<string | null>(null);
const selectedIndex = ref(0);

const filterPills = computed(() => [
  { id: null as string | null, label: t('docs.compendium.allTypes') },
  { id: 'Scene', label: t('docs.tabs.scenes') },
  { id: 'Actor', label: t('docs.tabs.actors') },
  { id: 'Item', label: t('docs.tabs.items') },
  { id: 'JournalEntry', label: t('docs.tabs.journals') },
  { id: 'Macro', label: t('docs.tabs.macros') },
]);

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      selectedIndex.value = 0;
      emit('query', { text: text.value, documentType: docType.value });
    }
  },
);

watch([text, docType], () => {
  selectedIndex.value = 0;
  emit('query', { text: text.value, documentType: docType.value });
});

function onKeyDown(ev: KeyboardEvent): void {
  if (ev.key === 'ArrowDown') {
    ev.preventDefault();
    selectedIndex.value = Math.min(Math.max(0, props.results.length - 1), selectedIndex.value + 1);
  } else if (ev.key === 'ArrowUp') {
    ev.preventDefault();
    selectedIndex.value = Math.max(0, selectedIndex.value - 1);
  } else if (ev.key === 'Enter' && props.results[selectedIndex.value]) {
    ev.preventDefault();
    emit('select', props.results[selectedIndex.value]!);
  }
}
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('docs.quickSearch.title')"
    size="md"
    initial-focus="input"
    @close="emit('close')"
  >
    <div class="qs-wrap" @keydown="onKeyDown">
      <DuiTextField
        v-model="text"
        type="search"
        icon="search"
        clearable
        :placeholder="t('docs.quickSearch.placeholder')"
      />

      <div class="qs-pills">
        <button
          v-for="pill in filterPills"
          :key="pill.id ?? 'all'"
          type="button"
          class="qs-pill"
          :class="{ active: docType === pill.id }"
          @click="docType = pill.id"
        >
          {{ pill.label }}
        </button>
        <span class="qs-stats">
          {{
            t('docs.quickSearch.stats', { total: totalIndexed, ms: searchDurationMs.toFixed(1) })
          }}
        </span>
      </div>

      <div class="qs-list">
        <div v-if="results.length === 0" class="qs-empty">
          <DuiIcon name="search" :size="18" />
          <span>{{ t('docs.quickSearch.noResults') }}</span>
        </div>
        <button
          v-for="(hit, idx) in results"
          :key="`${hit.entry.source}:${hit.entry.documentType}:${hit.entry.id}`"
          type="button"
          class="qs-item"
          :class="{ active: idx === selectedIndex }"
          @mouseenter="selectedIndex = idx"
          @click="emit('select', hit)"
        >
          <div class="qs-meta">
            <strong>{{ hit.entry.name }}</strong>
            <span v-if="hit.entry.altName || hit.entry.subtitle" class="qs-sub">
              {{ [hit.entry.altName, hit.entry.subtitle].filter(Boolean).join(' · ') }}
            </span>
          </div>
          <DuiBadge :tone="hit.entry.source === 'world' ? 'accent' : 'neutral'">
            {{ hit.entry.documentType }}
          </DuiBadge>
        </button>
      </div>

      <div class="qs-hint">{{ t('docs.quickSearch.hint') }}</div>
    </div>
  </DuiDialog>
</template>

<style scoped>
.qs-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.qs-pills {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.qs-pill {
  height: 24px;
  padding: 0 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  color: var(--dui-text-muted);
  font-size: 11px;
  cursor: pointer;
}

.qs-pill.active {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  border-color: var(--dui-accent);
}

.qs-stats {
  margin-left: auto;
  font-size: 11px;
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
}

.qs-list {
  max-height: 340px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.qs-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid transparent;
  background: var(--dui-bg);
  color: var(--dui-text);
  text-align: left;
  cursor: pointer;
}

.qs-item.active {
  background: var(--dui-accent-soft);
  border-color: var(--dui-accent);
}

.qs-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.qs-sub {
  font-size: 11px;
  color: var(--dui-text-muted);
}

.qs-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 24px 12px;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
}

.qs-hint {
  font-size: 11px;
  color: var(--dui-text-muted);
  text-align: right;
}
</style>
