import type { SceneObjectRef } from '@delve/engine';
import type { MacroController, MacroDocument, OwnershipConfig, UserDocument } from '@delve/shared';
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
import OwnershipWindow from './OwnershipWindow.vue';
import JournalWindow, { type JournalWindowHostApi } from './JournalWindow.vue';
import CompendiumBrowserWindow, {
  type CompendiumBrowserHostApi,
} from './CompendiumBrowserWindow.vue';
import MacroEditorWindow from './MacroEditorWindow.vue';

export type { SceneEditorContext } from './editorContext';
export type { JournalWindowHostApi } from './JournalWindow.vue';
export type { CompendiumBrowserHostApi } from './CompendiumBrowserWindow.vue';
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
  OwnershipWindow,
  JournalWindow,
  CompendiumBrowserWindow,
  MacroEditorWindow,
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

export function openOwnershipWindow(
  windows: WindowManager,
  params: {
    documentKey: string;
    documentName: string;
    ownership: OwnershipConfig;
    users: readonly UserDocument[];
    onSave: (next: OwnershipConfig) => void;
  },
  i18n: Pick<DelveI18n, 't'>,
): void {
  windows.open({
    id: `ownership:${params.documentKey}`,
    memoryKey: 'doc:ownership',
    title: i18n.t('docs.ownership.title', { name: params.documentName }),
    icon: 'key-round',
    width: 460,
    height: 420,
    minWidth: 360,
    minHeight: 300,
    component: OwnershipWindow,
    props: {
      documentName: params.documentName,
      ownership: params.ownership,
      users: params.users,
      onSave: params.onSave,
    },
  });
}

export function openJournalWindow(
  windows: WindowManager,
  host: JournalWindowHostApi,
  entryId: string,
  entryName: string,
  i18n: Pick<DelveI18n, 't'>,
  options: { initialPageId?: string | null; readOnly?: boolean; handout?: boolean } = {},
): void {
  windows.open({
    id: options.handout ? `handout:${entryId}` : `journal:${entryId}`,
    memoryKey: 'doc:journal',
    title: options.handout
      ? i18n.t('docs.journal.handoutTitle', { name: entryName })
      : i18n.t('docs.journal.windowTitle', { name: entryName }),
    icon: 'book-open',
    width: 820,
    height: 600,
    minWidth: 580,
    minHeight: 420,
    heavy: true,
    component: JournalWindow,
    props: {
      host,
      entryId,
      initialPageId: options.initialPageId ?? null,
      readOnly: options.readOnly ?? false,
    },
  });
}

export function openCompendiumBrowserWindow(
  windows: WindowManager,
  host: CompendiumBrowserHostApi,
  i18n: Pick<DelveI18n, 't'>,
  options: { packId?: string | null; packLabel?: string } = {},
): void {
  windows.open({
    id: options.packId ? `compendium:${options.packId}` : 'compendium:browser',
    memoryKey: 'doc:compendium',
    title: i18n.t('docs.compendium.windowTitle', {
      name: options.packLabel ?? i18n.t('docs.compendium.allPacks'),
    }),
    icon: 'library',
    width: 760,
    height: 560,
    minWidth: 540,
    minHeight: 400,
    component: CompendiumBrowserWindow,
    props: {
      host,
      initialPackId: options.packId ?? null,
    },
  });
}

export function openMacroEditorWindow(
  windows: WindowManager,
  params: {
    macroCtrl: MacroController;
    macroId: string | null;
    macroName?: string;
    onSaved: (doc: MacroDocument) => void;
    onExecute: (macroId: string) => void;
    onBindHotbar: (doc: MacroDocument) => void;
  },
  i18n: Pick<DelveI18n, 't'>,
): void {
  windows.open({
    id: params.macroId ? `macro:${params.macroId}` : 'macro:new',
    memoryKey: 'doc:macro',
    title: params.macroId
      ? i18n.t('docs.macros.windowTitle', { name: params.macroName ?? params.macroId })
      : i18n.t('docs.macros.newTitle'),
    icon: 'terminal',
    width: 520,
    height: 440,
    minWidth: 400,
    minHeight: 340,
    component: MacroEditorWindow,
    props: {
      macroCtrl: params.macroCtrl,
      macroId: params.macroId,
      onSaved: params.onSaved,
      onExecute: params.onExecute,
      onBindHotbar: params.onBindHotbar,
    },
  });
}
