<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SystemToolContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiIcon,
  DuiNumberField,
  DuiSelect,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import { resolvePf2eIcon } from '../../icons/index.js';
import type { Coins } from '../../inventory/index.js';
import {
  generateMerchantShopAsync,
  generateTreasureHoardAsync,
  getTreasureBudgetForLevel,
  type MerchantSpecialty,
} from '../../tools/treasureGenerator.js';
import type { LazyPf2eCompendiumStore } from '../lazyCompendiumStore.js';

const props = defineProps<{
  ctx: SystemToolContext;
  store: LazyPf2eCompendiumStore;
}>();

const { t } = useI18n();

const mode = ref<'hoard' | 'merchant'>('hoard');
const level = ref(1);
const partySize = ref(4);
const specialty = ref<MerchantSpecialty>('general');
const stockSize = ref(10);
const buyMultiplier = ref(1);
const sellMultiplier = ref(0.5);
const customName = ref('');
const rollCounter = ref(1);
const generating = ref(false);

const previewActor = ref<ActorDocument | null>(null);
const previewItems = ref<ItemDocument[]>([]);
const previewCoins = ref<Coins>({ pp: 0, gp: 0, sp: 0, cp: 0 });

const locale = computed(() => props.ctx.locale.value);

const budget = computed(() => getTreasureBudgetForLevel(level.value));
const extraPcCurrencyGp = computed(
  () => Math.max(0, partySize.value - 4) * budget.value.currencyPerExtraPcGp,
);
const totalCurrencyGp = computed(() => budget.value.currencyGp + extraPcCurrencyGp.value);

const specialtyOptions = computed<SelectOption<MerchantSpecialty>[]>(() => [
  { value: 'general', label: t('pf2e.tools.treasure.specialties.general') },
  { value: 'blacksmith', label: t('pf2e.tools.treasure.specialties.blacksmith') },
  { value: 'alchemist', label: t('pf2e.tools.treasure.specialties.alchemist') },
  { value: 'magic', label: t('pf2e.tools.treasure.specialties.magic') },
  { value: 'tavern', label: t('pf2e.tools.treasure.specialties.tavern') },
]);

function itemLevel(item: ItemDocument): number {
  const sys = item.system as Record<string, unknown>;
  const lv = Number(sys.level ?? 0);
  return Number.isFinite(lv) ? lv : 0;
}

function itemPriceLabel(item: ItemDocument): string {
  const sys = item.system as Record<string, unknown>;
  const price = sys.price as Record<string, unknown> | undefined;
  const coins = (
    price?.value && typeof price.value === 'object' ? price.value : price
  ) as Record<string, unknown> | undefined;
  const pp = Number(coins?.pp ?? 0);
  const gp = Number(coins?.gp ?? 0);
  const sp = Number(coins?.sp ?? 0);
  const cp = Number(coins?.cp ?? 0);
  const parts: string[] = [];
  if (pp > 0) parts.push(`${pp} ${t('pf2e.tools.treasure.coinLabels.pp')}`);
  if (gp > 0) parts.push(`${gp} ${t('pf2e.tools.treasure.coinLabels.gp')}`);
  if (sp > 0) parts.push(`${sp} ${t('pf2e.tools.treasure.coinLabels.sp')}`);
  if (cp > 0) parts.push(`${cp} ${t('pf2e.tools.treasure.coinLabels.cp')}`);
  return parts.length > 0 ? parts.join(' ') : `0 ${t('pf2e.tools.treasure.coinLabels.gp')}`;
}

function itemIcon(item: ItemDocument): string {
  return resolvePf2eIcon(item.img, item.type);
}

