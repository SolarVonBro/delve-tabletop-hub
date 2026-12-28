<script setup lang="ts" generic="T">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { scrollIntoViewTop, virtualRange } from './virtual';

const props = withDefaults(
  defineProps<{
    items: readonly T[];
    /** Row height in px at 100 % interface scale (rows scale with the setting). */
    itemHeight: number;
    overscan?: number;
    /** Key of an item; defaults to its `id` field or index. */
    itemKey?: (item: T, index: number) => string | number;
    role?: string;
    label?: string;
  }>(),
  { overscan: 6, itemKey: undefined, role: 'list', label: undefined },
);

const emit = defineEmits<{
  (e: 'visible-range', range: { start: number; end: number; total: number }): void;
}>();

const el = ref<HTMLElement | null>(null);
const scrollTop = ref(0);
const viewport = ref(0);
const scale = ref(1);
const rowPx = computed(() => props.itemHeight * scale.value);
const range = computed(() =>
  virtualRange(scrollTop.value, viewport.value, rowPx.value, props.items.length, props.overscan),
);
watch(
  () => [range.value.start, range.value.end, props.items.length] as const,
  ([start, end, total]) => emit('visible-range', { start, end, total }),
);

const visible = computed(() => {
  const { start, end } = range.value;
  const out: { item: T; index: number; key: string | number }[] = [];
  for (let i = start; i < end; i++) {
    const item = props.items[i]!;
    const key = props.itemKey
      ? props.itemKey(item, i)
      : ((item as { id?: string | number } | null)?.id ?? i);
    out.push({ item, index: i, key });
  }
  return out;
});

let frame = 0;
function onScroll(): void {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    scrollTop.value = el.value?.scrollTop ?? 0;
  });
}

const observer = shallowRef<ResizeObserver | null>(null);
function measure(): void {
  viewport.value = el.value?.clientHeight ?? 0;
  scale.value = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;
}

onMounted(() => {
  measure();
  if (typeof ResizeObserver !== 'undefined' && el.value) {
    observer.value = new ResizeObserver(measure);
    observer.value.observe(el.value);
  }
});
onBeforeUnmount(() => {
  observer.value?.disconnect();
  if (frame) cancelAnimationFrame(frame);
});

function scrollToIndex(index: number): void {
  const node = el.value;
  if (!node) return;
  const top = scrollIntoViewTop(index, node.scrollTop, node.clientHeight, rowPx.value);
  if (top !== null) {
    node.scrollTop = top;
    scrollTop.value = top;
  }
}

defineExpose({ scrollToIndex, el });
</script>

<template>
  <div ref="el" class="dui-vlist" :role="role" :aria-label="label" @scroll.passive="onScroll">
    <div class="spacer" :style="{ height: `${range.total}px` }">
      <div class="window" :style="{ transform: `translateY(${range.offset}px)` }">
        <div v-for="row in visible" :key="row.key" class="row" :style="{ height: `${rowPx}px` }">
          <slot :item="row.item" :index="row.index" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dui-vlist {
  position: relative;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  contain: content;
}
.spacer {
  position: relative;
}
.window {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
}
.row {
  display: flex;
  align-items: stretch;
  overflow: hidden;
}
.row > :deep(*) {
  flex: 1;
  min-width: 0;
}
</style>
