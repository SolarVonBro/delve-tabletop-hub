<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import type { CompendiumBrowserContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiEnrichedText,
  DuiNumberField,
  DuiSegmented,
  DuiSelect,
  DuiSpinner,
  DuiTextField,
  pushToast,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { RARITIES, type MagicTradition, type Rarity } from '../constants/index.js';
import { type CompendiumCategory, type Pf2eCompendiumEntry } from '../compendium/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import type { LazyPf2eCompendiumStore } from './lazyCompendiumStore.js';
import { getRarityLabel, getTraditionOptions } from './pf2eSheetHelpers.js';

const DELVE_DRAG_MIME = 'application/x-delve-drag';

const props = defineProps<{
  ctx: CompendiumBrowserContext;
  store: LazyPf2eCompendiumStore;
}>();

const contentLocale = ref<'ru' | 'en'>(props.ctx.locale.value);
const query = ref(props.ctx.initialQuery ?? '');
const category = ref<string>(props.ctx.initialCategory ?? '');
const rarity = ref<string>('');
const tradition = ref<string>('');
const minLevel = ref<number | null>(null);
const maxLevel = ref<number | null>(null);
const loading = ref(true);
const backendKind = ref<'sqlite-fts5' | 'memory'>(props.store.backendKind);
const results = ref<Pf2eCompendiumEntry[]>([]);
const totalMatches = ref(0);
const selectedId = ref<string | null>(null);

const loc = computed(() => props.ctx.locale.value);
const { t, has } = useI18n();

/** `npc` -> «Существо / NPC», `ancestry` -> «Родословная»; unknown categories stay as they are. */
function categoryLabel(category: string): string {
  if (has(`pf2e.itemTypes.${category}`)) return t(`pf2e.itemTypes.${category}`);
  if (has(`pf2e.actorTypes.${category}`)) return t(`pf2e.actorTypes.${category}`);
  return category;
}

const langOptions = [
  { value: 'ru', label: 'RU' },
  { value: 'en', label: 'EN' },
];

const categoryOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.browser.allCategories') },
  { value: 'npc', label: t('pf2e.browser.bestiaryNpc') },
  { value: 'hazard', label: t('pf2e.browser.hazards') },
  { value: 'vehicle', label: t('pf2e.browser.vehicles') },
  { value: 'spell', label: t('pf2e.common.spells') },
  { value: 'feat', label: t('pf2e.common.feats') },
  { value: 'weapon', label: t('pf2e.browser.weapons') },
  { value: 'armor', label: t('pf2e.browser.armor') },
  { value: 'shield', label: t('pf2e.browser.shields') },
  { value: 'equipment', label: t('pf2e.browser.equipment') },
  { value: 'consumable', label: t('pf2e.browser.consumables') },
  { value: 'backpack', label: t('pf2e.browser.containers') },
  { value: 'ancestry', label: t('pf2e.browser.ancestries') },
  { value: 'heritage', label: t('pf2e.browser.heritages') },
  { value: 'background', label: t('pf2e.browser.backgrounds') },
  { value: 'class', label: t('pf2e.browser.classes') },
  { value: 'condition', label: t('pf2e.browser.conditions') },
  { value: 'affliction', label: t('pf2e.browser.afflictions') },
]);

const rarityOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.browser.anyRarity') },
  ...RARITIES.map((r) => ({ value: r, label: getRarityLabel(r, loc.value) })),
]);

const traditionOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.browser.anyTradition') },
  ...getTraditionOptions(loc.value),
]);

const selectedSummary = computed<Pf2eCompendiumEntry | null>(() => {
  if (results.value.length === 0) return null;
  return results.value.find((e) => e.id === selectedId.value) ?? results.value[0] ?? null;
});

/** Search results are summaries; the full entry (texts, rules) comes from its segment. */
const selectedFull = shallowRef<Pf2eCompendiumEntry | null>(null);
const detailsLoading = ref(false);
const selectedEntry = computed<Pf2eCompendiumEntry | null>(() => {
  const summary = selectedSummary.value;
  if (!summary) return null;
  return selectedFull.value?.id === summary.id ? selectedFull.value : summary;
});

let detailsToken = 0;
watch(
  () => selectedSummary.value?.id ?? null,
  async (id) => {
    const token = ++detailsToken;
    const summary = selectedSummary.value;
    if (!id || !summary) return;
    if (!summary.partial) {
      selectedFull.value = summary;
      return;
    }
    detailsLoading.value = true;
    try {
      const full = await props.store.getEntry(id);
      if (token === detailsToken) selectedFull.value = full;
    } catch {
      // keep the summary
    } finally {
      if (token === detailsToken) detailsLoading.value = false;
    }
  },
  { immediate: true },
);

