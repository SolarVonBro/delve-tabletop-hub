<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  OWNERSHIP_LEVELS,
  heraldicPortraitDataUrl,
  type ActorDocument,
  type ItemDocument,
} from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiEnrichedText, DuiIcon, useI18n } from '@delve/ui';
import {
  livePreparation,
  prepareVehicleData,
  type VehicleDerivedData,
} from '../actors/index.js';
import { formatTraitLabel } from '../compendium/index.js';
import { itemCard } from '../hud/itemCards.js';
import { VehicleSystemSchema, type VehicleSystemData } from '../schemas/index.js';
import Pf2eCharEffectsTab from './character/Pf2eCharEffectsTab.vue';
import Pf2eCharInventoryTab from './character/Pf2eCharInventoryTab.vue';
import Pf2ePublicationCard, { type PublicationInfo } from './Pf2ePublicationCard.vue';
import Pf2eRichField from './Pf2eRichField.vue';
import Pf2eVehicleActionsTab from './vehicle/Pf2eVehicleActionsTab.vue';
import Pf2eVehicleDetailsTab from './vehicle/Pf2eVehicleDetailsTab.vue';
import Pf2eVehicleHeader from './vehicle/Pf2eVehicleHeader.vue';
import Pf2eVehicleSidebar from './vehicle/Pf2eVehicleSidebar.vue';
import { reportToSheetModifiers } from './pf2eSheetHelpers.js';
import { useSheetDrag } from './sheetDrag.js';
import { checkOfReport } from './sheetRolls.js';

