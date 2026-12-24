<script setup lang="ts">
import type { ChatBubbleEvent } from '@delve/shared';

/** Words of a creature above its token. */
export interface PlacedBubble {
  readonly bubble: ChatBubbleEvent;
  /** Middle of the token's upper edge, in pixels of the canvas area. */
  readonly x: number;
  readonly y: number;
}

defineProps<{ bubbles: readonly PlacedBubble[] }>();
</script>

<template>
  <div class="chat-bubbles">
    <div
      v-for="{ bubble, x, y } in bubbles"
      :key="bubble.tokenId"
      class="bubble"
      :class="{ emote: bubble.style === 'emote' }"
      :style="{ left: `${x}px`, top: `${y}px` }"
      data-testid="chat-bubble"
    >
      <template v-if="bubble.style === 'emote'">{{ bubble.alias }} </template>{{ bubble.text }}
    </div>
  </div>
</template>

<style scoped>
.chat-bubbles {
  position: absolute;
  inset: 0;
  z-index: 22;
  overflow: hidden;
  pointer-events: none;
}

.bubble {
  position: absolute;
  max-width: 260px;
  max-height: 140px;
  overflow: hidden;
  padding: 6px 12px;
  transform: translate(-50%, calc(-100% - 12px));
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-md);
  background: var(--dui-panel);
  box-shadow: var(--dui-shadow-2);
  color: var(--dui-text);
  font-size: var(--dui-text-sm);
  overflow-wrap: anywhere;
}

.bubble.emote {
  font-style: italic;
}
</style>
