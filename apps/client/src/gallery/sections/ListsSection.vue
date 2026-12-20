<script setup lang="ts">
import {
  DuiBadge,
  DuiTextField,
  DuiTree,
  DuiVirtualList,
  pushToast,
  useI18n,
  type TreeNode,
} from '@delve/ui';
import { computed, ref } from 'vue';
import GalleryBlock from '../GalleryBlock.vue';

const { t, n } = useI18n();
const COUNT = 15000;
const rows = Array.from({ length: COUNT }, (_, i) => ({ id: i + 1, level: (i * 7) % 26 }));

const expanded = ref<string[]>(['heroes']);
const selected = ref<string | null>(null);
const filter = ref('');

const actor = (id: string, icon = 'user'): TreeNode => ({
  id,
  label: t(`gallery.lists.actors.${id}`),
  icon,
});
const nodes = computed<TreeNode[]>(() => [
  {
    id: 'heroes',
    label: t('gallery.lists.folders.heroes'),
    color: '#c9b07a',
    children: [actor('arina'), actor('brand'), actor('miron')],
  },
  {
    id: 'villains',
    label: t('gallery.lists.folders.villains'),
    color: '#e06f6f',
    children: [actor('witch', 'skull'), actor('cultist', 'skull')],
  },
  {
    id: 'harbor',
    label: t('gallery.lists.folders.harbor'),
    color: '#6fb3d9',
    children: [
      { id: 'tavern', label: t('gallery.lists.folders.tavern'), children: [actor('keeper')] },
      actor('guard', 'shield'),
    ],
  },
]);

function activate(node: TreeNode): void {
  pushToast({
    tone: 'info',
    title: t('gallery.lists.activated', { name: node.label }),
    timeout: 2000,
  });
}
</script>

<template>
  <div class="grid">
    <GalleryBlock
      :title="t('gallery.lists.virtual')"
      :hint="t('gallery.lists.virtualHint', { count: n(COUNT) })"
    >
      <div class="frame">
        <DuiVirtualList :items="rows" :item-height="36" :label="t('gallery.lists.virtual')">
          <template #default="{ item }">
            <div class="vrow">
              <span>{{ t('gallery.lists.row', { n: n(item.id) }) }}</span>
              <DuiBadge size="sm">{{ t('gallery.lists.level', { n: item.level }) }}</DuiBadge>
            </div>
          </template>
        </DuiVirtualList>
      </div>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.lists.tree')">
      <DuiTextField
        v-model="filter"
        icon="filter"
        :placeholder="t('gallery.lists.filter')"
        clearable
        size="sm"
      />
      <div class="frame">
        <DuiTree
          v-model:expanded="expanded"
          v-model:selected="selected"
          :nodes="nodes"
          :filter="filter"
          :label="t('gallery.lists.tree')"
          @activate="activate"
        />
      </div>
    </GalleryBlock>
  </div>
</template>

<style scoped>
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(24rem, 1fr));
  gap: var(--dui-space-4);
}
.frame {
  height: 20rem;
  padding: var(--dui-space-1);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
}
.vrow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--dui-space-2);
  padding: 0 var(--dui-space-3);
  border-bottom: 1px solid var(--dui-divider);
}
</style>
