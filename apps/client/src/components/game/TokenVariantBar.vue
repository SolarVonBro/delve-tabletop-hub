<script setup lang="ts">
import { computed } from 'vue';
import type { TokenVariant } from '@delve/shared';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';

const props = defineProps<{
  variants: readonly TokenVariant[];
  activeVariantId: string | null;
  /** Optional resolver converting `asset:<hash>` to an object URL for `<img>`. */
  resolveSrc: (src: string) => string;
  screenBounds: { x: number; y: number; width: number; height: number } | null;
  viewportWidth: number;
  viewportHeight: number;
}>();

const emit = defineEmits<{
  select: [variant: TokenVariant];
}>();

const { t } = useI18n();

const positionStyle = computed(() => {
  const b = props.screenBounds;
  const vw = Math.max(320, props.viewportWidth || 1280);
  const vh = Math.max(240, props.viewportHeight || 720);
  if (!b) return { display: 'none' };
  const cx = Math.min(vw - 90, Math.max(90, b.x + b.width * 0.5));
  // Q11: Anchor cleanly BELOW the token nameplate so it never collides with Bar 2, centered-above Elevation, or HUD!
  const top = Math.max(58, Math.min(vh - 96, b.y + b.height + 24));
  return {
    left: `${Math.round(cx)}px`,
    top: `${Math.round(top)}px`,
  };
});
</script>

<template>
  <div
    v-if="variants.length > 1"
    class="token-variant-bar"
    :style="positionStyle"
    role="toolbar"
    :aria-label="t('game.windows.token.variantsHeading')"
    data-testid="token-variant-bar"
    @pointerdown.stop
  >
    <button
      v-for="v in variants"
      :key="v.id"
      v-tooltip="v.name || t('game.windows.token.variantDefaultName')"
      type="button"
      class="var-btn"
      :class="{ active: activeVariantId === v.id }"
      :aria-label="v.name || t('game.windows.token.variantDefaultName')"
      :aria-pressed="activeVariantId === v.id"
      :data-variant-id="v.id"
      @click="emit('select', v)"
    >
      <img v-if="v.src" :src="resolveSrc(v.src)" alt="" class="var-img" />
      <DuiIcon v-else name="user" :size="14" />
    </button>
  </div>
</template>

<style scoped>
.token-variant-bar {
  position: absolute;
  z-index: 25;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 999px;
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
}

.var-btn {
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 999px;
  border: 2px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  cursor: pointer;
  transition:
    transform var(--dui-duration-fast) var(--dui-ease),
    border-color var(--dui-duration-fast) var(--dui-ease);
}

.var-btn:hover {
  border-color: var(--dui-text);
  transform: translateY(-1px);
}

.var-btn.active {
  border-color: var(--dui-accent);
  box-shadow: 0 0 0 2px var(--dui-accent-soft);
}

.var-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
</style>
