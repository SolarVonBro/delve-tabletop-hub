<script setup lang="ts">
withDefaults(defineProps<{ size?: number; label?: string }>(), { size: 18, label: undefined });
</script>

<template>
  <svg
    class="dui-spinner"
    viewBox="0 0 24 24"
    :width="`${size / 16}rem`"
    :height="`${size / 16}rem`"
    :role="label ? 'status' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
  >
    <circle
      cx="12"
      cy="12"
      r="9"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      opacity="0.22"
    />
    <path
      d="M21 12a9 9 0 0 0-9-9"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
    />
  </svg>
</template>

<style scoped>
.dui-spinner {
  flex: none;
  animation: dui-spin 0.8s linear infinite;
}

@keyframes dui-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .dui-spinner {
    animation-duration: 2.4s;
  }
}
</style>
