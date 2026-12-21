<script setup lang="ts">
import type { Component } from 'vue';
import GameSidebar, { type GameSidebarTabId } from './GameSidebar.vue';

const SidebarComponent: Component = GameSidebar;

defineProps<{
  tabId: GameSidebarTabId;
  getSidebarProps: () => Record<string, unknown>;
  handlers: Record<string, (...args: never[]) => void>;
}>();
</script>

<template>
  <div class="sidebar-popout-host">
    <component
      :is="SidebarComponent"
      popout-mode
      :collapsed="false"
      :active-tab="tabId"
      v-bind="getSidebarProps()"
      v-on="handlers"
    />
  </div>
</template>

<style scoped>
.sidebar-popout-host {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}
</style>
