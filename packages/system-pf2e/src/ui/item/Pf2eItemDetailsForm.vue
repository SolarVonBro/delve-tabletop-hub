<script setup lang="ts">
import { computed, ref } from 'vue';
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
  ARMOR_GROUPS,
  ATTRIBUTE_ABBREVIATIONS,
  CONSUMABLE_CATEGORIES,
  CREATURE_SIZES,
  DAMAGE_TYPES,
  FEAT_CATEGORIES,
  type MAGIC_TRADITIONS,
  SAVE_TYPES,
  SPELLCASTING_TYPES,
  SPELL_PASSIVE_DEFENSES,
  WEAPON_CATEGORIES,
  WEAPON_GROUPS,
  type AttributeSlug,
  type ProficiencyRank,
} from '../../constants/index.js';
import {
  POTENCY_RANKS,
  REINFORCING_RUNES,
  RESILIENT_RUNES,
  STRIKING_RUNES,
} from '../../inventory/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import { DAMAGE_KINDS } from '../../damage/index.js';
import {
  loadSpell,
  spellBaseRank,
  spellDamageFormula,
  spellVariants,
  type SpellDamagePart,
} from '../../magic/index.js';
import type { ApexData, AttributeSlot, GivenItem, MeleeSystemData } from '../../schemas/index.js';
import Pf2eAttributeSlots from './Pf2eAttributeSlots.vue';
import Pf2eGivenItems from './Pf2eGivenItems.vue';
import Pf2eDamageParts, { type DamagePartRow } from './Pf2eDamageParts.vue';
import {
  ARMOR_GROUP_LABELS,
  CREATURE_SIZE_LABELS,
  WEAPON_GROUP_LABELS,
} from '../compendiumBrowserConfig.js';
import {
  getAttributeOptions,
  getAttributeShort,
  getProficiencyOptions,
  getProficiencyShort,
  getSaveLabel,
  getTraditionOptions,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';

const PHYSICAL_TYPES = new Set([
  'weapon',
  'armor',
  'shield',
  'equipment',
  'consumable',
  'backpack',
  'treasure',
]);

const PRECIOUS_MATERIALS = [
  '',
  'silver',
  'cold-iron',
  'adamantine',
  'dawnsilver',
  'duskwood',
  'orichalcum',
  'darkwood',
  'dragonhide',
] as const;

const MATERIAL_GRADES = ['', 'low', 'standard', 'high'] as const;
const AREA_TYPES = ['', 'burst', 'cone', 'emanation', 'line', 'square'] as const;
const DURATION_UNITS = ['rounds', 'minutes', 'hours', 'days', 'encounter', 'unlimited'] as const;
const EXPIRY_MODES = ['turn-start', 'turn-end', 'round-end'] as const;
const ACTION_CATEGORIES = [
  '',
  'offensive',
  'defensive',
  'interaction',
  'exploration',
  'downtime',
  'familiar',
] as const;
const TREASURE_CATEGORIES = ['coin', 'gem', 'art', 'material', 'other'] as const;
const DENOMINATIONS = ['', 'pp', 'gp', 'sp', 'cp'] as const;
const DEITY_CATEGORIES = ['deity', 'pantheon', 'philosophy'] as const;
const SANCTIFICATIONS = ['none', 'holy', 'unholy', 'either'] as const;

const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  item: ItemDocument;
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
const newKitItemName = ref('');
const newKitItemQty = ref<number | null>(1);

const isPhysical = computed(() => PHYSICAL_TYPES.has(props.item.type));

const weaponCatOptions = computed<SelectOption<string>[]>(() =>
  WEAPON_CATEGORIES.map((c) => ({ value: c, label: t(`pf2e.character.weaponCats.${c}`) })),
);
const weaponGroupOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...WEAPON_GROUPS.map((g) => ({ value: g, label: WEAPON_GROUP_LABELS[g][props.locale] })),
]);
const armorCatOptions = computed<SelectOption<string>[]>(() =>
  ARMOR_CATEGORIES.map((c) => ({ value: c, label: t(`pf2e.character.armorCats.${c}`) })),
);
const armorGroupOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...ARMOR_GROUPS.map((g) => ({ value: g, label: ARMOR_GROUP_LABELS[g][props.locale] })),
]);
const damageTypeOptions = computed<SelectOption<string>[]>(() =>
  DAMAGE_TYPES.map((d) => ({ value: d, label: formatTraitLabel(d, props.locale) })),
);
const dieOptions: SelectOption<string>[] = [
  { value: '', label: '—' },
  ...['d4', 'd6', 'd8', 'd10', 'd12'].map((d) => ({ value: d, label: d })),
];
const damageKindOptions = computed<SelectOption<string>[]>(() =>
  DAMAGE_KINDS.map((kind) => ({ value: kind, label: t(`pf2e.item.damageKinds.${kind}`) })),
);
const defenseOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...SPELL_PASSIVE_DEFENSES.map((d) => ({ value: d, label: t(`pf2e.item.passiveDefenses.${d}`) })),
]);
const handsOptions: SelectOption<string>[] = ['0', '1', '1+', '2'].map((h) => ({
  value: h,
  label: h,
}));
const potencyOptions: SelectOption<number>[] = POTENCY_RANKS.map((r) => ({
  value: r,
  label: r === 0 ? '—' : `+${r}`,
}));
const strikingOptions: SelectOption<string>[] = STRIKING_RUNES.map((r) => ({
  value: r,
  label: r || '—',
}));
const resilientOptions: SelectOption<string>[] = RESILIENT_RUNES.map((r) => ({
  value: r,
  label: r || '—',
}));
const reinforcingOptions: SelectOption<string>[] = REINFORCING_RUNES.map((r) => ({
  value: r,
  label: r || '—',
}));
const materialOptions = computed<SelectOption<string>[]>(() =>
  PRECIOUS_MATERIALS.map((m) => ({
    value: m,
    label: m ? formatTraitLabel(m, props.locale) : '—',
  })),
);
const gradeOptions: SelectOption<string>[] = MATERIAL_GRADES.map((g) => ({
  value: g,
  label: g || '—',
}));
const consumableCatOptions = computed<SelectOption<string>[]>(() =>
  CONSUMABLE_CATEGORIES.map((c) => ({ value: c, label: formatTraitLabel(c, props.locale) })),
);
const featCatOptions: SelectOption<string>[] = FEAT_CATEGORIES.map((c) => ({
  value: c,
  label: c,
}));
const actionTypeOptions: SelectOption<string>[] = ACTION_TYPES.map((c) => ({
  value: c,
  label: c,
}));
const actionCatOptions: SelectOption<string>[] = ACTION_CATEGORIES.map((c) => ({
  value: c,
  label: c || '—',
}));
const spellcastingTypeOptions = computed<SelectOption<string>[]>(() =>
  SPELLCASTING_TYPES.map((c) => ({ value: c, label: t(`pf2e.character.castingTypes.${c}`) })),
);
const traditionOptions = computed(() => getTraditionOptions(props.locale));
const saveSelectOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...SAVE_TYPES.map((s) => ({ value: s, label: getSaveLabel(s, props.locale) })),
]);
const areaTypeOptions: SelectOption<string>[] = AREA_TYPES.map((a) => ({
  value: a,
  label: a || '—',
}));
const attrNullableOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...getAttributeOptions(props.locale),
]);
const attrOptions = computed(() => getAttributeOptions(props.locale));

