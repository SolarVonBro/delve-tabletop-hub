<script setup lang="ts">
import { computed } from 'vue';
import type { CombatantDocument, CombatantPatch } from '@delve/shared';
import { DuiFilePicker, DuiNumberField, DuiSwitch, DuiTextField, useI18n } from '@delve/ui';

/** Foundry `CombatantConfig`: an empty name or picture is the one of the token. */
const props = defineProps<{
  windowId: string;
  getCombatant: () => CombatantDocument | null;
  update: (patch: CombatantPatch) => void;
  pickImage: (onPick: (src: string) => void) => void;
}>();

const { t } = useI18n();
const combatant = computed(() => props.getCombatant());

const setName = (name: string): void =>
  props.update(name.trim() ? { name: name.trim(), ownName: true } : { ownName: false });
const setImage = (img: string): void =>
  props.update(img.trim() ? { img: img.trim(), ownImg: true } : { ownImg: false });
</script>

<template>
  <div v-if="combatant" class="cfg-win" data-testid="combatant-config">
    <DuiTextField
      :model-value="combatant.ownName ? combatant.name : ''"
      :label="t('docs.combat.config.name')"
      :placeholder="combatant.name"
      size="sm"
      @update:model-value="setName"
    />
    <DuiFilePicker
      :model-value="combatant.ownImg ? combatant.img : ''"
      :label="t('docs.combat.config.img')"
      :placeholder="combatant.img"
      accept="image/*"
      @update:model-value="setImage"
      @browse="pickImage(setImage)"
    />
    <DuiNumberField
      :model-value="combatant.initiative"
      :label="t('docs.combat.initiative')"
      :hint="t('docs.combat.config.initiativeHint')"
      nullable
      size="sm"
      @update:model-value="update({ initiative: $event })"
    />
    <DuiSwitch
      :model-value="combatant.hidden"
      :label="t('docs.combat.hiddenTag')"
      :description="t('docs.combat.config.hiddenHint')"
      @update:model-value="update({ hidden: $event })"
    />
    <DuiSwitch
      :model-value="combatant.defeated"
      :label="t('docs.combat.defeatedTag')"
      :description="t('docs.combat.config.defeatedHint')"
      @update:model-value="update({ defeated: $event })"
    />
  </div>
  <p v-else class="cfg-win">{{ t('docs.combat.config.gone') }}</p>
</template>

<style scoped src="./configWindow.css"></style>
