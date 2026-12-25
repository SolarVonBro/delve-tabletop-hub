<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import { USER_ROLES, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { secretRollMode } from '../hud/stats.js';
import {
  confirmDialog,
  openMenuAt,
  useI18n,
  useWindowControls,
  type TabItem,
  type WindowControl,
} from '@delve/ui';
import { DELVE_DRAG_MIME, takeDropped, type PendingTransfer } from './sheetDrops.js';
import { actOnSheet, checkOfReport } from './sheetRolls.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { spendHeroPointsToStabilize, type VitalsState } from '../combat/index.js';
import { describeDamage } from '../damage/index.js';
import {
  prepareCharacterData,
  type CharacterDerivedData,
  type CharacterAttack,
} from '../actors/index.js';
import { CharacterSystemSchema, type CharacterSystemData } from '../schemas/index.js';
import type { RollInspectionReport } from '../rules/modifiers/index.js';
import { formatSigned, reportToSheetModifiers } from './pf2eSheetHelpers.js';
import { isSocietyBoon } from './character/characterSheetData.js';
import Pf2eCharacterHeader from './character/Pf2eCharacterHeader.vue';
import Pf2eAttributeBuilderModal from './character/Pf2eAttributeBuilderModal.vue';
import Pf2eCharCharacterTab from './character/Pf2eCharCharacterTab.vue';
import Pf2eCharActionsTab from './character/Pf2eCharActionsTab.vue';
import Pf2eCharInventoryTab from './character/Pf2eCharInventoryTab.vue';
import Pf2eTransferDialog from './character/Pf2eTransferDialog.vue';
import Pf2eCharSpellcastingTab from './character/Pf2eCharSpellcastingTab.vue';
import Pf2eCharCraftingTab from './character/Pf2eCharCraftingTab.vue';
import Pf2eCharProficienciesTab from './character/Pf2eCharProficienciesTab.vue';
import Pf2eCharFeatsTab from './character/Pf2eCharFeatsTab.vue';
import Pf2eCharEffectsTab from './character/Pf2eCharEffectsTab.vue';
import Pf2eCharBiographyTab from './character/Pf2eCharBiographyTab.vue';
import Pf2eCharConfig from './character/Pf2eCharConfig.vue';
import Pf2eCharLimited from './character/Pf2eCharLimited.vue';
import Pf2eCharNav from './character/Pf2eCharNav.vue';
import Pf2eCharPfsTab from './character/Pf2eCharPfsTab.vue';
import Pf2eCharSidebar from './character/Pf2eCharSidebar.vue';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const chosenTab = ref('character');
const abcOpen = ref(false);
const configOpen = ref(false);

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
  { id: 'character', label: t('pf2e.character.tabs.character'), icon: 'id-card' },
  { id: 'actions', label: t('pf2e.character.actions'), icon: 'swords' },
  { id: 'inventory', label: t('pf2e.character.inventory'), icon: 'backpack' },
  { id: 'spellcasting', label: t('pf2e.common.spells'), icon: 'sparkles' },
  { id: 'crafting', label: t('pf2e.character.craftingTab'), icon: 'hammer' },
  { id: 'proficiencies', label: t('pf2e.character.proficienciesTab'), icon: 'graduation-cap' },
  { id: 'feats', label: t('pf2e.common.feats'), icon: 'medal' },
  { id: 'effects', label: t('pf2e.character.effects'), icon: 'activity' },
  { id: 'biography', label: t('pf2e.character.biography'), icon: 'book-open' },
  { id: 'pfs', label: t('pf2e.pfs.title'), icon: 'compass' },
  ...extraTabs.value.map((et) => ({
    id: et.id,
    label: et.label,
    icon: et.icon,
  })),
]);

/** The society tab is for those who play in it: it waits in the list of tabs until it is needed. */
const shownTabs = computed(() => {
  const actor = preparedActor.value;
  const choice = (actor?.flags.pf2e?.sheetTabs ?? {}) as Record<string, unknown>;
  const byDefault = (id: string): boolean =>
    id !== 'pfs' || (actor?.items.some(isSocietyBoon) ?? false);
  return new Set(
    tabs.value
      .map(({ id }) => id)
      .filter((id) => (typeof choice[id] === 'boolean' ? choice[id] : byDefault(id))),
  );
});
/** A tab that is hidden while it is open gives way to the first one that is shown. */
const activeTab = computed({
  get: () =>
    shownTabs.value.has(chosenTab.value)
      ? chosenTab.value
      : (tabs.value.find(({ id }) => shownTabs.value.has(id))?.id ?? ''),
  set: (id: string) => {
    chosenTab.value = id;
  },
});

function showTab(id: string, on: boolean): void {
  if (!props.ctx.editable) return;
  const flags = props.ctx.getRawDocument()?.flags ?? {};
  const sheetTabs = { ...(flags.pf2e?.sheetTabs as Record<string, boolean> | undefined), [id]: on };
  props.ctx.updateDocument({ flags: { ...flags, pf2e: { ...flags.pf2e, sheetTabs } } });
}