const slotsOf = (key: 'boosts' | 'flaws'): AttributeSlot[] =>
  (props.sys[key] as AttributeSlot[] | undefined) ?? [];

const apexAttribute = computed(() => (props.sys.apex as ApexData | undefined)?.attribute ?? '');
/** Weapons and armor may be apex items too; few of them are. */
const hasApex = computed(
  () =>
    apexAttribute.value !== '' ||
    ((props.sys.traits as { value?: string[] } | undefined)?.value ?? []).includes('apex'),
);
const setApex = (attribute: string): void =>
  emit('patch-system', { apex: attribute ? { attribute, selected: false } : null });
const profOptions = computed(() => getProficiencyOptions(props.locale));
const sizeOptions = computed<SelectOption<string>[]>(() =>
  CREATURE_SIZES.map((sz) => ({
    value: sz,
    label: props.locale === 'ru' ? CREATURE_SIZE_LABELS[sz].ru : CREATURE_SIZE_LABELS[sz].en,
  })),
);
const durationUnitOptions = computed<SelectOption<string>[]>(() =>
  DURATION_UNITS.map((u) => ({ value: u, label: t(`pf2e.character.durationUnits.${u}`) })),
);
const expiryOptions: SelectOption<string>[] = EXPIRY_MODES.map((e) => ({ value: e, label: e }));
const afflictionCatOptions = computed<SelectOption<string>[]>(() =>
  AFFLICTION_CATEGORIES.map((c) => ({ value: c, label: formatTraitLabel(c, props.locale) })),
);
const treasureCatOptions: SelectOption<string>[] = TREASURE_CATEGORIES.map((c) => ({
  value: c,
  label: c,
}));
const denomOptions: SelectOption<string>[] = DENOMINATIONS.map((d) => ({
  value: d,
  label: d || '—',
}));
const deityCatOptions: SelectOption<string>[] = DEITY_CATEGORIES.map((c) => ({
  value: c,
  label: c,
}));
const sanctOptions: SelectOption<string>[] = SANCTIFICATIONS.map((s) => ({
  value: s,
  label: s,
}));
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

