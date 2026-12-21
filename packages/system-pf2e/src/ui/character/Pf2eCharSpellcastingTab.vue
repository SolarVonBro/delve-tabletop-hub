<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import type { ActorDocument, ChatCardTemplateMeta, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiCheckbox,
  DuiIconButton,
  DuiSelect,
  DuiTextField,
  vTooltip,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import {
  SPELLCASTING_TYPES,
  type AttributeSlug,
  type DamageType,
  type MagicTradition,
  type ProficiencyRank,
  type SaveType,
  type SpellcastingType,
} from '../../constants/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import type { CharacterDerivedData } from '../../actors/index.js';
import {
  calculateAutoHeightenedRank,
  heightenSpell,
  type SpellDefinitionInput,
  type SpellHeighteningConfig,
} from '../../magic/index.js';
import { createPf2eItem, type CharacterSystemData } from '../../schemas/index.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import {
  extractTemplateFromText,
  formatActionCost,
  formatBreakdownTooltip,
  formatSigned,
  getAttributeOptions,
  getProficiencyOptions,
  getSaveLabel,
  getTraditionOptions,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';

interface SlotRecord {
  value: number;
  max: number;
  preparedIds?: string[];
  expended?: boolean[];
}

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-attributes': [patch: Record<string, unknown>];
  'roll-report': [
    report: RollInspectionReport,
    label: string,
    kind: 'check' | 'save' | 'skill',
    ev?: MouseEvent,
  ];
  'cast-spell': [
    spell: ItemDocument,
    entryIdx: number,
    castRank: number,
    ev?: MouseEvent,
  ];
  'post-item': [item: ItemDocument, category?: string];
  'drag-item': [ev: DragEvent, item: ItemDocument, actionKind: 'spell' | 'item' | 'action'];
}>();

const { t } = useI18n();

const showAddEntry = ref(false);
const newEntryName = ref('');
const newEntryTradition = ref<MagicTradition>('arcane');
const newEntryType = ref<SpellcastingType>('prepared');
const newEntryAttr = ref<AttributeSlug>('int');
const newEntryRank = ref<ProficiencyRank>(1);

const expandedPrepare = reactive<Record<string, boolean>>({});
const heightenSelection = reactive<Record<string, number>>({});

const spellEntries = computed(() =>
  props.actor.items.filter((i) => i.type === 'spellcastingEntry'),
);
const spellItems = computed(() => props.actor.items.filter((i) => i.type === 'spell'));

const traditionOptions = computed<SelectOption<MagicTradition>[]>(() =>
  getTraditionOptions(props.locale),
);

const castingTypeOptions = computed<SelectOption<SpellcastingType>[]>(() =>
  SPELLCASTING_TYPES.map((ct) => ({
    value: ct,
    label: t(`pf2e.character.castingTypes.${ct}`),
  })),
);

const attributeOptions = computed<SelectOption<AttributeSlug>[]>(() =>
  getAttributeOptions(props.locale),
);

const profOptions = computed<SelectOption<ProficiencyRank>[]>(() =>
  getProficiencyOptions(props.locale),
);

const autoHeightenRank = computed(() => calculateAutoHeightenedRank(props.derived.level));

function slotsOf(entry: ItemDocument): Record<string, SlotRecord> {
  return (entry.system?.['slots'] as Record<string, SlotRecord> | undefined) ?? {};
}

function sortedSlotKeys(entry: ItemDocument): string[] {
  return Object.keys(slotsOf(entry))
    .filter((k) => Number.isFinite(Number(k)) && Number(k) >= 1 && Number(k) <= 10)
    .sort((a, b) => Number(a) - Number(b));
}

function isPreparedEntry(entry: ItemDocument): boolean {
  const pt = String(entry.system?.['preparedType'] ?? 'prepared');
  return pt === 'prepared' || pt === 'flexible';
}

