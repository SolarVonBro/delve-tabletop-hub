<script setup lang="ts">
import { SHARED_PACKAGE_VERSION } from '@delve/shared';
</script>

<template>
  <main class="shell">
    <h1>Delve Tabletop Hub</h1>
    <p class="subtitle">Ядро v{{ SHARED_PACKAGE_VERSION }} готово к запуску.</p>
  </main>
</template>

<style scoped>
.shell {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  gap: 0.75rem;
}

h1 {
  margin: 0;
  color: var(--delve-accent);
  font-weight: 600;
  letter-spacing: 0.02em;
}

.subtitle {
  margin: 0;
  color: var(--delve-text-muted);
}
</style>
