<script setup lang="ts">
import { computed } from 'vue';
import { plainFormula, type ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSwitch,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import {
  ACTION_TYPES,
  AFFLICTION_CATEGORIES,
  ARMOR_CATEGORIES,
  ATTRIBUTE_ABBREVIATIONS,
  type MAGIC_TRADITIONS,
  PHYSICAL_ITEM_TYPES,
  SAVE_TYPES,
  SPELLCASTING_TYPES,
  SPELL_PASSIVE_DEFENSES,
  WEAPON_CATEGORIES,
  type AttributeSlug,
  type ProficiencyRank,
} from '../../constants/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import {
  loadSpell,
  spellBaseRank,
  spellDamageFormula,
  spellVariants,
  type SpellDamagePart,
} from '../../magic/index.js';
import type {
  AttributeSlot,
  GivenItem,
  KitSystemData,
  MeleeSystemData,
} from '../../schemas/index.js';
import Pf2ePublicationCard from '../Pf2ePublicationCard.vue';
import Pf2eAttributeSlots from './Pf2eAttributeSlots.vue';
import Pf2eGivenItems from './Pf2eGivenItems.vue';
import Pf2eKitItems from './Pf2eKitItems.vue';
import Pf2ePriceField from './Pf2ePriceField.vue';
import Pf2eTagField from './Pf2eTagField.vue';
import Pf2ePhysicalForm from './physical/Pf2ePhysicalForm.vue';
import Pf2eDamageParts, { type DamagePartRow } from './Pf2eDamageParts.vue';
import { SPELL_AREA_LABELS } from '../compendiumBrowserConfig.js';
import {
  getAttributeOptions,
  getAttributeShort,
  getProficiencyOptions,
  getProficiencyShort,
  getSaveLabel,
  getTraditionOptions,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';

const AREA_TYPES = ['', 'burst', 'cone', 'emanation', 'line', 'square'] as const;
const DEITY_CATEGORIES = ['deity', 'pantheon', 'covenant', 'philosophy'] as const;
const PERIODS = ['turn', 'round', 'PT1M', 'PT10M', 'PT1H', 'PT24H', 'day', 'P1W', 'P1M', 'P1Y'];
const HAS_OTHER_TAGS = new Set(['action', 'deity', 'feat']);
const SANCTIFICATIONS = ['none', 'holy', 'unholy', 'either'] as const;

const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  /** As it is stored, with the defaults of its type. */
  item: ItemDocument;
  /** With everything its runes, its material and its owner add. */
  prepared: ItemDocument;
  sys: Record<string, unknown>;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-nested': [key: string, patch: Record<string, unknown>];
}>();

const { t } = useI18n();

/** A lore of a creature is a number, that of a character is a rank. */
const ownerType = computed(
  () => props.ctx.getWorldActors().find((it) => it.id === props.ctx.parentActorId)?.type,
);

const isPhysical = computed(() => PHYSICAL_ITEM_TYPES.has(props.item.type));

const defenseOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...SPELL_PASSIVE_DEFENSES.map((d) => ({ value: d, label: t(`pf2e.item.passiveDefenses.${d}`) })),
]);
/** Choices named in the texts of the sheet; an empty one is a dash. */
const named = (values: readonly string[], group: string): SelectOption<string>[] =>
  values.map((value) => ({ value, label: value ? t(`pf2e.itemSheet.${group}.${value}`) : '—' }));
const actionTypeOptions = computed(() => named(ACTION_TYPES, 'actionTypes'));
const spellcastingTypeOptions = computed<SelectOption<string>[]>(() =>
  SPELLCASTING_TYPES.map((c) => ({ value: c, label: t(`pf2e.character.castingTypes.${c}`) })),
);
const traditionOptions = computed(() => getTraditionOptions(props.locale));
const saveSelectOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...SAVE_TYPES.map((s) => ({ value: s, label: getSaveLabel(s, props.locale) })),
]);
const areaTypeOptions = computed<SelectOption<string>[]>(() =>
  AREA_TYPES.map((a) => ({ value: a, label: a ? SPELL_AREA_LABELS[a][props.locale] : '—' })),
);
const attrOptions = computed(() => getAttributeOptions(props.locale));

const slotsOf = (key: 'boosts' | 'flaws'): AttributeSlot[] =>
  (props.sys[key] as AttributeSlot[] | undefined) ?? [];

const profOptions = computed(() => getProficiencyOptions(props.locale));
const afflictionCatOptions = computed<SelectOption<string>[]>(() =>
  AFFLICTION_CATEGORIES.map((c) => ({ value: c, label: formatTraitLabel(c, props.locale) })),
);
const periodOptions = computed<SelectOption<string>[]>(() => {
  const own = String(obj('frequency')['per'] ?? 'day');
  return [
    ...(PERIODS.includes(own) ? [] : [{ value: own, label: own }]),
    ...PERIODS.map((value) => ({ value, label: t(`pf2e.itemSheet.per.${value}`) })),
  ];
});
const deityCatOptions = computed(() => named(DEITY_CATEGORIES, 'deityCategories'));
const sanctOptions = computed(() => named(SANCTIFICATIONS, 'sanctifications'));
const meleeTypeOptions = computed<SelectOption<string>[]>(() => [
  { value: 'melee', label: t('pf2e.npc.meleeBadge') },
  { value: 'ranged', label: t('pf2e.npc.rangedBadge') },
]);
const heightenTypeOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  { value: 'interval', label: t('pf2e.item.heightenInterval') },
  { value: 'fixed', label: t('pf2e.item.heightenFixed') },
]);

