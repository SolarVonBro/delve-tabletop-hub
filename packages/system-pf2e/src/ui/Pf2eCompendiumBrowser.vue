<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { CompendiumBrowserContext, CompendiumBrowserFilter } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiCheckbox,
  DuiEnrichedText,
  DuiIcon,
  DuiIconButton,
  DuiSegmented,
  DuiSelect,
  DuiSpinner,
  DuiTextField,
  DuiVirtualList,
  pushToast,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { RARITIES, type MagicTradition, type Rarity } from '../constants/index.js';
import {
  CORE_TRAIT_LABELS_RU,
  entryHasRussian,
  formatTraitLabel,
  normalizeCastingTimeSelection,
  normalizeRuEn,
  parseCastingTimeKey,
  type CompendiumActionCost,
  type CompendiumCategory,
  type CompendiumFacetCatalog,
  type CompendiumSearchQuery,
  type CompendiumSortBy,
  type CompendiumSpellArea,
  type CompendiumSpellCategory,
  type CompendiumSpellDefense,
  type Pf2eCompendiumEntry,
} from '../compendium/index.js';
import { itemDamageFormula } from '../damage/index.js';
import { itemCard } from '../hud/itemCards.js';
import { spellTemplate } from '../hud/spellCards.js';
import { loadSpell } from '../magic/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import type { LazyPf2eCompendiumStore } from './lazyCompendiumStore.js';
import {
  ACTION_CATEGORY_LABELS,
  ACTION_COST_OPTIONS,
  ARMOR_CATEGORY_LABELS,
  ARMOR_CATEGORY_LIST,
  ARMOR_GROUP_LABELS,
  ARMOR_GROUP_LIST,
  BESTIARY_QUICK_TRAITS,
  BROWSER_TABS,
  BROWSER_TAB_MAP,
  CONSUMABLE_CATEGORY_LABELS,
  CONSUMABLE_CATEGORY_LIST,
  CREATURE_SIZE_LABELS,
  FEAT_ANCESTRY_TRAITS,
  FEAT_CATEGORY_LABELS,
  FEAT_CATEGORY_LIST,
  FEAT_CLASS_TRAITS,
  SIZE_LIST,
  SKILL_LABELS_SIMPLE,
  SKILL_LIST,
  SPELL_AREA_LABELS,
  SPELL_CATEGORY_LABELS,
  SPELL_DEFENSE_LABELS,
  SPELL_TIME_OPTIONS,
  TRADITION_LIST,
  WEAPON_CATEGORY_LABELS,
  WEAPON_CATEGORY_LIST,
  WEAPON_GROUP_LABELS,
  WEAPON_GROUP_LIST,
  formatActionBadge,
  formatPriceCompact,
  tabForCategory,
  type BrowserTabId,
} from './compendiumBrowserConfig.js';
import { TRADITION_DISPLAY, getRarityLabel } from './pf2eSheetHelpers.js';

const DELVE_DRAG_MIME = 'application/x-delve-drag';
const SPELL_RANK_NUMBERS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const PAGE_SIZE = 250;
const LOAD_MORE_THRESHOLD = 30;
type TraitFilterState = 'neutral' | 'include' | 'exclude';

const props = defineProps<{
  ctx: CompendiumBrowserContext;
  store: LazyPf2eCompendiumStore;
}>();

const { t, has } = useI18n();
const loc = computed(() => props.ctx.locale.value);

// Active tab & global toolbar controls
const activeTab = ref<BrowserTabId>(
  props.ctx.initialTab && props.ctx.initialTab in BROWSER_TAB_MAP
    ? (props.ctx.initialTab as BrowserTabId)
    : props.ctx.initialCategory
      ? tabForCategory(props.ctx.initialCategory)
      : 'spells',
);
const contentLocale = ref<'ru' | 'en'>(props.ctx.locale.value);
const query = ref(props.ctx.initialQuery ?? '');
const sortBy = ref<CompendiumSortBy>('relevance');
const translationMode = ref<'all' | 'ru'>('all');

// Shared filters
const minLevel = ref<number | null>(null);
const maxLevel = ref<number | null>(null);
const selectedRarities = ref<Rarity[]>([]);
const selectedTraits = ref<string[]>([]);
/** Traits that keep an entry off the list. */
const omittedTraits = ref<string[]>([]);
const traitMode = ref<'and' | 'or'>('and');
const traitSearch = ref('');
const selectedSources = ref<string[]>([]);
const sourceSearch = ref('');

// Tab-specific filters
const selectedActionCosts = ref<CompendiumActionCost[]>([]);
const selectedCastingTimes = ref<string[]>([]);
const selectedActionCategories = ref<string[]>([]);
const selectedSkills = ref<string[]>([]);
const selectedSizes = ref<string[]>([]);
const selectedEquipmentCats = ref<CompendiumCategory[]>([]);
const selectedWeaponCategories = ref<string[]>([]);
const selectedWeaponGroups = ref<string[]>([]);
const selectedArmorCategories = ref<string[]>([]);
const selectedArmorGroups = ref<string[]>([]);
const weaponGroupSearch = ref('');
const armorGroupSearch = ref('');
const weaponArmorFilterMode = ref<'legacy' | 'foundry'>('foundry');
const selectedConsumableCategory = ref('');
const equipmentMagic = ref<'all' | 'magical' | 'alchemical' | 'mundane'>('all');
const minPriceGp = ref<number | null>(null);
const maxPriceGp = ref<number | null>(null);
const selectedFeatCategories = ref<string[]>([]);
const selectedFeatOriginTrait = ref('');
const hazardComplexity = ref<'all' | 'simple' | 'complex'>('all');
const minStealthDc = ref<number | null>(null);
const maxStealthDc = ref<number | null>(null);
const selectedSpellRanks = ref<number[]>([]);
const selectedTraditions = ref<MagicTradition[]>([]);
const selectedSpellCategories = ref<CompendiumSpellCategory[]>([]);
const selectedSpellDefenses = ref<CompendiumSpellDefense[]>([]);
const selectedSpellAreas = ref<CompendiumSpellArea[]>([]);
const selectedOtherCats = ref<CompendiumCategory[]>([]);

// Collapsible filter accordion state
const openGroups = ref<Record<string, boolean>>({
  level: true,
  rank: true,
  rarity: true,
  traits: true,
  traditions: true,
  spellType: true,
  defenseArea: false,
  actionCost: true,
  skill: false,
  size: true,
  equipmentType: true,
  weaponArmor: false,
  priceMagic: false,
  featCategory: true,
  hazardParams: true,
  otherCategory: true,
  source: false,
});

function toggleGroup(id: string): void {
  openGroups.value = { ...openGroups.value, [id]: !openGroups.value[id] };
}

// Runtime state & results
let disposed = false;
const loading = ref(true);
const loadingMore = ref(false);
const nextPageError = ref(false);
const catalogLoading = ref(false);
const backendKind = ref<'sqlite-fts5' | 'memory'>(props.store.backendKind);
const runtimeMode = ref<'worker' | 'inline'>(props.store.runtimeMode);
const elapsedMs = ref(0);
const results = shallowRef<Pf2eCompendiumEntry[]>([]);
const totalMatches = ref(0);
const selectedId = ref<string | null>(null);
const globalCatalog = shallowRef<CompendiumFacetCatalog>({
  totalCount: 0,
  translatedCount: 0,
  categoryCounts: {},
  sources: [],
  traits: [],
  traitLabels: CORE_TRAIT_LABELS_RU,
});
const tabCatalog = shallowRef<CompendiumFacetCatalog>({
  totalCount: 0,
  translatedCount: 0,
  categoryCounts: {},
  sources: [],
  traits: [],
  traitLabels: CORE_TRAIT_LABELS_RU,
});

const traitLabels = computed(() => tabCatalog.value.traitLabels ?? CORE_TRAIT_LABELS_RU);

function tabCount(tabId: BrowserTabId): number {
  const counts = globalCatalog.value.categoryCounts;
  return BROWSER_TAB_MAP[tabId].categories.reduce((sum, c) => sum + (counts[c] ?? 0), 0);
}

/** Hide the known-empty affliction filter while keeping it data-driven and deep-linkable. */
const visibleOtherCategories = computed<readonly CompendiumCategory[]>(() =>
  BROWSER_TAB_MAP.other.categories.filter((cat) => {
    if (cat !== 'affliction') return true;
    if (selectedOtherCats.value.includes(cat)) return true;
    return (globalCatalog.value.categoryCounts[cat] ?? 0) > 0;
  }),
);

function categoryLabel(cat: string): string {
  if (cat === 'rune') return t('pf2e.browser.runes');
  if (has(`pf2e.itemTypes.${cat}`)) return t(`pf2e.itemTypes.${cat}`);
  if (has(`pf2e.actorTypes.${cat}`)) return t(`pf2e.actorTypes.${cat}`);
  return cat;
}

function traitText(slug: string): string {
  return formatTraitLabel(slug, contentLocale.value, traitLabels.value);
}

function pickBi(pair: { ru: string; en: string }): string {
  return loc.value === 'ru' ? pair.ru : pair.en;
}

function pluralForm(count: number): 'one' | 'few' | 'many' {
  if (loc.value !== 'ru') return count === 1 ? 'one' : 'many';
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'one';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few';
  return 'many';
}

function castingTimeLabel(key: string): string {
  const parsed = parseCastingTimeKey(key);
  if (parsed.kind === 'special') {
    return t(`pf2e.browser.castingTime.${parsed.special}`);
  }
  if (parsed.kind === 'duration') {
    const unit = t(
      `pf2e.browser.castingTime.units.${parsed.unit}.${pluralForm(parsed.to)}`,
    );
    if (parsed.connector === 'to') {
      return t('pf2e.browser.castingTime.rangeTo', {
        from: parsed.from,
        to: parsed.to,
        unit,
      });
    }
    if (parsed.connector === 'or') {
      return t('pf2e.browser.castingTime.rangeOr', {
        from: parsed.from,
        to: parsed.to,
        unit,
      });
    }
    return t('pf2e.browser.castingTime.value', { n: parsed.from, unit });
  }
  return key.replace(/-/g, ' ');
}

const availableCastingTimes = computed<string[]>(() =>
  normalizeCastingTimeSelection(tabCatalog.value.castingTimes),
);
const hasExactCastingTimes = computed(() => availableCastingTimes.value.length > 0);
const castingTimeOptions = computed(() =>
  availableCastingTimes.value.map((value) => ({ value, label: castingTimeLabel(value) })),
);

function toggleCastingTime(key: string): void {
  // Ordinary exact-time selection never keeps the legacy action-cost filter active alongside it.
  selectedActionCosts.value = [];
  selectedCastingTimes.value = toggleIn(selectedCastingTimes.value, key);
}

function toggleLegacySpellTime(cost: CompendiumActionCost): void {
  selectedCastingTimes.value = [];
  selectedActionCosts.value = toggleIn(selectedActionCosts.value, cost);
}

function clearCastingTimeFilter(): void {
  selectedCastingTimes.value = [];
  selectedActionCosts.value = [];
}

