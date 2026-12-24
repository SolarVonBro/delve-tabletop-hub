<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import { DuiButton, DuiIcon, pushToast, useI18n, useWindows, vTooltip } from '@delve/ui';
import {
  AVATAR_RATIO,
  avatarImageStyle,
  clampScale,
  containAvatar,
  readAvatar,
  type AvatarData,
} from '../../state/avatar';

/** Persistent HUD portrait editor (`pf2e-hud` `AvatarEditor`): wheel zooms, dragging moves the image. */
const props = defineProps<{
  windowId: string;
  actor: ActorDocument;
  resolveSrc: (src: string) => string;
  pickImage?: (onPick: (src: string) => void) => void;
  onSave: (avatar: AvatarData | null) => void;
}>();

const { t } = useI18n();
const windows = useWindows();

const viewport = ref<HTMLElement | null>(null);
const imageRatio = ref(1);

function initial(): AvatarData {
  return (
    readAvatar(props.actor) ?? {
      src: props.actor.img || props.actor.prototypeToken.texture.src || '',
      scale: 1,
      position: null,
      color: { enabled: false, value: '#000000' },
    }
  );
}
const draft = ref<AvatarData>(initial());

const shownSrc = computed(() => (draft.value.src ? props.resolveSrc(draft.value.src) : ''));
const imageStyle = computed(() => avatarImageStyle(draft.value, imageRatio.value));

function contain(): void {
  Object.assign(draft.value, containAvatar(imageRatio.value));
}

function onLoad(ev: Event): void {
  const img = ev.target as HTMLImageElement;
  imageRatio.value = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
  if (!draft.value.position) contain();
}

function setImage(src: string | null | undefined): void {
  if (!src) {
    pushToast({ tone: 'warning', title: t('game.avatarEditor.noImage') });
    return;
  }
  if (src === draft.value.src) {
    contain();
    return;
  }
  draft.value = { ...draft.value, src, position: null };
}

function onWheel(ev: WheelEvent): void {
  draft.value.scale = clampScale(draft.value.scale + (ev.deltaY >= 0 ? -0.05 : 0.05));
}

function onPointerDown(ev: PointerEvent): void {
  const host = viewport.value;
  const start = draft.value.position;
  if (ev.button !== 0 || !host || !start) return;
  const { clientX, clientY } = ev;
  const unit = host.clientHeight * draft.value.scale;
  host.setPointerCapture(ev.pointerId);
  const move = (e: PointerEvent): void => {
    draft.value.position = {
      x: start.x + (e.clientX - clientX) / unit,
      y: start.y + (e.clientY - clientY) / unit,
    };
  };
  const stop = (): void => {
    host.removeEventListener('pointermove', move);
    host.removeEventListener('pointerup', stop);
    host.removeEventListener('pointercancel', stop);
  };
  host.addEventListener('pointermove', move);
  host.addEventListener('pointerup', stop);
  host.addEventListener('pointercancel', stop);
}

function finish(avatar: AvatarData | null): void {
  props.onSave(avatar);
  void windows.close(props.windowId);
}

function save(): void {
  if (!draft.value.src) return setImage(null);
  finish(JSON.parse(JSON.stringify(draft.value)) as AvatarData);
}
</script>

<template>
  <div class="cfg-win" data-testid="avatar-editor-window">
    <div class="av-src">
      <input
        :value="draft.src"
        type="text"
        class="av-input"
        :aria-label="t('game.avatarEditor.source')"
        :placeholder="t('game.avatarEditor.source')"
        @change="setImage(($event.target as HTMLInputElement).value.trim() || actor.img)"
      />
      <DuiButton
        v-if="pickImage"
        v-tooltip="t('game.avatarEditor.browse')"
        size="sm"
        variant="secondary"
        icon="folder-open"
        :aria-label="t('game.avatarEditor.browse')"
        @click="pickImage(setImage)"
      />
      <DuiButton
        v-tooltip="t('game.avatarEditor.useActor')"
        size="sm"
        variant="secondary"
        icon="user"
        :aria-label="t('game.avatarEditor.useActor')"
        @click="setImage(actor.img)"
      />
      <DuiButton
        v-tooltip="t('game.avatarEditor.useToken')"
        size="sm"
        variant="secondary"
        icon="circle-dot"
        :aria-label="t('game.avatarEditor.useToken')"
        @click="setImage(actor.prototypeToken.texture.src)"
      />
    </div>

    <div class="av-body">
      <div
        ref="viewport"
        class="av-viewport"
        :style="{
          aspectRatio: String(AVATAR_RATIO),
          backgroundColor: draft.color.enabled ? draft.color.value : undefined,
        }"
        data-testid="avatar-viewport"
        @wheel.prevent="onWheel"
        @pointerdown.prevent="onPointerDown"
      >
        <img
          v-if="shownSrc"
          :src="shownSrc"
          :style="imageStyle"
          alt=""
          class="av-img"
          draggable="false"
          @load="onLoad"
        />
        <DuiIcon v-else name="image" :size="40" />
      </div>

      <div class="av-side">
        <label class="av-color">
          <input v-model="draft.color.enabled" type="checkbox" />
          <span>{{ t('game.avatarEditor.background') }}</span>
          <input
            v-model="draft.color.value"
            type="color"
            :disabled="!draft.color.enabled"
            :aria-label="t('game.avatarEditor.background')"
          />
        </label>
        <DuiButton size="sm" variant="secondary" icon="maximize-2" @click="contain">
          {{ t('game.avatarEditor.contain') }}
        </DuiButton>
        <DuiButton size="sm" variant="secondary" icon="undo-2" @click="draft = initial()">
          {{ t('game.avatarEditor.reset') }}
        </DuiButton>
        <DuiButton size="sm" variant="secondary" icon="trash-2" @click="finish(null)">
          {{ t('game.avatarEditor.clear') }}
        </DuiButton>
        <p class="cfg-hint">{{ t('game.avatarEditor.hint') }}</p>
      </div>
    </div>

    <div class="cfg-footer">
      <DuiButton variant="secondary" size="sm" @click="windows.close(windowId)">
        {{ t('game.windows.close') }}
      </DuiButton>
      <DuiButton variant="primary" icon="check" size="sm" data-testid="avatar-save" @click="save">
        {{ t('game.avatarEditor.save') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
<style scoped>
.av-src {
  display: flex;
  gap: var(--dui-space-1);
}

.av-input {
  flex: 1;
  min-width: 0;
  padding: 4px 8px;
  border: 1px solid var(--dui-border);
  border-radius: 3px;
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 13px;
}

.av-body {
  display: flex;
  gap: var(--dui-space-3);
}

.av-viewport {
  position: relative;
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  height: 380px;
  overflow: hidden;
  border: 2px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  cursor: grab;
  touch-action: none;
}

.av-viewport:active {
  cursor: grabbing;
}

.av-img {
  position: absolute;
  max-width: none;
  user-select: none;
}

.av-side {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--dui-space-2);
}

.av-color {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}
</style>
