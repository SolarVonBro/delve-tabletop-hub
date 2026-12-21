<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  USER_ROLES,
  heraldicPortraitDataUrl,
  type ActorDocument,
  type ItemDocument,
} from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiEnrichedText,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiProgressBar,
  DuiSelect,
  DuiSwitch,
  DuiTabs,
  DuiTextArea,
  DuiTextField,
  pushToast,
  vTooltip,
  type SelectOption,
  type TabItem,
  useI18n,
} from '@delve/ui';
import {
  ATTRIBUTE_ABBREVIATIONS,
  SAVE_TYPES,
  SKILL_SLUGS,
  SPEED_TYPES,
  type AttributeSlug,
  type ProficiencyRank,
  type SaveType,
  type SkillSlug,
} from '../constants/index.js';
import { CONDITION_CATALOG, type ConditionSlug } from '../conditions/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { restForTheNight } from '../combat/index.js';
import {
  prepareCharacterData,
  type CharacterDerivedData,
  type PreparedWeaponStrike,
} from '../actors/index.js';
import {
  CharacterSystemSchema,
  createPf2eItem,
  type CharacterSystemData,
} from '../schemas/index.js';
import { formatCheckFormula, type RollInspectionReport } from '../rules/modifiers/index.js';
import {
  extractTemplateFromText,
  formatActionCost,
  formatBreakdownTooltip,
  formatSigned,
  getAttributeShort,
  getConditionLabel,
  getConditionOptions,
  getProficiencyShort,
  getSaveLabel,
  reportToSheetModifiers,
} from './pf2eSheetHelpers.js';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const activeTab = ref('actions');
const newCondSlug = ref<ConditionSlug>('frightened');
const newLoreName = ref('');

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const preparedActor = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  if (doc.system?.derived) return doc;
  return prepareCharacterData(doc);
});

const rawSys = computed<CharacterSystemData>(() =>
  CharacterSystemSchema.parse(preparedActor.value?.system ?? {}),
);

const derived = computed<CharacterDerivedData | null>(
  () => (preparedActor.value?.system?.derived as CharacterDerivedData | undefined) ?? null,
);

const tabs = computed<TabItem[]>(() => [
  { id: 'actions', label: t('pf2e.character.actions'), icon: 'swords' },
  { id: 'spells', label: t('pf2e.common.spells'), icon: 'sparkles' },
  { id: 'inventory', label: t('pf2e.character.inventory'), icon: 'backpack' },
  { id: 'feats', label: t('pf2e.common.feats'), icon: 'crown' },
  { id: 'skills', label: t('pf2e.common.skills'), icon: 'compass' },
  { id: 'effects', label: t('pf2e.character.effects'), icon: 'flame' },
  { id: 'biography', label: t('pf2e.character.biography'), icon: 'book-open' },
]);

const ancestryItem = computed(
  () => preparedActor.value?.items.find((i) => i.type === 'ancestry') ?? null,
);
const heritageItem = computed(
  () => preparedActor.value?.items.find((i) => i.type === 'heritage') ?? null,
);
const backgroundItem = computed(
  () => preparedActor.value?.items.find((i) => i.type === 'background') ?? null,
);
const classItem = computed(
  () => preparedActor.value?.items.find((i) => i.type === 'class') ?? null,
);

const actionItems = computed(() =>
  (preparedActor.value?.items ?? []).filter((i) => i.type === 'action'),
);
const spellEntries = computed(() =>
  (preparedActor.value?.items ?? []).filter((i) => i.type === 'spellcastingEntry'),
);
const spellItems = computed(() =>
  (preparedActor.value?.items ?? []).filter((i) => i.type === 'spell'),
);
const physicalItems = computed(() =>
  (preparedActor.value?.items ?? []).filter((i) =>
    ['weapon', 'armor', 'shield', 'equipment', 'consumable', 'backpack', 'treasure'].includes(
      i.type,
    ),
  ),
);
const featItems = computed(() =>
  (preparedActor.value?.items ?? []).filter((i) =>
    ['feat', 'ancestry', 'heritage', 'background', 'class', 'campaignFeature'].includes(i.type),
  ),
);
const effectItems = computed(() =>
  (preparedActor.value?.items ?? []).filter((i) =>
    ['effect', 'condition', 'affliction'].includes(i.type),
  ),
);

const activeConditions = computed(() => {
  const map = rawSys.value.conditions ?? {};
  return Object.entries(map)
    .filter(([, v]) => v === true || (typeof v === 'number' && v > 0))
    .map(([slug, val]) => ({
      slug,
      value: typeof val === 'number' ? val : null,
      valued: Boolean(CONDITION_CATALOG[slug as ConditionSlug]?.valued),
      label: getConditionLabel(slug, loc.value),
    }));
});

const conditionOptions = computed<SelectOption<ConditionSlug>[]>(() =>
  getConditionOptions(loc.value),
);

const assignedUserId = computed(() => {
  const id = preparedActor.value?.id;
  if (!id) return '';
  return props.ctx.getWorldUsers().find((u) => u.characterId === id)?.id ?? '';
});

const playerOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.character.unassigned') },
  ...props.ctx
    .getWorldUsers()
    .filter((u) => u.role < USER_ROLES.GM)
    .map((u) => ({ value: u.id, label: u.name })),
]);

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable || !preparedActor.value) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function patchDetails(patch: Record<string, unknown>): void {
  patchSystem({ details: { ...rawSys.value.details, ...patch } });
}

function patchAttributes(patch: Record<string, unknown>): void {
  patchSystem({ attributes: { ...rawSys.value.attributes, ...patch } });
}

function setHp(val: number): void {
  const max = derived.value?.maxHp ?? 1;
  patchAttributes({
    hp: { ...rawSys.value.attributes.hp, value: Math.max(0, Math.min(max, val)) },
  });
}

function setTempHp(val: number): void {
  patchAttributes({
    hp: { ...rawSys.value.attributes.hp, temp: Math.max(0, val) },
  });
}

function setHeroPoints(val: number): void {
  if (!props.ctx.editable) return;
  const clamped = Math.max(0, Math.min(3, val));
  patchAttributes({ heroPoints: { ...rawSys.value.attributes.heroPoints, value: clamped } });
}

function setAbility(slug: AttributeSlug, delta: number): void {
  if (!props.ctx.editable) return;
  const next = { ...rawSys.value.abilities, [slug]: rawSys.value.abilities[slug] + delta };
  patchSystem({ abilities: next });
}

function cycleSkillRank(slug: SkillSlug): void {
  if (!props.ctx.editable) return;
  const cur = rawSys.value.proficiencies.skills[slug] ?? 0;
  const nextRank = ((cur + 1) % 5) as ProficiencyRank;
  patchSystem({
    proficiencies: {
      ...rawSys.value.proficiencies,
      skills: { ...rawSys.value.proficiencies.skills, [slug]: nextRank },
    },
  });
}

