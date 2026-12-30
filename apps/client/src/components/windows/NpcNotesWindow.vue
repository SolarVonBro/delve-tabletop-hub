<script setup lang="ts">
import { computed } from 'vue';
import type { TokenHudNpcExtras } from '@delve/sdk';
import { DuiEnrichedText, useI18n } from '@delve/ui';

/** NPC notes popup of the HUD (`pf2e-hud` `NpcNotesHudPopup`). */
const props = defineProps<{
  windowId: string;
  notes: NonNullable<TokenHudNpcExtras['notes']>;
  /** Fresh notes of the same token, so a refreshed document updates the open popup. */
  getNotes?: () => NonNullable<TokenHudNpcExtras['notes']>;
  isGm: boolean;
  viewerIsOwner?: boolean;
  tokenId?: string;
  sceneId?: string;
}>();

const shown = computed(() => props.getNotes?.() ?? props.notes);
const { t } = useI18n();
</script>

<template>
  <div class="npc-notes" data-testid="npc-notes">
    <div v-if="shown.traits.length > 0" class="traits">
      <span v-for="trait in shown.traits" :key="trait">{{ trait }}</span>
    </div>
    <p v-if="shown.blurb" class="blurb">{{ shown.blurb }}</p>
    <template v-if="shown.publicNotes">
      <h3>{{ t('game.hud.publicNotes') }}</h3>
      <DuiEnrichedText
        :content="shown.publicNotes"
        :is-gm="isGm"
        :viewer-is-owner="viewerIsOwner === true"
        :origin="{ ...(tokenId ? { tokenId } : {}), ...(sceneId ? { sceneId } : {}) }"
      />
    </template>
    <template v-if="shown.privateNotes">
      <h3>{{ t('game.hud.privateNotes') }}</h3>
      <DuiEnrichedText
        :content="shown.privateNotes"
        :is-gm="isGm"
        :viewer-is-owner="viewerIsOwner === true"
        :origin="{ ...(tokenId ? { tokenId } : {}), ...(sceneId ? { sceneId } : {}) }"
      />
    </template>
  </div>
</template>

<style scoped>
.npc-notes {
  padding: var(--dui-space-3);
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
  font-family: var(--dui-font-text);
}

.traits {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.traits span {
  padding: 1px 7px;
  border: 1px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-sm);
  font-size: var(--dui-text-xs);
}

.blurb {
  margin: 0;
  color: var(--dui-text-muted);
  font-style: italic;
}

h3 {
  margin: 0;
  font-family: var(--dui-font-heading);
  color: var(--dui-accent);
}
</style>
