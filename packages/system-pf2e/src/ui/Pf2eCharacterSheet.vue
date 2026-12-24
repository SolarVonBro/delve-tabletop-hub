<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, DuiTabs, pushToast, type TabItem, useI18n } from '@delve/ui';
import type {
  AttributeSlug,
  DamageType,
  MagicTradition,
  SaveType,
} from '../constants/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { consumeWeaponAmmo, weaponAmmoState } from '../inventory/index.js';
import {
  evaluateAfflictionSave,
  restForTheNight,
  rollRecoveryCheck,
  spendHeroPointsToStabilize,
  type AfflictionState,
  type VitalsState,
} from '../combat/index.js';
import {
  heightenSpell,
  type SpellDefinitionInput,
  type SpellHeighteningConfig,
} from '../magic/index.js';
import {
  prepareCharacterData,
  type CharacterDerivedData,
  type PreparedWeaponStrike,
} from '../actors/index.js';
import { CharacterSystemSchema, type CharacterSystemData } from '../schemas/index.js';
import { formatCheckFormula, type RollInspectionReport } from '../rules/modifiers/index.js';
import {
  extractTemplateFromText,
  formatSigned,
  getSaveLabel,
  reportToSheetModifiers,
} from './pf2eSheetHelpers.js';
import type { AttributeBoostMatrix } from './character/characterSheetData.js';
import Pf2eCharacterHeader from './character/Pf2eCharacterHeader.vue';
import Pf2eAttributeBuilderModal from './character/Pf2eAttributeBuilderModal.vue';
import Pf2eCharCharacterTab from './character/Pf2eCharCharacterTab.vue';
import Pf2eCharActionsTab from './character/Pf2eCharActionsTab.vue';
import Pf2eCharInventoryTab from './character/Pf2eCharInventoryTab.vue';
import Pf2eCharSpellcastingTab from './character/Pf2eCharSpellcastingTab.vue';
import Pf2eCharCraftingTab from './character/Pf2eCharCraftingTab.vue';
import Pf2eCharProficienciesTab from './character/Pf2eCharProficienciesTab.vue';
import Pf2eCharFeatsTab from './character/Pf2eCharFeatsTab.vue';
import Pf2eCharEffectsTab from './character/Pf2eCharEffectsTab.vue';
import Pf2eCharBiographyTab from './character/Pf2eCharBiographyTab.vue';

const DELVE_DRAG_MIME = 'application/x-delve-drag';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const activeTab = ref('actions');
const abcOpen = ref(false);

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

const extraTabs = computed(() => props.ctx.getExtraTabs());

const tabs = computed<TabItem[]>(() => [
  { id: 'character', label: t('pf2e.character.tabs.character'), icon: 'user' },
  { id: 'actions', label: t('pf2e.character.actions'), icon: 'swords' },
  { id: 'inventory', label: t('pf2e.character.inventory'), icon: 'backpack' },
  { id: 'spells', label: t('pf2e.common.spells'), icon: 'sparkles' },
  { id: 'crafting', label: t('pf2e.character.craftingTab'), icon: 'hammer' },
  { id: 'proficiencies', label: t('pf2e.character.proficienciesTab'), icon: 'compass' },
  { id: 'feats', label: t('pf2e.common.feats'), icon: 'crown' },
  { id: 'effects', label: t('pf2e.character.effects'), icon: 'flame' },
  { id: 'biography', label: t('pf2e.character.biography'), icon: 'book-open' },
  ...extraTabs.value.map((et) => ({
    id: et.id,
    label: et.label,
    icon: et.icon,
  })),
]);

const spellEntries = computed(() =>
  (preparedActor.value?.items ?? []).filter((i) => i.type === 'spellcastingEntry'),
);

const gradualAbilityBoosts = computed(() =>
  Boolean(props.ctx.getSystemSetting?.('gradualAbilityBoosts')),
);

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

function patchConditions(patch: Record<string, number | boolean | null>): void {
  if (!props.ctx.editable) return;
  const next = { ...rawSys.value.conditions };
  for (const [slug, val] of Object.entries(patch)) {
    if (val === null || val === false || (typeof val === 'number' && val <= 0)) {
      delete next[slug];
    } else {
      next[slug] = val;
    }
  }
  patchSystem({ conditions: next });
}

function applyAbcBuilder(payload: {
  matrix: AttributeBoostMatrix;
  abilities: Record<AttributeSlug, number>;
}): void {
  if (!props.ctx.editable) return;
  patchSystem({
    abilities: payload.abilities,
    build: { ...rawSys.value.build, attributeBoosts: payload.matrix },
  });
}

