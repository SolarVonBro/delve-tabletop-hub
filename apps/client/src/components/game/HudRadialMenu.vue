<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue';
import type { HudRadialOption, HudRadialSection, HudShortcutRun } from '../../state/hudShortcuts';

/** Menu of a shortcut or hotbar slot: attack penalties, damage, variants (`pf2e-hud` `radialMenu`). */
const emit = defineEmits<{ run: [run: HudShortcutRun] }>();

const sections = ref<readonly HudRadialSection[] | null>(null);
const el = ref<HTMLElement | null>(null);
const style = ref<Record<string, string>>({});

function onOutside(ev: PointerEvent): void {
  if (!el.value?.contains(ev.target as Node)) close();
}
function onKey(ev: KeyboardEvent): void {
  if (ev.key !== 'Escape') return;
  ev.preventDefault();
  ev.stopPropagation();
  close();
}
function close(): void {
  sections.value = null;
  window.removeEventListener('pointerdown', onOutside, true);
  window.removeEventListener('keydown', onKey, true);
}
onBeforeUnmount(close);

async function open(anchorEl: Element | null, next: readonly HudRadialSection[]): Promise<void> {
  close();
  style.value = { visibility: 'hidden' };
  sections.value = next;
  window.addEventListener('pointerdown', onOutside, true);
  window.addEventListener('keydown', onKey, true);
  await nextTick();
  const anchor = anchorEl?.getBoundingClientRect();
  if (!el.value || !anchor) return;
  // Its bottom edge covers the slot, so the pointer is inside at once and leaving it closes the menu
  const box = el.value.getBoundingClientRect();
  const left = anchor.left + anchor.width / 2 - box.width / 2;
  style.value = {
    left: `${Math.max(4, Math.min(window.innerWidth - box.width - 4, left))}px`,
    top: `${Math.max(4, anchor.bottom - box.height)}px`,
  };
}

function pick(option: HudRadialOption): void {
  close();
  if (!option.selected) emit('run', option.run);
}

defineExpose({ open, close });
</script>

<template>
  <Teleport to="body">
    <div
      v-if="sections"
      ref="el"
      class="hud-radial"
      role="menu"
      :style="style"
      data-testid="shortcut-radial"
      @contextmenu.prevent.stop
      @mouseleave="close"
    >
      <div v-for="(section, i) in sections" :key="i" class="rad-section" role="group">
        <div v-if="section.title" class="rad-title">{{ section.title }}</div>
        <button
          v-for="option in section.options"
          :key="option.id"
          type="button"
          role="menuitem"
          class="rad-option"
          :class="{ selected: option.selected }"
          @click="pick(option)"
        >
          {{ option.label }}
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.hud-radial {
  position: fixed;
  z-index: var(--dui-z-popover);
  display: flex;
  align-items: flex-end;
  gap: 4px;
  max-width: calc(100vw - 8px);
  padding: 4px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  box-shadow: var(--dui-shadow-2);
}

.rad-section {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 92px;
}

.rad-title {
  padding: 2px 6px;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
  text-align: center;
}

.rad-option {
  padding: 5px 10px;
  border: 1px solid var(--dui-border);
  border-radius: 4px;
  background: transparent;
  color: var(--dui-text);
  font-size: var(--dui-text-sm);
  white-space: nowrap;
  cursor: pointer;
}

.rad-option:hover,
.rad-option:focus-visible {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.rad-option.selected {
  border-color: var(--dui-border-brass-strong);
  background: var(--dui-accent-soft);
  cursor: default;
}
</style>