function parseNullableNum(ev: Event): number | null {
  const raw = (ev.target as HTMLInputElement).value.trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function toggleIn<T>(list: T[], val: T): T[] {
  return list.includes(val) ? list.filter((x) => x !== val) : [...list, val];
}

function setTraitFilter(slug: string, state: TraitFilterState): void {
  const included = selectedTraits.value.filter((value) => value !== slug);
  const excluded = omittedTraits.value.filter((value) => value !== slug);
  if (state === 'include') included.push(slug);
  if (state === 'exclude') excluded.push(slug);
  selectedTraits.value = included;
  omittedTraits.value = excluded;
}

function traitFilterState(slug: string): TraitFilterState {
  if (selectedTraits.value.includes(slug)) return 'include';
  if (omittedTraits.value.includes(slug)) return 'exclude';
  return 'neutral';
}

function onTraitClick(slug: string): void {
  setTraitFilter(slug, traitFilterState(slug) === 'include' ? 'neutral' : 'include');
}

function onTraitContextMenu(slug: string): void {
  setTraitFilter(slug, traitFilterState(slug) === 'exclude' ? 'neutral' : 'exclude');
}

function toggleTraitExclude(slug: string): void {
  setTraitFilter(slug, traitFilterState(slug) === 'exclude' ? 'neutral' : 'exclude');
}

// Toolbar options
const langOptions = computed(() => [
  { value: 'ru', label: t('pf2e.browser.langBadgeRu') },
  { value: 'en', label: t('pf2e.browser.langBadgeEn') },
]);

const translationOptions = computed(() => [
  { value: 'all', label: t('pf2e.browser.allEntries') },
  { value: 'ru', label: t('pf2e.browser.onlyTranslated') },
]);

const traitModeOptions = computed(() => [
  { value: 'and', label: t('pf2e.browser.traitModeAnd') },
  { value: 'or', label: t('pf2e.browser.traitModeOr') },
]);

const sortOptions = computed<SelectOption<CompendiumSortBy>[]>(() => [
  { value: 'relevance', label: t('pf2e.browser.sortRelevance') },
  { value: 'name-asc', label: t('pf2e.browser.sortNameAsc') },
  { value: 'name-desc', label: t('pf2e.browser.sortNameDesc') },
  { value: 'level-asc', label: t('pf2e.browser.sortLevelAsc') },
  { value: 'level-desc', label: t('pf2e.browser.sortLevelDesc') },
  { value: 'price-asc', label: t('pf2e.browser.sortPriceAsc') },
  { value: 'price-desc', label: t('pf2e.browser.sortPriceDesc') },
]);

const magicOptions = computed<SelectOption<'all' | 'magical' | 'alchemical' | 'mundane'>[]>(() => [
  { value: 'all', label: t('pf2e.browser.magicAll') },
  { value: 'magical', label: t('pf2e.browser.magicMagical') },
  { value: 'alchemical', label: t('pf2e.browser.magicAlchemical') },
  { value: 'mundane', label: t('pf2e.browser.magicMundane') },
]);

const hazardComplexityOptions = computed<SelectOption<'all' | 'simple' | 'complex'>[]>(() => [
  { value: 'all', label: t('pf2e.browser.hazardAll') },
  { value: 'simple', label: t('pf2e.browser.hazardSimple') },
  { value: 'complex', label: t('pf2e.browser.hazardComplex') },
]);

interface EquipmentFilterOption {
  readonly value: string;
  readonly label: string;
  readonly searchText: string;
}

function buildCatalogOptions(
  order: readonly string[],
  present: readonly string[] | undefined,
  labels: Readonly<Record<string, { ru: string; en: string }>>,
): EquipmentFilterOption[] {
  if (!present) return [];
  const presentSet = new Set(present);
  const ordered = [
    ...order.filter((value) => presentSet.has(value)),
    ...[...presentSet].filter((value) => !order.includes(value)).sort((a, b) => a.localeCompare(b)),
  ];
  return ordered.map((value) => {
    const pair = labels[value];
    const label = pair ? pickBi(pair) : value;
    return {
      value,
      label,
      searchText: normalizeRuEn(`${value} ${pair?.ru ?? ''} ${pair?.en ?? ''}`),
    };
  });
}

function filterGroupOptions(
  options: readonly EquipmentFilterOption[],
  search: string,
): EquipmentFilterOption[] {
  const q = normalizeRuEn(search.trim());
  if (!q) return [...options];
  return options.filter((option) => option.searchText.includes(q));
}

function equipmentFilterLabel(
  value: string,
  labels: Readonly<Record<string, { ru: string; en: string }>>,
): string {
  const pair = labels[value];
  return pair ? pickBi(pair) : value;
}

const weaponCategoryOptions = computed<EquipmentFilterOption[]>(() =>
  buildCatalogOptions(
    WEAPON_CATEGORY_LIST,
    tabCatalog.value.weaponCategories,
    WEAPON_CATEGORY_LABELS,
  ),
);

const weaponGroupOptions = computed<EquipmentFilterOption[]>(() =>
  buildCatalogOptions(WEAPON_GROUP_LIST, tabCatalog.value.weaponGroups, WEAPON_GROUP_LABELS),
);

const armorCategoryOptions = computed<EquipmentFilterOption[]>(() =>
  buildCatalogOptions(
    ARMOR_CATEGORY_LIST,
    tabCatalog.value.armorCategories,
    ARMOR_CATEGORY_LABELS,
  ),
);

const armorGroupOptions = computed<EquipmentFilterOption[]>(() =>
  buildCatalogOptions(ARMOR_GROUP_LIST, tabCatalog.value.armorGroups, ARMOR_GROUP_LABELS),
);

const filteredWeaponGroupOptions = computed(() =>
  filterGroupOptions(weaponGroupOptions.value, weaponGroupSearch.value),
);
const filteredArmorGroupOptions = computed(() =>
  filterGroupOptions(armorGroupOptions.value, armorGroupSearch.value),
);

const weaponSelectedCount = computed(
  () => selectedWeaponCategories.value.length + selectedWeaponGroups.value.length,
);
const armorSelectedCount = computed(
  () => selectedArmorCategories.value.length + selectedArmorGroups.value.length,
);

type EquipmentFilterKind =
  | 'weaponCategory'
  | 'weaponGroup'
  | 'armorCategory'
  | 'armorGroup';

interface ActiveEquipmentFilterChip {
  readonly key: string;
  readonly kind: EquipmentFilterKind;
  readonly value: string;
  readonly label: string;
  readonly title: string;
}

const activeEquipmentFilterChips = computed<ActiveEquipmentFilterChip[]>(() => {
  const chips: ActiveEquipmentFilterChip[] = [];
  for (const value of selectedWeaponCategories.value) {
    const label = equipmentFilterLabel(value, WEAPON_CATEGORY_LABELS);
    chips.push({
      key: `weaponCategory:${value}`,
      kind: 'weaponCategory',
      value,
      label,
      title: `${t('pf2e.browser.weaponCategory')}: ${label}`,
    });
  }
  for (const value of selectedWeaponGroups.value) {
    const label = equipmentFilterLabel(value, WEAPON_GROUP_LABELS);
    chips.push({
      key: `weaponGroup:${value}`,
      kind: 'weaponGroup',
      value,
      label,
      title: `${t('pf2e.browser.weaponGroup')}: ${label}`,
    });
  }
  for (const value of selectedArmorCategories.value) {
    const label = equipmentFilterLabel(value, ARMOR_CATEGORY_LABELS);
    chips.push({
      key: `armorCategory:${value}`,
      kind: 'armorCategory',
      value,
      label,
      title: `${t('pf2e.browser.armorCategory')}: ${label}`,
    });
  }
  for (const value of selectedArmorGroups.value) {
    const label = equipmentFilterLabel(value, ARMOR_GROUP_LABELS);
    chips.push({
      key: `armorGroup:${value}`,
      kind: 'armorGroup',
      value,
      label,
      title: `${t('pf2e.browser.armorGroup')}: ${label}`,
    });
  }
  return chips;
});

function ensureEquipmentTypeSelected(type: 'weapon' | 'armor'): void {
  if (
    selectedEquipmentCats.value.length > 0 &&
    !selectedEquipmentCats.value.includes(type)
  ) {
    selectedEquipmentCats.value = [...selectedEquipmentCats.value, type];
  }
}

/** Keeps inaccessible weapon/armor selections out of hidden contradictory item-type filters. */
function pruneEquipmentSelectionsForTypes(categories: readonly string[]): void {
  if (categories.length === 0) return;
  if (!categories.includes('weapon')) {
    selectedWeaponCategories.value = [];
    selectedWeaponGroups.value = [];
  }
  if (!categories.includes('armor')) {
    selectedArmorCategories.value = [];
    selectedArmorGroups.value = [];
  }
}

function toggleEquipmentCategory(cat: CompendiumCategory): void {
  selectedEquipmentCats.value = toggleIn(selectedEquipmentCats.value, cat);
  pruneEquipmentSelectionsForTypes(selectedEquipmentCats.value);
}

function toggleWeaponCategory(value: string): void {
  // A weapon filter and an armor filter are mutually exclusive (they AND to empty in Foundry).
  selectedArmorCategories.value = [];
  selectedArmorGroups.value = [];
  ensureEquipmentTypeSelected('weapon');
  selectedWeaponCategories.value = toggleIn(selectedWeaponCategories.value, value);
}

function toggleWeaponGroup(value: string): void {
  selectedArmorCategories.value = [];
  selectedArmorGroups.value = [];
  ensureEquipmentTypeSelected('weapon');
  selectedWeaponGroups.value = toggleIn(selectedWeaponGroups.value, value);
}

function toggleArmorCategory(value: string): void {
  selectedWeaponCategories.value = [];
  selectedWeaponGroups.value = [];
  ensureEquipmentTypeSelected('armor');
  selectedArmorCategories.value = toggleIn(selectedArmorCategories.value, value);
}

function toggleArmorGroup(value: string): void {
  selectedWeaponCategories.value = [];
  selectedWeaponGroups.value = [];
  ensureEquipmentTypeSelected('armor');
  selectedArmorGroups.value = toggleIn(selectedArmorGroups.value, value);
}

function clearWeaponFilters(): void {
  selectedWeaponCategories.value = [];
  selectedWeaponGroups.value = [];
  weaponGroupSearch.value = '';
}

function clearArmorFilters(): void {
  selectedArmorCategories.value = [];
  selectedArmorGroups.value = [];
  armorGroupSearch.value = '';
}

function removeEquipmentFilter(kind: EquipmentFilterKind, value: string): void {
  if (kind === 'weaponCategory') {
    selectedWeaponCategories.value = selectedWeaponCategories.value.filter((v) => v !== value);
  } else if (kind === 'weaponGroup') {
    selectedWeaponGroups.value = selectedWeaponGroups.value.filter((v) => v !== value);
  } else if (kind === 'armorCategory') {
    selectedArmorCategories.value = selectedArmorCategories.value.filter((v) => v !== value);
  } else {
    selectedArmorGroups.value = selectedArmorGroups.value.filter((v) => v !== value);
  }
}

const consumableCategoryOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.browser.anyValue') },
  ...CONSUMABLE_CATEGORY_LIST.map((value) => ({
    value,
    label: pickBi(CONSUMABLE_CATEGORY_LABELS[value]),
  })),
]);

const featOriginOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.browser.anyValue') },
  ...FEAT_CLASS_TRAITS.map((slug) => ({
    value: slug,
    label: `${t('pf2e.browser.classesGroup')}: ${traitText(slug)}`,
  })),
  ...FEAT_ANCESTRY_TRAITS.map((slug) => ({
    value: slug,
    label: `${t('pf2e.browser.ancestriesGroup')}: ${traitText(slug)}`,
  })),
]);

const filteredSources = computed<string[]>(() => {
  const q = normalizeRuEn(sourceSearch.value.trim());
  if (!q) return [...tabCatalog.value.sources];
  return tabCatalog.value.sources.filter((src) => normalizeRuEn(src).includes(q));
});

function normalizeSourceKey(value: string): string {
  return value.trim().toLowerCase();
}

function isSourceSelected(source: string): boolean {
  const key = normalizeSourceKey(source);
  return selectedSources.value.some((value) => normalizeSourceKey(value) === key);
}

function toggleSource(source: string): void {
  const key = normalizeSourceKey(source);
  selectedSources.value = isSourceSelected(source)
    ? selectedSources.value.filter((value) => normalizeSourceKey(value) !== key)
    : [...selectedSources.value, source];
}

function clearSelectedSources(): void {
  selectedSources.value = [];
}

const filteredTraitSuggestions = computed<string[]>(() => {
  const all = tabCatalog.value.traits;
  const q = normalizeRuEn(traitSearch.value.trim());
  const out: string[] = [];
  for (const slug of all) {
    if (selectedTraits.value.includes(slug) || omittedTraits.value.includes(slug)) continue;
    if (q) {
      const ru = normalizeRuEn(formatTraitLabel(slug, 'ru', traitLabels.value));
      if (!slug.includes(q) && !ru.includes(q)) continue;
    }
    out.push(slug);
    if (out.length >= 24) break;
  }
  return out;
});

function clearTabSpecificFilters(): void {
  selectedActionCosts.value = [];
  selectedCastingTimes.value = [];
  selectedActionCategories.value = [];
  selectedSkills.value = [];
  selectedSizes.value = [];
  selectedEquipmentCats.value = [];
  selectedWeaponCategories.value = [];
  selectedWeaponGroups.value = [];
  selectedArmorCategories.value = [];
  selectedArmorGroups.value = [];
  weaponGroupSearch.value = '';
  armorGroupSearch.value = '';
  weaponArmorFilterMode.value = 'foundry';
  selectedConsumableCategory.value = '';
  equipmentMagic.value = 'all';
  minPriceGp.value = null;
  maxPriceGp.value = null;
  selectedFeatCategories.value = [];
  selectedFeatOriginTrait.value = '';
  hazardComplexity.value = 'all';
  minStealthDc.value = null;
  maxStealthDc.value = null;
  selectedSpellRanks.value = [];
  selectedTraditions.value = [];
  selectedSpellCategories.value = [];
  selectedSpellDefenses.value = [];
  selectedSpellAreas.value = [];
  selectedOtherCats.value = [];
}

function resetAllFilters(): void {
  query.value = '';
  minLevel.value = null;
  maxLevel.value = null;
  selectedRarities.value = [];
  selectedTraits.value = [];
  omittedTraits.value = [];
  traitMode.value = 'and';
  traitSearch.value = '';
  selectedSources.value = [];
  sourceSearch.value = '';
  translationMode.value = 'all';
  sortBy.value = 'relevance';
  clearTabSpecificFilters();
}