async function runSearch(): Promise<void> {
  loading.value = true;
  try {
    const res = await props.store.searchEntries({
      text: query.value.trim() || undefined,
      categories: category.value ? [category.value as CompendiumCategory] : undefined,
      rarities: rarity.value ? [rarity.value as Rarity] : undefined,
      tradition: (tradition.value as MagicTradition) || undefined,
      minLevel: minLevel.value ?? undefined,
      maxLevel: maxLevel.value ?? undefined,
      limit: 120,
    });
    results.value = res.entries;
    totalMatches.value = res.totalMatches;
    backendKind.value = res.backend;
    if (res.entries.length > 0 && !res.entries.some((e) => e.id === selectedId.value)) {
      selectedId.value = res.entries[0]!.id;
    }
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void runSearch();
});

watch([query, category, rarity, tradition, minLevel, maxLevel], () => {
  void runSearch();
});

function displayName(entry: Pf2eCompendiumEntry): string {
  return contentLocale.value === 'ru' ? entry.nameRu || entry.nameEn : entry.nameEn || entry.nameRu;
}

function displayDescHtml(entry: Pf2eCompendiumEntry): string {
  return contentLocale.value === 'ru'
    ? entry.descRu || entry.descEn || ''
    : entry.descEn || entry.descRu || '';
}

async function importSelected(spawnOnMap = false): Promise<void> {
  const entry = selectedEntry.value;
  if (!entry) return;
  const inst = await props.store.instantiateEntry(entry.id, contentLocale.value);
  if (!inst) return;
  if (inst.kind === 'Actor') {
    props.ctx.importActor(inst.doc);
    // The host announces the new token itself, so only a plain import gets a toast here.
    if (spawnOnMap) {
      props.ctx.spawnActorOnScene(inst.doc);
    } else {
      pushToast({
        tone: 'success',
        title: t('pf2e.browser.importedName', { name: inst.doc.name }),
      });
    }
  } else {
    props.ctx.importItem(inst.doc);
    pushToast({
      tone: 'success',
      title: t('pf2e.browser.importedName', { name: inst.doc.name }),
    });
  }
}

function onDragStart(ev: DragEvent, entry: Pf2eCompendiumEntry): void {
  if (!ev.dataTransfer) return;
  const payload = JSON.stringify({
    kind: 'CompendiumEntry',
    id: entry.id,
    name: displayName(entry),
    packId: 'pf2e-remaster',
    documentType: entry.documentType,
  });
  ev.dataTransfer.setData(DELVE_DRAG_MIME, payload);
  ev.dataTransfer.setData('text/plain', payload);
  ev.dataTransfer.effectAllowed = 'copy';
}
</script>

