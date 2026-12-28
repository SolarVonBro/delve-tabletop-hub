<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiTabs, type TabItem, useI18n } from '@delve/ui';
import { prepareNpcData, type NpcDerivedData } from '../actors/index.js';
import { NpcSystemSchema, type NpcSystemData } from '../schemas/index.js';
import type { RollInspectionReport } from '../rules/modifiers/index.js';
import Pf2eCharEffectsTab from './character/Pf2eCharEffectsTab.vue';
import Pf2eCharInventoryTab from './character/Pf2eCharInventoryTab.vue';
import Pf2eNpcBody from './npc/Pf2eNpcBody.vue';
import Pf2eNpcHeader from './npc/Pf2eNpcHeader.vue';
import Pf2eNpcLimited from './npc/Pf2eNpcLimited.vue';
import Pf2eNpcMainTab from './npc/Pf2eNpcMainTab.vue';
import Pf2eNpcNotesTab from './npc/Pf2eNpcNotesTab.vue';
import Pf2eNpcSidebar from './npc/Pf2eNpcSidebar.vue';
import Pf2eNpcSpellsTab from './npc/Pf2eNpcSpellsTab.vue';
import type { SheetDragPayload } from './npc/npcSheet.js';
import { reportToSheetModifiers, withConditions, type ConditionPatch } from './pf2eSheetHelpers.js';
import { rec } from '../hud/shared.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { useSheetDrag } from './sheetDrag.js';
import { actOnSheet, checkOfReport } from './sheetRolls.js';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const activeTab = ref('main');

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

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function patchDetails(patch: Record<string, unknown>): void {
  const details: Record<string, unknown> = { ...rawSys.value.details, ...patch };
  // A side that is not chosen depends on who owns the creature: it stays not chosen
  const own = rec(props.ctx.getRawDocument()?.system.details);
  if (own.alliance === undefined) delete details.alliance;
  patchSystem({ details });
}

function patchAttributes(patch: Record<string, unknown>): void {
  patchSystem({ attributes: { ...rawSys.value.attributes, ...patch } });
}

const patchConditions = (patch: ConditionPatch): void =>
  patchSystem({ conditions: withConditions(rawSys.value.conditions, patch) });

function rollReport(
  report: RollInspectionReport,
  label: string,
  kind: 'check' | 'save' | 'skill',
  ev?: MouseEvent,
  options?: string[],
): void {
  if (!preparedNpc.value || props.ctx.isCompendiumPreview) return;
  const check = checkOfReport(preparedNpc.value, report);
  props.ctx.roll({
    label,
    formula: report.formula,
    kind,
    modifiers: reportToSheetModifiers(report, loc.value),
    check: check && options ? { ...check, options } : check,
    skipDialog: ev?.shiftKey,
    speakerAlias: preparedNpc.value.name,
  });
}

const postItem = (item: ItemDocument): void => actOnSheet(props.ctx, `item-to-chat:${item.id}`);

function rollSpellAttack(entryId: string, ev?: MouseEvent): void {
  if (props.ctx.isCompendiumPreview) return;
  const report = derived.value?.spellcasting.find((it) => it.entryId === entryId)?.spellAttack;
  if (!report || !preparedNpc.value) return;
  props.ctx.roll({
    label: `${preparedNpc.value.name} — ${t('pf2e.character.spellAttack')}`,
    formula: report.formula,
    kind: 'spell',
    modifiers: reportToSheetModifiers(report, loc.value),
    check: { action: 'spell-attack', item: entryId },
    skipDialog: ev?.shiftKey,
    speakerAlias: preparedNpc.value.name,
  });
}

const { dragCard, dragItem, dropSheet, dropGear } = useSheetDrag(() => props.ctx, preparedNpc);

/** Attacks and actions of the first tab, told apart by their icons. */
const dragRow = (ev: DragEvent, { type, img, ...row }: SheetDragPayload): void =>
  dragCard(ev, { ...row, img: resolvePf2eIcon(img, type) });
</script>

<template>
  <div
    v-if="preparedNpc && derived"
    class="pf2e-sheet"
    @dragover.prevent
    @drop.prevent.stop="dropSheet"
  >
    <Pf2eNpcBody
      v-if="ctx.isLootable && !ctx.editable"
      :ctx="ctx"
      :actor="preparedNpc"
      :derived="derived"
      :locale="loc"
      @drag-item="dragItem"
      @drop-gear="dropGear"
    />
    <Pf2eNpcLimited
      v-else-if="ctx.isLimited"
      :ctx="ctx"
      :actor="preparedNpc"
      :raw-sys="rawSys"
      :locale="loc"
    />

    <div v-else class="columns">
      <Pf2eNpcSidebar
        :ctx="ctx"
        :actor="preparedNpc"
        :raw-sys="rawSys"
        :derived="derived"
        :locale="loc"
        @patch-attributes="patchAttributes"
        @roll-report="rollReport"
      />
      <div class="main">
        <Pf2eNpcHeader
          :ctx="ctx"
          :actor="preparedNpc"
          :raw-sys="rawSys"
          :derived="derived"
          :locale="loc"
          @patch-system="patchSystem"
          @patch-details="patchDetails"
        />
        <div class="pf2e-body">
          <DuiTabs v-model="activeTab" :tabs="tabs" :label="preparedNpc.name">
            <Pf2eNpcMainTab
              v-if="activeTab === 'main'"
              :ctx="ctx"
              :actor="preparedNpc"
              :raw-sys="rawSys"
              :derived="derived"
              :locale="loc"
              @patch-system="patchSystem"
              @patch-details="patchDetails"
              @patch-attributes="patchAttributes"
              @roll-report="rollReport"
              @drag="dragRow"
            />

            <Pf2eNpcSpellsTab
              v-else-if="activeTab === 'spells'"
              :ctx="ctx"
              :actor="preparedNpc"
              :raw-sys="rawSys"
              :derived="derived"
              :locale="loc"
              @patch-attributes="patchAttributes"
              @attack="rollSpellAttack"
              @drag-item="dragItem"
              @drag-card="dragCard"
            />
            <Pf2eCharInventoryTab
              v-else-if="activeTab === 'inventory'"
              :ctx="ctx"
              :actor="preparedNpc"
              :derived="derived"
              :locale="loc"
              @drag-item="dragItem"
              @drop-gear="dropGear"
            />
            <Pf2eCharEffectsTab
              v-else-if="activeTab === 'effects'"
              :ctx="ctx"
              :actor="preparedNpc"
              :raw-sys="rawSys"
              :locale="loc"
              @patch-conditions="patchConditions"
              @post-item="postItem"
            />
            <Pf2eNpcNotesTab
              v-else
              :ctx="ctx"
              :actor="preparedNpc"
              :details="rawSys.details"
              @patch-details="patchDetails"
            />
          </DuiTabs>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.columns {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}

.main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
}
</style>
