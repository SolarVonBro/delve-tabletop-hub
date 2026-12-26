<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { hasPlayerOwner, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiDialog, DuiSelect, useI18n } from '@delve/ui';
import { lootableChoice } from '../../creation/loot.js';
import { rec } from '../../hud/shared.js';

/** Settings of one creature: its side and whether its body can be searched (`NPCConfig` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  open: boolean;
}>();
const emit = defineEmits<{ 'update:open': [open: boolean] }>();
const { t } = useI18n();

type Side = 'default' | 'opposition' | 'party' | 'neutral';
type Lootable = 'default' | 'lootable' | 'notLootable';
const side = ref<Side>('default');
const lootable = ref<Lootable>('default');
watch(
  () => props.open,
  (open) => {
    const own = open ? props.ctx.getRawDocument() : null;
    if (!own) return;
    const { alliance } = rec(own.system.details);
    side.value =
      alliance === undefined ? 'default' : alliance === null ? 'neutral' : (alliance as Side);
    const choice = lootableChoice(own);
    lootable.value = choice === null ? 'default' : choice ? 'lootable' : 'notLootable';
  },
  { immediate: true },
);

const sides = computed(() => {
  const usual = hasPlayerOwner(props.actor, props.ctx.getWorldUsers()) ? 'party' : 'opposition';
  return [
    {
      value: 'default' as const,
      label: t('pf2e.npc.config.byDefault', { value: t(`pf2e.npc.config.${usual}`) }),
    },
    ...(['opposition', 'party', 'neutral'] as const).map((value) => ({
      value,
      label: t(`pf2e.npc.config.${value}`),
    })),
  ];
});
const lootables = computed(() => {
  const usual = props.ctx.getSystemSetting?.('lootableNPCs') === false ? 'notLootable' : 'lootable';
  return [
    {
      value: 'default' as const,
      label: t('pf2e.npc.config.byDefault', { value: t(`pf2e.npc.config.${usual}`) }),
    },
    ...(['lootable', 'notLootable'] as const).map((value) => ({
      value,
      label: t(`pf2e.npc.config.${value}`),
    })),
  ];
});

/** What is as usual is not stored. */
function save(): void {
  const own = props.ctx.getRawDocument();
  emit('update:open', false);
  if (!own) return;
  const { derived: _derived, ...system } = own.system;
  const { alliance: _alliance, ...details } = rec(system.details);
  const { lootable: _lootable, ...flags } = rec(own.flags.pf2e);
  const chosen = side.value === 'neutral' ? null : side.value;
  props.ctx.updateDocument({
    system: {
      ...system,
      details: chosen === 'default' ? details : { ...details, alliance: chosen },
    },
    flags: {
      ...own.flags,
      pf2e:
        lootable.value === 'default'
          ? flags
          : { ...flags, lootable: lootable.value === 'lootable' },
    },
  });
}
</script>

<template>
  <DuiDialog
    :open="open"
    size="sm"
    :title="t('pf2e.head.configureTitle', { name: actor.name })"
    @update:open="emit('update:open', $event)"
  >
    <form id="pf2e-npc-config-form" class="form" @submit.prevent="save">
      <DuiSelect
        v-model="side"
        :options="sides"
        :label="t('pf2e.npc.config.alliance')"
        :hint="t('pf2e.npc.config.allianceHint')"
        data-testid="pf2e-npc-alliance"
      />
      <DuiSelect
        v-model="lootable"
        :options="lootables"
        :label="t('pf2e.npc.config.loot')"
        :hint="t('pf2e.npc.config.lootHint')"
        data-testid="pf2e-npc-lootable"
      />
    </form>
    <template #footer>
      <DuiButton variant="ghost" @click="emit('update:open', false)">
        {{ t('pf2e.common.cancel') }}
      </DuiButton>
      <DuiButton
        variant="primary"
        type="submit"
        form="pf2e-npc-config-form"
        data-testid="pf2e-npc-config-save"
      >
        {{ t('pf2e.common.save') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.form {
  display: grid;
  gap: 14px;
}
</style>
