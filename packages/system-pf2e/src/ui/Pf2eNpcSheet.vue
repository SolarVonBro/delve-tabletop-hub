<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  heraldicPortraitDataUrl,
  type ActorDocument,
  type ChatCardTemplateMeta,
  type ItemDocument,
} from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiCheckbox,
  DuiEnrichedText,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiSegmented,
  DuiSelect,
  DuiTabs,
  DuiTextArea,
  DuiTextField,
  pushToast,
  vTooltip,
  type SelectOption,
  type TabItem,
  useI18n,
} from '@delve/ui';
import Pf2eMaxHp from './Pf2eMaxHp.vue';
import {
  ATTRIBUTE_ABBREVIATIONS,
  CREATURE_SIZES,
  DAMAGE_TYPES,
  RARITIES,
  SAVE_TYPES,
  SKILL_DEFINITIONS,
  SKILL_SLUGS,
  SPEED_TYPES,
  type AttributeSlug,
  type CreatureSize,
  type Rarity,
  type SkillSlug,
} from '../constants/index.js';
import { CONDITION_CATALOG, type ConditionSlug } from '../conditions/index.js';
import { formatTraitLabel } from '../compendium/index.js';
import {
  collectLootFromDefeated,
  prepareNpcData,
  transferInventoryItem,
  type NpcAdjustment,
  type NpcDerivedData,
  type PreparedNpcStrike,
} from '../actors/index.js';
import { NpcSystemSchema, createPf2eItem, type NpcSystemData } from '../schemas/index.js';
import { damageTypeOf } from '../hud/shared.js';
import { NO_ENTRY, spellCardActions } from '../hud/spellCards.js';
import { formatCheckFormula, type RollInspectionReport } from '../rules/modifiers/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { CREATURE_SIZE_LABELS } from './compendiumBrowserConfig.js';
import { computeNpcRecallKnowledge } from './sheets/sheetDomainHelpers.js';
import {
  extractTemplateFromText,
  formatActionCost,
  formatBreakdownTooltip,
  formatCoinsLabel,
  formatSigned,
  getAttributeShort,
  getConditionLabel,
  getConditionOptions,
  getRarityLabel,
  getSaveLabel,
  reportToSheetModifiers,
} from './pf2eSheetHelpers.js';

const DELVE_DRAG_MIME = 'application/x-delve-drag';
const PHYSICAL_TYPES = new Set([
  'weapon',
  'armor',
  'shield',
  'equipment',
  'consumable',
  'backpack',
  'treasure',
]);

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const activeTab = ref('main');
const editing = ref(false);
const expandedAbilityId = ref<string | null>(null);
const newSkillSlug = ref<SkillSlug>('athletics');
const newSkillBonus = ref<number | null>(5);
const newTrait = ref('');
const newCondSlug = ref<ConditionSlug>('frightened');
const iwrKind = ref<'immunities' | 'weaknesses' | 'resistances'>('resistances');
const iwrType = ref<string>('fire');
const iwrValue = ref<number | null>(5);
const transferTargetId = ref('');

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const preparedNpc = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  if (doc.system?.derived) return doc;
  return prepareNpcData(doc);
});

const rawSys = computed<NpcSystemData>(() =>
  NpcSystemSchema.parse(preparedNpc.value?.system ?? {}),
);
const derived = computed<NpcDerivedData | null>(
  () => (preparedNpc.value?.system?.derived as NpcDerivedData | undefined) ?? null,
);

const tabs = computed<TabItem[]>(() => [
  { id: 'main', label: t('pf2e.npc.tabs.main'), icon: 'swords' },
  { id: 'spells', label: t('pf2e.common.spells'), icon: 'sparkles' },
  { id: 'inventory', label: t('pf2e.character.inventory'), icon: 'backpack' },
  { id: 'effects', label: t('pf2e.character.effects'), icon: 'flame' },
  { id: 'notes', label: t('pf2e.npc.tabs.notes'), icon: 'book-open' },
]);

const adjustmentOptions = computed(() => [
  { value: 'weak', label: t('pf2e.npc.weak') },
  { value: 'normal', label: t('pf2e.npc.normal') },
  { value: 'elite', label: t('pf2e.npc.elite') },
]);

const rarityOptions = computed<SelectOption<Rarity>[]>(() =>
  RARITIES.map((r) => ({ value: r, label: getRarityLabel(r, loc.value) })),
);

const sizeOptions = computed<SelectOption<CreatureSize>[]>(() =>
  CREATURE_SIZES.map((sz) => ({
    value: sz,
    label: loc.value === 'ru' ? CREATURE_SIZE_LABELS[sz].ru : CREATURE_SIZE_LABELS[sz].en,
  })),
);

const skillOptions = computed<SelectOption<SkillSlug>[]>(() =>
  SKILL_SLUGS.map((slug) => ({
    value: slug,
    label: loc.value === 'ru' ? SKILL_DEFINITIONS[slug].ru : SKILL_DEFINITIONS[slug].en,
  })),
);

const conditionOptions = computed<SelectOption<ConditionSlug>[]>(() =>
  getConditionOptions(loc.value),
);

const iwrKindOptions = computed<SelectOption<'immunities' | 'weaknesses' | 'resistances'>[]>(() => [
  { value: 'immunities', label: t('pf2e.character.iwrImmunities') },
  { value: 'weaknesses', label: t('pf2e.character.iwrWeaknesses') },
  { value: 'resistances', label: t('pf2e.character.iwrResistances') },
]);

const iwrTypeOptions = computed<SelectOption<string>[]>(() =>
  DAMAGE_TYPES.map((d) => ({ value: d, label: formatTraitLabel(d, loc.value) })),
);

const recallKnowledge = computed(() =>
  computeNpcRecallKnowledge({
    level: derived.value?.effectiveLevel ?? rawSys.value.details.level,
    rarity: rawSys.value.traits.rarity,
    traits: rawSys.value.traits.value,
    explicitSkills: rawSys.value.details.recallKnowledgeSkills,
    proficiencyWithoutLevel: Boolean(props.ctx.getSystemSetting?.('proficiencyWithoutLevel')),
  }),
);

const abilities = computed(() =>
  (preparedNpc.value?.items ?? []).filter((i) => ['action', 'feat'].includes(i.type)),
);
const spellEntries = computed(() =>
  (preparedNpc.value?.items ?? []).filter((i) => i.type === 'spellcastingEntry'),
);
const spellItems = computed(() =>
  (preparedNpc.value?.items ?? []).filter((i) => i.type === 'spell'),
);
const inventoryItems = computed(() =>
  (preparedNpc.value?.items ?? []).filter((i) => PHYSICAL_TYPES.has(i.type)),
);
const effectItems = computed(() =>
  (preparedNpc.value?.items ?? []).filter((i) =>
    ['effect', 'condition', 'affliction'].includes(i.type),
  ),
);

const activeConditions = computed(() =>
  Object.entries(rawSys.value.conditions ?? {})
    .filter(([, v]) => v === true || (typeof v === 'number' && v > 0))
    .map(([slug, val]) => ({
      slug,
      value: typeof val === 'number' ? val : null,
      valued: Boolean(CONDITION_CATALOG[slug as ConditionSlug]?.valued),
      maxValue: CONDITION_CATALOG[slug as ConditionSlug]?.maxValue ?? 4,
      label: getConditionLabel(slug, loc.value),
      icon: resolvePf2eIcon(`conditions/${slug}.webp`, 'condition'),
    })),
);

const transferTargetOptions = computed<SelectOption<string>[]>(() => {
  void props.ctx.revision.value;
  const selfId = preparedNpc.value?.id;
  const targets = props.ctx
    .getWorldActors()
    .filter((a) => a.id !== selfId && (a.type === 'loot' || a.type === 'character' || a.type === 'party'));
  return [
    { value: '', label: t('pf2e.npc.selectLootTarget') },
    ...targets.map((a) => ({ value: a.id, label: `${a.name} (${t(`pf2e.actorTypes.${a.type}`)})` })),
  ];
});

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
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

