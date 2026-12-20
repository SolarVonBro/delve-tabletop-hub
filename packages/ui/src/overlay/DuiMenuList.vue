<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import DuiIcon from '../icons/DuiIcon.vue';
import DuiKbd from '../components/DuiKbd.vue';
import { isMenuItem, type MenuEntry, type MenuItem } from './menu';
import { computePosition, viewportRect, type Placement, type Rect } from './position';

const props = defineProps<{
  entries: MenuEntry[];
  anchor: Rect;
  placement: Placement;
  depth: number;
}>();
const emit = defineEmits<{ select: [item: MenuItem]; close: [all: boolean] }>();

const el = ref<HTMLElement | null>(null);
const pos = ref({ x: -9999, y: -9999 });
const submenu = ref<{ index: number; anchor: Rect } | null>(null);

onMounted(async () => {
  await nextTick();
  const node = el.value;
  if (!node) return;
  const p = computePosition(
    props.anchor,
    { width: node.offsetWidth, height: node.offsetHeight },
    props.placement,
    viewportRect(),
    props.depth ? -4 : 2,
  );
  pos.value = { x: p.x, y: p.y };
  node.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])')?.focus();
});

function items(): HTMLElement[] {
  return [
    ...(el.value?.querySelectorAll<HTMLElement>(
      ':scope > [role^="menuitem"]:not([aria-disabled="true"])',
    ) ?? []),
  ];
}

function openSub(index: number, target: HTMLElement): void {
  const r = target.getBoundingClientRect();
  submenu.value = { index, anchor: { x: r.left, y: r.top, width: r.width, height: r.height } };
}

function activate(entry: MenuEntry, index: number, ev: Event): void {
  if (!isMenuItem(entry) || entry.disabled) return;
  if (entry.children?.length) openSub(index, ev.currentTarget as HTMLElement);
  else emit('select', entry);
}

function onKey(ev: KeyboardEvent): void {
  const list = items();
  const i = list.indexOf(document.activeElement as HTMLElement);
  switch (ev.key) {
    case 'ArrowDown':
      ev.preventDefault();
      list[(i + 1) % list.length]?.focus();
      break;
    case 'ArrowUp':
      ev.preventDefault();
      list[(i - 1 + list.length) % list.length]?.focus();
      break;
    case 'Home':
      ev.preventDefault();
      list[0]?.focus();
      break;
    case 'End':
      ev.preventDefault();
      list[list.length - 1]?.focus();
      break;
    case 'ArrowRight': {
      const target = document.activeElement as HTMLElement;
      const index = Number(target?.dataset.index);
      const entry = props.entries[index];
      if (entry && isMenuItem(entry) && entry.children?.length) {
        ev.preventDefault();
        openSub(index, target);
      }
      break;
    }
    case 'ArrowLeft':
      if (props.depth > 0) {
        ev.preventDefault();
        ev.stopPropagation();
        emit('close', false);
      }
      break;
    case 'Escape':
      ev.preventDefault();
      ev.stopPropagation();
      emit('close', props.depth === 0);
      break;
    case 'Tab':
      ev.preventDefault();
      emit('close', true);
      break;
  }
}

function closeSub(all: boolean): void {
  const index = submenu.value?.index;
  submenu.value = null;
  if (all) emit('close', true);
  else nextTick(() => el.value?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus());
}
</script>

<template>
  <div
    ref="el"
    class="dui-menu"
    role="menu"
    :style="{ transform: `translate(${pos.x}px, ${pos.y}px)` }"
    @keydown="onKey"
    @contextmenu.prevent
  >
    <template v-for="(entry, i) in entries" :key="i">
      <div v-if="'separator' in entry" class="separator" role="separator" />
      <div v-else-if="'heading' in entry" class="heading" role="presentation">
        {{ entry.heading }}
      </div>
      <button
        v-else
        type="button"
        class="item"
        :class="{ danger: entry.danger, open: submenu?.index === i }"
        :role="entry.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'"
        :aria-checked="entry.checked"
        :aria-disabled="entry.disabled || undefined"
        :aria-haspopup="entry.children?.length ? 'menu' : undefined"
        :aria-expanded="entry.children?.length ? submenu?.index === i : undefined"
        :data-index="i"
        tabindex="-1"
        @click="activate(entry, i, $event)"
        @pointerenter="
          entry.children?.length && !entry.disabled
            ? openSub(i, $event.currentTarget as HTMLElement)
            : (submenu = null)
        "
      >
        <span class="lead">
          <DuiIcon v-if="entry.checked" name="check" :size="16" />
          <DuiIcon v-else-if="entry.icon" :name="entry.icon" :size="16" />
        </span>
        <span class="label">{{ entry.label }}</span>
        <DuiKbd v-if="entry.kbd" :combo="entry.kbd" class="kbd" />
        <DuiIcon v-if="entry.children?.length" name="chevron-right" :size="14" class="sub" />
      </button>
    </template>
  </div>
  <DuiMenuList
    v-if="submenu"
    :entries="(entries[submenu.index] as MenuItem).children ?? []"
    :anchor="submenu.anchor"
    placement="right-start"
    :depth="depth + 1"
    @select="emit('select', $event)"
    @close="closeSub"
  />
</template>

<style scoped>
.dui-menu {
  position: fixed;
  left: 0;
  top: 0;
  z-index: var(--dui-z-popover);
  display: flex;
  flex-direction: column;
  min-width: 12rem;
  max-width: 22rem;
  max-height: calc(100vh - 16px);
  overflow: auto;
  padding: var(--dui-space-1);
  background: var(--dui-overlay);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-lg);
  box-shadow: var(--dui-shadow-2);
}
.item {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  min-height: var(--dui-control-md);
  padding: 0 var(--dui-space-2);
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text);
  text-align: left;
  cursor: pointer;
}
.item:hover,
.item:focus-visible,
.item.open {
  background: var(--dui-hover);
  box-shadow: none;
}
.item[aria-disabled='true'] {
  opacity: 0.45;
  cursor: not-allowed;
}
.item.danger {
  color: var(--dui-danger);
}
.lead {
  display: inline-grid;
  place-items: center;
  width: 1rem;
  flex: none;
  color: var(--dui-text-secondary);
}
.danger .lead {
  color: inherit;
}
.label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kbd {
  margin-left: var(--dui-space-4);
}
.sub {
  color: var(--dui-text-muted);
}
.separator {
  height: 1px;
  margin: var(--dui-space-1) var(--dui-space-1);
  background: var(--dui-divider);
}
.heading {
  padding: var(--dui-space-2) var(--dui-space-2) var(--dui-space-1);
  font-size: var(--dui-text-xs);
  font-weight: var(--dui-weight-semibold);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--dui-text-muted);
}
</style>
