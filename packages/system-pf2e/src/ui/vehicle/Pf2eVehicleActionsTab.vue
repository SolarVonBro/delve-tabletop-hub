<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, useI18n } from '@delve/ui';
import { sysOf } from '../../hud/shared.js';
import { createPf2eItem } from '../../schemas/index.js';
import Pf2eActionRow from '../character/Pf2eActionRow.vue';
import Pf2eRollToggles from '../character/Pf2eRollToggles.vue';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

/** Vehicle V1 Actions tab (`actors/vehicle/tabs/actions.hbs`): Roll Toggles + Actions, Reactions, Free/Passives. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'drag-action': [ev: DragEvent, item: ItemDocument];
}>();

const { t } = useI18n();

type SectionKey = 'action' | 'reaction' | 'free';

const sections = computed(() => {
  const all = props.actor.items
    .filter((it) => it.type === 'action')
    .sort((a, b) => a.sort - b.sort);

  const buckets: Record<SectionKey, ItemDocument[]> = {
    action: [],
    reaction: [],
    free: [],
  };
  for (const item of all) {
    const type = String(sysOf(item).actionType ?? 'passive');
    if (type === 'action') buckets.action.push(item);
    else if (type === 'reaction') buckets.reaction.push(item);
    else buckets.free.push(item);
  }
  return [
    { id: 'action' as const, label: t('pf2e.vehicle.actionSections.actions'), items: buckets.action },
    {
      id: 'reaction' as const,
      label: t('pf2e.vehicle.actionSections.reactions'),
      items: buckets.reaction,
    },
    { id: 'free' as const, label: t('pf2e.vehicle.actionSections.free'), items: buckets.free },
  ];
});

function createAction(section: SectionKey): void {
  if (!props.ctx.editable) return;
  const item = createPf2eItem('action', t('pf2e.npc.newItem.action'), {
    actionType: section === 'free' ? 'free' : section,
    actions: section === 'action' ? 1 : null,
  });
  props.ctx.addEmbeddedItem(item as ItemDocument);
}

function browseActions(): void {
  props.ctx.openCompendium({ tab: 'actions' });
}
</script>

<template>
  <div class="actions-tab" data-testid="pf2e-vehicle-actions-tab">
    <Pf2eRollToggles :ctx="ctx" :actor="actor" :locale="locale" placement="actions" />

    <section
      v-for="sec in sections"
      :key="sec.id"
      class="pf2e-card action-sec"
      :data-testid="`pf2e-vehicle-actions-${sec.id}`"
    >
      <header class="sec-head">
        <h3>{{ sec.label }}</h3>
        <div v-if="ctx.editable" class="sec-controls">
          <button
            type="button"
            class="sec-btn"
            :data-testid="`pf2e-vehicle-create-${sec.id}`"
            @click="createAction(sec.id)"
          >
            <DuiIcon name="plus" :size="12" />
            <span>{{ t('pf2e.gear.create') }}</span>
          </button>
          <button
            type="button"
            class="sec-btn"
            :data-testid="`pf2e-vehicle-browse-${sec.id}`"
            @click="browseActions"
          >
            <DuiIcon name="search" :size="12" />
            <span>{{ t('pf2e.gear.browse') }}</span>
          </button>
        </div>
      </header>

      <ol v-if="sec.items.length > 0" class="action-list">
        <Pf2eActionRow
          v-for="item in sec.items"
          :key="item.id"
          :ctx="ctx"
          :item="item"
          :locale="locale"
          :active="null"
          creature
          @drag="(ev, dragged) => emit('drag-action', ev, dragged)"
        />
      </ol>
      <p v-else class="pf2e-muted empty">{{ t('pf2e.vehicle.noActions') }}</p>
    </section>
  </div>
</template>

<style scoped>
.actions-tab {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px;
}

.action-sec {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 5px;
  border-bottom: 1px solid var(--dui-divider);
}

.sec-head h3 {
  margin: 0;
  color: var(--dui-accent);
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.sec-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}

.sec-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text-secondary);
  font: inherit;
  font-size: 0.74rem;
  cursor: pointer;
}

.sec-btn:hover {
  border-color: var(--dui-border-brass);
  color: var(--dui-text);
}

.action-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.empty {
  margin: 0;
  font-size: 0.78rem;
}
</style>
