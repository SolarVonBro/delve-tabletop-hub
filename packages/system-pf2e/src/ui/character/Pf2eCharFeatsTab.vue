<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiBadge, DuiButton, DuiIconButton, useI18n } from '@delve/ui';
import type { CharacterDerivedData } from '../../actors/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import { buildFeatSlotGroups, type FeatSlotEntry } from './characterSheetData.js';
import { formatActionCost, type Pf2eLocale } from '../pf2eSheetHelpers.js';

const DELVE_DRAG_MIME = 'application/x-delve-drag';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'post-item': [item: ItemDocument, category?: string];
  'drag-item': [ev: DragEvent, item: ItemDocument, actionKind: 'spell' | 'item' | 'action'];
}>();

const { t } = useI18n();

const allFeats = computed(() =>
  props.actor.items.filter((i) => i.type === 'feat' || i.type === 'campaignFeature'),
);

const classSlug = computed(() => {
  const cls = props.actor.items.find((i) => i.type === 'class');
  return typeof cls?.system?.['slug'] === 'string' ? cls.system['slug'] : null;
});

const ancestrySlug = computed(() => {
  const anc = props.actor.items.find((i) => i.type === 'ancestry');
  return typeof anc?.system?.['slug'] === 'string' ? anc.system['slug'] : null;
});

const slotGroups = computed(() =>
  buildFeatSlotGroups(allFeats.value, {
    level: props.derived.level,
    classSlug: classSlug.value,
    ancestrySlug: ancestrySlug.value,
    freeArchetype: Boolean(props.ctx.getSystemSetting?.('freeArchetype')),
    ancestryParagon: Boolean(props.ctx.getSystemSetting?.('ancestryParagon')),
    dualClass: Boolean(props.ctx.getSystemSetting?.('dualClass')),
  }),
);

function prereqsOf(item: ItemDocument): string {
  const arr = item.system?.['prerequisites'];
  if (!Array.isArray(arr) || arr.length === 0) return '';
  return arr.map(String).join(', ');
}

function isActiveFeat(item: ItemDocument): boolean {
  const at = String(item.system?.['actionType'] ?? 'passive');
  return at !== 'passive' && at !== '';
}

function onDropSlot(ev: DragEvent, slot: FeatSlotEntry): void {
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
    if (!parsed.kind || !parsed.id) return;
    props.ctx.handleDrop({
      kind: parsed.kind,
      id: parsed.id,
      name: parsed.name ?? parsed.id,
      packId: parsed.packId,
      documentType: parsed.documentType,
      targetSlot: slot.slotKey,
    });
  } catch {
    // ignore malformed drops
  }
}
</script>

