<script setup lang="ts">
import { computed } from 'vue';
import { createDocument, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiIconButton, DuiNumberField, pushToast, useI18n } from '@delve/ui';
import type { CharacterDerivedData } from '../../actors/index.js';
import {
  FEAT_GROUP_LABELS,
  buildFeatGroups,
  featTargetText,
  placeFeat,
  readFeatSettings,
  type FeatFilter,
  type FeatGroup,
  type FeatRow,
} from '../../feats/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eFeatNode from './Pf2eFeatNode.vue';

const DELVE_DRAG_MIME = 'application/x-delve-drag';

/** Feats by groups and slots (`feats.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'post-item': [item: ItemDocument, category?: string];
  'drag-item': [ev: DragEvent, item: ItemDocument, actionKind: 'spell' | 'item' | 'action'];
}>();
const { t } = useI18n();

const settings = computed(() => readFeatSettings((key) => props.ctx.getSystemSetting?.(key)));
const groups = computed(() => buildFeatGroups(props.actor, settings.value));

const rowLabel = (row: FeatRow): string =>
  row.kind ? t(`pf2e.character.feats.slot.${row.kind}`) : (row.label ?? '');

function browse(filter: FeatFilter, maxLevel: number): void {
  props.ctx.openCompendium({
    tab: 'feats',
    filters: {
      featCategories: filter.categories,
      traits: filter.traits ?? [],
      omitTraits: filter.omitTraits ?? [],
      traitMode: filter.conjunction ?? 'or',
      maxLevel,
    },
  });
}

function setTier(value: number | null): void {
  if (value === null || !props.ctx.editable) return;
  const flags = props.ctx.getRawDocument()?.flags ?? {};
  const featLimits = {
    ...(flags.pf2e?.featLimits as Record<string, number> | undefined),
    mythic: value,
  };
  props.ctx.updateDocument({ flags: { ...flags, pf2e: { ...flags.pf2e, featLimits } } });
}

function createFeat(): void {
  const feat = createDocument('Item', {
    name: t('pf2e.character.feats.newFeat'),
    type: 'feat',
    system: { category: 'bonus' },
  });
  props.ctx.addEmbeddedItem(feat);
}

/** Moves a feat of the character; the one it pushes out goes to the bonus feats. */
function moveOwn(featId: string, group: FeatGroup, row: FeatRow | null): void {
  const raw = props.ctx.getRawDocument();
  const feat = raw?.items.find((it) => it.id === featId);
  if (!raw || !feat || !props.ctx.editable) return;
  const target = { groupId: group.id, slotId: row?.slotId ?? null };
  const move = placeFeat(props.actor, settings.value, feat, target);
  if (move.kind === 'refused') {
    pushToast({
      tone: 'warning',
      title: t('pf2e.character.feats.refused', {
        name: feat.name,
        group: FEAT_GROUP_LABELS[move.groupId][props.locale],
      }),
    });
    return;
  }
  if (move.kind === 'none') {
    sortOwn(raw.items, featId, group, row);
    return;
  }
  const { location, levelTaken, displaced } = move;
  props.ctx.updateDocument({
    items: raw.items.map((item) => {
      if (item.id === featId) return { ...item, system: { ...item.system, location, levelTaken } };
      if (!displaced.includes(item.id)) return item;
      return { ...item, system: { ...item.system, location: null, levelTaken: null } };
    }),
  });
}

/** Where there are no slots the player keeps the feats in the order they like. */
function sortOwn(
  items: readonly ItemDocument[],
  featId: string,
  group: FeatGroup,
  row: FeatRow | null,
): void {
  const ids = group.rows.flatMap((it) => (it.node ? [it.node.feat.id] : []));
  const targetId = row?.node?.feat.id;
  const from = ids.indexOf(featId);
  const to = ids.indexOf(targetId ?? '');
  if (group.slotted || from < 0 || to < 0 || from === to) return;
  ids.splice(to, 0, ...ids.splice(from, 1));
  const sorts = new Map(ids.map((id, i) => [id, (i + 1) * 100]));
  props.ctx.updateDocument({
    items: items.map((item) => ({ ...item, sort: sorts.get(item.id) ?? item.sort })),
  });
}