function cycleSaveRank(save: SaveType): void {
  if (!props.ctx.editable) return;
  const cur = rawSys.value.proficiencies.saves[save] ?? 0;
  const nextRank = ((cur + 1) % 5) as ProficiencyRank;
  patchSystem({
    proficiencies: {
      ...rawSys.value.proficiencies,
      saves: { ...rawSys.value.proficiencies.saves, [save]: nextRank },
    },
  });
}

function addCondition(): void {
  if (!props.ctx.editable) return;
  const spec = CONDITION_CATALOG[newCondSlug.value];
  const next = { ...rawSys.value.conditions };
  if (spec?.valued) {
    const prev =
      typeof next[newCondSlug.value] === 'number' ? (next[newCondSlug.value] as number) : 0;
    next[newCondSlug.value] = Math.min(spec.maxValue ?? 4, prev + 1);
  } else {
    next[newCondSlug.value] = true;
  }
  patchSystem({ conditions: next });
}

function stepCondition(slug: string, delta: number): void {
  if (!props.ctx.editable) return;
  const next = { ...rawSys.value.conditions };
  const cur = next[slug];
  if (typeof cur === 'number') {
    const nv = cur + delta;
    if (nv <= 0) delete next[slug];
    else next[slug] = nv;
  } else if (delta < 0) {
    delete next[slug];
  }
  patchSystem({ conditions: next });
}

function removeCondition(slug: string): void {
  if (!props.ctx.editable) return;
  const next = { ...rawSys.value.conditions };
  delete next[slug];
  patchSystem({ conditions: next });
}

function toggleRollOption(key: string, val: boolean): void {
  if (!props.ctx.editable) return;
  patchSystem({ rollOptionToggles: { ...rawSys.value.rollOptionToggles, [key]: val } });
}

function toggleRaiseShield(): void {
  if (!props.ctx.editable || !derived.value?.shield) return;
  const shield = preparedActor.value?.items.find((i) => i.id === derived.value?.shield?.itemId);
  if (!shield) return;
  props.ctx.updateEmbeddedItem(shield.id, {
    system: { ...shield.system, raised: !derived.value.shield.raised },
  });
}

function handleRest(): void {
  if (!props.ctx.editable || !preparedActor.value) return;
  const outcome = restForTheNight(preparedActor.value);
  const cleanSys = { ...(outcome.updatedActor.system ?? {}) };
  delete cleanSys['derived'];
  props.ctx.updateDocument({
    items: outcome.updatedActor.items,
    system: cleanSys,
  });
  pushToast({
    tone: 'success',
    title: t('pf2e.character.restDone', { hpRestored: outcome.hpRestored }),
  });
}

function setCoin(denom: 'pp' | 'gp' | 'sp' | 'cp', val: number | null): void {
  if (!props.ctx.editable || val === null) return;
  patchSystem({ coins: { ...rawSys.value.coins, [denom]: Math.max(0, val) } });
}

function cycleCarryType(item: ItemDocument): void {
  if (!props.ctx.editable) return;
  const cur = String(item.system?.['carryType'] ?? 'worn');
  const next = cur === 'worn' ? 'held' : cur === 'held' ? 'stowed' : 'worn';
  props.ctx.updateEmbeddedItem(item.id, {
    system: { ...item.system, carryType: next },
  });
}

function toggleInvested(item: ItemDocument): void {
  if (!props.ctx.editable) return;
  props.ctx.updateEmbeddedItem(item.id, {
    system: { ...item.system, invested: !item.system?.['invested'] },
  });
}

function addLoreSkill(): void {
  if (!props.ctx.editable || !newLoreName.value.trim()) return;
  const lore = createPf2eItem('lore', newLoreName.value.trim(), { proficient: 1 });
  props.ctx.addEmbeddedItem(lore);
  newLoreName.value = '';
}

function addSpellcastingEntry(): void {
  if (!props.ctx.editable) return;
  const entry = createPf2eItem('spellcastingEntry', t('pf2e.character.arcaneSpellcasting'), {
    tradition: 'arcane',
    preparedType: 'prepared',
    slots: {
      '1': { value: 2, max: 2, preparedIds: [] },
      '2': { value: 1, max: 1, preparedIds: [] },
    },
  });
  props.ctx.addEmbeddedItem(entry);
}

function rollReport(
  report: RollInspectionReport,
  label: string,
  kind: 'check' | 'save' | 'skill' = 'check',
  ev?: MouseEvent,
): void {
  if (!preparedActor.value) return;
  props.ctx.roll({
    label,
    formula: report.formula,
    kind,
    modifiers: reportToSheetModifiers(report, loc.value),
    skipDialog: ev?.shiftKey,
    speakerAlias: preparedActor.value.name,
  });
}

function rollStrikeAttack(
  strike: PreparedWeaponStrike,
  mapIndex: 0 | 1 | 2,
  ev?: MouseEvent,
): void {
  if (!preparedActor.value) return;
  const mapPenalty = strike.map[mapIndex];
  const total = strike.attackModifier + mapPenalty;
  const mods = reportToSheetModifiers(strike.inspector, loc.value);
  if (mapPenalty !== 0) {
    mods.push({
      slug: 'map',
      label: t('pf2e.character.mapLabel', { n: mapIndex + 1 }),
      type: 'untyped',
      modifier: mapPenalty,
      enabled: true,
      suppressed: false,
    });
  }
  const suffix = mapIndex === 0 ? '' : ` (MAP ${mapPenalty})`;
  const weapon = preparedActor.value.items.find((it) => it.id === strike.itemId);
  props.ctx.roll({
    label: `${strike.name}${suffix}`,
    formula: formatCheckFormula(total),
    kind: 'attack',
    modifiers: mods,
    traits: [...strike.traits],
    damageFormula: strike.damage.formula,
    damageType: strike.damage.damageType,
    img: resolvePf2eIcon(weapon?.img, 'weapon'),
    actionCost: '1',
    skipDialog: ev?.shiftKey,
    speakerAlias: preparedActor.value.name,
  });
}

function postStrikeToChat(strike: PreparedWeaponStrike): void {
  if (!preparedActor.value) return;
  const weapon = preparedActor.value.items.find((it) => it.id === strike.itemId);
  const desc =
    typeof weapon?.system?.['description'] === 'string' ? weapon.system['description'] : '';
  props.ctx.postChatCard({
    title: strike.name,
    subtitle: `${formatSigned(strike.attackModifier)} · ${strike.damage.formula} ${strike.damage.damageType}`,
    traits: [...strike.traits],
    content: desc || `${strike.name}: ${strike.damage.formula} ${strike.damage.damageType}`,
    damageFormula: strike.damage.formula,
    damageType: strike.damage.damageType,
    img: resolvePf2eIcon(weapon?.img, 'weapon'),
    actionCost: '1',
    speakerAlias: preparedActor.value.name,
  });
}

