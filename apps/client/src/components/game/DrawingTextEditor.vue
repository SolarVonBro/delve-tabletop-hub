<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import type { DrawingTextPlace } from '@delve/engine';
import { useI18n } from '@delve/ui';

/** The text of a drawing is written right on the map, in the look it will have. */
const props = defineProps<{ place: DrawingTextPlace; isNew: boolean }>();
const emit = defineEmits<{ done: [text: string]; cancel: [] }>();

const { t } = useI18n();
const field = ref<HTMLTextAreaElement | null>(null);
const text = ref(props.isNew ? '' : props.place.doc.text);
let finished = false;

function finish(text: string | null): void {
  if (finished) return;
  finished = true;
  if (text === null) emit('cancel');
  else emit('done', text);
}

function onKey(ev: KeyboardEvent): void {
  // The keys of the map are not for somebody who writes
  ev.stopPropagation();
  if (ev.key === 'Escape') finish(null);
  else if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
    ev.preventDefault();
    finish(text.value);
  }
}

const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

const look = computed(() => {
  const { center, scale, style, doc } = props.place;
  const outline = style.outlineWidth * scale;
  return {
    left: `${center.x}px`,
    top: `${center.y}px`,
    width: `${Math.max(style.wrapWidth * scale, 80)}px`,
    transform: `translate(-50%, -50%) rotate(${doc.rotation}deg)`,
    color: hex(style.fill),
    opacity: String(Math.max(doc.textAlpha, 0.35)),
    fontFamily: style.fontFamily.map((name) => (name.includes(' ') ? `"${name}"` : name)).join(),
    fontSize: `${style.fontSize * scale}px`,
    WebkitTextStroke: `${outline}px ${hex(style.outline)}`,
  };
});

/** As high as its lines. */
function grow(): void {
  const el = field.value;
  if (!el) return;
  el.style.height = '0';
  el.style.height = `${el.scrollHeight}px`;
}

onMounted(async () => {
  await nextTick();
  grow();
  field.value?.focus();
  field.value?.select();
});
</script>

<template>
  <textarea
    ref="field"
    v-model="text"
    class="text-editor"
    rows="1"
    :style="look"
    :placeholder="t('game.textEditor.placeholder')"
    :aria-label="t('game.textEditor.label')"
    data-testid="drawing-text-editor"
    @input="grow"
    @keydown="onKey"
    @keyup.stop
    @pointerdown.stop
    @blur="finish(text)"
  ></textarea>
</template>

<style scoped>
.text-editor {
  position: absolute;
  z-index: 24;
  padding: 0;
  border: 1px dashed var(--dui-accent);
  border-radius: var(--dui-radius-sm);
  background: transparent;
  line-height: 1.2;
  text-align: center;
  resize: none;
  overflow: hidden;
  paint-order: stroke fill;
}

.text-editor:focus-visible {
  outline: none;
  box-shadow: none;
}

.text-editor::placeholder {
  color: inherit;
  opacity: 0.55;
}
</style>
