<script setup lang="ts">
import { DuiIcon } from '@delve/ui';
import { nextTick, ref, watch } from 'vue';
import type { SearchHit } from '@delve/shared';

const props = defineProps<{
  open: boolean;
  results: SearchHit[];
  searchDurationMs: number;
  totalIndexed: number;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'query', payload: { text: string; documentType: string | null }): void;
  (e: 'select', hit: SearchHit): void;
}>();

const queryText = ref('');
const selectedType = ref<string | null>(null);
const activeIndex = ref(0);
const inputEl = ref<HTMLInputElement | null>(null);

const TYPE_FILTERS: Array<{ id: string | null; label: string }> = [
  { id: null, label: 'Всё' },
  { id: 'Scene', label: 'Сцены' },
  { id: 'JournalEntry', label: 'Журналы' },
  { id: 'Actor', label: 'Акторы' },
  { id: 'RollTable', label: 'Таблицы' },
  { id: 'Cards', label: 'Колоды' },
  { id: 'Macro', label: 'Макросы' },
  { id: 'Item', label: 'Предметы' },
];

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      activeIndex.value = 0;
      emit('query', { text: queryText.value, documentType: selectedType.value });
      await nextTick();
      inputEl.value?.focus();
    }
  },
);

function onInput(): void {
  activeIndex.value = 0;
  emit('query', { text: queryText.value, documentType: selectedType.value });
}

function setFilter(docType: string | null): void {
  selectedType.value = docType;
  activeIndex.value = 0;
  emit('query', { text: queryText.value, documentType: docType });
}

function onKeyDown(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') {
    emit('close');
    return;
  }
  if (ev.key === 'ArrowDown') {
    ev.preventDefault();
    if (props.results.length > 0) {
      activeIndex.value = (activeIndex.value + 1) % props.results.length;
    }
    return;
  }
  if (ev.key === 'ArrowUp') {
    ev.preventDefault();
    if (props.results.length > 0) {
      activeIndex.value = (activeIndex.value - 1 + props.results.length) % props.results.length;
    }
    return;
  }
  if (ev.key === 'Enter' && props.results[activeIndex.value]) {
    ev.preventDefault();
    emit('select', props.results[activeIndex.value]!);
    emit('close');
  }
}
</script>

<template>
  <div v-if="open" class="qi-backdrop" @click.self="emit('close')">
    <div class="qi-modal" @keydown="onKeyDown">
      <div class="qi-input-row">
        <DuiIcon name="search" :size="18" />
        <input
          ref="inputEl"
          v-model="queryText"
          type="text"
          placeholder="Быстрый поиск по миру и компендиумам (RU / EN)..."
          @input="onInput"
        />
        <span class="perf-tag">
          {{ searchDurationMs.toFixed(2) }} мс · {{ totalIndexed }} записей
        </span>
      </div>

      <div class="qi-filters">
        <button
          v-for="f in TYPE_FILTERS"
          :key="f.id ?? 'all'"
          class="filter-pill"
          :class="{ active: selectedType === f.id }"
          @click="setFilter(f.id)"
        >
          {{ f.label }}
        </button>
      </div>

      <ul class="qi-list">
        <li
          v-for="(hit, idx) in results"
          :key="`${hit.entry.source}:${hit.entry.documentType}:${hit.entry.id}`"
          class="qi-item"
          :class="{ active: idx === activeIndex }"
          @mouseenter="activeIndex = idx"
          @click="
            emit('select', hit);
            emit('close');
          "
        >
          <div class="qi-main">
            <strong>{{ hit.entry.name }}</strong>
            <span v-if="hit.entry.altName" class="alt-name">({{ hit.entry.altName }})</span>
            <span v-if="hit.entry.subtitle" class="qi-sub">{{ hit.entry.subtitle }}</span>
          </div>
          <div class="qi-meta">
            <span class="type-badge">{{ hit.entry.documentType }}</span>
            <span class="src-badge">{{ hit.entry.source === 'world' ? 'Мир' : 'Компендиум' }}</span>
          </div>
        </li>
        <li v-if="results.length === 0" class="qi-empty">Ничего не найдено</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.qi-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(10, 10, 12, 0.68);
  backdrop-filter: blur(5px);
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 10vh;
  z-index: 60;
}

.qi-modal {
  width: min(640px, 94vw);
  background: var(--delve-surface);
  border: 1px solid var(--delve-accent);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
  color: var(--delve-text);
}

.qi-input-row {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.7rem 0.9rem;
  border-bottom: 1px solid var(--delve-border);
}

.qi-input-row input {
  flex: 1;
  background: transparent;
  border: none;
  color: var(--delve-text);
  font-size: 0.94rem;
  outline: none;
}

.perf-tag {
  font-size: 0.7rem;
  color: var(--delve-accent);
  white-space: nowrap;
}

.qi-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
  padding: 0.45rem 0.8rem;
  border-bottom: 1px solid var(--delve-border);
  background: var(--delve-bg);
}

.filter-pill {
  padding: 0.16rem 0.55rem;
  border-radius: 999px;
  border: 1px solid var(--delve-border);
  background: var(--delve-surface-elevated);
  color: var(--delve-text-muted);
  font-size: 0.72rem;
  cursor: pointer;
}

.filter-pill.active {
  border-color: var(--delve-accent);
  color: var(--delve-accent);
}

.qi-list {
  list-style: none;
  margin: 0;
  padding: 0.35rem 0;
  max-height: 46vh;
  overflow-y: auto;
}

.qi-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.6rem;
  padding: 0.48rem 0.9rem;
  cursor: pointer;
  font-size: 0.82rem;
}

.qi-item.active {
  background: rgba(201, 176, 122, 0.16);
}

.qi-main {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.35rem;
}

.alt-name,
.qi-sub {
  font-size: 0.74rem;
  color: var(--delve-text-muted);
}

.qi-meta {
  display: inline-flex;
  gap: 0.3rem;
  white-space: nowrap;
}

.type-badge,
.src-badge {
  font-size: 0.68rem;
  padding: 0.1rem 0.4rem;
  border-radius: 6px;
  border: 1px solid var(--delve-border);
  color: var(--delve-text-muted);
}

.type-badge {
  color: var(--delve-accent);
}

.qi-empty {
  padding: 1.1rem;
  text-align: center;
  color: var(--delve-text-muted);
  font-size: 0.82rem;
}
</style>
