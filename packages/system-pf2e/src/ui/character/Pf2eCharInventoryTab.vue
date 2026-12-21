<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiProgressBar,
  DuiSelect,
  pushToast,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { addCoins, coinsToCopper, copperToCoins, subtractCoins } from '../../inventory/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import type { CharacterDerivedData } from '../../actors/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

const DELVE_DRAG_MIME = 'application/x-delve-drag';
const PHYSICAL_GROUPS = [
  'weapon',
  'armor',
  'shield',
  'consumable',
  'equipment',
  'treasure',
] as const;

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'post-item': [item: ItemDocument, category?: string];
  'drag-item': [ev: DragEvent, item: ItemDocument, actionKind: 'spell' | 'item' | 'action'];
}>();

const { t } = useI18n();
const coinDeltaMode = ref<'none' | 'add' | 'spend'>('none');
const deltaGp = ref<number | null>(0);
const deltaSp = ref<number | null>(0);
const deltaCp = ref<number | null>(0);
const openContainers = ref<Record<string, boolean>>({});

const containers = computed(() => props.actor.items.filter((i) => i.type === 'backpack'));
const containerIds = computed(() => new Set(containers.value.map((c) => c.id)));

const looseItemsByGroup = computed(() => {
  const out: Record<string, ItemDocument[]> = {};
  for (const g of PHYSICAL_GROUPS) out[g] = [];
  for (const it of props.actor.items) {
    if (!(PHYSICAL_GROUPS as readonly string[]).includes(it.type)) continue;
    const cid = typeof it.system?.['containerId'] === 'string' ? it.system['containerId'] : null;
    if (cid && containerIds.value.has(cid)) continue;
    out[it.type]!.push(it);
  }
  return out;
});

function itemsInContainer(containerId: string): ItemDocument[] {
  return props.actor.items.filter((i) => i.system?.['containerId'] === containerId);
}

const carryTypeOptions = computed<SelectOption<string>[]>(() => [
  { value: 'held', label: t('pf2e.character.carry.held') },
  { value: 'worn', label: t('pf2e.character.carry.worn') },
  { value: 'stowed', label: t('pf2e.character.carry.stowed') },
  { value: 'dropped', label: t('pf2e.character.carry.dropped') },
]);

const containerSelectOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.character.noContainer') },
  ...containers.value.map((c) => ({ value: c.id, label: c.name })),
]);

function setCoin(denom: 'pp' | 'gp' | 'sp' | 'cp', val: number | null): void {
  if (!props.ctx.editable || val === null) return;
  emit('patch-system', { coins: { ...props.rawSys.coins, [denom]: Math.max(0, Math.trunc(val)) } });
}

function applyCoinDelta(): void {
  if (!props.ctx.editable) return;
  const amount = {
    pp: 0,
    gp: Math.max(0, Math.trunc(deltaGp.value ?? 0)),
    sp: Math.max(0, Math.trunc(deltaSp.value ?? 0)),
    cp: Math.max(0, Math.trunc(deltaCp.value ?? 0)),
  };
  if (coinDeltaMode.value === 'add') {
    emit('patch-system', { coins: addCoins(props.rawSys.coins, amount) });
    coinDeltaMode.value = 'none';
  } else if (coinDeltaMode.value === 'spend') {
    const res = subtractCoins(props.rawSys.coins, amount);
    if (!res.ok) {
      pushToast({ tone: 'warning', title: t('pf2e.character.notEnoughCoins') });
      return;
    }
    emit('patch-system', { coins: res.remaining });
    coinDeltaMode.value = 'none';
  }
}

function exchangeCoins(): void {
  if (!props.ctx.editable) return;
  const totalCp = coinsToCopper(props.rawSys.coins);
  emit('patch-system', { coins: copperToCoins(totalCp, { usePlatinum: props.rawSys.coins.pp > 0 }) });
}

function setCarryType(item: ItemDocument, carryType: string): void {
  if (!props.ctx.editable) return;
  const equipped = carryType === 'worn' || carryType === 'held';
  props.ctx.updateEmbeddedItem(item.id, {
    system: {
      ...item.system,
      carryType,
      equipped,
      ...(carryType !== 'stowed' ? { containerId: null } : {}),
    },
  });
}

