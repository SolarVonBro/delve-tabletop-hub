<script setup lang="ts">
import { ref, watch } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiCheckbox, DuiDialog, pushToast, useI18n } from '@delve/ui';
import { coinsOf, systemWithCoins } from '../../hud/coins.js';
import { addCoins, formatCoins, shareCoins } from '../../inventory/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { shareTakers } from './lootSheet.js';

/** Divides the coins of a chest between the characters (`DistributeCoinsDialog` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  open: boolean;
  locale: Pf2eLocale;
  /** Optional explicit recipient list (e.g. Party sheet passes its character members). */
  recipients?: readonly ActorDocument[];
}>();
const emit = defineEmits<{ 'update:open': [open: boolean] }>();
const { t } = useI18n();

const takers = ref<{ id: string; name: string; checked: boolean }[]>([]);
const exchanges = ref(false);
watch(
  () => props.open,
  (open) => {
    if (!open) return;
    const here = new Set(
      props.ctx.getWorldUsers().flatMap((it) => (it.active && it.characterId) || []),
    );
    const list = props.recipients && props.recipients.length > 0 ? props.recipients : shareTakers(props.ctx);
    const anyOnline = list.some((it) => here.has(it.id));
    takers.value = list.map(({ id, name }) => ({
      id,
      name,
      checked: anyOnline ? here.has(id) : true,
    }));
    exchanges.value = false;
  },
  { immediate: true },
);

function submit(): void {
  const { ctx } = props;
  const chosen = new Set(takers.value.filter((it) => it.checked).map((it) => it.id));
  const actors = ctx.getWorldActors().filter((it) => chosen.has(it.id));
  const own = ctx.getRawDocument();
  if (!own || !ctx.updateWorldActor || actors.length === 0) return;
  emit('update:open', false);
  const parts = shareCoins(coinsOf(own), actors.length, { exchanges: exchanges.value });
  if (!parts) {
    pushToast({ tone: 'warning', title: t('pf2e.loot.nothingToShare') });
    return;
  }
  ctx.updateDocument({ system: systemWithCoins(own, parts.left) });
  for (const taker of actors) {
    const coins = addCoins(coinsOf(taker), parts.share);
    ctx.updateWorldActor(taker.id, { system: systemWithCoins(taker, coins) });
  }
  const names = new Intl.ListFormat(props.locale, { style: 'long', type: 'conjunction' });
  ctx.postChatCard({
    title: t('pf2e.loot.share'),
    content: t(actors.length > 1 ? 'pf2e.loot.sharedEach' : 'pf2e.loot.shared', {
      share: formatCoins(parts.share, props.locale),
      container: own.name,
      names: names.format(actors.map((it) => it.name)),
    }),
    speakerAlias: own.name,
  });
}
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('pf2e.loot.share')"
    size="sm"
    @update:open="emit('update:open', $event)"
  >
    <form id="pf2e-share-form" class="form" @submit.prevent="submit">
      <fieldset>
        <legend>{{ t('pf2e.loot.takers') }}</legend>
        <DuiCheckbox
          v-for="taker in takers"
          :key="taker.id"
          v-model="taker.checked"
          :label="taker.name"
          data-testid="pf2e-share-taker"
        />
      </fieldset>
      <DuiCheckbox
        v-model="exchanges"
        :label="t('pf2e.loot.allowExchange')"
        data-testid="pf2e-share-exchange"
      />
    </form>
    <template #footer>
      <DuiButton variant="ghost" @click="emit('update:open', false)">
        {{ t('pf2e.common.cancel') }}
      </DuiButton>
      <DuiButton
        variant="primary"
        type="submit"
        form="pf2e-share-form"
        icon="coins"
        :disabled="!takers.some((it) => it.checked)"
        data-testid="pf2e-share-apply"
      >
        {{ t('pf2e.loot.share') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.form,
fieldset {
  display: grid;
  gap: 8px;
}

.form {
  gap: 14px;
}

fieldset {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
}

legend {
  padding: 0 5px;
  color: var(--dui-text-secondary);
}
</style>