// Kit items editor
interface KitItemEntry {
  uuid: string;
  name: string;
  quantity: number;
  /** Index of the container it comes in. */
  parent: number | null;
}

const kitItems = computed<KitItemEntry[]>(() =>
  Array.isArray(props.sys['items']) ? (props.sys['items'] as KitItemEntry[]) : [],
);

function addKitItem(): void {
  const name = newKitItemName.value.trim();
  if (!name || !props.ctx.editable) return;
  emit('patch-system', {
    items: [
      ...kitItems.value,
      {
        uuid: '',
        name,
        quantity: Math.max(1, Math.trunc(newKitItemQty.value ?? 1)),
        parent: null,
      },
    ],
  });
  newKitItemName.value = '';
}

function removeKitItem(idx: number): void {
  if (!props.ctx.editable) return;
  const holder = kitItems.value[idx]?.parent ?? null;
  // What came in a removed container comes in the one around it
  const parentOf = (parent: number | null): number | null => {
    const next = parent === idx ? holder : parent;
    return next !== null && next > idx ? next - 1 : next;
  };
  emit('patch-system', {
    items: kitItems.value
      .filter((_, i) => i !== idx)
      .map((it) => ({ ...it, parent: parentOf(it.parent) })),
  });
}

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

function patchConsumableDamage(patch: Record<string, unknown>): void {
  const next = { formula: '', type: 'untyped', kind: 'damage', ...obj('damage'), ...patch };
  emit('patch-system', { damage: next.formula ? next : null });
}

function patchPersistent(patch: Record<string, unknown>): void {
  const own = obj('damage')['persistent'] as Record<string, unknown> | null | undefined;
  const next = { number: 0, faces: null, type: obj('damage')['damageType'], ...own, ...patch };
  emit('patch-nested', 'damage', { persistent: Number(next.number) > 0 ? next : null });
}
const persistent = computed(
  () =>
    (obj('damage')['persistent'] as {
      number: number;
      faces: number | null;
      type: string;
    } | null) ?? null,
);
</script>