function isSpontaneousEntry(entry: ItemDocument): boolean {
  return String(entry.system?.['preparedType'] ?? '') === 'spontaneous';
}

function spellsForEntry(entry: ItemDocument, entryIdx: number): ItemDocument[] {
  return spellItems.value.filter((sp) => {
    const eid = sp.system?.['entryId'] as string | null | undefined;
    if (eid) return eid === entry.id;
    return entryIdx === 0;
  });
}

function createEntry(): void {
  if (!props.ctx.editable) return;
  const label = newEntryName.value.trim() || t('pf2e.character.arcaneSpellcasting');
  const slots: Record<string, { value: number; max: number; preparedIds: string[] }> =
    newEntryType.value === 'focus' || newEntryType.value === 'innate'
      ? {}
      : { '1': { value: 2, max: 2, preparedIds: [] } };
  const entry = createPf2eItem('spellcastingEntry', label, {
    tradition: newEntryTradition.value,
    preparedType: newEntryType.value,
    attribute: newEntryAttr.value,
    proficiencyRank: newEntryRank.value,
    slots,
  });
  props.ctx.addEmbeddedItem(entry);
  newEntryName.value = '';
  showAddEntry.value = false;
}

function adjustSlot(entry: ItemDocument, rankKey: string, delta: number): void {
  if (!props.ctx.editable) return;
  const slots = { ...slotsOf(entry) };
  const cur = slots[rankKey] ?? { value: 0, max: 1, preparedIds: [], expended: [] };
  slots[rankKey] = {
    ...cur,
    value: Math.max(0, Math.min(cur.max, cur.value + delta)),
  };
  props.ctx.updateEmbeddedItem(entry.id, { system: { ...entry.system, slots } });
}

function adjustSlotMax(entry: ItemDocument, rankKey: string, nextMax: number): void {
  if (!props.ctx.editable) return;
  const clamped = Math.max(0, Math.min(12, Math.trunc(nextMax)));
  const slots = { ...slotsOf(entry) };
  const cur = slots[rankKey] ?? { value: 0, max: 0, preparedIds: [], expended: [] };
  const nextIds = [...(cur.preparedIds ?? [])].slice(0, clamped);
  while (nextIds.length < clamped) nextIds.push('');
  const nextExp = [...(cur.expended ?? [])].slice(0, clamped);
  while (nextExp.length < clamped) nextExp.push(false);
  slots[rankKey] = {
    ...cur,
    max: clamped,
    value: Math.min(cur.value, clamped),
    preparedIds: nextIds,
    expended: nextExp,
  };
  props.ctx.updateEmbeddedItem(entry.id, { system: { ...entry.system, slots } });
}

function addNextRankSlot(entry: ItemDocument): void {
  if (!props.ctx.editable) return;
  const existing = sortedSlotKeys(entry).map(Number);
  const nextRank = existing.length > 0 ? Math.min(10, Math.max(...existing) + 1) : 1;
  const key = String(nextRank);
  const slots = { ...slotsOf(entry) };
  if (!slots[key]) {
    slots[key] = { value: 1, max: 1, preparedIds: [''], expended: [false] };
    props.ctx.updateEmbeddedItem(entry.id, { system: { ...entry.system, slots } });
  }
}

function restoreAllSlots(entry: ItemDocument): void {
  if (!props.ctx.editable) return;
  const slots: Record<string, SlotRecord> = {};
  for (const [k, s] of Object.entries(slotsOf(entry))) {
    slots[k] = {
      ...s,
      value: s.max,
      expended: Array.from({ length: s.max }, () => false),
    };
  }
  props.ctx.updateEmbeddedItem(entry.id, { system: { ...entry.system, slots } });
}

function preparedSlotIds(entry: ItemDocument, rankKey: string): string[] {
  const s = slotsOf(entry)[rankKey];
  if (!s) return [];
  const arr = [...(s.preparedIds ?? [])];
  while (arr.length < s.max) arr.push('');
  return arr.slice(0, s.max);
}

