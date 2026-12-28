<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiBadge, DuiIconButton, DuiSelect, useI18n } from '@delve/ui';
import {
  CREATURE_SIZES,
  CREATURE_SIZE_DATA,
  RARITIES,
  type CreatureSize,
} from '../../constants/index.js';
import type { VehicleDerivedData } from '../../actors/index.js';
import type { VehicleSystemData } from '../../schemas/index.js';
import { getRarityLabel, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eStatField from '../npc/Pf2eStatField.vue';

/** Vehicle V1 header (`actors/vehicle/vehicle-header.hbs`): name, rarity, size, level, status badges. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: VehicleSystemData;
  derived: VehicleDerivedData;
  limited?: boolean;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-details': [patch: Record<string, unknown>];
  'patch-traits': [patch: Record<string, unknown>];
}>();

const { t } = useI18n();

const rarities = computed(() =>
  RARITIES.map((value) => ({ value, label: getRarityLabel(value, props.locale) })),
);
const sizes = computed(() =>
  CREATURE_SIZES.map((value) => ({ value, label: CREATURE_SIZE_DATA[value][props.locale] })),
);

function rename(ev: Event): void {
  const field = ev.target as HTMLInputElement;
  const name = field.value.trim();
  if (name && name !== props.actor.name) props.ctx.updateDocument({ name });
  else field.value = props.actor.name;
}

function setSize(size: CreatureSize): void {
  emit('patch-traits', { size });
}
</script>

<template>
  <header class="pf2e-header vehicle-head" data-testid="pf2e-vehicle-header">
    <div class="head-main">
      <div class="name-row">
        <input
          v-if="ctx.editable"
          class="name-input"
          type="text"
          :value="actor.name"
          :aria-label="t('pf2e.vehicle.name')"
          data-testid="pf2e-vehicle-name"
          @change="rename"
        />
        <h2 v-else class="name-title" data-testid="pf2e-vehicle-name">{{ actor.name }}</h2>

        <div class="actions">
          <DuiIconButton
            v-if="ctx.isGm && ctx.spawnTokenOnScene"
            icon="user-plus"
            size="sm"
            :label="t('pf2e.common.spawn')"
            data-testid="pf2e-vehicle-spawn-token"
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
            v-if="ctx.isGm && !ctx.isCompendiumPreview"
            icon="key-round"
            size="sm"
            :label="t('pf2e.common.ownership')"
            @click="ctx.openOwnership()"
          />
        </div>
      </div>

      <div class="meta-row">
        <DuiSelect
          v-if="ctx.editable"
          class="rarity-select"
          :model-value="rawSys.traits.rarity"
          :options="rarities"
          size="sm"
          :aria-label="t('pf2e.vehicle.rarity')"
          data-testid="pf2e-vehicle-rarity"
          @update:model-value="emit('patch-traits', { rarity: $event })"
        />
        <span v-else class="pf2e-trait" :class="`rarity-${rawSys.traits.rarity}`">
          {{ getRarityLabel(rawSys.traits.rarity, locale) }}
        </span>

        <DuiSelect
          v-if="ctx.editable"
          class="size-select"
          :model-value="rawSys.traits.size"
          :options="sizes"
          size="sm"
          :aria-label="t('pf2e.vehicle.size')"
          data-testid="pf2e-vehicle-size"
          @update:model-value="setSize($event as CreatureSize)"
        />
        <span v-else class="pf2e-trait">
          {{ CREATURE_SIZE_DATA[derived.effectiveSize][locale] }}
        </span>

        <DuiBadge v-if="!limited && derived.isDestroyed" tone="danger" data-testid="pf2e-vehicle-destroyed">
          {{ t('pf2e.vehicle.destroyed') }}
        </DuiBadge>
        <DuiBadge v-else-if="!limited && derived.isBroken" tone="warning" data-testid="pf2e-vehicle-broken">
          {{ t('pf2e.vehicle.broken') }}
        </DuiBadge>
      </div>
    </div>

    <div v-if="!limited" class="level-box">
      <span class="level-lbl">{{ t('pf2e.vehicle.levelLabel') }}</span>
      <Pf2eStatField
        v-if="ctx.editable"
        class="level-val"
        :value="derived.level"
        :base="rawSys.details.level"
        :label="t('pf2e.vehicle.levelLabel')"
        :min="-1"
        :max="30"
        data-testid="pf2e-vehicle-level"
        @change="$event !== null && emit('patch-details', { level: $event })"
      />
      <strong v-else class="level-num" data-testid="pf2e-vehicle-level">{{ derived.level }}</strong>
    </div>
  </header>
</template>

<style scoped>
.vehicle-head {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--dui-border-brass);
}

.head-main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.name-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.name-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 2px 4px;
  border: 1px solid transparent;
  border-bottom-color: var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text);
  font-family: var(--dui-font-heading);
  font-size: 1.28rem;
  font-weight: 700;
}

.name-input:focus {
  border-color: var(--dui-accent);
  background: var(--dui-sunken);
  outline: none;
}

.name-title {
  flex: 1 1 auto;
  margin: 0;
  color: var(--dui-text);
  font-family: var(--dui-font-heading);
  font-size: 1.28rem;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.actions {
  display: flex;
  align-items: center;
  gap: 3px;
  flex: none;
}

.meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.meta-row :deep(.dui-select) {
  min-width: 118px;
}

.level-box {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 72px;
  padding: 6px 10px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
}

.level-lbl {
  color: var(--dui-text-muted);
  font-size: 0.65rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  text-align: center;
}

.level-val {
  width: 52px;
  font-size: 1.15rem;
  font-weight: 700;
  text-align: center;
}

.level-num {
  color: var(--dui-accent);
  font-size: 1.2rem;
  font-variant-numeric: tabular-nums;
}
</style>