async function generate(): Promise<void> {
  generating.value = true;
  rollCounter.value += 1;
  const seed = `${mode.value}-${level.value}-${specialty.value}-${rollCounter.value}-${Date.now()}`;
  try {
    if (mode.value === 'hoard') {
      const result = await generateTreasureHoardAsync(level.value, props.store, {
        partySize: partySize.value,
        name: customName.value.trim() || undefined,
        locale: locale.value,
        seed,
      });
      previewActor.value = result.lootActor;
      previewItems.value = [...result.items];
      previewCoins.value = { ...result.coins };
    } else {
      const shop = await generateMerchantShopAsync(level.value, specialty.value, props.store, {
        name: customName.value.trim() || undefined,
        stockSize: stockSize.value,
        buyMultiplier: buyMultiplier.value,
        sellMultiplier: sellMultiplier.value,
        locale: locale.value,
        seed,
      });
      previewActor.value = shop;
      previewItems.value = [...shop.items];
      const sysCoins = (shop.system.coins as Coins | undefined) ?? { pp: 0, gp: 0, sp: 0, cp: 0 };
      previewCoins.value = {
        pp: sysCoins.pp ?? 0,
        gp: sysCoins.gp ?? 0,
        sp: sysCoins.sp ?? 0,
        cp: sysCoins.cp ?? 0,
      };
    }
  } finally {
    generating.value = false;
  }
}

function removeItem(itemId: string): void {
  previewItems.value = previewItems.value.filter((it) => it.id !== itemId);
}

function switchMode(next: 'hoard' | 'merchant'): void {
  if (mode.value === next) return;
  mode.value = next;
  customName.value = '';
  void generate();
}

