<script setup lang="ts">
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIconButton, useI18n } from '@delve/ui';
import type { SpellCollection } from '../../spells/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eSpellGroup from './Pf2eSpellGroup.vue';
import { browseSpells, createSpell, dropOnEntry } from './spellSheet.js';

/** Rituals of a creature: they belong to no spellcasting entry. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rituals: SpellCollection;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ drag: [ev: DragEvent, spell: ItemDocument] }>();
const { t } = useI18n();

const drop = (ev: DragEvent): void =>
  dropOnEntry(props.ctx, props.actor, ev, { entry: props.rituals, rank: null });
</script>

<template>
  <section class="pf2e-card" data-testid="pf2e-rituals" @dragover.prevent @drop.prevent.stop="drop">
    <div class="pf2e-card-head">
      <span class="title">
        {{ t('pf2e.spellbook.parts.rituals') }}
        <slot name="stats" />
      </span>
      <span v-if="ctx.editable" class="buttons">
        <DuiIconButton
          icon="plus"
          size="sm"
          :label="t('pf2e.spellbook.createRitual')"
          data-testid="pf2e-create-ritual"
          @click="createSpell(ctx, rituals, 1, t('pf2e.spellbook.newRitual'))"
        />
        <DuiIconButton
          icon="search"
          size="sm"
          :label="t('pf2e.spellbook.browseRituals')"
          data-testid="pf2e-browse-rituals"
          @click="browseSpells(ctx, rituals, rituals.highestRank)"
        />
      </span>
    </div>
    <div class="groups">
      <Pf2eSpellGroup
        v-for="group in rituals.groups"
        :key="group.id"
        :ctx="ctx"
        :actor="actor"
        :entry="rituals"
        :group="group"
        :locale="locale"
        @drag="(ev, spell) => emit('drag', ev, spell)"
      />
    </div>
    <p v-if="rituals.groups.length === 0" class="pf2e-muted none">
      {{ t('pf2e.spellbook.noRituals') }}
    </p>
  </section>
</template>

<style scoped>
.title {
  display: inline-flex;
  align-items: center;
  gap: 14px;
}

.buttons {
  display: flex;
  gap: 2px;
}

.none {
  margin: 0;
  padding: 4px 8px;
}

.pf2e-card {
  --pf2e-spell-columns: 28px minmax(0, 1fr) 76px 66px 146px;
  --pf2e-spell-head-columns: minmax(0, 1fr) 76px 66px 146px;
}
</style>