function pickPortrait(): void {
  if (!props.ctx.editable || !props.ctx.openFilePicker) return;
  props.ctx.openFilePicker({
    accept: 'image',
    onPick: (refStr) => props.ctx.updateDocument({ img: refStr }),
  });
}

function setAdjustment(adj: string): void {
  patchDetails({ adjustment: adj as NpcAdjustment });
}

function applyHpDelta(raw: string): void {
  if (!props.ctx.editable || !derived.value) return;
  const trimmed = raw.trim();
  if (!trimmed) return;
  const cur = derived.value.currentHp;
  const max = derived.value.maxHp;
  const next = /^[+-]\d+$/.test(trimmed) ? cur + Number(trimmed) : Number(trimmed);
  if (!Number.isFinite(next)) return;
  patchAttributes({
    hp: { ...rawSys.value.attributes.hp, value: Math.max(0, Math.min(max, Math.trunc(next))) },
  });
}

function setTempHp(val: number): void {
  if (!props.ctx.editable) return;
  patchAttributes({ hp: { ...rawSys.value.attributes.hp, temp: Math.max(0, Math.trunc(val)) } });
}

function setAbility(attr: AttributeSlug, val: number): void {
  if (!props.ctx.editable) return;
  patchSystem({ abilities: { ...rawSys.value.abilities, [attr]: Math.trunc(val) } });
}

function addTrait(): void {
  const clean = newTrait.value.trim().toLowerCase();
  if (!clean || !props.ctx.editable) return;
  patchSystem({
    traits: { ...rawSys.value.traits, value: [...new Set([...rawSys.value.traits.value, clean])] },
  });
  newTrait.value = '';
}

function removeTrait(tr: string): void {
  if (!props.ctx.editable) return;
  patchSystem({
    traits: { ...rawSys.value.traits, value: rawSys.value.traits.value.filter((x) => x !== tr) },
  });
}

function addSkill(): void {
  if (!props.ctx.editable || !newSkillSlug.value) return;
  patchSystem({
    skills: { ...rawSys.value.skills, [newSkillSlug.value]: Math.trunc(newSkillBonus.value ?? 0) },
  });
}

function removeSkill(slug: string): void {
  if (!props.ctx.editable) return;
  const next = { ...rawSys.value.skills };
  delete next[slug];
  patchSystem({ skills: next });
}

function addIwr(): void {
  if (!props.ctx.editable || !iwrType.value) return;
  const cur = rawSys.value.attributes.iwr;
  if (iwrKind.value === 'immunities') {
    patchAttributes({
      iwr: {
        ...cur,
        immunities: [
          ...cur.immunities.filter((x) => x.type !== iwrType.value),
          { type: iwrType.value, exceptions: [] },
        ],
      },
    });
  } else if (iwrKind.value === 'weaknesses') {
    patchAttributes({
      iwr: {
        ...cur,
        weaknesses: [
          ...cur.weaknesses.filter((x) => x.type !== iwrType.value),
          { type: iwrType.value, value: Math.max(1, iwrValue.value ?? 1), exceptions: [] },
        ],
      },
    });
  } else {
    patchAttributes({
      iwr: {
        ...cur,
        resistances: [
          ...cur.resistances.filter((x) => x.type !== iwrType.value),
          {
            type: iwrType.value,
            value: Math.max(1, iwrValue.value ?? 1),
            exceptions: [],
            doubleVs: [],
          },
        ],
      },
    });
  }
}

function removeIwr(kind: 'immunities' | 'weaknesses' | 'resistances', type: string): void {
  if (!props.ctx.editable) return;
  const cur = rawSys.value.attributes.iwr;
  patchAttributes({
    iwr: { ...cur, [kind]: cur[kind].filter((x) => x.type !== type) },
  });
}

function addCondition(): void {
  if (!props.ctx.editable) return;
  const spec = CONDITION_CATALOG[newCondSlug.value];
  const next = { ...rawSys.value.conditions };
  if (spec?.valued) {
    const prev = typeof next[newCondSlug.value] === 'number' ? (next[newCondSlug.value] as number) : 0;
    next[newCondSlug.value] = Math.min(spec.maxValue ?? 4, prev + 1);
  } else {
    next[newCondSlug.value] = true;
  }
  patchSystem({ conditions: next });
}

function stepCondition(slug: string, delta: number, maxVal: number): void {
  if (!props.ctx.editable) return;
  const next = { ...rawSys.value.conditions };
  const cur = next[slug];
  if (typeof cur === 'number') {
    const nv = Math.min(maxVal, cur + delta);
    if (nv <= 0) delete next[slug];
    else next[slug] = nv;
  } else if (delta < 0) {
    delete next[slug];
  }
  patchSystem({ conditions: next });
}

function toggleEffectSustained(item: ItemDocument, sustained: boolean): void {
  if (!props.ctx.editable) return;
  const dur = (item.system?.['duration'] as Record<string, unknown> | undefined) ?? {};
  props.ctx.updateEmbeddedItem(item.id, {
    system: { ...item.system, duration: { ...dur, sustained } },
  });
}

function addMeleeStrike(weaponType: 'melee' | 'ranged' = 'melee'): void {
  if (!props.ctx.editable) return;
  const item = createPf2eItem('melee', t('pf2e.common.strike'), {
    weaponType,
    bonus: (derived.value?.effectiveLevel ?? 1) + 7,
    damageRolls: [{ damage: '1d6+3', damageType: weaponType === 'ranged' ? 'piercing' : 'slashing' }],
  });
  props.ctx.addEmbeddedItem(item);
}

function addSpellcastingEntry(): void {
  if (!props.ctx.editable) return;
  const lv = derived.value?.effectiveLevel ?? 1;
  const entry = createPf2eItem('spellcastingEntry', t('pf2e.character.arcaneSpellcasting'), {
    tradition: 'arcane',
    preparedType: 'spontaneous',
    slots: { '1': { value: 2, max: 2, preparedIds: [] } },
  });
  props.ctx.addEmbeddedItem(entry);
  if (rawSys.value.attributes.spellDC === null) {
    patchAttributes({ spellDC: 16 + Math.max(0, lv), spellAttack: 8 + Math.max(0, lv) });
  }
}

function rollReport(
  report: RollInspectionReport,
  label: string,
  kind: 'check' | 'save' | 'skill',
  ev?: MouseEvent,
): void {
  if (!preparedNpc.value) return;
  props.ctx.roll({
    label,
    formula: report.formula,
    kind,
    modifiers: reportToSheetModifiers(report, loc.value),
    skipDialog: ev?.shiftKey,
    speakerAlias: preparedNpc.value.name,
  });
}

function rollNpcStrike(strike: PreparedNpcStrike, mapIdx: 0 | 1 | 2, ev?: MouseEvent): void {
  if (!preparedNpc.value) return;
  const pen = strike.map[mapIdx];
  const dmg = strike.damageRolls[0]?.damage;
  const dmgType = strike.damageRolls[0]?.damageType;
  const item = preparedNpc.value.items.find((it) => it.id === strike.itemId);
  props.ctx.roll({
    label: `${strike.name}${pen ? ` (MAP ${pen})` : ''}`,
    formula: formatCheckFormula(strike.attackModifier + pen),
    kind: 'attack',
    check: { action: 'strike', variant: strike.weaponType },
    modifiers: reportToSheetModifiers(strike.inspector, loc.value),
    traits: [...strike.traits],
    damageFormula: dmg,
    damageType: dmgType,
    img: resolvePf2eIcon(item?.img, 'melee'),
    actionCost: '1',
    skipDialog: ev?.shiftKey,
    speakerAlias: preparedNpc.value.name,
  });
}

