<script setup lang="ts">
import type { DrawingStyle } from '@delve/engine';
import { DuiButton, useI18n } from '@delve/ui';
import DrawingStyleFields from './DrawingStyleFields.vue';
import type { SceneEditorContext } from './editorContext';

/** Foundry "Default Drawing Config": how the next drawings of this person will look. */
export interface DrawingDefaultsHost {
  readonly look: DrawingStyle;
  change(patch: Partial<DrawingStyle>): void;
  reset(): void;
  pickAsset?: SceneEditorContext['pickAsset'];
}

defineProps<{ host: DrawingDefaultsHost; windowId: string }>();

const { t } = useI18n();
</script>

<template>
  <div class="cfg-win" data-testid="drawing-defaults">
    <p class="cfg-note">{{ t('game.windows.drawing.defaultsHint') }}</p>
    <DrawingStyleFields
      :look="host.look"
      :label="t('game.windows.drawing.defaultsTitle')"
      :pick-asset="host.pickAsset"
      @patch="host.change($event)"
    />
    <div class="cfg-footer">
      <DuiButton variant="secondary" size="sm" icon="undo-2" @click="host.reset()">
        {{ t('settings.common.reset') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