function preparedSlotExpended(entry: ItemDocument, rankKey: string, idx: number): boolean {
  const s = slotsOf(entry)[rankKey];
  return Boolean(s?.expended?.[idx]);
}

function assignPreparedSpell(
  entry: ItemDocument,
  rankKey: string,
  slotIdx: number,
  spellId: string,
): void {
  if (!props.ctx.editable) return;
  const slots = { ...slotsOf(entry) };
  const cur = slots[rankKey];
  if (!cur) return;
  const ids = preparedSlotIds(entry, rankKey);
  ids[slotIdx] = spellId;
  slots[rankKey] = { ...cur, preparedIds: ids };
  props.ctx.updateEmbeddedItem(entry.id, { system: { ...entry.system, slots } });
}

function togglePreparedExpended(
  entry: ItemDocument,
  rankKey: string,
  slotIdx: number,
  expended: boolean,
): void {
  if (!props.ctx.editable) return;
  const slots = { ...slotsOf(entry) };
  const cur = slots[rankKey];
  if (!cur) return;
  const expArr = Array.from({ length: cur.max }, (_, i) => Boolean(cur.expended?.[i]));
  expArr[slotIdx] = expended;
  const remaining = expArr.filter((x) => !x).length;
  slots[rankKey] = { ...cur, expended: expArr, value: remaining };
  props.ctx.updateEmbeddedItem(entry.id, { system: { ...entry.system, slots } });
}

function castPreparedSlot(
  entry: ItemDocument,
  entryIdx: number,
  rankKey: string,
  slotIdx: number,
  ev?: MouseEvent,
): void {
  const spellId = preparedSlotIds(entry, rankKey)[slotIdx];
  const spell = spellItems.value.find((s) => s.id === spellId);
  if (!spell) return;
  if (props.ctx.editable) {
    togglePreparedExpended(entry, rankKey, slotIdx, true);
  }
  emit('cast-spell', spell, entryIdx, Number(rankKey), ev);
}

function eligiblePreparedOptions(rank: number, entry: ItemDocument, entryIdx: number): SelectOption<string>[] {
  const list = spellsForEntry(entry, entryIdx).filter(
    (s) => !s.system?.['isCantrip'] && !s.system?.['isFocus'] && Number(s.system?.['rank'] ?? 1) <= rank,
  );
  return [
    { value: '', label: t('pf2e.character.emptySlot') },
    ...list.map((s) => ({
      value: s.id,
      label: `${s.name} (${t('pf2e.character.rankLetter')}${Number(s.system?.['rank'] ?? 1)})`,
    })),
  ];
}

function setFocusPoints(val: number): void {
  if (!props.ctx.editable) return;
  const fp = props.rawSys.attributes.focusPoints;
  const max = Math.max(fp.max, val, 1);
  emit('patch-attributes', {
    focusPoints: { value: Math.max(0, Math.min(3, val)), max: Math.min(3, max) },
  });
}

function setFocusMax(val: number): void {
  if (!props.ctx.editable) return;
  const max = Math.max(0, Math.min(3, Math.trunc(val)));
  const cur = Math.min(props.rawSys.attributes.focusPoints.value, max);
  emit('patch-attributes', { focusPoints: { value: cur, max } });
}

function refocusPool(): void {
  if (!props.ctx.editable) return;
  const fp = props.rawSys.attributes.focusPoints;
  if (fp.max <= 0) return;
  emit('patch-attributes', { focusPoints: { ...fp, value: Math.min(fp.max, fp.value + 1) } });
}

function toggleSignature(spell: ItemDocument): void {
  if (!props.ctx.editable) return;
  props.ctx.updateEmbeddedItem(spell.id, {
    system: { ...spell.system, signature: !spell.system?.['signature'] },
  });
}