/** Whose character it is; the choice also gives the player the right to change it. */
function choosePlayer(button: HTMLElement): void {
  const players = props.ctx.getWorldUsers().filter((user) => user.role < USER_ROLES.GM);
  const id = preparedActor.value?.id;
  openMenuAt(button, [
    {
      id: 'nobody',
      label: t('pf2e.character.unassigned'),
      checked: !players.some((user) => user.characterId === id),
      onSelect: () => props.ctx.assignCharacterToUser(null),
    },
    ...players.map((user) => ({
      id: user.id,
      label: user.name,
      checked: user.characterId === id,
      onSelect: () => props.ctx.assignCharacterToUser(user.id),
    })),
  ]);
}

useWindowControls((): WindowControl[] => {
  const { ctx } = props;
  if (!ctx.editable) return [];
  return [
    {
      id: 'configure',
      icon: 'settings',
      label: t('pf2e.head.configure'),
      onClick: () => (configOpen.value = true),
    },
    {
      id: 'token',
      icon: 'circle-dot',
      label: t('pf2e.common.prototypeToken'),
      onClick: () => ctx.openPrototypeTokenConfig(),
    },
    ...(ctx.isGm
      ? [
          ...(ctx.spawnTokenOnScene
            ? [
                {
                  id: 'spawn',
                  icon: 'map-pin',
                  label: t('pf2e.character.placeToken'),
                  onClick: () => ctx.spawnTokenOnScene?.(),
                },
              ]
            : []),
          {
            id: 'ownership',
            icon: 'key-round',
            label: t('pf2e.common.ownership'),
            onClick: () => ctx.openOwnership(),
          },
          {
            id: 'player',
            icon: 'user',
            label: t('pf2e.character.player'),
            onClick: choosePlayer,
          },
        ]
      : []),
  ];
});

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
  // Stable at 0 Hit Points: the character lives, but does not wake up; Wounded stays as it was
  if (res.vitals.hp <= 0) nextConds['unconscious'] = true;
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
  if (agreed) actOnSheet(props.ctx, 'rest-for-night:confirmed');
}

function rollReport(
  report: RollInspectionReport,
  label: string,
  kind: 'check' | 'save' | 'skill' = 'check',
  ev?: MouseEvent,
  secret = false,
): void {
  if (!preparedActor.value) return;
  props.ctx.roll({
    label,
    formula: report.formula,
    kind,
    modifiers: reportToSheetModifiers(report, loc.value),
    check: checkOfReport(preparedActor.value, report),
    skipDialog: ev?.shiftKey,
    rollMode: secret
      ? secretRollMode({
          isGm: props.ctx.isGm,
          getSetting: (key) => props.ctx.getSystemSetting?.(key),
        })
      : undefined,
    speakerAlias: preparedActor.value.name,
  });
}

function postItemToChat(item: ItemDocument): void {
  actOnSheet(props.ctx, `item-to-chat:${item.id}`);
}

function writeSheetDrag(ev: DragEvent, payload: Record<string, unknown>): void {
  if (!ev.dataTransfer) return;
  const json = JSON.stringify(payload);
  ev.dataTransfer.setData(DELVE_DRAG_MIME, json);
  ev.dataTransfer.setData('text/plain', json);
  ev.dataTransfer.effectAllowed = 'copy';
}

function onDragAttack(ev: DragEvent, { itemId, name, strike }: CharacterAttack): void {
  if (!preparedActor.value) return;
  const item = preparedActor.value.items.find((i) => i.id === itemId);
  writeSheetDrag(ev, {
    kind: 'SystemAction',
    id: `pf2e-strike-${itemId}`,
    name,
    img: resolvePf2eIcon(item?.img ?? strike?.img, 'weapon'),
    actorId: preparedActor.value.id,
    itemId,
    actionKind: 'strike',
    subtitle: strike
      ? `${formatSigned(strike.attackModifier)} · ${describeDamage(strike.damage.typed, loc.value)}`
      : undefined,
  });
}

/** Toggles and blasts have no item of their own: the slot finds their card in the HUD by its id. */
function onDragCard(ev: DragEvent, card: { id: string; name: string; img?: string }): void {
  if (!preparedActor.value) return;
  const img = resolvePf2eIcon(card.img, 'action');
  writeSheetDrag(ev, { kind: 'SystemAction', ...card, img, actorId: preparedActor.value.id });
}

function onDragSheetItem(
  ev: DragEvent,
  item: ItemDocument,
  actionKind: 'spell' | 'item' | 'action',
  extra: Record<string, unknown> = {},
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
    ...(props.ctx.tokenId ? { tokenId: props.ctx.tokenId } : {}),
    ...extra,
  });
}

/** Things of another creature: the window asks how many of them change hands. */
const transfer = shallowRef<PendingTransfer | null>(null);
function receive(ev: DragEvent, place?: Parameters<typeof takeDropped>[3]): void {
  const actor = props.ctx.getRawDocument();
  if (actor) transfer.value = takeDropped(props.ctx, actor, ev, place);
}
const onDropSheet = (ev: DragEvent): void => receive(ev);
const onDropGear = (ev: DragEvent, containerId: string | null): void =>
  receive(ev, { containerId, inventory: true });
