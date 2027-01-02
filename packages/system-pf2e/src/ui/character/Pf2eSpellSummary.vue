<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiEnrichedText } from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import { descriptionOf } from '../../hud/shared.js';
import { spellPreamble, type LoadedSpell } from '../../magic/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

/** The text of a spell under its name, with what the row has no room for. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  spell: ItemDocument;
  loaded: LoadedSpell;
  locale: Pf2eLocale;
}>();
const content = computed(
  () => spellPreamble(props.loaded, props.locale) + descriptionOf(props.spell),
);
</script>

<template>
  <div class="summary" data-testid="pf2e-spell-text">
    <div v-if="loaded.traits.length > 0" class="pf2e-traits">
      <span v-for="slug in loaded.traits" :key="slug" class="pf2e-trait">
        {{ formatTraitLabel(slug, locale) }}
      </span>
    </div>
    <DuiEnrichedText
      v-if="content"
      :content="content"
      :is-gm="ctx.isGm"
      :origin="{ itemId: spell.id, rank: loaded.castRank }"
    />
  </div>
</template>

<style scoped>
.summary {
  margin-bottom: 8px;
  padding: 6px 10px 8px;
  border-left: 2px solid var(--dui-border-brass);
  font-family: var(--dui-font-text);
  font-size: 0.86rem;
}
</style>