function readEquipmentDeepLinkList(
  plural: unknown,
  singular: unknown,
  allowed: readonly string[],
): string[] {
  const raw: string[] = [];
  if (typeof singular === 'string') raw.push(singular);
  if (Array.isArray(plural)) {
    for (const item of plural) {
      if (typeof item === 'string') raw.push(item);
    }
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const value = item.trim();
    if (!value || seen.has(value) || !allowed.includes(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

function applyDeepLink(req: CompendiumBrowserFilter | null | undefined): void {
  if (!req) return;
  const f = req.filters;
  const targetCat = req.category ?? f?.category;
  const targetTab: BrowserTabId =
    req.tab && req.tab in BROWSER_TAB_MAP
      ? (req.tab as BrowserTabId)
      : targetCat
        ? tabForCategory(targetCat)
        : activeTab.value;

  resetAllFilters();
  activeTab.value = targetTab;
  if (req.text) query.value = req.text;

  // Sub-category selection within multi-category tabs (Equipment / Other)
  if (targetTab === 'equipment') {
    const eqCats = BROWSER_TAB_MAP.equipment.categories;
    if (targetCat && (eqCats as readonly string[]).includes(targetCat)) {
      selectedEquipmentCats.value = [targetCat as CompendiumCategory];
    } else if (f?.categories?.length) {
      selectedEquipmentCats.value = f.categories.filter((c): c is CompendiumCategory =>
        (eqCats as readonly string[]).includes(c),
      );
    }
  } else if (targetTab === 'other') {
    const otherCats = BROWSER_TAB_MAP.other.categories;
    if (targetCat && (otherCats as readonly string[]).includes(targetCat)) {
      selectedOtherCats.value = [targetCat as CompendiumCategory];
    } else if (f?.categories?.length) {
      selectedOtherCats.value = f.categories.filter((c): c is CompendiumCategory =>
        (otherCats as readonly string[]).includes(c),
      );
    }
  } else if (targetTab === 'actions') {
    const rawCategories: string[] = [];
    if (typeof f?.actionCategory === 'string') rawCategories.push(f.actionCategory);
    if (Array.isArray(f?.actionCategories)) {
      rawCategories.push(...f.actionCategories.filter((item): item is string => typeof item === 'string'));
    }
    if (rawCategories.length === 0 && targetCat && targetCat !== 'action') {
      rawCategories.push(targetCat);
    }
    selectedActionCategories.value = [
      ...new Set(
        rawCategories.filter(
          (category) =>
            category.trim() !== '' &&
            Object.prototype.hasOwnProperty.call(ACTION_CATEGORY_LABELS, category),
        ),
      ),
    ];
  } else if (targetTab === 'feats' && f?.featCategories?.length) {
    selectedFeatCategories.value = f.featCategories.filter((fc) =>
      (FEAT_CATEGORY_LIST as readonly string[]).includes(fc),
    );
  } else if (targetTab === 'feats' && (f?.featCategory || (targetCat && targetCat !== 'feat'))) {
    const fc = f?.featCategory ?? targetCat;
    if (fc && (FEAT_CATEGORY_LIST as readonly string[]).includes(fc)) {
      selectedFeatCategories.value = [fc];
    }
  }

  if (f?.spellRanks?.length) selectedSpellRanks.value = [...f.spellRanks];
  if (f?.spellCategories?.length) {
    selectedSpellCategories.value = f.spellCategories.filter(
      (it): it is CompendiumSpellCategory => it in SPELL_CATEGORY_LABELS,
    );
  }

  if (typeof f?.minLevel === 'number') minLevel.value = f.minLevel;
  if (typeof f?.maxLevel === 'number') maxLevel.value = f.maxLevel;
  if (f?.rarities?.length) {
    selectedRarities.value = f.rarities.filter((r): r is Rarity =>
      (RARITIES as readonly string[]).includes(r),
    );
  }
  const omitted = new Set(
    f?.omitTraits?.length ? f.omitTraits.map((tr) => tr.toLowerCase()) : [],
  );
  if (f?.traits?.length) {
    selectedTraits.value = [
      ...new Set(
        f.traits.map((tr) => tr.toLowerCase()).filter((tr) => !omitted.has(tr)),
      ),
    ];
  }
  if (omitted.size > 0) {
    omittedTraits.value = [...omitted];
  }
  if (f?.traitMode === 'and' || f?.traitMode === 'or') {
    traitMode.value = f.traitMode;
  }
  if (f?.traditions?.length) {
    selectedTraditions.value = f.traditions.filter((tr): tr is MagicTradition =>
      (TRADITION_LIST as readonly string[]).includes(tr),
    );
  }
  if (f?.actionCosts?.length) {
    selectedActionCosts.value = ACTION_COST_OPTIONS.map((o) => o.value).filter((cost) =>
      f.actionCosts!.includes(cost),
    );
  }
  if (Array.isArray(f?.castingTimes)) {
    selectedCastingTimes.value = normalizeCastingTimeSelection(
      f.castingTimes.filter((value): value is string => typeof value === 'string'),
    );
  }
  if (Array.isArray(f?.consumableCategories)) {
    selectedConsumableCategory.value = String(f.consumableCategories[0] ?? '');
  }
  selectedWeaponCategories.value = readEquipmentDeepLinkList(
    f?.weaponCategories,
    f?.weaponCategory,
    WEAPON_CATEGORY_LIST,
  );
  selectedWeaponGroups.value = readEquipmentDeepLinkList(
    f?.weaponGroups,
    f?.weaponGroup,
    WEAPON_GROUP_LIST,
  );
  selectedArmorCategories.value = readEquipmentDeepLinkList(
    f?.armorCategories,
    f?.armorCategory,
    ARMOR_CATEGORY_LIST,
  );
  selectedArmorGroups.value = readEquipmentDeepLinkList(
    f?.armorGroups,
    f?.armorGroup,
    ARMOR_GROUP_LIST,
  );
  if (f?.weaponArmorFilterMode === 'legacy' || f?.weaponArmorFilterMode === 'foundry') {
    weaponArmorFilterMode.value = f.weaponArmorFilterMode;
  }
  pruneEquipmentSelectionsForTypes(selectedEquipmentCats.value);
  const rawSources =
    f?.sources !== undefined
      ? Array.isArray(f.sources)
        ? f.sources
        : []
      : typeof f?.source === 'string'
        ? [f.source]
        : [];
  const nextSources: string[] = [];
  const seenSources = new Set<string>();
  for (const rawSource of rawSources) {
    if (typeof rawSource !== 'string') continue;
    const trimmed = rawSource.trim();
    if (!trimmed) continue;
    const key = normalizeSourceKey(trimmed);
    if (seenSources.has(key)) continue;
    seenSources.add(key);
    nextSources.push(trimmed);
  }
  selectedSources.value = nextSources;
  if (Array.isArray(f?.skills)) {
    selectedSkills.value = [
      ...new Set(
        f.skills.filter(
          (skill): skill is string =>
            typeof skill === 'string' && (SKILL_LIST as readonly string[]).includes(skill),
        ),
      ),
    ];
  }
  if (f?.onlyTranslated) translationMode.value = 'ru';
}

function selectTab(tabId: BrowserTabId): void {
  if (activeTab.value === tabId) return;
  activeTab.value = tabId;
  selectedTraits.value = [];
  omittedTraits.value = [];
  selectedSources.value = [];
  sourceSearch.value = '';
  minLevel.value = null;
  maxLevel.value = null;
  clearTabSpecificFilters();
}

function buildSearchQuery(offset = 0, limit = PAGE_SIZE): CompendiumSearchQuery {
  const tab = BROWSER_TAB_MAP[activeTab.value];
  let categories: readonly CompendiumCategory[] = tab.categories;
  if (activeTab.value === 'equipment' && selectedEquipmentCats.value.length > 0) {
    categories = selectedEquipmentCats.value;
  } else if (activeTab.value === 'other' && selectedOtherCats.value.length > 0) {
    categories = selectedOtherCats.value;
  }

  const equipmentTab = activeTab.value === 'equipment';
  const equipmentAllowsWeapon =
    equipmentTab &&
    (selectedEquipmentCats.value.length === 0 ||
      selectedEquipmentCats.value.includes('weapon'));
  const equipmentAllowsArmor =
    equipmentTab &&
    (selectedEquipmentCats.value.length === 0 ||
      selectedEquipmentCats.value.includes('armor'));

  const combinedTraits = [...selectedTraits.value];
  if (
    activeTab.value === 'feats' &&
    selectedFeatOriginTrait.value &&
    !combinedTraits.includes(selectedFeatOriginTrait.value)
  ) {
    combinedTraits.push(selectedFeatOriginTrait.value);
  }

  return {
    text: query.value.trim() || undefined,
    categories,
    minLevel: activeTab.value === 'spells' ? undefined : (minLevel.value ?? undefined),
    maxLevel: activeTab.value === 'spells' ? undefined : (maxLevel.value ?? undefined),
    rarities: selectedRarities.value.length > 0 ? selectedRarities.value : undefined,
    traits: combinedTraits.length > 0 ? combinedTraits : undefined,
    traitMode: traitMode.value,
    omitTraits: omittedTraits.value.length > 0 ? omittedTraits.value : undefined,
    sources: selectedSources.value.length > 0 ? selectedSources.value : undefined,
    onlyTranslated: translationMode.value === 'ru' ? true : undefined,
    sortBy: sortBy.value,
    sortLocale: contentLocale.value,
    // Tab-specific
    actionCosts: selectedActionCosts.value.length > 0 ? selectedActionCosts.value : undefined,
    castingTimes:
      activeTab.value === 'spells' && selectedCastingTimes.value.length > 0
        ? selectedCastingTimes.value
        : undefined,
    actionCategories:
      selectedActionCategories.value.length > 0 ? selectedActionCategories.value : undefined,
    skills: selectedSkills.value.length > 0 ? selectedSkills.value : undefined,
    sizes: selectedSizes.value.length > 0 ? selectedSizes.value : undefined,
    weaponCategories:
      equipmentAllowsWeapon && selectedWeaponCategories.value.length > 0
        ? selectedWeaponCategories.value
        : undefined,
    weaponGroups:
      equipmentAllowsWeapon && selectedWeaponGroups.value.length > 0
        ? selectedWeaponGroups.value
        : undefined,
    armorCategories:
      equipmentAllowsArmor && selectedArmorCategories.value.length > 0
        ? selectedArmorCategories.value
        : undefined,
    armorGroups:
      equipmentAllowsArmor && selectedArmorGroups.value.length > 0
        ? selectedArmorGroups.value
        : undefined,
    weaponArmorFilterMode: equipmentTab ? weaponArmorFilterMode.value : undefined,
    consumableCategories: selectedConsumableCategory.value
      ? [selectedConsumableCategory.value]
      : undefined,
    equipmentMagic: equipmentMagic.value !== 'all' ? equipmentMagic.value : undefined,
    minPriceGp: minPriceGp.value ?? undefined,
    maxPriceGp: maxPriceGp.value ?? undefined,
    featCategories:
      selectedFeatCategories.value.length > 0 ? selectedFeatCategories.value : undefined,
    hazardComplexity: hazardComplexity.value !== 'all' ? hazardComplexity.value : undefined,
    minStealthDc: minStealthDc.value ?? undefined,
    maxStealthDc: maxStealthDc.value ?? undefined,
    spellRanks: selectedSpellRanks.value.length > 0 ? selectedSpellRanks.value : undefined,
    traditions: selectedTraditions.value.length > 0 ? selectedTraditions.value : undefined,
    spellCategories:
      selectedSpellCategories.value.length > 0 ? selectedSpellCategories.value : undefined,
    spellDefenses: selectedSpellDefenses.value.length > 0 ? selectedSpellDefenses.value : undefined,
    spellAreas: selectedSpellAreas.value.length > 0 ? selectedSpellAreas.value : undefined,
    offset,
    limit,
  };
}

let searchToken = 0;
let firstSearchCompleted = false;
const pendingPages = new Map<string, Promise<void>>();

async function runSearch(): Promise<void> {
  const token = ++searchToken;
  loading.value = true;
  loadingMore.value = false;
  nextPageError.value = false;
  pendingPages.clear();
  results.value = [];
  totalMatches.value = 0;
  try {
    const res = await props.store.searchEntries(buildSearchQuery(0, PAGE_SIZE));
    if (disposed || token !== searchToken) return;
    results.value = [...res.entries];
    totalMatches.value = res.totalMatches;
    backendKind.value = res.backend;
    runtimeMode.value = props.store.runtimeMode;
    elapsedMs.value = Math.round(res.elapsedMs * 10) / 10;
    if (res.entries.length > 0 && !res.entries.some((e) => e.id === selectedId.value)) {
      const nextId = res.entries[0]!.id;
      if (!firstSearchCompleted) {
        firstSearchCompleted = true;
        skipNextAutoHydrationId = null;
      } else {
        // Filtering/searching reads only summaries; a segment is loaded on explicit row click.
        skipNextAutoHydrationId = nextId;
      }
      selectedId.value = nextId;
    } else if (res.entries.length === 0) {
      selectedId.value = null;
    }
  } catch {
    if (disposed || token !== searchToken) return;
    results.value = [];
    totalMatches.value = 0;
    selectedId.value = null;
  } finally {
    if (token === searchToken) loading.value = false;
  }
}

function loadNextPage(): Promise<void> {
  if (disposed || loading.value || nextPageError.value) return Promise.resolve();
  if (results.value.length >= totalMatches.value) return Promise.resolve();
  const token = searchToken;
  const offset = results.value.length;
  const key = `${token}:${offset}`;
  const existing = pendingPages.get(key);
  if (existing) return existing;

  loadingMore.value = true;
  const promise = (async () => {
    try {
      const res = await props.store.searchEntries(buildSearchQuery(offset, PAGE_SIZE));
      if (disposed || token !== searchToken) return;
      const current = results.value;
      if (current.length !== offset) return;
      const known = new Set(current.map((entry) => entry.id));
      const next = res.entries.filter((entry) => {
        if (known.has(entry.id)) return false;
        known.add(entry.id);
        return true;
      });
      if (next.length === 0 && current.length < res.totalMatches) {
        nextPageError.value = true;
        return;
      }
      nextPageError.value = false;
      results.value = [...current, ...next];
      totalMatches.value = res.totalMatches;
      backendKind.value = res.backend;
      runtimeMode.value = props.store.runtimeMode;
      elapsedMs.value = Math.round(res.elapsedMs * 10) / 10;
    } catch {
      // Keep already loaded rows, selection and the known total; allow an explicit retry.
      if (!disposed && token === searchToken) {
        nextPageError.value = true;
      }
    } finally {
      pendingPages.delete(key);
      if (token === searchToken && !disposed) loadingMore.value = false;
    }
  })();
  pendingPages.set(key, promise);
  return promise;
}

function retryNextPage(): void {
  if (
    disposed ||
    loading.value ||
    loadingMore.value ||
    !nextPageError.value
  ) return;

  nextPageError.value = false;
  void loadNextPage();
}

function onVisibleRange(range: { start: number; end: number; total: number }): void {
  if (results.value.length >= totalMatches.value) return;
  if (range.end >= results.value.length - LOAD_MORE_THRESHOLD) {
    void loadNextPage();
  }
}

let catalogToken = 0;
async function refreshTabCatalog(): Promise<void> {
  const token = ++catalogToken;
  const tabId = activeTab.value;
  const tab = BROWSER_TAB_MAP[tabId];
  catalogLoading.value = true;
  try {
    const catalog = await props.store.getFacetCatalog(tab.categories);
    if (disposed || token !== catalogToken || activeTab.value !== tabId) return;
    tabCatalog.value = catalog;
  } catch {
    if (disposed || token !== catalogToken || activeTab.value !== tabId) return;
    tabCatalog.value = {
      totalCount: 0,
      translatedCount: 0,
      categoryCounts: {},
      sources: [],
      traits: [],
      traitLabels: tabCatalog.value.traitLabels ?? CORE_TRAIT_LABELS_RU,
    };
  } finally {
    if (!disposed && token === catalogToken) catalogLoading.value = false;
  }
}

// Selected entry & lazy full hydration
const selectedSummary = computed<Pf2eCompendiumEntry | null>(() => {
  if (results.value.length === 0) return null;
  return results.value.find((e) => e.id === selectedId.value) ?? results.value[0] ?? null;
});

const selectedFull = shallowRef<Pf2eCompendiumEntry | null>(null);
const detailsLoading = ref(false);
const selectedEntry = computed<Pf2eCompendiumEntry | null>(() => {
  const summary = selectedSummary.value;
  if (!summary) return null;
  return selectedFull.value?.id === summary.id ? selectedFull.value : summary;
});

let detailsToken = 0;
let skipNextAutoHydrationId: string | null = null;

async function hydrateSelectedEntry(): Promise<void> {
  const token = ++detailsToken;
  const summary = selectedSummary.value;
  if (!summary) {
    selectedFull.value = null;
    detailsLoading.value = false;
    return;
  }
  if (!summary.partial) {
    selectedFull.value = summary;
    detailsLoading.value = false;
    return;
  }
  if (skipNextAutoHydrationId === summary.id) {
    skipNextAutoHydrationId = null;
    selectedFull.value = null;
    detailsLoading.value = false;
    return;
  }
  selectedFull.value = null;
  detailsLoading.value = true;
  try {
    const full = await props.store.getEntry(summary.id);
    if (!disposed && token === detailsToken) selectedFull.value = full;
  } catch {
    // keep summary
  } finally {
    if (!disposed && token === detailsToken) detailsLoading.value = false;
  }
}

watch(
  () => selectedSummary.value?.id ?? null,
  () => {
    void hydrateSelectedEntry();
  },
  { immediate: true },
);

function selectEntry(entry: Pf2eCompendiumEntry): void {
  if (selectedId.value === entry.id) {
    if (
      selectedSummary.value?.partial &&
      selectedFull.value?.id !== entry.id &&
      !detailsLoading.value
    ) {
      skipNextAutoHydrationId = null;
      void hydrateSelectedEntry();
    }
    return;
  }
  skipNextAutoHydrationId = null;
  selectedId.value = entry.id;
}

let deepLinkSeq = 0;
let suppressWatchers = 0;

async function applyDeepLinkAndSearch(
  req: CompendiumBrowserFilter | null | undefined,
  initial = false,
): Promise<void> {
  const seq = ++deepLinkSeq;
  suppressWatchers++;
  try {
    applyDeepLink(req);
    await nextTick();
  } finally {
    suppressWatchers--;
  }
  if (disposed || seq !== deepLinkSeq) return;
  if (initial) {
    try {
      await props.store.ensureLoaded();
      if (disposed || seq !== deepLinkSeq) return;
      const global = await props.store.getFacetCatalog();
      if (disposed || seq !== deepLinkSeq) return;
      globalCatalog.value = global;
    } catch {
      if (disposed || seq !== deepLinkSeq) return;
    }
  }
  if (disposed || seq !== deepLinkSeq) return;
  await refreshTabCatalog();
  if (disposed || seq !== deepLinkSeq) return;
  if (activeTab.value === 'spells') {
    const exact = availableCastingTimes.value;
    const exactSet = new Set(exact);
    const next =
      exact.length > 0
        ? selectedCastingTimes.value.filter((key) => exactSet.has(key))
        : [];
    if (next.length !== selectedCastingTimes.value.length) {
      suppressWatchers++;
      selectedCastingTimes.value = next;
      await nextTick();
      suppressWatchers--;
      if (disposed || seq !== deepLinkSeq) return;
    }
  }
  if (activeTab.value === 'equipment') {
    const pruneToCatalog = (
      selected: readonly string[],
      available: readonly string[] | undefined,
    ): readonly string[] => {
      if (!available) return selected;
      const set = new Set(available);
      return selected.filter((value) => set.has(value));
    };
    const nextWeaponCategories = pruneToCatalog(
      selectedWeaponCategories.value,
      tabCatalog.value.weaponCategories,
    );
    const nextWeaponGroups = pruneToCatalog(
      selectedWeaponGroups.value,
      tabCatalog.value.weaponGroups,
    );
    const nextArmorCategories = pruneToCatalog(
      selectedArmorCategories.value,
      tabCatalog.value.armorCategories,
    );
    const nextArmorGroups = pruneToCatalog(
      selectedArmorGroups.value,
      tabCatalog.value.armorGroups,
    );
    if (
      nextWeaponCategories.length !== selectedWeaponCategories.value.length ||
      nextWeaponGroups.length !== selectedWeaponGroups.value.length ||
      nextArmorCategories.length !== selectedArmorCategories.value.length ||
      nextArmorGroups.length !== selectedArmorGroups.value.length
    ) {
      suppressWatchers++;
      selectedWeaponCategories.value = [...nextWeaponCategories];
      selectedWeaponGroups.value = [...nextWeaponGroups];
      selectedArmorCategories.value = [...nextArmorCategories];
      selectedArmorGroups.value = [...nextArmorGroups];
      await nextTick();
      suppressWatchers--;
      if (disposed || seq !== deepLinkSeq) return;
    }
  }
  await runSearch();
}

onMounted(async () => {
  await applyDeepLinkAndSearch(
    {
      tab: props.ctx.initialTab,
      category: props.ctx.initialCategory,
      text: props.ctx.initialQuery,
      filters: props.ctx.initialFilters,
    },
    true,
  );
});

onBeforeUnmount(() => {
  disposed = true;
  deepLinkSeq++;
  searchToken++;
  detailsToken++;
  catalogToken++;
  pendingPages.clear();
});

watch(activeTab, () => {
  if (suppressWatchers > 0) return;
  void refreshTabCatalog();
});

watch(
  () => props.ctx.filterRequest?.value ?? null,
  (req) => {
    if (!req) return;
    void applyDeepLinkAndSearch(req, false);
  },
);

watch(
  [
    activeTab,
    query,
    sortBy,
    contentLocale,
    translationMode,
    minLevel,
    maxLevel,
    selectedRarities,
    selectedTraits,
    omittedTraits,
    traitMode,
    selectedSources,
    selectedActionCosts,
    selectedCastingTimes,
    selectedActionCategories,
    selectedSkills,
    selectedSizes,
    selectedEquipmentCats,
    selectedWeaponCategories,
    selectedWeaponGroups,
    selectedArmorCategories,
    selectedArmorGroups,
    weaponArmorFilterMode,
    selectedConsumableCategory,
    equipmentMagic,
    minPriceGp,
    maxPriceGp,
    selectedFeatCategories,
    selectedFeatOriginTrait,
    hazardComplexity,
    minStealthDc,
    maxStealthDc,
    selectedSpellRanks,
    selectedTraditions,
    selectedSpellCategories,
    selectedSpellDefenses,
    selectedSpellAreas,
    selectedOtherCats,
  ],
  () => {
    if (suppressWatchers > 0) return;
    void runSearch();
  },
);

function displayName(entry: Pf2eCompendiumEntry): string {
  return contentLocale.value === 'ru' ? entry.nameRu || entry.nameEn : entry.nameEn || entry.nameRu;
}

function secondaryName(entry: Pf2eCompendiumEntry): string {
  if (!entryHasRussian(entry)) return '';
  if (contentLocale.value === 'ru') return entry.nameEn !== entry.nameRu ? entry.nameEn : '';
  return entry.nameRu !== entry.nameEn ? entry.nameRu : '';
}

function displayDescHtml(entry: Pf2eCompendiumEntry): string {
  return contentLocale.value === 'ru'
    ? entry.descRu || entry.descEn || ''
    : entry.descEn || entry.descRu || '';
}

function levelBadge(entry: Pf2eCompendiumEntry): string {
  if (entry.category === 'spell') {
    if (entry.facets?.spellCategory === 'cantrip' || entry.traits.includes('cantrip')) {
      return t('pf2e.browser.cantripShort');
    }
    return `${entry.rank ?? entry.level}`;
  }
  return `${entry.level}`;
}

interface StatChip {
  readonly label: string;
  readonly value: string;
}

const previewStats = computed<StatChip[]>(() => {
  const e = selectedEntry.value;
  if (!e || e.partial) return [];
  const sys = (e.system ?? {}) as Record<string, unknown>;
  const out: StatChip[] = [];

  if (e.category === 'spell') {
    if (typeof sys.time === 'string' && sys.time) {
      out.push({ label: t('pf2e.browser.castTime'), value: sys.time });
    }
    if (typeof sys.range === 'string' && sys.range) {
      out.push({ label: t('pf2e.browser.range'), value: sys.range });
    }
    const area = sys.area as { type?: string; value?: number } | null | undefined;
    if (area?.type) {
      const aLbl = SPELL_AREA_LABELS[area.type as CompendiumSpellArea];
      out.push({
        label: t('pf2e.browser.area'),
        value: `${area.value ?? ''} ${aLbl ? pickBi(aLbl) : area.type}`.trim(),
      });
    }
    if (typeof sys.defenseSave === 'string' && sys.defenseSave) {
      const dLbl = SPELL_DEFENSE_LABELS[sys.defenseSave as Exclude<CompendiumSpellDefense, 'none'>];
      out.push({
        label: t('pf2e.browser.defense'),
        value: dLbl ? pickBi(dLbl) : sys.defenseSave,
      });
    }
    if (typeof sys.duration === 'string' && sys.duration) {
      out.push({ label: t('pf2e.browser.duration'), value: sys.duration });
    }
  } else if (e.category === 'npc') {
    const attrs = (sys.attributes ?? {}) as Record<string, unknown>;
    const hp = (attrs.hp ?? {}) as Record<string, unknown>;
    const saves = (attrs.saves ?? {}) as Record<string, unknown>;
    const speed = (attrs.speed ?? {}) as Record<string, unknown>;
    if (typeof attrs.ac === 'number')
      out.push({ label: t('pf2e.common.ac'), value: `${attrs.ac}` });
    if (typeof hp.max === 'number') out.push({ label: t('pf2e.common.hp'), value: `${hp.max}` });
    if (typeof attrs.perception === 'number') {
      out.push({
        label: t('pf2e.common.perceptionShort'),
        value: attrs.perception >= 0 ? `+${attrs.perception}` : `${attrs.perception}`,
      });
    }
    if (typeof saves.fortitude === 'number') {
      const fmt = (n: unknown) => (typeof n === 'number' ? (n >= 0 ? `+${n}` : `${n}`) : '—');
      out.push({
        label: t('pf2e.browser.saves'),
        value: `${fmt(saves.fortitude)} / ${fmt(saves.reflex)} / ${fmt(saves.will)}`,
      });
    }
    if (typeof speed.land === 'number' && speed.land > 0) {
      out.push({
        label: t('pf2e.browser.speed'),
        value: t('pf2e.common.feet', { n: speed.land }),
      });
    }
    if (e.facets?.size && e.facets.size in CREATURE_SIZE_LABELS) {
      out.push({
        label: t('pf2e.browser.size'),
        value: pickBi(CREATURE_SIZE_LABELS[e.facets.size as keyof typeof CREATURE_SIZE_LABELS]),
      });
    }
  } else if (e.category === 'hazard') {
    const attrs = (sys.attributes ?? {}) as Record<string, unknown>;
    const stealth = (attrs.stealth ?? {}) as Record<string, unknown>;
    const hp = (attrs.hp ?? {}) as Record<string, unknown>;
    out.push({
      label: t('pf2e.hazard.hazard'),
      value: e.facets?.isComplex ? t('pf2e.hazard.complex') : t('pf2e.hazard.simple'),
    });
    if (typeof stealth.dc === 'number') {
      out.push({ label: t('pf2e.browser.stealthDc'), value: `${stealth.dc}` });
    }
    if (typeof attrs.ac === 'number' && attrs.ac > 0) {
      out.push({ label: t('pf2e.common.ac'), value: `${attrs.ac}` });
    }
    if (typeof attrs.hardness === 'number' && attrs.hardness > 0) {
      out.push({ label: t('pf2e.common.hardness'), value: `${attrs.hardness}` });
    }
    if (typeof hp.max === 'number' && hp.max > 0) {
      out.push({ label: t('pf2e.common.hp'), value: `${hp.max}` });
    }
  } else if (e.category === 'weapon') {
    const dmg = (sys.damage ?? {}) as Record<string, unknown>;
    if (dmg.dice) {
      out.push({
        label: t('pf2e.common.damage'),
        value: `${dmg.dice}${dmg.die ?? ''} ${String(dmg.damageType ?? '')}`.trim(),
      });
    }
    if (e.priceCp) {
      out.push({ label: t('pf2e.browser.price'), value: formatPriceCompact(e.priceCp, loc.value) });
    }
    if (sys.bulk !== undefined) {
      out.push({ label: t('pf2e.browser.bulk'), value: String(sys.bulk) });
    }
  } else if (e.category === 'armor' || e.category === 'shield') {
    if (typeof sys.acBonus === 'number') {
      out.push({ label: t('pf2e.common.ac'), value: `+${sys.acBonus}` });
    }
    if (typeof sys.hardness === 'number' && sys.hardness > 0) {
      out.push({ label: t('pf2e.common.hardness'), value: `${sys.hardness}` });
    }
    if (e.priceCp) {
      out.push({ label: t('pf2e.browser.price'), value: formatPriceCompact(e.priceCp, loc.value) });
    }
    if (sys.bulk !== undefined) {
      out.push({ label: t('pf2e.browser.bulk'), value: String(sys.bulk) });
    }
  } else if (e.category === 'feat') {
    const prereqs = Array.isArray(sys.prerequisites) ? sys.prerequisites : [];
    if (prereqs.length > 0) {
      out.push({ label: t('pf2e.browser.prerequisites'), value: prereqs.join('; ') });
    }
  } else if (e.priceCp) {
    out.push({ label: t('pf2e.browser.price'), value: formatPriceCompact(e.priceCp, loc.value) });
  }

  return out;
});

async function importEntry(entry: Pf2eCompendiumEntry, spawnOnMap = false): Promise<void> {
  const inst = await props.store.instantiateEntry(entry.id, contentLocale.value);
  if (!inst) return;
  if (inst.kind === 'Actor') {
    props.ctx.importActor(inst.doc);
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

function entryDamage(entry: Pf2eCompendiumEntry): string | undefined {
  if (entry.documentType !== 'Item') return undefined;
  const item = { type: entry.category, system: entry.system ?? {} } as ItemDocument;
  return itemDamageFormula(item) || undefined;
}

async function sendEntryToChat(entry: Pf2eCompendiumEntry): Promise<void> {
  if (!props.ctx.postChatCard) return;
  const full = entry.partial ? ((await props.store.getEntry(entry.id)) ?? entry) : entry;
  const title = displayName(full);
  const content = displayDescHtml(full);
  const isItem = full.documentType === 'Item';
  const item = {
    id: full.id,
    name: title,
    type: full.category,
    img: resolvePf2eIcon(full.img, full.category),
    system: { ...full.system, traits: { value: full.traits } },
  } as unknown as ItemDocument;
  const card = isItem ? itemCard(item, loc.value) : null;
  props.ctx.postChatCard({
    title,
    subtitle: `${categoryLabel(full.category)} · ${t('pf2e.common.lv')} ${levelBadge(full)} · ${full.source}`,
    traits: full.traits.map((tr) => traitText(tr)),
    ...card,
    itemId: undefined,
    content,
    img: item.img,
    actionCost: card?.actionCost ?? formatActionBadge(full.facets?.actionCost, loc.value) ?? null,
    // A spell nobody casts: its text, damage and area
    ...(full.category === 'spell'
      ? { damageFormula: entryDamage(full), template: spellTemplate(loadSpell(item), loc.value) }
      : {}),
  });
  pushToast({ tone: 'info', title: t('pf2e.browser.sentToChat', { name: title }) });
}

function onDragStart(ev: DragEvent, entry: Pf2eCompendiumEntry): void {
  if (!ev.dataTransfer) return;
  const payload = JSON.stringify({
    kind: 'CompendiumEntry',
    id: entry.id,
    name: displayName(entry),
    img: resolvePf2eIcon(entry.img, entry.category),
    packId: 'pf2e-remaster',
    documentType: entry.documentType,
    itemType: entry.category,
    slug: entry.slug,
    subtitle: `${categoryLabel(entry.category)} · ${t('pf2e.common.lv')} ${levelBadge(entry)}`,
  });
  ev.dataTransfer.setData(DELVE_DRAG_MIME, payload);
  ev.dataTransfer.setData('text/plain', payload);
  ev.dataTransfer.effectAllowed = 'copy';
}

function openEntryPreview(entry: Pf2eCompendiumEntry): void {
  props.ctx.openEntryPreview?.(entry.id);
}

function onRowDblClick(ev: MouseEvent, entry: Pf2eCompendiumEntry): void {
  const target = ev.target as HTMLElement | null;
  if (target?.closest('button, a, input, textarea, select')) return;
  openEntryPreview(entry);
}
</script>

<template>
  <div class="pf2e-browser" data-testid="pf2e-compendium-browser">
    <!-- Top 6+1 Foundry Category Tabs -->
    <nav class="pb-tabs" role="tablist">
      <button
        v-for="tab in BROWSER_TABS"
        :key="tab.id"
        type="button"
        role="tab"
        class="pb-tab"
        :class="{ active: activeTab === tab.id }"
        :aria-selected="activeTab === tab.id"
        :data-testid="`pf2e-browser-tab-${tab.id}`"
        @click="selectTab(tab.id)"
      >
        <DuiIcon :name="tab.icon" :size="14" />
        <span class="pb-tab-label">{{ t(tab.labelKey) }}</span>
        <span class="pb-tab-count">{{ tabCount(tab.id) }}</span>
      </button>
    </nav>

    <!-- Search + Sort + Language + Status Toolbar -->
    <header class="pb-toolbar">
      <div class="pb-search-box">
        <DuiTextField
          v-model="query"
          :placeholder="t('pf2e.browser.searchPlaceholder')"
          size="sm"
          data-testid="pf2e-browser-search"
        />
      </div>
      <div class="pb-sort-box">
        <DuiSelect v-model="sortBy" :options="sortOptions" size="sm" />
      </div>
      <DuiSegmented
        v-model="translationMode"
        :options="translationOptions"
        :label="t('pf2e.browser.translationFilter')"
        size="sm"
      />
      <DuiSegmented
        v-model="contentLocale"
        :options="langOptions"
        :label="t('pf2e.browser.contentLanguage')"
        size="sm"
      />
      <DuiBadge :tone="backendKind === 'sqlite-fts5' ? 'success' : 'neutral'">
        {{
          `${
            backendKind === 'sqlite-fts5'
              ? 'FTS5'
              : runtimeMode === 'worker'
                ? t('pf2e.browser.worker')
                : t('pf2e.browser.index')
          } · ${totalMatches} · ${elapsedMs} ms`
        }}
      </DuiBadge>
      <DuiIconButton
        icon="refresh-cw"
        size="sm"
        :label="t('pf2e.browser.resetFilters')"
        data-testid="pf2e-browser-reset"
        @click="resetAllFilters"
      />
    </header>

    <!-- 3-Column Foundry Split: Left Filters | Center Virtualized List | Right Preview -->
    <div class="pb-workspace">
      <!-- LEFT: Collapsible Faceted Filters -->
      <aside class="pb-filters-col" :aria-busy="catalogLoading">
        <!-- Equipment: Active filter chips stay visible even when sections are collapsed -->
        <section
          v-if="activeTab === 'equipment' && activeEquipmentFilterChips.length > 0"
          class="pb-group pb-active-filters"
          data-testid="pf2e-active-filters"
        >
          <div class="pb-active-head">
            <span>{{ t('pf2e.browser.activeFilters') }}</span>
            <DuiIcon name="filter" :size="12" />
          </div>
          <div class="pb-group-body pb-chip-wrap">
            <button
              v-for="chip in activeEquipmentFilterChips"
              :key="chip.key"
              type="button"
              class="pb-chip active pb-active-chip"
              :title="chip.title"
              :aria-label="t('pf2e.browser.removeFilter', { name: chip.title })"
              :data-testid="`pf2e-active-${chip.kind}-${chip.value}`"
              @click="removeEquipmentFilter(chip.kind, chip.value)"
            >
              <span>{{ chip.label }}</span>
              <DuiIcon name="x" :size="10" />
            </button>
          </div>
        </section>

        <!-- Spells: Rank chips 0..10 -->
        <section v-if="activeTab === 'spells'" class="pb-group">
          <button type="button" class="pb-group-head" @click="toggleGroup('rank')">
            <span>{{ t('pf2e.browser.groups.rank') }}</span>
            <DuiIcon :name="openGroups.rank ? 'chevron-down' : 'chevron-right'" :size="13" />
          </button>
          <div v-if="openGroups.rank" class="pb-group-body">
            <div class="pb-rank-grid">
              <button
                v-for="r in SPELL_RANK_NUMBERS"
                :key="r"
                type="button"
                class="pb-chip"
                :class="{ active: selectedSpellRanks.includes(r) }"
                :data-testid="`pf2e-spell-rank-${r}`"
                @click="selectedSpellRanks = toggleIn(selectedSpellRanks, r)"
              >
                {{ r === 0 ? t('pf2e.browser.cantripShort') : r }}
              </button>
            </div>
          </div>
        </section>

        <!-- Other Tabs: Min / Max Level -->
        <section v-else class="pb-group">
          <button type="button" class="pb-group-head" @click="toggleGroup('level')">
            <span>{{ t('pf2e.browser.groups.level') }}</span>
            <DuiIcon :name="openGroups.level ? 'chevron-down' : 'chevron-right'" :size="13" />
          </button>
          <div v-if="openGroups.level" class="pb-group-body pb-two-col">
            <input
              type="number"
              class="pb-num-input"
              :value="minLevel ?? ''"
              :placeholder="t('pf2e.browser.minLv')"
              :aria-label="t('pf2e.browser.minLv')"
              min="-1"
              max="30"
              @input="minLevel = parseNullableNum($event)"
            />
            <input
              type="number"
              class="pb-num-input"
              :value="maxLevel ?? ''"
              :placeholder="t('pf2e.browser.maxLv')"
              :aria-label="t('pf2e.browser.maxLv')"
              min="-1"
              max="30"
              @input="maxLevel = parseNullableNum($event)"
            />
          </div>
        </section>

        <!-- Spells: Traditions -->
        <section v-if="activeTab === 'spells'" class="pb-group">
          <button type="button" class="pb-group-head" @click="toggleGroup('traditions')">
            <span>{{ t('pf2e.browser.groups.traditions') }}</span>
            <DuiIcon :name="openGroups.traditions ? 'chevron-down' : 'chevron-right'" :size="13" />
          </button>
          <div v-if="openGroups.traditions" class="pb-group-body pb-chip-wrap">
            <button
              v-for="tr in TRADITION_LIST"
              :key="tr"
              type="button"
              class="pb-chip"
              :class="{ active: selectedTraditions.includes(tr) }"
              :data-testid="`pf2e-tradition-${tr}`"
              @click="selectedTraditions = toggleIn(selectedTraditions, tr)"
            >
              {{ pickBi(TRADITION_DISPLAY[tr]) }}
            </button>
          </div>
        </section>

        <!-- Spells: Category & Cast Time -->
        <section v-if="activeTab === 'spells'" class="pb-group">
          <button type="button" class="pb-group-head" @click="toggleGroup('spellType')">
            <span>{{ t('pf2e.browser.groups.spellType') }}</span>
            <DuiIcon :name="openGroups.spellType ? 'chevron-down' : 'chevron-right'" :size="13" />
          </button>
          <div v-if="openGroups.spellType" class="pb-group-body pb-stack">
            <span class="pb-sublabel">{{ t('pf2e.browser.spellCategory') }}</span>
            <div class="pb-chip-wrap">
              <button
                v-for="(lbl, key) in SPELL_CATEGORY_LABELS"
                :key="key"
                type="button"
                class="pb-chip"
                :class="{ active: selectedSpellCategories.includes(key) }"
                @click="selectedSpellCategories = toggleIn(selectedSpellCategories, key)"
              >
                {{ pickBi(lbl) }}
              </button>
            </div>
            <span class="pb-sublabel">{{ t('pf2e.browser.castTime') }}</span>
            <div class="pb-chip-wrap">
              <template v-if="hasExactCastingTimes">
                <button
                  v-for="opt in castingTimeOptions"
                  :key="opt.value"
                  type="button"
                  class="pb-chip"
                  :class="{ active: selectedCastingTimes.includes(opt.value) }"
                  :aria-pressed="selectedCastingTimes.includes(opt.value)"
                  :data-testid="`pf2e-casting-time-${opt.value}`"
                  :data-casting-time="opt.value"
                  @click="toggleCastingTime(opt.value)"
                >
                  {{ opt.label }}
                </button>
              </template>
              <template v-else>
                <button
                  v-for="opt in SPELL_TIME_OPTIONS"
                  :key="opt.value"
                  type="button"
                  class="pb-chip"
                  :class="{ active: selectedActionCosts.includes(opt.value) }"
                  :aria-pressed="selectedActionCosts.includes(opt.value)"
                  :data-testid="`pf2e-spell-time-${opt.value}`"
                  @click="toggleLegacySpellTime(opt.value)"
                >
                  {{ pickBi(opt) }}
                </button>
              </template>
            </div>
            <button
              v-if="selectedCastingTimes.length > 0 || selectedActionCosts.length > 0"
              type="button"
              class="pb-link-btn"
              data-testid="pf2e-casting-time-clear"
              @click="clearCastingTimeFilter"
            >
              {{ t('pf2e.browser.castingTimeClear') }}
            </button>
          </div>
        </section>

        <!-- Spells: Defense & Area -->
        <section v-if="activeTab === 'spells'" class="pb-group">
          <button type="button" class="pb-group-head" @click="toggleGroup('defenseArea')">
            <span>{{ t('pf2e.browser.groups.defenseArea') }}</span>
            <DuiIcon :name="openGroups.defenseArea ? 'chevron-down' : 'chevron-right'" :size="13" />
          </button>
          <div v-if="openGroups.defenseArea" class="pb-group-body pb-stack">
            <span class="pb-sublabel">{{ t('pf2e.browser.defense') }}</span>
            <div class="pb-chip-wrap">
              <button
                v-for="(lbl, key) in SPELL_DEFENSE_LABELS"
                :key="key"
                type="button"
                class="pb-chip"
                :class="{ active: selectedSpellDefenses.includes(key) }"
                @click="selectedSpellDefenses = toggleIn(selectedSpellDefenses, key)"
              >
                {{ pickBi(lbl) }}
              </button>
            </div>
            <span class="pb-sublabel">{{ t('pf2e.browser.area') }}</span>
            <div class="pb-chip-wrap">
              <button
                v-for="(lbl, key) in SPELL_AREA_LABELS"
                :key="key"
                type="button"
                class="pb-chip"
                :class="{ active: selectedSpellAreas.includes(key) }"
                @click="selectedSpellAreas = toggleIn(selectedSpellAreas, key)"
              >
                {{ pickBi(lbl) }}
              </button>
            </div>
          </div>
        </section>

        <!-- Actions: Action Cost, Category, Skill -->
        <section v-if="activeTab === 'actions'" class="pb-group">
          <button type="button" class="pb-group-head" @click="toggleGroup('actionCost')">
            <span>{{ t('pf2e.browser.groups.actionCost') }}</span>
            <DuiIcon :name="openGroups.actionCost ? 'chevron-down' : 'chevron-right'" :size="13" />
          </button>
          <div v-if="openGroups.actionCost" class="pb-group-body pb-stack">
            <div class="pb-chip-wrap">
              <button
                v-for="opt in ACTION_COST_OPTIONS"
                :key="opt.value"
                type="button"
                class="pb-chip"
                :class="{ active: selectedActionCosts.includes(opt.value) }"
                :aria-pressed="selectedActionCosts.includes(opt.value)"
                :data-testid="`pf2e-action-cost-${opt.value}`"
                @click="selectedActionCosts = toggleIn(selectedActionCosts, opt.value)"
              >
                {{ pickBi(opt) }}
              </button>
            </div>
            <span class="pb-sublabel">{{ t('pf2e.browser.actionCategory') }}</span>
            <div class="pb-chip-wrap">
              <button
                v-for="(lbl, key) in ACTION_CATEGORY_LABELS"
                :key="key"
                type="button"
                class="pb-chip"
                :class="{ active: selectedActionCategories.includes(key) }"
                :aria-pressed="selectedActionCategories.includes(key)"
                :data-testid="`pf2e-action-category-${key}`"
                @click="selectedActionCategories = toggleIn(selectedActionCategories, key)"
              >
                {{ pickBi(lbl) }}
              </button>
            </div>
            <span class="pb-sublabel">{{ t('pf2e.browser.groups.skill') }}</span>
            <div class="pb-chip-wrap pb-skill-list">
              <button
                v-for="sk in SKILL_LIST"
                :key="sk"
                type="button"
                class="pb-chip"
                :class="{ active: selectedSkills.includes(sk) }"
                :aria-pressed="selectedSkills.includes(sk)"
                :data-testid="`pf2e-skill-${sk}`"
                @click="selectedSkills = toggleIn(selectedSkills, sk)"
              >
                {{ pickBi(SKILL_LABELS_SIMPLE[sk]) }}
              </button>
            </div>
          </div>
        </section>

        <!-- Bestiary: Size & Quick Creature Types -->
        <section v-if="activeTab === 'bestiary'" class="pb-group">
          <button type="button" class="pb-group-head" @click="toggleGroup('size')">
            <span>{{ t('pf2e.browser.groups.size') }}</span>
            <DuiIcon :name="openGroups.size ? 'chevron-down' : 'chevron-right'" :size="13" />
          </button>
          <div v-if="openGroups.size" class="pb-group-body pb-stack">
            <div class="pb-chip-wrap">
              <button
                v-for="sz in SIZE_LIST"
                :key="sz"
                type="button"
                class="pb-chip"
                :class="{ active: selectedSizes.includes(sz) }"
                @click="selectedSizes = toggleIn(selectedSizes, sz)"
              >
                {{ pickBi(CREATURE_SIZE_LABELS[sz]) }}
              </button>
            </div>
            <div class="pb-chip-wrap">
              <div
                v-for="tr in BESTIARY_QUICK_TRAITS"
                :key="tr"
                class="pb-trait-item"
                :class="{
                  active: traitFilterState(tr) === 'include',
                  excluded: traitFilterState(tr) === 'exclude',
                }"
                data-testid="pf2e-quick-trait"
                :data-trait="tr"
                :data-state="traitFilterState(tr)"
              >
                <button
                  type="button"
                  class="pb-trait-main"
                  :title="t('pf2e.browser.traitFilterHint')"
                  @click="onTraitClick(tr)"
                  @contextmenu.prevent="onTraitContextMenu(tr)"
                >
                  <DuiIcon
                    v-if="traitFilterState(tr) === 'exclude'"
                    name="circle-x"
                    :size="11"
                  />
                  <DuiIcon v-else-if="traitFilterState(tr) === 'include'" name="check" :size="11" />
                  <span>{{ traitText(tr) }}</span>
                </button>
                <button
                  type="button"
                  class="pb-trait-toggle"
                  :class="{ excluded: traitFilterState(tr) === 'exclude' }"
                  :aria-pressed="traitFilterState(tr) === 'exclude'"
                  :aria-label="
                    traitFilterState(tr) === 'exclude'
                      ? t('pf2e.browser.traitUnexcludeAction', { name: traitText(tr) })
                      : t('pf2e.browser.traitExcludeAction', { name: traitText(tr) })
                  "
                  :title="
                    traitFilterState(tr) === 'exclude'
                      ? t('pf2e.browser.traitUnexcludeAction', { name: traitText(tr) })
                      : t('pf2e.browser.traitExcludeAction', { name: traitText(tr) })
                  "
                  data-testid="pf2e-quick-trait-toggle"
                  @click.stop="toggleTraitExclude(tr)"
                >
                  <DuiIcon name="circle-minus" :size="11" />
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- Equipment: Item Types, Weapon/Armor/Consumable, Price & Magic -->
        <template v-if="activeTab === 'equipment'">
          <section class="pb-group">
            <button
              type="button"
              class="pb-group-head"
              data-testid="pf2e-group-equipmentType"
              @click="toggleGroup('equipmentType')"
            >
              <span>{{ t('pf2e.browser.groups.equipmentType') }}</span>
              <DuiIcon
                :name="openGroups.equipmentType ? 'chevron-down' : 'chevron-right'"
                :size="13"
              />
            </button>
            <div v-if="openGroups.equipmentType" class="pb-group-body pb-chip-wrap">
              <button
                v-for="cat in BROWSER_TAB_MAP.equipment.categories"
                :key="cat"
                type="button"
                class="pb-chip"
                :class="{ active: selectedEquipmentCats.includes(cat) }"
                :aria-pressed="selectedEquipmentCats.includes(cat)"
                :data-testid="`pf2e-eq-type-${cat}`"
                @click="toggleEquipmentCategory(cat)"
              >
                {{ categoryLabel(cat) }}
              </button>
            </div>
          </section>

          <section class="pb-group">
            <button
              type="button"
              class="pb-group-head"
              data-testid="pf2e-group-weaponArmor"
              :aria-expanded="Boolean(openGroups.weaponArmor)"
              @click="toggleGroup('weaponArmor')"
            >
              <span>{{ t('pf2e.browser.groups.weaponArmor') }}</span>
              <DuiIcon
                :name="openGroups.weaponArmor ? 'chevron-down' : 'chevron-right'"
                :size="13"
              />
            </button>
            <div v-if="openGroups.weaponArmor" class="pb-group-body pb-stack">
              <div class="pb-subgroup" data-testid="pf2e-weapon-filters">
                <div class="pb-filter-section-head">
                  <span class="pb-sublabel">{{ t('pf2e.browser.weaponFilters') }}</span>
                  <span
                    class="pb-filter-count"
                    data-testid="pf2e-weapon-selected-count"
                  >
                    {{ t('pf2e.browser.sourceSelected', { count: weaponSelectedCount }) }}
                  </span>
                  <button
                    v-if="weaponSelectedCount > 0"
                    type="button"
                    class="pb-link-btn"
                    :aria-label="t('pf2e.browser.weaponClear')"
                    data-testid="pf2e-weapon-clear"
                    @click="clearWeaponFilters"
                  >
                    {{ t('pf2e.browser.sourceClear') }}
                  </button>
                </div>
                <span class="pb-sublabel">{{ t('pf2e.browser.weaponCategory') }}</span>
                <div class="pb-chip-wrap" data-testid="pf2e-weapon-category-list">
                  <button
                    v-for="opt in weaponCategoryOptions"
                    :key="opt.value"
                    type="button"
                    class="pb-chip"
                    :class="{ active: selectedWeaponCategories.includes(opt.value) }"
                    :aria-pressed="selectedWeaponCategories.includes(opt.value)"
                    :data-testid="`pf2e-weapon-category-${opt.value}`"
                    @click="toggleWeaponCategory(opt.value)"
                  >
                    {{ opt.label }}
                  </button>
                </div>
                <span class="pb-sublabel">{{ t('pf2e.browser.weaponGroup') }}</span>
                <DuiTextField
                  v-model="weaponGroupSearch"
                  :placeholder="t('pf2e.browser.weaponGroupSearch')"
                  icon="search"
                  size="sm"
                  data-testid="pf2e-weapon-group-search"
                />
                <div
                  class="pb-chip-wrap pb-group-chip-list"
                  data-testid="pf2e-weapon-group-list"
                >
                  <button
                    v-for="opt in filteredWeaponGroupOptions"
                    :key="opt.value"
                    type="button"
                    class="pb-chip"
                    :class="{ active: selectedWeaponGroups.includes(opt.value) }"
                    :aria-pressed="selectedWeaponGroups.includes(opt.value)"
                    :data-testid="`pf2e-weapon-group-${opt.value}`"
                    @click="toggleWeaponGroup(opt.value)"
                  >
                    {{ opt.label }}
                  </button>
                </div>
                <span
                  v-if="filteredWeaponGroupOptions.length === 0"
                  class="pb-sublabel"
                  data-testid="pf2e-weapon-group-no-matches"
                >
                  {{ t('pf2e.browser.groupNoMatches') }}
                </span>
              </div>

              <div class="pb-subgroup" data-testid="pf2e-armor-filters">
                <div class="pb-filter-section-head">
                  <span class="pb-sublabel">{{ t('pf2e.browser.armorFilters') }}</span>
                  <span
                    class="pb-filter-count"
                    data-testid="pf2e-armor-selected-count"
                  >
                    {{ t('pf2e.browser.sourceSelected', { count: armorSelectedCount }) }}
                  </span>
                  <button
                    v-if="armorSelectedCount > 0"
                    type="button"
                    class="pb-link-btn"
                    :aria-label="t('pf2e.browser.armorClear')"
                    data-testid="pf2e-armor-clear"
                    @click="clearArmorFilters"
                  >
                    {{ t('pf2e.browser.sourceClear') }}
                  </button>
                </div>
                <span class="pb-sublabel">{{ t('pf2e.browser.armorCategory') }}</span>
                <div class="pb-chip-wrap" data-testid="pf2e-armor-category-list">
                  <button
                    v-for="opt in armorCategoryOptions"
                    :key="opt.value"
                    type="button"
                    class="pb-chip"
                    :class="{ active: selectedArmorCategories.includes(opt.value) }"
                    :aria-pressed="selectedArmorCategories.includes(opt.value)"
                    :data-testid="`pf2e-armor-category-${opt.value}`"
                    @click="toggleArmorCategory(opt.value)"
                  >
                    {{ opt.label }}
                  </button>
                </div>
                <span class="pb-sublabel">{{ t('pf2e.browser.armorGroup') }}</span>
                <DuiTextField
                  v-model="armorGroupSearch"
                  :placeholder="t('pf2e.browser.armorGroupSearch')"
                  icon="search"
                  size="sm"
                  data-testid="pf2e-armor-group-search"
                />
                <div
                  class="pb-chip-wrap pb-group-chip-list"
                  data-testid="pf2e-armor-group-list"
                >
                  <button
                    v-for="opt in filteredArmorGroupOptions"
                    :key="opt.value"
                    type="button"
                    class="pb-chip"
                    :class="{ active: selectedArmorGroups.includes(opt.value) }"
                    :aria-pressed="selectedArmorGroups.includes(opt.value)"
                    :data-testid="`pf2e-armor-group-${opt.value}`"
                    @click="toggleArmorGroup(opt.value)"
                  >
                    {{ opt.label }}
                  </button>
                </div>
                <span
                  v-if="filteredArmorGroupOptions.length === 0"
                  class="pb-sublabel"
                  data-testid="pf2e-armor-group-no-matches"
                >
                  {{ t('pf2e.browser.groupNoMatches') }}
                </span>
              </div>

              <span class="pb-sublabel">{{ t('pf2e.browser.consumableCategory') }}</span>
              <DuiSelect
                v-model="selectedConsumableCategory"
                :options="consumableCategoryOptions"
                size="sm"
              />
            </div>
          </section>

          <section class="pb-group">
            <button
              type="button"
              class="pb-group-head"
              data-testid="pf2e-group-priceMagic"
              @click="toggleGroup('priceMagic')"
            >
              <span>{{ t('pf2e.browser.groups.priceMagic') }}</span>
              <DuiIcon
                :name="openGroups.priceMagic ? 'chevron-down' : 'chevron-right'"
                :size="13"
              />
            </button>
            <div v-if="openGroups.priceMagic" class="pb-group-body pb-stack">
              <div class="pb-two-col">
                <input
                  type="number"
                  class="pb-num-input"
                  :value="minPriceGp ?? ''"
                  :placeholder="t('pf2e.browser.priceMinGp')"
                  :aria-label="t('pf2e.browser.priceMinGp')"
                  min="0"
                  @input="minPriceGp = parseNullableNum($event)"
                />
                <input
                  type="number"
                  class="pb-num-input"
                  :value="maxPriceGp ?? ''"
                  :placeholder="t('pf2e.browser.priceMaxGp')"
                  :aria-label="t('pf2e.browser.priceMaxGp')"
                  min="0"
                  @input="maxPriceGp = parseNullableNum($event)"
                />
              </div>
              <DuiSelect v-model="equipmentMagic" :options="magicOptions" size="sm" />
            </div>
          </section>
        </template>

        <!-- Feats: Category, Class/Ancestry, Skill, Action Cost -->
        <section v-if="activeTab === 'feats'" class="pb-group">
          <button type="button" class="pb-group-head" @click="toggleGroup('featCategory')">
            <span>{{ t('pf2e.browser.groups.featCategory') }}</span>
            <DuiIcon
              :name="openGroups.featCategory ? 'chevron-down' : 'chevron-right'"
              :size="13"
            />
          </button>
          <div v-if="openGroups.featCategory" class="pb-group-body pb-stack">
            <div class="pb-chip-wrap">
              <button
                v-for="fc in FEAT_CATEGORY_LIST"
                :key="fc"
                type="button"
                class="pb-chip"
                :class="{ active: selectedFeatCategories.includes(fc) }"
                :data-testid="`pf2e-feat-cat-${fc}`"
                @click="selectedFeatCategories = toggleIn(selectedFeatCategories, fc)"
              >
                {{ pickBi(FEAT_CATEGORY_LABELS[fc]) }}
              </button>
            </div>
            <span class="pb-sublabel">{{ t('pf2e.browser.classOrAncestry') }}</span>
            <DuiSelect v-model="selectedFeatOriginTrait" :options="featOriginOptions" size="sm" />
            <span class="pb-sublabel">{{ t('pf2e.browser.groups.skill') }}</span>
            <div class="pb-chip-wrap pb-skill-list">
              <button
                v-for="sk in SKILL_LIST"
                :key="sk"
                type="button"
                class="pb-chip"
                :class="{ active: selectedSkills.includes(sk) }"
                :aria-pressed="selectedSkills.includes(sk)"
                :data-testid="`pf2e-skill-${sk}`"
                @click="selectedSkills = toggleIn(selectedSkills, sk)"
              >
                {{ pickBi(SKILL_LABELS_SIMPLE[sk]) }}
              </button>
            </div>
            <span class="pb-sublabel">{{ t('pf2e.browser.groups.actionCost') }}</span>
            <div class="pb-chip-wrap">
              <button
                v-for="opt in ACTION_COST_OPTIONS"
                :key="opt.value"
                type="button"
                class="pb-chip"
                :class="{ active: selectedActionCosts.includes(opt.value) }"
                :aria-pressed="selectedActionCosts.includes(opt.value)"
                :data-testid="`pf2e-action-cost-${opt.value}`"
                @click="selectedActionCosts = toggleIn(selectedActionCosts, opt.value)"
              >
                {{ pickBi(opt) }}
              </button>
            </div>
          </div>
        </section>

        <!-- Hazards: Complexity & Stealth DC -->
        <section v-if="activeTab === 'hazards'" class="pb-group">
          <button type="button" class="pb-group-head" @click="toggleGroup('hazardParams')">
            <span>{{ t('pf2e.browser.groups.hazardParams') }}</span>
            <DuiIcon
              :name="openGroups.hazardParams ? 'chevron-down' : 'chevron-right'"
              :size="13"
            />
          </button>
          <div v-if="openGroups.hazardParams" class="pb-group-body pb-stack">
            <DuiSelect v-model="hazardComplexity" :options="hazardComplexityOptions" size="sm" />
            <span class="pb-sublabel">{{ t('pf2e.browser.stealthDc') }}</span>
            <div class="pb-two-col">
              <input
                type="number"
                class="pb-num-input"
                :value="minStealthDc ?? ''"
                :placeholder="t('pf2e.browser.stealthMin')"
                :aria-label="t('pf2e.browser.stealthMin')"
                min="0"
                @input="minStealthDc = parseNullableNum($event)"
              />
              <input
                type="number"
                class="pb-num-input"
                :value="maxStealthDc ?? ''"
                :placeholder="t('pf2e.browser.stealthMax')"
                :aria-label="t('pf2e.browser.stealthMax')"
                min="0"
                @input="maxStealthDc = parseNullableNum($event)"
              />
            </div>
          </div>
        </section>

        <!-- Other: Entity Categories -->
        <section v-if="activeTab === 'other'" class="pb-group">
          <button type="button" class="pb-group-head" @click="toggleGroup('otherCategory')">
            <span>{{ t('pf2e.browser.groups.otherCategory') }}</span>
            <DuiIcon
              :name="openGroups.otherCategory ? 'chevron-down' : 'chevron-right'"
              :size="13"
            />
          </button>
          <div v-if="openGroups.otherCategory" class="pb-group-body pb-chip-wrap">
            <button
              v-for="cat in visibleOtherCategories"
              :key="cat"
              type="button"
              class="pb-chip"
              :class="{ active: selectedOtherCats.includes(cat) }"
              :data-testid="`pf2e-other-cat-${cat}`"
              @click="selectedOtherCats = toggleIn(selectedOtherCats, cat)"
            >
              {{ categoryLabel(cat) }}
            </button>
          </div>
        </section>

        <!-- Rarity (All Tabs) -->
        <section class="pb-group">
          <button type="button" class="pb-group-head" @click="toggleGroup('rarity')">
            <span>{{ t('pf2e.browser.groups.rarity') }}</span>
            <DuiIcon :name="openGroups.rarity ? 'chevron-down' : 'chevron-right'" :size="13" />
          </button>
          <div v-if="openGroups.rarity" class="pb-group-body pb-chip-wrap">
            <button
              v-for="r in RARITIES"
              :key="r"
              type="button"
              class="pb-chip"
              :class="{ active: selectedRarities.includes(r) }"
              :data-rarity="r"
              @click="selectedRarities = toggleIn(selectedRarities, r)"
            >
              {{ getRarityLabel(r, loc) }}
            </button>
          </div>
        </section>

        <!-- Traits + AND/OR toggle (All Tabs) -->
        <section class="pb-group">
          <button type="button" class="pb-group-head" @click="toggleGroup('traits')">
            <span>{{ t('pf2e.browser.groups.traits') }}</span>
            <DuiIcon :name="openGroups.traits ? 'chevron-down' : 'chevron-right'" :size="13" />
          </button>
          <div v-if="openGroups.traits" class="pb-group-body pb-stack">
            <DuiSegmented
              v-model="traitMode"
              :options="traitModeOptions"
              :label="t('pf2e.browser.traitModeLabel')"
              size="sm"
            />
            <DuiTextField
              v-model="traitSearch"
              :placeholder="t('pf2e.browser.traitSearchPlaceholder')"
              size="sm"
              data-testid="pf2e-trait-search"
            />
            <div v-if="selectedTraits.length > 0" class="pb-subgroup">
              <span class="pb-sublabel">{{ t('pf2e.browser.includedTraits') }}</span>
              <div class="pb-chip-wrap">
                <div
                  v-for="tr in selectedTraits"
                  :key="tr"
                  class="pb-trait-item active"
                  data-testid="pf2e-trait-included"
                  :data-trait="tr"
                  data-state="include"
                >
                  <button
                    type="button"
                    class="pb-trait-main"
                    :title="t('pf2e.browser.traitFilterHint')"
                    @click="onTraitClick(tr)"
                    @contextmenu.prevent="onTraitContextMenu(tr)"
                  >
                    <DuiIcon name="check" :size="11" />
                    <span>{{ traitText(tr) }}</span>
                  </button>
                  <button
                    type="button"
                    class="pb-trait-toggle"
                    :aria-pressed="false"
                    :aria-label="t('pf2e.browser.traitExcludeAction', { name: traitText(tr) })"
                    :title="t('pf2e.browser.traitExcludeAction', { name: traitText(tr) })"
                    data-testid="pf2e-trait-toggle"
                    @click.stop="setTraitFilter(tr, 'exclude')"
                  >
                    <DuiIcon name="circle-minus" :size="11" />
                  </button>
                </div>
              </div>
            </div>
            <div
              v-if="omittedTraits.length > 0"
              class="pb-subgroup"
              data-testid="pf2e-omitted-traits"
            >
              <span class="pb-sublabel">{{ t('pf2e.browser.excludedTraits') }}</span>
              <div class="pb-chip-wrap">
                <div
                  v-for="tr in omittedTraits"
                  :key="tr"
                  class="pb-trait-item excluded"
                  data-testid="pf2e-trait-excluded"
                  :data-trait="tr"
                  data-state="exclude"
                >
                  <button
                    type="button"
                    class="pb-trait-main"
                    :title="t('pf2e.browser.traitFilterHint')"
                    @click="onTraitClick(tr)"
                    @contextmenu.prevent="onTraitContextMenu(tr)"
                  >
                    <DuiIcon name="circle-x" :size="11" />
                    <span>{{ traitText(tr) }}</span>
                  </button>
                  <button
                    type="button"
                    class="pb-trait-toggle excluded"
                    :aria-pressed="true"
                    :aria-label="t('pf2e.browser.traitUnexcludeAction', { name: traitText(tr) })"
                    :title="t('pf2e.browser.traitUnexcludeAction', { name: traitText(tr) })"
                    @click.stop="toggleTraitExclude(tr)"
                  >
                    <DuiIcon name="x" :size="11" />
                  </button>
                </div>
              </div>
            </div>
            <div class="pb-chip-wrap pb-trait-suggestions">
              <div
                v-for="tr in filteredTraitSuggestions"
                :key="tr"
                class="pb-trait-item"
                data-testid="pf2e-trait-suggestion"
                :data-trait="tr"
                data-state="neutral"
              >
                <button
                  type="button"
                  class="pb-trait-main"
                  :title="t('pf2e.browser.traitFilterHint')"
                  @click="setTraitFilter(tr, 'include')"
                  @contextmenu.prevent="setTraitFilter(tr, 'exclude')"
                >
                  <span>{{ traitText(tr) }}</span>
                </button>
                <button
                  type="button"
                  class="pb-trait-toggle"
                  :aria-pressed="false"
                  :aria-label="t('pf2e.browser.traitExcludeAction', { name: traitText(tr) })"
                  :title="t('pf2e.browser.traitExcludeAction', { name: traitText(tr) })"
                  data-testid="pf2e-trait-toggle"
                  @click.stop="toggleTraitExclude(tr)"
                >
                  <DuiIcon name="circle-minus" :size="11" />
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- Source Publication (All Tabs) -->
        <section class="pb-group">
          <button
            type="button"
            class="pb-group-head"
            data-testid="pf2e-group-source"
            @click="toggleGroup('source')"
          >
            <span>{{ t('pf2e.browser.groups.sources') }}</span>
            <DuiIcon :name="openGroups.source ? 'chevron-down' : 'chevron-right'" :size="13" />
          </button>
          <div v-if="openGroups.source" class="pb-group-body pb-stack">
            <DuiTextField
              v-model="sourceSearch"
              :placeholder="t('pf2e.browser.sourceSearch')"
              icon="search"
              size="sm"
              data-testid="pf2e-source-search"
            />
            <div class="pb-source-meta">
              <span class="pb-sublabel" data-testid="pf2e-source-selected-count">
                {{ t('pf2e.browser.sourceSelected', { count: selectedSources.length }) }}
              </span>
              <button
                v-if="selectedSources.length > 0"
                type="button"
                class="pb-link-btn"
                data-testid="pf2e-source-clear"
                @click="clearSelectedSources"
              >
                {{ t('pf2e.browser.sourceClear') }}
              </button>
            </div>
            <div class="pb-source-list" data-testid="pf2e-source-list">
              <div
                v-for="src in filteredSources"
                :key="src"
                class="pb-source-row"
                :class="{ active: isSourceSelected(src) }"
                :data-source="src"
                data-testid="pf2e-source-option"
              >
                <DuiCheckbox
                  :model-value="isSourceSelected(src)"
                  :label="src"
                  @update:model-value="toggleSource(src)"
                />
              </div>
              <span
                v-if="filteredSources.length === 0"
                class="pb-sublabel"
                data-testid="pf2e-source-no-matches"
              >
                {{ t('pf2e.browser.sourceNoMatches') }}
              </span>
            </div>
          </div>
        </section>

        <div class="pb-filter-foot">
          {{
            t('pf2e.browser.translatedCount', {
              ru: tabCatalog.translatedCount,
              total: tabCatalog.totalCount,
            })
          }}
        </div>
      </aside>

      <!-- CENTER: Virtualized Entry List -->
      <section class="pb-list-col">
        <div v-if="loading && results.length === 0" class="pb-center">
          <DuiSpinner />
        </div>
        <p v-else-if="results.length === 0" class="pf2e-muted pb-center">
          {{ t('pf2e.browser.noMatchingEntriesFound') }}
        </p>
        <DuiVirtualList
          v-else
          :items="results"
          :item-height="56"
          :overscan="8"
          class="pb-vlist"
          @visible-range="onVisibleRange"
        >
          <template #default="{ item: entry }">
            <div
              class="pb-item"
              :class="{ active: selectedEntry?.id === entry.id }"
              :data-rarity="entry.rarity"
              draggable="true"
              data-testid="pf2e-compendium-entry"
              @click="selectEntry(entry)"
              @dblclick="onRowDblClick($event, entry)"
              @dragstart="onDragStart($event, entry)"
            >
              <img
                :src="resolvePf2eIcon(entry.img, entry.category)"
                :alt="displayName(entry)"
                class="pb-row-icon"
                loading="lazy"
              />
              <div class="pb-item-text">
                <div class="pb-item-title-line">
                  <span class="pb-item-name">{{ displayName(entry) }}</span>
                  <span
                    class="pb-lang-tag"
                    :class="{ ru: entryHasRussian(entry) }"
                    data-testid="pf2e-entry-lang"
                  >
                    {{
                      entryHasRussian(entry)
                        ? t('pf2e.browser.langBadgeRu')
                        : t('pf2e.browser.langBadgeEn')
                    }}
                  </span>
                </div>
                <div class="pb-item-meta">
                  <span v-if="secondaryName(entry)" class="pb-alt-name">{{
                    secondaryName(entry)
                  }}</span>
                  <span v-else>{{ categoryLabel(entry.category) }}</span>
                  <span v-if="formatActionBadge(entry.facets?.actionCost, loc)" class="pb-act-pill">
                    {{ formatActionBadge(entry.facets?.actionCost, loc) }}
                  </span>
                  <span v-if="entry.priceCp" class="pb-price-pill">
                    {{ formatPriceCompact(entry.priceCp, loc) }}
                  </span>
                </div>
              </div>
              <div class="pb-row-right">
                <span class="pb-lv-badge">{{ levelBadge(entry) }}</span>
                <div class="pb-row-actions">
                  <DuiIconButton
                    v-if="ctx.openEntryPreview"
                    icon="book-open"
                    size="sm"
                    :label="t('pf2e.browser.openSheetHint')"
                    data-testid="pf2e-compendium-open-sheet"
                    @click.stop="openEntryPreview(entry)"
                    @dblclick.stop
                  />
                  <DuiIconButton
                    v-if="ctx.postChatCard"
                    icon="message-square"
                    size="sm"
                    :label="t('pf2e.browser.sendToChat')"
                    @click.stop="sendEntryToChat(entry)"
                    @dblclick.stop
                  />
                  <DuiIconButton
                    icon="download"
                    size="sm"
                    :label="t('pf2e.browser.importToWorld')"
                    @click.stop="importEntry(entry, false)"
                    @dblclick.stop
                  />
                  <DuiIconButton
                    v-if="entry.documentType === 'Actor' && ctx.isGm"
                    icon="user-plus"
                    size="sm"
                    :label="t('pf2e.browser.importSpawnToken')"
                    @click.stop="importEntry(entry, true)"
                    @dblclick.stop
                  />
                </div>
              </div>
            </div>
          </template>
        </DuiVirtualList>
        <div
          v-if="loadingMore"
          class="pb-load-more"
          data-testid="pf2e-browser-loading-more"
          role="status"
        >
          <DuiSpinner :size="16" />
        </div>
        <div
          v-if="nextPageError"
          class="pb-next-page-error"
          data-testid="pf2e-browser-next-page-error"
          role="alert"
        >
          <span>{{ t('pf2e.browser.loadMoreError') }}</span>
          <DuiButton
            variant="secondary"
            size="sm"
            icon="refresh-cw"
            data-testid="pf2e-browser-retry-next-page"
            @click="retryNextPage"
          >
            {{ t('pf2e.browser.retryLoadMore') }}
          </DuiButton>
        </div>
      </section>

      <!-- RIGHT: Rich Entry Preview -->
      <main class="pb-preview">
        <template v-if="selectedEntry">
          <div class="pb-preview-head">
            <img
              :src="resolvePf2eIcon(selectedEntry.img, selectedEntry.category)"
              :alt="displayName(selectedEntry)"
              class="pb-preview-icon"
            />
            <div class="pb-preview-titles">
              <div class="pf2e-row">
                <h3 class="pf2e-name-title">{{ displayName(selectedEntry) }}</h3>
                <span class="pb-lang-tag" :class="{ ru: entryHasRussian(selectedEntry) }">
                  {{
                    entryHasRussian(selectedEntry)
                      ? t('pf2e.browser.langBadgeRu')
                      : t('pf2e.browser.langBadgeEn')
                  }}
                </span>
              </div>
              <span class="pf2e-muted">
                <template v-if="secondaryName(selectedEntry)"
                  >{{ secondaryName(selectedEntry) }} ·
                </template>
                {{ selectedEntry.source }}
              </span>
            </div>
            <span class="pf2e-level-pill">
              {{ categoryLabel(selectedEntry.category) }} · {{ t('pf2e.common.lv') }}
              {{ levelBadge(selectedEntry) }}
            </span>
          </div>

          <div class="pf2e-traits">
            <span class="pf2e-trait" :data-rarity="selectedEntry.rarity">{{
              getRarityLabel(selectedEntry.rarity, loc)
            }}</span>
            <span v-for="tr in selectedEntry.traits" :key="tr" class="pf2e-trait" :title="tr">
              {{ traitText(tr) }}
            </span>
            <span
              v-for="trad in selectedEntry.traditions ?? []"
              :key="trad"
              class="pf2e-trait pb-trad-badge"
            >
              {{ pickBi(TRADITION_DISPLAY[trad]) }}
            </span>
          </div>

          <div v-if="previewStats.length > 0" class="pb-stats-strip">
            <div v-for="st in previewStats" :key="st.label" class="pb-stat-chip">
              <span class="pb-stat-k">{{ st.label }}</span>
              <span class="pb-stat-v">{{ st.value }}</span>
            </div>
          </div>

          <div v-if="detailsLoading && selectedEntry.partial" class="pb-center">
            <DuiSpinner />
          </div>
          <DuiEnrichedText
            v-else
            :content="displayDescHtml(selectedEntry)"
            :is-gm="ctx.isGm"
            :preview="true"
            class="pb-desc"
          />

          <div v-if="selectedEntry.rules.length > 0" class="pf2e-muted">
            {{ t('pf2e.browser.builtInRules') }} {{ selectedEntry.rules.length }}
          </div>

          <div class="pb-actions">
            <DuiButton
              v-if="ctx.postChatCard"
              variant="secondary"
              icon="message-square"
              size="sm"
              data-testid="pf2e-compendium-to-chat"
              @click="sendEntryToChat(selectedEntry)"
            >
              {{ t('pf2e.browser.sendToChat') }}
            </DuiButton>
            <DuiButton
              variant="primary"
              icon="download"
              size="sm"
              data-testid="pf2e-compendium-import"
              @click="importEntry(selectedEntry, false)"
            >
              {{ t('pf2e.browser.importToWorld') }}
            </DuiButton>
            <DuiButton
              v-if="selectedEntry.documentType === 'Actor' && ctx.isGm"
              variant="secondary"
              icon="user-plus"
              size="sm"
              data-testid="pf2e-compendium-spawn"
              @click="importEntry(selectedEntry, true)"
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

.pb-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 6px 10px 0;
  background: var(--dui-header-grad);
  border-bottom: 1px solid var(--dui-border-brass);
  overflow-x: auto;
  flex: none;
}

.pb-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: var(--dui-radius-sm) var(--dui-radius-sm) 0 0;
  background: transparent;
  color: var(--dui-text-muted);
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.pb-tab:hover {
  color: var(--dui-text);
  background: var(--dui-raised);
}

.pb-tab.active {
  color: var(--dui-accent);
  background: var(--dui-raised);
  border-color: var(--dui-border-brass);
}

.pb-tab-count {
  font-size: 0.68rem;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
}

.pb-tab.active .pb-tab-count {
  color: var(--dui-accent);
}

.pb-toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--dui-border);
  background: var(--dui-raised);
  flex-wrap: wrap;
  flex: none;
}

.pb-search-box {
  flex: 1 1 180px;
  min-width: 140px;
}

.pb-sort-box {
  width: 146px;
  flex: none;
}

.pb-workspace {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: 236px minmax(250px, 1fr) minmax(270px, 1.05fr);
}

@media (max-width: 860px) {
  .pb-workspace {
    grid-template-columns: 200px 1fr;
  }
  .pb-preview {
    display: none;
  }
}

.pb-filters-col {
  border-right: 1px solid var(--dui-border);
  overflow-y: auto;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  background: var(--dui-sunken);
  min-height: 0;
}

.pb-group {
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  overflow: hidden;
  flex: none;
}

.pb-group-head {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 8px;
  border: none;
  background: var(--dui-raised);
  color: var(--dui-accent);
  font-size: 0.74rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  cursor: pointer;
}

.pb-group-body {
  padding: 7px 8px;
}

.pb-stack {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pb-two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.pb-num-input {
  width: 100%;
  min-width: 0;
  padding: 4px 7px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-raised);
  color: var(--dui-text);
  font-size: 0.76rem;
  font-variant-numeric: tabular-nums;
  box-sizing: border-box;
}

.pb-num-input:focus {
  outline: none;
  border-color: var(--dui-accent);
}

.pb-sublabel {
  font-size: 0.69rem;
  color: var(--dui-text-muted);
  font-weight: 600;
}

.pb-rank-grid {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 3px;
}

.pb-chip-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.pb-trait-suggestions {
  max-height: 112px;
  overflow-y: auto;
}

.pb-skill-list {
  max-height: 156px;
  overflow-y: auto;
  padding-right: 2px;
}

.pb-source-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.pb-active-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--dui-border);
  background: var(--dui-raised);
  color: var(--dui-accent);
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.pb-active-chip {
  gap: 4px;
}

.pb-filter-section-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.pb-filter-count {
  font-size: 0.68rem;
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
  margin-left: auto;
}

.pb-group-chip-list {
  max-height: 156px;
  overflow-y: auto;
  padding-right: 2px;
}

.pb-link-btn {
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dui-accent);
  font-size: 0.69rem;
  font-weight: 600;
  cursor: pointer;
}