</script>

<template>
  <div
    v-if="preparedActor && derived"
    class="pf2e-sheet"
    @dragover.prevent
    @drop.prevent.stop="onDropSheet"
  >
    <Pf2eCharLimited
      v-if="ctx.isLimited"
      :ctx="ctx"
      :actor="preparedActor"
      :raw-sys="rawSys"
      :derived="derived"
      :locale="loc"
    />

    <div v-else class="frame">
      <Pf2eCharSidebar
        :ctx="ctx"
        :actor="preparedActor"
        :raw-sys="rawSys"
        :derived="derived"
        :locale="loc"
        @patch-system="patchSystem"
        @patch-attributes="patchAttributes"
        @patch-conditions="patchConditions"
        @toggle-shield="actOnSheet(ctx, 'toggle-raise-shield')"
        @shield-hp="adjustShieldHp"
        @resource="(key, delta) => actOnSheet(ctx, `adjust-resource:${key}:${delta}`)"
        @rest="handleRest"
        @roll-report="rollReport"
        @roll-initiative="actOnSheet(ctx, 'roll-initiative', $event)"
        @roll-recovery="actOnSheet(ctx, 'dying-recovery')"
        @heroic-recovery="handleHeroicRecovery"
      />

      <div class="main">
        <Pf2eCharacterHeader
          :ctx="ctx"
          :actor="preparedActor"
          :raw-sys="rawSys"
          :locale="loc"
          @patch-details="patchDetails"
          @patch-attributes="patchAttributes"
        />
        <Pf2eCharNav
          v-model="activeTab"
          :tabs="tabs"
          :shown="shownTabs"
          :editable="ctx.editable"
          @show="showTab"
        />

        <div class="pf2e-body" role="tabpanel">
          <!-- 1. Character -->
          <Pf2eCharCharacterTab
            v-if="activeTab === 'character'"
            :ctx="ctx"
            :actor="preparedActor"
            :raw-sys="rawSys"
            :derived="derived"
            :locale="loc"
            @open-abc="abcOpen = true"
            @patch-system="patchSystem"
            @patch-details="patchDetails"
          />

          <!-- 2. Actions -->
          <Pf2eCharActionsTab
            v-else-if="activeTab === 'actions'"
            :ctx="ctx"
            :actor="preparedActor"
            :derived="derived"
            :locale="loc"
            @drag-attack="onDragAttack"
            @drag-card="onDragCard"
            @drag-item="onDragSheetItem"
          />

          <!-- 3. Inventory -->
          <Pf2eCharInventoryTab
            v-else-if="activeTab === 'inventory'"
            :ctx="ctx"
            :actor="preparedActor"
            :derived="derived"
            :locale="loc"
            @drag-item="onDragSheetItem"
            @drop-gear="onDropGear"
          />

          <!-- 4. Spellcasting -->
          <Pf2eCharSpellcastingTab
            v-else-if="activeTab === 'spellcasting'"
            :ctx="ctx"
            :actor="preparedActor"
            :derived="derived"
            :locale="loc"
            @roll-report="rollReport"
            @drag-item="onDragSheetItem"
            @drag-card="onDragCard"
          />

          <!-- 5. Crafting -->
          <Pf2eCharCraftingTab
            v-else-if="activeTab === 'crafting'"
            :ctx="ctx"
            :actor="preparedActor"
            :raw-sys="rawSys"
            :locale="loc"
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
            :locale="loc"
            @patch-conditions="patchConditions"
            @post-item="postItemToChat"
          />

          <!-- 9. Biography -->
          <Pf2eCharBiographyTab
            v-else-if="activeTab === 'biography'"
            :ctx="ctx"
            :actor="preparedActor"
            :raw-sys="rawSys"
            @patch-details="patchDetails"
          />

          <!-- 10. Pathfinder Society -->
          <Pf2eCharPfsTab
            v-else-if="activeTab === 'pfs'"
            :ctx="ctx"
            :actor="preparedActor"
            :raw-sys="rawSys"
            @patch-system="patchSystem"
            @post-item="postItemToChat"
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
        </div>
      </div>
    </div>

    <Pf2eCharConfig v-model:open="configOpen" :ctx="ctx" :actor="preparedActor" />

    <Pf2eTransferDialog
      :transfer="transfer"
      :receiver="preparedActor.name"
      :locale="loc"
      :image-url="ctx.imageUrl"
      @close="transfer = null"
    />

    <!-- Attribute boosts -->
    <Pf2eAttributeBuilderModal
      v-model:open="abcOpen"
      :ctx="ctx"
      :actor="preparedActor"
      :raw-sys="rawSys"
      :derived="derived"
      :locale="loc"
      @patch-system="patchSystem"
    />
  </div>
</template>

<style scoped>
.frame {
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
