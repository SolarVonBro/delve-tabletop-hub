<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, useI18n, vTooltip } from '@delve/ui';
import {
  prepareHazardData,
  type HazardDerivedData,
  type PreparedNpcStrike,
} from '../actors/index.js';
import { rec, sysOf } from '../hud/shared.js';
import { resolvePf2eIcon } from '../icons/index.js';
import type { RollInspectionReport } from '../rules/modifiers/index.js';
import {
  HazardSystemSchema,
  createPf2eItem,
  type HazardSystemData,
  type Pf2eCustomModifierData,
} from '../schemas/index.js';
import Pf2eActionRow from './character/Pf2eActionRow.vue';
import Pf2eRollToggles from './character/Pf2eRollToggles.vue';
import Pf2eHazardHeader from './hazard/Pf2eHazardHeader.vue';
import Pf2eHazardSidebar from './hazard/Pf2eHazardSidebar.vue';
import Pf2eNpcStrikeRow from './npc/Pf2eNpcStrikeRow.vue';
import Pf2eStatField from './npc/Pf2eStatField.vue';
import Pf2eModifierList from './Pf2eModifierList.vue';
import Pf2ePublicationCard from './Pf2ePublicationCard.vue';
import Pf2eRichField from './Pf2eRichField.vue';
import { formatBreakdownTooltip, reportToSheetModifiers } from './pf2eSheetHelpers.js';
import { useSheetDrag } from './sheetDrag.js';
import { checkOfReport } from './sheetRolls.js';

/** Simple and complex hazard sheet (`actors/hazard/sheet.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();
const { t } = useI18n();

const loc = computed(() => props.ctx.locale.value);
const prepared = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  return doc.system?.derived ? doc : prepareHazardData(doc);
});
const rawSys = computed<HazardSystemData>(() =>
  HazardSystemSchema.parse(prepared.value?.system ?? {}),
);
const derived = computed<HazardDerivedData | null>(
  () => (prepared.value?.system?.derived as HazardDerivedData | undefined) ?? null,
);

/** Lock-gated edit mode (`flags.pf2e.editMode`, `HazardSheetPF2e#editing`). */
const editing = computed(() => {
  void props.ctx.revision.value;
  if (!props.ctx.editable) return false;
  return rec(rec(props.ctx.getRawDocument()?.flags).pf2e).editMode === true;
});

function toggleEdit(): void {
  if (!props.ctx.editable) return;
  const own = props.ctx.getRawDocument();
  if (!own) return;
  const pf2e = rec(own.flags.pf2e);
  props.ctx.updateDocument({
    flags: { ...own.flags, pf2e: { ...pf2e, editMode: !editing.value } },
  });
}

/** Child rows and rich fields show edit/delete controls only while the sheet is unlocked. */
const editCtx = computed<SheetContext<ActorDocument>>(() =>
  Object.create(props.ctx, {
    editable: { get: () => editing.value, enumerable: true },
  }),
);

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

const patchDetails = (patch: Record<string, unknown>): void =>
  patchSystem({ details: { ...rawSys.value.details, ...patch } });

const patchAttributes = (patch: Record<string, unknown>): void =>
  patchSystem({ attributes: { ...rawSys.value.attributes, ...patch } });

const setModifiers = (customModifiers: Pf2eCustomModifierData[]): void =>
  patchSystem({ customModifiers });

// Stealth DC input writes `attributes.stealth.value = dc - 10` (or `null` when cleared)
const baseStealthDc = computed<number | null>(() =>
  rawSys.value.attributes.stealth.value !== null
    ? rawSys.value.attributes.stealth.value + 10
    : null,
);

function setStealthDc(dc: number | null): void {
  patchAttributes({
    stealth: { ...rawSys.value.attributes.stealth, value: dc === null ? null : dc - 10 },
  });
}

function rollReport(
  report: RollInspectionReport,
  label: string,
  kind: 'save' | 'skill',
  ev?: MouseEvent,
): void {
  if (!prepared.value || props.ctx.isCompendiumPreview) return;
  props.ctx.roll({
    label,
    formula: report.formula,
    kind,
    modifiers: reportToSheetModifiers(report, loc.value),
    check: checkOfReport(prepared.value, report),
    skipDialog: ev?.shiftKey,
    speakerAlias: prepared.value.name,
  });
}

// Actions ordered as `HazardSheetPF2e#prepareActions`: reactions first, then other actions
const reactions = computed(() =>
  (prepared.value?.items ?? [])
    .filter((it) => it.type === 'action' && sysOf(it).actionType === 'reaction')
    .sort((a, b) => a.sort - b.sort),
);
const otherActions = computed(() =>
  (prepared.value?.items ?? [])
    .filter((it) => it.type === 'action' && sysOf(it).actionType !== 'reaction')
    .sort((a, b) => a.sort - b.sort),
);

function createAction(): void {
  if (!editing.value) return;
  const item = createPf2eItem('action', t('pf2e.npc.newItem.action'), {
    actionType: 'reaction',
    actions: null,
  });
  props.ctx.addEmbeddedItem(item as ItemDocument);
}

