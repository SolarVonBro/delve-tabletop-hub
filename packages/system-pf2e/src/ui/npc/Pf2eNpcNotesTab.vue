<script setup lang="ts">
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { useI18n } from '@delve/ui';
import type { NpcSystemData } from '../../schemas/index.js';
import Pf2ePublicationCard from '../Pf2ePublicationCard.vue';
import Pf2eRichField from '../Pf2eRichField.vue';

/** Notes and where the creature was published (`npc/tabs/notes.hbs` of `foundryvtt/pf2e`). */
defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  details: NpcSystemData['details'];
}>();
const emit = defineEmits<{ 'patch-details': [patch: Record<string, unknown>] }>();
const { t } = useI18n();
</script>

<template>
  <div class="pf2e-scroll">
    <div class="pf2e-card" data-testid="pf2e-npc-public-notes">
      <div class="pf2e-card-head">{{ t('pf2e.npc.publicNotes') }}</div>
      <Pf2eRichField
        :ctx="ctx"
        :text="details.publicNotes"
        :label="t('pf2e.npc.publicNotes')"
        name="npc-public"
        @save="emit('patch-details', { publicNotes: $event })"
      />
    </div>

    <div v-if="ctx.isGm" class="pf2e-card" data-testid="pf2e-npc-gm-notes">
      <div class="pf2e-card-head">{{ t('pf2e.npc.privateNotes') }}</div>
      <Pf2eRichField
        :ctx="ctx"
        :text="actor.gmNotes"
        :label="t('pf2e.npc.privateNotes')"
        name="npc-gm"
        @save="ctx.updateDocument({ gmNotes: $event })"
      />
    </div>

    <Pf2ePublicationCard
      v-if="ctx.editable || details.publication.title"
      :publication="details.publication"
      :editable="ctx.editable"
      test-id="pf2e-npc-publication"
      @change="emit('patch-details', { publication: $event })"
    />
  </div>
</template>