<template>
  <div class="pf2e-scroll">
    <!-- Physical Common Properties (7 physical item types) -->
    <div v-if="isPhysical" class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.item.physicalProperties') }}</div>
      <div class="pf2e-grid-4">
        <DuiNumberField
          :model-value="Number(sys['quantity'] ?? 1)"
          :label="t('pf2e.item.quantity')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { quantity: $event })"
        />
        <DuiTextField
          :model-value="String(sys['bulk'] ?? '-')"
          :label="t('pf2e.item.bulkHint')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="
            emit('patch-system', {
              bulk: $event === '-' || $event === 'L' ? $event : Number($event) || '-',
            })
          "
        />
        <DuiNumberField
          :model-value="
            Number((obj('price')['value'] as Record<string, unknown> | undefined)?.['gp'] ?? 0)
          "
          :label="t('pf2e.item.priceGp')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="
            $event !== null &&
            emit('patch-nested', 'price', {
              value: {
                ...((obj('price')['value'] as Record<string, unknown> | undefined) ?? {}),
                gp: $event,
              },
            })
          "
        />
        <DuiNumberField
          :model-value="
            Number((obj('price')['value'] as Record<string, unknown> | undefined)?.['sp'] ?? 0)
          "
          :label="t('pf2e.character.silverSp')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="
            $event !== null &&
            emit('patch-nested', 'price', {
              value: {
                ...((obj('price')['value'] as Record<string, unknown> | undefined) ?? {}),
                sp: $event,
              },
            })
          "
        />
      </div>
      <div class="pf2e-grid-3">
        <DuiSelect
          :model-value="String(obj('material')['type'] ?? '')"
          :options="materialOptions"
          :label="t('pf2e.item.material')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-nested', 'material', { type: $event || null })"
        />
        <DuiSelect
          :model-value="String(obj('material')['grade'] ?? '')"
          :options="gradeOptions"
          :label="t('pf2e.item.materialGrade')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-nested', 'material', { grade: $event || null })"
        />
        <DuiSwitch
          v-if="ctx.isGm"
          :model-value="Boolean(sys['unidentified'])"
          :label="t('pf2e.character.mystifiedBadge')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { unidentified: $event })"
        />
      </div>
    </div>

    <!-- 1. WEAPON -->
    <div v-if="item.type === 'weapon'" class="pf2e-card" data-testid="pf2e-item-form-weapon">
      <div class="pf2e-card-head">{{ t('pf2e.item.weaponRunes') }}</div>
      <div class="pf2e-grid-4">
        <DuiSelect
          :model-value="String(sys['category'] ?? 'martial')"
          :options="weaponCatOptions"
          :label="t('pf2e.item.category')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { category: $event })"
        />
        <DuiSelect
          :model-value="String(sys['group'] ?? '')"
          :options="weaponGroupOptions"
          :label="t('pf2e.browser.weaponGroup')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { group: $event || null })"
        />
        <DuiSelect
          :model-value="String(sys['hands'] ?? '1')"
          :options="handsOptions"
          :label="t('pf2e.item.hands')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { hands: $event })"
        />
        <DuiTextField
          :model-value="String(sys['reload'] ?? '-')"
          :label="t('pf2e.character.reload')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { reload: $event })"
        />
      </div>
      <div class="pf2e-grid-4">
        <DuiNumberField
          :model-value="Number(obj('damage')['dice'] ?? 1)"
          :label="t('pf2e.item.damageDice')"
          :disabled="!ctx.editable"
          :min="0"
          :max="12"
          size="sm"
          @update:model-value="$event !== null && emit('patch-nested', 'damage', { dice: $event })"
        />
        <DuiSelect
          :model-value="String(obj('damage')['die'] ?? '')"
          :options="dieOptions"
          :label="t('pf2e.item.die')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-nested', 'damage', { die: $event || null })"
        />
        <DuiSelect
          :model-value="String(obj('damage')['damageType'] ?? 'slashing')"
          :options="damageTypeOptions"
          :label="t('pf2e.item.damageType')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-nested', 'damage', { damageType: $event })"
        />
        <DuiNumberField
          :model-value="
            sys['range'] !== null && sys['range'] !== undefined ? Number(sys['range']) : null
          "
          :label="t('pf2e.character.rangeFt')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="emit('patch-system', { range: $event })"
        />
      </div>
      <div class="pf2e-grid-4">
        <DuiNumberField
          :model-value="Number(obj('damage')['splash'] ?? 0)"
          :label="t('pf2e.item.splashDamage')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="
            $event !== null && emit('patch-nested', 'damage', { splash: $event })
          "
        />
        <DuiNumberField
          :model-value="persistent?.number ?? 0"
          :label="t('pf2e.item.persistentDamage')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="patchPersistent({ number: $event ?? 0 })"
        />
        <template v-if="persistent">
          <DuiSelect
            :model-value="persistent.faces ? `d${persistent.faces}` : ''"
            :options="dieOptions"
            :label="t('pf2e.item.die')"
            :disabled="!ctx.editable"
            size="sm"
            @update:model-value="
              patchPersistent({ faces: Number(String($event).slice(1)) || null })
            "
          />
          <DuiSelect
            :model-value="persistent.type"
            :options="damageTypeOptions"
            :label="t('pf2e.item.damageType')"
            :disabled="!ctx.editable"
            size="sm"
            @update:model-value="patchPersistent({ type: $event })"
          />
        </template>
      </div>
      <div class="pf2e-grid-3">
        <DuiSelect
          :model-value="Number(obj('runes')['potency'] ?? 0)"
          :options="potencyOptions"
          :label="t('pf2e.item.potencyRune')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-nested', 'runes', { potency: $event })"
        />
        <DuiSelect
          :model-value="String(obj('runes')['striking'] ?? '')"
          :options="strikingOptions"
          :label="t('pf2e.item.strikingRune')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-nested', 'runes', { striking: $event })"
        />
        <DuiTextField
          :model-value="arrToCsv(obj('runes')['property'])"
          :label="t('pf2e.item.propertyRunes')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="
            emit('patch-nested', 'runes', { property: csvToArr($event).slice(0, 4) })
          "
        />
        <DuiSelect
          v-if="hasApex"
          :model-value="apexAttribute"
          :options="attrNullableOptions"
          :label="t('pf2e.item.apexAttribute')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-item-apex"
          @update:model-value="setApex"
        />
      </div>
    </div>

    <!-- 2. ARMOR -->
    <div v-else-if="item.type === 'armor'" class="pf2e-card" data-testid="pf2e-item-form-armor">
      <div class="pf2e-card-head">{{ t('pf2e.item.armorRunes') }}</div>
      <div class="pf2e-grid-4">
        <DuiSelect
          :model-value="String(sys['category'] ?? 'light')"
          :options="armorCatOptions"
          :label="t('pf2e.item.category')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { category: $event })"
        />
        <DuiSelect
          :model-value="String(sys['group'] ?? '')"
          :options="armorGroupOptions"
          :label="t('pf2e.browser.armorGroup')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { group: $event || null })"
        />
        <DuiNumberField
          :model-value="Number(sys['acBonus'] ?? 1)"
          :label="t('pf2e.item.acBonus')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { acBonus: $event })"
        />
        <DuiNumberField
          :model-value="Number(sys['dexCap'] ?? 4)"
          :label="t('pf2e.item.dexCap')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { dexCap: $event })"
        />
      </div>
      <div class="pf2e-grid-3">
        <DuiNumberField
          :model-value="Number(sys['checkPenalty'] ?? 0)"
          :label="t('pf2e.item.checkPenalty')"
          :disabled="!ctx.editable"
          :max="0"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { checkPenalty: $event })"
        />
        <DuiNumberField
          :model-value="Number(sys['speedPenalty'] ?? 0)"
          :label="t('pf2e.item.speedPenalty')"
          :disabled="!ctx.editable"
          :max="0"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { speedPenalty: $event })"
        />
        <DuiNumberField
          :model-value="
            sys['strength'] !== null && sys['strength'] !== undefined
              ? Number(sys['strength'])
              : null
          "
          :label="t('pf2e.item.strengthReq')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { strength: $event })"
        />
      </div>
      <div class="pf2e-grid-3">
        <DuiSelect
          :model-value="Number(obj('runes')['potency'] ?? 0)"
          :options="potencyOptions"
          :label="t('pf2e.item.potencyRune')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-nested', 'runes', { potency: $event })"
        />
        <DuiSelect
          :model-value="String(obj('runes')['resilient'] ?? '')"
          :options="resilientOptions"
          :label="t('pf2e.item.resilientRune')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-nested', 'runes', { resilient: $event })"
        />
        <DuiTextField
          :model-value="arrToCsv(obj('runes')['property'])"
          :label="t('pf2e.item.propertyRunes')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="
            emit('patch-nested', 'runes', { property: csvToArr($event).slice(0, 4) })
          "
        />
        <DuiSelect
          v-if="hasApex"
          :model-value="apexAttribute"
          :options="attrNullableOptions"
          :label="t('pf2e.item.apexAttribute')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-item-apex"
          @update:model-value="setApex"
        />
      </div>
    </div>

    <!-- 3. SHIELD -->
    <div v-else-if="item.type === 'shield'" class="pf2e-card" data-testid="pf2e-item-form-shield">
      <div class="pf2e-card-head">{{ t('pf2e.item.shieldProperties') }}</div>
      <div class="pf2e-grid-4">
        <DuiNumberField
          :model-value="Number(sys['acBonus'] ?? 2)"
          :label="t('pf2e.item.acBonus')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { acBonus: $event })"
        />
        <DuiNumberField
          :model-value="Number(sys['hardness'] ?? 5)"
          :label="t('pf2e.common.hardness')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { hardness: $event })"
        />
        <DuiNumberField
          :model-value="Number(obj('hp')['value'] ?? 20)"
          :label="t('pf2e.item.shieldHp')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="$event !== null && emit('patch-nested', 'hp', { value: $event })"
        />
        <DuiNumberField
          :model-value="Number(obj('hp')['max'] ?? 20)"
          :label="t('pf2e.item.maxHp')"
          :disabled="!ctx.editable"
          :min="1"
          size="sm"
          @update:model-value="$event !== null && emit('patch-nested', 'hp', { max: $event })"
        />
      </div>
      <div class="pf2e-grid-3">
        <DuiNumberField
          :model-value="Number(sys['speedPenalty'] ?? 0)"
          :label="t('pf2e.item.speedPenalty')"
          :disabled="!ctx.editable"
          :max="0"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { speedPenalty: $event })"
        />
        <DuiSelect
          :model-value="String(obj('runes')['reinforcing'] ?? '')"
          :options="reinforcingOptions"
          :label="t('pf2e.item.reinforcingRune')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-nested', 'runes', { reinforcing: $event })"
        />
        <DuiSwitch
          :model-value="Boolean(sys['raised'])"
          :label="t('pf2e.item.shieldRaised')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { raised: $event })"
        />
      </div>
    </div>

    <!-- 4. EQUIPMENT -->
    <div
      v-else-if="item.type === 'equipment'"
      class="pf2e-card"
      data-testid="pf2e-item-form-equipment"
    >
      <div class="pf2e-card-head">{{ t('pf2e.item.additionalDetails') }}</div>
      <div class="pf2e-grid-2">
        <DuiTextField
          :model-value="String(sys['usage'] ?? 'worn')"
          :label="t('pf2e.item.usage')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { usage: $event })"
        />
        <DuiSelect
          :model-value="apexAttribute"
          :options="attrNullableOptions"
          :label="t('pf2e.item.apexAttribute')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-item-apex"
          @update:model-value="setApex"
        />
      </div>
    </div>

    <!-- 5. CONSUMABLE -->
    <div
      v-else-if="item.type === 'consumable'"
      class="pf2e-card"
      data-testid="pf2e-item-form-consumable"
    >
      <div class="pf2e-card-head">{{ t('pf2e.browser.consumables') }}</div>
      <div class="pf2e-grid-4">
        <DuiSelect
          :model-value="String(sys['category'] ?? 'potion')"
          :options="consumableCatOptions"
          :label="t('pf2e.item.category')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { category: $event })"
        />
        <DuiNumberField
          :model-value="Number(obj('uses')['value'] ?? 1)"
          :label="t('pf2e.item.usesRemaining')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="$event !== null && emit('patch-nested', 'uses', { value: $event })"
        />
        <DuiNumberField
          :model-value="Number(obj('uses')['max'] ?? 1)"
          :label="t('pf2e.item.maxUses')"
          :disabled="!ctx.editable"
          :min="1"
          size="sm"
          @update:model-value="$event !== null && emit('patch-nested', 'uses', { max: $event })"
        />
        <DuiSwitch
          :model-value="obj('uses')['autoDestroy'] !== false"
          :label="t('pf2e.item.autoDestroy')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-nested', 'uses', { autoDestroy: $event })"
        />
      </div>
      <div class="pf2e-grid-4">
        <DuiTextField
          :model-value="String(obj('damage')['formula'] ?? '')"
          :label="t('pf2e.item.damageFormula')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="patchConsumableDamage({ formula: $event })"
        />
        <DuiSelect
          :model-value="String(obj('damage')['type'] ?? 'untyped')"
          :options="damageTypeOptions"
          :label="t('pf2e.item.damageType')"
          :disabled="!ctx.editable || !obj('damage')['formula']"
          size="sm"
          @update:model-value="patchConsumableDamage({ type: $event })"
        />
        <DuiSelect
          :model-value="String(obj('damage')['kind'] ?? 'damage')"
          :options="damageKindOptions"
          :label="t('pf2e.item.damageKind')"
          :disabled="!ctx.editable || !obj('damage')['formula']"
          size="sm"
          @update:model-value="patchConsumableDamage({ kind: $event })"
        />
        <DuiTextField
          :model-value="String(sys['spellId'] ?? '')"
          :label="t('pf2e.item.embeddedSpell')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { spellId: $event || null })"
        />
      </div>
    </div>

    <!-- 6. BACKPACK -->
    <div
      v-else-if="item.type === 'backpack'"
      class="pf2e-card"
      data-testid="pf2e-item-form-backpack"
    >
      <div class="pf2e-card-head">{{ t('pf2e.item.containerProperties') }}</div>
      <div class="pf2e-grid-4">
        <DuiNumberField
          :model-value="Number(sys['bulkCapacity'] ?? 4)"
          :label="t('pf2e.item.capacityBulk')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { bulkCapacity: $event })"
        />
        <DuiNumberField
          :model-value="Number(sys['bulkReduction'] ?? 2)"
          :label="t('pf2e.item.bulkReduction')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { bulkReduction: $event })"
        />
        <DuiSwitch
          :model-value="sys['stowing'] !== false"
          :label="t('pf2e.item.stowing')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { stowing: $event })"
        />
        <DuiSwitch
          :model-value="Boolean(sys['extradimensional'])"
          :label="t('pf2e.item.extradimensional')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { extradimensional: $event })"
        />
      </div>
    </div>

    <!-- 7. TREASURE -->
    <div
      v-else-if="item.type === 'treasure'"
      class="pf2e-card"
      data-testid="pf2e-item-form-treasure"
    >
      <div class="pf2e-card-head">{{ t('pf2e.browser.treasure') }}</div>
      <div class="pf2e-grid-2">
        <DuiSelect
          :model-value="String(sys['category'] ?? 'gem')"
          :options="treasureCatOptions"
          :label="t('pf2e.item.category')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { category: $event })"
        />
        <DuiSelect
          :model-value="String(sys['denomination'] ?? '')"
          :options="denomOptions"
          :label="t('pf2e.item.denomination')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { denomination: $event || null })"
        />
      </div>
    </div>

    <!-- 8. KIT -->
    <div v-else-if="item.type === 'kit'" class="pf2e-card" data-testid="pf2e-item-form-kit">
      <div class="pf2e-card-head">{{ `${t('pf2e.browser.kits')} (${kitItems.length})` }}</div>
      <DuiNumberField
        :model-value="
          Number((obj('price')['value'] as Record<string, unknown> | undefined)?.['gp'] ?? 0)
        "
        :label="t('pf2e.item.priceGp')"
        :disabled="!ctx.editable"
        :min="0"
        size="sm"
        @update:model-value="
          $event !== null &&
          emit('patch-nested', 'price', {
            value: {
              ...((obj('price')['value'] as Record<string, unknown> | undefined) ?? {}),
              gp: $event,
            },
          })
        "
      />
      <div v-for="(ki, idx) in kitItems" :key="`${ki.name}-${idx}`" class="pf2e-list-item">
        <span>{{ `${ki.name} ×${ki.quantity}` }}</span>
        <DuiIconButton
          v-if="ctx.editable"
          icon="trash-2"
          size="sm"
          :label="t('pf2e.common.delete')"
          @click="removeKitItem(idx)"
        />
      </div>
      <div v-if="ctx.editable" class="pf2e-row">
        <DuiTextField
          v-model="newKitItemName"
          :placeholder="t('pf2e.item.kitItemPlaceholder')"
          size="sm"
          @keyup.enter="addKitItem"
        />
        <DuiNumberField v-model="newKitItemQty" :min="1" size="sm" />
        <DuiButton variant="secondary" icon="plus" size="sm" @click="addKitItem">
          {{ t('pf2e.common.add') }}
        </DuiButton>
      </div>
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
          :model-value="String(sys['category'] ?? 'class')"
          :options="featCatOptions"
          :label="t('pf2e.item.featCategory')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { category: $event })"
        />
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
        <DuiSelect
          :model-value="String(sys['category'] ?? '')"
          :options="actionCatOptions"
          :label="t('pf2e.browser.actionCategory')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { category: $event || null })"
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
        <DuiTextField
          :model-value="String(obj('frequency')['per'] ?? 'day')"
          :label="t('pf2e.item.frequencyPer')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="
            emit('patch-system', {
              frequency: {
                value: Number(obj('frequency')['value'] ?? 1),
                max: Math.max(1, Number(obj('frequency')['max'] ?? 1)),
                per: $event || 'day',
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
      <div class="pf2e-grid-4">
        <DuiNumberField
          :model-value="Number(sys['hp'] ?? 8)"
          :label="t('pf2e.item.baseHP')"
          :disabled="!ctx.editable"
          :min="1"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { hp: $event })"
        />
        <DuiSelect
          :model-value="String(sys['size'] ?? 'med')"
          :options="sizeOptions"
          :label="t('pf2e.browser.size')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { size: $event })"
        />
        <DuiNumberField
          :model-value="Number(sys['speed'] ?? 25)"
          :label="t('pf2e.item.speedFt')"
          :disabled="!ctx.editable"
          :min="5"
          :step="5"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { speed: $event })"
        />
        <DuiNumberField
          :model-value="Number(sys['reach'] ?? 5)"
          :label="t('pf2e.item.reachFt')"
          :disabled="!ctx.editable"
          :min="0"
          :step="5"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { reach: $event })"
        />
      </div>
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
        :items="givenItems"
        :editable="ctx.editable"
        :locale="locale"
        @change="emit('patch-system', { items: $event })"
      />
    </div>

    <!-- 14. HERITAGE -->
    <div
      v-else-if="item.type === 'heritage'"
      class="pf2e-card"
      data-testid="pf2e-item-form-heritage"
    >
      <div class="pf2e-card-head">{{ t('pf2e.builder.heritage') }}</div>
      <DuiTextField
        :model-value="String(sys['ancestrySlug'] ?? '')"
        :label="t('pf2e.item.ancestrySlug')"
        :disabled="!ctx.editable"
        size="sm"
        @update:model-value="emit('patch-system', { ancestrySlug: $event || null })"
      />
    </div>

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
        :items="givenItems"
        :editable="ctx.editable"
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
        :items="givenItems"
        :editable="ctx.editable"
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

    <!-- 18. EFFECT -->
    <div v-else-if="item.type === 'effect'" class="pf2e-card" data-testid="pf2e-item-form-effect">
      <div class="pf2e-card-head">{{ t('pf2e.browser.effects') }}</div>
      <div class="pf2e-grid-3">
        <DuiNumberField
          :model-value="Number(obj('duration')['value'] ?? -1)"
          :label="t('pf2e.item.duration')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="
            $event !== null && emit('patch-nested', 'duration', { value: $event })
          "
        />
        <DuiSelect
          :model-value="String(obj('duration')['unit'] ?? 'unlimited')"
          :options="durationUnitOptions"
          :label="t('pf2e.item.unit')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-nested', 'duration', { unit: $event })"
        />
        <DuiSelect
          :model-value="String(obj('duration')['expiry'] ?? 'turn-start')"
          :options="expiryOptions"
          :label="t('pf2e.item.expiry')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-nested', 'duration', { expiry: $event })"
        />
      </div>
      <div class="pf2e-row">
        <DuiSwitch
          :model-value="Boolean(obj('duration')['sustained'])"
          :label="t('pf2e.item.sustained')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-nested', 'duration', { sustained: $event })"
        />
        <DuiSwitch
          :model-value="sys['tokenIconShow'] !== false"
          :label="t('pf2e.item.showTokenIcon')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { tokenIconShow: $event })"
        />
        <DuiSwitch
          :model-value="Boolean(sys['unidentified'])"
          :label="t('pf2e.item.hiddenFromPlayers')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { unidentified: $event })"
        />
      </div>
    </div>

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
        <DuiNumberField
          :model-value="Number(sys['stage'] ?? 1)"
          :label="t('pf2e.character.stage')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { stage: $event })"
        />
      </div>
      <div class="pf2e-grid-2">
        <DuiTextField
          :model-value="String(sys['onset'] ?? '')"
          :label="t('pf2e.item.onset')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { onset: $event || null })"
        />
        <DuiTextField
          :model-value="String(sys['maxDuration'] ?? '')"
          :label="t('pf2e.item.maxDuration')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { maxDuration: $event || null })"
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
      <div class="pf2e-grid-3">
        <DuiTextField
          :model-value="String(sys['category'] ?? 'kingdom-feat')"
          :label="t('pf2e.item.category')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="emit('patch-system', { category: $event })"
        />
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
    </div>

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
