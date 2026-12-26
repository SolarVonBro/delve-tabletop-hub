<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { useI18n } from '@delve/ui';
import type { NpcDerivedData } from '../../actors/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eCharInventoryTab from '../character/Pf2eCharInventoryTab.vue';
import Pf2eLootPortrait from '../loot/Pf2eLootPortrait.vue';

/** What a player sees of a dead creature: its things alone (`npc/loot-sheet.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  derived: NpcDerivedData;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'drag-item': [ev: DragEvent, item: ItemDocument, actionKind: 'item'];
  'drop-gear': [ev: DragEvent, containerId: string | null];
}>();
const { t } = useI18n();

/** A token may keep its name from the players. */
const name = computed(() => {
  void props.ctx.revision.value;
  const token = props.ctx.getToken?.();
  return (token ? token.name : props.actor.name) || t('pf2e.npc.unknownCreature');
});
</script>

<template>
  <div class="body" data-testid="pf2e-npc-body">
    <aside>
      <Pf2eLootPortrait :ctx="ctx" :actor="actor" :name="name" is-dead />
      <h2>
        {{ name }}
        <small>{{ `[${t('pf2e.npc.dead')}]` }}</small>
      </h2>
    </aside>
    <Pf2eCharInventoryTab
      class="gear"
      :ctx="ctx"
      :actor="actor"
      :derived="derived"
      :locale="locale"
      @drag-item="(ev, item, kind) => emit('drag-item', ev, item, kind)"
      @drop-gear="(ev, containerId) => emit('drop-gear', ev, containerId)"
    />
  </div>
</template>

<style scoped>
.body {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}

aside {
  flex: none;
  width: 204px;
  padding: 12px;
  border-right: 2px solid var(--dui-border-brass-strong);
  background: var(--dui-sunken);
}

h2 {
  margin: 10px 0 0;
  font-family: var(--dui-font-heading);
  font-size: 1.25rem;
  text-align: center;
  overflow-wrap: anywhere;
}

small {
  display: block;
  color: var(--dui-text-muted);
  font-size: 0.9rem;
}

.gear {
  min-width: 0;
}
</style>
