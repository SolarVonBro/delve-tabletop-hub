<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { useI18n } from '@delve/ui';
import type { Formula } from '../../crafting/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import { FORMULA_DRAG, craftAction } from './craftingSheet.js';
import Pf2eItemSummary from './Pf2eItemSummary.vue';

/** A formula: the picture posts its item to the chat, the name opens the text; the rest is in the slot. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  formula: Formula;
  locale: Pf2eLocale;
  /** Slug of the ability it is prepared in, and its place there. */
  place?: { readonly ability: string; readonly index: number };
  expended?: boolean;
  draggable?: boolean;
}>();
const { t } = useI18n();

const open = ref(false);
const img = computed(() => {
  const { item } = props.formula;
  const src = resolvePf2eIcon(item.img, item.type);
  return props.ctx.imageUrl?.(src) ?? src;
});

function drag(ev: DragEvent): void {
  const { uuid, item } = props.formula;
  const json = JSON.stringify({ kind: FORMULA_DRAG, uuid, name: item.name, ...props.place });
  ev.dataTransfer?.setData('application/x-delve-drag', json);
  ev.dataTransfer?.setData('text/plain', json);
}
</script>

<template>
  <li :class="{ expended }" :draggable="draggable" @dragstart.stop="drag">
    <div class="row">
      <span class="title">
        <button
          type="button"
          class="icon"
          :aria-label="`${t('pf2e.common.toChat')}: ${formula.item.name}`"
          :title="t('pf2e.common.toChat')"
          data-testid="pf2e-formula-chat"
          @click="actOnSheet(ctx, craftAction('formula-to-chat', { uuid: formula.uuid }))"
        >
          <img :src="img" alt="" loading="lazy" />
        </button>
        <button
          type="button"
          class="pf2e-link-btn name"
          :aria-expanded="open"
          data-testid="pf2e-formula-name"
          @click="open = !open"
        >
          {{ formula.item.name }}
        </button>
      </span>
      <slot />
    </div>
    <Pf2eItemSummary v-if="open" :ctx="ctx" :item="formula.item" :locale="locale" attached />
  </li>
</template>

<style scoped>
li {
  border-top: 1px solid var(--dui-divider);
}

.row {
  display: grid;
  grid-template-columns: var(--pf2e-formula-columns);
  align-items: center;
  gap: 6px;
  min-height: 36px;
}

.title {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.icon {
  flex: none;
  padding: 0;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  line-height: 0;
  cursor: pointer;
}

.icon img {
  width: 26px;
  height: 26px;
  object-fit: contain;
}

.name {
  min-width: 0;
  text-align: left;
  overflow-wrap: anywhere;
}

.expended .name {
  color: var(--dui-text-muted);
  text-decoration: line-through;
}

.expended .icon {
  opacity: 0.5;
}
</style>