function onDrop(ev: DragEvent, group: FeatGroup, row: FeatRow | null): void {
  if (!props.ctx.editable || !ev.dataTransfer) return;
  const raw = ev.dataTransfer.getData(DELVE_DRAG_MIME) || ev.dataTransfer.getData('text/plain');
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const str = (value: unknown): string => (typeof value === 'string' ? value : '');
    const kind = str(data.kind);
    const id = str(data.id);
    const uuid = str(data.uuid);
    if (kind === 'SystemAction') {
      if (str(data.itemId) && str(data.actorId) === props.actor.id) {
        moveOwn(str(data.itemId), group, row);
      }
      return;
    }
    if (!kind || (!id && !uuid)) return;
    props.ctx.handleDrop({
      kind,
      id: id || uuid,
      name: str(data.name) || id || uuid,
      packId: str(data.packId) || undefined,
      documentType: str(data.documentType) || undefined,
      ...(uuid ? { uuid } : {}),
      ...(str(data.slug) ? { slug: str(data.slug) } : {}),
      ...(str(data.itemType) ? { itemType: str(data.itemType) } : {}),
      ...(typeof data.conditionValue === 'number' ? { conditionValue: data.conditionValue } : {}),
      targetSlot: featTargetText({ groupId: group.id, slotId: row?.slotId ?? null }),
    });
  } catch {
    // Something else was dropped: a file, a piece of text
  }
}
</script>

<template>
  <div class="pf2e-scroll">
    <section
      v-for="group in groups"
      :key="group.id"
      class="pf2e-card"
      :data-testid="`pf2e-feat-group-${group.id}`"
      @dragover.prevent
      @drop.prevent.stop="onDrop($event, group, null)"
    >
      <div class="pf2e-card-head">
        <span class="title">
          {{ FEAT_GROUP_LABELS[group.id][locale] }}
          <DuiNumberField
            v-if="group.customLimit"
            :model-value="group.customLimit.value"
            :label="t('pf2e.character.feats.tier')"
            :min="group.customLimit.min"
            :max="group.customLimit.max"
            :disabled="!ctx.editable"
            inline
            size="sm"
            data-testid="pf2e-mythic-tier"
            @update:model-value="setTier"
          />
        </span>
        <span v-if="ctx.editable" class="pf2e-row">
          <DuiButton
            v-if="group.id === 'bonus'"
            variant="secondary"
            icon="plus"
            size="sm"
            data-testid="pf2e-create-feat"
            @click="createFeat"
          >
            {{ t('pf2e.character.feats.create') }}
          </DuiButton>
          <DuiButton
            variant="secondary"
            icon="search"
            size="sm"
            :data-testid="`pf2e-feat-browse-${group.id}`"
            @click="browse(group.filter, group.level)"
          >
            {{ t('pf2e.character.feats.browse') }}
          </DuiButton>
        </span>
      </div>

      <div
        v-for="row in group.rows"
        :key="row.slotId ?? row.node?.feat.id"
        class="row"
        :class="{ empty: !row.node }"
        :data-testid="row.slotId ? `pf2e-feat-slot-${row.slotId}` : 'pf2e-feat-row'"
        @dragover.prevent
        @drop.prevent.stop="onDrop($event, group, row)"
      >
        <span v-if="group.slotted || row.label" class="place" :class="{ wide: row.kind }">
          <span class="badge">{{ rowLabel(row) }}</span>
          <small v-if="row.className">{{ row.className }}</small>
        </span>
        <Pf2eFeatNode
          v-if="row.node"
          :node="row.node"
          :ctx="ctx"
          :locale="locale"
          @post="emit('post-item', $event, 'feat')"
          @drag="(ev, item) => emit('drag-item', ev, item, 'action')"
        />
        <template v-else>
          <span class="placeholder">{{ t(`pf2e.character.feats.empty.${row.placeholder}`) }}</span>
          <DuiIconButton
            v-if="ctx.editable"
            icon="search"
            size="sm"
            :label="t('pf2e.character.browseCompendium')"
            :data-testid="`pf2e-feat-slot-browse-${row.slotId}`"
            @click="browse(row.filter ?? group.filter, row.level ?? derived.level)"
          />
        </template>
      </div>
      <p v-if="group.rows.length === 0" class="pf2e-muted none">—</p>
    </section>
  </div>
</template>

<style scoped>
.title {
  display: inline-flex;
  align-items: center;
  gap: 12px;
}

.row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 2px 6px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
}

.row.empty {
  align-items: center;
  min-height: 34px;
  border-style: dashed;
  background: var(--dui-sunken);
}

.place {
  display: grid;
  flex: none;
  align-content: center;
  justify-items: center;
  min-width: 28px;
  min-height: 34px;
}

.empty .place {
  min-height: 0;
}

.badge {
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1rem;
  font-weight: 700;
}

.wide .badge {
  font-family: var(--dui-font-ui);
  font-size: 0.72rem;
}

small {
  color: var(--dui-text-muted);
  font-size: 0.68rem;
}

.placeholder {
  flex: 1;
  color: var(--dui-text-muted);
  font-size: 0.82rem;
}

.none {
  margin: 0;
}
</style>
