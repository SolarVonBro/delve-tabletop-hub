<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  DuiSwitch,
  confirmDialog,
  pushToast,
  useI18n,
  vTooltip,
} from '@delve/ui';
import { prepareLootData, resolveActiveParty, type LootDerivedData } from '../actors/index.js';
import { LootSystemSchema, type LootSystemData } from '../schemas/index.js';
import Pf2eRichField from './Pf2eRichField.vue';
import Pf2eCharInventoryTab from './character/Pf2eCharInventoryTab.vue';
import Pf2eDistributeCoins from './loot/Pf2eDistributeCoins.vue';
import Pf2eLootPortrait from './loot/Pf2eLootPortrait.vue';
import Pf2eLootTokens from './loot/Pf2eLootTokens.vue';
import Pf2eMerchantTerms from './loot/Pf2eMerchantTerms.vue';
import { shareTakers } from './loot/lootSheet.js';
import { useSheetDrag } from './sheetDrag.js';

/** Sheet of a chest and of a shop (`actors/loot/sheet.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{ ctx: SheetContext<ActorDocument> }>();
const { t } = useI18n();

const locale = computed(() => props.ctx.locale.value);
const actor = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  return doc && (doc.system.derived ? doc : prepareLootData(doc));
});
const system = computed<LootSystemData>(() => LootSystemSchema.parse(actor.value?.system ?? {}));
const derived = computed(
  () => (actor.value?.system.derived as LootDerivedData | undefined) ?? null,
);
const isMerchant = computed(() => system.value.lootSheetType === 'Merchant');

const { dragItem, dropSheet, dropGear } = useSheetDrag(() => props.ctx, actor);

function patchSystem(patch: Partial<LootSystemData>): void {
  if (!props.ctx.editable) return;
  const { derived: _derived, ...own } = props.ctx.getRawDocument()?.system ?? {};
  props.ctx.updateDocument({ system: { ...own, ...patch } });
}

function rename(ev: Event): void {
  const field = ev.target as HTMLInputElement;
  const name = field.value.trim();
  if (name && name !== actor.value?.name) props.ctx.updateDocument({ name });
  else field.value = actor.value?.name ?? '';
}

const types = computed(() => [
  { value: 'Loot' as const, label: t('pf2e.loot.loot') },
  { value: 'Merchant' as const, label: t('pf2e.loot.merchant') },
]);
const typeHint = computed(() =>
  [
    `${t('pf2e.loot.loot')}: ${t('pf2e.loot.lootHint')}`,
    `${t('pf2e.loot.merchant')}: ${t('pf2e.loot.merchantHint')}`,
  ].join('\n'),
);

// Coins, bodies and the party stash
const sharing = ref(false);
const looting = ref(false);

function shareCoins(): void {
  if (shareTakers(props.ctx).length > 0) sharing.value = true;
  else pushToast({ tone: 'warning', title: t('pf2e.loot.noTakers') });
}

function lootTokens(): void {
  if ((props.ctx.getSelectedTokens?.() ?? []).length > 0) looting.value = true;
  else pushToast({ tone: 'warning', title: t('pf2e.loot.noTokens') });
}

const party = computed(() => {
  void props.ctx.revision.value;
  return resolveActiveParty(
    props.ctx.getWorldActors(),
    props.ctx.getSystemSetting?.<string>('activeParty'),
  );
});
async function sendToStash(ev: MouseEvent): Promise<void> {
  const target = party.value;
  if (!target || !actor.value) return;
  const { name } = actor.value;
  const sure =
    ev.shiftKey ||
    (await confirmDialog({
      title: t('pf2e.loot.toStash'),
      message: t('pf2e.loot.toStashText', { name, party: target.name }),
      confirmLabel: t('pf2e.loot.send'),
    }));
  if (!sure) return;
  const sent = await props.ctx.sendEverything?.(target.id);
  pushToast(
    sent
      ? { tone: 'success', title: t('pf2e.loot.toStashDone', { name }) }
      : { tone: 'info', title: t('pf2e.gear.nothingHere') },
  );
}
</script>

<template>
  <div
    v-if="actor && derived"
    class="pf2e-sheet"
    data-testid="pf2e-loot-sheet"
    @dragover.prevent
    @drop.prevent.stop="dropSheet"
  >
    <div class="columns">
      <aside class="side" :aria-label="t('pf2e.loot.sidebar')">
        <Pf2eLootPortrait :ctx="ctx" :actor="actor" :name="actor.name" />

        <div v-if="ctx.isGm && !isMerchant" class="tools">
          <DuiButton
            size="sm"
            variant="secondary"
            icon="coins"
            data-testid="pf2e-split-coins"
            @click="shareCoins"
          >
            {{ t('pf2e.loot.share') }}
          </DuiButton>
          <DuiButton
            v-if="ctx.lootTokens"
            size="sm"
            variant="secondary"
            icon="skull"
            data-testid="pf2e-loot-tokens"
            @click="lootTokens"
          >
            {{ t('pf2e.loot.lootTokens') }}
          </DuiButton>
          <DuiButton
            v-if="ctx.sendEverything"
            size="sm"
            variant="secondary"
            icon="send"
            :disabled="!party"
            :title="party ? undefined : t('pf2e.loot.noParty')"
            data-testid="pf2e-to-stash"
            @click="sendToStash"
          >
            {{ t('pf2e.loot.toStash') }}
          </DuiButton>
          <DuiSwitch
            :model-value="system.hiddenWhenEmpty"
            :label="t('pf2e.loot.hiddenWhenEmpty')"
            :description="t('pf2e.loot.hiddenWhenEmptyHint')"
            data-testid="pf2e-hidden-when-empty"
            @update:model-value="patchSystem({ hiddenWhenEmpty: $event })"
          />
        </div>
        <Pf2eMerchantTerms
          v-if="isMerchant && ctx.editable"
          :terms="system.merchant"
          @change="patchSystem({ merchant: $event })"
        />

        <section
          v-if="ctx.editable || system.description.trim()"
          data-testid="pf2e-loot-description"
        >
          <h3>{{ t('pf2e.common.description') }}</h3>
          <Pf2eRichField
            :ctx="ctx"
            :text="system.description"
            :label="t('pf2e.common.description')"
            name="loot-description"
            @save="patchSystem({ description: $event })"
          />
        </section>
      </aside>

      <div class="main">
        <header class="pf2e-header">
          <div class="line">
            <input
              v-if="ctx.editable"
              class="title"
              type="text"
              :value="actor.name"
              :placeholder="t('pf2e.loot.loot')"
              :aria-label="t('pf2e.loot.name')"
              data-testid="pf2e-loot-name"
              @change="rename"
              @keydown.enter="($event.target as HTMLInputElement).blur()"
            />
            <h2 v-else class="pf2e-name-title title">{{ actor.name }}</h2>
            <span v-tooltip="typeHint" class="hint" tabindex="0" :aria-label="typeHint">
              <DuiIcon name="info" :size="15" />
            </span>
            <DuiSelect
              v-if="ctx.editable"
              class="type"
              inline
              size="sm"
              :model-value="system.lootSheetType"
              :options="types"
              :aria-label="t('pf2e.loot.sheetMode')"
              data-testid="pf2e-loot-type"
              @update:model-value="patchSystem({ lootSheetType: $event })"
            />
            <span v-else class="pf2e-trait" data-testid="pf2e-loot-type">
              {{ t(isMerchant ? 'pf2e.loot.merchant' : 'pf2e.loot.loot') }}
            </span>
            <div class="pf2e-head-actions">
              <DuiIconButton
                v-if="ctx.isGm && ctx.spawnTokenOnScene"
                icon="user-plus"
                size="sm"
                :label="t('pf2e.common.spawn')"
                @click="ctx.spawnTokenOnScene()"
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
        </header>
        <Pf2eCharInventoryTab
          :ctx="ctx"
          :actor="actor"
          :derived="derived"
          :locale="locale"
          @drag-item="dragItem"
          @drop-gear="dropGear"
        />
      </div>
    </div>

    <Pf2eDistributeCoins v-model:open="sharing" :ctx="ctx" :actor="actor" :locale="locale" />
    <Pf2eLootTokens v-model:open="looting" :ctx="ctx" :name="actor.name" />
  </div>
</template>

<style scoped src="./character/sidebar.css"></style>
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

.tools {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
}

.tools :deep(button) {
  height: auto;
  min-height: 28px;
  padding-block: 4px;
  line-height: 1.25;
  text-align: center;
  white-space: normal;
}

.tools :deep(.dui-switch) {
  gap: 8px;
}

.line {
  display: flex;
  align-items: center;
  gap: 7px;
}

.title {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
}

input.title {
  padding: 0 5px;
  border: 1px solid transparent;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text);
  font-family: var(--dui-font-heading);
  font-size: 1.35rem;
  font-weight: 700;
}

input.title:hover,
input.title:focus {
  border-color: var(--dui-border);
  background: var(--dui-raised);
}

.hint {
  color: var(--dui-text-muted);
  line-height: 0;
}

.type {
  flex: none;
  width: 124px;
}
</style>
