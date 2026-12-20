<script setup lang="ts">
import { computed, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    name: string;
    src?: string;
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
    /** Player colour; defaults to one derived from the name. */
    color?: string;
    status?: 'online' | 'away' | 'offline';
    /** Square-ish shape for documents (portraits) instead of a circle (people). */
    shape?: 'circle' | 'rounded';
  }>(),
  { src: undefined, size: 'md', color: undefined, status: undefined, shape: 'circle' },
);

const PALETTE = [
  '#c9b07a',
  '#6fb3d9',
  '#8fbf6a',
  '#d98b6f',
  '#a98bd9',
  '#d9c26f',
  '#6fd9c0',
  '#d96f9e',
];

const failed = ref(false);
watch(
  () => props.src,
  () => (failed.value = false),
);

const initials = computed(() => {
  const words = props.name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const first = [...words[0]!][0] ?? '';
  const second = words.length > 1 ? ([...words[words.length - 1]!][0] ?? '') : '';
  return (first + second).toUpperCase();
});

const tint = computed(() => {
  if (props.color) return props.color;
  let h = 0;
  for (const ch of props.name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return PALETTE[h % PALETTE.length]!;
});
</script>

<template>
  <span
    class="dui-avatar"
    :class="[`s-${size}`, `sh-${shape}`]"
    :style="{ '--tint': tint }"
    role="img"
    :aria-label="name"
  >
    <img v-if="src && !failed" :src="src" alt="" draggable="false" @error="failed = true" />
    <span v-else class="initials" aria-hidden="true">{{ initials }}</span>
    <span v-if="status" class="status" :class="status" aria-hidden="true" />
  </span>
</template>

<style scoped>
.dui-avatar {
  position: relative;
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 2rem;
  height: 2rem;
  border-radius: 50%;
  background: color-mix(in srgb, var(--tint) 22%, var(--dui-raised));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tint) 55%, transparent);
  color: color-mix(in srgb, var(--tint) 75%, var(--dui-text));
  font-weight: var(--dui-weight-semibold);
  font-size: var(--dui-text-sm);
  user-select: none;
}

.sh-rounded {
  border-radius: var(--dui-radius-md);
}

.dui-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
}

.s-xs {
  width: 1.25rem;
  height: 1.25rem;
  font-size: 0.5625rem;
}
.s-sm {
  width: 1.5rem;
  height: 1.5rem;
  font-size: 0.625rem;
}
.s-lg {
  width: 3rem;
  height: 3rem;
  font-size: var(--dui-text-lg);
}
.s-xl {
  width: 4.5rem;
  height: 4.5rem;
  font-size: var(--dui-text-3xl);
}

.status {
  position: absolute;
  right: -1px;
  bottom: -1px;
  width: 30%;
  height: 30%;
  min-width: 7px;
  min-height: 7px;
  border-radius: 50%;
  border: 2px solid var(--dui-panel);
}
.status.online {
  background: var(--dui-success);
}
.status.away {
  background: var(--dui-warning);
}
.status.offline {
  background: var(--dui-text-disabled);
}
</style>