function rollNpcDamage(strike: PreparedNpcStrike, crit: boolean): void {
  if (!preparedNpc.value) return;
  const raw = strike.damageRolls[0]?.damage || '1d6';
  const dmgType = strike.damageRolls[0]?.damageType || 'bludgeoning';
  props.ctx.roll({
    label: `${strike.name} — ${crit ? t('pf2e.npc.critDamage') : t('pf2e.common.damage')} (${formatTraitLabel(dmgType, loc.value)})`,
    formula: crit ? `(${raw}) * 2` : raw,
    kind: 'damage',
    damageType: dmgType,
    speakerAlias: preparedNpc.value.name,
  });
}

function triggerAttackEffect(strike: PreparedNpcStrike, effectName: string): void {
  if (!preparedNpc.value) return;
  const lower = effectName.toLowerCase();
  const isManeuver = /grab|push|knockdown|shove|trip|swallow/.test(lower);
  const athletics = derived.value?.skills['athletics'];
  if (isManeuver && athletics) {
    props.ctx.roll({
      label: `${strike.name}: ${effectName}`,
      formula: athletics.formula,
      kind: 'skill',
      modifiers: reportToSheetModifiers(athletics, loc.value),
      actionCost: /improved/.test(lower) ? 'free' : '1',
      speakerAlias: preparedNpc.value.name,
    });
    return;
  }
  props.ctx.postChatCard({
    title: `${strike.name} — ${effectName}`,
    subtitle: preparedNpc.value.name,
    content: effectName,
    actionCost: /improved/.test(lower) ? 'free' : '1',
    speakerAlias: preparedNpc.value.name,
  });
}

function postNpcStrikeToChat(strike: PreparedNpcStrike): void {
  if (!preparedNpc.value) return;
  const dmg = strike.damageRolls[0]?.damage;
  const dmgType = strike.damageRolls[0]?.damageType;
  const item = preparedNpc.value.items.find((it) => it.id === strike.itemId);
  props.ctx.postChatCard({
    title: strike.name,
    subtitle: `${formatSigned(strike.attackModifier)} · ${strike.damageRolls.map((d) => `${d.damage} ${formatTraitLabel(d.damageType, loc.value)}`).join(' + ')}`,
    traits: [...strike.traits],
    content: strike.attackEffects.join(', ') || strike.name,
    damageFormula: dmg,
    damageType: dmgType,
    img: resolvePf2eIcon(item?.img, 'melee'),
    actionCost: '1',
    speakerAlias: preparedNpc.value.name,
  });
}

function rollRecallKnowledge(): void {
  if (!preparedNpc.value || !derived.value) return;
  const rk = recallKnowledge.value;
  const skillNames = rk.skills
    .map((s) => (loc.value === 'ru' ? s.labelRu : s.labelEn))
    .join(', ');
  const lines = [
    `${t('pf2e.npc.rkSkills')}: ${skillNames}`,
    `${t('pf2e.npc.rkStandard')}: ${t('pf2e.common.dc')} ${rk.standardDc}`,
    `${t('pf2e.npc.rkUnspecificLore')}: ${t('pf2e.common.dc')} ${rk.unspecificLoreDc} · ${t('pf2e.npc.rkSpecificLore')}: ${t('pf2e.common.dc')} ${rk.specificLoreDc}`,
    rawSys.value.details.blurb || '',
  ]
    .filter(Boolean)
    .join('\n');
  props.ctx.postChatCard({
    title: `${t('pf2e.npc.recallKnowledge')}: ${preparedNpc.value.name}`,
    subtitle: `${t('pf2e.common.dc')} ${rk.standardDc}`,
    content: lines,
    rollMode: 'blindroll',
    speakerAlias: preparedNpc.value.name,
  });
}

function sendStatblockToChat(): void {
  if (!preparedNpc.value || !derived.value) return;
  const d = derived.value;
  const lines = [
    `${t('pf2e.common.ac')} ${d.ac.totalModifier} · ${t('pf2e.common.hp')} ${d.currentHp}/${d.maxHp} · ${t('pf2e.common.perception')} ${formatSigned(d.perception.totalModifier)}`,
    `${getSaveLabel('fortitude', loc.value)} ${formatSigned(d.saves.fortitude.totalModifier)} · ${getSaveLabel('reflex', loc.value)} ${formatSigned(d.saves.reflex.totalModifier)} · ${getSaveLabel('will', loc.value)} ${formatSigned(d.saves.will.totalModifier)}`,
    rawSys.value.details.blurb || '',
  ]
    .filter(Boolean)
    .join('\n');
  props.ctx.postChatCard({
    title: preparedNpc.value.name,
    subtitle: `${t('pf2e.npc.creature')} ${d.effectiveLevel}`,
    traits: [...rawSys.value.traits.value],
    content: lines,
    img: preparedNpc.value.img || undefined,
    speakerAlias: preparedNpc.value.name,
  });
}

function postAbility(item: ItemDocument): void {
  const desc = String(item.system?.['description'] ?? '') || item.name;
  props.ctx.postChatCard({
    title: item.name,
    subtitle: preparedNpc.value?.name,
    content: desc,
    img: resolvePf2eIcon(item.img, item.type),
    actionCost:
      (item.system?.['actions'] as number | undefined) ??
      (item.system?.['actionType'] as string | undefined) ??
      null,
    template: extractTemplateFromText(desc),
    speakerAlias: preparedNpc.value?.name,
  });
}

function templateOfSpell(sp: ItemDocument): ChatCardTemplateMeta | null {
  const area = sp.system?.['area'] as { type?: string; value?: number } | null | undefined;
  if (area?.type && typeof area.value === 'number' && area.value > 0) {
    const map: Record<string, ChatCardTemplateMeta['t']> = {
      burst: 'circle',
      emanation: 'circle',
      cone: 'cone',
      line: 'ray',
      square: 'rect',
    };
    const mapped = map[area.type];
    if (mapped) return { t: mapped, distance: area.value, angle: mapped === 'cone' ? 90 : undefined };
  }
  return extractTemplateFromText(String(sp.system?.['description'] ?? ''));
}

function castNpcSpell(sp: ItemDocument): void {
  if (!preparedNpc.value || !derived.value) return;
  const rank = Number(sp.system?.['rank'] ?? 1);
  const dmg = String(sp.system?.['damageFormula'] ?? '');
  const dmgType = damageTypeOf(sp);
  const desc = String(sp.system?.['description'] ?? '');
  const traits = Array.isArray((sp.system?.['traits'] as { value?: string[] } | undefined)?.value)
    ? (sp.system?.['traits'] as { value: string[] }).value
    : [];
  const entryId = String(sp.system?.['entryId'] ?? '');
  const entries = preparedNpc.value.items.filter((i) => i.type === 'spellcastingEntry');
  const entry = entries.find((i) => i.id === entryId) ?? entries[0];
  props.ctx.postChatCard({
    title: sp.name,
    subtitle: `${t('pf2e.character.rank')} ${rank}`,
    traits,
    content: desc || sp.name,
    damageFormula: dmg || undefined,
    damageType: dmgType,
    img: resolvePf2eIcon(sp.img, 'spell'),
    actionCost: (sp.system?.['time'] as string | undefined) ?? '2',
    template: templateOfSpell(sp),
    actions: spellCardActions(
      sp,
      {
        entryId: entry?.id ?? NO_ENTRY,
        dc: derived.value.spellDC,
        attack: derived.value.spellAttack,
      },
      loc.value,
    ),
    speakerAlias: preparedNpc.value.name,
  });
}

