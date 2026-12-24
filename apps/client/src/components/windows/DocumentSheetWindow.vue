<script setup lang="ts">
import { computed, ref, type Component } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { ExtensionRegistry, SheetContext } from '@delve/sdk';
import { provideEnricherOrigin } from '@delve/ui';
import { readDragPayload } from '../../state/dragDrop';
import GenericActorSheet from './GenericActorSheet.vue';
import GenericItemSheet from './GenericItemSheet.vue';

const props = defineProps<{
  ctx: SheetContext<ActorDocument | ItemDocument>;
  registry: ExtensionRegistry;
  windowId: string;
}>();

provideEnricherOrigin(
  () => {
    const id = doc.value?.id;
    return props.ctx.documentType === 'Actor'
      ? { sheet: props.ctx, actorId: id }
      : { sheet: props.ctx, actorId: props.ctx.parentActorId ?? undefined, itemId: id };
  },
  () => props.ctx.editable,
);

const dragOver = ref(false);

const doc = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getDocument();
});

const resolvedComponent = computed<Component>(() => {
  const current = doc.value;
  const reg = props.registry.resolveSheet(props.ctx.documentType, current?.type);
  if (reg?.component) return reg.component as Component;
  return props.ctx.documentType === 'Actor' ? GenericActorSheet : GenericItemSheet;
});

function onDrop(ev: DragEvent): void {
  dragOver.value = false;
  if (!props.ctx.editable) return;
  const payload = readDragPayload(ev);
  if (!payload) return;
  props.ctx.handleDrop({
    kind: payload.kind,
    id: payload.id,
    name: payload.name,
    packId: payload.packId,
    documentType: payload.documentType,
  });
}
</script>

<template>
  <div
    class="sheet-host"
    :class="{ 'drag-over': dragOver }"
    @dragover.prevent="dragOver = ctx.editable"
    @dragleave="dragOver = false"
    @drop.prevent.stop="onDrop"
  >
    <component :is="resolvedComponent" :ctx="ctx" />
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