/** 5-tab V1 Vehicle sheet matching `actors/vehicle/sheet.hbs` of `foundryvtt/pf2e` (+ Delve piloting/collision rolls). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

type VehicleTabId = 'details' | 'actions' | 'inventory' | 'description' | 'effects';

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const prepared = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  return doc.system?.derived ? doc : prepareVehicleData(doc, livePreparation());
});

const rawSys = computed<VehicleSystemData>(() =>
  VehicleSystemSchema.parse(prepared.value?.system ?? {}),
);
const derived = computed<VehicleDerivedData | null>(
  () => (prepared.value?.system?.derived as VehicleDerivedData | undefined) ?? null,
);

const isLimited = computed(
  () => !props.ctx.isGm && props.ctx.permission <= OWNERSHIP_LEVELS.LIMITED,
);

const activeTab = ref<VehicleTabId>('details');

watch(
  () => props.ctx.initialTab,
  (tab) => {
    if (!tab) return;
    if (
      tab === 'details' ||
      tab === 'actions' ||
      tab === 'inventory' ||
      tab === 'description' ||
      tab === 'effects'
    ) {
      activeTab.value = tab;
    }
  },
  { immediate: true },
);

const TABS = computed(() => [
  { id: 'details' as const, icon: 'compass', label: t('pf2e.vehicle.tabs.details') },
  { id: 'actions' as const, icon: 'swords', label: t('pf2e.vehicle.tabs.actions') },
  { id: 'inventory' as const, icon: 'backpack', label: t('pf2e.vehicle.tabs.inventory') },
  { id: 'description' as const, icon: 'book-open', label: t('pf2e.vehicle.tabs.description') },
  { id: 'effects' as const, icon: 'sparkles', label: t('pf2e.vehicle.tabs.effects') },
]);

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

const patchTraits = (patch: Record<string, unknown>): void =>
  patchSystem({ traits: { ...rawSys.value.traits, ...patch } });

function patchConditions(patch: Record<string, number | boolean | null>): void {
  if (!props.ctx.editable) return;
  const next: Record<string, number | boolean> = { ...rawSys.value.conditions };
  for (const [slug, val] of Object.entries(patch)) {
    if (val === null || val === false || val === 0) delete next[slug];
    else next[slug] = val;
  }
  patchSystem({ conditions: next });
}

function patchPublication(publication: PublicationInfo): void {
  patchDetails({ publication });
}

function rollFortitude(ev?: MouseEvent): void {
  if (!prepared.value || !derived.value || props.ctx.isCompendiumPreview) return;
  const report = derived.value.fortitudeReport;
  props.ctx.roll({
    label: `${prepared.value.name} — ${t('pf2e.vehicle.fortitude')}`,
    formula: report.formula,
    kind: 'save',
    modifiers: reportToSheetModifiers(report, loc.value),
    check: checkOfReport(prepared.value, report),
    skipDialog: ev?.shiftKey,
    speakerAlias: prepared.value.name,
  });
}

function postItem(item: ItemDocument): void {
  if (!prepared.value || props.ctx.isCompendiumPreview) return;
  props.ctx.postChatCard({
    ...itemCard(item, loc.value, props.ctx.editable),
    speakerAlias: prepared.value.name,
  });
}

const limitedPortrait = computed(() => {
  if (!prepared.value) return '';
  const { img, id, name } = prepared.value;
  const own = img && (props.ctx.imageUrl?.(img) ?? img);
  return own || heraldicPortraitDataUrl({ seed: id, name, size: 256 });
});

const { dragItem, dropSheet, dropGear } = useSheetDrag(props.ctx, prepared);
</script>

<template>
  <div
    v-if="prepared && derived"
    class="pf2e-sheet vehicle-sheet"
    :class="{ limited: isLimited }"
    data-testid="pf2e-vehicle-sheet"
    @dragover.prevent
    @drop.prevent.stop="dropSheet"
  >
    <!-- Limited view: portrait, name, traits/size, space, public description & visible effects -->
    <template v-if="isLimited">
      <Pf2eVehicleHeader
        :ctx="ctx"
        :actor="prepared"
        :raw-sys="rawSys"
        :derived="derived"
        limited
        :locale="loc"
        @patch-details="patchDetails"
        @patch-traits="patchTraits"
      />
      <div class="limited-body" data-testid="pf2e-vehicle-limited">
        <div class="limited-top">
          <img :src="limitedPortrait" :alt="prepared.name" class="limited-img" />
          <div class="limited-meta">
            <div class="pf2e-traits">
              <span v-for="tr in derived.traits" :key="tr" class="pf2e-trait">
                {{ formatTraitLabel(tr, loc) }}
              </span>
            </div>
            <p class="pf2e-muted space-line">
              {{
                `${t('pf2e.vehicle.space')}: ${rawSys.details.space.long}×${rawSys.details.space.wide}×${rawSys.details.space.high} ${t('pf2e.common.feet', { n: '' }).trim()}`
              }}
            </p>
            <DuiEnrichedText
              v-if="rawSys.details.description.trim()"
              :content="rawSys.details.description"
              :is-gm="ctx.isGm"
            />
          </div>
        </div>
        <Pf2eCharEffectsTab
          :ctx="ctx"
          :actor="prepared"
          :raw-sys="rawSys"
          :locale="loc"
          inline
          hide-empty
          @patch-conditions="patchConditions"
          @post-item="postItem"
        />
      </div>
    </template>

    <!-- Full 5-tab V1 Vehicle sheet (`vehicle/sheet.hbs`) -->
    <template v-else>
      <div class="vehicle-layout">
        <Pf2eVehicleSidebar
          :ctx="ctx"
          :actor="prepared"
          :raw-sys="rawSys"
          :derived="derived"
          :locale="loc"
          @patch-system="patchSystem"
          @patch-attributes="patchAttributes"
          @roll-fortitude="rollFortitude"
        />

        <div class="vehicle-main">
          <Pf2eVehicleHeader
            :ctx="ctx"
            :actor="prepared"
            :raw-sys="rawSys"
            :derived="derived"
            :locale="loc"
            @patch-details="patchDetails"
            @patch-traits="patchTraits"
          />

          <nav class="v-nav" role="tablist">
            <button
              v-for="tab in TABS"
              :key="tab.id"
              type="button"
              role="tab"
              class="v-tab"
              :class="{ active: activeTab === tab.id }"
              :aria-selected="activeTab === tab.id"
              :data-testid="`pf2e-vehicle-tab-${tab.id}`"
              @click="activeTab = tab.id"
            >
              <DuiIcon :name="tab.icon" :size="14" />
              <span>{{ tab.label }}</span>
            </button>
          </nav>

          <section class="v-content">
            <div v-if="activeTab === 'details'" class="tab-scroll">
              <Pf2eVehicleDetailsTab
                :ctx="ctx"
                :actor="prepared"
                :raw-sys="rawSys"
                :derived="derived"
                :locale="loc"
                @patch-details="patchDetails"
                @patch-traits="patchTraits"
              />
            </div>

            <div v-else-if="activeTab === 'actions'" class="tab-scroll">
              <Pf2eVehicleActionsTab
                :ctx="ctx"
                :actor="prepared"
                :locale="loc"
                @drag-action="(ev, item) => dragItem(ev, item, 'action')"
              />
            </div>

            <Pf2eCharInventoryTab
              v-else-if="activeTab === 'inventory'"
              :ctx="ctx"
              :actor="prepared"
              :derived="derived"
              :locale="loc"
              @drag-item="dragItem"
              @drop-gear="dropGear"
            />

            <div v-else-if="activeTab === 'description'" class="tab-scroll desc-tab">
              <section class="pf2e-card">
                <div class="pf2e-card-head">{{ t('pf2e.vehicle.tabs.description') }}</div>
                <Pf2eRichField
                  :ctx="ctx"
                  :text="rawSys.details.description"
                  :label="t('pf2e.vehicle.tabs.description')"
                  name="vehicle-description"
                  @save="patchDetails({ description: $event })"
                />
              </section>
              <Pf2ePublicationCard
                :publication="rawSys.details.publication"
                :editable="ctx.editable"
                test-id="pf2e-vehicle-publication"
                @change="patchPublication"
              />
            </div>

            <div v-else-if="activeTab === 'effects'" class="tab-scroll effects-wrap">
              <Pf2eCharEffectsTab
                :ctx="ctx"
                :actor="prepared"
                :raw-sys="rawSys"
                :locale="loc"
                inline
                @patch-conditions="patchConditions"
                @post-item="postItem"
              />
            </div>
          </section>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.vehicle-sheet {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.vehicle-layout {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

.vehicle-main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.v-nav {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 10px;
  border-bottom: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  flex: none;
  overflow-x: auto;
}

.v-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 11px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--dui-text-secondary);
  font: inherit;
  font-size: 0.8rem;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}

.v-tab:hover {
  color: var(--dui-text);
  background: var(--dui-hover);
}

.v-tab.active {
  border-bottom-color: var(--dui-accent);
  color: var(--dui-accent);
}

.v-content {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.tab-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}

.desc-tab,
.effects-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px;
}

.limited-body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  overflow-y: auto;
}

.limited-top {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.limited-img {
  width: 112px;
  height: 112px;
  flex: none;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  object-fit: cover;
}

.limited-meta {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.space-line {
  margin: 0;
  font-size: 0.82rem;
}
</style>