function createAttack(weaponType: 'melee' | 'ranged'): void {
  if (!editing.value) return;
  const lv = derived.value?.level ?? 1;
  const item = createPf2eItem('melee', t('pf2e.npc.newItem.strike'), {
    weaponType,
    bonus: lv + 8,
    damageRolls: [{ damage: '2d6+4', damageType: 'piercing', category: null }],
  });
  props.ctx.addEmbeddedItem(item as ItemDocument);
}

// Visibility flags matching `HazardSheetPF2e#getData`
const hasStealth = computed(
  () => derived.value?.stealthDC !== null || rawSys.value.attributes.stealth.details.trim() !== '',
);
const hasDescription = computed(() => rawSys.value.details.description.trim() !== '');
const hasDisable = computed(() => rawSys.value.details.disable.trim() !== '');
const hasRoutine = computed(() => rawSys.value.details.routine.trim() !== '');
const hasReset = computed(() => rawSys.value.details.reset.trim() !== '');
const hasPublication = computed(() => rawSys.value.details.publication.title.trim() !== '');

const { dragCard, dragItem, dropSheet } = useSheetDrag(() => props.ctx, prepared);

function dragStrike(ev: DragEvent, strike: PreparedNpcStrike): void {
  dragCard(ev, {
    id: `pf2e-strike-${strike.itemId}`,
    name: strike.name,
    img: resolvePf2eIcon(strike.img, 'melee'),
    itemId: strike.itemId,
    actionKind: 'strike',
  });
}
</script>