function setItemContainer(item: ItemDocument, containerId: string): void {
  if (!props.ctx.editable) return;
  props.ctx.updateEmbeddedItem(item.id, {
    system: {
      ...item.system,
      containerId: containerId || null,
      ...(containerId ? { carryType: 'stowed', equipped: false } : {}),
    },
  });
}

function stepQuantity(item: ItemDocument, delta: number): void {
  if (!props.ctx.editable) return;
  const cur = Number(item.system?.['quantity'] ?? 1);
  const next = Math.max(0, cur + delta);
  if (next === 0) {
    props.ctx.deleteEmbeddedItem(item.id);
    return;
  }
  props.ctx.updateEmbeddedItem(item.id, { system: { ...item.system, quantity: next } });
}

function toggleInvested(item: ItemDocument): void {
  if (!props.ctx.editable) return;
  props.ctx.updateEmbeddedItem(item.id, {
    system: { ...item.system, invested: !item.system?.['invested'] },
  });
}

function toggleMystified(item: ItemDocument): void {
  if (!props.ctx.isGm) return;
  props.ctx.updateEmbeddedItem(item.id, {
    system: { ...item.system, unidentified: !item.system?.['unidentified'] },
  });
}

function duplicateItem(item: ItemDocument): void {
  if (!props.ctx.editable) return;
  props.ctx.addEmbeddedItem(structuredClone(item));
}

function useConsumable(item: ItemDocument): void {
  if (!props.ctx.editable) return;
  const uses = (item.system?.['uses'] as { value?: number; max?: number; autoDestroy?: boolean } | undefined) ?? {
    value: 1,
    max: 1,
    autoDestroy: true,
  };
  const qty = Number(item.system?.['quantity'] ?? 1);
  const dmg = typeof item.system?.['damageFormula'] === 'string' ? item.system['damageFormula'] : '';

  emit('post-item', item, 'consumable');
  if (dmg) {
    props.ctx.roll({
      label: item.name,
      formula: dmg,
      kind: 'damage',
      img: resolvePf2eIcon(item.img, 'consumable'),
      speakerAlias: props.actor.name,
    });
  }

  const nextUses = (uses.value ?? 1) - 1;
  if (nextUses <= 0) {
    if (qty > 1) {
      props.ctx.updateEmbeddedItem(item.id, {
        system: { ...item.system, quantity: qty - 1, uses: { ...uses, value: uses.max ?? 1 } },
      });
    } else if (uses.autoDestroy !== false) {
      props.ctx.deleteEmbeddedItem(item.id);
    } else {
      props.ctx.updateEmbeddedItem(item.id, {
        system: { ...item.system, uses: { ...uses, value: 0 } },
      });
    }
  } else {
    props.ctx.updateEmbeddedItem(item.id, {
      system: { ...item.system, uses: { ...uses, value: nextUses } },
    });
  }
}

function runeBadges(item: ItemDocument): string[] {
  const out: string[] = [];
  const runes = item.system?.['runes'] as
    | { potency?: number; striking?: string; resilient?: string; reinforcing?: string; property?: string[] }
    | undefined;
  if (runes?.potency && runes.potency > 0) out.push(`+${runes.potency}`);
  if (runes?.striking) out.push(runes.striking);
  if (runes?.resilient) out.push(runes.resilient);
  if (runes?.reinforcing) out.push(runes.reinforcing);
  for (const p of runes?.property ?? []) out.push(p);
  const mat = item.system?.['material'] as { type?: string | null; grade?: string | null } | undefined;
  if (mat?.type) out.push(formatTraitLabel(mat.type, props.locale));
  return out;
}

function displayItemName(item: ItemDocument): string {
  if (item.system?.['unidentified'] && !props.ctx.isGm) {
    return t('pf2e.character.unidentifiedItem');
  }
  return item.name;
}

function displayItemIcon(item: ItemDocument): string {
  if (item.system?.['unidentified'] && !props.ctx.isGm) {
    return resolvePf2eIcon('unidentified_item_icons/adventuring_gear.webp', item.type);
  }
  return resolvePf2eIcon(item.img, item.type);
}

