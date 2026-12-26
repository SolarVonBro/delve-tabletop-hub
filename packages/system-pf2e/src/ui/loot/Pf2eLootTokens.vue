<script setup lang="ts">
import { ref, watch } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiCheckbox, DuiDialog, pushToast, useI18n } from '@delve/ui';

/** Everything the chosen tokens carry goes into the chest (`loot-npcs-popup` of `foundryvtt/pf2e`). */
const props = defineProps<{ ctx: SheetContext<ActorDocument>; open: boolean; name: string }>();
const emit = defineEmits<{ 'update:open': [open: boolean] }>();
const { t } = useI18n();

const tokens = ref<{ id: string; name: string; img: string; checked: boolean }[]>([]);
watch(
  () => props.open,
  (open) => {
    if (!open) return;
    tokens.value = (props.ctx.getSelectedTokens?.() ?? [])
      .map(({ id, name, img, isPlayerOwned }) => ({ id, name, img, checked: !isPlayerOwned }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  { immediate: true },
);

async function submit(): Promise<void> {
  const ids = tokens.value.filter((it) => it.checked).map((it) => it.id);
  emit('update:open', false);
  const count = (await props.ctx.lootTokens?.(ids)) ?? 0;
  pushToast(
    count > 0
      ? { tone: 'success', title: t('pf2e.loot.looted', { count, name: props.name }) }
      : { tone: 'info', title: t('pf2e.loot.nothingOnTokens') },
  );
}
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('pf2e.loot.lootTokensTitle')"
    size="sm"
    @update:open="emit('update:open', $event)"
  >
    <form id="pf2e-loot-tokens-form" @submit.prevent="submit">
      <fieldset>
        <legend>{{ t('pf2e.loot.chooseTokens') }}</legend>
        <div v-for="token in tokens" :key="token.id" class="token">
          <img v-if="token.img" :src="token.img" alt="" />
          <DuiCheckbox v-model="token.checked" :label="token.name" data-testid="pf2e-loot-token" />
        </div>
      </fieldset>
    </form>
    <template #footer>
      <DuiButton variant="ghost" @click="emit('update:open', false)">
        {{ t('pf2e.common.cancel') }}
      </DuiButton>
      <DuiButton
        variant="primary"
        type="submit"
        form="pf2e-loot-tokens-form"
        :disabled="!tokens.some((it) => it.checked)"
        data-testid="pf2e-loot-tokens-apply"
      >
        {{ t('pf2e.loot.collect') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
fieldset {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
}

legend {
  padding: 0 5px;
  color: var(--dui-text-secondary);
}

.token {
  display: flex;
  align-items: center;
  gap: 8px;
}

img {
  width: 28px;
  height: 28px;
  border-radius: var(--dui-radius-sm);
  object-fit: contain;
}
</style>
