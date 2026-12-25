<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSwitch,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import { resolvePf2eIcon } from '../../icons/index.js';
import { PFS_FACTIONS, type CharacterSystemData, type PfsFaction } from '../../schemas/index.js';
import { isSocietyBoon } from './characterSheetData.js';

/** Pathfinder Society: numbers, faction, reputation and boons (`tabs/pfs.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
}>();
const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'post-item': [item: ItemDocument];
}>();
const { t } = useI18n();

const pfs = computed(() => props.rawSys.pfs);
const factions = computed<SelectOption<PfsFaction | ''>[]>(() => [
  { value: '', label: t('pf2e.pfs.noFaction') },
  ...PFS_FACTIONS.map((id) => ({ value: id, label: t(`pf2e.pfs.factions.${id}`) })),
]);
const boons = computed(() => props.actor.items.filter(isSocietyBoon));

const patch = (next: Partial<CharacterSystemData['pfs']>): void =>
  emit('patch-system', { pfs: { ...pfs.value, ...next } });
</script>

<template>
  <div class="pf2e-scroll" data-testid="pf2e-pfs-tab">
    <div class="pf2e-card">
      <div class="numbers">
        <DuiNumberField
          :model-value="pfs.playerNumber"
          :label="t('pf2e.pfs.playerNumber')"
          :min="10000"
          :max="99999999"
          nullable
          size="sm"
          :disabled="!ctx.editable"
          data-testid="pf2e-pfs-player"
          @update:model-value="patch({ playerNumber: $event })"
        />
        <span class="dash">–</span>
        <DuiNumberField
          :model-value="pfs.characterNumber"
          :label="t('pf2e.pfs.characterNumber')"
          :min="2001"
          :max="9999"
          nullable
          size="sm"
          :disabled="!ctx.editable"
          data-testid="pf2e-pfs-character"
          @update:model-value="patch({ characterNumber: $event })"
        />
      </div>
      <DuiSwitch
        :model-value="pfs.levelBump"
        :label="t('pf2e.pfs.levelBump')"
        :description="t('pf2e.pfs.levelBumpHint')"
        :disabled="!ctx.editable"
        data-testid="pf2e-pfs-level-bump"
        @update:model-value="patch({ levelBump: $event })"
      />
      <DuiSelect
        :model-value="pfs.currentFaction ?? ''"
        :options="factions"
        :label="t('pf2e.pfs.faction')"
        :disabled="!ctx.editable"
        size="sm"
        data-testid="pf2e-pfs-faction"
        @update:model-value="patch({ currentFaction: $event || null })"
      />
    </div>

    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.pfs.reputation') }}</div>
      <div class="pf2e-grid-3">
        <DuiNumberField
          v-for="id in PFS_FACTIONS"
          :key="id"
          :model-value="pfs.reputation[id]"
          :label="t(`pf2e.pfs.factions.${id}`)"
          nullable
          size="sm"
          :disabled="!ctx.editable"
          :data-testid="`pf2e-pfs-rep-${id}`"
          @update:model-value="patch({ reputation: { ...pfs.reputation, [id]: $event } })"
        />
      </div>
    </div>

    <div class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ t('pf2e.pfs.boons') }}</span>
        <DuiButton
          v-if="ctx.editable"
          variant="secondary"
          size="sm"
          icon="search"
          @click="
            ctx.openCompendium({
              tab: 'feats',
              filters: { featCategory: 'pfsboon', maxLevel: rawSys.details.level },
            })
          "
        >
          {{ t('pf2e.pfs.browse') }}
        </DuiButton>
      </div>
      <div v-for="boon in boons" :key="boon.id" class="pf2e-list-item" data-testid="pf2e-pfs-boon">
        <button type="button" class="pf2e-link-btn boon" @click="emit('post-item', boon)">
          <img class="pf2e-entity-icon" :src="resolvePf2eIcon(boon.img, 'feat')" alt="" />
          {{ boon.name }}
        </button>
        <span v-if="ctx.editable" class="pf2e-row">
          <DuiIconButton
            icon="pencil"
            size="sm"
            :label="t('pf2e.iwr.edit')"
            @click="ctx.openItemSheet(boon)"
          />
          <DuiIconButton
            icon="trash-2"
            size="sm"
            :label="t('pf2e.common.delete')"
            @click="ctx.deleteEmbeddedItem(boon.id)"
          />
        </span>
      </div>
      <p v-if="boons.length === 0" class="pf2e-muted">{{ t('pf2e.pfs.noBoons') }}</p>
    </div>
  </div>
</template>

<style scoped>
.numbers {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

.dash {
  padding-bottom: 6px;
}

.boon {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
