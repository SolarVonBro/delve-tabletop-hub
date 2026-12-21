<script setup lang="ts">
import type { Component } from 'vue';
import type { SystemToolContext } from '@delve/sdk';

defineProps<{
  toolComponent: Component;
  ctx: SystemToolContext;
  windowId: string;
}>();
</script>

<template>
  <div class="sys-win-host">
    <component :is="toolComponent" :ctx="ctx" />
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
