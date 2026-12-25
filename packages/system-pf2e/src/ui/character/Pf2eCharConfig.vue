<script setup lang="ts">
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiDialog, DuiSwitch, useI18n } from '@delve/ui';

/** Settings of one character (`config.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  open: boolean;
}>();
const emit = defineEmits<{ 'update:open': [open: boolean] }>();
const { t } = useI18n();

function setFlag(key: string, value: unknown): void {
  const flags = props.ctx.getRawDocument()?.flags ?? {};
  props.ctx.updateDocument({ flags: { ...flags, pf2e: { ...flags.pf2e, [key]: value } } });
}
</script>

<template>
  <DuiDialog
    :open="open"
    size="sm"
    :title="t('pf2e.head.configureTitle', { name: actor.name })"
    @update:open="emit('update:open', $event)"
  >
    <DuiSwitch
      :model-value="actor.flags.pf2e?.showBasicUnarmed !== false"
      :label="t('pf2e.head.showUnarmed')"
      :description="t('pf2e.head.showUnarmedHint')"
      data-testid="pf2e-show-unarmed"
      @update:model-value="setFlag('showBasicUnarmed', $event)"
    />
  </DuiDialog>
</template>