function toggleRaiseShield(): void {
  if (!props.ctx.editable || !derived.value?.shield) return;
  const shield = preparedActor.value?.items.find((i) => i.id === derived.value?.shield?.itemId);
  if (!shield) return;
  props.ctx.updateEmbeddedItem(shield.id, {
    system: { ...shield.system, raised: !derived.value.shield.raised },
  });
}

function adjustShieldHp(nextHp: number): void {
  if (!props.ctx.editable || !derived.value?.shield) return;
  const shield = preparedActor.value?.items.find((i) => i.id === derived.value?.shield?.itemId);
  if (!shield) return;
  const hpObj = (shield.system?.['hp'] as { value: number; max: number } | undefined) ?? {
    value: derived.value.shield.hp,
    max: derived.value.shield.maxHp,
  };
  const clamped = Math.max(0, Math.min(hpObj.max, Math.trunc(nextHp)));
  props.ctx.updateEmbeddedItem(shield.id, {
    system: { ...shield.system, hp: { ...hpObj, value: clamped } },
  });
}

function currentVitalsState(): VitalsState {
  const conds = rawSys.value.conditions;
  return {
    hp: derived.value?.currentHp ?? 0,
    maxHp: derived.value?.maxHp ?? 1,
    tempHp: derived.value?.tempHp ?? 0,
    dying: typeof conds['dying'] === 'number' ? conds['dying'] : 0,
    wounded: typeof conds['wounded'] === 'number' ? conds['wounded'] : 0,
    doomed: typeof conds['doomed'] === 'number' ? conds['doomed'] : 0,
    heroPoints: rawSys.value.attributes.heroPoints.value,
    unconscious: Boolean(conds['unconscious']),
  };
}

function handleRecoveryCheck(): void {
  if (!props.ctx.editable || !preparedActor.value) return;
  const res = rollRecoveryCheck(currentVitalsState());
  patchConditions({
    dying: res.vitals.dying > 0 ? res.vitals.dying : null,
    wounded: res.vitals.wounded > 0 ? res.vitals.wounded : null,
  });
  const outcomeKey = res.isDead
    ? 'pf2e.character.recoveryDead'
    : res.stabilized
      ? 'pf2e.character.recoveryStabilized'
      : 'pf2e.character.recoveryUpdate';
  props.ctx.postChatCard({
    title: t('pf2e.character.recoveryCheck', { dc: res.dc }),
    subtitle: `${res.rolled} vs ${t('pf2e.common.dc')} ${res.dc} · ${t(`pf2e.character.degrees.${res.degree}`)}`,
    content: t(outcomeKey, { dying: res.vitals.dying, wounded: res.vitals.wounded }),
    speakerAlias: preparedActor.value.name,
  });
}

