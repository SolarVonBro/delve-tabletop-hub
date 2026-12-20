<script setup lang="ts">
import { DuiButton, useI18n, useWindows } from '@delve/ui';
import GalleryBlock from '../GalleryBlock.vue';
import SampleWindow from '../SampleWindow.vue';

const { t } = useI18n();
const windows = useWindows();
let heavyCount = 0;

function openNote(): void {
  windows.open({
    id: 'gallery:note',
    title: t('gallery.windows.noteTitle'),
    icon: 'sticky-note',
    width: 380,
    height: 220,
    component: SampleWindow,
    props: { kind: 'note' },
  });
}

function openSheet(): void {
  windows.open({
    id: 'gallery:sheet',
    memoryKey: 'sheet:character',
    title: t('gallery.windows.sheetTitle', { name: t('gallery.lists.actors.brand') }),
    icon: 'user',
    width: 520,
    height: 460,
    minWidth: 420,
    heavy: true,
    component: SampleWindow,
    props: { kind: 'sheet' },
  });
}

function openMany(): void {
  for (let i = 0; i < 5; i++) {
    heavyCount++;
    windows.open({
      id: `gallery:heavy:${heavyCount}`,
      memoryKey: 'gallery:heavy',
      title: t('gallery.windows.heavyTitle', { n: heavyCount }),
      icon: 'file-text',
      width: 360,
      height: 240,
      heavy: true,
      component: SampleWindow,
      props: { kind: 'heavy', n: heavyCount },
    });
  }
}

async function closeAll(): Promise<void> {
  for (const w of [...windows.stack.list()]) await windows.close(w.id);
}
</script>

<template>
  <GalleryBlock :title="t('gallery.sections.windows.title')" :hint="t('gallery.windows.hint')">
    <div class="row">
      <DuiButton icon="sticky-note" @click="openNote">{{ t('gallery.windows.open') }}</DuiButton>
      <DuiButton variant="primary" icon="user" @click="openSheet">{{
        t('gallery.windows.openSheet')
      }}</DuiButton>
      <DuiButton icon="copy" @click="openMany">{{ t('gallery.windows.openMany') }}</DuiButton>
      <DuiButton variant="ghost" icon="x" @click="closeAll">{{
        t('gallery.windows.closeAll')
      }}</DuiButton>
    </div>
  </GalleryBlock>
</template>

<style scoped>
.row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-2);
}
</style>
