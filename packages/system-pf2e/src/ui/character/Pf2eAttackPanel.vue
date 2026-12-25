<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiEmptyState, useI18n } from '@delve/ui';
import type { CharacterDerivedData } from '../../actors/index.js';
import { ELEMENTAL_BLAST, blastsOf } from '../../hud/blasts.js';
import Pf2eBlastRow from './Pf2eBlastRow.vue';
import Pf2eRollToggles from './Pf2eRollToggles.vue';
import Pf2eStrikeRow from './Pf2eStrikeRow.vue';

/** One strike or blast in a window of its own (`AttackPopout` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  /** `strike:<item>` or `blast:<element>`. */
  arg: string;
}>();
const { t } = useI18n();

const locale = computed(() => props.ctx.locale.value);
const actor = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getDocument();
});
const kind = computed(() => props.arg.slice(0, props.arg.indexOf(':')));
const id = computed(() => props.arg.slice(props.arg.indexOf(':') + 1));
const attack = computed(() => {
  if (kind.value !== 'strike') return undefined;
  const { attacks } = (actor.value?.system.derived ?? {}) as Partial<CharacterDerivedData>;
  return attacks?.find((it) => it.itemId === id.value);
});
const blast = computed(() =>
  kind.value === 'blast' && actor.value
    ? blastsOf(actor.value, locale.value).find((it) => it.element === id.value)
    : undefined,
);
</script>

<template>
  <div class="attack-panel" data-testid="pf2e-attack-panel">
    <template v-if="actor && blast">
      <Pf2eRollToggles :ctx="ctx" :actor="actor" :locale="locale" :domain="ELEMENTAL_BLAST" />
      <ul>
        <Pf2eBlastRow :ctx="ctx" :actor="actor" :blast="blast" :locale="locale" nameless />
      </ul>
    </template>
    <ul v-else-if="actor && attack">
      <Pf2eStrikeRow :ctx="ctx" :actor="actor" :attack="attack" :locale="locale" nameless />
    </ul>
    <DuiEmptyState v-else icon="swords" :title="t('pf2e.actionsTab.attackGone')" />
  </div>
</template>

<style scoped>
.attack-panel {
  padding: 8px 12px 10px;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
