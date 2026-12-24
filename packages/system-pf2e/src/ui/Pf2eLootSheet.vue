<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiEnrichedText,
  DuiIconButton,
  DuiNumberField,
  DuiSegmented,
  DuiSelect,
  DuiSwitch,
  DuiTextArea,
  DuiTextField,
  pushToast,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import {
  buyFromMerchant,
  collectLootFromDefeated,
  prepareLootData,
  sellToMerchant,
  splitActorCoins,
  transferInventoryItem,
  type LootDerivedData,
} from '../actors/index.js';
import { coinsToCopper, copperToCoins, multiplyCoinsValue, type Coins } from '../inventory/index.js';
import { LootSystemSchema, type LootSystemData } from '../schemas/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { formatCoinsLabel } from './pf2eSheetHelpers.js';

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

const selectedCustomerId = ref('');
const showSellPanel = ref(false);

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const prepared = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  return doc.system?.derived ? doc : prepareLootData(doc);
});

const rawSys = computed<LootSystemData>(() => LootSystemSchema.parse(prepared.value?.system ?? {}));
const derived = computed<LootDerivedData | null>(
  () => (prepared.value?.system?.derived as LootDerivedData | undefined) ?? null,
);

const worldPcs = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getWorldActors().filter((a) => a.type === 'character');
});

watch(
  worldPcs,
  (list) => {
    if (!selectedCustomerId.value && list[0]) {
      selectedCustomerId.value = list[0].id;
    }
  },
  { immediate: true },
);

const selectedCustomer = computed(
  () => worldPcs.value.find((pc) => pc.id === selectedCustomerId.value) ?? worldPcs.value[0] ?? null,
);

const customerOptions = computed<SelectOption<string>[]>(() =>
  worldPcs.value.map((pc) => ({ value: pc.id, label: pc.name })),
);

const customerSellableItems = computed(() =>
  (selectedCustomer.value?.items ?? []).filter((i) => PHYSICAL_TYPES.has(i.type)),
);

const defeatedNpcs = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getWorldActors().filter((a) => {
    if (a.type !== 'npc') return false;
    const hp = (a.system?.['attributes'] as { hp?: { value?: number } } | undefined)?.hp?.value;
    const hasLoot =
      a.items.some((i) => PHYSICAL_TYPES.has(i.type)) ||
      coinsToCopper((a.system?.['coins'] as Partial<Coins> | undefined) ?? {}) > 0;
    return hp !== undefined && hp <= 0 && hasLoot;
  });
});

const modeOptions = computed(() => [
  { value: 'Loot', label: t('pf2e.loot.lootPile') },
  { value: 'Merchant', label: t('pf2e.loot.merchant') },
]);

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function pickPortrait(): void {
  if (!props.ctx.editable || !props.ctx.openFilePicker) return;
  props.ctx.openFilePicker({
    accept: 'image',
    onPick: (refStr) => props.ctx.updateDocument({ img: refStr }),
  });
}

function setCoin(denom: 'pp' | 'gp' | 'sp' | 'cp', val: number | null): void {
  if (!props.ctx.editable || val === null) return;
  patchSystem({ coins: { ...rawSys.value.coins, [denom]: Math.max(0, val) } });
}

function adjustedPriceLabel(item: ItemDocument, mult: number): string {
  const priceObj = item.system?.['price'] as { value?: Partial<Coins>; per?: number } | undefined;
  if (!priceObj?.value) return '—';
  const unitCp = Math.round(coinsToCopper(priceObj.value) / Math.max(1, priceObj.per ?? 1));
  if (unitCp <= 0) return '—';
  return formatCoinsLabel(multiplyCoinsValue(copperToCoins(unitCp), mult), loc.value);
}

function splitCoinsAcrossParty(): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor || !prepared.value) return;
  if (worldPcs.value.length === 0) return;
  const res = splitActorCoins(prepared.value, worldPcs.value);
  for (const pc of res.updatedRecipients) {
    const cleanSys = { ...(pc.system ?? {}) };
    delete cleanSys['derived'];
    props.ctx.updateWorldActor(pc.id, { system: cleanSys });
  }
  patchSystem({ coins: res.remainder });
  pushToast({
    tone: 'success',
    title: t('pf2e.loot.splitDone', {
      count: worldPcs.value.length,
      n: formatCoinsLabel(res.sharePerRecipient, loc.value),
    }),
  });
}