.pb-link-btn:hover {
  text-decoration: underline;
}

.pb-link-btn:focus-visible {
  outline: none;
  box-shadow: var(--dui-focus-ring);
  border-radius: var(--dui-radius-sm);
}

.pb-source-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 176px;
  overflow-y: auto;
  padding: 2px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.pb-source-row {
  display: flex;
  flex: none;
  align-items: center;
  min-height: 24px;
  padding: 3px 4px;
  border-radius: var(--dui-radius-sm);
  font-size: 0.72rem;
  line-height: 1.25;
}

.pb-source-row.active {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.pb-source-row :deep(.dui-check) {
  align-items: center;
  min-height: 0;
  width: 100%;
}

.pb-source-row :deep(.box) {
  margin-top: 0;
}

.pb-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 2px 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-raised);
  color: var(--dui-text-muted);
  font-size: 0.7rem;
  font-weight: 600;
  cursor: pointer;
}

.pb-chip:hover {
  border-color: var(--dui-border-brass);
  color: var(--dui-text);
}

.pb-chip.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.pb-chip:focus-visible {
  outline: none;
  box-shadow: var(--dui-focus-ring);
}

.pb-subgroup {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pb-trait-item {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-raised);
  overflow: hidden;
}

.pb-trait-item.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.pb-trait-item.excluded {
  border-color: var(--dui-danger);
  background: var(--dui-danger-soft);
}

