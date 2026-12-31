<script setup lang="ts">
import { DuiIcon } from '@delve/ui';

export interface NamedCursor {
  readonly userId: string;
  readonly name: string;
  readonly color: string;
  /** Place on the scene. */
  readonly x: number;
  readonly y: number;
}

/**
 * Where the others point on the map. They lie above the canvas, not on it: the scene is not drawn anew
 * whenever somebody moves their mouse.
 */
defineProps<{
  cursors: readonly NamedCursor[];
  /** Beginning of the scene in pixels of the canvas area, and pixels per pixel of the scene. */
  view: { x: number; y: number; scale: number };
  /** Glide from place to place (not on weak computers). */
  smooth: boolean;
}>();
</script>

<template>
  <div class="cursors" aria-hidden="true">
    <div
      class="scene"
      :style="{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }"
    >
      <div
        v-for="cursor in cursors"
        :key="cursor.userId"
        class="place"
        :class="{ smooth }"
        :style="{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }"
        data-testid="remote-cursor"
      >
        <div class="cursor" :style="{ transform: `scale(${1 / view.scale})`, color: cursor.color }">
          <DuiIcon name="mouse-pointer-2" :size="18" class="pointer" />
          <span class="name">{{ cursor.name }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cursors {
  position: absolute;
  inset: 0;
  z-index: 3;
  overflow: hidden;
  pointer-events: none;
}

.scene,
.place,
.cursor {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
}

.place.smooth {
  transition: transform 120ms linear;
}

.pointer {
  /* The tip of the arrow is the place itself */
  position: absolute;
  top: -3px;
  left: -3px;
  fill: currentColor;
  stroke: var(--dui-bg);
}

.name {
  position: absolute;
  top: 14px;
  left: 12px;
  max-width: 160px;
  overflow: hidden;
  padding: 1px 6px;
  border: 1px solid currentColor;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  font-size: var(--dui-text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .place.smooth {
    transition: none;
  }
}
</style>
