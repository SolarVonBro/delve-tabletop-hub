<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue';
import { OWNERSHIP_LEVELS, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { ExtensionRegistry, SheetContext } from '@delve/sdk';
import { provideEnricherOrigin, pushToast, useI18n, useWindows } from '@delve/ui';
import { readDragPayload } from '../../state/dragDrop';
import GenericActorSheet from './GenericActorSheet.vue';
import GenericItemSheet from './GenericItemSheet.vue';

const props = defineProps<{
  ctx: SheetContext<ActorDocument | ItemDocument>;
  registry: ExtensionRegistry;
  windowId: string;
  /** Shows a panel of the game system in place of the sheet (`registerActorPanel`). */
  panel?: { component: unknown; arg: string };
}>();

provideEnricherOrigin(
  () => {
    const id = doc.value?.id;
    const tokenId = props.ctx.tokenId;
    return props.ctx.documentType === 'Actor'
      ? { sheet: props.ctx, actorId: id, ...(tokenId ? { tokenId } : {}) }
      : {
          sheet: props.ctx,
          actorId: props.ctx.parentActorId ?? undefined,
          ...(tokenId ? { tokenId } : {}),
          itemId: id,
        };
  },
  () => props.ctx.editable,
  () => props.ctx.isCompendiumPreview === true,
  () => props.ctx.isCompendiumPreview !== true && props.ctx.permission >= OWNERSHIP_LEVELS.OWNER,
);

const dragOver = ref(false);

const doc = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getDocument();
});

const windows = useWindows();
const { t } = useI18n();
const stored = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getRawDocument();
});
watch(
  () => stored.value?.name,
  (name) => {
    if (name && !props.panel) windows.stack.setTitle(props.windowId, t('sheets.title', { name }));
  },
);
// The document was deleted or its rights were revoked while the sheet was open.
watch(stored, (now, before) => {
  if (!now && before) void windows.close(props.windowId, { force: true });
});
// The item has become a secret while a player was looking at it
watch(
  () =>
    props.ctx.documentType === 'Item' && !props.ctx.isGm && stored.value
      ? props.registry
          .getActorItems()
          ?.sheetRefusal?.(stored.value as ItemDocument, props.ctx.locale.value)
      : null,
  (refusal) => {
    if (!refusal) return;
    void windows.close(props.windowId, { force: true });
    pushToast({ title: refusal, tone: 'warning' });
  },
);

const resolvedComponent = computed<Component>(() => {
  if (props.panel) return props.panel.component as Component;
  const current = doc.value;
  const reg = props.registry.resolveSheet(props.ctx.documentType, current?.type);
  if (reg?.component) return reg.component as Component;
  return props.ctx.documentType === 'Actor' ? GenericActorSheet : GenericItemSheet;
});

function onDrop(ev: DragEvent): void {
  if (!props.ctx.editable || props.ctx.isCompendiumPreview) return;
  const payload = readDragPayload(ev);
  if (!payload) return;
  props.ctx.handleDrop({
    kind: payload.kind,
    id: payload.id,
    name: payload.name,
    packId: payload.packId,
    documentType: payload.documentType,
    ...(payload.uuid ? { uuid: payload.uuid } : {}),
    ...(payload.slug ? { slug: payload.slug } : {}),
    ...(payload.itemType ? { itemType: payload.itemType } : {}),
    ...(payload.conditionValue !== undefined ? { conditionValue: payload.conditionValue } : {}),
  });
}
/** A thing dropped on somebody else's sheet is an offer to its owner; the sheet itself takes nothing. */
function onForeignDrop(ev: DragEvent): void {
  dragOver.value = false;
  if (props.ctx.editable || props.ctx.isCompendiumPreview || props.ctx.documentType !== 'Actor')
    return;
  const payload = readDragPayload(ev);
  if (!payload?.actorId || payload.kind === 'CompendiumUuid') return;
  ev.preventDefault();
  ev.stopPropagation();
  const { kind, id, name, actorId, tokenId, itemId } = payload;
  props.ctx.handleDrop({ kind, id, name, actorId, tokenId, itemId, gift: ev.shiftKey });
}
</script>

<template>
  <div
    class="sheet-host"
    :class="{ 'drag-over': dragOver }"
    @dragover.prevent="dragOver = ctx.editable && ctx.documentType === 'Actor'"
    @dragleave="dragOver = false"
    @drop.capture="onForeignDrop"
    @drop.prevent.stop="onDrop"
  >
    <component :is="resolvedComponent" :ctx="ctx" v-bind="panel ? { arg: panel.arg } : {}" />
  </div>
</template>

<style scoped>
.sheet-host {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--dui-panel);
  color: var(--dui-text);
}

.sheet-host.drag-over {
  outline: 2px dashed var(--dui-accent);
  outline-offset: -4px;
}
</style>
