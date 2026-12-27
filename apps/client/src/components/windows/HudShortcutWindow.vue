<script setup lang="ts">
import { ref } from 'vue';
import type { TokenHudDrawerItem } from '@delve/sdk';
import { DuiButton, DuiEnrichedText, DuiIcon, DuiTextField, useI18n, useWindows } from '@delve/ui';
import type { HudShortcutSource } from '../../state/hudShortcuts';

/** Shortcut popup: the card's description, "send to chat", own image and name (`popup/shortcut.ts`). */
const props = defineProps<{
  windowId: string;
  source: HudShortcutSource;
  item: TokenHudDrawerItem | null;
  img: string | null;
  isGm: boolean;
  tokenId: string;
  viewerIsOwner?: boolean;
  pickImage?: (onPick: (src: string) => void) => void;
  onChat?: () => void;
  onSave?: (custom: HudShortcutSource['custom']) => void;
}>();

const { t } = useI18n();
const windows = useWindows();
const editing = ref(props.item === null);
const name = ref(props.source.custom?.name ?? '');
const image = ref(props.source.custom?.img ?? '');

function save(): void {
  const custom = { name: name.value.trim() || undefined, img: image.value || undefined };
  props.onSave?.(custom.name || custom.img ? custom : undefined);
  void windows.close(props.windowId);
}
</script>

<template>
  <div class="hud-shortcut" data-testid="hud-shortcut-window">
    <header>
      <img v-if="image || img" :src="image || img || ''" alt="" />
      <div class="names">
        <strong>{{ item?.label ?? source.name }}</strong>
        <span v-if="item?.subtitle">{{ item.subtitle }}</span>
      </div>
      <DuiButton v-if="onChat" size="sm" variant="ghost" @click="onChat">
        <DuiIcon name="message-square" :size="14" />
        {{ t('game.hudShortcuts.toChat') }}
      </DuiButton>
      <DuiButton
        v-if="onSave"
        size="sm"
        variant="ghost"
        :aria-expanded="editing"
        data-testid="hud-shortcut-edit"
        @click="editing = !editing"
      >
        <DuiIcon name="settings" :size="14" />
        {{ t('game.hudShortcuts.customize') }}
      </DuiButton>
    </header>

    <form v-if="onSave && editing" @submit.prevent="save">
      <label>
        <span>{{ t('game.hudShortcuts.customName') }}</span>
        <DuiTextField v-model="name" :placeholder="item?.label ?? source.name" />
      </label>
      <div class="row">
        <span>{{ t('game.hudShortcuts.customImage') }}</span>
        <DuiButton v-if="pickImage" size="sm" @click="pickImage((src) => (image = src))">
          {{ t('game.hudShortcuts.browse') }}
        </DuiButton>
        <DuiButton v-if="image" size="sm" variant="ghost" @click="image = ''">
          {{ t('game.hudShortcuts.resetImage') }}
        </DuiButton>
      </div>
      <DuiButton type="submit" variant="primary" data-testid="hud-shortcut-save">
        {{ t('game.hudShortcuts.save') }}
      </DuiButton>
    </form>

    <div v-if="item?.traits?.length" class="traits">
      <span v-for="trait in item.traitLabels ?? item.traits" :key="trait">{{ trait }}</span>
    </div>
    <DuiEnrichedText
      v-if="item?.description"
      :content="item.description"
      :is-gm="isGm"
      :viewer-is-owner="viewerIsOwner === true"
      :origin="{ tokenId, itemId: item.itemId }"
      knows-dc
    />
    <p v-else-if="item" class="empty">{{ t('game.hudShortcuts.noDescription') }}</p>
  </div>
</template>

<style scoped>
.hud-shortcut {
  padding: var(--dui-space-3);
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
}

header,
.row {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
}

header img {
  width: 40px;
  height: 40px;
  border-radius: 4px;
  object-fit: cover;
}

.names {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.names span,
.empty {
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
}

form,
label {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1);
}

form {
  gap: var(--dui-space-2);
  padding: var(--dui-space-2);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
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
</style>
