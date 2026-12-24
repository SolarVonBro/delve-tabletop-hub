<script setup lang="ts">
import { computed } from 'vue';
import type { DamageFormulaPart } from '@delve/shared';
import { DuiIcon } from '@delve/ui';
import { damageLook, type DamageKinds } from '../../state/damageKinds';

/** A damage formula by types, each in its colour and with its icon. */
const props = defineProps<{ parts: readonly DamageFormulaPart[]; kinds: DamageKinds }>();

/** `1d8 + 1d6[precision]`: the tag becomes an icon behind the term it belongs to. */
const pieces = (formula: string): { text: string; category?: string }[] =>
  formula
    .split(/((?:\([^()]*\)|[^\s()]+)\[(?:precision|splash)\])/)
    .filter(Boolean)
    .map((text) => {
      const [, term, category] = /^(.*)\[(precision|splash)\]$/.exec(text) ?? [];
      return term && category ? { text: term, category } : { text };
    });

const shown = computed(() =>
  props.parts.map((part) => ({
    // Bleed is never anything but persistent
    ...damageLook(props.kinds, part.type, part.persistent && part.type !== 'bleed' ? 'persistent' : null),
    pieces: pieces(part.formula).map((piece) => ({
      ...piece,
      look: piece.category ? damageLook(props.kinds, null, piece.category) : null,
    })),
  })),
);
</script>

<template>
  <span class="damage-formula">
    <template v-for="(part, index) in shown" :key="index">
      <span v-if="index > 0">+</span>
      <span class="part" :style="{ color: part.color }" :title="part.title || undefined">
        <template v-for="(piece, at) in part.pieces" :key="at">
          <span v-if="piece.look" class="special" :title="piece.look.title">
            {{ piece.text }}
            <DuiIcon v-for="icon in piece.look.icons" :key="icon" :name="icon" :size="11" />
          </span>
          <span v-else class="plain">{{ piece.text }}</span>
        </template>
        <DuiIcon v-for="icon in part.icons" :key="icon" :name="icon" :size="12" />
      </span>
    </template>
  </span>
</template>

<style scoped>
.damage-formula {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 5px;
  font-variant-numeric: tabular-nums;
}

.part,
.special {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.special {
  padding: 0 3px;
  border: 1px dotted currentcolor;
  border-radius: var(--dui-radius-sm);
}

.plain {
  white-space: pre-wrap;
}
</style>