function postItemToChat(item: ItemDocument, category?: string): void {
  if (!preparedActor.value) return;
  const desc = typeof item.system?.['description'] === 'string' ? item.system['description'] : '';
  const traits = Array.isArray((item.system?.['traits'] as { value?: string[] } | undefined)?.value)
    ? (item.system?.['traits'] as { value: string[] }).value
    : [];
  const dmg =
    typeof item.system?.['damageFormula'] === 'string' && item.system['damageFormula']
      ? item.system['damageFormula']
      : undefined;
  const dmgType =
    typeof item.system?.['damageType'] === 'string' && item.system['damageType']
      ? item.system['damageType']
      : undefined;
  const actionCost =
    (item.system?.['time'] as string | number | undefined) ??
    (item.system?.['actionType'] as string | number | undefined) ??
    null;
  props.ctx.postChatCard({
    title: item.name,
    subtitle: `${item.type} · ${t('pf2e.common.lv')} ${Number(item.system?.['level'] ?? 1)}`,
    traits,
    content: desc || item.name,
    damageFormula: dmg,
    damageType: dmgType,
    img: resolvePf2eIcon(item.img, category ?? item.type),
    actionCost,
    template: extractTemplateFromText(desc),
    speakerAlias: preparedActor.value.name,
  });
}

function rollStrikeDamage(strike: PreparedWeaponStrike, critical: boolean): void {
  if (!preparedActor.value) return;
  const formula = critical ? `(${strike.damage.formula}) * 2` : strike.damage.formula;
  const weapon = preparedActor.value.items.find((it) => it.id === strike.itemId);
  props.ctx.roll({
    label: `${strike.name} — ${critical ? t('pf2e.character.criticalDamage') : t('pf2e.common.damage')} (${strike.damage.damageType})`,
    formula,
    kind: 'damage',
    traits: [...strike.traits],
    damageType: strike.damage.damageType,
    img: resolvePf2eIcon(weapon?.img, 'weapon'),
    speakerAlias: preparedActor.value.name,
  });
}

function castSpell(spell: ItemDocument, entryIdx: number, ev?: MouseEvent): void {
  if (!preparedActor.value) return;
  const rank = Number(spell.system?.['rank'] ?? 1);
  const dmg = String(spell.system?.['damageFormula'] ?? '');
  const defense = spell.system?.['defenseSave'] as SaveType | null | undefined;
  const sc = derived.value?.spellcasting[entryIdx];
  const traits = Array.isArray(
    (spell.system?.['traits'] as { value?: string[] } | undefined)?.value,
  )
    ? (spell.system?.['traits'] as { value: string[] }).value
    : [];

  // Decrement slot when non-cantrip & non-focus
  const entryItem = spellEntries.value[entryIdx];
  if (
    props.ctx.editable &&
    entryItem &&
    !spell.system?.['isCantrip'] &&
    !spell.system?.['isFocus']
  ) {
    const slots = {
      ...((entryItem.system?.['slots'] as
        Record<string, { value: number; max: number }> | undefined) ?? {}),
    };
    const key = String(rank);
    if (slots[key] && slots[key]!.value > 0) {
      slots[key] = { ...slots[key]!, value: slots[key]!.value - 1 };
      props.ctx.updateEmbeddedItem(entryItem.id, {
        system: { ...entryItem.system, slots },
      });
    }
  }

  const desc = typeof spell.system?.['description'] === 'string' ? spell.system['description'] : '';
  const damageType =
    typeof spell.system?.['damageType'] === 'string' && spell.system['damageType']
      ? spell.system['damageType']
      : undefined;
  const actionCost = (spell.system?.['time'] as string | number | undefined) ?? '2';
  const spellImg = resolvePf2eIcon(spell.img, 'spell');
  const template = extractTemplateFromText(desc);

  // Only spells with the `attack` trait roll a spell attack; the rest post a card (save DC, damage).
  if (sc && !defense && traits.includes('attack')) {
    props.ctx.roll({
      label: `${spell.name} (${t('pf2e.character.rank')} ${rank})`,
      formula: sc.spellAttack.formula,
      kind: 'spell',
      modifiers: reportToSheetModifiers(sc.spellAttack, loc.value),
      traits,
      damageFormula: dmg || undefined,
      damageType,
      img: spellImg,
      actionCost,
      skipDialog: ev?.shiftKey,
      content: desc || undefined,
      speakerAlias: preparedActor.value.name,
    });
  } else {
    props.ctx.postChatCard({
      title: `${spell.name} (${t('pf2e.character.rank')} ${rank})`,
      subtitle:
        sc && defense
          ? `${getSaveLabel(defense, loc.value)} · ${t('pf2e.common.dc')} ${sc.spellDC.totalModifier}`
          : sc
            ? `${t('pf2e.character.spellDc')} ${sc.spellDC.totalModifier}`
            : undefined,
      traits,
      content: desc || spell.name,
      damageFormula: dmg || undefined,
      damageType,
      img: spellImg,
      actionCost,
      template,
      speakerAlias: preparedActor.value.name,
    });
  }
}

function adjustSpellSlot(entry: ItemDocument, rankKey: string, delta: number): void {
  if (!props.ctx.editable) return;
  const slots = {
    ...((entry.system?.['slots'] as Record<string, { value: number; max: number }> | undefined) ??
      {}),
  };
  const cur = slots[rankKey] ?? { value: 0, max: 1 };
  slots[rankKey] = {
    ...cur,
    value: Math.max(0, Math.min(cur.max, cur.value + delta)),
  };
  props.ctx.updateEmbeddedItem(entry.id, { system: { ...entry.system, slots } });
}

function refocusPool(): void {
  if (!props.ctx.editable) return;
  const fp = rawSys.value.attributes.focusPoints;
  if (fp.max <= 0) return;
  patchAttributes({ focusPoints: { ...fp, value: Math.min(fp.max, fp.value + 1) } });
}

function itemIconFor(item: ItemDocument | null | undefined, fallback: string): string {
  return resolvePf2eIcon(item?.img, item?.type ?? fallback);
}

function strikeIconFor(strike: PreparedWeaponStrike): string {
  const item = preparedActor.value?.items.find((i) => i.id === strike.itemId);
  return resolvePf2eIcon(item?.img, 'weapon');
}