function collectDefeatedLoot(): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor || !prepared.value) return;
  if (defeatedNpcs.value.length === 0) {
    pushToast({ tone: 'info', title: t('pf2e.loot.noDefeatedLoot') });
    return;
  }
  const res = collectLootFromDefeated(prepared.value, defeatedNpcs.value);
  for (const def of res.updatedDefeated) {
    const cleanSys = { ...(def.system ?? {}) };
    delete cleanSys['derived'];
    props.ctx.updateWorldActor(def.id, { items: def.items, system: cleanSys });
  }
  const cleanLootSys = { ...(res.updatedLoot.system ?? {}) };
  delete cleanLootSys['derived'];
  props.ctx.updateDocument({ items: res.updatedLoot.items, system: cleanLootSys });
  pushToast({
    tone: 'success',
    title: t('pf2e.loot.collectedDefeated', { count: defeatedNpcs.value.length }),
  });
}

function takeOrBuyItem(item: ItemDocument): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor || !prepared.value) return;
  const pc = selectedCustomer.value;
  if (!pc) return;

  if (derived.value?.isMerchant) {
    const res = buyFromMerchant(prepared.value, pc, item.id, 1);
    if (!res.ok) {
      pushToast({ tone: 'warning', title: t('pf2e.character.notEnoughCoins') });
      return;
    }
    const cleanBuyerSys = { ...(res.updatedCustomer.system ?? {}) };
    delete cleanBuyerSys['derived'];
    props.ctx.updateWorldActor(pc.id, { items: res.updatedCustomer.items, system: cleanBuyerSys });
    const cleanMerchSys = { ...(res.updatedMerchant.system ?? {}) };
    delete cleanMerchSys['derived'];
    props.ctx.updateDocument({ items: res.updatedMerchant.items, system: cleanMerchSys });
    pushToast({
      tone: 'success',
      title: `${item.name} → ${pc.name} (${formatCoinsLabel(res.totalCost, loc.value)})`,
    });
  } else {
    const res = transferInventoryItem(prepared.value, pc, item.id);
    if (!res.ok) return;
    const cleanTargetSys = { ...(res.updatedTarget.system ?? {}) };
    delete cleanTargetSys['derived'];
    props.ctx.updateWorldActor(pc.id, { items: res.updatedTarget.items, system: cleanTargetSys });
    props.ctx.updateDocument({ items: res.updatedSource.items });
    pushToast({
      tone: 'info',
      title: t('pf2e.loot.transferDone', { name: item.name, name2: pc.name }),
    });
  }
}

function sellItemFromCustomer(item: ItemDocument): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor || !prepared.value) return;
  const pc = selectedCustomer.value;
  if (!pc) return;
  const res = sellToMerchant(prepared.value, pc, item.id, 1);
  if (!res.ok) {
    pushToast({ tone: 'warning', title: t('pf2e.character.notEnoughCoins') });
    return;
  }
  const cleanSellerSys = { ...(res.updatedCustomer.system ?? {}) };
  delete cleanSellerSys['derived'];
  props.ctx.updateWorldActor(pc.id, { items: res.updatedCustomer.items, system: cleanSellerSys });
  const cleanMerchSys = { ...(res.updatedMerchant.system ?? {}) };
  delete cleanMerchSys['derived'];
  props.ctx.updateDocument({ items: res.updatedMerchant.items, system: cleanMerchSys });
  pushToast({
    tone: 'success',
    title: `${item.name} → ${prepared.value.name} (+${formatCoinsLabel(res.totalCost, loc.value)})`,
  });
}