function obj(key: string): Record<string, unknown> {
  return (props.sys[key] as Record<string, unknown> | undefined) ?? {};
}

function csvToArr(raw: string): string[] {
  return raw
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

function arrToCsv(val: unknown): string {
  return Array.isArray(val) ? val.map(String).join(', ') : '';
}

const csvToLevels = (raw: string): number[] =>
  [...new Set(csvToArr(raw).map(Number))]
    .filter((lv) => Number.isInteger(lv) && lv >= 1 && lv <= 20)
    .sort((a, b) => a - b);

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
const otherTags = computed(() => [
  ...new Set([...strings(props.sys['otherTags']), ...strings(obj('traits')['otherTags'])]),
]);
function setOtherTags(tags: string[]): void {
  const { otherTags: _moved, ...traits } = obj('traits');
  emit('patch-system', { otherTags: tags, traits });
}
const publication = computed(() => {
  const own = obj('publication');
  return {
    title: String(own['title'] || props.sys['source'] || ''),
    authors: String(own['authors'] ?? ''),
    license: String(own['license'] ?? ''),
    remaster: own['remaster'] !== false,
  };
});

const givenItems = computed(() => (props.sys['items'] as GivenItem[] | undefined) ?? []);

const CLASS_LEVELS = [
  'classFeatLevels',
  'ancestryFeatLevels',
  'skillFeatLevels',
  'generalFeatLevels',
  'skillIncreaseLevels',
] as const;
const CLASS_RANKS = [
  { key: 'attacks', labelKey: 'attackRanks', slugs: WEAPON_CATEGORIES, names: 'weaponCats' },
  { key: 'defenses', labelKey: 'defenseRanks', slugs: ARMOR_CATEGORIES, names: 'armorCats' },
] as const;

function toggleTradition(tr: (typeof MAGIC_TRADITIONS)[number]): void {
  const cur = Array.isArray(props.sys['traditions'])
    ? [...(props.sys['traditions'] as string[])]
    : [];
  const idx = cur.indexOf(tr);
  if (idx >= 0) cur.splice(idx, 1);
  else cur.push(tr);
  emit('patch-system', { traditions: cur });
}

function toggleKeyAbility(attr: AttributeSlug): void {
  const cur = Array.isArray(props.sys['keyAbilityOptions'])
    ? [...(props.sys['keyAbilityOptions'] as string[])]
    : ['str'];
  const idx = cur.indexOf(attr);
  if (idx >= 0 && cur.length > 1) cur.splice(idx, 1);
  else if (idx < 0) cur.push(attr);
  emit('patch-system', { keyAbilityOptions: cur });
}

function cycleNestedRank(groupKey: string, subKey: string): void {
  if (!props.ctx.editable) return;
  const g = obj(groupKey);
  const cur = (Number(g[subKey] ?? 0) as ProficiencyRank) || 0;
  emit('patch-nested', groupKey, { [subKey]: ((cur + 1) % 5) as ProficiencyRank });
}

function cycleTopRank(key: string): void {
  if (!props.ctx.editable) return;
  const cur = (Number(props.sys[key] ?? 0) as ProficiencyRank) || 0;
  emit('patch-system', { [key]: ((cur + 1) % 5) as ProficiencyRank });
}

const kitItems = computed(() => (props.sys['items'] as KitSystemData['items'] | undefined) ?? []);

// Affliction stages editor
interface AffStage {
  stage: number;
  duration: string;
  damage: string;
  conditions: string[];
  description: string;
}

const afflictionStages = computed<AffStage[]>(() =>
  Array.isArray(props.sys['stages']) ? (props.sys['stages'] as AffStage[]) : [],
);

function addAfflictionStage(): void {
  if (!props.ctx.editable) return;
  const nextNum = afflictionStages.value.length + 1;
  emit('patch-system', {
    stages: [
      ...afflictionStages.value,
      { stage: nextNum, duration: '1 round', damage: '1d6', conditions: [], description: '' },
    ],
  });
}

function updateAfflictionStage(idx: number, patch: Partial<AffStage>): void {
  if (!props.ctx.editable) return;
  emit('patch-system', {
    stages: afflictionStages.value.map((st, i) => (i === idx ? { ...st, ...patch } : st)),
  });
}

function removeAfflictionStage(idx: number): void {
  if (!props.ctx.editable) return;
  emit('patch-system', {
    stages: afflictionStages.value
      .filter((_, i) => i !== idx)
      .map((st, i) => ({ ...st, stage: i + 1 })),
  });
}

// Melee damage rolls editor
const meleeDamageRolls = computed<MeleeSystemData['damageRolls']>(() =>
  Array.isArray(props.sys['damageRolls'])
    ? (props.sys['damageRolls'] as MeleeSystemData['damageRolls'])
    : [],
);
const meleeParts = computed<DamagePartRow[]>(() =>
  meleeDamageRolls.value.map((roll, i) => ({
    id: String(i),
    formula: roll.damage,
    type: roll.damageType,
    category: roll.category,
  })),
);

const setMeleeRolls = (damageRolls: unknown[]): void => emit('patch-system', { damageRolls });

function updateMeleePart(id: string, patch: Partial<DamagePartRow>): void {
  // An empty formula is still being typed
  if (patch.formula !== undefined && !patch.formula.trim()) return;
  setMeleeRolls(
    meleeDamageRolls.value.map((roll, i) =>
      String(i) === id
        ? {
            damage: patch.formula ?? roll.damage,
            damageType: patch.type ?? roll.damageType,
            category: patch.category === undefined ? roll.category : patch.category,
          }
        : roll,
    ),
  );
}

const spellSteps = computed(() => {
  const heightening = obj('heightening');
  return heightening['type'] === 'interval'
    ? ((heightening['damage'] as Record<string, string> | undefined) ?? {})
    : null;
});
const spellParts = computed<DamagePartRow[]>(() =>
  Object.entries(obj('damage')).map(([id, part]) => ({
    ...(part as SpellDamagePart),
    id,
    step: spellSteps.value?.[id],
  })),
);

function addSpellPart(): void {
  let id = 0;
  while (String(id) in obj('damage')) id += 1;
  emit('patch-nested', 'damage', {
    [id]: {
      formula: '1d6',
      type: 'untyped',
      category: null,
      materials: [],
      kinds: ['damage'],
      applyMod: false,
    },
  });
}

function updateSpellPart(id: string, patch: Partial<DamagePartRow>): void {
  const { step, ...rest } = patch;
  if (step !== undefined) {
    emit('patch-nested', 'heightening', { damage: { ...spellSteps.value, [id]: step } });
    return;
  }
  if (rest.formula !== undefined && !rest.formula.trim()) return;
  emit('patch-nested', 'damage', { [id]: { ...(obj('damage')[id] as object), ...rest } });
}

function removeSpellPart(id: string): void {
  const { [id]: _removed, ...damage } = obj('damage');
  emit('patch-system', { damage });
}

/** What the spell deals at each fixed rank and in each variant. */
const spellLayers = computed(() => [
  ...Object.entries(
    (obj('heightening')['levels'] as Record<string, unknown> | undefined) ?? {},
  ).map(([rank]) => ({
    key: `rank-${rank}`,
    label: `${t('pf2e.character.rank')} ${rank}`,
    rank: Number(rank),
  })),
  ...spellVariants(props.item).map((variant) => ({
    key: variant.id,
    label: variant.name || props.item.name,
    variantId: variant.id,
  })),
]);

const layerText = (layer: { rank?: number; variantId?: string }): string => {
  const loaded = loadSpell(props.item, {
    rank: layer.rank ?? spellBaseRank(props.item),
    variantId: layer.variantId,
  });
  return [plainFormula(spellDamageFormula(loaded)), loaded.target].filter(Boolean).join(' · ');
};
</script>

<template>
  <div class="pf2e-scroll">
    <!-- Things: weapon, armor, shield, equipment, consumable, ammo, book, backpack, treasure -->
    <Pf2ePhysicalForm
      v-if="isPhysical"
      :ctx="ctx"
      :item="item"
      :prepared="prepared"
      :sys="sys"
      :locale="locale"
      @patch-system="emit('patch-system', $event)"
      @patch-nested="(key, patch) => emit('patch-nested', key, patch)"
    />

    <!-- 8. KIT -->
    <div v-else-if="item.type === 'kit'" class="pf2e-card" data-testid="pf2e-item-form-kit">
      <Pf2ePriceField
        :value="(obj('price')['value'] as object | undefined) ?? {}"
        :editable="ctx.editable"
        :locale="locale"
        @change="emit('patch-nested', 'price', { value: $event })"
      />
      <Pf2eKitItems
        :ctx="ctx"
        :items="kitItems"
        :locale="locale"
        @change="emit('patch-system', { items: $event })"
      />
    </div>

    <!-- 9. SPELL -->
    <div v-else-if="item.type === 'spell'" class="pf2e-card" data-testid="pf2e-item-form-spell">
      <div class="pf2e-card-head">{{ t('pf2e.item.spellDetails') }}</div>
      <div class="pf2e-grid-4">
        <DuiNumberField
          :model-value="Number(sys['rank'] ?? 1)"
          :label="t('pf2e.item.rankRange')"
          :disabled="!ctx.editable"
          :min="1"
          :max="10"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { rank: $event })"
        />
        <DuiTextField
          :model-value="String(sys['time'] ?? '2')"
          :label="t('pf2e.item.castTime')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { time: $event })"
        />
        <DuiTextField
          :model-value="String(sys['range'] ?? '')"
          :label="t('pf2e.item.range')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { range: $event })"
        />
        <DuiTextField
          :model-value="String(sys['target'] ?? '')"
          :label="t('pf2e.item.targets')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { target: $event })"
        />
      </div>
      <div class="pf2e-grid-4">
        <DuiSelect
          :model-value="String(obj('area')['type'] ?? '')"
          :options="areaTypeOptions"
          :label="t('pf2e.browser.area')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="
            emit('patch-system', {
              area: $event ? { type: $event, value: Number(obj('area')['value'] ?? 15) } : null,
            })
          "
        />
        <DuiNumberField
          :model-value="obj('area')['value'] !== undefined ? Number(obj('area')['value']) : null"
          :label="t('pf2e.item.areaSizeFt')"
          :disabled="!ctx.editable || !obj('area')['type']"
          :min="5"
          :step="5"
          size="sm"
          @update:model-value="
            $event !== null &&
            obj('area')['type'] &&
            emit('patch-system', { area: { type: obj('area')['type'], value: $event } })
          "
        />
        <DuiSelect
          :model-value="String(sys['defenseSave'] ?? '')"
          :options="saveSelectOptions"
          :label="t('pf2e.item.defenseSave')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { defenseSave: $event || null })"
        />
        <DuiTextField
          :model-value="String(sys['duration'] ?? '')"
          :label="t('pf2e.item.duration')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { duration: $event })"
        />
      </div>
      <div class="pf2e-grid-3">
        <DuiSelect
          :model-value="String(sys['defensePassive'] ?? '')"
          :options="defenseOptions"
          :label="t('pf2e.item.defensePassive')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { defensePassive: $event || null })"
        />
        <DuiSwitch
          :model-value="Boolean(sys['counteraction'])"
          :label="t('pf2e.item.counteraction')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { counteraction: $event })"
        />
        <DuiSwitch
          :model-value="Boolean(sys['basicSave'])"
          :label="t('pf2e.item.basicSave')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { basicSave: $event })"
        />
      </div>
      <div class="pf2e-grid-3">
        <DuiSelect
          :model-value="String(obj('heightening')['type'] ?? '')"
          :options="heightenTypeOptions"
          :label="t('pf2e.item.heightening')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="
            emit('patch-system', {
              heightening:
                $event === 'interval'
                  ? { type: 'interval', interval: 1, damage: {} }
                  : $event
                    ? { type: 'fixed', levels: {} }
                    : null,
            })
          "
        />
        <DuiNumberField
          v-if="obj('heightening')['type'] === 'interval'"
          :model-value="Number(obj('heightening')['interval'] ?? 1)"
          :label="t('pf2e.item.heightenStep')"
          :disabled="!ctx.editable"
          :min="1"
          :max="4"
          size="sm"
          @update:model-value="
            $event !== null && emit('patch-nested', 'heightening', { interval: $event })
          "
        />
        <DuiNumberField
          v-if="obj('heightening')['type'] === 'interval' && obj('area')['type']"
          :model-value="Number(obj('heightening')['area'] ?? 0)"
          :label="t('pf2e.item.heightenArea')"
          :disabled="!ctx.editable"
          :min="0"
          :step="5"
          size="sm"
          @update:model-value="
            $event !== null && emit('patch-nested', 'heightening', { area: $event })
          "
        />
      </div>
      <Pf2eDamageParts
        :parts="spellParts"
        :locale="locale"
        :editable="ctx.editable"
        :steps="spellSteps !== null"
        spell
        @add="addSpellPart"
        @update="updateSpellPart"
        @remove="removeSpellPart"
      />
      <div v-for="layer in spellLayers" :key="layer.key" class="pf2e-list-item">
        <span>{{ layer.label }}</span>
        <span class="pf2e-muted">{{ layerText(layer) }}</span>
      </div>
      <div class="pf2e-row">
        <DuiSwitch
          :model-value="Boolean(sys['isCantrip'])"
          :label="t('pf2e.common.cantrip')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { isCantrip: $event })"
        />
        <DuiSwitch
          :model-value="Boolean(sys['isFocus'])"
          :label="t('pf2e.item.focus')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { isFocus: $event })"
        />
        <DuiSwitch
          :model-value="Boolean(sys['isRitual'])"
          :label="t('pf2e.character.castingTypes.ritual')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { isRitual: $event })"
        />
        <DuiSwitch
          :model-value="Boolean(sys['sustained'])"
          :label="t('pf2e.item.sustained')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { sustained: $event })"
        />
      </div>
      <div class="pf2e-row">
        <span class="pf2e-muted">{{ t('pf2e.item.traditions') }}</span>
        <button
          v-for="tr in traditionOptions"
          :key="tr.value"
          type="button"
          class="pf2e-roll-btn"
          :class="{
            primary:
              Array.isArray(sys['traditions']) &&
              (sys['traditions'] as string[]).includes(tr.value),
          }"
          :disabled="!ctx.editable"
          @click="toggleTradition(tr.value)"
        >
          {{ tr.label }}
        </button>
      </div>
    </div>

    <!-- 10. SPELLCASTING ENTRY -->
    <div
      v-else-if="item.type === 'spellcastingEntry'"
      class="pf2e-card"
      data-testid="pf2e-item-form-spellcastingEntry"
    >
      <div class="pf2e-card-head">{{ t('pf2e.item.spellcastingEntry') }}</div>
      <div class="pf2e-grid-4">
        <DuiSelect
          :model-value="String(sys['tradition'] ?? 'arcane')"
          :options="traditionOptions"
          :label="t('pf2e.item.tradition')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { tradition: $event })"
        />
        <DuiSelect
          :model-value="String(sys['preparedType'] ?? 'prepared')"
          :options="spellcastingTypeOptions"
          :label="t('pf2e.item.castingType')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { preparedType: $event })"
        />
        <DuiSelect
          :model-value="String(sys['attribute'] ?? 'int')"
          :options="attrOptions"
          :label="t('pf2e.familiar.spellcastingAttribute')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { attribute: $event })"
        />
        <DuiSelect
          :model-value="Number(sys['proficiencyRank'] ?? 1)"
          :options="profOptions"
          :label="t('pf2e.character.proficienciesTab')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { proficiencyRank: $event })"
        />
      </div>
    </div>

    <!-- 11. FEAT -->
    <div v-else-if="item.type === 'feat'" class="pf2e-card" data-testid="pf2e-item-form-feat">
      <div class="pf2e-card-head">{{ t('pf2e.item.featProperties') }}</div>
      <div class="pf2e-grid-4">
        <DuiSelect
          :model-value="String(sys['actionType'] ?? 'passive')"
          :options="actionTypeOptions"
          :label="t('pf2e.item.actionType')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { actionType: $event })"
        />
        <DuiNumberField
          :model-value="
            sys['actions'] !== null && sys['actions'] !== undefined ? Number(sys['actions']) : null
          "
          :label="t('pf2e.item.actionCount')"
          :disabled="!ctx.editable"
          :min="1"
          :max="3"
          size="sm"
          @update:model-value="emit('patch-system', { actions: $event })"
        />
        <DuiNumberField
          :model-value="
            sys['maxTakable'] !== null && sys['maxTakable'] !== undefined
              ? Number(sys['maxTakable'])
              : 1
          "
          :label="t('pf2e.item.maxTakable')"
          :disabled="!ctx.editable"
          :min="1"
          size="sm"
          @update:model-value="emit('patch-system', { maxTakable: $event })"
        />
      </div>
      <div class="pf2e-grid-2">
        <DuiTextField
          :model-value="arrToCsv(sys['prerequisites'])"
          :label="t('pf2e.item.prerequisites')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { prerequisites: csvToArr($event) })"
        />
        <DuiSwitch
          :model-value="Boolean(sys['onlyLevel1'])"
          :label="t('pf2e.item.onlyLevel1')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { onlyLevel1: $event })"
        />
      </div>
    </div>

    <!-- 12. ACTION -->
    <div v-else-if="item.type === 'action'" class="pf2e-card" data-testid="pf2e-item-form-action">
      <div class="pf2e-card-head">{{ t('pf2e.item.actionProperties') }}</div>
      <div class="pf2e-grid-3">
        <DuiSelect
          :model-value="String(sys['actionType'] ?? 'action')"
          :options="actionTypeOptions"
          :label="t('pf2e.item.actionType')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { actionType: $event })"
        />
        <DuiNumberField
          :model-value="
            sys['actions'] !== null && sys['actions'] !== undefined ? Number(sys['actions']) : 1
          "
          :label="t('pf2e.item.actionCount')"
          :disabled="!ctx.editable"
          :min="1"
          :max="3"
          size="sm"
          @update:model-value="emit('patch-system', { actions: $event })"
        />
      </div>
      <div class="pf2e-grid-2">
        <DuiTextField
          :model-value="String(sys['trigger'] ?? '')"
          :label="t('pf2e.item.trigger')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { trigger: $event })"
        />
        <DuiTextField
          :model-value="String(sys['requirements'] ?? '')"
          :label="t('pf2e.item.requirements')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { requirements: $event })"
        />
      </div>
      <div class="pf2e-grid-3">
        <DuiNumberField
          :model-value="Number(obj('frequency')['value'] ?? 0)"
          :label="t('pf2e.item.usesRemaining')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="
            $event !== null &&
            emit('patch-system', {
              frequency: {
                value: $event,
                max: Math.max($event, Number(obj('frequency')['max'] ?? 1)),
                per: String(obj('frequency')['per'] ?? 'day'),
              },
            })
          "
        />
        <DuiNumberField
          :model-value="Number(obj('frequency')['max'] ?? 0)"
          :label="t('pf2e.item.maxUses')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="
            $event !== null &&
            emit('patch-system', {
              frequency:
                $event > 0
                  ? {
                      value: Math.min($event, Number(obj('frequency')['value'] ?? $event)),
                      max: $event,
                      per: String(obj('frequency')['per'] ?? 'day'),
                    }
                  : null,
            })
          "
        />
        <DuiSelect
          :model-value="String(obj('frequency')['per'] ?? 'day')"
          :options="periodOptions"
          :label="t('pf2e.item.frequencyPer')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="
            emit('patch-system', {
              frequency: {
                value: Number(obj('frequency')['value'] ?? 1),
                max: Math.max(1, Number(obj('frequency')['max'] ?? 1)),
                per: $event,
              },
            })
          "
        />
      </div>
    </div>

    <!-- 13. ANCESTRY -->
    <div
      v-else-if="item.type === 'ancestry'"
      class="pf2e-card"
      data-testid="pf2e-item-form-ancestry"
    >
      <div class="pf2e-card-head">{{ t('pf2e.builder.ancestry') }}</div>
      <div class="pf2e-grid-2">
        <DuiTextField
          :model-value="arrToCsv(sys['languages'])"
          :label="t('pf2e.character.languages')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { languages: csvToArr($event) })"
        />
      </div>
      <div class="slots">
        <Pf2eAttributeSlots
          :slots="slotsOf('boosts')"
          :label="t('pf2e.character.boosts.boostsTitle')"
          :editable="ctx.editable"
          :locale="locale"
          data-testid="pf2e-item-boosts"
          @change="emit('patch-system', { boosts: $event })"
        />
        <Pf2eAttributeSlots
          :slots="slotsOf('flaws')"
          :label="t('pf2e.character.boosts.flawsTitle')"
          :editable="ctx.editable"
          :locale="locale"
          data-testid="pf2e-item-flaws"
          @change="emit('patch-system', { flaws: $event })"
        />
      </div>
      <Pf2eGivenItems
        :ctx="ctx"
        :items="givenItems"
        takes="ancestryfeature"
        :locale="locale"
        @change="emit('patch-system', { items: $event })"
      />
    </div>

    <!-- 14. HERITAGE: all of it is in the sidebar -->
    <div v-else-if="item.type === 'heritage'" data-testid="pf2e-item-form-heritage" />

    <!-- 15. BACKGROUND -->
    <div
      v-else-if="item.type === 'background'"
      class="pf2e-card"
      data-testid="pf2e-item-form-background"
    >
      <div class="pf2e-card-head">{{ t('pf2e.builder.background') }}</div>
      <div class="pf2e-grid-2">
        <DuiTextField
          :model-value="arrToCsv(sys['trainedSkills'])"
          :label="t('pf2e.builder.trainedSkills')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { trainedSkills: csvToArr($event) })"
        />
        <DuiTextField
          :model-value="arrToCsv(sys['trainedLore'])"
          :label="t('pf2e.item.trainedLore')"
          :disabled="!ctx.editable"
          size="sm"
          @change="
            emit('patch-system', {
              trainedLore: csvToArr(($event.target as HTMLInputElement).value),
              trainedLoreRu: [],
            })
          "
        />
      </div>
      <Pf2eAttributeSlots
        :slots="slotsOf('boosts')"
        :label="t('pf2e.character.boosts.boostsTitle')"
        :editable="ctx.editable"
        :locale="locale"
        data-testid="pf2e-item-boosts"
        @change="emit('patch-system', { boosts: $event })"
      />
      <Pf2eGivenItems
        :ctx="ctx"
        :items="givenItems"
        takes="skill"
        :locale="locale"
        @change="emit('patch-system', { items: $event })"
      />
    </div>

    <!-- 16. CLASS -->
    <div v-else-if="item.type === 'class'" class="pf2e-card" data-testid="pf2e-item-form-class">
      <div class="pf2e-card-head">{{ t('pf2e.builder.class') }}</div>
      <div class="pf2e-grid-3">
        <DuiNumberField
          :model-value="Number(sys['hp'] ?? 8)"
          :label="t('pf2e.item.baseHP')"
          :disabled="!ctx.editable"
          :min="4"
          :max="16"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { hp: $event })"
        />
        <DuiNumberField
          :model-value="Number(sys['trainedSkillsAdditional'] ?? 3)"
          :label="t('pf2e.item.additionalSkills')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="
            $event !== null && emit('patch-system', { trainedSkillsAdditional: $event })
          "
        />
        <div class="pf2e-row">
          <span class="pf2e-muted">{{ t('pf2e.builder.keyAttribute') }}</span>
          <button
            v-for="attr in ATTRIBUTE_ABBREVIATIONS"
            :key="attr"
            type="button"
            class="pf2e-roll-btn"
            :class="{
              primary:
                Array.isArray(sys['keyAbilityOptions']) &&
                (sys['keyAbilityOptions'] as string[]).includes(attr),
            }"
            :disabled="!ctx.editable"
            @click="toggleKeyAbility(attr)"
          >
            {{ getAttributeShort(attr, locale) }}
          </button>
        </div>
      </div>
      <div class="pf2e-row">
        <div class="pf2e-cond-chip">
          <span>{{ t('pf2e.common.perception') }}</span>
          <button
            type="button"
            class="pf2e-rank-pill"
            :data-rank="Number(sys['perception'] ?? 1)"
            :disabled="!ctx.editable"
            @click="cycleTopRank('perception')"
          >
            {{ getProficiencyShort(Number(sys['perception'] ?? 1) as ProficiencyRank, locale) }}
          </button>
        </div>
        <div class="pf2e-cond-chip">
          <span>{{ t('pf2e.character.classDc') }}</span>
          <button
            type="button"
            class="pf2e-rank-pill"
            :data-rank="Number(sys['classDC'] ?? 1)"
            :disabled="!ctx.editable"
            @click="cycleTopRank('classDC')"
          >
            {{ getProficiencyShort(Number(sys['classDC'] ?? 1) as ProficiencyRank, locale) }}
          </button>
        </div>
        <div v-for="sv in SAVE_TYPES" :key="sv" class="pf2e-cond-chip">
          <span>{{ getSaveLabel(sv, locale) }}</span>
          <button
            type="button"
            class="pf2e-rank-pill"
            :data-rank="Number(obj('savingThrows')[sv] ?? 1)"
            :disabled="!ctx.editable"
            @click="cycleNestedRank('savingThrows', sv)"
          >
            {{
              getProficiencyShort(Number(obj('savingThrows')[sv] ?? 1) as ProficiencyRank, locale)
            }}
          </button>
        </div>
        <div class="pf2e-cond-chip">
          <span>{{ t('pf2e.item.spellcastingRank') }}</span>
          <button
            type="button"
            class="pf2e-rank-pill"
            :data-rank="Number(sys['spellcasting'] ?? 0)"
            :disabled="!ctx.editable"
            @click="cycleTopRank('spellcasting')"
          >
            {{ getProficiencyShort(Number(sys['spellcasting'] ?? 0) as ProficiencyRank, locale) }}
          </button>
        </div>
      </div>
      <div v-for="block in CLASS_RANKS" :key="block.key" class="pf2e-row">
        <span class="pf2e-muted">{{ t(`pf2e.item.${block.labelKey}`) }}</span>
        <div v-for="slug in block.slugs" :key="slug" class="pf2e-cond-chip">
          <span>{{ t(`pf2e.character.${block.names}.${slug}`) }}</span>
          <button
            type="button"
            class="pf2e-rank-pill"
            :data-rank="Number(obj(block.key)[slug] ?? 0)"
            :disabled="!ctx.editable"
            @click="cycleNestedRank(block.key, slug)"
          >
            {{ getProficiencyShort(Number(obj(block.key)[slug] ?? 0) as ProficiencyRank, locale) }}
          </button>
        </div>
      </div>
      <div class="pf2e-grid-3">
        <DuiTextField
          :model-value="arrToCsv(sys['trainedSkills'])"
          :label="t('pf2e.builder.trainedSkills')"
          :disabled="!ctx.editable"
          size="sm"
          @change="
            emit('patch-system', {
              trainedSkills: csvToArr(($event.target as HTMLInputElement).value),
            })
          "
        />
        <DuiTextField
          v-for="key in CLASS_LEVELS"
          :key="key"
          :model-value="arrToCsv(sys[key])"
          :label="t(`pf2e.item.${key}`)"
          :disabled="!ctx.editable"
          size="sm"
          @change="
            emit('patch-system', { [key]: csvToLevels(($event.target as HTMLInputElement).value) })
          "
        />
      </div>
      <Pf2eGivenItems
        :ctx="ctx"
        :items="givenItems"
        takes="classfeature"
        :locale="locale"
        @change="emit('patch-system', { items: $event })"
      />
    </div>

    <!-- 17. DEITY -->
    <div v-else-if="item.type === 'deity'" class="pf2e-card" data-testid="pf2e-item-form-deity">
      <div class="pf2e-card-head">{{ t('pf2e.character.deity') }}</div>
      <div class="pf2e-grid-3">
        <DuiSelect
          :model-value="String(sys['category'] ?? 'deity')"
          :options="deityCatOptions"
          :label="t('pf2e.item.category')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { category: $event })"
        />
        <DuiSelect
          :model-value="String(sys['sanctification'] ?? 'none')"
          :options="sanctOptions"
          :label="t('pf2e.item.sanctification')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { sanctification: $event })"
        />
        <DuiTextField
          :model-value="String(sys['skill'] ?? '')"
          :label="t('pf2e.browser.groups.skill')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { skill: $event || null })"
        />
      </div>
      <div class="pf2e-grid-2">
        <DuiTextField
          :model-value="arrToCsv(sys['domains'])"
          :label="t('pf2e.item.domains')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { domains: csvToArr($event) })"
        />
        <DuiTextField
          :model-value="arrToCsv(sys['favoredWeapons'])"
          :label="t('pf2e.item.favoredWeapons')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { favoredWeapons: csvToArr($event) })"
        />
        <DuiTextField
          :model-value="arrToCsv(sys['edicts'])"
          :label="t('pf2e.character.edicts')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { edicts: csvToArr($event) })"
        />
        <DuiTextField
          :model-value="arrToCsv(sys['anathema'])"
          :label="t('pf2e.character.anathema')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { anathema: csvToArr($event) })"
        />
      </div>
    </div>

    <!-- 18. EFFECT: all of it is in the sidebar -->
    <div v-else-if="item.type === 'effect'" data-testid="pf2e-item-form-effect" />

    <!-- 19. AFFLICTION -->
    <div
      v-else-if="item.type === 'affliction'"
      class="pf2e-card"
      data-testid="pf2e-item-form-affliction"
    >
      <div class="pf2e-card-head">
        <span>{{ t('pf2e.browser.afflictions') }}</span>
        <DuiButton
          v-if="ctx.editable"
          variant="secondary"
          icon="plus"
          size="sm"
          data-testid="pf2e-add-stage-btn"
          @click="addAfflictionStage"
        >
          {{ t('pf2e.item.addStage') }}
        </DuiButton>
      </div>
      <div class="pf2e-grid-4">
        <DuiSelect
          :model-value="String(sys['category'] ?? 'poison')"
          :options="afflictionCatOptions"
          :label="t('pf2e.item.category')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { category: $event })"
        />
        <DuiSelect
          :model-value="String(sys['saveType'] ?? 'fortitude')"
          :options="SAVE_TYPES.map((s) => ({ value: s, label: getSaveLabel(s, locale) }))"
          :label="t('pf2e.item.defenseSave')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { saveType: $event })"
        />
        <DuiNumberField
          :model-value="Number(sys['saveDC'] ?? 15)"
          :label="t('pf2e.common.dc')"
          :disabled="!ctx.editable"
          :min="1"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { saveDC: $event })"
        />
      </div>
      <div
        v-for="(st, idx) in afflictionStages"
        :key="`st-${idx}`"
        class="pf2e-list-item pid-stage-row"
      >
        <DuiBadge tone="danger">{{ `${t('pf2e.character.stage')} ${st.stage}` }}</DuiBadge>
        <DuiTextField
          :model-value="st.duration"
          :placeholder="t('pf2e.item.duration')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateAfflictionStage(idx, { duration: $event })"
        />
        <DuiTextField
          :model-value="st.damage"
          :placeholder="t('pf2e.common.damage')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateAfflictionStage(idx, { damage: $event })"
        />
        <DuiTextField
          :model-value="st.description"
          :placeholder="t('pf2e.common.description')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateAfflictionStage(idx, { description: $event })"
        />
        <DuiIconButton
          v-if="ctx.editable"
          icon="trash-2"
          size="sm"
          :label="t('pf2e.common.delete')"
          @click="removeAfflictionStage(idx)"
        />
      </div>
    </div>

    <!-- 20. CONDITION -->
    <div
      v-else-if="item.type === 'condition'"
      class="pf2e-card"
      data-testid="pf2e-item-form-condition"
    >
      <div class="pf2e-card-head">{{ t('pf2e.character.condition') }}</div>
      <div class="pf2e-row">
        <DuiSwitch
          :model-value="sys['active'] !== false"
          :label="t('pf2e.item.active')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { active: $event })"
        />
        <DuiSwitch
          :model-value="Boolean(obj('value')['isValued'])"
          :label="t('pf2e.item.valued')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-nested', 'value', { isValued: $event })"
        />
        <DuiNumberField
          v-if="obj('value')['isValued']"
          :model-value="Number(obj('value')['value'] ?? 1)"
          :min="1"
          :max="10"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="$event !== null && emit('patch-nested', 'value', { value: $event })"
        />
      </div>
    </div>

    <!-- 21. LORE -->
    <div v-else-if="item.type === 'lore'" class="pf2e-card" data-testid="pf2e-item-form-lore">
      <div class="pf2e-card-head">{{ t('pf2e.proficiency.lores') }}</div>
      <DuiNumberField
        v-if="ownerType === 'npc'"
        :model-value="Number(sys['mod'] ?? 0)"
        :label="t('pf2e.npc.skills.modifier')"
        :disabled="!ctx.editable"
        :min="-999"
        :max="999"
        size="sm"
        data-testid="pf2e-item-lore-mod"
        @update:model-value="$event !== null && emit('patch-system', { mod: $event })"
      />
      <DuiSelect
        v-else
        :model-value="Number(sys['proficient'] ?? 1)"
        :options="profOptions"
        :label="t('pf2e.character.proficienciesTab')"
        :disabled="!ctx.editable"
        size="sm"
        @update:model-value="emit('patch-system', { proficient: $event })"
      />
    </div>

    <!-- 22. MELEE (NPC Strike) -->
    <div v-else-if="item.type === 'melee'" class="pf2e-card" data-testid="pf2e-item-form-melee">
      <div class="pf2e-card-head">{{ t('pf2e.item.npcStrike') }}</div>
      <div class="pf2e-grid-4">
        <DuiSelect
          :model-value="String(sys['weaponType'] ?? 'melee')"
          :options="meleeTypeOptions"
          :label="t('pf2e.item.category')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { weaponType: $event })"
        />
        <DuiNumberField
          :model-value="Number(sys['bonus'] ?? 5)"
          :label="t('pf2e.item.attackBonus')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { bonus: $event })"
        />
        <DuiNumberField
          :model-value="
            sys['rangeIncrement'] !== null && sys['rangeIncrement'] !== undefined
              ? Number(sys['rangeIncrement'])
              : null
          "
          :label="t('pf2e.character.rangeFt')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="emit('patch-system', { rangeIncrement: $event })"
        />
        <DuiNumberField
          :model-value="
            sys['rangeMax'] !== null && sys['rangeMax'] !== undefined
              ? Number(sys['rangeMax'])
              : null
          "
          :label="t('pf2e.npc.rangeMax')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          data-testid="pf2e-item-range-max"
          @update:model-value="emit('patch-system', { rangeMax: $event })"
        />
        <DuiTextField
          :model-value="String(sys['reload'] ?? '-')"
          :label="t('pf2e.character.reload')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { reload: $event })"
        />
      </div>
      <DuiTextField
        :model-value="arrToCsv(sys['attackEffects'])"
        :label="t('pf2e.item.attackEffects')"
        :disabled="!ctx.editable"
        size="sm"
        @update:model-value="emit('patch-system', { attackEffects: csvToArr($event) })"
      />
      <Pf2eDamageParts
        :parts="meleeParts"
        :locale="locale"
        :editable="ctx.editable"
        @add="
          setMeleeRolls([
            ...meleeDamageRolls,
            { damage: '1d6', damageType: 'slashing', category: null },
          ])
        "
        @update="updateMeleePart"
        @remove="setMeleeRolls(meleeDamageRolls.filter((_, i) => String(i) !== $event))"
      />
    </div>

    <!-- 23. CAMPAIGN FEATURE -->
    <div
      v-else-if="item.type === 'campaignFeature'"
      class="pf2e-card"
      data-testid="pf2e-item-form-campaignFeature"
    >
      <div class="pf2e-card-head">{{ t('pf2e.browser.campaignFeatures') }}</div>
      <div class="pf2e-grid-2">
        <DuiSelect
          :model-value="String(sys['actionType'] ?? 'passive')"
          :options="actionTypeOptions"
          :label="t('pf2e.item.actionType')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { actionType: $event })"
        />
        <DuiNumberField
          :model-value="
            sys['actions'] !== null && sys['actions'] !== undefined ? Number(sys['actions']) : null
          "
          :label="t('pf2e.item.actionCount')"
          :disabled="!ctx.editable"
          :min="1"
          :max="3"
          size="sm"
          @update:model-value="emit('patch-system', { actions: $event })"
        />
      </div>
      <DuiTextField
        :model-value="arrToCsv(sys['prerequisites'])"
        :label="t('pf2e.item.prerequisites')"
        :disabled="!ctx.editable"
        size="sm"
        @change="
          emit('patch-system', {
            prerequisites: csvToArr(($event.target as HTMLInputElement).value),
          })
        "
      />
    </div>

    <div v-if="HAS_OTHER_TAGS.has(item.type)" class="pf2e-card">
      <div class="pf2e-card-head" :title="t('pf2e.itemSheet.otherTagsHint')">
        {{ t('pf2e.itemSheet.otherTags') }}
      </div>
      <Pf2eTagField
        :values="otherTags"
        :placeholder="t('pf2e.itemSheet.addTag')"
        :editable="ctx.editable"
        :locale="locale"
        custom
        test-id="pf2e-item-tags"
        @change="setOtherTags"
      />
    </div>

    <Pf2ePublicationCard
      :publication="publication"
      :editable="ctx.editable"
      test-id="pf2e-item-publication"
      @change="emit('patch-system', { publication: $event })"
    />

    <!-- Technical Slug Reference -->
    <div class="pf2e-muted">
      {{ `${t('pf2e.item.slug')}${String(sys['slug'] ?? '—')}` }}
    </div>
  </div>
</template>

<style scoped>
.pid-stage-row {
  display: grid;
  grid-template-columns: auto 110px 100px 1fr auto;
  gap: 6px;
}
</style>
