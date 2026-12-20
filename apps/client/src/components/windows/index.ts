import type { SceneObjectRef } from '@delve/engine';
import type { DelveI18n, WindowManager } from '@delve/ui';
import type { SceneEditorContext } from './editorContext';
import SceneConfigWindow from './SceneConfigWindow.vue';
import TokenConfigWindow from './TokenConfigWindow.vue';
import WallConfigWindow from './WallConfigWindow.vue';
import LightConfigWindow from './LightConfigWindow.vue';
import SoundConfigWindow from './SoundConfigWindow.vue';
import RegionConfigWindow from './RegionConfigWindow.vue';
import TileConfigWindow from './TileConfigWindow.vue';
import NoteConfigWindow from './NoteConfigWindow.vue';
import DrawingConfigWindow from './DrawingConfigWindow.vue';

export type { SceneEditorContext } from './editorContext';
export {
  SceneConfigWindow,
  TokenConfigWindow,
  WallConfigWindow,
  LightConfigWindow,
  SoundConfigWindow,
  RegionConfigWindow,
  TileConfigWindow,
  NoteConfigWindow,
  DrawingConfigWindow,
};

export function openSceneConfigWindow(
  windows: WindowManager,
  editor: SceneEditorContext,
  i18n: Pick<DelveI18n, 't'>,
): void {
  const scene = editor.getCurrentScene();
  if (!scene) return;
  windows.open({
    id: `cfg:scene:${scene.id}`,
    memoryKey: 'cfg:scene',
    title: i18n.t('game.windows.scene.title', { name: scene.name }),
    icon: 'map',
    width: 620,
    height: 540,
    minWidth: 480,
    minHeight: 400,
    component: SceneConfigWindow,
    props: { editor },
  });
}

export function openObjectConfigWindow(
  windows: WindowManager,
  editor: SceneEditorContext,
  ref: SceneObjectRef,
  i18n: Pick<DelveI18n, 't'>,
): void {
  const id = `cfg:${ref.kind}:${ref.id}`;
  const props = { editor, objectId: ref.id };

  switch (ref.kind) {
    case 'token': {
      const tok = editor.engine.tokens.getToken(ref.id);
      windows.open({
        id,
        memoryKey: 'cfg:token',
        title: i18n.t('game.windows.token.title', { name: tok?.name ?? ref.id }),
        icon: 'users',
        width: 580,
        height: 520,
        minWidth: 460,
        minHeight: 380,
        component: TokenConfigWindow,
        props,
      });
      break;
    }
    case 'wall':
      windows.open({
        id,
        memoryKey: 'cfg:wall',
        title: i18n.t('game.windows.wall.title'),
        icon: 'brick-wall',
        width: 500,
        height: 460,
        minWidth: 400,
        minHeight: 360,
        component: WallConfigWindow,
        props,
      });
      break;
    case 'light':
      windows.open({
        id,
        memoryKey: 'cfg:light',
        title: i18n.t('game.windows.light.title'),
        icon: 'lightbulb',
        width: 540,
        height: 500,
        minWidth: 440,
        minHeight: 380,
        component: LightConfigWindow,
        props,
      });
      break;
    case 'sound':
      windows.open({
        id,
        memoryKey: 'cfg:sound',
        title: i18n.t('game.windows.sound.title'),
        icon: 'volume-2',
        width: 480,
        height: 480,
        minWidth: 380,
        minHeight: 360,
        component: SoundConfigWindow,
        props,
      });
      break;
    case 'region': {
      const reg = editor.engine.getRegions().find((r) => r.id === ref.id);
      windows.open({
        id,
        memoryKey: 'cfg:region',
        title: i18n.t('game.windows.region.title', { name: reg?.name ?? ref.id }),
        icon: 'shapes',
        width: 560,
        height: 500,
        minWidth: 440,
        minHeight: 380,
        component: RegionConfigWindow,
        props,
      });
      break;
    }
    case 'tile':
      windows.open({
        id,
        memoryKey: 'cfg:tile',
        title: i18n.t('game.windows.tile.title'),
        icon: 'layers',
        width: 520,
        height: 480,
        minWidth: 420,
        minHeight: 360,
        component: TileConfigWindow,
        props,
      });
      break;
    case 'note':
      windows.open({
        id,
        memoryKey: 'cfg:note',
        title: i18n.t('game.windows.note.title'),
        icon: 'map-pin',
        width: 480,
        height: 460,
        minWidth: 380,
        minHeight: 340,
        component: NoteConfigWindow,
        props,
      });
      break;
    case 'drawing':
      windows.open({
        id,
        memoryKey: 'cfg:drawing',
        title: i18n.t('game.windows.drawing.title'),
        icon: 'pencil',
        width: 520,
        height: 520,
        minWidth: 420,
        minHeight: 380,
        component: DrawingConfigWindow,
        props,
      });
      break;
  }
}
