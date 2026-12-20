<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';
import DuiMenuList from './DuiMenuList.vue';
import { closeMenu, menuState, type MenuItem } from './menu';

function select(item: MenuItem): void {
  closeMenu();
  item.onSelect?.();
}

function onOutside(ev: PointerEvent): void {
  if (!(ev.target as HTMLElement).closest?.('.dui-menu')) closeMenu({ restoreFocus: false });
}
function onBlurWindow(): void {
  closeMenu({ restoreFocus: false });
}

watch(
  () => menuState.open,
  (open) => {
    if (open) {
      document.addEventListener('pointerdown', onOutside, true);
      window.addEventListener('blur', onBlurWindow);
      window.addEventListener('resize', onBlurWindow);
    } else {
      document.removeEventListener('pointerdown', onOutside, true);
      window.removeEventListener('blur', onBlurWindow);
      window.removeEventListener('resize', onBlurWindow);
    }
  },
);
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onOutside, true);
  window.removeEventListener('blur', onBlurWindow);
  window.removeEventListener('resize', onBlurWindow);
});
</script>

<template>
  <DuiMenuList
    v-if="menuState.open"
    :key="`${menuState.anchor.x}:${menuState.anchor.y}`"
    :entries="menuState.entries"
    :anchor="menuState.anchor"
    :placement="menuState.placement"
    :depth="0"
    @select="select"
    @close="closeMenu()"
  />
</template>