function onDropOnInventory(ev: DragEvent, targetContainerId: string | null): void {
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
      itemId?: string;
    };
    // Internal move of an embedded item into/out of a container
    if (parsed.itemId && props.actor.items.some((i) => i.id === parsed.itemId)) {
      if (parsed.itemId !== targetContainerId) {
        setItemContainer(
          props.actor.items.find((i) => i.id === parsed.itemId)!,
          targetContainerId ?? '',
        );
      }
      return;
    }
    if (!parsed.kind || !parsed.id) return;
    props.ctx.handleDrop({
      kind: parsed.kind,
      id: parsed.id,
      name: parsed.name ?? parsed.id,
      packId: parsed.packId,
      documentType: parsed.documentType,
      targetContainerId,
    });
  } catch {
    // ignore
  }
}
</script>

<template>
  <div class="pf2e-scroll" @dragover.prevent @drop.prevent="onDropOnInventory($event, null)">
    <!-- Bulk, Invested & Coin Purse -->
    <div class="pf2e-card">
      <div class="pf2e-row-between">
        <div class="pf2e-row">
          <strong>{{ t('pf2e.character.bulk') }}</strong>
          <span>
            {{
              `${derived.bulk.carriedBulk} / ${derived.bulk.encumberedAfter} (${t('pf2e.character.max')} ${derived.bulk.maxBulk})`
            }}
          </span>
          <DuiBadge v-if="derived.bulk.isEncumbered" tone="warning">
            {{ t('pf2e.character.encumbered') }}
          </DuiBadge>
          <DuiBadge tone="neutral">
            {{ `${t('pf2e.character.invested')}: ${derived.bulk.investedCount} / 10` }}
          </DuiBadge>
        </div>
        <DuiButton
          v-if="ctx.editable"
          variant="secondary"
          icon="library"
          size="sm"
          @click="ctx.openCompendium({ tab: 'equipment', filters: { maxLevel: derived.level } })"
        >
          {{ t('pf2e.character.addGear') }}
        </DuiButton>
      </div>

      <DuiProgressBar
        :value="
          Math.min(
            100,
            Math.round((derived.bulk.carriedBulk / Math.max(1, derived.bulk.maxBulk)) * 100),
          )
        "
        :tone="derived.bulk.isEncumbered ? 'warning' : 'accent'"
      />

      <!-- Coins + Add / Spend / Exchange -->
      <div class="pf2e-grid-4">
        <DuiNumberField
          :model-value="rawSys.coins.pp"
          :label="t('pf2e.character.platinumPp')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="setCoin('pp', $event)"
        />
        <DuiNumberField
          :model-value="rawSys.coins.gp"
          :label="t('pf2e.character.goldGp')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="setCoin('gp', $event)"
        />
        <DuiNumberField
          :model-value="rawSys.coins.sp"
          :label="t('pf2e.character.silverSp')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="setCoin('sp', $event)"
        />
        <DuiNumberField
          :model-value="rawSys.coins.cp"
          :label="t('pf2e.character.copperCp')"
          :disabled="!ctx.editable"
          :min="0"
          size="sm"
          @update:model-value="setCoin('cp', $event)"
        />
      </div>

      <div v-if="ctx.editable" class="pf2e-row">
        <DuiButton
          variant="secondary"
          icon="plus"
          size="sm"
          data-testid="pf2e-coins-add-btn"
          @click="coinDeltaMode = coinDeltaMode === 'add' ? 'none' : 'add'"
        >
          {{ t('pf2e.character.addCoins') }}
        </DuiButton>
        <DuiButton
          variant="secondary"
          icon="minus"
          size="sm"
          data-testid="pf2e-coins-spend-btn"
          @click="coinDeltaMode = coinDeltaMode === 'spend' ? 'none' : 'spend'"
        >
          {{ t('pf2e.character.spendCoins') }}
        </DuiButton>
        <DuiButton
          variant="secondary"
          icon="refresh-cw"
          size="sm"
          data-testid="pf2e-coins-exchange-btn"
          @click="exchangeCoins"
        >
          {{ t('pf2e.character.exchangeCoins') }}
        </DuiButton>
      </div>

      <div v-if="coinDeltaMode !== 'none' && ctx.editable" class="pf2e-row pci-delta-bar">
        <DuiNumberField v-model="deltaGp" :label="t('pf2e.loot.gp')" :min="0" size="sm" />
        <DuiNumberField v-model="deltaSp" :label="t('pf2e.loot.sp')" :min="0" size="sm" />
        <DuiNumberField v-model="deltaCp" :label="t('pf2e.loot.cp')" :min="0" size="sm" />
        <DuiButton
          variant="primary"
          size="sm"
          data-testid="pf2e-coins-apply-btn"
          @click="applyCoinDelta"
        >
          {{ t('pf2e.character.abcBuilder.apply') }}
        </DuiButton>
      </div>
    </div>

    <!-- Containers (Nested Drag & Drop) -->
    <div v-if="containers.length > 0" class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.browser.containers') }} ({{ containers.length }})</div>
      <div
        v-for="cont in containers"
        :key="cont.id"
        class="pci-container-box"
        @dragover.prevent.stop
        @drop.prevent.stop="onDropOnInventory($event, cont.id)"
      >
        <div class="pf2e-list-item">
          <div class="pf2e-list-main">
            <button
              type="button"
              class="pf2e-cond-btn"
              @click="openContainers = { ...openContainers, [cont.id]: !openContainers[cont.id] }"
            >
              <DuiIcon
                :name="openContainers[cont.id] === false ? 'chevron-right' : 'chevron-down'"
                :size="14"
              />
            </button>
            <img
              :src="resolvePf2eIcon(cont.img, 'backpack')"
              :alt="cont.name"
              class="pf2e-entity-icon"
              loading="lazy"
            />
            <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(cont)">
              {{ cont.name }}
            </button>
            <DuiBadge tone="neutral">{{ itemsInContainer(cont.id).length }}</DuiBadge>
          </div>
          <div class="pf2e-row">
            <DuiIconButton
              icon="message-square"
              size="sm"
              :label="t('pf2e.common.toChat')"
              @click="emit('post-item', cont, 'backpack')"
            />
            <DuiIconButton
              v-if="ctx.editable"
              icon="trash-2"
              size="sm"
              :label="t('pf2e.common.delete')"
              @click="ctx.deleteEmbeddedItem(cont.id)"
            />
          </div>
        </div>

        <div v-if="openContainers[cont.id] !== false" class="pci-nested-list">
          <p v-if="itemsInContainer(cont.id).length === 0" class="pf2e-muted">
            {{ t('pf2e.character.dropIntoContainer') }}
          </p>
          <div
            v-for="it in itemsInContainer(cont.id)"
            :key="it.id"
            class="pf2e-list-item"
            draggable="true"
            @dragstart="emit('drag-item', $event, it, 'item')"
          >
            <div class="pf2e-list-main">
              <img
                :src="displayItemIcon(it)"
                :alt="displayItemName(it)"
                class="pf2e-entity-icon"
                loading="lazy"
              />
              <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(it)">
                {{ displayItemName(it) }}
              </button>
              <span class="pf2e-muted">{{ `×${Number(it.system?.['quantity'] ?? 1)}` }}</span>
            </div>
            <div class="pf2e-row">
              <DuiButton
                v-if="ctx.editable && it.type === 'consumable'"
                variant="primary"
                size="sm"
                data-testid="pf2e-use-consumable-btn"
                @click="useConsumable(it)"
              >
                {{ t('pf2e.character.useItem') }}
              </DuiButton>
              <DuiButton
                v-if="ctx.editable"
                variant="secondary"
                size="sm"
                data-testid="pf2e-take-out-btn"
                @click="setItemContainer(it, '')"
              >
                {{ t('pf2e.character.takeOut') }}
              </DuiButton>
              <DuiIconButton
                icon="message-square"
                size="sm"
                :label="t('pf2e.common.toChat')"
                @click="emit('post-item', it, it.type)"
              />
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Grouped Inventory Categories -->
    <template v-for="group in PHYSICAL_GROUPS" :key="group">
      <div v-if="(looseItemsByGroup[group]?.length ?? 0) > 0" class="pf2e-card">
        <div class="pf2e-card-head">
          {{ `${t(`pf2e.itemTypes.${group}`)} (${looseItemsByGroup[group]!.length})` }}
        </div>
        <div
          v-for="it in looseItemsByGroup[group]"
          :key="it.id"
          class="pf2e-list-item pci-item-row"
          draggable="true"
          data-testid="pf2e-inv-item"
          @dragstart="emit('drag-item', $event, it, 'item')"
        >
          <div class="pf2e-list-main">
            <img
              :src="displayItemIcon(it)"
              :alt="displayItemName(it)"
              class="pf2e-entity-icon"
              loading="lazy"
            />
            <div class="pci-item-info">
              <div class="pf2e-row">
                <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(it)">
                  {{ displayItemName(it) }}
                </button>
                <DuiBadge v-if="it.system?.['unidentified'] && ctx.isGm" tone="warning">
                  {{ t('pf2e.character.mystifiedBadge') }}
                </DuiBadge>
                <DuiBadge v-for="rb in runeBadges(it)" :key="rb" tone="accent">{{ rb }}</DuiBadge>
              </div>
              <span class="pf2e-muted">
                {{ `×${Number(it.system?.['quantity'] ?? 1)} · ${String(it.system?.['bulk'] ?? '-')}` }}
              </span>
            </div>
          </div>

          <div class="pf2e-row">
            <template v-if="ctx.editable">
              <button type="button" class="pf2e-cond-btn" @click="stepQuantity(it, -1)">-</button>
              <button type="button" class="pf2e-cond-btn" @click="stepQuantity(it, 1)">+</button>
              <DuiSelect
                :model-value="String(it.system?.['carryType'] ?? 'worn')"
                :options="carryTypeOptions"
                size="sm"
                @update:model-value="setCarryType(it, $event)"
              />
              <DuiSelect
                v-if="containers.length > 0"
                :model-value="String(it.system?.['containerId'] ?? '')"
                :options="containerSelectOptions"
                size="sm"
                @update:model-value="setItemContainer(it, $event)"
              />
              <button
                type="button"
                class="pf2e-roll-btn"
                :class="{ primary: Boolean(it.system?.['invested']) }"
                @click="toggleInvested(it)"
              >
                {{ t('pf2e.character.investedShort') }}
              </button>
              <DuiButton
                v-if="it.type === 'consumable'"
                variant="primary"
                size="sm"
                data-testid="pf2e-use-consumable-btn"
                @click="useConsumable(it)"
              >
                {{ t('pf2e.character.useItem') }}
              </DuiButton>
            </template>
            <DuiIconButton
              v-if="ctx.isGm"
              :icon="it.system?.['unidentified'] ? 'eye-off' : 'eye'"
              size="sm"
              :label="t('pf2e.character.toggleMystify')"
              @click="toggleMystified(it)"
            />
            <DuiIconButton
              icon="message-square"
              size="sm"
              :label="t('pf2e.common.toChat')"
              @click="emit('post-item', it, it.type)"
            />
            <DuiIconButton
              v-if="ctx.editable"
              icon="copy"
              size="sm"
              :label="t('pf2e.character.duplicate')"
              @click="duplicateItem(it)"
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
      </div>
    </template>

    <div
      v-if="
        containers.length === 0 &&
        PHYSICAL_GROUPS.every((g) => (looseItemsByGroup[g]?.length ?? 0) === 0)
      "
      class="pf2e-card"
    >
      <p class="pf2e-muted">{{ t('pf2e.character.inventoryIsEmpty') }}</p>
    </div>
  </div>
</template>

<style scoped>
.pci-delta-bar {
  padding-top: 6px;
  border-top: 1px dashed var(--dui-divider);
}

.pci-container-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
}

.pci-nested-list {
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pci-item-row {
  flex-wrap: wrap;
}

.pci-item-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
</style>