<template>
  <div
    v-if="prepared && derived"
    class="pf2e-sheet"
    :class="{ editing }"
    data-testid="pf2e-hazard-sheet"
    @dragover.prevent
    @drop.prevent.stop="dropSheet"
  >
    <Pf2eHazardHeader
      :ctx="ctx"
      :actor="prepared"
      :raw-sys="rawSys"
      :derived="derived"
      :editing="editing"
      :locale="loc"
      @toggle-edit="toggleEdit"
      @patch-system="patchSystem"
      @patch-details="patchDetails"
    />

    <div class="columns">
      <Pf2eHazardSidebar
        :ctx="ctx"
        :actor="prepared"
        :raw-sys="rawSys"
        :derived="derived"
        :editing="editing"
        :locale="loc"
        @patch-system="patchSystem"
        @patch-attributes="patchAttributes"
        @roll-report="rollReport"
      />

      <section class="content pf2e-scroll">
        <Pf2eRollToggles :ctx="ctx" :actor="prepared" :locale="loc" placement="actions" />

        <!-- Stealth DC & Details -->
        <div v-if="editing || hasStealth" class="pf2e-card" data-testid="pf2e-hazard-stealth">
          <div class="pf2e-card-head stealth-head">
            <div class="stealth-title">
              <span
                v-tooltip="
                  derived.stealth ? formatBreakdownTooltip(derived.stealth, loc) : undefined
                "
              >
                {{ t('pf2e.hazard.stealthDc') }}
              </span>
              <Pf2eStatField
                v-if="editing"
                class="dc-input"
                :value="derived.stealthDC"
                :base="baseStealthDc"
                :label="t('pf2e.hazard.stealthDc')"
                :hint="derived.stealth ? formatBreakdownTooltip(derived.stealth, loc) : undefined"
                nullable
                placeholder="—"
                data-testid="pf2e-hazard-stealth-dc-input"
                @change="setStealthDc"
              />
              <strong
                v-else
                v-tooltip="
                  derived.stealth ? formatBreakdownTooltip(derived.stealth, loc) : undefined
                "
                class="dc-val"
                data-testid="pf2e-hazard-stealth-dc"
              >
                {{ derived.stealthDC ?? '—' }}
              </strong>
            </div>
            <Pf2eModifierList
              v-if="derived.stealth"
              :report="derived.stealth"
              :title="t('pf2e.common.stealth')"
              :stored="rawSys.customModifiers"
              :editable="ctx.editable"
              :locale="loc"
              @change="setModifiers"
            >
              <template #default="{ toggle }">
                <button
                  type="button"
                  class="more"
                  data-testid="pf2e-hazard-stealth-modifiers"
                  @click="toggle"
                >
                  {{ t('pf2e.modifiers.title') }}
                </button>
              </template>
            </Pf2eModifierList>
          </div>
          <Pf2eRichField
            v-if="editing || rawSys.attributes.stealth.details.trim()"
            :ctx="editCtx"
            :text="rawSys.attributes.stealth.details"
            :label="t('pf2e.hazard.stealthDetails')"
            name="hazard-stealth"
            @save="patchAttributes({ stealth: { ...rawSys.attributes.stealth, details: $event } })"
          />
        </div>

        <!-- Description -->
        <div
          v-if="editing || hasDescription"
          class="pf2e-card"
          data-testid="pf2e-hazard-description"
        >
          <div class="pf2e-card-head">{{ t('pf2e.common.description') }}</div>
          <Pf2eRichField
            :ctx="editCtx"
            :text="rawSys.details.description"
            :label="t('pf2e.common.description')"
            name="hazard-description"
            @save="patchDetails({ description: $event })"
          />
        </div>

        <!-- Disable -->
        <div v-if="editing || hasDisable" class="pf2e-card" data-testid="pf2e-hazard-disable">
          <div class="pf2e-card-head">{{ t('pf2e.hazard.disable') }}</div>
          <Pf2eRichField
            :ctx="editCtx"
            :text="rawSys.details.disable"
            :label="t('pf2e.hazard.disable')"
            name="hazard-disable"
            @save="patchDetails({ disable: $event })"
          />
        </div>

        <!-- Routine (shown for both Simple and Complex when populated) -->
        <div v-if="editing || hasRoutine" class="pf2e-card" data-testid="pf2e-hazard-routine">
          <div class="pf2e-card-head">{{ t('pf2e.hazard.routine') }}</div>
          <Pf2eRichField
            :ctx="editCtx"
            :text="rawSys.details.routine"
            :label="t('pf2e.hazard.routine')"
            name="hazard-routine"
            @save="patchDetails({ routine: $event })"
          />
        </div>

        <!-- Reset -->
        <div v-if="editing || hasReset" class="pf2e-card" data-testid="pf2e-hazard-reset">
          <div class="pf2e-card-head">{{ t('pf2e.hazard.reset') }}</div>
          <Pf2eRichField
            :ctx="editCtx"
            :text="rawSys.details.reset"
            :label="t('pf2e.hazard.reset')"
            name="hazard-reset"
            @save="patchDetails({ reset: $event })"
          />
        </div>

        <!-- Actions & Attacks -->
        <div class="pf2e-card" data-testid="pf2e-hazard-actions">
          <div class="pf2e-card-head">
            <span>{{ t('pf2e.character.actions') }}</span>
            <div v-if="editing" class="pf2e-row">
              <DuiButton
                variant="secondary"
                icon="plus"
                size="sm"
                data-testid="pf2e-hazard-add-action"
                @click="createAction"
              >
                {{ t('pf2e.hazard.addAction') }}
              </DuiButton>
              <DuiButton
                variant="secondary"
                icon="plus"
                size="sm"
                data-testid="pf2e-hazard-add-melee"
                @click="createAttack('melee')"
              >
                {{ t('pf2e.hazard.addMelee') }}
              </DuiButton>
              <DuiButton
                variant="secondary"
                icon="plus"
                size="sm"
                data-testid="pf2e-hazard-add-ranged"
                @click="createAttack('ranged')"
              >
                {{ t('pf2e.hazard.addRanged') }}
              </DuiButton>
            </div>
          </div>

          <ul v-if="reactions.length > 0" class="list" data-testid="pf2e-hazard-reactions">
            <Pf2eActionRow
              v-for="item in reactions"
              :key="item.id"
              :ctx="editCtx"
              :item="item"
              :locale="loc"
              :active="null"
              creature
              @drag="(ev, it) => dragItem(ev, it, 'action')"
            />
          </ul>
          <ul v-if="otherActions.length > 0" class="list" data-testid="pf2e-hazard-other-actions">
            <Pf2eActionRow
              v-for="item in otherActions"
              :key="item.id"
              :ctx="editCtx"
              :item="item"
              :locale="loc"
              :active="null"
              creature
              @drag="(ev, it) => dragItem(ev, it, 'action')"
            />
          </ul>
          <ul v-if="derived.strikes.length > 0" class="list" data-testid="pf2e-hazard-strikes">
            <Pf2eNpcStrikeRow
              v-for="strike in derived.strikes"
              :key="strike.itemId"
              :ctx="editCtx"
              :actor="prepared"
              :strike="strike"
              :locale="loc"
              @drag="dragStrike"
            />
          </ul>
          <p
            v-if="reactions.length + otherActions.length + derived.strikes.length === 0"
            class="pf2e-muted empty"
          >
            —
          </p>
        </div>

        <!-- Publication -->
        <Pf2ePublicationCard
          v-if="editing || hasPublication"
          :publication="rawSys.details.publication"
          :editable="editing"
          test-id="pf2e-hazard-publication"
          @change="patchDetails({ publication: $event })"
        />
      </section>
    </div>
  </div>
</template>

<style scoped>
.columns {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}

.content {
  flex: 1 1 auto;
  min-width: 0;
}

.stealth-head {
  align-items: center;
  justify-content: space-between;
}

.more {
  padding: 0;
  border: 0;
  background: none;
  color: var(--dui-text-muted);
  font-size: 0.72rem;
  cursor: pointer;
}

.more:hover {
  color: var(--dui-accent);
}

.stealth-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.dc-input {
  width: 54px;
  font-weight: 700;
}

.dc-val {
  color: var(--dui-accent);
  font-size: 1rem;
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.empty {
  margin: 0;
}
</style>
