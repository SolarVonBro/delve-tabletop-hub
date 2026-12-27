<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiBadge, DuiEnrichedText, DuiIconButton, useI18n } from '@delve/ui';
import type { FeatNode } from '../../feats/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import { formatActionCost, type Pf2eLocale } from '../pf2eSheetHelpers.js';

/** A feat with the feats that it gave under it (`feat-slot.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  node: FeatNode;
  ctx: SheetContext<ActorDocument>;
  locale: Pf2eLocale;
  /** Given by another feat: it has no place of its own and is not dragged. */
  nested?: boolean;
}>();
const emit = defineEmits<{
  post: [item: ItemDocument];
  drag: [ev: DragEvent, item: ItemDocument];
}>();
const { t } = useI18n();

const open = ref(false);
const feat = computed(() => props.node.feat);
const img = computed(() => {
  const src = resolvePf2eIcon(feat.value.img, feat.value.type);
  return props.ctx.imageUrl?.(src) ?? src;
});
const cost = computed(() => {
  const { actionType, actions } = feat.value.system;
  if (!actionType || actionType === 'passive') return '';
  return formatActionCost(String(actions ?? actionType), props.locale);
});
const prerequisites = computed(() => {
  const list = feat.value.system.prerequisites;
  return Array.isArray(list) ? list.map(String).join('; ') : '';
});
</script>

<template>
  <div class="node" :data-testid="`pf2e-feat-${feat.id}`">
    <div class="line" :draggable="!nested" @dragstart="!nested && emit('drag', $event, feat)">
      <button
        type="button"
        class="icon"
        :aria-label="`${t('pf2e.common.toChat')}: ${feat.name}`"
        :title="t('pf2e.common.toChat')"
        data-testid="pf2e-feat-chat"
        @click="emit('post', feat)"
      >
        <img :src="img" alt="" loading="lazy" />
      </button>
      <button
        type="button"
        class="pf2e-link-btn name"
        :aria-expanded="open"
        data-testid="pf2e-feat-name"
        @click="open = !open"
      >
        {{ feat.name }}
      </button>
      <DuiBadge v-if="cost" tone="neutral">{{ cost }}</DuiBadge>
      <span class="space" />
      <template v-if="ctx.editable">
        <DuiIconButton
          icon="pencil"
          size="sm"
          :label="t('pf2e.character.editItem')"
          data-testid="pf2e-feat-edit"
          @click="ctx.openItemSheet(feat)"
        />
        <DuiIconButton
          icon="trash-2"
          size="sm"
          :label="t('pf2e.common.delete')"
          data-testid="pf2e-feat-delete"
          @click="ctx.deleteEmbeddedItem(feat.id)"
        />
      </template>
      <DuiIconButton
        v-else-if="ctx.isCompendiumPreview"
        icon="book-open"
        size="sm"
        :label="t('pf2e.common.openSheet')"
        data-testid="pf2e-feat-open-sheet"
        @click="ctx.openItemSheet(feat)"
      />
    </div>
    <div v-if="open" class="text" data-testid="pf2e-feat-text">
      <p v-if="prerequisites" class="pf2e-muted">
        {{ `${t('pf2e.browser.prerequisites')}: ${prerequisites}` }}
      </p>
      <DuiEnrichedText
        v-if="feat.system.description"
        :content="String(feat.system.description)"
        :is-gm="ctx.isGm"
        :origin="{ itemId: feat.id }"
      />
      <p v-else class="pf2e-muted">{{ t('pf2e.character.feats.noText') }}</p>
    </div>
    <div v-if="node.children.length > 0" class="children">
      <Pf2eFeatNode
        v-for="child in node.children"
        :key="child.feat.id"
        :node="child"
        :ctx="ctx"
        :locale="locale"
        nested
        @post="emit('post', $event)"
        @drag="(ev, item) => emit('drag', ev, item)"
      />
    </div>
  </div>
</template>

<style scoped>
.node {
  flex: 1 1 auto;
  min-width: 0;
}

.line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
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

.icon:hover {
  border-color: var(--dui-accent);
}

.icon img {
  width: 28px;
  height: 28px;
  object-fit: contain;
}

.name {
  min-width: 0;
  text-align: left;
  overflow-wrap: anywhere;
}

.space {
  flex: 1;
}

.text {
  padding: 6px 10px 8px;
  border-left: 2px solid var(--dui-border-brass);
  font-family: var(--dui-font-text);
  font-size: 0.86rem;
}

.text p {
  margin: 0 0 6px;
}

.children {
  margin-left: 14px;
  padding-left: 10px;
  border-left: 1px solid var(--dui-border);
}
</style>