function handleHeroicRecovery(): void {
  if (!props.ctx.editable || !preparedActor.value) return;
  const res = spendHeroPointsToStabilize(currentVitalsState());
  if (!res.ok) return;
  const nextConds = { ...rawSys.value.conditions };
  delete nextConds['dying'];
  patchSystem({
    conditions: nextConds,
    attributes: {
      ...rawSys.value.attributes,
      heroPoints: { ...rawSys.value.attributes.heroPoints, value: 0 },
    },
  });
  props.ctx.postChatCard({
    title: t('pf2e.character.heroicRecovery'),
    content: t('pf2e.character.heroicRecoveryDone'),
    speakerAlias: preparedActor.value.name,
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

function sendSummaryToChat(): void {
  if (!preparedActor.value || !derived.value) return;
  const d = derived.value;
  const anc = preparedActor.value.items.find((i) => i.type === 'ancestry')?.name;
  const cls = preparedActor.value.items.find((i) => i.type === 'class')?.name;
  const subtitle = [
    `${t('pf2e.common.lv')} ${d.level}`,
    anc,
    cls,
  ]
    .filter(Boolean)
    .join(' · ');
  const lines = [
    `${t('pf2e.common.hp')}: ${d.currentHp}/${d.maxHp}${d.tempHp > 0 ? ` (+${d.tempHp})` : ''} · ${t('pf2e.common.ac')}: ${d.ac.dc}`,
    `${t('pf2e.common.perception')}: ${formatSigned(d.perception.totalModifier)} · ${t('pf2e.character.classDc')}: ${d.classDC.dc}`,
    `${getSaveLabel('fortitude', loc.value)} ${formatSigned(d.saves.fortitude.totalModifier)} · ${getSaveLabel('reflex', loc.value)} ${formatSigned(d.saves.reflex.totalModifier)} · ${getSaveLabel('will', loc.value)} ${formatSigned(d.saves.will.totalModifier)}`,
  ];
  props.ctx.postChatCard({
    title: preparedActor.value.name,
    subtitle,
    content: lines.join('\n'),
    img: preparedActor.value.img || undefined,
    speakerAlias: preparedActor.value.name,
  });
}

function handleAfflictionSave(aff: ItemDocument): void {
  if (!preparedActor.value || !derived.value) return;
  const saveType = ((aff.system?.['saveType'] as SaveType | undefined) ?? 'fortitude');
  const saveDC = Number(aff.system?.['saveDC'] ?? 15);
  const saveMod = derived.value.saves[saveType].totalModifier;
  const rawStages = Array.isArray(aff.system?.['stages'])
    ? (aff.system['stages'] as Array<{
        stage?: number;
        damage?: string;
        conditions?: string[];
        description?: string;
      }>)
    : [];
  const stages =
    rawStages.length > 0
      ? rawStages.map((st, idx) => ({
          stage: st.stage ?? idx + 1,
          durationSeconds: 6,
          damage: st.damage,
          conditions: st.conditions,
          description: st.description,
        }))
      : [{ stage: 1, durationSeconds: 6 }];
  const state: AfflictionState = {
    id: aff.id,
    name: aff.name,
    category:
      (aff.system?.['category'] as 'disease' | 'poison' | 'curse' | undefined) ?? 'poison',
    saveType,
    saveDC,
    onsetRemainingSeconds: 0,
    stage: Math.max(0, Number(aff.system?.['stage'] ?? 1)),
    stageRemainingSeconds: 6,
    virulentSuccesses: 0,
    stages,
  };
  const outcome = evaluateAfflictionSave(state, saveMod);
  if (props.ctx.editable) {
    props.ctx.updateEmbeddedItem(aff.id, {
      system: { ...aff.system, stage: outcome.newStage },
    });
  }
  const summaryKey = outcome.cured
    ? 'pf2e.character.afflictionCured'
    : 'pf2e.character.afflictionStageChange';
  props.ctx.postChatCard({
    title: `${aff.name} — ${getSaveLabel(saveType, loc.value)}`,
    subtitle: `${outcome.total} vs ${t('pf2e.common.dc')} ${saveDC} · ${t(`pf2e.character.degrees.${outcome.degree}`)}`,
    content: t(summaryKey, { prev: outcome.previousStage, next: outcome.newStage }),
    damageFormula: outcome.activeStageSpec?.damage || undefined,
    img: resolvePf2eIcon(aff.img, 'affliction'),
    speakerAlias: preparedActor.value.name,
  });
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

/** Takes the ammunition of one attack; `false` when there is none, and the attack is not made. */
function spendStrikeAmmo(strike: PreparedWeaponStrike): boolean {
  if (strike.usingThrown) return true;
  const items = props.ctx.getRawDocument()?.items ?? [];
  const weapon = items.find((it) => it.id === strike.itemId);
  const ammo = weapon ? weaponAmmoState(weapon, items) : null;
  if (!ammo || ammo.builtIn) return true;
  const next = consumeWeaponAmmo(items, strike.itemId, strike.usingDoubleBarrel);
  if (!next) {
    pushToast({
      tone: 'warning',
      title: t(ammo.requiresReload ? 'pf2e.character.notLoaded' : 'pf2e.character.noAmmoLeft'),
    });
    return false;
  }
  if (props.ctx.editable) props.ctx.updateDocument({ items: next });
  return true;
}

function rollStrikeAttack(
  strike: PreparedWeaponStrike,
  mapIndex: 0 | 1 | 2,
  ev?: MouseEvent,
): void {
  if (!preparedActor.value) return;
  if (!spendStrikeAmmo(strike)) return;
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

function castSpell(
  spell: ItemDocument,
  entryIdx: number,
  requestedRank?: number,
  ev?: MouseEvent,
): void {
  if (!preparedActor.value || !derived.value) return;
  const sys = spell.system ?? {};
  const baseRank = Math.max(1, Math.min(10, Number(sys['rank'] ?? 1)));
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
  const spellDef: SpellDefinitionInput = {
    id: spell.id,
    slug: String(sys['slug'] ?? spell.id),
    name: spell.name,
    baseRank,
    traditions: Array.isArray(sys['traditions']) ? (sys['traditions'] as MagicTradition[]) : [],
    isCantrip: Boolean(sys['isCantrip']),
    isFocus: Boolean(sys['isFocus']),
    damageFormula: String(sys['damageFormula'] ?? ''),
    damageType: (sys['damageType'] as DamageType | null | undefined) ?? null,
    heightening,
  };
  const heightened = heightenSpell(spellDef, requestedRank, derived.value.level);
  const castRank = heightened.castRank;
  const dmg = heightened.damageFormula;
  const defense = sys['defenseSave'] as SaveType | null | undefined;
  const sc = derived.value.spellcasting[entryIdx];
  const traits = Array.isArray((sys['traits'] as { value?: string[] } | undefined)?.value)
    ? (sys['traits'] as { value: string[] }).value
    : [];

  // Decrement focus point or spell slot of castRank
  const entryItem = spellEntries.value[entryIdx];
  if (props.ctx.editable && sys['isFocus']) {
    const fp = rawSys.value.attributes.focusPoints;
    if (fp.value > 0) {
      patchAttributes({ focusPoints: { ...fp, value: fp.value - 1 } });
    }
  } else if (props.ctx.editable && entryItem && !sys['isCantrip'] && !sys['isFocus']) {
    const slots = {
      ...((entryItem.system?.['slots'] as
        Record<string, { value: number; max: number }> | undefined) ?? {}),
    };
    const key = String(castRank);
    if (slots[key] && slots[key]!.value > 0) {
      slots[key] = { ...slots[key]!, value: slots[key]!.value - 1 };
      props.ctx.updateEmbeddedItem(entryItem.id, {
        system: { ...entryItem.system, slots },
      });
    }
  }

  const desc = typeof sys['description'] === 'string' ? sys['description'] : '';
  const damageType =
    typeof sys['damageType'] === 'string' && sys['damageType'] ? sys['damageType'] : undefined;
  const actionCost = (sys['time'] as string | number | undefined) ?? '2';
  const spellImg = resolvePf2eIcon(spell.img, 'spell');
  const template = extractTemplateFromText(desc);

  if (sc && !defense && traits.includes('attack')) {
    props.ctx.roll({
      label: `${spell.name} (${t('pf2e.character.rank')} ${castRank})`,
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
      title: `${spell.name} (${t('pf2e.character.rank')} ${castRank})`,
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

function writeSheetDrag(ev: DragEvent, payload: Record<string, unknown>): void {
  if (!ev.dataTransfer) return;
  const json = JSON.stringify(payload);
  ev.dataTransfer.setData(DELVE_DRAG_MIME, json);
  ev.dataTransfer.setData('text/plain', json);
  ev.dataTransfer.effectAllowed = 'copy';
}

function onDragStrike(ev: DragEvent, strike: PreparedWeaponStrike): void {
  if (!preparedActor.value) return;
  const item = preparedActor.value.items.find((i) => i.id === strike.itemId);
  writeSheetDrag(ev, {
    kind: 'SystemAction',
    id: `pf2e-strike-${strike.itemId}`,
    name: strike.name,
    img: resolvePf2eIcon(item?.img, 'weapon'),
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
    img: resolvePf2eIcon(item.img, item.type),
    actorId: preparedActor.value.id,
    itemId: item.id,
    actionKind,
    damageFormula: dmg,
    subtitle: item.type,
  });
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
    // ignore malformed drops
  }
}
</script>

<template>
  <div
    v-if="preparedActor && derived"
    class="pf2e-sheet"
    @dragover.prevent
    @drop.prevent="onDropSheet"
  >
    <!-- Fixed Remaster Header -->
    <Pf2eCharacterHeader
      :ctx="ctx"
      :actor="preparedActor"
      :raw-sys="rawSys"
      :derived="derived"
      :locale="loc"
      @patch-details="patchDetails"
      @patch-attributes="patchAttributes"
      @patch-conditions="patchConditions"
      @toggle-shield="toggleRaiseShield"
      @adjust-shield-hp="adjustShieldHp"
      @rest="handleRest"
      @roll-report="rollReport"
      @roll-recovery="handleRecoveryCheck"
      @heroic-recovery="handleHeroicRecovery"
      @send-summary="sendSummaryToChat"
    />

    <!-- Limited Access Guard -->
    <div v-if="ctx.isLimited" class="pf2e-limited">
      <DuiIcon name="lock" :size="28" />
      <strong>{{ t('pf2e.character.limitedAccess') }}</strong>
      <p>{{ t('pf2e.character.limitedNotice') }}</p>
    </div>

    <!-- 9-Tab Body -->
    <div v-else class="pf2e-body">
      <DuiTabs v-model="activeTab" :tabs="tabs" :label="preparedActor.name">
        <!-- 1. Character -->
        <Pf2eCharCharacterTab
          v-if="activeTab === 'character'"
          :ctx="ctx"
          :raw-sys="rawSys"
          :derived="derived"
          :locale="loc"
          @open-abc="abcOpen = true"
          @patch-system="patchSystem"
          @patch-details="patchDetails"
          @patch-attributes="patchAttributes"
        />

        <!-- 2. Actions -->
        <Pf2eCharActionsTab
          v-else-if="activeTab === 'actions'"
          :ctx="ctx"
          :actor="preparedActor"
          :raw-sys="rawSys"
          :derived="derived"
          :locale="loc"
          @patch-system="patchSystem"
          @roll-strike="rollStrikeAttack"
          @roll-strike-damage="rollStrikeDamage"
          @post-strike="postStrikeToChat"
          @drag-strike="onDragStrike"
          @roll-report="rollReport"
          @post-item="postItemToChat"
          @drag-item="onDragSheetItem"
        />

        <!-- 3. Inventory -->
        <Pf2eCharInventoryTab
          v-else-if="activeTab === 'inventory'"
          :ctx="ctx"
          :actor="preparedActor"
          :raw-sys="rawSys"
          :derived="derived"
          :locale="loc"
          @patch-system="patchSystem"
          @post-item="postItemToChat"
          @drag-item="onDragSheetItem"
        />

        <!-- 4. Spellcasting -->
        <Pf2eCharSpellcastingTab
          v-else-if="activeTab === 'spells'"
          :ctx="ctx"
          :actor="preparedActor"
          :raw-sys="rawSys"
          :derived="derived"
          :locale="loc"
          @patch-attributes="patchAttributes"
          @roll-report="rollReport"
          @cast-spell="castSpell"
          @post-item="postItemToChat"
          @drag-item="onDragSheetItem"
        />

        <!-- 5. Crafting -->
        <Pf2eCharCraftingTab
          v-else-if="activeTab === 'crafting'"
          :ctx="ctx"
          :actor="preparedActor"
          :raw-sys="rawSys"
          :derived="derived"
          :locale="loc"
          @patch-system="patchSystem"
          @roll-report="rollReport"
        />

        <!-- 6. Proficiencies -->
        <Pf2eCharProficienciesTab
          v-else-if="activeTab === 'proficiencies'"
          :ctx="ctx"
          :actor="preparedActor"
          :raw-sys="rawSys"
          :derived="derived"
          :locale="loc"
          @patch-system="patchSystem"
          @roll-report="rollReport"
        />

        <!-- 7. Feats -->
        <Pf2eCharFeatsTab
          v-else-if="activeTab === 'feats'"
          :ctx="ctx"
          :actor="preparedActor"
          :raw-sys="rawSys"
          :derived="derived"
          :locale="loc"
          @post-item="postItemToChat"
          @drag-item="onDragSheetItem"
        />

        <!-- 8. Effects -->
        <Pf2eCharEffectsTab
          v-else-if="activeTab === 'effects'"
          :ctx="ctx"
          :actor="preparedActor"
          :raw-sys="rawSys"
          :derived="derived"
          :locale="loc"
          @patch-system="patchSystem"
          @patch-conditions="patchConditions"
          @post-item="postItemToChat"
          @roll-affliction-save="handleAfflictionSave"
        />

        <!-- 9. Biography -->
        <Pf2eCharBiographyTab
          v-else-if="activeTab === 'biography'"
          :ctx="ctx"
          :actor="preparedActor"
          :raw-sys="rawSys"
          :locale="loc"
          @patch-details="patchDetails"
        />

        <!-- Plugin Extra Tabs -->
        <template v-for="et in extraTabs" :key="et.id">
          <div v-if="activeTab === et.id" class="pf2e-scroll">
            <component
              :is="et.render(preparedActor as unknown as Record<string, unknown>)"
              v-if="et.render"
              :ctx="ctx"
            />
          </div>
        </template>
      </DuiTabs>
    </div>

    <!-- ABC Attribute Builder Modal -->
    <Pf2eAttributeBuilderModal
      v-model:open="abcOpen"
      :level="derived.level"
      :locale="loc"
      :matrix="rawSys.build.attributeBoosts"
      :current-abilities="rawSys.abilities"
      :apex-attr="derived.apexApplied"
      :gradual-ability-boosts="gradualAbilityBoosts"
      @apply="applyAbcBuilder"
    />
  </div>
</template>
