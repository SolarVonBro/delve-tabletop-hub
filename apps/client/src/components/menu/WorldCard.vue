<script setup lang="ts">
import { computed } from 'vue';
import type { WorldDocument } from '@delve/shared';
import {
  DuiBadge,
  DuiButton,
  DuiIcon,
  DuiIconButton,
  openContextMenu,
  useI18n,
  type MenuEntry,
} from '@delve/ui';
import { COVER_PRESETS } from '../../state/worldRepository';

const props = defineProps<{
  world: WorldDocument;
  systemName: string;
  coverUrl: string | null;
}>();

const emit = defineEmits<{
  open: [world: WorldDocument];
  configure: [world: WorldDocument];
  backup: [world: WorldDocument];
  export: [world: WorldDocument];
  delete: [world: WorldDocument];
}>();

const { t, rt, d } = useI18n();

const coverPreset = computed(() => {
  return COVER_PRESETS.find((p) => p.id === props.world.cover) ?? COVER_PRESETS[0];
});

const coverBackgroundStyle = computed(() => {
  if (props.coverUrl) {
    return { backgroundImage: `url(${props.coverUrl})` };
  }
  return { background: coverPreset.value.gradient };
});

const monogram = computed(() => {
  const words = props.world.title.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'D';
  const a = [...words[0]!][0] ?? 'D';
  const b = words.length > 1 ? ([...words[1]!][0] ?? '') : '';
  return (a + b).toUpperCase();
});

const lastPlayedLabel = computed(() => {
  if (!props.world.lastPlayedAt) return t('app.common.neverPlayed');
  const diffSec = Math.round((props.world.lastPlayedAt - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return t('app.common.justNow');
  if (abs < 3600) return rt(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rt(Math.round(diffSec / 3600), 'hour');
  if (abs < 86400 * 30) return rt(Math.round(diffSec / 86400), 'day');
  return d(props.world.lastPlayedAt, { dateStyle: 'medium' });
});

function showActionsMenu(ev: MouseEvent): void {
  const entries: MenuEntry[] = [
    {
      id: 'configure',
      label: t('app.worlds.configure'),
      icon: 'settings',
      onSelect: () => emit('configure', props.world),
    },
    {
      id: 'backup',
      label: t('app.worlds.backup'),
      icon: 'archive',
      onSelect: () => emit('backup', props.world),
    },
    {
      id: 'export',
      label: t('app.worlds.export'),
      icon: 'download',
      onSelect: () => emit('export', props.world),
    },
    { separator: true },
    {
      id: 'delete',
      label: t('app.worlds.delete'),
      icon: 'trash-2',
      danger: true,
      onSelect: () => emit('delete', props.world),
    },
  ];
  openContextMenu(ev, entries);
}
</script>

<template>
  <article class="world-card" @contextmenu.prevent="showActionsMenu">
    <div
      class="cover"
      :class="{ hasImage: Boolean(coverUrl) }"
      :style="coverBackgroundStyle"
      @dblclick="emit('open', world)"
    >
      <span v-if="!coverUrl" class="monogram" aria-hidden="true">{{ monogram }}</span>
      <div class="cover-badges">
        <DuiBadge tone="accent" variant="solid" size="sm" icon="swords">{{ systemName }}</DuiBadge>
        <DuiBadge v-if="world.delveWorldId" tone="info" variant="solid" size="sm" icon="link">
          {{ t('app.worlds.delveLinked', { name: world.delveWorldName || world.delveWorldId }) }}
        </DuiBadge>
      </div>
    </div>

    <div class="body">
      <div class="heading-row">
        <h3 class="title">{{ world.title }}</h3>
        <DuiIconButton
          icon="ellipsis-vertical"
          size="sm"
          :label="t('app.worlds.configure')"
          @click="showActionsMenu"
        />
      </div>

      <p v-if="world.description" class="desc">{{ world.description }}</p>

      <div class="meta">
        <span class="meta-item">
          <DuiIcon name="clock" :size="14" />
          <span>{{ t('app.worlds.lastPlayed', { when: lastPlayedLabel }) }}</span>
        </span>
        <span class="meta-item">
          <DuiIcon :name="world.allowGuests ? 'lock-open' : 'lock'" :size="14" />
          <span>
            {{ world.allowGuests ? t('app.worlds.guestsAllowed') : t('app.worlds.guestsDisabled') }}
          </span>
        </span>
      </div>

      <div class="actions">
        <DuiButton variant="primary" size="sm" icon="play" @click="emit('open', world)">
          {{ t('app.worlds.open') }}
        </DuiButton>
        <DuiButton variant="secondary" size="sm" icon="settings" @click="emit('configure', world)">
          {{ t('app.worlds.configure') }}
        </DuiButton>
        <DuiIconButton
          icon="archive"
          size="sm"
          :label="t('app.worlds.backup')"
          @click="emit('backup', world)"
        />
        <DuiIconButton
          icon="trash-2"
          size="sm"
          :label="t('app.worlds.delete')"
          @click="emit('delete', world)"
        />
      </div>
    </div>
  </article>
</template>

<style scoped>
.world-card {
  display: flex;
  flex-direction: column;
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-lg);
  overflow: hidden;
  transition:
    border-color var(--dui-duration-fast) var(--dui-ease),
    box-shadow var(--dui-duration-fast) var(--dui-ease);
}

.world-card:hover {
  border-color: var(--dui-border-strong);
  box-shadow: var(--dui-shadow-2);
}

.cover {
  position: relative;
  height: 8.5rem;
  background-size: cover;
  background-position: center;
  display: flex;
  align-items: flex-end;
  padding: var(--dui-space-3);
  border-bottom: 1px solid var(--dui-border);
  cursor: pointer;
}

.cover.hasImage::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(to top, rgba(16, 16, 18, 0.72) 0%, rgba(16, 16, 18, 0.08) 65%);
}

.monogram {
  position: absolute;
  right: var(--dui-space-4);
  top: 50%;
  transform: translateY(-50%);
  font-family: var(--dui-font-heading);
  font-size: 4.25rem;
  font-weight: var(--dui-weight-semibold);
  line-height: 1;
  color: rgba(201, 176, 122, 0.16);
  user-select: none;
  pointer-events: none;
}

.cover-badges {
  position: relative;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-1-5);
}

.body {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: var(--dui-space-3);
  padding: var(--dui-space-4);
}

.heading-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--dui-space-2);
}

.title {
  margin: 0;
  font-family: var(--dui-font-heading);
  font-size: var(--dui-text-2xl);
  line-height: var(--dui-leading-2xl);
  font-weight: var(--dui-weight-semibold);
  color: var(--dui-text);
  overflow: hidden;
  text-overflow: ellipsis;
}

.desc {
  margin: 0;
  font-size: var(--dui-text-sm);
  line-height: var(--dui-leading-sm);
  color: var(--dui-text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-3);
  margin-top: auto;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
}

.meta-item {
  display: inline-flex;
  align-items: center;
  gap: var(--dui-space-1);
}

.actions {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  padding-top: var(--dui-space-2);
  border-top: 1px solid var(--dui-divider);
}

.actions :first-child {
  margin-right: auto;
}
</style>
