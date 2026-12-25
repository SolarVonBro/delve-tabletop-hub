<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiEnrichedText, useI18n } from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import { descriptionOf } from '../../hud/shared.js';
import { spellTemplate } from '../../hud/spellCards.js';
import type { LoadedSpell } from '../../magic/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { spellRange } from './spellSheet.js';

/** The text of a spell under its name, with what the row has no room for. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  spell: ItemDocument;
  loaded: LoadedSpell;
  locale: Pf2eLocale;
}>();
const { t } = useI18n();

const facts = computed(() =>
  [
    [t('pf2e.item.range'), spellRange(props.loaded.range, props.locale)],
    [t('pf2e.item.targets'), props.loaded.target],
    [t('pf2e.browser.area'), spellTemplate(props.loaded, props.locale)?.label ?? ''],
    [t('pf2e.item.duration'), props.loaded.duration],
  ].filter(([, value]) => value),
);
</script>

<template>
  <div class="summary" data-testid="pf2e-spell-text">
    <div v-if="loaded.traits.length > 0" class="pf2e-traits">
      <span v-for="slug in loaded.traits" :key="slug" class="pf2e-trait">
        {{ formatTraitLabel(slug, locale) }}
      </span>
    </div>
    <p v-if="facts.length > 0" class="facts">
      <span v-for="[name, value] in facts" :key="name">
        <strong>{{ name }}</strong>
        {{ value }}
      </span>
    </p>
    <DuiEnrichedText
      v-if="descriptionOf(spell)"
      :content="descriptionOf(spell)"
      :is-gm="ctx.isGm"
      :origin="{ itemId: spell.id }"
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

.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 14px;
  margin: 6px 0;
  color: var(--dui-text-secondary);
}
</style>
