<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import { DuiButton, DuiIcon, useI18n } from '@delve/ui';
import type { TourStep } from '../../state/tourSteps';

const props = defineProps<{
  open: boolean;
  steps: readonly TourStep[];
  /** i18n key of the tour name shown above the step counter. */
  titleKey: string;
}>();

const emit = defineEmits<{
  'update:open': [open: boolean];
  /** The user went through every step. */
  finish: [];
  /** The user closed the tour early. */
  skip: [];
  /** A step became active (screens use it to switch sections). */
  step: [step: TourStep, index: number];
}>();

const { t } = useI18n();

const index = ref(0);
const rect = ref<{ x: number; y: number; w: number; h: number } | null>(null);
const cardEl = ref<HTMLElement | null>(null);
const cardSize = ref({ w: 340, h: 200 });
const viewport = ref({ w: 1280, h: 800 });

const step = computed<TourStep | null>(() => props.steps[index.value] ?? null);
const isLast = computed(() => index.value >= props.steps.length - 1);

const PAD = 8;
const GAP = 14;

function measureViewport(): void {
  if (typeof window === 'undefined') return;
  viewport.value = { w: window.innerWidth, h: window.innerHeight };
}

/** Finds the step target; sections render asynchronously, so retry for a few frames. */
async function locate(): Promise<void> {
  measureViewport();
  const s = step.value;
  rect.value = null;
  if (!s?.target || typeof document === 'undefined') return;
  for (let attempt = 0; attempt < 20; attempt++) {
    const el = document.querySelector<HTMLElement>(s.target);
    if (el) {
      el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        rect.value = {
          x: r.left - PAD,
          y: r.top - PAD,
          w: r.width + PAD * 2,
          h: r.height + PAD * 2,
        };
        break;
      }
    }
    await new Promise<void>((resolve) =>
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => resolve())
        : setTimeout(resolve, 16),
    );
    if (step.value !== s || !props.open) return;
  }
  await nextTick();
  if (cardEl.value) {
    cardSize.value = { w: cardEl.value.offsetWidth || 340, h: cardEl.value.offsetHeight || 200 };
  }
}

const cardStyle = computed<Record<string, string>>(() => {
  const vw = viewport.value.w;
  const vh = viewport.value.h;
  const { w, h } = cardSize.value;
  const r = rect.value;
  const clampX = (x: number) => Math.max(12, Math.min(vw - w - 12, x));
  const clampY = (y: number) => Math.max(12, Math.min(vh - h - 12, y));
  if (!r) return { left: `${clampX((vw - w) / 2)}px`, top: `${clampY((vh - h) / 2)}px` };
  const placement = step.value?.placement ?? 'auto';
  const fitsRight = r.x + r.w + GAP + w < vw;
  const fitsBottom = r.y + r.h + GAP + h < vh;
  const fitsLeft = r.x - GAP - w > 0;
  const pick =
    placement !== 'auto'
      ? placement
      : fitsRight
        ? 'right'
        : fitsBottom
          ? 'bottom'
          : fitsLeft
            ? 'left'
            : 'top';
  switch (pick) {
    case 'right':
      return { left: `${clampX(r.x + r.w + GAP)}px`, top: `${clampY(r.y)}px` };
    case 'left':
      return { left: `${clampX(r.x - GAP - w)}px`, top: `${clampY(r.y)}px` };
    case 'bottom':
      return { left: `${clampX(r.x)}px`, top: `${clampY(r.y + r.h + GAP)}px` };
    default:
      return { left: `${clampX(r.x)}px`, top: `${clampY(r.y - GAP - h)}px` };
  }
});

function go(next: number): void {
  if (next < 0) return;
  if (next >= props.steps.length) {
    emit('update:open', false);
    emit('finish');
    return;
  }
  index.value = next;
}

function skip(): void {
  emit('update:open', false);
  emit('skip');
}

function onKey(ev: KeyboardEvent): void {
  if (!props.open) return;
  if (ev.key === 'Escape') {
    ev.preventDefault();
    ev.stopPropagation();
    skip();
  } else if (ev.key === 'ArrowRight' || ev.key === 'Enter') {
    ev.preventDefault();
    go(index.value + 1);
  } else if (ev.key === 'ArrowLeft') {
    ev.preventDefault();
    go(index.value - 1);
  }
}

function onResize(): void {
  void locate();
}

