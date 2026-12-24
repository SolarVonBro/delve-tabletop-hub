<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, DuiTabs, confirmDialog, type TabItem, useI18n } from '@delve/ui';
import type { AttributeSlug } from '../constants/index.js';
import { restCard, restForTheNight } from '../hud/rest.js';
import {
  actOnSheet,
  checkOfReport,
  rollStrikeDamageOnSheet,
  rollStrikeOnSheet,
} from './sheetRolls.js';
import { resolvePf2eIcon } from '../icons/index.js';
import {
  spendHeroPointsToStabilize,
  type VitalsState,
} from '../combat/index.js';
import { describeDamage } from '../damage/index.js';
import { spellBaseRank } from '../magic/index.js';
import {
  NO_ENTRY,
  prepareCharacterData,
  type CharacterDerivedData,
  type PreparedWeaponStrike,
} from '../actors/index.js';
import { CharacterSystemSchema, type CharacterSystemData } from '../schemas/index.js';
import type { RollInspectionReport } from '../rules/modifiers/index.js';
import {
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

async function handleRest(): Promise<void> {
  if (!props.ctx.editable || !preparedActor.value) return;
  const agreed = await confirmDialog({
    title: t('pf2e.character.restForTheNight'),
    message: t('pf2e.character.restPrompt'),
    confirmLabel: t('pf2e.character.restConfirm'),
  });
  const raw = props.ctx.getRawDocument();
  const rest = agreed && raw ? restForTheNight(raw, loc.value) : null;
  if (!rest) return;
  props.ctx.updateDocument({ items: rest.items, system: rest.system });
  props.ctx.postChatCard({
    ...restCard(preparedActor.value, rest, loc.value),
    speakerAlias: preparedActor.value.name,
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
    check: checkOfReport(preparedActor.value, report),
    skipDialog: ev?.shiftKey,
    speakerAlias: preparedActor.value.name,
  });
}

function rollStrikeAttack(
  strike: PreparedWeaponStrike,
  mapIndex: 0 | 1 | 2,
  ev?: MouseEvent,
): void {
  rollStrikeOnSheet(props.ctx, strike.itemId, mapIndex, loc.value, ev, strike.usingThrown);
}

function rollStrikeDamage(strike: PreparedWeaponStrike, critical: boolean, ev?: MouseEvent): void {
  rollStrikeDamageOnSheet(props.ctx, strike.itemId, critical, loc.value, ev, strike.usingThrown);
}

function postStrikeToChat(strike: PreparedWeaponStrike): void {
  actOnSheet(props.ctx, `strike-to-chat:${strike.itemId}${strike.usingThrown ? ':thrown' : ''}`);
}

function postItemToChat(item: ItemDocument): void {
  actOnSheet(props.ctx, `item-to-chat:${item.id}`);
}

function castSpell(
  spell: ItemDocument,
  entryIdx: number,
  requestedRank?: number,
  ev?: MouseEvent,
  slotIdx?: number,
): void {
  const entryId = spellEntries.value[entryIdx]?.id ?? NO_ENTRY;
  const slot = slotIdx === undefined ? '' : `:${slotIdx}`;
  actOnSheet(props.ctx, `cast:${entryId}:${spell.id}:${requestedRank ?? spellBaseRank(spell)}${slot}`, ev);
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
    subtitle: `${formatSigned(strike.attackModifier)} · ${describeDamage(strike.damage.typed, loc.value)}`,
  });
}

function onDragSheetItem(
  ev: DragEvent,
  item: ItemDocument,
  actionKind: 'spell' | 'item' | 'action',
): void {
  if (!preparedActor.value) return;
  writeSheetDrag(ev, {
    kind: 'SystemAction',
    id: `pf2e-${actionKind}-${item.id}`,
    name: item.name,
    img: resolvePf2eIcon(item.img, item.type),
    actorId: preparedActor.value.id,
    itemId: item.id,
    actionKind,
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
    @drop.prevent.stop="onDropSheet"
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
      @roll-initiative="actOnSheet(ctx, 'roll-initiative', $event)"
      @roll-recovery="actOnSheet(ctx, 'dying-recovery')"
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
          @roll-affliction-save="(item: ItemDocument) => actOnSheet(ctx, `affliction-save:${item.id}`)"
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