function writeSheetDrag(ev: DragEvent, payload: Record<string, unknown>): void {
  if (!ev.dataTransfer) return;
  const json = JSON.stringify(payload);
  ev.dataTransfer.setData('application/x-delve-drag', json);
  ev.dataTransfer.setData('text/plain', json);
  ev.dataTransfer.effectAllowed = 'copy';
}

function onDragStrike(ev: DragEvent, strike: PreparedWeaponStrike): void {
  if (!preparedActor.value) return;
  writeSheetDrag(ev, {
    kind: 'SystemAction',
    id: `pf2e-strike-${strike.itemId}`,
    name: strike.name,
    img: strikeIconFor(strike),
    actorId: preparedActor.value.id,
    itemId: strike.itemId,
    actionKind: 'strike',
    formula: formatCheckFormula(strike.attackModifier),
    damageFormula: strike.damage.formula,
    subtitle: `${formatSigned(strike.attackModifier)} · ${strike.damage.formula}`,
  });
}

function onDragSheetItem(
  ev: DragEvent,
  item: ItemDocument,
  actionKind: 'spell' | 'item' | 'action',
): void {
  if (!preparedActor.value) return;
  const dmg =
    typeof item.system?.['damageFormula'] === 'string'
      ? (item.system['damageFormula'] as string)
      : undefined;
  writeSheetDrag(ev, {
    kind: 'SystemAction',
    id: `pf2e-${actionKind}-${item.id}`,
    name: item.name,
    img: itemIconFor(item, item.type),
    actorId: preparedActor.value.id,
    itemId: item.id,
    actionKind,
    damageFormula: dmg,
    subtitle: item.type,
  });
}
</script>

