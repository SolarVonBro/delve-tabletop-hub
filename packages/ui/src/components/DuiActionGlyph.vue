<script setup lang="ts">
import { computed } from 'vue';

/** What an action costs, as the Pathfinder action font draws it (`getActionGlyph` of `foundryvtt/pf2e`). */
const props = defineProps<{ cost: string | number | null | undefined }>();

type Glyph = '1' | '2' | '3' | 'F' | 'R' | '–' | '/' | ',';

const GLYPHS: Readonly<Record<string, readonly Glyph[]>> = {
  '0': ['F'],
  free: ['F'],
  f: ['F'],
  '1': ['1'],
  '2': ['2'],
  '3': ['3'],
  '1a': ['1'],
  '2a': ['2'],
  '3a': ['3'],
  '1 or 2': ['1', '/', '2'],
  '1 to 3': ['1', '–', '3'],
  '2 or 3': ['2', '/', '3'],
  '2 to 3': ['2', '–', '3'],
  '2 rounds': ['3', ',', '3'],
  reaction: ['R'],
  r: ['R'],
};

/** Anything longer than a turn has no glyph. */
const glyphs = computed(
  () =>
    GLYPHS[
      String(props.cost ?? '')
        .trim()
        .toLowerCase()
    ] ?? [],
);
</script>

<template>
  <span v-if="glyphs.length > 0" class="act-glyph" aria-hidden="true">
    <template v-for="(glyph, index) in glyphs" :key="index">
      <svg v-if="glyph === '1'" viewBox="0 0 12 12" width="11" height="11">
        <polygon points="6,1 11,6 6,11 1,6" fill="currentColor" />
      </svg>
      <svg v-else-if="glyph === '2'" viewBox="0 0 20 12" width="18" height="11">
        <polygon points="5,1 9.5,6 5,11 0.5,6" fill="currentColor" />
        <polygon points="14,1 18.5,6 14,11 9.5,6" fill="currentColor" />
      </svg>
      <svg v-else-if="glyph === '3'" viewBox="0 0 28 12" width="24" height="11">
        <polygon points="4.5,1 8.5,6 4.5,11 0.5,6" fill="currentColor" />
        <polygon points="13.5,1 17.5,6 13.5,11 9.5,6" fill="currentColor" />
        <polygon points="22.5,1 26.5,6 22.5,11 18.5,6" fill="currentColor" />
      </svg>
      <svg v-else-if="glyph === 'F'" viewBox="0 0 12 12" width="11" height="11">
        <polygon
          points="6,1.5 10.5,6 6,10.5 1.5,6"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
        />
      </svg>
      <svg v-else-if="glyph === 'R'" viewBox="0 0 14 14" width="12" height="12">
        <path
          d="M9.5 3.5A4.2 4.2 0 1 0 11 7h-2l2.5-3.5z"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linejoin="round"
        />
      </svg>
      <span v-else>{{ glyph }}</span>
    </template>
  </span>
</template>

<style scoped>
.act-glyph {
  display: inline-flex;
  flex: none;
  align-items: center;
  vertical-align: middle;
  gap: 2px;
  color: var(--dui-accent);
}
</style>