function transferSingleItem(item: ItemDocument): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor || !preparedNpc.value) return;
  const target = props.ctx.getWorldActors().find((a) => a.id === transferTargetId.value);
  if (!target) {
    pushToast({ tone: 'warning', title: t('pf2e.npc.selectLootTarget') });
    return;
  }
  const outcome = transferInventoryItem(preparedNpc.value, target, item.id);
  if (!outcome.ok) return;
  const cleanTargetSys = { ...(outcome.updatedTarget.system ?? {}) };
  delete cleanTargetSys['derived'];
  props.ctx.updateWorldActor(target.id, { items: outcome.updatedTarget.items, system: cleanTargetSys });
  props.ctx.updateDocument({ items: outcome.updatedSource.items });
  pushToast({
    tone: 'success',
    title: t('pf2e.loot.transferDone', { name: item.name, name2: target.name }),
  });
}

function transferAllLoot(): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor || !preparedNpc.value) return;
  const target = props.ctx.getWorldActors().find((a) => a.id === transferTargetId.value);
  if (!target) {
    pushToast({ tone: 'warning', title: t('pf2e.npc.selectLootTarget') });
    return;
  }
  const res = collectLootFromDefeated(target, [preparedNpc.value]);
  const cleanTargetSys = { ...(res.updatedLoot.system ?? {}) };
  delete cleanTargetSys['derived'];
  props.ctx.updateWorldActor(target.id, { items: res.updatedLoot.items, system: cleanTargetSys });
  const updatedSelf = res.updatedDefeated[0]!;
  const cleanSelfSys = { ...(updatedSelf.system ?? {}) };
  delete cleanSelfSys['derived'];
  props.ctx.updateDocument({ items: updatedSelf.items, system: cleanSelfSys });
  pushToast({
    tone: 'success',
    title: t('pf2e.loot.transferDone', { name: preparedNpc.value.name, name2: target.name }),
  });
}

function onDragStrike(ev: DragEvent, st: PreparedNpcStrike): void {
  if (!preparedNpc.value || !ev.dataTransfer) return;
  const payload = JSON.stringify({
    kind: 'SystemAction',
    id: `pf2e-strike-${st.itemId}`,
    name: st.name,
    img: resolvePf2eIcon(undefined, 'melee'),
    actorId: preparedNpc.value.id,
    itemId: st.itemId,
    actionKind: 'strike',
    formula: formatCheckFormula(st.attackModifier),
    damageFormula: st.damageRolls[0]?.damage,
  });
  ev.dataTransfer.setData(DELVE_DRAG_MIME, payload);
  ev.dataTransfer.setData('text/plain', payload);
}

function onDropSheet(ev: DragEvent): void {
  if (!props.ctx.editable || !ev.dataTransfer) return;
  const raw = ev.dataTransfer.getData(DELVE_DRAG_MIME) || ev.dataTransfer.getData('text/plain');
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as {
      kind?: string;
      id?: string;
      name?: string;
      packId?: string;
      documentType?: string;
    };
    if (!parsed.kind || !parsed.id || parsed.kind === 'SystemAction') return;
    props.ctx.handleDrop({
      kind: parsed.kind,
      id: parsed.id,
      name: parsed.name ?? parsed.id,
      packId: parsed.packId,
      documentType: parsed.documentType,
    });
  } catch {
    // ignore invalid drops
  }
}
</script>

