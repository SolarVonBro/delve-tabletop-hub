<script setup lang="ts">
import DuiConfirmHost from './DuiConfirmHost.vue';
import DuiMenuHost from './DuiMenuHost.vue';
import DuiToastHost from './DuiToastHost.vue';
import DuiTooltipHost from './DuiTooltipHost.vue';
</script>

<template>
  <!-- Mount once at the root of a screen: shared tooltip, menus, notifications and confirmations. -->
  <DuiMenuHost />
  <DuiToastHost />
  <DuiConfirmHost />
  <DuiTooltipHost />
</template>
