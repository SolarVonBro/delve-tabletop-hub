<script setup lang="ts">
import { ref } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiIcon, useI18n, vTooltip } from '@delve/ui';
import type { PartyDerivedData, PartyMemberSummary } from '../../actors/index.js';
import {
  copperToCoins,
  formatCoins,
  formatLightUnitsAsBulk,
} from '../../inventory/index.js';
import Pf2eCharInventoryTab from '../character/Pf2eCharInventoryTab.vue';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { payloadOf, readDrag } from '../sheetDrops.js';

/** Party Stash tab (`actors/party/regions/inventory-members.hbs` + full `Pf2eCharInventoryTab`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  derived: PartyDerivedData;
  restricted: boolean;
  isMemberRestricted: (memberId: string) => boolean;
  canDistributeCoins: boolean;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'drag-item': [ev: DragEvent, item: ItemDocument, actionKind: 'item'];
  'drop-gear': [ev: DragEvent, containerId: string | null];
  'distribute-coins': [];
}>();

const { t } = useI18n();
const dragOverMemberId = ref<string | null>(null);

function portraitOf(m: PartyMemberSummary): string {
  const own = m.img && (props.ctx.imageUrl?.(m.img) ?? m.img);
  return own || heraldicPortraitDataUrl({ seed: m.id, name: m.name, size: 96 });
}

function moneyText(cp: number): string {
  return formatCoins(copperToCoins(cp), props.locale);
}

function onDropOnMember(ev: DragEvent, memberId: string): void {
  dragOverMemberId.value = null;
  const data = readDrag(ev);
  if (!data || !props.ctx.dropOnActor) return;
  props.ctx.dropOnActor(memberId, {
    ...payloadOf(data),
    gift: ev.shiftKey,
  });
}
</script>

<template>
  <div class="stash" data-testid="pf2e-party-stash">
    <aside class="sidebar">
      <div v-if="derived.members.length === 0" class="pf2e-muted blank">
        {{ t('pf2e.party.blankSlate') }}
      </div>
      <ol v-else class="box-list">
        <li
          v-if="!restricted"
          class="box total-box"
          data-testid="pf2e-party-stash-total"
        >
          <header class="box-head">{{ t('pf2e.party.stashTotal') }}</header>
          <div class="total-rows">
            <div class="tot-row">
              <span>
                <DuiIcon name="coins" :size="12" />
                {{ t('pf2e.party.currencyLabel') }}
              </span>
              <strong>{{ moneyText(derived.totalPartyCoinsCp) }}</strong>
            </div>
            <div class="tot-row">
              <span>
                <DuiIcon name="gem" :size="12" />
                {{ t('pf2e.party.wealthLabel') }}
              </span>
              <strong>{{ moneyText(derived.totalPartyWealthCp) }}</strong>
            </div>
          </div>
          <footer class="box-foot">
            <DuiIcon name="package" :size="12" />
            <span>
              {{
                `${t('pf2e.party.bulkLabel')}: ${formatLightUnitsAsBulk(derived.totalPartyLightUnits, locale)}`
              }}
            </span>
          </footer>
        </li>

        <li
          v-for="m in derived.members"
          :key="m.id"
          v-tooltip="t('pf2e.party.dropMemberHint')"
          class="box member-box"
          :class="{ 'drag-over': dragOverMemberId === m.id }"
          :data-member-id="m.id"
          data-testid="pf2e-party-stash-member"
          @dragover.prevent="dragOverMemberId = m.id"
          @dragleave="dragOverMemberId = null"
          @drop.prevent.stop="onDropOnMember($event, m.id)"
        >
          <button
            type="button"
            class="member-link"
            @click="ctx.openActorSheet?.(m.id, 'inventory')"
          >
            <img :src="portraitOf(m)" :alt="m.name" class="m-avatar" />
            <div class="m-info">
              <span class="m-name">{{ m.name }}</span>
              <template v-if="!isMemberRestricted(m.id)">
                <span class="m-val">
                  <DuiIcon name="coins" :size="11" />
                  {{ moneyText(m.coinsCp) }}
                </span>
                <span class="m-val">
                  <DuiIcon name="gem" :size="11" />
                  {{ moneyText(m.totalWealthCp) }}
                </span>
              </template>
            </div>
          </button>
          <footer v-if="!isMemberRestricted(m.id)" class="box-foot">
            <DuiIcon name="package" :size="11" />
            <span>
              {{
                `${t('pf2e.party.bulkLabel')}: ${formatLightUnitsAsBulk(m.carriedLightUnits, locale)}`
              }}
            </span>
          </footer>
        </li>
      </ol>
    </aside>

    <section class="inventory-main">
      <div v-if="ctx.isGm && ctx.editable" class="stash-bar">
        <DuiButton
          variant="secondary"
          icon="coins"
          size="sm"
          :disabled="!canDistributeCoins"
          data-testid="pf2e-party-distribute-coins"
          @click="emit('distribute-coins')"
        >
          {{ t('pf2e.loot.share') }}
        </DuiButton>
      </div>

      <Pf2eCharInventoryTab
        :ctx="ctx"
        :actor="actor"
        :derived="derived"
        :locale="locale"
        @drag-item="(ev, item, kind) => emit('drag-item', ev, item, kind)"
        @drop-gear="(ev, containerId) => emit('drop-gear', ev, containerId)"
      />
    </section>
  </div>
</template>

<style scoped>
.stash {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

.sidebar {
  width: 214px;
  flex: none;
  padding: 10px;
  border-right: 1px solid var(--dui-border-brass);
  background: var(--dui-bg);
  overflow-y: auto;
}

.blank {
  font-size: 0.82rem;
}

.box-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.box {
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  overflow: hidden;
}

.member-box.drag-over {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.box-head {
  padding: 5px 8px;
  background: var(--dui-sunken);
  border-bottom: 1px solid var(--dui-divider);
  color: var(--dui-accent);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.total-rows {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 7px 8px;
  font-size: 0.76rem;
}

.tot-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  color: var(--dui-text-secondary);
}

.tot-row span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.tot-row strong {
  color: var(--dui-text);
  font-variant-numeric: tabular-nums;
}

.member-link {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  background: transparent;
  color: var(--dui-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.member-link:hover .m-name {
  color: var(--dui-accent);
}

.m-avatar {
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: var(--dui-radius-sm);
  object-fit: cover;
  border: 1px solid var(--dui-border);
}

.m-info {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.m-name {
  font-size: 0.84rem;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.m-val {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--dui-text-secondary);
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
}

.box-foot {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-top: 1px solid var(--dui-divider);
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  font-size: 0.72rem;
}

.inventory-main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.stash-bar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  padding: 6px 10px 0;
}
</style>
