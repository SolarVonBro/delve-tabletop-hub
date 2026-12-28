<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { OWNERSHIP_LEVELS, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiIcon,
  DuiIconButton,
  confirmDialog,
  pushToast,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import {
  distributePartyXp,
  livePreparation,
  preparePartyData,
  resolveActiveParty,
  type PartyDerivedData,
} from '../actors/index.js';
import { loadForRest, restCard, restForTheNight } from '../hud/rest.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { PartySystemSchema, type PartySystemData } from '../schemas/index.js';
import Pf2eDistributeCoins from './loot/Pf2eDistributeCoins.vue';
import Pf2ePartyExplorationTab from './party/Pf2ePartyExplorationTab.vue';
import Pf2ePartyHeader from './party/Pf2ePartyHeader.vue';
import Pf2ePartyOverviewTab from './party/Pf2ePartyOverviewTab.vue';
import Pf2ePartyStashTab from './party/Pf2ePartyStashTab.vue';
import { useSheetDrag } from './sheetDrag.js';
import { readDrag } from './sheetDrops.js';

/** 3-tab Party sheet matching `actors/party/sheet.hbs` of `foundryvtt/pf2e` (+ Delve XP award). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

type PartyTabId = 'overview' | 'exploration' | 'inventory' | 'orphaned';

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const prepared = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  return preparePartyData(doc, {
    ...livePreparation(),
    worldActors: props.ctx.getWorldActors(),
  });
});

const rawSys = computed<PartySystemData>(() =>
  PartySystemSchema.parse(prepared.value?.system ?? {}),
);
const derived = computed<PartyDerivedData | null>(
  () => (prepared.value?.system?.derived as PartyDerivedData | undefined) ?? null,
);

const showPartyStats = computed(
  () => props.ctx.getSystemSetting?.<boolean>('showPartyStats') !== false,
);
const playerRestricted = computed(() => !showPartyStats.value);
const restricted = computed(() => !props.ctx.isGm && playerRestricted.value);

const activeTab = ref<PartyTabId>(restricted.value ? 'exploration' : 'overview');
const sharingCoins = ref(false);

watch(
  () => props.ctx.initialTab,
  (tab) => {
    if (!tab) return;
    if (tab === 'overview' && !restricted.value) activeTab.value = 'overview';
    else if (tab === 'exploration') activeTab.value = 'exploration';
    else if (tab === 'inventory' || tab === 'stash') activeTab.value = 'inventory';
    else if (tab === 'orphaned' && (derived.value?.orphaned.length ?? 0) > 0) {
      activeTab.value = 'orphaned';
    }
  },
  { immediate: true },
);

watch(restricted, (isRestricted) => {
  if (isRestricted && activeTab.value === 'overview') {
    activeTab.value = 'exploration';
  }
});

const isActiveParty = computed(() => {
  void props.ctx.revision.value;
  const current = prepared.value;
  if (!current) return false;
  const active = resolveActiveParty(
    props.ctx.getWorldActors(),
    props.ctx.getSystemSetting?.<string>('activeParty'),
  );
  return active?.id === current.id;
});

const memberActors = computed(() => {
  void props.ctx.revision.value;
  const byId = new Map(props.ctx.getWorldActors().map((a) => [a.id, a]));
  return rawSys.value.details.memberIds
    .map((id) => byId.get(id))
    .filter((a): a is ActorDocument => Boolean(a));
});

const characterMembers = computed(() => memberActors.value.filter((a) => a.type === 'character'));

const CREATURE_TYPES = new Set(['character', 'npc', 'familiar']);
const availableCreatures = computed<SelectOption<string>[]>(() => {
  void props.ctx.revision.value;
  const inParty = new Set(rawSys.value.details.memberIds);
  return [
    { value: '', label: t('pf2e.party.selectCharacter') },
    ...props.ctx
      .getWorldActors()
      .filter((a) => CREATURE_TYPES.has(a.type) && !inParty.has(a.id))
      .sort((a, b) => a.name.localeCompare(b.name, loc.value))
      .map((a) => ({ value: a.id, label: a.name })),
  ];
});

const canDistributeCoins = computed(
  () => (derived.value?.stashCoinsCp ?? 0) > 0 && characterMembers.value.length > 0,
);

function isMemberRestricted(memberId: string): boolean {
  if (props.ctx.isGm || showPartyStats.value) return false;
  const actor = props.ctx.getWorldActors().find((a) => a.id === memberId);
  if (!actor) return true;
  // Non-GM player sees full stats for members they have OBSERVER+ on
  return (
    actor.ownership.default < OWNERSHIP_LEVELS.OBSERVER &&
    !Object.values(actor.ownership.users).some((lvl) => lvl >= OWNERSHIP_LEVELS.OBSERVER)
  );
}

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function addMember(actorId: string): void {
  if (!props.ctx.editable || rawSys.value.details.memberIds.includes(actorId)) return;
  const actor = props.ctx.getWorldActors().find((a) => a.id === actorId);
  if (!actor || !CREATURE_TYPES.has(actor.type)) return;
  patchSystem({
    details: {
      ...rawSys.value.details,
      memberIds: [...rawSys.value.details.memberIds, actorId],
    },
  });
}

function removeMember(actorId: string): void {
  if (!props.ctx.editable) return;
  patchSystem({
    details: {
      ...rawSys.value.details,
      memberIds: rawSys.value.details.memberIds.filter((x) => x !== actorId),
    },
  });
}

function toggleVisibility(): void {
  if (!props.ctx.isGm) return;
  props.ctx.setSystemSetting?.('showPartyStats', !showPartyStats.value);
}

function setActiveParty(): void {
  if (!props.ctx.isGm || !prepared.value) return;
  props.ctx.setSystemSetting?.('activeParty', prepared.value.id);
}

function showPlayers(): void {
  props.ctx.showSheetToPlayers?.(activeTab.value);
}

function awardXp(xpAmt: number): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor || xpAmt <= 0) return;
  const res = distributePartyXp(characterMembers.value, xpAmt);
  for (const updated of res.updatedMembers) {
    const cleanSys = { ...(updated.system ?? {}) };
    delete cleanSys['derived'];
    props.ctx.updateWorldActor(updated.id, { system: cleanSys });
  }
  pushToast({
    tone: 'success',
    title: t('pf2e.party.xpAwarded', { awardXpAmount: xpAmt, count: res.updatedMembers.length }),
  });
}

function clearExploration(): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor) return;
  for (const pc of characterMembers.value) {
    const { derived: _d, ...own } = pc.system;
    props.ctx.updateWorldActor(pc.id, { system: { ...own, exploration: [] } });
  }
  pushToast({ tone: 'info', title: t('pf2e.party.clearExplorationDone') });
}

async function partyRest(): Promise<void> {
  if (!props.ctx.editable || !props.ctx.updateWorldActor) return;
  const agreed = await confirmDialog({
    title: t('pf2e.character.restForTheNight'),
    message: t('pf2e.character.restPrompt'),
    confirmLabel: t('pf2e.character.restConfirm'),
  });
  if (!agreed) return;
  let count = 0;
  for (const pc of characterMembers.value) {
    await loadForRest(pc);
    const rest = restForTheNight(pc, loc.value);
    if (!rest) continue;
    props.ctx.updateWorldActor(pc.id, { items: rest.items, system: rest.system });
    props.ctx.postChatCard({ ...restCard(pc, rest, loc.value), speakerAlias: pc.name });
    count += 1;
  }
  pushToast({
    tone: 'success',
    title: t('pf2e.party.restDone', { count }),
  });
}

const { dragItem, dropSheet, dropGear } = useSheetDrag(() => props.ctx, prepared);

function onDropSheet(ev: DragEvent): void {
  const data = readDrag(ev);
  if (data && data.kind === 'Actor' && typeof data.id === 'string' && props.ctx.editable) {
    addMember(data.id);
    return;
  }
  dropSheet(ev);
}
</script>

<template>
  <div
    v-if="prepared && derived"
    class="pf2e-sheet party-sheet"
    data-testid="pf2e-party-sheet"
    @dragover.prevent
    @drop.prevent.stop="onDropSheet"
  >
    <Pf2ePartyHeader
      :ctx="ctx"
      :actor="prepared"
      :derived="derived"
      :is-active-party="isActiveParty"
      :player-restricted="playerRestricted"
      @toggle-visibility="toggleVisibility"
      @set-active="setActiveParty"
      @show-players="showPlayers"
    />

    <nav class="sub-nav" role="tablist">
      <button
        v-if="!restricted"
        type="button"
        role="tab"
        class="nav-tab"
        :class="{ active: activeTab === 'overview' }"
        :aria-selected="activeTab === 'overview'"
        data-testid="pf2e-party-tab-overview"
        @click="activeTab = 'overview'"
      >
        <DuiIcon name="users" :size="14" />
        <span>{{ t('pf2e.party.tabs.overview') }}</span>
      </button>

      <button
        type="button"
        role="tab"
        class="nav-tab"
        :class="{ active: activeTab === 'exploration' }"
        :aria-selected="activeTab === 'exploration'"
        data-testid="pf2e-party-tab-exploration"
        @click="activeTab = 'exploration'"
      >
        <DuiIcon name="compass" :size="14" />
        <span>{{ t('pf2e.party.tabs.exploration') }}</span>
      </button>

      <button
        type="button"
        role="tab"
        class="nav-tab"
        :class="{ active: activeTab === 'inventory' }"
        :aria-selected="activeTab === 'inventory'"
        data-testid="pf2e-party-tab-inventory"
        @click="activeTab = 'inventory'"
      >
        <DuiIcon name="backpack" :size="14" />
        <span>{{ t('pf2e.party.tabs.stash') }}</span>
      </button>

      <button
        v-if="derived.orphaned.length > 0"
        type="button"
        role="tab"
        class="nav-tab"
        :class="{ active: activeTab === 'orphaned' }"
        :aria-selected="activeTab === 'orphaned'"
        data-testid="pf2e-party-tab-orphaned"
        @click="activeTab = 'orphaned'"
      >
        <span>{{ `${t('pf2e.party.tabs.orphaned')} (${derived.orphaned.length})` }}</span>
      </button>
    </nav>

    <section class="container">
      <div v-if="activeTab === 'overview' && !restricted" class="tab-scroll">
        <Pf2ePartyOverviewTab
          :ctx="ctx"
          :derived="derived"
          :available-creatures="availableCreatures"
          :locale="loc"
          @add-member="addMember"
          @remove-member="removeMember"
          @award-xp="awardXp"
        />
      </div>

      <Pf2ePartyExplorationTab
        v-else-if="activeTab === 'exploration'"
        :ctx="ctx"
        :derived="derived"
        :restricted="restricted"
        :is-member-restricted="isMemberRestricted"
        :locale="loc"
        @clear-exploration="clearExploration"
        @check-prompt="ctx.openSystemTool?.('pf2e-check-prompt')"
        @rest="partyRest"
      />

      <Pf2ePartyStashTab
        v-else-if="activeTab === 'inventory'"
        :ctx="ctx"
        :actor="prepared"
        :derived="derived"
        :restricted="restricted"
        :is-member-restricted="isMemberRestricted"
        :can-distribute-coins="canDistributeCoins"
        :locale="loc"
        @drag-item="dragItem"
        @drop-gear="dropGear"
        @distribute-coins="sharingCoins = true"
      />

      <div v-else-if="activeTab === 'orphaned'" class="tab-scroll orphaned-wrap">
        <div
          v-for="item in derived.orphaned"
          :key="item.id"
          class="pf2e-list-item"
          data-testid="pf2e-party-orphaned-item"
        >
          <div class="pf2e-list-main">
            <img
              :src="resolvePf2eIcon(item.img, item.type)"
              :alt="item.name"
              class="pf2e-entity-icon"
              loading="lazy"
            />
            <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(item)">
              {{ item.name }}
            </button>
          </div>
          <DuiIconButton
            v-if="ctx.editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.common.delete')"
            @click="ctx.deleteEmbeddedItem(item.id)"
          />
        </div>
      </div>
    </section>

    <Pf2eDistributeCoins
      v-model:open="sharingCoins"
      :ctx="ctx"
      :actor="prepared"
      :recipients="characterMembers"
      :locale="loc"
    />
  </div>
</template>

<style scoped>
.party-sheet {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.sub-nav {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 12px;
  border-bottom: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  flex: none;
}

.nav-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--dui-text-secondary);
  font: inherit;
  font-size: 0.84rem;
  font-weight: 700;
  cursor: pointer;
}

.nav-tab:hover {
  color: var(--dui-text);
  background: var(--dui-hover);
}

.nav-tab.active {
  border-bottom-color: var(--dui-accent);
  color: var(--dui-accent);
}

.container {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

.tab-scroll {
  flex: 1 1 auto;
  min-width: 0;
  overflow-y: auto;
}

.orphaned-wrap {
  padding: 10px 12px;
}
</style>