function castRankOf(spell: ItemDocument): number {
  const baseRank = Math.max(1, Math.min(10, Number(spell.system?.['rank'] ?? 1)));
  if (spell.system?.['isCantrip'] || spell.system?.['isFocus']) {
    return Math.max(baseRank, autoHeightenRank.value);
  }
  return Math.max(baseRank, heightenSelection[spell.id] ?? baseRank);
}

function heightenOptionsFor(spell: ItemDocument): SelectOption<number>[] {
  const baseRank = Math.max(1, Math.min(10, Number(spell.system?.['rank'] ?? 1)));
  const opts: SelectOption<number>[] = [];
  for (let r = baseRank; r <= 10; r++) {
    opts.push({ value: r, label: `${t('pf2e.character.rankLetter')}${r}` });
  }
  return opts;
}

function heightenedPreview(spell: ItemDocument) {
  const sys = spell.system ?? {};
  const rawH = sys['heightening'] as
    | {
        type?: 'interval' | 'fixed';
        interval?: number;
        damage?: string;
        damageDelta?: string;
        healingDelta?: string;
        levels?: Record<number, Record<string, unknown>>;
      }
    | null
    | undefined;
  let heightening: SpellHeighteningConfig | null = null;
  if (rawH?.type === 'interval') {
    heightening = {
      type: 'interval',
      interval: rawH.interval ?? 1,
      damageDelta: rawH.damageDelta ?? rawH.damage,
      healingDelta: rawH.healingDelta,
    };
  } else if (rawH?.type === 'fixed' && rawH.levels) {
    heightening = {
      type: 'fixed',
      levels: rawH.levels as Record<number, { damageFormula?: string; healingFormula?: string }>,
    };
  }
  const def: SpellDefinitionInput = {
    id: spell.id,
    slug: String(sys['slug'] ?? spell.id),
    name: spell.name,
    baseRank: Math.max(1, Math.min(10, Number(sys['rank'] ?? 1))),
    traditions: Array.isArray(sys['traditions']) ? (sys['traditions'] as MagicTradition[]) : [],
    isCantrip: Boolean(sys['isCantrip']),
    isFocus: Boolean(sys['isFocus']),
    damageFormula: String(sys['damageFormula'] ?? ''),
    damageType: (sys['damageType'] as DamageType | null | undefined) ?? null,
    heightening,
  };
  return heightenSpell(def, castRankOf(spell), props.derived.level);
}

function templateOfSpell(spell: ItemDocument): ChatCardTemplateMeta | null {
  const area = spell.system?.['area'] as
    | { type?: string; value?: number }
    | null
    | undefined;
  if (area && area.type && typeof area.value === 'number' && area.value > 0) {
    const tMap: Record<string, ChatCardTemplateMeta['t']> = {
      burst: 'circle',
      emanation: 'circle',
      cone: 'cone',
      line: 'ray',
      square: 'rect',
    };
    const mapped = tMap[area.type];
    if (mapped) {
      return {
        t: mapped,
        distance: area.value,
        angle: mapped === 'cone' ? 90 : undefined,
        width: mapped === 'ray' ? 5 : undefined,
      };
    }
  }
  const desc = typeof spell.system?.['description'] === 'string' ? spell.system['description'] : '';
  return extractTemplateFromText(desc);
}

function placeSpellTemplate(spell: ItemDocument): void {
  const tpl = templateOfSpell(spell);
  if (!tpl || !props.ctx.placeTemplate) return;
  props.ctx.placeTemplate(tpl);
}

function traitsOf(spell: ItemDocument): string[] {
  const raw = (spell.system?.['traits'] as { value?: unknown } | undefined)?.value;
  return Array.isArray(raw) ? raw.map(String) : [];
}
</script>