<template>
  <div class="pf2e-scroll">
    <div class="pf2e-row-between">
      <strong class="pf2e-muted">
        {{ t('pf2e.character.featsSlotHint') }}
      </strong>
      <DuiButton
        v-if="ctx.editable"
        variant="secondary"
        icon="library"
        size="sm"
        @click="ctx.openCompendium({ tab: 'feats', filters: { maxLevel: derived.level } })"
      >
        {{ t('pf2e.character.addFeat') }}
      </DuiButton>
    </div>

    <div
      v-for="group in slotGroups"
      :key="group.id"
      class="pf2e-card"
      :data-testid="`pf2e-feat-group-${group.id}`"
    >
      <div class="pf2e-card-head">
        <span>{{ t(group.labelKey) }}</span>
        <DuiBadge v-if="group.slots.length > 0" tone="neutral">
          {{ `${group.slots.filter((s) => s.feat !== null).length} / ${group.slots.length}` }}
        </DuiBadge>
        <DuiBadge v-else tone="neutral">{{ group.overflowFeats.length }}</DuiBadge>
      </div>

      <!-- Structured Level Slots -->
      <div
        v-for="slot in group.slots"
        :key="slot.slotKey"
        class="pf2e-list-item pcf-slot-row"
        :class="{ empty: !slot.feat }"
        :data-testid="`pf2e-feat-slot-${slot.slotKey}`"
        @dragover.prevent
        @drop.prevent.stop="onDropSlot($event, slot)"
      >
        <div class="pf2e-list-main">
          <DuiBadge tone="accent">{{ `${t('pf2e.common.lv')} ${slot.level}` }}</DuiBadge>

          <template v-if="slot.feat">
            <img
              :src="resolvePf2eIcon(slot.feat.img, 'feat')"
              :alt="slot.feat.name"
              class="pf2e-entity-icon"
              loading="lazy"
            />
            <div class="pcf-feat-info" draggable="true" @dragstart="emit('drag-item', $event, slot.feat, 'action')">
              <div class="pf2e-row">
                <button
                  type="button"
                  class="pf2e-link-btn"
                  @click="ctx.openItemSheet(slot.feat)"
                >
                  {{ slot.feat.name }}
                </button>
                <DuiBadge v-if="isActiveFeat(slot.feat)" tone="neutral">
                  {{
                    formatActionCost(
                      String(slot.feat.system?.['actions'] ?? slot.feat.system?.['actionType'] ?? '1'),
                      locale,
                    )
                  }}
                </DuiBadge>
              </div>
              <span v-if="prereqsOf(slot.feat)" class="pf2e-muted">
                {{ `${t('pf2e.browser.prerequisites')}: ${prereqsOf(slot.feat)}` }}
              </span>
            </div>
          </template>

          <span v-else class="pf2e-muted">{{ t('pf2e.character.emptyFeatSlot') }}</span>
        </div>

        <div class="pf2e-row">
          <template v-if="slot.feat">
            <DuiIconButton
              icon="message-square"
              size="sm"
              :label="t('pf2e.common.toChat')"
              @click="emit('post-item', slot.feat, 'feat')"
            />
            <DuiIconButton
              v-if="ctx.editable"
              icon="trash-2"
              size="sm"
              :label="t('pf2e.common.delete')"
              @click="ctx.deleteEmbeddedItem(slot.feat.id)"
            />
          </template>
          <DuiIconButton
            v-else-if="ctx.editable"
            icon="search"
            size="sm"
            :label="t('pf2e.character.browseCompendium')"
            :data-testid="`pf2e-feat-slot-browse-${slot.slotKey}`"
            @click="ctx.openCompendium(slot.browseFilter)"
          />
        </div>
      </div>

      <!-- Overflow / Class & Ancestry Features -->
      <div
        v-for="feat in group.overflowFeats"
        :key="feat.id"
        class="pf2e-list-item"
        draggable="true"
        @dragstart="emit('drag-item', $event, feat, 'action')"
      >
        <div class="pf2e-list-main">
          <img
            :src="resolvePf2eIcon(feat.img, 'feat')"
            :alt="feat.name"
            class="pf2e-entity-icon"
            loading="lazy"
          />
          <DuiBadge tone="neutral">
            {{ `${t('pf2e.common.lv')} ${Number(feat.system?.['level'] ?? 1)}` }}
          </DuiBadge>
          <div class="pcf-feat-info">
            <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(feat)">
              {{ feat.name }}
            </button>
            <span v-if="prereqsOf(feat)" class="pf2e-muted">
              {{ `${t('pf2e.browser.prerequisites')}: ${prereqsOf(feat)}` }}
            </span>
          </div>
        </div>
        <div class="pf2e-row">
          <DuiIconButton
            icon="message-square"
            size="sm"
            :label="t('pf2e.common.toChat')"
            @click="emit('post-item', feat, 'feat')"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.common.delete')"
            @click="ctx.deleteEmbeddedItem(feat.id)"
          />
        </div>
      </div>

      <p
        v-if="group.slots.length === 0 && group.overflowFeats.length === 0"
        class="pf2e-muted"
      >
        —
      </p>
    </div>
  </div>
</template>

<style scoped>
.pcf-slot-row.empty {
  border-style: dashed;
  background: var(--dui-sunken);
}

.pcf-feat-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
</style>
