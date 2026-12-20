<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSegmented,
  DuiTextArea,
  DuiTextField,
  pushToast,
  useI18n,
} from '@delve/ui';
import { prepareLootData, type LootDerivedData } from '../actors/index.js';
import { splitCoinsEvenly, addCoins, normalizeCoins } from '../inventory/index.js';
import { LootSystemSchema, type LootSystemData } from '../schemas/index.js';
import { formatCoinsLabel } from './pf2eSheetHelpers.js';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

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

function setCoin(denom: 'pp' | 'gp' | 'sp' | 'cp', val: number | null): void {
  if (!props.ctx.editable || val === null) return;
  patchSystem({ coins: { ...rawSys.value.coins, [denom]: Math.max(0, val) } });
}

function splitCoinsAcrossParty(): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor) return;
  const pcs = props.ctx.getWorldActors().filter((a) => a.type === 'character');
  if (pcs.length === 0) return;
  const { shares, remainder } = splitCoinsEvenly(rawSys.value.coins, pcs.length);
  const eachShare = shares[0] ?? { pp: 0, gp: 0, sp: 0, cp: 0 };
  for (let i = 0; i < pcs.length; i++) {
    const pc = pcs[i]!;
    const share = shares[i] ?? eachShare;
    const existing = normalizeCoins(
      (pc.system?.['coins'] as Record<string, number> | undefined) ?? {},
    );
    const cleanSys = { ...(pc.system ?? {}) };
    delete cleanSys['derived'];
    props.ctx.updateWorldActor(pc.id, {
      system: { ...cleanSys, coins: addCoins(existing, share) },
    });
  }
  patchSystem({ coins: remainder });
  pushToast({
    tone: 'success',
    title: t('pf2e.loot.splitDone', {
      count: pcs.length,
      n: formatCoinsLabel(eachShare, loc.value),
    }),
  });
}

function takeItemToFirstPc(item: ItemDocument): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor) return;
  const pc = props.ctx.getWorldActors().find((a) => a.type === 'character');
  if (!pc) return;
  props.ctx.updateWorldActor(pc.id, { items: [...pc.items, structuredClone(item)] });
  props.ctx.deleteEmbeddedItem(item.id);
  pushToast({
    tone: 'info',
    title: t('pf2e.loot.transferDone', { name: item.name, name2: pc.name }),
  });
}
</script>

<template>
  <div v-if="prepared && derived" class="pf2e-sheet">
    <header class="pf2e-header">
      <div class="pf2e-head-top">
        <DuiAvatar :src="prepared.img" :name="prepared.name" size="lg" />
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
          </div>
        </div>
        <div class="pf2e-head-actions">
          <DuiSegmented
            v-if="ctx.editable"
            :model-value="rawSys.lootSheetType"
            :options="modeOptions"
            :label="t('pf2e.loot.sheetMode')"
            size="sm"
            @update:model-value="patchSystem({ lootSheetType: $event })"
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
        </div>

        <div class="pf2e-card">
          <div class="pf2e-card-head">
            <span>{{ t('pf2e.loot.coins') }} ({{ formatCoinsLabel(rawSys.coins, loc) }})</span>
            <DuiButton
              v-if="ctx.editable && !derived.isMerchant"
              variant="secondary"
              icon="coins"
              size="sm"
              @click="splitCoinsAcrossParty"
            >
              {{ t('pf2e.loot.splitAmongParty') }}
            </DuiButton>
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

        <div class="pf2e-card">
          <div class="pf2e-card-head">
            <span>{{ t('pf2e.loot.inventory') }} ({{ prepared.items.length }})</span>
            <DuiButton
              v-if="ctx.editable"
              variant="secondary"
              icon="library"
              size="sm"
              @click="ctx.openCompendium({ category: 'equipment' })"
            >
              {{ t('pf2e.loot.addItem') }}
            </DuiButton>
          </div>
          <p v-if="prepared.items.length === 0" class="pf2e-muted">
            {{ t('pf2e.loot.emptyDragItemsHere') }}
          </p>
          <div v-for="it in prepared.items" :key="it.id" class="pf2e-list-item">
            <div class="pf2e-list-main">
              <DuiBadge tone="neutral">{{ it.type }}</DuiBadge>
              <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(it)">
                {{ it.name }}
              </button>
              <span class="pf2e-muted">×{{ Number(it.system?.['quantity'] ?? 1) }}</span>
            </div>
            <div class="pf2e-row">
              <DuiButton
                v-if="ctx.editable"
                variant="secondary"
                size="sm"
                @click="takeItemToFirstPc(it)"
              >
                {{ derived.isMerchant ? t('pf2e.loot.buy') : t('pf2e.loot.take') }}
              </DuiButton>
              <DuiIconButton
                v-if="ctx.editable"
                icon="trash-2"
                size="sm"
                :label="t('pf2e.common.delete')"
                @click="ctx.deleteEmbeddedItem(it.id)"
              />
            </div>
          </div>
        </div>

        <DuiTextArea
          :model-value="rawSys.description"
          :label="t('pf2e.common.description')"
          :disabled="!ctx.editable"
          :rows="3"
          @update:model-value="patchSystem({ description: $event })"
        />
      </div>
    </div>
  </div>
</template>