<template>
  <div class="pf2e-scroll">
    <!-- Focus Pool & Actions Toolbar -->
    <div class="pf2e-card">
      <div class="pf2e-row-between">
        <div class="pf2e-row">
          <strong>{{ t('pf2e.character.focusPoints') }}</strong>
          <div class="pf2e-pips">
            <button
              v-for="n in Math.max(1, rawSys.attributes.focusPoints.max)"
              :key="n"
              type="button"
              class="pf2e-pip"
              :class="{ filled: rawSys.attributes.focusPoints.value >= n }"
              :disabled="!ctx.editable"
              @click="
                setFocusPoints(rawSys.attributes.focusPoints.value === n ? n - 1 : n)
              "
            />
          </div>
          <span class="pf2e-muted">
            {{ `${rawSys.attributes.focusPoints.value}/${rawSys.attributes.focusPoints.max}` }}
          </span>
          <template v-if="ctx.editable">
            <button
              type="button"
              class="pf2e-cond-btn"
              @click="setFocusMax(rawSys.attributes.focusPoints.max - 1)"
            >
              -
            </button>
            <button
              type="button"
              class="pf2e-cond-btn"
              @click="setFocusMax(rawSys.attributes.focusPoints.max + 1)"
            >
              +
            </button>
            <DuiButton
              variant="secondary"
              size="sm"
              data-testid="pf2e-refocus-btn"
              @click="refocusPool"
            >
              {{ t('pf2e.character.refocus') }}
            </DuiButton>
          </template>
        </div>

        <div class="pf2e-row">
          <DuiButton
            v-if="ctx.editable"
            variant="secondary"
            icon="plus"
            size="sm"
            data-testid="pf2e-add-entry-toggle"
            @click="showAddEntry = !showAddEntry"
          >
            {{ t('pf2e.character.addTradition') }}
          </DuiButton>
          <DuiButton
            v-if="ctx.editable"
            variant="secondary"
            icon="library"
            size="sm"
            @click="ctx.openCompendium({ tab: 'spells' })"
          >
            {{ t('pf2e.character.compendiumSpells') }}
          </DuiButton>
        </div>
      </div>

      <!-- Inline Add Spellcasting Entry Form -->
      <div v-if="showAddEntry && ctx.editable" class="pcs-add-entry">
        <DuiTextField
          v-model="newEntryName"
          :placeholder="t('pf2e.character.arcaneSpellcasting')"
          size="sm"
        />
        <DuiSelect v-model="newEntryTradition" :options="traditionOptions" size="sm" />
        <DuiSelect v-model="newEntryType" :options="castingTypeOptions" size="sm" />
        <DuiSelect v-model="newEntryAttr" :options="attributeOptions" size="sm" />
        <DuiSelect v-model="newEntryRank" :options="profOptions" size="sm" />
        <DuiButton
          variant="primary"
          size="sm"
          data-testid="pf2e-add-entry-confirm"
          @click="createEntry"
        >
          {{ t('pf2e.common.add') }}
        </DuiButton>
      </div>
    </div>

    <!-- Spellcasting Entries -->
    <div v-for="(sc, idx) in derived.spellcasting" :key="sc.entryId" class="pf2e-card">
      <div class="pf2e-card-head">
        <div class="pf2e-row">
          <span>{{ sc.name }}</span>
          <DuiBadge tone="neutral">
            {{ locale === 'ru' ? sc.traditionLabelRu : sc.traditionLabelEn }}
          </DuiBadge>
          <DuiBadge tone="accent">
            {{ t(`pf2e.character.castingTypes.${sc.preparedType}`) }}
          </DuiBadge>
        </div>

        <div class="pf2e-row">
          <button
            v-tooltip="formatBreakdownTooltip(sc.spellAttack, locale)"
            type="button"
            class="pf2e-roll-btn primary"
            @click="
              emit(
                'roll-report',
                sc.spellAttack,
                `${t('pf2e.character.spellAttack')} (${sc.name})`,
                'check',
                $event,
              )
            "
          >
            {{ `${t('pf2e.character.attackShort')} ${formatSigned(sc.spellAttack.totalModifier)}` }}
          </button>
          <DuiBadge v-tooltip="formatBreakdownTooltip(sc.spellDC, locale)" tone="accent">
            {{ `${t('pf2e.common.dc')} ${sc.spellDC.dc}` }}
          </DuiBadge>
          <DuiButton
            v-if="ctx.editable && spellEntries[idx] && isPreparedEntry(spellEntries[idx]!)"
            variant="secondary"
            size="sm"
            data-testid="pf2e-prepare-spells-toggle"
            @click="expandedPrepare[sc.entryId] = !expandedPrepare[sc.entryId]"
          >
            {{ t('pf2e.character.prepareSpells') }}
          </DuiButton>
          <DuiIconButton
            v-if="ctx.editable && spellEntries[idx]"
            icon="refresh-cw"
            size="sm"
            :label="t('pf2e.character.restoreAllSlots')"
            data-testid="pf2e-restore-slots-btn"
            @click="restoreAllSlots(spellEntries[idx]!)"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="search"
            size="sm"
            :label="t('pf2e.character.compendiumSpells')"
            @click="
              ctx.openCompendium({
                tab: 'spells',
                filters: { traditions: [sc.tradition] },
              })
            "
          />
          <DuiIconButton
            v-if="ctx.editable && spellEntries[idx]"
            icon="pencil"
            size="sm"
            :label="t('pf2e.npc.edit')"
            @click="ctx.openItemSheet(spellEntries[idx]!)"
          />
          <DuiIconButton
            v-if="ctx.editable && spellEntries[idx]"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.common.delete')"
            @click="ctx.deleteEmbeddedItem(spellEntries[idx]!.id)"
          />
        </div>
      </div>

      <!-- Spell Slots Bar -->
      <div v-if="spellEntries[idx]" class="pf2e-row">
        <div
          v-for="rankKey in sortedSlotKeys(spellEntries[idx]!)"
          :key="rankKey"
          class="pf2e-cond-chip"
        >
          <strong>{{ `${t('pf2e.character.rankShort')} ${rankKey}:` }}</strong>
          <span>{{ `${slotsOf(spellEntries[idx]!)[rankKey]!.value}/${slotsOf(spellEntries[idx]!)[rankKey]!.max}` }}</span>
          <template v-if="ctx.editable">
            <button
              type="button"
              class="pf2e-cond-btn"
              @click="adjustSlot(spellEntries[idx]!, rankKey, -1)"
            >
              -
            </button>
            <button
              type="button"
              class="pf2e-cond-btn"
              @click="adjustSlot(spellEntries[idx]!, rankKey, 1)"
            >
              +
            </button>
            <input
              type="number"
              class="pf2e-mini-num pcs-slot-max"
              :value="slotsOf(spellEntries[idx]!)[rankKey]!.max"
              min="0"
              max="12"
              :aria-label="t('pf2e.character.max')"
              @change="
                adjustSlotMax(
                  spellEntries[idx]!,
                  rankKey,
                  Number(($event.target as HTMLInputElement).value) || 0,
                )
              "
            />
          </template>
        </div>
        <DuiButton
          v-if="ctx.editable"
          variant="ghost"
          icon="plus"
          size="sm"
          @click="addNextRankSlot(spellEntries[idx]!)"
        >
          {{ t('pf2e.character.addSlotRank') }}
        </DuiButton>
      </div>

      <!-- Prepared Slots Assignment Panel -->
      <div
        v-if="
          spellEntries[idx] &&
          isPreparedEntry(spellEntries[idx]!) &&
          expandedPrepare[sc.entryId]
        "
        class="pcs-prepared-panel"
        data-testid="pf2e-prepared-panel"
      >
        <div
          v-for="rankKey in sortedSlotKeys(spellEntries[idx]!)"
          :key="`prep-${rankKey}`"
          class="pcs-prep-group"
        >
          <strong class="pf2e-muted">{{ `${t('pf2e.character.rankShort')} ${rankKey}` }}</strong>
          <div
            v-for="(assignedId, sIdx) in preparedSlotIds(spellEntries[idx]!, rankKey)"
            :key="`ps-${rankKey}-${sIdx}`"
            class="pcs-prep-row"
            :class="{ expended: preparedSlotExpended(spellEntries[idx]!, rankKey, sIdx) }"
          >
            <DuiCheckbox
              :model-value="preparedSlotExpended(spellEntries[idx]!, rankKey, sIdx)"
              :disabled="!ctx.editable"
              :label="t('pf2e.character.expendedShort')"
              @update:model-value="
                togglePreparedExpended(spellEntries[idx]!, rankKey, sIdx, $event)
              "
            />
            <DuiSelect
              :model-value="assignedId"
              :options="eligiblePreparedOptions(Number(rankKey), spellEntries[idx]!, idx)"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                assignPreparedSpell(spellEntries[idx]!, rankKey, sIdx, $event)
              "
            />
            <button
              v-if="assignedId && !preparedSlotExpended(spellEntries[idx]!, rankKey, sIdx)"
              type="button"
              class="pf2e-roll-btn primary"
              @click="castPreparedSlot(spellEntries[idx]!, idx, rankKey, sIdx, $event)"
            >
              {{ t('pf2e.character.cast') }}
            </button>
          </div>
        </div>
      </div>

      <!-- Spells List belonging to this entry -->
      <div
        v-for="sp in spellsForEntry(spellEntries[idx]!, idx)"
        :key="sp.id"
        class="pf2e-list-item pcs-spell-row"
        data-testid="pf2e-spell-row"
        draggable="true"
        @dragstart="emit('drag-item', $event, sp, 'spell')"
      >
        <div class="pf2e-list-main">
          <img
            :src="resolvePf2eIcon(sp.img, 'spell')"
            :alt="sp.name"
            class="pf2e-entity-icon"
            loading="lazy"
          />
          <DuiBadge :tone="sp.system?.['isCantrip'] ? 'neutral' : 'accent'">
            {{
              sp.system?.['isCantrip']
                ? `${t('pf2e.common.cantrip')} ${t('pf2e.character.rankLetter')}${autoHeightenRank}`
                : sp.system?.['isFocus']
                  ? `${t('pf2e.item.focus')} ${t('pf2e.character.rankLetter')}${autoHeightenRank}`
                  : `${t('pf2e.character.rankLetter')}${Number(sp.system?.['rank'] ?? 1)}`
            }}
          </DuiBadge>
          <div class="pcs-spell-info">
            <div class="pf2e-row">
              <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(sp)">
                {{ sp.name }}
              </button>
              <span class="pf2e-muted">
                {{ formatActionCost(String(sp.system?.['time'] ?? '2'), locale) }}
              </span>
              <span v-if="sp.system?.['defenseSave']" class="pf2e-muted">
                {{ getSaveLabel(sp.system['defenseSave'] as SaveType, locale) }}
              </span>
              <DuiBadge v-if="heightenedPreview(sp).damageFormula" tone="danger">
                {{ heightenedPreview(sp).damageFormula }}
              </DuiBadge>
            </div>
            <div v-if="traitsOf(sp).length > 0" class="pf2e-traits">
              <span v-for="tr in traitsOf(sp).slice(0, 5)" :key="tr" class="pf2e-trait">
                {{ formatTraitLabel(tr, locale) }}
              </span>
            </div>
          </div>
        </div>

        <div class="pf2e-row">
          <!-- Signature toggle for spontaneous entries -->
          <button
            v-if="
              ctx.editable &&
              !sp.system?.['isCantrip'] &&
              !sp.system?.['isFocus'] &&
              spellEntries[idx] &&
              isSpontaneousEntry(spellEntries[idx]!)
            "
            type="button"
            class="pcs-sig-btn"
            :class="{ active: Boolean(sp.system?.['signature']) }"
            data-testid="pf2e-signature-toggle"
            @click="toggleSignature(sp)"
          >
            {{ t('pf2e.character.signatureShort') }}
          </button>

          <!-- Heighten Rank selector -->
          <DuiSelect
            v-if="!sp.system?.['isCantrip'] && !sp.system?.['isFocus']"
            :model-value="castRankOf(sp)"
            :options="heightenOptionsFor(sp)"
            size="sm"
            data-testid="pf2e-spell-heighten-select"
            @update:model-value="heightenSelection[sp.id] = $event"
          />

          <button
            type="button"
            class="pf2e-roll-btn primary"
            data-testid="pf2e-cast-spell-btn"
            @click="emit('cast-spell', sp, idx, castRankOf(sp), $event)"
          >
            {{ t('pf2e.character.cast') }}
          </button>

          <DuiIconButton
            v-if="ctx.placeTemplate && templateOfSpell(sp)"
            icon="target"
            size="sm"
            :label="t('pf2e.character.placeTemplate')"
            data-testid="pf2e-spell-template-btn"
            @click="placeSpellTemplate(sp)"
          />
          <DuiIconButton
            icon="message-square"
            size="sm"
            :label="t('pf2e.common.toChat')"
            @click="emit('post-item', sp, 'spell')"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.common.delete')"
            @click="ctx.deleteEmbeddedItem(sp.id)"
          />
        </div>
      </div>
    </div>

    <!-- Fallback when character has spells without any Spellcasting Entry -->
    <div v-if="derived.spellcasting.length === 0" class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.character.spells') }}</div>
      <p v-if="spellItems.length === 0" class="pf2e-muted">
        {{ t('pf2e.character.noSpellsYet') }}
      </p>
      <div
        v-for="sp in spellItems"
        :key="sp.id"
        class="pf2e-list-item"
        data-testid="pf2e-spell-row"
        draggable="true"
        @dragstart="emit('drag-item', $event, sp, 'spell')"
      >
        <div class="pf2e-list-main">
          <img
            :src="resolvePf2eIcon(sp.img, 'spell')"
            :alt="sp.name"
            class="pf2e-entity-icon"
            loading="lazy"
          />
          <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(sp)">
            {{ sp.name }}
          </button>
        </div>
        <div class="pf2e-row">
          <button
            type="button"
            class="pf2e-roll-btn primary"
            data-testid="pf2e-cast-spell-btn"
            @click="emit('cast-spell', sp, 0, castRankOf(sp), $event)"
          >
            {{ t('pf2e.character.cast') }}
          </button>
          <DuiIconButton
            icon="message-square"
            size="sm"
            :label="t('pf2e.common.toChat')"
            @click="emit('post-item', sp, 'spell')"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.common.delete')"
            @click="ctx.deleteEmbeddedItem(sp.id)"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pcs-add-entry {
  display: grid;
  grid-template-columns: 1.4fr repeat(4, 1fr) auto;
  gap: 6px;
  align-items: center;
  padding-top: 6px;
  border-top: 1px dashed var(--dui-divider);
}

.pcs-slot-max {
  width: 38px;
  font-size: 0.72rem;
  padding: 1px 3px;
}

.pcs-prepared-panel {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px dashed var(--dui-border-brass);
  background: var(--dui-sunken);
}

.pcs-prep-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pcs-prep-row {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 8px;
}

.pcs-prep-row.expended {
  opacity: 0.6;
}

.pcs-spell-row {
  flex-wrap: wrap;
}

.pcs-spell-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.pcs-sig-btn {
  padding: 2px 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-raised);
  color: var(--dui-text-muted);
  font-size: 0.7rem;
  font-weight: 700;
  cursor: pointer;
}

.pcs-sig-btn.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}
</style>
