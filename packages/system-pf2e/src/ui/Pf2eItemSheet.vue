<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiEnrichedText,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSwitch,
  DuiTabs,
  DuiTextArea,
  DuiTextField,
  pushToast,
  type SelectOption,
  type TabItem,
  useI18n,
} from '@delve/ui';
import {
  ACTION_TYPES,
  ARMOR_CATEGORIES,
  DAMAGE_TYPES,
  FEAT_CATEGORIES,
  type MAGIC_TRADITIONS,
  RARITIES,
  SAVE_TYPES,
  SPELLCASTING_TYPES,
  WEAPON_CATEGORIES,
  type Rarity,
} from '../constants/index.js';
import { PF2E_RULE_PRESET_TEMPLATES, validateRuleElementJson } from '../rules/elements/index.js';
import {
  POTENCY_RANKS,
  REINFORCING_RUNES,
  RESILIENT_RUNES,
  STRIKING_RUNES,
} from '../inventory/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import {
  extractTemplateFromText,
  getRarityLabel,
  getSaveLabel,
  getTraditionOptions,
} from './pf2eSheetHelpers.js';

const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
}>();

const activeTab = ref('description');
const selectedPresetId = ref('');
const ruleDraftJson = ref('');

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const item = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getDocument();
});

const sys = computed<Record<string, unknown>>(
  () => (item.value?.system ?? {}) as Record<string, unknown>,
);

const tabs = computed<TabItem[]>(() => [
  { id: 'description', label: t('pf2e.common.description'), icon: 'file-text' },
  { id: 'details', label: t('pf2e.item.details'), icon: 'sliders-horizontal' },
  { id: 'rules', label: t('pf2e.item.rules'), icon: 'code' },
]);

const traits = computed<string[]>(() => {
  const tr = sys.value['traits'] as { value?: string[] } | undefined;
  return Array.isArray(tr?.value) ? tr.value : [];
});

const rarity = computed<Rarity>(() => {
  const tr = sys.value['traits'] as { rarity?: Rarity } | undefined;
  return tr?.rarity ?? 'common';
});

const level = computed<number>(() => {
  const lv = sys.value['level'];
  return typeof lv === 'number' ? lv : 0;
});

const rules = computed<Record<string, unknown>[]>(() =>
  Array.isArray(sys.value['rules']) ? (sys.value['rules'] as Record<string, unknown>[]) : [],
);

const isPhysical = computed(() =>
  ['weapon', 'armor', 'shield', 'equipment', 'consumable', 'backpack', 'treasure'].includes(
    item.value?.type ?? '',
  ),
);

const rarityOptions = computed<SelectOption<Rarity>[]>(() =>
  RARITIES.map((r) => ({ value: r, label: getRarityLabel(r, loc.value) })),
);

const weaponCategoryOptions = computed<SelectOption<string>[]>(() =>
  WEAPON_CATEGORIES.map((c) => ({ value: c, label: c })),
);

const armorCategoryOptions = computed<SelectOption<string>[]>(() =>
  ARMOR_CATEGORIES.map((c) => ({ value: c, label: c })),
);

const damageTypeOptions = computed<SelectOption<string>[]>(() =>
  DAMAGE_TYPES.map((d) => ({ value: d, label: d })),
);

const dieOptions: SelectOption<string>[] = [
  { value: 'd4', label: 'd4' },
  { value: 'd6', label: 'd6' },
  { value: 'd8', label: 'd8' },
  { value: 'd10', label: 'd10' },
  { value: 'd12', label: 'd12' },
];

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

const featCategoryOptions: SelectOption<string>[] = FEAT_CATEGORIES.map((c) => ({
  value: c,
  label: c,
}));

const actionTypeOptions: SelectOption<string>[] = ACTION_TYPES.map((c) => ({
  value: c,
  label: c,
}));

const spellcastingTypeOptions: SelectOption<string>[] = SPELLCASTING_TYPES.map((c) => ({
  value: c,
  label: c,
}));

const traditionOptions = computed(() => getTraditionOptions(loc.value));

const saveSelectOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...SAVE_TYPES.map((s) => ({ value: s, label: getSaveLabel(s, loc.value) })),
]);

const presetOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.item.selectRuleElementPreset') },
  ...PF2E_RULE_PRESET_TEMPLATES.map((tpl) => ({
    value: tpl.id,
    label: loc.value === 'ru' ? tpl.labelRu : tpl.labelEn,
  })),
]);

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable || !item.value) return;
  props.ctx.updateDocument({
    system: {
      ...sys.value,
      ...patch,
    },
  });
}

