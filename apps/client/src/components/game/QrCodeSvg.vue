<script setup lang="ts">
import { computed } from 'vue';
import { encodeQrMatrix, qrMatrixToSvgPath } from '../../utils/qrCode';

const props = withDefaults(
  defineProps<{
    value: string;
    size?: number;
    label?: string;
  }>(),
  { size: 164, label: undefined },
);

const encoded = computed(() => {
  if (!props.value) return null;
  try {
    const qr = encodeQrMatrix(props.value);
    return {
      viewBox: `-4 -4 ${qr.size + 8} ${qr.size + 8}`,
      path: qrMatrixToSvgPath(qr),
    };
  } catch {
    return null;
  }
});
</script>

<template>
  <svg
    v-if="encoded"
    class="qr-svg"
    :width="size"
    :height="size"
    :viewBox="encoded.viewBox"
    role="img"
    :aria-label="label"
    shape-rendering="crispEdges"
  >
    <rect x="-4" y="-4" width="100%" height="100%" fill="#ffffff" />
    <path :d="encoded.path" fill="#1c1c1e" />
  </svg>
</template>

<style scoped>
.qr-svg {
  display: block;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border);
  background: #ffffff;
}
</style>