function postItem(item: ItemDocument): void {
  props.ctx.postChatCard({
    title: item.name,
    subtitle: prepared.value?.name,
    content: String(item.system?.['description'] ?? '') || item.name,
    img: resolvePf2eIcon(item.img, item.type),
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
    // ignore
  }
}
</script>

<template>
  <div
    v-if="prepared && derived"
    class="pf2e-sheet"
    @dragover.prevent
    @drop.prevent.stop="onDropSheet"
  >
    <header class="pf2e-header">
      <div class="pf2e-head-top">
        <button
          type="button"
          class="pls-portrait-btn"
          :disabled="!ctx.editable || !ctx.openFilePicker"
          :title="t('pf2e.character.changePortrait')"
          @click="pickPortrait"
        >
          <DuiAvatar
            :src="
              prepared.img ||
              heraldicPortraitDataUrl({ seed: prepared.id, name: prepared.name, size: 128 })
            "
            :name="prepared.name"
            size="lg"
          />
        </button>
        <div class="pf2e-head-main">
          <div class="pf2e-name-row">
            <DuiTextField
              v-if="ctx.editable"
              :model-value="prepared.name"
              size="sm"
              @update:model-value="ctx.updateDocument({ name: $event })"
            />
            <h2 v-else class="pf2e-name-title">{{ prepared.name }}</h2>
            <DuiBadge :tone="derived.isMerchant ? 'accent' : 'neutral'">
              {{ derived.isMerchant ? t('pf2e.loot.merchant') : t('pf2e.loot.loot') }}
            </DuiBadge>
            <DuiBadge tone="neutral">
              {{ formatCoinsLabel(copperToCoins(derived.totalValueCp), loc) }}
            </DuiBadge>
            <DuiButton
              v-if="ctx.editable"
              size="sm"
              variant="ghost"
              icon="user"
              :title="t('pf2e.common.prototypeToken')"
              @click="ctx.openPrototypeTokenConfig()"
            >
              {{ t('pf2e.common.prototypeToken') }}
            </DuiButton>
          </div>
        </div>
        <div class="pf2e-head-actions">
          <DuiSegmented
            v-if="ctx.editable"
            :model-value="rawSys.lootSheetType"
            :options="modeOptions"
            :label="t('pf2e.loot.sheetMode')"
            size="sm"
            data-testid="pf2e-loot-mode"
            @update:model-value="patchSystem({ lootSheetType: $event })"
          />
          <DuiIconButton
            v-if="ctx.isGm && ctx.spawnTokenOnScene"
            icon="user-plus"
            size="sm"
            :label="t('pf2e.common.spawn')"
            @click="ctx.spawnTokenOnScene()"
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

    <div class="pf2e-body">
      <div class="pf2e-scroll">
        <!-- Merchant Settings -->
        <div v-if="derived.isMerchant" class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.loot.merchantPricing') }}</div>
          <div class="pf2e-grid-2">
            <DuiNumberField
              :model-value="Math.round(rawSys.merchant.buyMultiplier * 100)"
              :label="t('pf2e.loot.buyPrice')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({ merchant: { ...rawSys.merchant, buyMultiplier: $event / 100 } })
              "
            />
            <DuiNumberField
              :model-value="Math.round(rawSys.merchant.sellMultiplier * 100)"
              :label="t('pf2e.loot.sellPrice')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({ merchant: { ...rawSys.merchant, sellMultiplier: $event / 100 } })
              "
            />
          </div>
          <div class="pf2e-row">
            <DuiSwitch
              :model-value="rawSys.merchant.unlimitedStock"
              :label="t('pf2e.loot.unlimitedStock')"
              :disabled="!ctx.editable"
              @update:model-value="
                patchSystem({ merchant: { ...rawSys.merchant, unlimitedStock: $event } })
              "
            />
            <DuiSwitch
              :model-value="rawSys.merchant.infiniteFunds"
              :label="t('pf2e.loot.infiniteFunds')"
              :disabled="!ctx.editable"
              @update:model-value="
                patchSystem({ merchant: { ...rawSys.merchant, infiniteFunds: $event } })
              "
            />
          </div>
        </div>

        <!-- Coins & Loot Actions -->
        <div class="pf2e-card">
          <div class="pf2e-card-head">
            <span>{{ `${t('pf2e.loot.coins')} (${formatCoinsLabel(rawSys.coins, loc)})` }}</span>
            <div v-if="ctx.editable" class="pf2e-row">
              <DuiButton
                v-if="!derived.isMerchant && ctx.isGm"
                variant="secondary"
                icon="backpack"
                size="sm"
                data-testid="pf2e-collect-defeated-btn"
                @click="collectDefeatedLoot"
              >
                {{ `${t('pf2e.loot.collectDefeated')} (${defeatedNpcs.length})` }}
              </DuiButton>
              <DuiButton
                v-if="!derived.isMerchant"
                variant="secondary"
                icon="coins"
                size="sm"
                data-testid="pf2e-split-coins-btn"
                @click="splitCoinsAcrossParty"
              >
                {{ t('pf2e.loot.splitAmongParty') }}
              </DuiButton>
            </div>
          </div>
          <div class="pf2e-grid-4">
            <DuiNumberField
              :model-value="rawSys.coins.pp"
              :label="t('pf2e.loot.pp')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="setCoin('pp', $event)"
            />
            <DuiNumberField
              :model-value="rawSys.coins.gp"
              :label="t('pf2e.loot.gp')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="setCoin('gp', $event)"
            />
            <DuiNumberField
              :model-value="rawSys.coins.sp"
              :label="t('pf2e.loot.sp')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="setCoin('sp', $event)"
            />
            <DuiNumberField
              :model-value="rawSys.coins.cp"
              :label="t('pf2e.loot.cp')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="setCoin('cp', $event)"
            />
          </div>
        </div>

        <!-- Customer Selector & Inventory -->
        <div class="pf2e-card">
          <div class="pf2e-card-head">
            <span>{{ `${t('pf2e.loot.inventory')} (${prepared.items.length})` }}</span>
            <div class="pf2e-row">
              <DuiSelect
                v-if="customerOptions.length > 0"
                v-model="selectedCustomerId"
                :options="customerOptions"
                size="sm"
                data-testid="pf2e-loot-customer"
              />
              <DuiButton
                v-if="derived.isMerchant && ctx.editable && selectedCustomer"
                variant="secondary"
                size="sm"
                data-testid="pf2e-loot-sell-toggle"
                @click="showSellPanel = !showSellPanel"
              >
                {{ t('pf2e.loot.sellFromPc') }}
              </DuiButton>
              <DuiButton
                v-if="ctx.editable"
                variant="secondary"
                icon="library"
                size="sm"
                @click="ctx.openCompendium({ tab: 'equipment' })"
              >
                {{ t('pf2e.loot.addItem') }}
              </DuiButton>
            </div>
          </div>

          <p v-if="prepared.items.length === 0" class="pf2e-muted">
            {{ t('pf2e.loot.emptyDragItemsHere') }}
          </p>
          <div
            v-for="it in prepared.items"
            :key="it.id"
            class="pf2e-list-item"
            data-testid="pf2e-loot-item-row"
          >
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
              <DuiBadge v-if="derived.isMerchant" tone="accent">
                {{ adjustedPriceLabel(it, rawSys.merchant.buyMultiplier) }}
              </DuiBadge>
            </div>
            <div class="pf2e-row">
              <DuiButton
                v-if="ctx.editable && selectedCustomer"
                variant="primary"
                size="sm"
                data-testid="pf2e-loot-transfer-btn"
                @click="takeOrBuyItem(it)"
              >
                {{ derived.isMerchant ? t('pf2e.loot.buy') : t('pf2e.loot.take') }}
              </DuiButton>
              <DuiIconButton
                icon="message-square"
                size="sm"
                :label="t('pf2e.common.toChat')"
                @click="postItem(it)"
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

          <!-- Sell from Selected Character (Merchant mode) -->
          <div
            v-if="derived.isMerchant && showSellPanel && selectedCustomer"
            class="pls-sell-box"
            data-testid="pf2e-loot-sell-panel"
          >
            <strong class="pf2e-muted">
              {{ `${t('pf2e.loot.sellFromPc')}: ${selectedCustomer.name}` }}
            </strong>
            <div
              v-for="sit in customerSellableItems"
              :key="`sell-${sit.id}`"
              class="pf2e-list-item"
            >
              <div class="pf2e-list-main">
                <img
                  :src="resolvePf2eIcon(sit.img, sit.type)"
                  :alt="sit.name"
                  class="pf2e-entity-icon"
                  loading="lazy"
                />
                <span>{{ sit.name }}</span>
                <DuiBadge tone="neutral">
                  {{ adjustedPriceLabel(sit, rawSys.merchant.sellMultiplier) }}
                </DuiBadge>
              </div>
              <DuiButton
                variant="secondary"
                size="sm"
                data-testid="pf2e-loot-sell-btn"
                @click="sellItemFromCustomer(sit)"
              >
                {{ t('pf2e.loot.sell') }}
              </DuiButton>
            </div>
            <p v-if="customerSellableItems.length === 0" class="pf2e-muted">—</p>
          </div>
        </div>

        <div v-if="rawSys.description.trim()" class="pf2e-card">
          <DuiEnrichedText :content="rawSys.description" :is-gm="ctx.isGm" />
        </div>
        <DuiTextArea
          v-if="ctx.editable"
          :model-value="rawSys.description"
          :label="t('pf2e.common.description')"
          :rows="3"
          @update:model-value="patchSystem({ description: $event })"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.pls-portrait-btn {
  padding: 0;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  cursor: pointer;
  flex: none;
  overflow: hidden;
  line-height: 0;
}

.pls-portrait-btn:disabled {
  cursor: default;
}

.pls-sell-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px dashed var(--dui-border-brass);
  background: var(--dui-sunken);
}
</style>