<template>
  <div v-if="preparedActor && derived" class="pf2e-sheet">
    <header class="pf2e-header">
      <div class="pf2e-head-top">
        <DuiAvatar
          :src="
            preparedActor.img ||
            heraldicPortraitDataUrl({ seed: preparedActor.id, name: preparedActor.name, size: 128 })
          "
          :name="preparedActor.name"
          size="lg"
        />

        <div class="pf2e-head-main">
          <div class="pf2e-name-row">
            <DuiTextField
              v-if="ctx.editable"
              :model-value="preparedActor.name"
              size="sm"
              @update:model-value="ctx.updateDocument({ name: $event })"
            />
            <h2 v-else class="pf2e-name-title">{{ preparedActor.name }}</h2>

            <span class="pf2e-level-pill">
              {{ t('pf2e.common.lv') }}
              <input
                v-if="ctx.editable"
                type="number"
                class="pf2e-mini-num"
                :value="derived.level"
                min="1"
                max="20"
                @change="
                  patchDetails({
                    level: Math.max(
                      1,
                      Math.min(20, Number(($event.target as HTMLInputElement).value) || 1),
                    ),
                  })
                "
              />
              <strong v-else>{{ derived.level }}</strong>
            </span>

            <DuiBadge v-if="ancestryItem" tone="neutral">{{ ancestryItem.name }}</DuiBadge>
            <DuiBadge v-if="heritageItem" tone="neutral">{{ heritageItem.name }}</DuiBadge>
            <DuiBadge v-if="backgroundItem" tone="neutral">{{ backgroundItem.name }}</DuiBadge>
            <DuiBadge v-if="classItem" tone="accent">{{ classItem.name }}</DuiBadge>
            <DuiBadge v-if="!ctx.editable" tone="warning">
              {{ t('pf2e.character.readOnly') }}
            </DuiBadge>
          </div>
        </div>

        <div class="pf2e-head-actions">
          <DuiButton
            v-if="ctx.editable && ctx.openCharacterBuilder"
            variant="secondary"
            icon="wand-sparkles"
            size="sm"
            @click="ctx.openCharacterBuilder(preparedActor.id)"
          >
            {{ t('pf2e.character.builder') }}
          </DuiButton>
          <DuiIconButton
            v-if="ctx.editable"
            icon="moon"
            size="sm"
            :label="t('pf2e.character.restForTheNight')"
            @click="handleRest"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="user"
            size="sm"
            :label="t('pf2e.common.prototypeToken')"
            @click="ctx.openPrototypeTokenConfig()"
          />
          <DuiIconButton
            v-if="ctx.isGm && ctx.spawnTokenOnScene"
            icon="user-plus"
            size="sm"
            :label="t('pf2e.character.placeToken')"
            @click="ctx.spawnTokenOnScene()"
          />
          <DuiIconButton
            v-if="ctx.isGm"
            icon="key-round"
            size="sm"
            :label="t('pf2e.common.ownership')"
            @click="ctx.openOwnership()"
          />
        </div>
      </div>

      <!-- Limited View Guard -->
      <template v-if="!ctx.isLimited">
        <div class="pf2e-vitals-bar">
          <!-- HP / Temp HP -->
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.character.hpMaxTemp') }}</span>
            <div class="pf2e-hp-inline">
              <input
                type="number"
                class="pf2e-mini-num"
                :value="derived.currentHp"
                :disabled="!ctx.editable"
                @change="setHp(Number(($event.target as HTMLInputElement).value) || 0)"
              />
              <span>/</span>
              <strong>{{ derived.maxHp }}</strong>
              <input
                type="number"
                class="pf2e-mini-num"
                :value="derived.tempHp"
                :disabled="!ctx.editable"
                :aria-label="t('pf2e.character.tempHp')"
                @change="setTempHp(Number(($event.target as HTMLInputElement).value) || 0)"
              />
            </div>
          </div>

          <!-- Stamina (when Variant Rule enabled) -->
          <div v-if="derived.stamina" class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.character.staminaSp') }}</span>
            <span class="pf2e-stat-val"
              >{{ derived.stamina.value }} / {{ derived.stamina.max }}</span
            >
          </div>

          <!-- AC with Roll Inspector hover tooltip -->
          <div
            v-tooltip="formatBreakdownTooltip(derived.ac, loc)"
            class="pf2e-stat-box"
            :class="{ clickable: Boolean(derived.shield && ctx.editable) }"
            @click="derived.shield && toggleRaiseShield()"
          >
            <span class="pf2e-stat-label">{{ t('pf2e.common.ac') }}</span>
            <span class="pf2e-stat-val accent">{{ derived.ac.dc }}</span>
            <span v-if="derived.shield" class="pf2e-stat-sub">
              {{
                derived.shield.raised
                  ? t('pf2e.character.shieldUp')
                  : t('pf2e.character.shieldDown')
              }}
            </span>
          </div>

          <!-- 3 Saves -->
          <button
            v-for="save in SAVE_TYPES"
            :key="save"
            v-tooltip="formatBreakdownTooltip(derived.saves[save], loc)"
            type="button"
            class="pf2e-stat-box clickable"
            @click="rollReport(derived.saves[save], getSaveLabel(save, loc), 'save', $event)"
          >
            <span class="pf2e-stat-label">{{ getSaveLabel(save, loc) }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.saves[save].totalModifier) }}</span>
            <span class="pf2e-stat-sub">
              {{ getProficiencyShort(rawSys.proficiencies.saves[save], loc) }}
            </span>
          </button>

          <!-- Perception -->
          <button
            v-tooltip="formatBreakdownTooltip(derived.perception, loc)"
            type="button"
            class="pf2e-stat-box clickable"
            @click="rollReport(derived.perception, t('pf2e.common.perception'), 'check', $event)"
          >
            <span class="pf2e-stat-label">{{ t('pf2e.common.perception') }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.perception.totalModifier) }}</span>
            <span class="pf2e-stat-sub">{{ t('pf2e.common.dc') }} {{ derived.perception.dc }}</span>
          </button>

          <!-- Class DC -->
          <div v-tooltip="formatBreakdownTooltip(derived.classDC, loc)" class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.character.classDc') }}</span>
            <span class="pf2e-stat-val">{{ derived.classDC.dc }}</span>
          </div>

          <!-- Hero Points -->
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.character.heroPoints') }}</span>
            <div class="pf2e-pips">
              <button
                v-for="n in 3"
                :key="n"
                type="button"
                class="pf2e-pip"
                :class="{ filled: rawSys.attributes.heroPoints.value >= n }"
                :aria-label="`${t('pf2e.character.heroPoints')}: ${n}`"
                @click="setHeroPoints(rawSys.attributes.heroPoints.value === n ? n - 1 : n)"
              />
            </div>
          </div>

          <!-- GM Player Assignment -->
          <div v-if="ctx.isGm" class="pf2e-stat-box">
            <DuiSelect
              :model-value="assignedUserId"
              :options="playerOptions"
              :label="t('pf2e.character.player')"
              size="sm"
              @update:model-value="ctx.assignCharacterToUser($event || null)"
            />
          </div>
        </div>

        <!-- Conditions bar -->
        <div class="pf2e-conditions-row">
          <span v-for="cond in activeConditions" :key="cond.slug" class="pf2e-cond-chip">
            <strong
              >{{ cond.label
              }}<template v-if="cond.value !== null"> {{ cond.value }}</template></strong
            >
            <template v-if="ctx.editable">
              <button
                v-if="cond.valued"
                type="button"
                class="pf2e-cond-btn"
                @click="stepCondition(cond.slug, -1)"
              >
                -
              </button>
              <button
                v-if="cond.valued"
                type="button"
                class="pf2e-cond-btn"
                @click="stepCondition(cond.slug, 1)"
              >
                +
              </button>
              <button type="button" class="pf2e-cond-btn" @click="removeCondition(cond.slug)">
                ×
              </button>
            </template>
          </span>

          <template v-if="ctx.editable">
            <DuiSelect v-model="newCondSlug" :options="conditionOptions" size="sm" />
            <DuiButton variant="secondary" icon="plus" size="sm" @click="addCondition">
              {{ t('pf2e.character.condition') }}
            </DuiButton>
          </template>
        </div>
      </template>
    </header>

    <div v-if="ctx.isLimited" class="pf2e-limited">
      <DuiIcon name="eye-off" :size="24" />
      <strong>{{ t('pf2e.character.limitedAccess') }}</strong>
      <p>{{ t('pf2e.character.limitedNotice') }}</p>
    </div>

    <div v-else class="pf2e-body">
      <DuiTabs v-model="activeTab" :tabs="tabs" :label="preparedActor.name">
        <!-- 1. ACTIONS TAB -->
        <div v-if="activeTab === 'actions'" class="pf2e-scroll">
          <div class="pf2e-card">
            <div class="pf2e-card-head">
              <span>{{ t('pf2e.common.strikes') }}</span>
              <DuiButton
                v-if="ctx.editable"
                variant="secondary"
                icon="library"
                size="sm"
                @click="
                  ctx.openCompendium({
                    tab: 'equipment',
                    category: 'weapon',
                    filters: { maxLevel: derived.level },
                  })
                "
              >
                {{ t('pf2e.character.addWeapon') }}
              </DuiButton>
            </div>

            <div
              v-for="strike in derived.strikes"
              :key="strike.itemId"
              class="pf2e-strike-row"
              data-testid="pf2e-strike-row"
              draggable="true"
              @dragstart="onDragStrike($event, strike)"
            >
              <div class="pf2e-row">
                <img
                  :src="strikeIconFor(strike)"
                  :alt="strike.name"
                  class="pf2e-entity-icon"
                  loading="lazy"
                />
                <div class="pf2e-strike-info">
                  <strong>{{ strike.name }}</strong>
                  <div class="pf2e-traits">
                    <span v-for="tr in strike.traits" :key="tr" class="pf2e-trait">{{ tr }}</span>
                    <span class="pf2e-muted"
                      >{{ strike.damage.formula }} {{ strike.damage.damageType }}</span
                    >
                  </div>
                </div>
              </div>

              <div class="pf2e-strike-btns">
                <button
                  v-tooltip="formatBreakdownTooltip(strike.inspector, loc)"
                  type="button"
                  class="pf2e-roll-btn primary"
                  data-testid="pf2e-strike-roll-1"
                  @click="rollStrikeAttack(strike, 0, $event)"
                >
                  {{ t('pf2e.common.strike') }} {{ formatSigned(strike.attackModifier) }}
                </button>
                <button
                  type="button"
                  class="pf2e-roll-btn"
                  @click="rollStrikeAttack(strike, 1, $event)"
                >
                  {{ formatSigned(strike.attackModifier + strike.map[1]) }}
                </button>
                <button
                  type="button"
                  class="pf2e-roll-btn"
                  @click="rollStrikeAttack(strike, 2, $event)"
                >
                  {{ formatSigned(strike.attackModifier + strike.map[2]) }}
                </button>
                <button
                  type="button"
                  class="pf2e-roll-btn"
                  @click="rollStrikeDamage(strike, false)"
                >
                  {{ t('pf2e.common.damage') }}
                </button>
                <button type="button" class="pf2e-roll-btn" @click="rollStrikeDamage(strike, true)">
                  {{ t('pf2e.common.crit') }}
                </button>
                <DuiIconButton
                  icon="message-square"
                  size="sm"
                  :label="t('pf2e.common.toChat')"
                  @click="postStrikeToChat(strike)"
                />
              </div>
            </div>
          </div>

          <div class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.character.rollOptionToggles') }}</div>
            <div class="pf2e-row">
              <DuiSwitch
                :model-value="Boolean(rawSys.rollOptionToggles['target:condition:off-guard'])"
                :label="t('pf2e.character.targetOffGuard')"
                :disabled="!ctx.editable"
                @update:model-value="toggleRollOption('target:condition:off-guard', $event)"
              />
              <DuiSwitch
                :model-value="Boolean(rawSys.rollOptionToggles['self:cover:standard'])"
                :label="t('pf2e.character.standardCover')"
                :disabled="!ctx.editable"
                @update:model-value="toggleRollOption('self:cover:standard', $event)"
              />
            </div>
          </div>

          <div class="pf2e-card">
            <div class="pf2e-card-head">
              <span>{{ t('pf2e.character.actionsReactionsFree') }}</span>
            </div>
            <p v-if="actionItems.length === 0" class="pf2e-muted">
              {{ t('pf2e.character.noCustomActionsYet') }}
            </p>
            <div
              v-for="act in actionItems"
              :key="act.id"
              class="pf2e-list-item"
              draggable="true"
              @dragstart="onDragSheetItem($event, act, 'action')"
            >
              <div class="pf2e-list-main">
                <img
                  :src="itemIconFor(act, 'action')"
                  :alt="act.name"
                  class="pf2e-entity-icon"
                  loading="lazy"
                />
                <DuiBadge tone="accent">
                  {{ formatActionCost(String(act.system?.['actionType'] ?? '1'), loc) }}
                </DuiBadge>
                <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(act)">
                  {{ act.name }}
                </button>
              </div>
              <div class="pf2e-row">
                <DuiIconButton
                  icon="message-square"
                  size="sm"
                  :label="t('pf2e.common.toChat')"
                  @click="postItemToChat(act, 'action')"
                />
                <DuiIconButton
                  v-if="ctx.editable"
                  icon="trash-2"
                  size="sm"
                  :label="t('pf2e.common.delete')"
                  @click="ctx.deleteEmbeddedItem(act.id)"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- 2. SPELLS TAB -->
        <div v-else-if="activeTab === 'spells'" class="pf2e-scroll">
          <div class="pf2e-row-between">
            <div class="pf2e-row">
              <strong>{{ t('pf2e.character.focusPoints') }}</strong>
              <span
                >{{ rawSys.attributes.focusPoints.value }} /
                {{ rawSys.attributes.focusPoints.max }}</span
              >
              <DuiButton
                v-if="ctx.editable && rawSys.attributes.focusPoints.max > 0"
                variant="secondary"
                icon="refresh-cw"
                size="sm"
                @click="refocusPool"
              >
                {{ t('pf2e.character.refocus') }}
              </DuiButton>
            </div>
            <div class="pf2e-row">
              <DuiButton
                v-if="ctx.editable"
                variant="secondary"
                icon="plus"
                size="sm"
                @click="addSpellcastingEntry"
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

          <div v-for="(entryItem, idx) in spellEntries" :key="entryItem.id" class="pf2e-card">
            <div class="pf2e-card-head">
              <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(entryItem)">
                {{ entryItem.name }} ({{ String(entryItem.system?.['tradition'] ?? '') }} ·
                {{ String(entryItem.system?.['preparedType'] ?? '') }})
              </button>
              <div v-if="derived.spellcasting[idx]" class="pf2e-row">
                <button
                  v-tooltip="formatBreakdownTooltip(derived.spellcasting[idx]!.spellAttack, loc)"
                  type="button"
                  class="pf2e-roll-btn primary"
                  @click="
                    rollReport(
                      derived.spellcasting[idx]!.spellAttack,
                      `${entryItem.name} — ${t('pf2e.character.spellAttack')}`,
                      'check',
                      $event,
                    )
                  "
                >
                  {{ t('pf2e.character.attackShort') }}
                  {{ formatSigned(derived.spellcasting[idx]!.spellAttack.totalModifier) }}
                </button>
                <DuiBadge tone="accent">
                  {{ t('pf2e.common.dc') }} {{ derived.spellcasting[idx]!.spellDC.totalModifier }}
                </DuiBadge>
              </div>
            </div>

            <!-- Slot counters -->
            <div
              v-if="
                entryItem.system?.['slots'] &&
                Object.keys(entryItem.system['slots'] as Record<string, unknown>).length > 0
              "
              class="pf2e-row"
            >
              <div
                v-for="(slot, rankKey) in entryItem.system['slots'] as Record<
                  string,
                  { value: number; max: number }
                >"
                :key="rankKey"
                class="pf2e-cond-chip"
              >
                <span>{{ t('pf2e.character.rankShort') }} {{ rankKey }}:</span>
                <strong>{{ slot.value }}/{{ slot.max }}</strong>
                <template v-if="ctx.editable">
                  <button
                    type="button"
                    class="pf2e-cond-btn"
                    @click="adjustSpellSlot(entryItem, String(rankKey), -1)"
                  >
                    -
                  </button>
                  <button
                    type="button"
                    class="pf2e-cond-btn"
                    @click="adjustSpellSlot(entryItem, String(rankKey), 1)"
                  >
                    +
                  </button>
                </template>
              </div>
            </div>
          </div>

          <div class="pf2e-card">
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
              @dragstart="onDragSheetItem($event, sp, 'spell')"
            >
              <div class="pf2e-list-main">
                <img
                  :src="itemIconFor(sp, 'spell')"
                  :alt="sp.name"
                  class="pf2e-entity-icon"
                  loading="lazy"
                />
                <DuiBadge tone="accent">
                  {{
                    sp.system?.['isCantrip']
                      ? t('pf2e.common.cantrip')
                      : `${t('pf2e.character.rankLetter')}${Number(sp.system?.['rank'] ?? 1)}`
                  }}
                </DuiBadge>
                <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(sp)">
                  {{ sp.name }}
                </button>
                <span class="pf2e-muted">{{
                  formatActionCost(String(sp.system?.['time'] ?? '2'), loc)
                }}</span>
              </div>
              <div class="pf2e-row">
                <DuiButton
                  variant="secondary"
                  icon="sparkles"
                  size="sm"
                  data-testid="pf2e-cast-spell-btn"
                  @click="castSpell(sp, 0, $event)"
                >
                  {{ t('pf2e.character.cast') }}
                </DuiButton>
                <DuiIconButton
                  icon="message-square"
                  size="sm"
                  :label="t('pf2e.common.toChat')"
                  @click="postItemToChat(sp, 'spell')"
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

        <!-- 3. INVENTORY TAB -->
        <div v-else-if="activeTab === 'inventory'" class="pf2e-scroll">
          <div class="pf2e-card">
            <div class="pf2e-row-between">
              <div class="pf2e-row">
                <strong>{{ t('pf2e.character.bulk') }}</strong>
                <span
                  >{{ derived.bulk.carriedBulk }} / {{ derived.bulk.encumberedAfter }} ({{
                    t('pf2e.character.max')
                  }}
                  {{ derived.bulk.maxBulk }})</span
                >
                <DuiBadge v-if="derived.bulk.isEncumbered" tone="warning">
                  {{ t('pf2e.character.encumbered') }}
                </DuiBadge>
                <DuiBadge tone="neutral">
                  {{ t('pf2e.character.invested') }}: {{ derived.bulk.investedCount }} / 10
                </DuiBadge>
              </div>
              <DuiButton
                v-if="ctx.editable"
                variant="secondary"
                icon="library"
                size="sm"
                @click="
                  ctx.openCompendium({
                    tab: 'equipment',
                    filters: { maxLevel: derived.level },
                  })
                "
              >
                {{ t('pf2e.character.addGear') }}
              </DuiButton>
            </div>

            <DuiProgressBar
              :value="
                Math.min(
                  100,
                  Math.round((derived.bulk.carriedBulk / Math.max(1, derived.bulk.maxBulk)) * 100),
                )
              "
              :tone="derived.bulk.isEncumbered ? 'warning' : 'accent'"
            />

            <!-- Coins -->
            <div class="pf2e-grid-4">
              <DuiNumberField
                :model-value="rawSys.coins.pp"
                :label="t('pf2e.character.platinumPp')"
                :disabled="!ctx.editable"
                :min="0"
                size="sm"
                @update:model-value="setCoin('pp', $event)"
              />
              <DuiNumberField
                :model-value="rawSys.coins.gp"
                :label="t('pf2e.character.goldGp')"
                :disabled="!ctx.editable"
                :min="0"
                size="sm"
                @update:model-value="setCoin('gp', $event)"
              />
              <DuiNumberField
                :model-value="rawSys.coins.sp"
                :label="t('pf2e.character.silverSp')"
                :disabled="!ctx.editable"
                :min="0"
                size="sm"
                @update:model-value="setCoin('sp', $event)"
              />
              <DuiNumberField
                :model-value="rawSys.coins.cp"
                :label="t('pf2e.character.copperCp')"
                :disabled="!ctx.editable"
                :min="0"
                size="sm"
                @update:model-value="setCoin('cp', $event)"
              />
            </div>
          </div>

          <div class="pf2e-card">
            <div class="pf2e-card-head">
              {{ t('pf2e.character.equipmentContainers') }} ({{ physicalItems.length }})
            </div>
            <p v-if="physicalItems.length === 0" class="pf2e-muted">
              {{ t('pf2e.character.inventoryIsEmpty') }}
            </p>
            <div
              v-for="it in physicalItems"
              :key="it.id"
              class="pf2e-list-item"
              draggable="true"
              @dragstart="onDragSheetItem($event, it, 'item')"
            >
              <div class="pf2e-list-main">
                <img
                  :src="itemIconFor(it, it.type)"
                  :alt="it.name"
                  class="pf2e-entity-icon"
                  loading="lazy"
                />
                <DuiBadge tone="neutral">{{ it.type }}</DuiBadge>
                <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(it)">
                  {{ it.name }}
                </button>
                <span class="pf2e-muted">
                  ×{{ Number(it.system?.['quantity'] ?? 1) }} ·
                  {{ String(it.system?.['bulk'] ?? '-') }}
                </span>
              </div>
              <div class="pf2e-row">
                <button
                  type="button"
                  class="pf2e-roll-btn"
                  :disabled="!ctx.editable"
                  @click="cycleCarryType(it)"
                >
                  {{ String(it.system?.['carryType'] ?? 'worn') }}
                </button>
                <button
                  type="button"
                  class="pf2e-roll-btn"
                  :class="{ primary: Boolean(it.system?.['invested']) }"
                  :disabled="!ctx.editable"
                  @click="toggleInvested(it)"
                >
                  {{ t('pf2e.character.investedShort') }}
                </button>
                <DuiIconButton
                  icon="message-square"
                  size="sm"
                  :label="t('pf2e.common.toChat')"
                  @click="postItemToChat(it, it.type)"
                />
                <DuiIconButton
                  v-if="ctx.editable"
                  icon="trash-2"
                  size="sm"
                  :label="t('pf2e.common.delete')"
                  @click="ctx.deleteEmbeddedItem(it.id)"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- 4. FEATS TAB -->
        <div v-else-if="activeTab === 'feats'" class="pf2e-scroll">
          <div class="pf2e-card">
            <div class="pf2e-card-head">
              <span>{{ t('pf2e.character.featsFeatures') }} ({{ featItems.length }})</span>
              <DuiButton
                v-if="ctx.editable"
                variant="secondary"
                icon="library"
                size="sm"
                @click="
                  ctx.openCompendium({
                    tab: 'feats',
                    filters: { maxLevel: derived.level },
                  })
                "
              >
                {{ t('pf2e.character.addFeat') }}
              </DuiButton>
            </div>
            <div
              v-for="ft in featItems"
              :key="ft.id"
              class="pf2e-list-item"
              draggable="true"
              @dragstart="onDragSheetItem($event, ft, 'action')"
            >
              <div class="pf2e-list-main">
                <img
                  :src="itemIconFor(ft, 'feat')"
                  :alt="ft.name"
                  class="pf2e-entity-icon"
                  loading="lazy"
                />
                <DuiBadge tone="accent">{{ String(ft.system?.['category'] ?? ft.type) }}</DuiBadge>
                <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(ft)">
                  {{ ft.name }}
                </button>
                <span class="pf2e-muted"
                  >{{ t('pf2e.common.lv') }} {{ Number(ft.system?.['level'] ?? 1) }}</span
                >
              </div>
              <div class="pf2e-row">
                <DuiIconButton
                  icon="message-square"
                  size="sm"
                  :label="t('pf2e.common.toChat')"
                  @click="postItemToChat(ft, 'feat')"
                />
                <DuiIconButton
                  v-if="ctx.editable"
                  icon="trash-2"
                  size="sm"
                  :label="t('pf2e.common.delete')"
                  @click="ctx.deleteEmbeddedItem(ft.id)"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- 5. SKILLS & ATTRIBUTES TAB -->
        <div v-else-if="activeTab === 'skills'" class="pf2e-scroll">
          <!-- 6 Attributes -->
          <div class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.character.attributes') }}</div>
            <div class="pf2e-grid-6">
              <div v-for="attr in ATTRIBUTE_ABBREVIATIONS" :key="attr" class="pf2e-stat-box">
                <span class="pf2e-stat-label">{{ getAttributeShort(attr, loc) }}</span>
                <span class="pf2e-stat-val accent">{{
                  formatSigned(derived.abilities[attr])
                }}</span>
                <div v-if="ctx.editable" class="pf2e-row">
                  <button type="button" class="pf2e-cond-btn" @click="setAbility(attr, -1)">
                    -
                  </button>
                  <button type="button" class="pf2e-cond-btn" @click="setAbility(attr, 1)">
                    +
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Saves rank editor + Speeds -->
          <div class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.character.saveProficienciesSpeeds') }}</div>
            <div class="pf2e-row">
              <button
                v-for="save in SAVE_TYPES"
                :key="save"
                type="button"
                class="pf2e-rank-pill"
                :data-rank="rawSys.proficiencies.saves[save]"
                :disabled="!ctx.editable"
                @click="cycleSaveRank(save)"
              >
                {{ getSaveLabel(save, loc) }}:
                {{ getProficiencyShort(rawSys.proficiencies.saves[save], loc) }}
              </button>
              <span
                v-for="sp in SPEED_TYPES"
                v-show="derived.speeds[sp] > 0"
                :key="sp"
                class="pf2e-cond-chip"
              >
                {{ t(`pf2e.common.speedTypes.${sp}`) }}:
                {{ t('pf2e.common.feet', { n: derived.speeds[sp] }) }}
              </span>
            </div>
          </div>

          <!-- 16 Core Skills + Lore -->
          <div class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.character.skillsLoreTEML') }}</div>
            <div class="pf2e-grid-2">
              <div v-for="slug in SKILL_SLUGS" :key="slug" class="pf2e-skill-row">
                <span>{{
                  loc === 'ru' ? derived.skills[slug].labelRu : derived.skills[slug].labelEn
                }}</span>
                <span class="pf2e-muted">{{
                  getAttributeShort(derived.skills[slug].attribute, loc)
                }}</span>
                <button
                  type="button"
                  class="pf2e-rank-pill"
                  :data-rank="derived.skills[slug].rank"
                  :disabled="!ctx.editable"
                  @click="cycleSkillRank(slug)"
                >
                  {{ getProficiencyShort(derived.skills[slug].rank, loc) }}
                </button>
                <button
                  v-tooltip="formatBreakdownTooltip(derived.skills[slug].inspector, loc)"
                  type="button"
                  class="pf2e-roll-btn primary"
                  @click="
                    rollReport(
                      derived.skills[slug].inspector,
                      loc === 'ru' ? derived.skills[slug].labelRu : derived.skills[slug].labelEn,
                      'skill',
                      $event,
                    )
                  "
                >
                  {{ formatSigned(derived.skills[slug].totalModifier) }}
                </button>
              </div>
            </div>

            <!-- Lore Skills -->
            <div v-for="lore in derived.loreSkills" :key="lore.slug" class="pf2e-skill-row">
              <strong>{{ lore.labelRu }}</strong>
              <span class="pf2e-muted">{{ getAttributeShort('int', loc) }}</span>
              <span class="pf2e-rank-pill" :data-rank="lore.rank">
                {{ getProficiencyShort(lore.rank, loc) }}
              </span>
              <button
                v-tooltip="formatBreakdownTooltip(lore.inspector, loc)"
                type="button"
                class="pf2e-roll-btn primary"
                @click="rollReport(lore.inspector, lore.labelRu, 'skill', $event)"
              >
                {{ formatSigned(lore.totalModifier) }}
              </button>
            </div>

            <div v-if="ctx.editable" class="pf2e-row">
              <DuiTextField
                v-model="newLoreName"
                :placeholder="t('pf2e.character.newLoreSkill')"
                size="sm"
              />
              <DuiButton variant="secondary" icon="plus" size="sm" @click="addLoreSkill">
                {{ t('pf2e.character.addLore') }}
              </DuiButton>
            </div>
          </div>
        </div>

        <!-- 6. EFFECTS TAB -->
        <div v-else-if="activeTab === 'effects'" class="pf2e-scroll">
          <div class="pf2e-card">
            <div class="pf2e-card-head">
              <span>{{ t('pf2e.character.effectsAurasAfflictions') }}</span>
            </div>
            <div v-if="derived.auras.length > 0" class="pf2e-row">
              <DuiBadge v-for="aura in derived.auras" :key="aura.slug" tone="accent">
                {{ t('pf2e.character.aura') }} {{ aura.slug }} ({{
                  t('pf2e.common.feet', { n: aura.radius })
                }})
              </DuiBadge>
            </div>
            <p v-if="effectItems.length === 0" class="pf2e-muted">
              {{ t('pf2e.character.noActiveEffects') }}
            </p>
            <div v-for="eff in effectItems" :key="eff.id" class="pf2e-list-item">
              <div class="pf2e-list-main">
                <DuiBadge tone="warning">{{ eff.type }}</DuiBadge>
                <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(eff)">
                  {{ eff.name }}
                </button>
              </div>
              <DuiIconButton
                v-if="ctx.editable"
                icon="trash-2"
                size="sm"
                :label="t('pf2e.common.delete')"
                @click="ctx.deleteEmbeddedItem(eff.id)"
              />
            </div>
          </div>
        </div>

        <!-- 7. BIOGRAPHY TAB -->
        <div v-else-if="activeTab === 'biography'" class="pf2e-scroll">
          <div class="pf2e-grid-3">
            <DuiNumberField
              :model-value="rawSys.details.xp.value"
              :label="t('pf2e.character.xp')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="
                $event !== null && patchDetails({ xp: { ...rawSys.details.xp, value: $event } })
              "
            />
            <DuiTextField
              :model-value="rawSys.details.deity"
              :label="t('pf2e.character.deity')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="patchDetails({ deity: $event })"
            />
            <DuiTextField
              :model-value="rawSys.details.languages.join(', ')"
              :label="t('pf2e.character.languages')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                patchDetails({
                  languages: $event
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean),
                })
              "
            />
          </div>

          <div v-if="rawSys.details.biography.trim()" class="pf2e-card">
            <DuiEnrichedText :content="rawSys.details.biography" :is-gm="ctx.isGm" />
          </div>

          <DuiTextArea
            :model-value="rawSys.details.biography"
            :label="t('pf2e.character.biographyNotes')"
            :disabled="!ctx.editable"
            :rows="6"
            @update:model-value="patchDetails({ biography: $event })"
          />

          <DuiTextArea
            v-if="ctx.isGm"
            :model-value="preparedActor.gmNotes"
            :label="t('pf2e.character.gmNotes')"
            :rows="4"
            @update:model-value="ctx.updateDocument({ gmNotes: $event })"
          />
        </div>
      </DuiTabs>
    </div>
  </div>
</template>