<template>
  <div class="pf2e-browser">
    <header class="pb-filters">
      <div class="pb-row">
        <DuiTextField
          v-model="query"
          :placeholder="t('pf2e.browser.searchPlaceholder')"
          size="sm"
        />
        <DuiSegmented
          v-model="contentLocale"
          :options="langOptions"
          :label="t('pf2e.browser.contentLanguage')"
          size="sm"
        />
        <DuiBadge :tone="backendKind === 'sqlite-fts5' ? 'success' : 'neutral'">
          {{ backendKind === 'sqlite-fts5' ? 'SQLite FTS5' : t('pf2e.browser.index') }} ·
          {{ totalMatches }}
        </DuiBadge>
      </div>

      <div class="pb-facets">
        <DuiSelect v-model="category" :options="categoryOptions" size="sm" />
        <DuiSelect v-model="rarity" :options="rarityOptions" size="sm" />
        <DuiSelect v-model="tradition" :options="traditionOptions" size="sm" />
        <DuiNumberField
          v-model="minLevel"
          :placeholder="t('pf2e.browser.minLv')"
          :min="-1"
          :max="25"
          size="sm"
        />
        <DuiNumberField
          v-model="maxLevel"
          :placeholder="t('pf2e.browser.maxLv')"
          :min="-1"
          :max="25"
          size="sm"
        />
      </div>
    </header>

    <div class="pb-split">
      <aside class="pb-list">
        <div v-if="loading" class="pb-center">
          <DuiSpinner />
        </div>
        <p v-else-if="results.length === 0" class="pf2e-muted pb-center">
          {{ t('pf2e.browser.noMatchingEntriesFound') }}
        </p>
        <button
          v-for="entry in results"
          v-else
          :key="entry.id"
          type="button"
          class="pb-item"
          :class="{ active: selectedEntry?.id === entry.id }"
          draggable="true"
          data-testid="pf2e-compendium-entry"
          @click="selectedId = entry.id"
          @dragstart="onDragStart($event, entry)"
        >
          <div class="pb-item-row">
            <img
              :src="resolvePf2eIcon(entry.img, entry.category)"
              :alt="displayName(entry)"
              class="pf2e-entity-icon"
              loading="lazy"
            />
            <div class="pb-item-text">
              <span class="pb-item-name">{{ displayName(entry) }}</span>
              <span class="pb-item-meta"
                >{{ categoryLabel(entry.category) }} · {{ t('pf2e.common.lv') }}
                {{ entry.level }}</span
              >
            </div>
          </div>
        </button>
      </aside>

      <main class="pb-preview">
        <template v-if="selectedEntry">
          <div class="pf2e-row-between">
            <div class="pf2e-row">
              <img
                :src="resolvePf2eIcon(selectedEntry.img, selectedEntry.category)"
                :alt="displayName(selectedEntry)"
                class="pf2e-entity-icon"
                style="width: 36px; height: 36px"
              />
              <div>
                <h3 class="pf2e-name-title">{{ displayName(selectedEntry) }}</h3>
                <span class="pf2e-muted">
                  {{ contentLocale === 'ru' ? selectedEntry.nameEn : selectedEntry.nameRu }} ·
                  {{ selectedEntry.source }}
                </span>
              </div>
            </div>
            <span class="pf2e-level-pill">
              {{ categoryLabel(selectedEntry.category) }} · {{ t('pf2e.common.lv') }}
              {{ selectedEntry.level }}
            </span>
          </div>

          <div class="pf2e-traits">
            <span class="pf2e-trait" :data-rarity="selectedEntry.rarity">{{
              getRarityLabel(selectedEntry.rarity, loc)
            }}</span>
            <span v-for="tr in selectedEntry.traits" :key="tr" class="pf2e-trait">{{ tr }}</span>
            <span v-for="trad in selectedEntry.traditions ?? []" :key="trad" class="pf2e-trait">
              {{ trad }}
            </span>
          </div>

          <div v-if="detailsLoading && selectedEntry.partial" class="pb-center">
            <DuiSpinner />
          </div>
          <DuiEnrichedText
            v-else
            :content="displayDescHtml(selectedEntry)"
            :is-gm="ctx.isGm"
            class="pb-desc"
          />

          <div v-if="selectedEntry.rules.length > 0" class="pf2e-muted">
            {{ t('pf2e.browser.builtInRules') }} {{ selectedEntry.rules.length }}
          </div>

          <div class="pb-actions">
            <DuiButton
              variant="primary"
              icon="download"
              size="sm"
              data-testid="pf2e-compendium-import"
              @click="importSelected(false)"
            >
              {{ t('pf2e.browser.importToWorld') }}
            </DuiButton>
            <DuiButton
              v-if="selectedEntry.documentType === 'Actor' && ctx.isGm"
              variant="secondary"
              icon="user-plus"
              size="sm"
              data-testid="pf2e-compendium-spawn"
              @click="importSelected(true)"
            >
              {{ t('pf2e.browser.importSpawnToken') }}
            </DuiButton>
          </div>
        </template>
      </main>
    </div>
  </div>
</template>

<style scoped>
.pf2e-browser {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--dui-panel);
  color: var(--dui-text);
}

.pb-filters {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--dui-border);
  background: var(--dui-raised);
}

.pb-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pb-row > :first-child {
  flex: 1 1 auto;
}

.pb-facets {
  display: grid;
  grid-template-columns: 1.3fr 1fr 1fr 0.7fr 0.7fr;
  gap: 6px;
}

.pb-split {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: 280px 1fr;
}

.pb-list {
  border-right: 1px solid var(--dui-border);
  overflow-y: auto;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.pb-center {
  display: flex;
  justify-content: center;
  padding: 20px;
}

.pb-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--dui-text);
  text-align: left;
  cursor: pointer;
}

.pb-item:hover {
  background: var(--dui-raised);
}

.pb-item.active {
  background: var(--dui-accent-soft);
  border-color: var(--dui-accent);
}

.pb-item-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.pb-item-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.pb-item-name {
  font-weight: 600;
  font-size: 0.84rem;
}

.pb-item-meta {
  font-size: 0.72rem;
  color: var(--dui-text-muted);
}

.pb-preview {
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pb-desc {
  margin: 0;
  line-height: 1.5;
  white-space: pre-wrap;
}

.pb-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid var(--dui-border);
}
</style>
