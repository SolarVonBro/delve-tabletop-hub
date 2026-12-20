<script setup lang="ts">
import { computed } from 'vue';
import type {
  AudioChannel,
  AudioChannelState,
  DelveMusicRoomState,
  FolderDocument,
  PlaylistDocument,
} from '@delve/shared';
import { DuiBadge, DuiButton, DuiIcon, DuiIconButton, DuiSlider, useI18n } from '@delve/ui';
import DocumentDirectory from './DocumentDirectory.vue';
import type { DirectoryItem } from './directoryTypes';

const props = defineProps<{
  playlists: readonly PlaylistDocument[];
  folders: readonly FolderDocument[];
  mixer: {
    masterVolume: number;
    masterMuted: boolean;
    channels: Record<AudioChannel, AudioChannelState>;
  };
  delveRoom: DelveMusicRoomState;
  isGm: boolean;
}>();

const emit = defineEmits<{
  'set-channel-volume': [payload: { channel: AudioChannel; volume: number }];
  'toggle-playlist': [id: string];
  'next-track': [id: string];
  'create-playlist': [folderId: string | null];
  'duplicate-playlist': [id: string];
  'delete-playlist': [id: string];
  'ownership-playlist': [id: string];
  'move-playlist': [payload: { id: string; folderId: string | null }];
  'create-folder': [payload: { name: string; parentId: string | null; color: string }];
  'update-folder': [payload: { id: string; name?: string; color?: string }];
  'delete-folder': [id: string];
  'toggle-delve-play': [];
  'skip-delve-track': [];
  'toggle-delve-ambient': [layerId: string];
  'set-delve-ambient-vol': [payload: { layerId: string; volume: number }];
}>();

const { t } = useI18n();

const directoryItems = computed<DirectoryItem[]>(() =>
  props.playlists.map((pl) => ({
    id: pl.id,
    name: pl.name,
    folder: pl.folder,
    sort: pl.sort,
    updatedAt: pl.updatedAt,
    subtitle: t('docs.playlists.tracksCount', { count: pl.sounds.length }),
    badge: pl.playing ? t('docs.playlists.play') : undefined,
    badgeTone: pl.playing ? 'success' : 'neutral',
    active: pl.playing,
    ownership: pl.ownership,
    rawDocument: pl as unknown as Record<string, unknown>,
  })),
);
</script>

<template>
  <section class="playlists-tab">
    <div class="audio-block">
      <div class="block-head">
        <DuiIcon name="volume-2" :size="14" />
        <span>{{ t('docs.playlists.mixerHeading') }}</span>
      </div>
      <DuiSlider
        :model-value="mixer.channels.music.volume"
        :label="t('docs.playlists.music')"
        :min="0"
        :max="1"
        :step="0.05"
        inline
        @update:model-value="emit('set-channel-volume', { channel: 'music', volume: $event })"
      />
      <DuiSlider
        :model-value="mixer.channels.environment.volume"
        :label="t('docs.playlists.environment')"
        :min="0"
        :max="1"
        :step="0.05"
        inline
        @update:model-value="emit('set-channel-volume', { channel: 'environment', volume: $event })"
      />
      <DuiSlider
        :model-value="mixer.channels.interface.volume"
        :label="t('docs.playlists.interface')"
        :min="0"
        :max="1"
        :step="0.05"
        inline
        @update:model-value="emit('set-channel-volume', { channel: 'interface', volume: $event })"
      />
    </div>

    <div class="audio-block">
      <div class="block-head">
        <DuiIcon name="music" :size="14" />
        <span>{{ t('docs.playlists.delveRoomHeading') }}</span>
        <DuiBadge :tone="delveRoom.live ? 'success' : 'neutral'">
          {{ delveRoom.live ? t('docs.playlists.delveLive') : t('docs.playlists.delveOffline') }}
        </DuiBadge>
      </div>
      <div class="room-now">
        <span class="room-track">
          {{ delveRoom.currentTrack?.title ?? t('docs.playlists.delveNoTrack') }}
        </span>
        <div class="room-btns">
          <DuiButton
            variant="secondary"
            :icon="delveRoom.playing ? 'pause' : 'play'"
            size="sm"
            @click="emit('toggle-delve-play')"
          >
            {{ delveRoom.playing ? t('docs.playlists.stop') : t('docs.playlists.play') }}
          </DuiButton>
          <DuiIconButton
            icon="skip-forward"
            size="sm"
            :label="t('docs.playlists.nextTrack')"
            @click="emit('skip-delve-track')"
          />
        </div>
      </div>

      <div v-if="delveRoom.ambientLayers.length > 0" class="ambient-list">
        <div v-for="layer in delveRoom.ambientLayers" :key="layer.id" class="ambient-row">
          <button
            type="button"
            class="amb-toggle"
            :class="{ on: layer.enabled }"
            @click="emit('toggle-delve-ambient', layer.id)"
          >
            <DuiIcon :name="layer.enabled ? 'volume-2' : 'volume-x'" :size="13" />
            <span>{{ layer.name }}</span>
          </button>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            :value="layer.volume"
            @input="
              emit('set-delve-ambient-vol', {
                layerId: layer.id,
                volume: Number(($event.target as HTMLInputElement).value),
              })
            "
          />
        </div>
      </div>
    </div>

    <div class="dir-flex">
      <DocumentDirectory
        document-kind="Playlist"
        icon="music"
        :items="directoryItems"
        :folders="folders"
        :is-gm="isGm"
        :create-label="t('docs.directory.scenePlaylistCreate')"
        primary-action-icon="skip-forward"
        :primary-action-label="t('docs.playlists.nextTrack')"
        @open="emit('toggle-playlist', $event)"
        @primary-action="emit('next-track', $event)"
        @create="emit('create-playlist', $event)"
        @duplicate="emit('duplicate-playlist', $event)"
        @delete="emit('delete-playlist', $event)"
        @ownership="emit('ownership-playlist', $event)"
        @move-to-folder="emit('move-playlist', $event)"
        @create-folder="emit('create-folder', $event)"
        @update-folder="emit('update-folder', $event)"
        @delete-folder="emit('delete-folder', $event)"
      />
    </div>
  </section>
</template>

<style scoped>
.playlists-tab {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 8px;
}

.audio-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 8px 8px 0;
  padding: 8px 10px;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  font-size: var(--dui-text-xs);
}

.block-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  color: var(--dui-text);
}

.room-now {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.room-track {
  color: var(--dui-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.room-btns {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.ambient-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 4px;
  border-top: 1px solid var(--dui-border);
}

.ambient-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.amb-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 0;
  background: transparent;
  color: var(--dui-text-muted);
  font-size: 11px;
  cursor: pointer;
}

.amb-toggle.on {
  color: var(--dui-accent);
}

.dir-flex {
  flex: 1 1 auto;
  min-height: 160px;
}
</style>
