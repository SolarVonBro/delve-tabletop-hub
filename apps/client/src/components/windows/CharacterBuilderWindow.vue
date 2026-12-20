<script setup lang="ts">
import type { Component } from 'vue';
import type { CharacterBuilderContext } from '@delve/sdk';

defineProps<{
  builderComponent: Component;
  ctx: CharacterBuilderContext;
  windowId: string;
}>();
</script>

<template>
  <div class="sys-win-host">
    <component :is="builderComponent" :ctx="ctx" />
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