<template>
  <div
    v-if="preparedNpc && derived"
    class="pf2e-sheet"
    @dragover.prevent
    @drop.prevent.stop="onDropSheet"
  >
    <!-- Remaster NPC Statblock Header -->
    <header class="pf2e-header">
      <div class="pf2e-head-top">
        <button
          type="button"
          class="pns-portrait-btn"
          :disabled="!ctx.editable || !ctx.openFilePicker"
          :title="t('pf2e.character.changePortrait')"
          @click="pickPortrait"
        >
          <DuiAvatar
            :src="
              preparedNpc.img ||
              heraldicPortraitDataUrl({ seed: preparedNpc.id, name: preparedNpc.name, size: 128 })
            "
            :name="preparedNpc.name"
            size="lg"
          />
        </button>

        <div class="pf2e-head-main">
          <div class="pf2e-name-row">
            <DuiTextField
              v-if="editing && ctx.editable"
              :model-value="preparedNpc.name"
              size="sm"
              @update:model-value="ctx.updateDocument({ name: $event })"
            />
            <h2 v-else class="pf2e-name-title">{{ preparedNpc.name }}</h2>
            <span class="pf2e-level-pill" data-testid="pf2e-npc-level-pill">
              {{ `${t('pf2e.npc.creature')} ${derived.effectiveLevel}` }}
            </span>
          </div>
          <div class="pf2e-traits">
            <span class="pf2e-trait" :data-rarity="rawSys.traits.rarity">
              {{ getRarityLabel(rawSys.traits.rarity, loc) }}
            </span>
            <span class="pf2e-trait">
              {{
                loc === 'ru'
                  ? CREATURE_SIZE_LABELS[rawSys.traits.size].ru
                  : CREATURE_SIZE_LABELS[rawSys.traits.size].en
              }}
            </span>
            <span v-for="tr in rawSys.traits.value" :key="tr" class="pf2e-trait">
              {{ formatTraitLabel(tr, loc) }}
              <button
                v-if="editing && ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                @click="removeTrait(tr)"
              >
                ×
              </button>
            </span>
          </div>
        </div>

        <div class="pf2e-head-actions">
          <DuiButton
            v-if="ctx.isGm && ctx.spawnTokenOnScene"
            variant="primary"
            icon="user-plus"
            size="sm"
            @click="ctx.spawnTokenOnScene()"
          >
            {{ t('pf2e.common.spawn') }}
          </DuiButton>
          <DuiIconButton
            icon="message-square"
            size="sm"
            :label="t('pf2e.common.toChat')"
            data-testid="pf2e-npc-to-chat"
            @click="sendStatblockToChat"
          />
          <DuiIconButton
            v-if="ctx.editable"
            :icon="editing ? 'check' : 'pencil'"
            size="sm"
            :label="t('pf2e.npc.edit')"
            data-testid="pf2e-npc-edit-toggle"
            @click="editing = !editing"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="user"
            size="sm"
            :label="t('pf2e.common.prototypeToken')"
            @click="ctx.openPrototypeTokenConfig()"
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

      <div v-if="!ctx.isLimited" class="pf2e-row-between">
        <DuiSegmented
          v-if="ctx.editable"
          :model-value="rawSys.details.adjustment"
          :options="adjustmentOptions"
          :label="t('pf2e.npc.adjustment')"
          size="sm"
          data-testid="pf2e-npc-adjustment"
          @update:model-value="setAdjustment"
        />
        <div class="pf2e-row" data-testid="pf2e-npc-rk-card">
          <span class="pf2e-muted">
            {{
              `${recallKnowledge.skills.map((s) => (loc === 'ru' ? s.labelRu : s.labelEn)).join(' / ')}: ${t('pf2e.common.dc')} ${recallKnowledge.standardDc} (${recallKnowledge.unspecificLoreDc} / ${recallKnowledge.specificLoreDc})`
            }}
          </span>
          <DuiButton
            v-if="ctx.isGm"
            variant="secondary"
            icon="book-open"
            size="sm"
            data-testid="pf2e-npc-rk-roll"
            @click="rollRecallKnowledge"
          >
            {{ `${t('pf2e.npc.recallDc')} ${recallKnowledge.standardDc}` }}
          </DuiButton>
        </div>
      </div>
    </header>

    <div v-if="ctx.isLimited" class="pf2e-limited">
      <DuiIcon name="eye-off" :size="24" />
      <strong>{{ preparedNpc.name }}</strong>
      <p>{{ rawSys.details.blurb || t('pf2e.npc.statblockHidden') }}</p>
    </div>

    <div v-else class="pf2e-body">
      <DuiTabs v-model="activeTab" :tabs="tabs" :label="preparedNpc.name">
        <!-- TAB 1: MAIN STATBLOCK -->
        <div v-if="activeTab === 'main'" class="pf2e-scroll">
          <!-- Vitals Strip -->
          <div class="pf2e-vitals-bar">
            <div class="pf2e-stat-box">
              <span class="pf2e-stat-label">{{ t('pf2e.character.hpMaxTemp') }}</span>
              <div class="pf2e-hp-inline">
                <input
                  type="text"
                  inputmode="numeric"
                  class="pf2e-mini-num"
                  :value="derived.currentHp"
                  :disabled="!ctx.editable"
                  @change="applyHpDelta(($event.target as HTMLInputElement).value)"
                />
                <span>/</span>
                <Pf2eMaxHp :max-hp="derived.maxHp" :synthetics="derived.synthetics" />
                <input
                  type="number"
                  class="pf2e-mini-num"
                  :value="rawSys.attributes.hp.temp"
                  :disabled="!ctx.editable"
                  :aria-label="t('pf2e.character.tempHp')"
                  @change="setTempHp(Number(($event.target as HTMLInputElement).value) || 0)"
                />
              </div>
            </div>

            <div v-tooltip="formatBreakdownTooltip(derived.ac, loc)" class="pf2e-stat-box">
              <span class="pf2e-stat-label">{{ t('pf2e.common.ac') }}</span>
              <span class="pf2e-stat-val accent">{{ derived.ac.totalModifier }}</span>
            </div>

            <button
              v-tooltip="formatBreakdownTooltip(derived.perception, loc)"
              type="button"
              class="pf2e-stat-box clickable"
              @click="rollReport(derived.perception, t('pf2e.common.perception'), 'check', $event)"
            >
              <span class="pf2e-stat-label">{{ t('pf2e.common.perception') }}</span>
              <span class="pf2e-stat-val">{{ formatSigned(derived.perception.totalModifier) }}</span>
            </button>

            <button
              v-for="save in SAVE_TYPES"
              :key="save"
              v-tooltip="formatBreakdownTooltip(derived.saves[save], loc)"
              type="button"
              class="pf2e-stat-box clickable"
              @click="rollReport(derived.saves[save], getSaveLabel(save, loc), 'save', $event)"
            >
              <span class="pf2e-stat-label">{{ getSaveLabel(save, loc) }}</span>
              <span class="pf2e-stat-val">
                {{ formatSigned(derived.saves[save].totalModifier) }}
              </span>
            </button>

            <div class="pf2e-stat-box">
              <span class="pf2e-stat-label">{{ t('pf2e.browser.speed') }}</span>
              <div class="pf2e-row">
                <span
                  v-for="sp in SPEED_TYPES"
                  v-show="rawSys.attributes.speed[sp] > 0"
                  :key="sp"
                  class="pf2e-stat-sub"
                >
                  {{
                    `${t(`pf2e.common.speedTypes.${sp}`)} ${t('pf2e.common.feet', { n: rawSys.attributes.speed[sp] })}`
                  }}
                </span>
              </div>
            </div>
          </div>

          <!-- 6 Attributes Strip -->
          <div class="pf2e-grid-6">
            <div v-for="attr in ATTRIBUTE_ABBREVIATIONS" :key="attr" class="pf2e-stat-box pns-attr">
              <span class="pf2e-stat-label">{{ getAttributeShort(attr, loc) }}</span>
              <input
                v-if="editing && ctx.editable"
                type="number"
                class="pf2e-mini-num"
                :value="rawSys.abilities[attr]"
                @change="setAbility(attr, Number(($event.target as HTMLInputElement).value) || 0)"
              />
              <strong v-else class="pf2e-stat-val">{{ formatSigned(rawSys.abilities[attr]) }}</strong>
            </div>
          </div>

          <!-- Base Stats & Traits Editor (when editing=true) -->
          <div v-if="editing && ctx.editable" class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.npc.baseNPCParameters') }}</div>
            <div class="pf2e-grid-4">
              <DuiNumberField
                :model-value="rawSys.details.level"
                :label="t('pf2e.npc.baseLevel')"
                :min="-1"
                :max="30"
                size="sm"
                @update:model-value="$event !== null && patchDetails({ level: $event })"
              />
              <DuiNumberField
                :model-value="rawSys.attributes.ac"
                :label="t('pf2e.npc.baseAc')"
                size="sm"
                @update:model-value="$event !== null && patchAttributes({ ac: $event })"
              />
              <DuiNumberField
                :model-value="rawSys.attributes.hp.max"
                :label="t('pf2e.npc.baseMaxHp')"
                :min="1"
                size="sm"
                @update:model-value="
                  $event !== null &&
                  patchAttributes({
                    hp: { ...rawSys.attributes.hp, max: $event, value: $event },
                  })
                "
              />
              <DuiNumberField
                :model-value="rawSys.attributes.perception"
                :label="t('pf2e.common.perception')"
                size="sm"
                @update:model-value="$event !== null && patchAttributes({ perception: $event })"
              />
            </div>
            <div class="pf2e-grid-4">
              <DuiNumberField
                v-for="save in SAVE_TYPES"
                :key="`ed-${save}`"
                :model-value="rawSys.attributes.saves[save]"
                :label="getSaveLabel(save, loc)"
                size="sm"
                @update:model-value="
                  $event !== null &&
                  patchAttributes({
                    saves: { ...rawSys.attributes.saves, [save]: $event },
                  })
                "
              />
              <DuiNumberField
                :model-value="rawSys.attributes.speed.land"
                :label="t('pf2e.common.speedTypes.land')"
                :min="0"
                :step="5"
                size="sm"
                @update:model-value="
                  $event !== null &&
                  patchAttributes({ speed: { ...rawSys.attributes.speed, land: $event } })
                "
              />
            </div>
            <div class="pf2e-grid-3">
              <DuiSelect
                :model-value="rawSys.traits.rarity"
                :options="rarityOptions"
                :label="t('pf2e.item.rarity')"
                size="sm"
                @update:model-value="
                  patchSystem({ traits: { ...rawSys.traits, rarity: $event } })
                "
              />
              <DuiSelect
                :model-value="rawSys.traits.size"
                :options="sizeOptions"
                :label="t('pf2e.browser.size')"
                size="sm"
                @update:model-value="
                  patchSystem({ traits: { ...rawSys.traits, size: $event } })
                "
              />
              <div class="pf2e-row">
                <DuiTextField
                  v-model="newTrait"
                  :placeholder="t('pf2e.character.addTraitPlaceholder')"
                  size="sm"
                  @keyup.enter="addTrait"
                />
                <DuiButton variant="secondary" icon="plus" size="sm" @click="addTrait">
                  {{ t('pf2e.common.add') }}
                </DuiButton>
              </div>
            </div>
            <DuiTextField
              :model-value="rawSys.details.languages.join(', ')"
              :label="t('pf2e.character.languages')"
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

          <!-- Senses & Languages Summary -->
          <div
            v-if="rawSys.senses.length > 0 || rawSys.details.languages.length > 0"
            class="pf2e-row pf2e-muted"
          >
            <span v-if="rawSys.senses.length > 0">
              <strong>{{ `${t('pf2e.character.senses')}: ` }}</strong>
              {{
                rawSys.senses
                  .map((s) => `${formatTraitLabel(s.type, loc)}${s.range ? ` ${s.range}` : ''}`)
                  .join(', ')
              }}
            </span>
            <span v-if="rawSys.details.languages.length > 0">
              <strong>{{ `${t('pf2e.character.languages')}: ` }}</strong>
              {{ rawSys.details.languages.join(', ') }}
            </span>
          </div>

          <!-- Skills -->
          <div v-if="Object.keys(derived.skills).length > 0 || editing" class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.common.skills') }}</div>
            <div class="pf2e-row">
              <div v-for="(rep, slug) in derived.skills" :key="slug" class="pf2e-cond-chip">
                <button
                  v-tooltip="formatBreakdownTooltip(rep, loc)"
                  type="button"
                  class="pf2e-roll-btn"
                  @click="rollReport(rep, rep.label, 'skill', $event)"
                >
                  {{ `${rep.label} ${formatSigned(rep.totalModifier)}` }}
                </button>
                <button
                  v-if="editing && ctx.editable"
                  type="button"
                  class="pf2e-cond-btn"
                  @click="removeSkill(slug)"
                >
                  ×
                </button>
              </div>
            </div>
            <div v-if="editing && ctx.editable" class="pf2e-row">
              <DuiSelect v-model="newSkillSlug" :options="skillOptions" size="sm" />
              <DuiNumberField v-model="newSkillBonus" size="sm" />
              <DuiButton variant="secondary" icon="plus" size="sm" @click="addSkill">
                {{ t('pf2e.common.add') }}
              </DuiButton>
            </div>
          </div>

          <!-- IWR -->
          <div
            v-if="
              derived.iwr.immunities.length > 0 ||
              derived.iwr.weaknesses.length > 0 ||
              derived.iwr.resistances.length > 0 ||
              editing
            "
            class="pf2e-card"
          >
            <div class="pf2e-card-head">{{ t('pf2e.npc.iwr') }}</div>
            <div class="pf2e-row">
              <span v-for="im in derived.iwr.immunities" :key="`im-${im.type}`" class="pf2e-cond-chip">
                <strong>{{ `${t('pf2e.npc.immShort')} ${formatTraitLabel(im.type, loc)}` }}</strong>
                <button
                  v-if="editing && ctx.editable"
                  type="button"
                  class="pf2e-cond-btn"
                  @click="removeIwr('immunities', im.type)"
                >
                  ×
                </button>
              </span>
              <span v-for="wk in derived.iwr.weaknesses" :key="`wk-${wk.type}`" class="pf2e-cond-chip">
                <strong>{{
                  `${t('pf2e.npc.weakShort')} ${formatTraitLabel(wk.type, loc)} ${wk.value}`
                }}</strong>
                <button
                  v-if="editing && ctx.editable"
                  type="button"
                  class="pf2e-cond-btn"
                  @click="removeIwr('weaknesses', wk.type)"
                >
                  ×
                </button>
              </span>
              <span
                v-for="rs in derived.iwr.resistances"
                :key="`rs-${rs.type}`"
                class="pf2e-cond-chip"
              >
                <strong>{{
                  `${t('pf2e.npc.resShort')} ${formatTraitLabel(rs.type, loc)} ${rs.value}`
                }}</strong>
                <button
                  v-if="editing && ctx.editable"
                  type="button"
                  class="pf2e-cond-btn"
                  @click="removeIwr('resistances', rs.type)"
                >
                  ×
                </button>
              </span>
            </div>
            <div v-if="editing && ctx.editable" class="pf2e-row">
              <DuiSelect v-model="iwrKind" :options="iwrKindOptions" size="sm" />
              <DuiSelect v-model="iwrType" :options="iwrTypeOptions" size="sm" />
              <DuiNumberField v-if="iwrKind !== 'immunities'" v-model="iwrValue" :min="1" size="sm" />
              <DuiButton variant="secondary" icon="plus" size="sm" @click="addIwr">
                {{ t('pf2e.common.add') }}
              </DuiButton>
            </div>
          </div>

          <!-- Strikes (Melee & Ranged + Attack Effects Buttons) -->
          <div class="pf2e-card">
            <div class="pf2e-card-head">
              <span>{{ t('pf2e.common.strikes') }}</span>
              <div v-if="ctx.editable" class="pf2e-row">
                <DuiButton
                  variant="secondary"
                  icon="plus"
                  size="sm"
                  @click="addMeleeStrike('melee')"
                >
                  {{ t('pf2e.npc.addStrike') }}
                </DuiButton>
                <DuiButton
                  variant="secondary"
                  icon="plus"
                  size="sm"
                  @click="addMeleeStrike('ranged')"
                >
                  {{ t('pf2e.npc.addRangedStrike') }}
                </DuiButton>
              </div>
            </div>
            <p v-if="derived.strikes.length === 0" class="pf2e-muted">
              {{ t('pf2e.npc.noStrikesConfigured') }}
            </p>
            <div
              v-for="st in derived.strikes"
              :key="st.itemId"
              class="pf2e-strike-row pns-strike-card"
              draggable="true"
              @dragstart="onDragStrike($event, st)"
            >
              <div class="pf2e-row-between pns-full">
                <div class="pf2e-row">
                  <img
                    :src="resolvePf2eIcon(undefined, 'melee')"
                    :alt="st.name"
                    class="pf2e-entity-icon"
                    loading="lazy"
                  />
                  <div class="pf2e-strike-info">
                    <div class="pf2e-row">
                      <DuiBadge tone="neutral">
                        {{
                          st.weaponType === 'ranged'
                            ? t('pf2e.npc.rangedBadge')
                            : t('pf2e.npc.meleeBadge')
                        }}
                      </DuiBadge>
                      <button
                        type="button"
                        class="pf2e-link-btn"
                        @click="
                          preparedNpc.items.find((i) => i.id === st.itemId) &&
                          ctx.openItemSheet(preparedNpc.items.find((i) => i.id === st.itemId)!)
                        "
                      >
                        {{ st.name }}
                      </button>
                    </div>
                    <div class="pf2e-traits">
                      <span v-for="tr in st.traits" :key="tr" class="pf2e-trait">
                        {{ formatTraitLabel(tr, loc) }}
                      </span>
                      <span class="pf2e-muted">
                        {{
                          st.damageRolls
                            .map((d) => `${d.damage} ${formatTraitLabel(d.damageType, loc)}`)
                            .join(' + ')
                        }}
                      </span>
                    </div>
                  </div>
                </div>

                <div class="pf2e-strike-btns">
                  <button
                    v-tooltip="formatBreakdownTooltip(st.inspector, loc)"
                    type="button"
                    class="pf2e-roll-btn primary"
                    @click="rollNpcStrike(st, 0, $event)"
                  >
                    {{ formatSigned(st.attackModifier) }}
                  </button>
                  <button type="button" class="pf2e-roll-btn" @click="rollNpcStrike(st, 1, $event)">
                    {{ formatSigned(st.attackModifier + st.map[1]) }}
                  </button>
                  <button type="button" class="pf2e-roll-btn" @click="rollNpcStrike(st, 2, $event)">
                    {{ formatSigned(st.attackModifier + st.map[2]) }}
                  </button>
                  <button type="button" class="pf2e-roll-btn" @click="rollNpcDamage(st, false)">
                    {{ t('pf2e.npc.damageShort') }}
                  </button>
                  <button type="button" class="pf2e-roll-btn" @click="rollNpcDamage(st, true)">
                    {{ t('pf2e.common.crit') }}
                  </button>
                  <DuiIconButton
                    icon="message-square"
                    size="sm"
                    :label="t('pf2e.common.toChat')"
                    @click="postNpcStrikeToChat(st)"
                  />
                  <DuiIconButton
                    v-if="editing && ctx.editable"
                    icon="trash-2"
                    size="sm"
                    :label="t('pf2e.common.delete')"
                    @click="ctx.deleteEmbeddedItem(st.itemId)"
                  />
                </div>
              </div>

              <!-- Clickable Attack Effects (Grab, Push, Knockdown, Poisons...) -->
              <div v-if="st.attackEffects.length > 0" class="pf2e-row pns-effects-bar">
                <span class="pf2e-muted">{{ `${t('pf2e.npc.plusEffects')}:` }}</span>
                <button
                  v-for="eff in st.attackEffects"
                  :key="eff"
                  type="button"
                  class="pf2e-roll-btn"
                  data-testid="pf2e-npc-attack-effect"
                  @click="triggerAttackEffect(st, eff)"
                >
                  {{ eff }}
                </button>
              </div>
            </div>
          </div>

          <!-- Abilities & Auras -->
          <div class="pf2e-card">
            <div class="pf2e-card-head">
              <span>{{ `${t('pf2e.npc.abilitiesSpells')} (${abilities.length})` }}</span>
              <DuiButton
                v-if="ctx.editable"
                variant="secondary"
                icon="library"
                size="sm"
                @click="ctx.openCompendium({ tab: 'actions' })"
              >
                {{ t('pf2e.browser.tabs.actions') }}
              </DuiButton>
            </div>
            <div v-for="aura in derived.auras" :key="aura.slug" class="pf2e-list-item">
              <span>{{
                `${t('pf2e.character.aura')} ${aura.slug} (${t('pf2e.common.feet', { n: aura.radius })})`
              }}</span>
              <DuiBadge tone="accent">{{ aura.effects.join(', ') }}</DuiBadge>
            </div>
            <div v-for="ab in abilities" :key="ab.id" class="pns-ability-block">
              <div class="pf2e-list-item">
                <div class="pf2e-list-main">
                  <img
                    :src="resolvePf2eIcon(ab.img, ab.type)"
                    :alt="ab.name"
                    class="pf2e-entity-icon"
                    loading="lazy"
                  />
                  <DuiBadge tone="accent">
                    {{
                      formatActionCost(
                        String(ab.system?.['actions'] ?? ab.system?.['actionType'] ?? 'passive'),
                        loc,
                      )
                    }}
                  </DuiBadge>
                  <button
                    type="button"
                    class="pf2e-link-btn"
                    @click="expandedAbilityId = expandedAbilityId === ab.id ? null : ab.id"
                  >
                    {{ ab.name }}
                  </button>
                </div>
                <div class="pf2e-row">
                  <DuiIconButton
                    icon="pencil"
                    size="sm"
                    :label="t('pf2e.npc.edit')"
                    @click="ctx.openItemSheet(ab)"
                  />
                  <DuiIconButton
                    icon="message-square"
                    size="sm"
                    :label="t('pf2e.common.toChat')"
                    @click="postAbility(ab)"
                  />
                  <DuiIconButton
                    v-if="ctx.editable"
                    icon="trash-2"
                    size="sm"
                    :label="t('pf2e.common.delete')"
                    @click="ctx.deleteEmbeddedItem(ab.id)"
                  />
                </div>
              </div>
              <DuiEnrichedText
                v-if="expandedAbilityId === ab.id && String(ab.system?.['description'] ?? '').trim()"
                :content="String(ab.system?.['description'] ?? '')"
                :is-gm="ctx.isGm"
                class="pns-expanded-desc"
              />
            </div>
            <p v-if="abilities.length === 0 && derived.auras.length === 0" class="pf2e-muted">—</p>
          </div>
        </div>

        <!-- TAB 2: SPELLS -->
        <div v-else-if="activeTab === 'spells'" class="pf2e-scroll">
          <div class="pf2e-card">
            <div class="pf2e-card-head">
              <div class="pf2e-row">
                <span>{{ t('pf2e.common.spells') }}</span>
                <DuiBadge v-if="derived.spellDC !== null" tone="accent">
                  {{ `${t('pf2e.character.spellDc')} ${derived.spellDC}` }}
                </DuiBadge>
                <button
                  v-if="derived.spellAttack !== null"
                  type="button"
                  class="pf2e-roll-btn primary"
                  @click="
                    ctx.roll({
                      label: `${preparedNpc.name} — ${t('pf2e.character.spellAttack')}`,
                      formula: formatCheckFormula(derived.spellAttack),
                      kind: 'spell',
                      speakerAlias: preparedNpc.name,
                    })
                  "
                >
                  {{ `${t('pf2e.character.attackShort')} ${formatSigned(derived.spellAttack)}` }}
                </button>
              </div>
              <div v-if="ctx.editable" class="pf2e-row">
                <DuiButton variant="secondary" icon="plus" size="sm" @click="addSpellcastingEntry">
                  {{ t('pf2e.character.addTradition') }}
                </DuiButton>
                <DuiButton
                  variant="secondary"
                  icon="library"
                  size="sm"
                  @click="ctx.openCompendium({ tab: 'spells' })"
                >
                  {{ t('pf2e.character.compendiumSpells') }}
                </DuiButton>
              </div>
            </div>

            <div v-if="editing && ctx.editable" class="pf2e-grid-2">
              <DuiNumberField
                :model-value="rawSys.attributes.spellDC"
                :label="t('pf2e.character.spellDc')"
                size="sm"
                @update:model-value="patchAttributes({ spellDC: $event })"
              />
              <DuiNumberField
                :model-value="rawSys.attributes.spellAttack"
                :label="t('pf2e.character.spellAttack')"
                size="sm"
                @update:model-value="patchAttributes({ spellAttack: $event })"
              />
            </div>

            <div v-for="ent in spellEntries" :key="ent.id" class="pf2e-list-item">
              <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(ent)">
                {{ ent.name }}
              </button>
              <DuiIconButton
                v-if="ctx.editable"
                icon="trash-2"
                size="sm"
                :label="t('pf2e.common.delete')"
                @click="ctx.deleteEmbeddedItem(ent.id)"
              />
            </div>

            <p v-if="spellItems.length === 0" class="pf2e-muted">
              {{ t('pf2e.character.noSpellsYet') }}
            </p>
            <div
              v-for="sp in spellItems"
              :key="sp.id"
              class="pf2e-list-item"
              data-testid="pf2e-npc-spell-row"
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
                      ? t('pf2e.common.cantrip')
                      : `${t('pf2e.character.rankLetter')}${Number(sp.system?.['rank'] ?? 1)}`
                  }}
                </DuiBadge>
                <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(sp)">
                  {{ sp.name }}
                </button>
              </div>
              <div class="pf2e-row">
                <button
                  type="button"
                  class="pf2e-roll-btn primary"
                  @click="castNpcSpell(sp)"
                >
                  {{ t('pf2e.character.cast') }}
                </button>
                <DuiIconButton
                  v-if="ctx.placeTemplate && templateOfSpell(sp)"
                  icon="target"
                  size="sm"
                  :label="t('pf2e.character.placeTemplate')"
                  @click="ctx.placeTemplate(templateOfSpell(sp)!)"
                />
                <DuiIconButton
                  icon="message-square"
                  size="sm"
                  :label="t('pf2e.common.toChat')"
                  @click="postAbility(sp)"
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

        <!-- TAB 3: INVENTORY & TRANSFER TO LOOT -->
        <div v-else-if="activeTab === 'inventory'" class="pf2e-scroll">
          <div class="pf2e-card">
            <div class="pf2e-card-head">
              <span>{{ `${t('pf2e.loot.coins')} (${formatCoinsLabel(rawSys.coins, loc)})` }}</span>
              <DuiButton
                v-if="ctx.editable"
                variant="secondary"
                icon="library"
                size="sm"
                @click="ctx.openCompendium({ tab: 'equipment' })"
              >
                {{ t('pf2e.character.addGear') }}
              </DuiButton>
            </div>
            <div v-if="ctx.editable && ctx.updateWorldActor" class="pf2e-row">
              <DuiSelect
                v-model="transferTargetId"
                :options="transferTargetOptions"
                size="sm"
                data-testid="pf2e-npc-loot-target"
              />
              <DuiButton
                variant="primary"
                size="sm"
                :disabled="!transferTargetId"
                data-testid="pf2e-npc-transfer-all-btn"
                @click="transferAllLoot"
              >
                {{ t('pf2e.npc.transferAllLoot') }}
              </DuiButton>
            </div>
          </div>

          <div class="pf2e-card">
            <div class="pf2e-card-head">
              {{ `${t('pf2e.character.inventory')} (${inventoryItems.length})` }}
            </div>
            <p v-if="inventoryItems.length === 0" class="pf2e-muted">
              {{ t('pf2e.character.inventoryIsEmpty') }}
            </p>
            <div v-for="it in inventoryItems" :key="it.id" class="pf2e-list-item">
              <div class="pf2e-list-main">
                <img
                  :src="resolvePf2eIcon(it.img, it.type)"
                  :alt="it.name"
                  class="pf2e-entity-icon"
                  loading="lazy"
                />
                <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(it)">
                  {{ it.name }}
                </button>
                <span class="pf2e-muted">{{ `×${Number(it.system?.['quantity'] ?? 1)}` }}</span>
              </div>
              <div class="pf2e-row">
                <DuiButton
                  v-if="ctx.editable && transferTargetId"
                  variant="secondary"
                  size="sm"
                  @click="transferSingleItem(it)"
                >
                  {{ t('pf2e.npc.transferItem') }}
                </DuiButton>
                <DuiIconButton
                  icon="message-square"
                  size="sm"
                  :label="t('pf2e.common.toChat')"
                  @click="postAbility(it)"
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

        <!-- TAB 4: EFFECTS & CONDITIONS -->
        <div v-else-if="activeTab === 'effects'" class="pf2e-scroll">
          <div class="pf2e-card">
            <div class="pf2e-card-head">
              <span>{{ `${t('pf2e.browser.conditions')} (${activeConditions.length})` }}</span>
              <div v-if="ctx.editable" class="pf2e-row">
                <DuiSelect v-model="newCondSlug" :options="conditionOptions" size="sm" />
                <DuiButton variant="secondary" icon="plus" size="sm" @click="addCondition">
                  {{ t('pf2e.common.add') }}
                </DuiButton>
              </div>
            </div>
            <div class="pf2e-conditions-row">
              <div v-for="c in activeConditions" :key="c.slug" class="pf2e-cond-chip">
                <img :src="c.icon" :alt="c.label" class="pns-cond-icon" loading="lazy" />
                <strong>{{ c.label }}</strong>
                <DuiBadge v-if="c.value !== null" tone="danger">{{ c.value }}</DuiBadge>
                <template v-if="ctx.editable">
                  <button
                    v-if="c.valued"
                    type="button"
                    class="pf2e-cond-btn"
                    @click="stepCondition(c.slug, -1, c.maxValue)"
                  >
                    -
                  </button>
                  <button
                    v-if="c.valued"
                    type="button"
                    class="pf2e-cond-btn"
                    @click="stepCondition(c.slug, 1, c.maxValue)"
                  >
                    +
                  </button>
                  <button
                    type="button"
                    class="pf2e-cond-btn"
                    @click="stepCondition(c.slug, -99, c.maxValue)"
                  >
                    ×
                  </button>
                </template>
              </div>
              <span v-if="activeConditions.length === 0" class="pf2e-muted">
                {{ t('pf2e.character.noActiveConditions') }}
              </span>
            </div>
          </div>

          <div class="pf2e-card">
            <div class="pf2e-card-head">
              <span>{{ `${t('pf2e.character.effects')} (${effectItems.length})` }}</span>
            </div>
            <p v-if="effectItems.length === 0" class="pf2e-muted">
              {{ t('pf2e.character.noActiveEffects') }}
            </p>
            <div v-for="ef in effectItems" :key="ef.id" class="pf2e-list-item">
              <div class="pf2e-list-main">
                <img
                  :src="resolvePf2eIcon(ef.img, ef.type)"
                  :alt="ef.name"
                  class="pf2e-entity-icon"
                  loading="lazy"
                />
                <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(ef)">
                  {{ ef.name }}
                </button>
              </div>
              <div class="pf2e-row">
                <DuiCheckbox
                  v-if="ef.type === 'effect'"
                  :model-value="
                    Boolean((ef.system?.['duration'] as { sustained?: boolean } | undefined)?.sustained)
                  "
                  :disabled="!ctx.editable"
                  :label="t('pf2e.item.sustained')"
                  @update:model-value="toggleEffectSustained(ef, $event)"
                />
                <DuiIconButton
                  v-if="ctx.editable"
                  icon="trash-2"
                  size="sm"
                  :label="t('pf2e.common.delete')"
                  @click="ctx.deleteEmbeddedItem(ef.id)"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- TAB 5: NOTES (TipTap + GM Secrets) -->
        <div v-else class="pf2e-scroll">
          <div class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.npc.description') }}</div>
            <DuiTextField
              v-if="editing && ctx.editable"
              :model-value="rawSys.details.blurb"
              :label="t('pf2e.npc.blurb')"
              size="sm"
              @update:model-value="patchDetails({ blurb: $event })"
            />
            <p v-else-if="rawSys.details.blurb" class="pf2e-muted">{{ rawSys.details.blurb }}</p>

            <template v-if="editing && ctx.editable">
              <component
                :is="ctx.richTextEditor"
                v-if="ctx.richTextEditor"
                :model-value="rawSys.details.publicNotes"
                @update:model-value="patchDetails({ publicNotes: $event })"
              />
              <DuiTextArea
                v-else
                :model-value="rawSys.details.publicNotes"
                :rows="5"
                @update:model-value="patchDetails({ publicNotes: $event })"
              />
            </template>
            <template v-else>
              <DuiEnrichedText
                v-if="rawSys.details.publicNotes.trim()"
                :content="rawSys.details.publicNotes"
                :is-gm="ctx.isGm"
              />
              <p v-else class="pf2e-muted">—</p>
            </template>
          </div>

          <div v-if="ctx.isGm" class="pf2e-card" data-testid="pf2e-npc-gm-notes">
            <div class="pf2e-card-head">{{ t('pf2e.character.gmNotes') }}</div>
            <template v-if="editing && ctx.editable">
              <component
                :is="ctx.richTextEditor"
                v-if="ctx.richTextEditor"
                :model-value="preparedNpc.gmNotes"
                @update:model-value="ctx.updateDocument({ gmNotes: $event })"
              />
              <DuiTextArea
                v-else
                :model-value="preparedNpc.gmNotes"
                :rows="4"
                @update:model-value="ctx.updateDocument({ gmNotes: $event })"
              />
            </template>
            <template v-else>
              <DuiEnrichedText
                v-if="preparedNpc.gmNotes.trim()"
                :content="preparedNpc.gmNotes"
                :is-gm="true"
              />
              <p v-else class="pf2e-muted">—</p>
            </template>
          </div>
        </div>
      </DuiTabs>
    </div>
  </div>
</template>

<style scoped>
.pns-portrait-btn {
  padding: 0;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  cursor: pointer;
  flex: none;
  overflow: hidden;
  line-height: 0;
}

.pns-portrait-btn:disabled {
  cursor: default;
}

.pns-attr {
  align-items: center;
  text-align: center;
}

.pns-strike-card {
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}

.pns-full {
  width: 100%;
}

.pns-effects-bar {
  padding-top: 5px;
  border-top: 1px dashed var(--dui-divider);
}

.pns-ability-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pns-expanded-desc {
  padding: 6px 10px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  font-size: 0.8rem;
}

.pns-cond-icon {
  width: 18px;
  height: 18px;
  border-radius: 3px;
  object-fit: cover;
}
</style>