.pb-trait-main {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 6px;
  border: none;
  background: transparent;
  color: var(--dui-text-muted);
  font-size: 0.7rem;
  font-weight: 600;
  cursor: pointer;
}

.pb-trait-item.active .pb-trait-main {
  color: var(--dui-accent);
}

.pb-trait-item.excluded .pb-trait-main {
  color: var(--dui-danger);
}

.pb-trait-toggle {
  display: inline-grid;
  place-items: center;
  width: 20px;
  min-height: 20px;
  padding: 0 4px;
  border: none;
  border-left: 1px solid var(--dui-border);
  background: transparent;
  color: var(--dui-text-muted);
  cursor: pointer;
}

.pb-trait-toggle:hover,
.pb-trait-toggle.excluded {
  color: var(--dui-danger);
}

.pb-trait-main:focus-visible,
.pb-trait-toggle:focus-visible {
  outline: none;
  box-shadow: var(--dui-focus-ring);
}

.pb-filter-foot {
  margin-top: auto;
  padding: 6px 4px 2px;
  font-size: 0.7rem;
  color: var(--dui-text-muted);
  text-align: center;
}

.pb-list-col {
  position: relative;
  border-right: 1px solid var(--dui-border);
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.pb-load-more {
  position: absolute;
  left: 50%;
  bottom: 8px;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 4px 8px;
  border-radius: 999px;
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-panel);
  pointer-events: none;
}