function createActorInWorld(spawnOnScene: boolean): void {
  if (!previewActor.value) return;
  const cloned = JSON.parse(JSON.stringify(previewActor.value)) as ActorDocument;
  cloned.id = `loot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  if (customName.value.trim()) {
    cloned.name = customName.value.trim();
  }
  cloned.items = JSON.parse(JSON.stringify(previewItems.value)) as ItemDocument[];
  cloned.system = {
    ...cloned.system,
    coins: { ...previewCoins.value },
  };
  const created = props.ctx.createActor(cloned, {
    openSheet: true,
    spawnOnScene,
  });
  props.ctx.notify?.(
    t('pf2e.tools.treasure.createdToast', { name: created.name }),
    'success',
  );
}

onMounted(() => {
  void props.ctx.revision.value;
  const pcs = props.ctx.getWorldActors().filter((a) => a.type === 'character');
  if (pcs.length > 0) {
    const avg =
      pcs.reduce((sum, pc) => {
        const lv = Number(
          ((pc.system?.details as Record<string, unknown> | undefined)?.level ?? 1) as number,
        );
        return sum + (Number.isFinite(lv) ? lv : 1);
      }, 0) / pcs.length;
    level.value = Math.max(1, Math.min(20, Math.round(avg)));
    partySize.value = Math.max(1, Math.min(10, pcs.length));
  }
  void generate();
});
</script>

<template>
  <div class="pf2e-treas" data-testid="pf2e-treasure-generator">
    <!-- Mode Switch -->
    <div class="treas-mode-bar">
      <button
        type="button"
        class="treas-mode-btn"
        :class="{ active: mode === 'hoard' }"
        data-testid="pf2e-treas-mode-hoard"
        @click="switchMode('hoard')"
      >
        <DuiIcon name="gem" :size="15" />
        {{ t('pf2e.tools.treasure.modeHoard') }}
      </button>
      <button
        type="button"
        class="treas-mode-btn"
        :class="{ active: mode === 'merchant' }"
        data-testid="pf2e-treas-mode-merchant"
        @click="switchMode('merchant')"
      >
        <DuiIcon name="coins" :size="15" />
        {{ t('pf2e.tools.treasure.modeMerchant') }}
      </button>
    </div>

    <!-- Controls Grid -->
    <div class="treas-controls">
      <DuiNumberField
        :model-value="level"
        :label="
          mode === 'hoard'
            ? t('pf2e.tools.treasure.partyLevel')
            : t('pf2e.tools.treasure.shopLevel')
        "
        :min="1"
        :max="20"
        :step="1"
        size="sm"
        @update:model-value="$event !== null && (level = $event)"
      />

      <DuiNumberField
        v-if="mode === 'hoard'"
        :model-value="partySize"
        :label="t('pf2e.tools.treasure.partySize')"
        :min="1"
        :max="10"
        :step="1"
        size="sm"
        @update:model-value="$event !== null && (partySize = $event)"
      />

      <DuiSelect
        v-else
        :model-value="specialty"
        :options="specialtyOptions"
        :label="t('pf2e.tools.treasure.specialty')"
        size="sm"
        data-testid="pf2e-treas-specialty"
        @update:model-value="specialty = $event"
      />

      <DuiNumberField
        v-if="mode === 'merchant'"
        :model-value="stockSize"
        :label="t('pf2e.tools.treasure.stockSize')"
        :min="4"
        :max="24"
        :step="1"
        size="sm"
        @update:model-value="$event !== null && (stockSize = $event)"
      />

      <DuiTextField
        v-model="customName"
        :label="t('pf2e.tools.treasure.customName')"
        :placeholder="previewActor?.name ?? ''"
        size="sm"
      />

      <div class="treas-gen-btn-wrap">
        <DuiButton
          variant="primary"
          size="sm"
          icon="refresh-cw"
          :loading="generating"
          data-testid="pf2e-treas-generate"
          @click="generate"
        >
          {{ t('pf2e.tools.treasure.generateBtn') }}
        </DuiButton>
      </div>
    </div>

    <!-- Merchant Multipliers Row -->
    <div v-if="mode === 'merchant'" class="treas-mult-row">
      <DuiNumberField
        :model-value="buyMultiplier"
        :label="t('pf2e.tools.treasure.buyMultiplier')"
        :min="0.25"
        :max="3"
        :step="0.1"
        size="sm"
        @update:model-value="$event !== null && (buyMultiplier = $event)"
      />
      <DuiNumberField
        :model-value="sellMultiplier"
        :label="t('pf2e.tools.treasure.sellMultiplier')"
        :min="0.1"
        :max="1.5"
        :step="0.05"
        size="sm"
        @update:model-value="$event !== null && (sellMultiplier = $event)"
      />
    </div>

    <!-- GM Core Table 10-9 Budget Summary (Hoard Mode) -->
    <div v-if="mode === 'hoard'" class="treas-budget-strip" data-testid="pf2e-treas-budget">
      <div class="treas-stat">
        <span class="treas-stat-lbl">{{ t('pf2e.tools.treasure.totalValue') }}</span>
        <span class="treas-stat-val">
          {{ budget.totalValueGp }} {{ t('pf2e.tools.treasure.coinLabels.gp') }}
        </span>
      </div>
      <div class="treas-stat">
        <span class="treas-stat-lbl">{{ t('pf2e.tools.treasure.permanentItems') }}</span>
        <span class="treas-stat-val">
          {{ budget.permanentItems.map((s) => `${s.count}× ${t('pf2e.common.lv')}${s.itemLevel}`).join(', ') }}
        </span>
      </div>
      <div class="treas-stat">
        <span class="treas-stat-lbl">{{ t('pf2e.tools.treasure.consumables') }}</span>
        <span class="treas-stat-val">
          {{ budget.consumables.map((s) => `${s.count}× ${t('pf2e.common.lv')}${s.itemLevel}`).join(', ') }}
        </span>
      </div>
      <div class="treas-stat">
        <span class="treas-stat-lbl">{{ t('pf2e.tools.treasure.currencyBudget') }}</span>
        <span class="treas-stat-val">
          {{ totalCurrencyGp }} {{ t('pf2e.tools.treasure.coinLabels.gp') }}
        </span>
      </div>
    </div>

    <!-- Editable Coins Strip -->
    <div class="treas-coins-bar">
      <span class="treas-coins-title">{{ t('pf2e.tools.treasure.coins') }}</span>
      <DuiNumberField
        :model-value="previewCoins.pp"
        :label="t('pf2e.tools.treasure.coinLabels.pp')"
        :min="0"
        size="sm"
        @update:model-value="$event !== null && (previewCoins = { ...previewCoins, pp: $event })"
      />
      <DuiNumberField
        :model-value="previewCoins.gp"
        :label="t('pf2e.tools.treasure.coinLabels.gp')"
        :min="0"
        size="sm"
        @update:model-value="$event !== null && (previewCoins = { ...previewCoins, gp: $event })"
      />
      <DuiNumberField
        :model-value="previewCoins.sp"
        :label="t('pf2e.tools.treasure.coinLabels.sp')"
        :min="0"
        size="sm"
        @update:model-value="$event !== null && (previewCoins = { ...previewCoins, sp: $event })"
      />
      <DuiNumberField
        :model-value="previewCoins.cp"
        :label="t('pf2e.tools.treasure.coinLabels.cp')"
        :min="0"
        size="sm"
        @update:model-value="$event !== null && (previewCoins = { ...previewCoins, cp: $event })"
      />
    </div>

    <!-- Preview Item List -->
    <div class="treas-items">
      <div class="treas-items-head">
        <span>{{ t('pf2e.tools.treasure.generatedItems') }}</span>
        <DuiBadge tone="accent" size="sm">{{ previewItems.length }}</DuiBadge>
      </div>
      <div v-if="previewItems.length === 0" class="treas-empty">
        {{ t('pf2e.tools.treasure.emptyItems') }}
      </div>
      <div
        v-for="item in previewItems"
        :key="item.id"
        class="treas-item-row"
        data-testid="pf2e-treas-item-row"
      >
        <img :src="itemIcon(item)" alt="" class="treas-item-icon" />
        <div class="treas-item-meta">
          <span class="treas-item-name">{{ item.name }}</span>
          <span class="treas-item-sub">
            {{ t('pf2e.common.lv') }} {{ itemLevel(item) }} · {{ itemPriceLabel(item) }}
          </span>
        </div>
        <DuiButton
          size="sm"
          variant="ghost"
          icon="trash-2"
          :aria-label="t('pf2e.tools.common.remove')"
          @click="removeItem(item.id)"
        />
      </div>
    </div>

    <!-- Footer Create Actions -->
    <div class="treas-footer">
      <DuiButton
        variant="secondary"
        size="sm"
        icon="backpack"
        :disabled="!previewActor"
        data-testid="pf2e-treas-create-only"
        @click="createActorInWorld(false)"
      >
        {{
          mode === 'hoard'
            ? t('pf2e.tools.treasure.createLootBtn')
            : t('pf2e.tools.treasure.createMerchantBtn')
        }}
      </DuiButton>
      <DuiButton
        variant="primary"
        size="sm"
        icon="map-pin"
        :disabled="!previewActor"
        data-testid="pf2e-treas-create-spawn"
        @click="createActorInWorld(true)"
      >
        {{ t('pf2e.tools.treasure.createAndSpawnBtn') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped>
.pf2e-treas {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 0;
  padding: 12px;
  background: var(--dui-bg);
  color: var(--dui-text);
}

.treas-mode-bar {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.treas-mode-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
  font-weight: 600;
  cursor: pointer;
}

.treas-mode-btn.active {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  border-color: var(--dui-accent);
}

.treas-controls {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 8px;
  align-items: end;
}

.treas-mult-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.treas-gen-btn-wrap {
  display: flex;
  justify-content: flex-end;
}

.treas-budget-strip {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-panel);
}

.treas-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.treas-stat-lbl {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--dui-text-muted);
}

.treas-stat-val {
  font-size: var(--dui-text-xs);
  font-weight: 700;
  color: var(--dui-accent);
}

.treas-coins-bar {
  display: grid;
  grid-template-columns: auto repeat(4, minmax(0, 1fr));
  gap: 8px;
  align-items: end;
  padding: 8px 10px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
}

.treas-coins-title {
  font-size: var(--dui-text-xs);
  font-weight: 600;
  color: var(--dui-text-muted);
  padding-bottom: 6px;
}

.treas-items {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.treas-items-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--dui-text-xs);
  font-weight: 600;
  color: var(--dui-text-muted);
}

.treas-item-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
}

.treas-item-icon {
  width: 26px;
  height: 26px;
  border-radius: var(--dui-radius-sm);
  object-fit: cover;
  flex: none;
  border: 1px solid var(--dui-border-brass);
}

.treas-item-meta {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.treas-item-name {
  font-size: var(--dui-text-xs);
  font-weight: 600;
  color: var(--dui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.treas-item-sub {
  font-size: 11px;
  color: var(--dui-text-muted);
}

.treas-empty {
  padding: 16px;
  text-align: center;
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}

.treas-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--dui-border);
}
</style>