watch(
  () => props.open,
  (open) => {
    if (typeof window === 'undefined') return;
    if (open) {
      index.value = 0;
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', onResize);
      const first = props.steps[0];
      if (first) emit('step', first, 0);
      void locate().then(() => cardEl.value?.focus());
    } else {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
    }
  },
  { immediate: true },
);

watch(index, (i) => {
  const s = props.steps[i];
  if (!s || !props.open) return;
  emit('step', s, i);
  void nextTick(() => locate());
});

onUnmounted(() => {
  if (typeof window === 'undefined') return;
  window.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', onResize);
});
</script>

<template>
  <Teleport to="body">
    <div v-if="open && step" class="tour-layer" data-testid="guided-tour">
      <div v-if="!rect" class="tour-scrim" @click="skip" />
      <div
        v-else
        class="tour-spot"
        :style="{
          left: `${rect.x}px`,
          top: `${rect.y}px`,
          width: `${rect.w}px`,
          height: `${rect.h}px`,
        }"
      />
      <div
        ref="cardEl"
        class="tour-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-card-title"
        tabindex="-1"
        :style="cardStyle"
      >
        <div class="tour-head">
          <span class="tour-icon"><DuiIcon :name="step.icon" :size="18" /></span>
          <div class="tour-heading">
            <span class="tour-kicker">
              {{
                t('tour.counter', { name: t(titleKey), current: index + 1, total: steps.length })
              }}
            </span>
            <h3 id="tour-card-title" class="tour-title">{{ t(step.titleKey) }}</h3>
          </div>
        </div>
        <p class="tour-text">{{ t(step.bodyKey) }}</p>
        <div class="tour-progress" aria-hidden="true">
          <span
            v-for="(_, i) in steps"
            :key="i"
            class="tour-dot"
            :class="{ active: i === index, done: i < index }"
          />
        </div>
        <div class="tour-footer">
          <DuiButton variant="ghost" size="sm" data-testid="tour-skip" @click="skip">
            {{ t('tour.skip') }}
          </DuiButton>
          <div class="tour-nav">
            <DuiButton v-if="index > 0" variant="secondary" size="sm" @click="go(index - 1)">
              {{ t('tour.back') }}
            </DuiButton>
            <DuiButton variant="primary" size="sm" data-testid="tour-next" @click="go(index + 1)">
              {{ isLast ? t('tour.finish') : t('tour.next') }}
            </DuiButton>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.tour-layer {
  position: fixed;
  inset: 0;
  z-index: var(--dui-z-dialog, 900);
}
.tour-scrim {
  position: absolute;
  inset: 0;
  background: var(--dui-scrim, rgb(0 0 0 / 0.55));
}
.tour-spot {
  position: absolute;
  border-radius: var(--dui-radius-md, 8px);
  border: 2px solid var(--dui-accent);
  box-shadow: 0 0 0 9999px var(--dui-scrim, rgb(0 0 0 / 0.55));
  pointer-events: none;
  transition:
    left var(--dui-duration-base, 180ms) var(--dui-ease, ease),
    top var(--dui-duration-base, 180ms) var(--dui-ease, ease),
    width var(--dui-duration-base, 180ms) var(--dui-ease, ease),
    height var(--dui-duration-base, 180ms) var(--dui-ease, ease);
}
.tour-card {
  position: absolute;
  width: min(340px, calc(100vw - 24px));
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  padding: var(--dui-space-4);
  border-radius: var(--dui-radius-lg, 12px);
  border: 1px solid var(--dui-border-strong, var(--dui-border));
  background: var(--dui-raised);
  box-shadow: var(--dui-shadow-3);
  color: var(--dui-text);
  outline: none;
}
.tour-head {
  display: flex;
  gap: var(--dui-space-3);
  align-items: flex-start;
}
.tour-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: var(--dui-radius-full, 999px);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}
.tour-heading {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tour-kicker {
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}
.tour-title {
  margin: 0;
  font-family: var(--dui-font-heading);
  font-size: var(--dui-text-lg);
}
.tour-text {
  margin: 0;
  font-size: var(--dui-text-sm);
  line-height: 1.5;
  color: var(--dui-text-secondary, var(--dui-text));
}
.tour-progress {
  display: flex;
  gap: 4px;
}
.tour-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--dui-border-strong, var(--dui-border));
}
.tour-dot.done {
  background: var(--dui-accent-soft-strong, var(--dui-accent));
}
.tour-dot.active {
  width: 16px;
  background: var(--dui-accent);
}
.tour-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--dui-space-2);
}
.tour-nav {
  display: flex;
  gap: var(--dui-space-2);
}
</style>