.pb-next-page-error {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-top: 1px solid var(--dui-border);
  background: var(--dui-raised);
  color: var(--dui-text-muted);
  font-size: 0.74rem;
}

.pb-vlist {
  flex: 1 1 auto;
  min-height: 0;
  padding: 4px 6px;
}

.pb-center {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 24px;
  text-align: center;
}

.pb-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 7px;
  margin-bottom: 3px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid transparent;
  border-left: 3px solid transparent;
  background: transparent;
  color: var(--dui-text);
  cursor: pointer;
  min-width: 0;
}

.pb-item[data-rarity='uncommon'] {
  border-left-color: #d67a32;
}
.pb-item[data-rarity='rare'] {
  border-left-color: #548be0;
}
.pb-item[data-rarity='unique'] {
  border-left-color: #b46ee8;
}

.pb-item:hover {
  background: var(--dui-raised);
}

.pb-item.active {
  background: var(--dui-accent-soft);
  border-color: var(--dui-border-brass);
}

.pb-row-icon {
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 4px;
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  object-fit: cover;
}

.pb-item-text {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pb-item-title-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.pb-item-name {
  font-weight: 600;
  font-size: 0.82rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pb-lang-tag {
  flex: none;
  font-size: 0.62rem;
  font-weight: 700;
  padding: 0 4px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  letter-spacing: 0.04em;
}

.pb-lang-tag.ru {
  border-color: var(--dui-border-brass);
  color: var(--dui-accent);
}

.pb-item-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 0.7rem;
  color: var(--dui-text-muted);
  min-width: 0;
}

.pb-alt-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pb-act-pill,
.pb-price-pill {
  flex: none;
  padding: 0 4px;
  border-radius: 3px;
  background: var(--dui-sunken);
  color: var(--dui-accent);
  font-size: 0.66rem;
  font-weight: 700;
}

.pb-row-right {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
}

.pb-lv-badge {
  min-width: 24px;
  padding: 2px 5px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  color: var(--dui-accent);
  font-size: 0.72rem;
  font-weight: 700;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.pb-row-actions {
  display: none;
  align-items: center;
  gap: 2px;
}

.pb-item:hover .pb-row-actions,
.pb-item.active .pb-row-actions {
  display: inline-flex;
}

.pb-preview {
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}

.pb-preview-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.pb-preview-icon {
  width: 44px;
  height: 44px;
  flex: none;
  border-radius: 5px;
  border: 1px solid var(--dui-border-brass-strong);
  background: var(--dui-sunken);
  object-fit: cover;
}

.pb-preview-titles {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pb-trad-badge {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.pb-stats-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pb-stat-chip {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 4px 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-raised);
}

.pb-stat-k {
  font-size: 0.64rem;
  text-transform: uppercase;
  color: var(--dui-text-muted);
}

.pb-stat-v {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--dui-text);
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
