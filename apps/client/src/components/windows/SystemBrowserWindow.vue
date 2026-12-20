<script setup lang="ts">
import type { Component } from 'vue';
import type { CompendiumBrowserContext } from '@delve/sdk';

defineProps<{
  browserComponent: Component;
  ctx: CompendiumBrowserContext;
  windowId: string;
}>();
</script>

<template>
  <div class="sys-win-host">
    <component :is="browserComponent" :ctx="ctx" />
  </div>
</template>

<style scoped>
.sys-win-host {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
}
</style>
