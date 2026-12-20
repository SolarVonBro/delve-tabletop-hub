<script setup lang="ts">
withDefaults(defineProps<{ size?: number; label?: string }>(), { size: 32, label: undefined });
</script>

<template>
  <!-- Delve mark: the brass d20 of the app icon with the D in its centre. -->
  <svg
    class="dui-logo"
    viewBox="0 0 48 48"
    :width="`${size / 16}rem`"
    :height="`${size / 16}rem`"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linejoin="round"
    stroke-linecap="round"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
  >
    <path d="M24 4 41.3 14v20L24 44 6.7 34V14z" />
    <path d="M24 13 34 31H14z" />
    <path
      d="M24 4v9M6.7 14 24 13l17.3 1M6.7 14 14 31M41.3 14 34 31M6.7 34 14 31M41.3 34 34 31M24 44 14 31M24 44l10-13"
      opacity="0.55"
    />
    <circle cx="24" cy="25" r="5.2" />
    <path d="M22.1 22.3h1.6a2.7 2.7 0 0 1 0 5.4h-1.6z" stroke-width="1.4" />
  </svg>
</template>

<style scoped>
.dui-logo {
  flex: none;
  color: var(--dui-accent);
}
</style>