function patchNested(key: string, patch: Record<string, unknown>): void {
  const cur = (sys.value[key] as Record<string, unknown> | undefined) ?? {};
  patchSystem({ [key]: { ...cur, ...patch } });
}

function updateTraitsCsv(raw: string): void {
  const list = raw
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  patchNested('traits', { value: list });
}

function toggleTradition(tr: (typeof MAGIC_TRADITIONS)[number]): void {
  const cur = Array.isArray(sys.value['traditions'])
    ? [...(sys.value['traditions'] as string[])]
    : [];
  const idx = cur.indexOf(tr);
  if (idx >= 0) cur.splice(idx, 1);
  else cur.push(tr);
  patchSystem({ traditions: cur });
}

function addPresetRule(): void {
  if (!selectedPresetId.value) return;
  const tpl = PF2E_RULE_PRESET_TEMPLATES.find((x) => x.id === selectedPresetId.value);
  if (!tpl) return;
  patchSystem({ rules: [...rules.value, structuredClone(tpl.rule)] });
  selectedPresetId.value = '';
}

function addJsonRule(): void {
  const trimmed = ruleDraftJson.value.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const check = validateRuleElementJson(parsed);
    if (!check.ok) {
      pushToast({ tone: 'danger', title: check.error ?? t('pf2e.item.invalidRule') });
      return;
    }
    patchSystem({ rules: [...rules.value, parsed as Record<string, unknown>] });
    ruleDraftJson.value = '';
  } catch {
    pushToast({ tone: 'danger', title: t('pf2e.item.invalidJson') });
  }
}

function removeRule(idx: number): void {
  patchSystem({ rules: rules.value.filter((_, i) => i !== idx) });
}

function sendToChat(): void {
  if (!item.value) return;
  const dmg =
    item.value.type === 'weapon'
      ? `${(sys.value['damage'] as { dice?: number; die?: string } | undefined)?.dice ?? 1}${(sys.value['damage'] as { die?: string } | undefined)?.die ?? 'd8'}`
      : typeof sys.value['damageFormula'] === 'string'
        ? sys.value['damageFormula']
        : undefined;
  const dmgType =
    item.value.type === 'weapon'
      ? ((sys.value['damage'] as { damageType?: string } | undefined)?.damageType ?? undefined)
      : typeof sys.value['damageType'] === 'string'
        ? sys.value['damageType']
        : undefined;
  const desc = typeof sys.value['description'] === 'string' ? sys.value['description'] : '';
  const actionCost =
    (sys.value['time'] as string | number | undefined) ??
    (sys.value['actionType'] as string | number | undefined) ??
    null;
  props.ctx.postChatCard({
    title: item.value.name,
    subtitle: `${item.value.type} · ${t('pf2e.common.lv')} ${level.value}`,
    traits: traits.value,
    content: desc || item.value.name,
    damageFormula: dmg || undefined,
    damageType: dmgType,
    img: resolvePf2eIcon(item.value.img, item.value.type),
    actionCost,
    template: extractTemplateFromText(desc),
  });
}
</script>

<template>
  <div v-if="item" class="pf2e-sheet">
    <header class="pf2e-header">
      <div class="pf2e-head-top">
        <DuiAvatar :src="item.img" :name="item.name" size="md" />
        <div class="pf2e-head-main">
          <div class="pf2e-name-row">
            <DuiTextField
              v-if="ctx.editable"
              :model-value="item.name"
              size="sm"
              @update:model-value="ctx.updateDocument({ name: $event })"
            />
            <h2 v-else class="pf2e-name-title">{{ item.name }}</h2>
            <span class="pf2e-level-pill">{{ `${t('pf2e.common.lv')} ${level}` }}</span>
            <DuiBadge tone="neutral">{{ t(`pf2e.itemTypes.${item.type}`) }}</DuiBadge>
          </div>
          <div v-if="traits.length > 0" class="pf2e-traits">
            <span class="pf2e-trait">{{ getRarityLabel(rarity, loc) }}</span>
            <span v-for="tr in traits" :key="tr" class="pf2e-trait">{{ tr }}</span>
          </div>
        </div>
        <div class="pf2e-head-actions">
          <DuiButton variant="secondary" icon="message-square" size="sm" @click="sendToChat">
            {{ t('pf2e.common.toChat') }}
          </DuiButton>
          <DuiIconButton
            v-if="ctx.isGm && !ctx.parentActorId"
            icon="key-round"
            size="sm"
            :label="t('pf2e.common.ownership')"
            @click="ctx.openOwnership()"
          />
        </div>
      </div>
    </header>

    <div class="pf2e-body">
      <DuiTabs v-model="activeTab" :tabs="tabs" :label="item.name">
        <div v-if="activeTab === 'description'" class="pf2e-scroll">
          <div class="pf2e-grid-3">
            <DuiNumberField
              :model-value="level"
              :label="t('pf2e.common.level')"
              :disabled="!ctx.editable"
              :min="0"
              :max="30"
              size="sm"
              @update:model-value="$event !== null && patchSystem({ level: $event })"
            />
            <DuiSelect
              :model-value="rarity"
              :options="rarityOptions"
              :label="t('pf2e.item.rarity')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="patchNested('traits', { rarity: $event })"
            />
            <DuiTextField
              :model-value="traits.join(', ')"
              :label="t('pf2e.item.traitsCommaSeparated')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="updateTraitsCsv"
            />
          </div>

          <div v-if="String(sys['description'] ?? '').trim()" class="pf2e-card">
            <DuiEnrichedText :content="String(sys['description'] ?? '')" :is-gm="ctx.isGm" />
          </div>

          <DuiTextArea
            :model-value="String(sys['description'] ?? '')"
            :label="t('pf2e.common.description')"
            :disabled="!ctx.editable"
            :rows="7"
            @update:model-value="patchSystem({ description: $event })"
          />
        </div>

        <div v-else-if="activeTab === 'details'" class="pf2e-scroll">
          <!-- Physical common fields -->
          <div v-if="isPhysical" class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.item.physicalProperties') }}</div>
            <div class="pf2e-grid-3">
              <DuiNumberField
                :model-value="Number(sys['quantity'] ?? 1)"
                :label="t('pf2e.item.quantity')"
                :disabled="!ctx.editable"
                :min="0"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ quantity: $event })"
              />
              <DuiTextField
                :model-value="String(sys['bulk'] ?? '-')"
                :label="t('pf2e.item.bulkHint')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="
                  patchSystem({
                    bulk: $event === '-' || $event === 'L' ? $event : Number($event) || '-',
                  })
                "
              />
              <DuiNumberField
                :model-value="
                  Number(
                    (
                      (sys['price'] as Record<string, unknown> | undefined)?.['value'] as
                        Record<string, unknown> | undefined
                    )?.['gp'] ?? 0,
                  )
                "
                :label="t('pf2e.item.priceGp')"
                :disabled="!ctx.editable"
                :min="0"
                size="sm"
                @update:model-value="
                  $event !== null &&
                  patchNested('price', {
                    value: {
                      ...(((sys['price'] as Record<string, unknown> | undefined)?.['value'] as
                        Record<string, unknown> | undefined) ?? {}),
                      gp: $event,
                    },
                  })
                "
              />
            </div>
          </div>

          <!-- Weapon -->
          <div v-if="item.type === 'weapon'" class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.item.weaponRunes') }}</div>
            <div class="pf2e-grid-3">
              <DuiSelect
                :model-value="String(sys['category'] ?? 'martial')"
                :options="weaponCategoryOptions"
                :label="t('pf2e.item.category')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchSystem({ category: $event })"
              />
              <DuiNumberField
                :model-value="
                  Number((sys['damage'] as Record<string, unknown> | undefined)?.['dice'] ?? 1)
                "
                :label="t('pf2e.item.damageDice')"
                :disabled="!ctx.editable"
                :min="1"
                :max="12"
                size="sm"
                @update:model-value="$event !== null && patchNested('damage', { dice: $event })"
              />
              <DuiSelect
                :model-value="
                  String((sys['damage'] as Record<string, unknown> | undefined)?.['die'] ?? 'd8')
                "
                :options="dieOptions"
                :label="t('pf2e.item.die')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchNested('damage', { die: $event })"
              />
            </div>
            <div class="pf2e-grid-3">
              <DuiSelect
                :model-value="
                  String(
                    (sys['damage'] as Record<string, unknown> | undefined)?.['damageType'] ??
                      'slashing',
                  )
                "
                :options="damageTypeOptions"
                :label="t('pf2e.item.damageType')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchNested('damage', { damageType: $event })"
              />
              <DuiSelect
                :model-value="
                  Number((sys['runes'] as Record<string, unknown> | undefined)?.['potency'] ?? 0)
                "
                :options="potencyOptions"
                :label="t('pf2e.item.potencyRune')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchNested('runes', { potency: $event })"
              />
              <DuiSelect
                :model-value="
                  String((sys['runes'] as Record<string, unknown> | undefined)?.['striking'] ?? '')
                "
                :options="strikingOptions"
                :label="t('pf2e.item.strikingRune')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchNested('runes', { striking: $event })"
              />
            </div>
          </div>

          <!-- Armor -->
          <div v-else-if="item.type === 'armor'" class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.item.armorRunes') }}</div>
            <div class="pf2e-grid-3">
              <DuiSelect
                :model-value="String(sys['category'] ?? 'light')"
                :options="armorCategoryOptions"
                :label="t('pf2e.item.category')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchSystem({ category: $event })"
              />
              <DuiNumberField
                :model-value="Number(sys['acBonus'] ?? 1)"
                :label="t('pf2e.item.acBonus')"
                :disabled="!ctx.editable"
                :min="0"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ acBonus: $event })"
              />
              <DuiNumberField
                :model-value="Number(sys['dexCap'] ?? 4)"
                :label="t('pf2e.item.dexCap')"
                :disabled="!ctx.editable"
                :min="0"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ dexCap: $event })"
              />
            </div>
            <div class="pf2e-grid-2">
              <DuiSelect
                :model-value="
                  Number((sys['runes'] as Record<string, unknown> | undefined)?.['potency'] ?? 0)
                "
                :options="potencyOptions"
                :label="t('pf2e.item.potencyRune')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchNested('runes', { potency: $event })"
              />
              <DuiSelect
                :model-value="
                  String((sys['runes'] as Record<string, unknown> | undefined)?.['resilient'] ?? '')
                "
                :options="resilientOptions"
                :label="t('pf2e.item.resilientRune')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchNested('runes', { resilient: $event })"
              />
            </div>
          </div>

          <!-- Shield -->
          <div v-else-if="item.type === 'shield'" class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.item.shieldProperties') }}</div>
            <div class="pf2e-grid-4">
              <DuiNumberField
                :model-value="Number(sys['acBonus'] ?? 2)"
                :label="t('pf2e.item.acBonus')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ acBonus: $event })"
              />
              <DuiNumberField
                :model-value="Number(sys['hardness'] ?? 5)"
                :label="t('pf2e.common.hardness')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ hardness: $event })"
              />
              <DuiNumberField
                :model-value="
                  Number((sys['hp'] as Record<string, unknown> | undefined)?.['value'] ?? 20)
                "
                :label="t('pf2e.item.shieldHp')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="$event !== null && patchNested('hp', { value: $event })"
              />
              <DuiNumberField
                :model-value="
                  Number((sys['hp'] as Record<string, unknown> | undefined)?.['max'] ?? 20)
                "
                :label="t('pf2e.item.maxHp')"
                :disabled="!ctx.editable"
                :min="1"
                size="sm"
                @update:model-value="$event !== null && patchNested('hp', { max: $event })"
              />
            </div>
            <div class="pf2e-grid-2">
              <DuiSelect
                :model-value="
                  String(
                    (sys['runes'] as Record<string, unknown> | undefined)?.['reinforcing'] ?? '',
                  )
                "
                :options="reinforcingOptions"
                :label="t('pf2e.item.reinforcingRune')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchNested('runes', { reinforcing: $event })"
              />
              <DuiSwitch
                :model-value="Boolean(sys['raised'])"
                :label="t('pf2e.item.shieldRaised')"
                :disabled="!ctx.editable"
                @update:model-value="patchSystem({ raised: $event })"
              />
            </div>
          </div>

          <!-- Backpack / Container -->
          <div v-else-if="item.type === 'backpack'" class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.item.containerProperties') }}</div>
            <div class="pf2e-grid-3">
              <DuiNumberField
                :model-value="Number(sys['bulkCapacity'] ?? 4)"
                :label="t('pf2e.item.capacityBulk')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ bulkCapacity: $event })"
              />
              <DuiNumberField
                :model-value="Number(sys['bulkReduction'] ?? 2)"
                :label="t('pf2e.item.bulkReduction')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ bulkReduction: $event })"
              />
              <DuiSwitch
                :model-value="Boolean(sys['extradimensional'])"
                :label="t('pf2e.item.extradimensional')"
                :disabled="!ctx.editable"
                @update:model-value="patchSystem({ extradimensional: $event })"
              />
            </div>
          </div>

          <!-- Spell -->
          <div v-else-if="item.type === 'spell'" class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.item.spellDetails') }}</div>
            <div class="pf2e-grid-3">
              <DuiNumberField
                :model-value="Number(sys['rank'] ?? 1)"
                :label="t('pf2e.item.rankRange')"
                :disabled="!ctx.editable"
                :min="1"
                :max="10"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ rank: $event })"
              />
              <DuiTextField
                :model-value="String(sys['time'] ?? '2')"
                :label="t('pf2e.item.castTime')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchSystem({ time: $event })"
              />
              <DuiTextField
                :model-value="String(sys['range'] ?? '30 ft')"
                :label="t('pf2e.item.range')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchSystem({ range: $event })"
              />
            </div>
            <div class="pf2e-grid-3">
              <DuiSelect
                :model-value="String(sys['defenseSave'] ?? '')"
                :options="saveSelectOptions"
                :label="t('pf2e.item.defenseSave')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchSystem({ defenseSave: $event || null })"
              />
              <DuiTextField
                :model-value="String(sys['damageFormula'] ?? '')"
                :label="t('pf2e.item.damageFormula')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchSystem({ damageFormula: $event })"
              />
              <DuiTextField
                :model-value="String(sys['duration'] ?? '')"
                :label="t('pf2e.item.duration')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchSystem({ duration: $event })"
              />
            </div>
            <div class="pf2e-row">
              <DuiSwitch
                :model-value="Boolean(sys['isCantrip'])"
                :label="t('pf2e.common.cantrip')"
                :disabled="!ctx.editable"
                @update:model-value="patchSystem({ isCantrip: $event })"
              />
              <DuiSwitch
                :model-value="Boolean(sys['isFocus'])"
                :label="t('pf2e.item.focus')"
                :disabled="!ctx.editable"
                @update:model-value="patchSystem({ isFocus: $event })"
              />
              <DuiSwitch
                :model-value="Boolean(sys['sustained'])"
                :label="t('pf2e.item.sustained')"
                :disabled="!ctx.editable"
                @update:model-value="patchSystem({ sustained: $event })"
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

          <!-- Spellcasting Entry -->
          <div v-else-if="item.type === 'spellcastingEntry'" class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.item.spellcastingEntry') }}</div>
            <div class="pf2e-grid-2">
              <DuiSelect
                :model-value="String(sys['preparedType'] ?? 'prepared')"
                :options="spellcastingTypeOptions"
                :label="t('pf2e.item.castingType')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchSystem({ preparedType: $event })"
              />
              <DuiSelect
                :model-value="String(sys['tradition'] ?? 'arcane')"
                :options="traditionOptions"
                :label="t('pf2e.item.tradition')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchSystem({ tradition: $event })"
              />
            </div>
          </div>

          <!-- Feat -->
          <div v-else-if="item.type === 'feat'" class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.item.featProperties') }}</div>
            <div class="pf2e-grid-2">
              <DuiSelect
                :model-value="String(sys['category'] ?? 'class')"
                :options="featCategoryOptions"
                :label="t('pf2e.item.featCategory')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchSystem({ category: $event })"
              />
              <DuiTextField
                :model-value="
                  Array.isArray(sys['prerequisites'])
                    ? (sys['prerequisites'] as string[]).join(', ')
                    : ''
                "
                :label="t('pf2e.item.prerequisites')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="
                  patchSystem({
                    prerequisites: $event
                      .split(',')
                      .map((x) => x.trim())
                      .filter(Boolean),
                  })
                "
              />
            </div>
          </div>

          <!-- Action -->
          <div v-else-if="item.type === 'action'" class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.item.actionProperties') }}</div>
            <div class="pf2e-grid-2">
              <DuiSelect
                :model-value="String(sys['actionType'] ?? 'action')"
                :options="actionTypeOptions"
                :label="t('pf2e.item.actionType')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchSystem({ actionType: $event })"
              />
              <DuiNumberField
                :model-value="Number(sys['actions'] ?? 1)"
                :label="t('pf2e.item.actionCount')"
                :disabled="!ctx.editable"
                :min="0"
                :max="3"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ actions: $event })"
              />
            </div>
          </div>

          <!-- Melee (NPC Strike) -->
          <div v-else-if="item.type === 'melee'" class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.item.npcStrike') }}</div>
            <div class="pf2e-grid-2">
              <DuiNumberField
                :model-value="Number(sys['bonus'] ?? 5)"
                :label="t('pf2e.item.attackBonus')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ bonus: $event })"
              />
              <DuiTextField
                :model-value="
                  Array.isArray(sys['attackEffects'])
                    ? (sys['attackEffects'] as string[]).join(', ')
                    : ''
                "
                :label="t('pf2e.item.attackEffects')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="
                  patchSystem({
                    attackEffects: $event
                      .split(',')
                      .map((x) => x.trim())
                      .filter(Boolean),
                  })
                "
              />
            </div>
          </div>

          <!-- Effect / Condition / Affliction / Ancestry / Heritage / Background / Class / Deity / Lore / Consumable -->
          <div v-else class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.item.additionalDetails') }}</div>
            <div v-if="item.type === 'consumable'" class="pf2e-grid-2">
              <DuiNumberField
                :model-value="
                  Number((sys['uses'] as Record<string, unknown> | undefined)?.['value'] ?? 1)
                "
                :label="t('pf2e.item.usesRemaining')"
                :disabled="!ctx.editable"
                :min="0"
                size="sm"
                @update:model-value="$event !== null && patchNested('uses', { value: $event })"
              />
              <DuiNumberField
                :model-value="
                  Number((sys['uses'] as Record<string, unknown> | undefined)?.['max'] ?? 1)
                "
                :label="t('pf2e.item.maxUses')"
                :disabled="!ctx.editable"
                :min="1"
                size="sm"
                @update:model-value="$event !== null && patchNested('uses', { max: $event })"
              />
            </div>
            <div v-else-if="item.type === 'effect'" class="pf2e-grid-2">
              <DuiNumberField
                :model-value="
                  Number((sys['duration'] as Record<string, unknown> | undefined)?.['value'] ?? 1)
                "
                :label="t('pf2e.item.duration')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="$event !== null && patchNested('duration', { value: $event })"
              />
              <DuiTextField
                :model-value="
                  String(
                    (sys['duration'] as Record<string, unknown> | undefined)?.['unit'] ?? 'rounds',
                  )
                "
                :label="t('pf2e.item.unit')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchNested('duration', { unit: $event })"
              />
            </div>
            <div v-else-if="item.type === 'ancestry' || item.type === 'class'" class="pf2e-grid-2">
              <DuiNumberField
                :model-value="Number(sys['hp'] ?? 8)"
                :label="t('pf2e.item.baseHP')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ hp: $event })"
              />
              <DuiNumberField
                v-if="item.type === 'ancestry'"
                :model-value="Number(sys['speed'] ?? 25)"
                :label="t('pf2e.item.speedFt')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ speed: $event })"
              />
            </div>
            <p v-else class="pf2e-muted">
              {{ t('pf2e.item.slug') }}{{ String(sys['slug'] ?? item.id) }}
            </p>
          </div>
        </div>

        <div v-else-if="activeTab === 'rules'" class="pf2e-scroll">
          <div class="pf2e-card">
            <div class="pf2e-card-head">
              <span>{{ t('pf2e.item.activeRuleElements') }} ({{ rules.length }})</span>
            </div>

            <div v-if="ctx.editable" class="pf2e-row">
              <DuiSelect v-model="selectedPresetId" :options="presetOptions" size="sm" />
              <DuiButton
                variant="secondary"
                icon="plus"
                size="sm"
                :disabled="!selectedPresetId"
                @click="addPresetRule"
              >
                {{ t('pf2e.item.addPreset') }}
              </DuiButton>
            </div>

            <div v-if="rules.length === 0" class="pf2e-muted">
              {{ t('pf2e.item.noRuleElementsYet') }}
            </div>

            <div v-for="(rule, idx) in rules" :key="idx" class="pf2e-list-item">
              <div class="pf2e-list-main">
                <DuiBadge tone="accent">{{ String(rule['key'] ?? 'Rule') }}</DuiBadge>
                <code class="pf2e-muted">{{ JSON.stringify(rule) }}</code>
              </div>
              <DuiIconButton
                v-if="ctx.editable"
                icon="trash-2"
                size="sm"
                :label="t('pf2e.common.delete')"
                @click="removeRule(idx)"
              />
            </div>

            <template v-if="ctx.editable">
              <DuiTextArea v-model="ruleDraftJson" :label="t('pf2e.item.addRuleJson')" :rows="3" />
              <div class="pf2e-row">
                <DuiButton variant="primary" icon="check" size="sm" @click="addJsonRule">
                  {{ t('pf2e.item.validateAdd') }}
                </DuiButton>
              </div>
            </template>
          </div>
        </div>
      </DuiTabs>
    </div>
  </div>
</template>
