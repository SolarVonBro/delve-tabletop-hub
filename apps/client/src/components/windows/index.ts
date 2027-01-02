import type { Component } from 'vue';
import type { SceneObjectRef } from '@delve/engine';
import type {
  ActorDocument,
  CombatantDocument,
  CombatantPatch,
  ItemDocument,
  MacroController,
  MacroDocument,
  OwnershipConfig,
  PrototypeTokenOverrides,
  UserDocument,
} from '@delve/shared';
import type {
  CharacterBuilderContext,
  CharacterBuilderRegistration,
  CompendiumBrowserContext,
  ExtensionRegistry,
  SheetContext,
  SystemCompendiumBrowserRegistration,
  SystemToolContext,
  SystemToolRegistration,
  TokenHudNpcExtras,
} from '@delve/sdk';
import type { DelveI18n, WindowManager } from '@delve/ui';
import type { SceneEditorContext } from './editorContext';
import SceneConfigWindow from './SceneConfigWindow.vue';
import TokenConfigWindow from './TokenConfigWindow.vue';
import WallConfigWindow from './WallConfigWindow.vue';
import LightConfigWindow from './LightConfigWindow.vue';
import SoundConfigWindow from './SoundConfigWindow.vue';
import RegionConfigWindow from './RegionConfigWindow.vue';
import RegionListWindow from './RegionListWindow.vue';
import RegionPaletteWindow, { type RegionPaletteHost } from './RegionPaletteWindow.vue';
import TileConfigWindow from './TileConfigWindow.vue';
import NoteConfigWindow from './NoteConfigWindow.vue';
import DrawingConfigWindow from './DrawingConfigWindow.vue';
import DrawingDefaultsWindow, { type DrawingDefaultsHost } from './DrawingDefaultsWindow.vue';
import WorldClockWindow, { type WorldClockHost } from './WorldClockWindow.vue';
import WorldClockSettingsWindow, {
  type WorldClockSettingsHost,
} from './WorldClockSettingsWindow.vue';
import OwnershipWindow from './OwnershipWindow.vue';
import HealthStatusWindow from './HealthStatusWindow.vue';
import PrototypeOverridesWindow from './PrototypeOverridesWindow.vue';
import AvatarEditorWindow from './AvatarEditorWindow.vue';
import CombatantConfigWindow from './CombatantConfigWindow.vue';
import CombatTrackerConfigWindow, {
  type CombatTrackerConfigHost,
} from './CombatTrackerConfigWindow.vue';
import NpcNotesWindow from './NpcNotesWindow.vue';
import ImageWindow from './ImageWindow.vue';
import TradeRequestWindow from './TradeRequestWindow.vue';
import TradeWindow, { type TradeWindowHost } from './TradeWindow.vue';
import type { TradeRequest } from '../../state/trading';
import HudShortcutWindow from './HudShortcutWindow.vue';
import type { HudShortcutSource, HudShortcutView } from '../../state/hudShortcuts';
import type { HealthStatusData } from '../../state/healthStatus';
import type { AvatarData } from '../../state/avatar';
import JournalWindow, { type JournalWindowHostApi } from './JournalWindow.vue';
import CompendiumBrowserWindow, {
  type CompendiumBrowserHostApi,
} from './CompendiumBrowserWindow.vue';
import MacroEditorWindow from './MacroEditorWindow.vue';
import DocumentSheetWindow from './DocumentSheetWindow.vue';
import SystemBrowserWindow from './SystemBrowserWindow.vue';
import CharacterBuilderWindow from './CharacterBuilderWindow.vue';
import SystemToolWindow from './SystemToolWindow.vue';
import FileBrowserWindow, {
  type FileBrowserHostApi,
  type TileBrowserApi,
} from './FileBrowserWindow.vue';
import SceneFromImageWindow, {
  type SceneFromImageHostApi,
  type SceneFromImageRequest,
} from './SceneFromImageWindow.vue';
import type { AcceptedMedia, LibraryFile } from '../../state/assetLibrary';

export type { SceneEditorContext } from './editorContext';
export type { FileBrowserHostApi, SceneFromImageHostApi, SceneFromImageRequest };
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
  DocumentSheetWindow,
  SystemBrowserWindow,
  CharacterBuilderWindow,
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
    width: 780,
    height: 580,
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
  /** The object has just been placed: a sound that gets no file goes away with its window. */
  isNew = false,
): void {
  const id = `cfg:${ref.kind}:${ref.id}`;
  const props = { editor, objectId: ref.id };
  const walls = ref.kind === 'wall' ? editor.engine.getSelectedObjects() : [];
  if (walls.length > 1 && walls.some((wall) => wall.id === ref.id)) {
    windows.open({
      id: `cfg:walls:${walls.map((wall) => wall.id).join()}`,
      memoryKey: 'cfg:wall',
      title: i18n.t('game.windows.wall.titleSeveral'),
      icon: 'brick-wall',
      width: 500,
      height: 580,
      minWidth: 400,
      minHeight: 360,
      component: WallConfigWindow,
      props: { ...props, objectIds: walls.map((wall) => wall.id) },
    });
    return;
  }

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
        height: 580,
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
        height: 600,
        minWidth: 400,
        minHeight: 360,
        component: SoundConfigWindow,
        props,
        beforeClose: () => {
          const sound = editor.engine.getSounds().find((it) => it.id === ref.id);
          if (isNew && sound?.path === '') editor.discardNew('sound', ref.id);
          return true;
        },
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
        width: 500,
        height: 470,
        minWidth: 400,
        minHeight: 360,
        component: TileConfigWindow,
        props,
        beforeClose: () => {
          const tile = editor.engine.getTiles().find((it) => it.id === ref.id);
          if (isNew && tile?.texture.src === '') editor.discardNew('tile', ref.id);
          return true;
        },
      });
      break;
    case 'note':
      windows.open({
        id,
        memoryKey: 'cfg:note',
        title: i18n.t('game.windows.note.title'),
        icon: 'map-pin',
        width: 500,
        height: 600,
        minWidth: 420,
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
        width: 500,
        height: 470,
        minWidth: 400,
        minHeight: 360,
        component: DrawingConfigWindow,
        props,
      });
      break;
  }
}

export function openDrawingDefaultsWindow(
  windows: WindowManager,
  host: DrawingDefaultsHost,
  i18n: Pick<DelveI18n, 't'>,
): void {
  windows.open({
    id: 'cfg:drawing-defaults',
    title: i18n.t('game.windows.drawing.defaultsTitle'),
    icon: 'pencil',
    width: 460,
    height: 440,
    minWidth: 380,
    minHeight: 320,
    component: DrawingDefaultsWindow,
    props: { host },
  });
}

export function openRegionListWindow(
  windows: WindowManager,
  editor: SceneEditorContext,
  i18n: Pick<DelveI18n, 't'>,
): void {
  const tools = editor.regions;
  if (!tools) return;
  windows.open({
    id: 'region-list',
    title: i18n.t('game.regions.list.title'),
    icon: 'list',
    width: 440,
    height: 520,
    minWidth: 360,
    minHeight: 320,
    component: RegionListWindow,
    props: { editor, tools },
  });
}

export function openRegionPaletteWindow(
  windows: WindowManager,
  editor: SceneEditorContext,
  host: RegionPaletteHost,
  i18n: Pick<DelveI18n, 't'>,
): void {
  windows.open({
    id: 'region-palette',
    title: i18n.t('game.regions.palette.title'),
    icon: 'palette',
    width: 420,
    height: 470,
    minWidth: 360,
    minHeight: 320,
    component: RegionPaletteWindow,
    props: { editor, host },
  });
}

export const WORLD_CLOCK_WINDOW = 'world-clock';

export function openWorldClockWindow(
  windows: WindowManager,
  host: WorldClockHost,
  i18n: Pick<DelveI18n, 't'>,
): void {
  windows.open({
    id: WORLD_CLOCK_WINDOW,
    title: i18n.t('game.clock.title'),
    icon: 'clock',
    width: 400,
    height: host.isGm ? 296 : 130,
    minWidth: 320,
    minHeight: 120,
    component: WorldClockWindow,
    props: { host },
  });
}

export function openWorldClockSettingsWindow(
  windows: WindowManager,
  host: WorldClockSettingsHost,
  i18n: Pick<DelveI18n, 't'>,
): void {
  windows.open({
    id: 'cfg:world-clock',
    title: i18n.t('game.clock.settingsTitle'),
    icon: 'clock',
    width: 460,
    height: 500,
    minWidth: 360,
    minHeight: 320,
    component: WorldClockSettingsWindow,
    props: { host },
  });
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

export function openHealthStatusWindow(
  windows: WindowManager,
  params: { data: HealthStatusData; onSave: (next: HealthStatusData) => void },
  i18n: Pick<DelveI18n, 't'>,
): void {
  windows.open({
    id: 'cfg:health-status',
    title: i18n.t('game.healthStatus.title'),
    icon: 'heart-pulse',
    width: 400,
    height: 480,
    minWidth: 320,
    minHeight: 320,
    component: HealthStatusWindow,
    props: params,
  });
}

export function openPrototypeOverridesWindow(
  windows: WindowManager,
  params: {
    data: PrototypeTokenOverrides;
    actorTypes: ReadonlyArray<{ type: string; label: string }>;
    pickAsset?: SceneEditorContext['pickAsset'];
    onSave: (next: PrototypeTokenOverrides) => void;
  },
  i18n: Pick<DelveI18n, 't'>,
): void {
  windows.open({
    id: 'cfg:prototype-overrides',
    title: i18n.t('game.protoOverrides.title'),
    icon: 'user',
    width: 560,
    height: 560,
    minWidth: 440,
    minHeight: 360,
    component: PrototypeOverridesWindow,
    props: params,
  });
}

export function openCombatantConfigWindow(
  windows: WindowManager,
  params: {
    id: string;
    title: string;
    getCombatant: () => CombatantDocument | null;
    update: (patch: CombatantPatch) => void;
    pickImage: (onPick: (src: string) => void) => void;
  },
): void {
  const { id, title, ...props } = params;
  windows.open({
    id: `combatant:${id}`,
    memoryKey: 'doc:combatant',
    title,
    icon: 'swords',
    width: 400,
    height: 390,
    minWidth: 320,
    minHeight: 300,
    component: CombatantConfigWindow,
    props,
  });
}

export function openCombatTrackerConfigWindow(
  windows: WindowManager,
  host: CombatTrackerConfigHost,
  i18n: Pick<DelveI18n, 't'>,
): void {
  windows.open({
    id: 'cfg:combat-tracker',
    title: i18n.t('docs.combat.settings'),
    icon: 'swords',
    width: 520,
    height: 600,
    minWidth: 380,
    minHeight: 320,
    component: CombatTrackerConfigWindow,
    props: { host },
  });
}

export function openNpcNotesWindow(
  windows: WindowManager,
  params: {
    tokenId: string;
    name: string;
    notes: NonNullable<TokenHudNpcExtras['notes']>;
    isGm: boolean;
  },
): void {
  windows.open({
    id: `npc-notes:${params.tokenId}`,
    memoryKey: 'doc:npc-notes',
    title: params.name,
    icon: 'file-text',
    width: 420,
    height: 380,
    minWidth: 300,
    minHeight: 200,
    component: NpcNotesWindow,
    props: { notes: params.notes, isGm: params.isGm },
  });
}

/** `ImagePopout` of Foundry: a picture in its own window, which the GM can show to the players. */
export const tradeWindowId = (tradeId: string): string => `trade:${tradeId}`;
export const tradeRequestWindowId = ({ tradeId }: TradeRequest): string =>
  `trade-request:${tradeId}`;

export function openTradeWindow(
  windows: WindowManager,
  host: TradeWindowHost,
  i18n: Pick<DelveI18n, 't'>,
): void {
  const trade = host.trading.trade.value;
  if (!trade) return;
  windows.open({
    id: tradeWindowId(trade.id),
    memoryKey: 'trade',
    title: i18n.t('game.trade.title', { trader: trade.trader.name }),
    icon: 'arrow-left-right',
    width: 854,
    height: 520,
    minWidth: 640,
    minHeight: 400,
    component: TradeWindow,
    props: { host },
    // Whoever closes the window leaves the trade
    beforeClose: () => {
      host.trading.leave();
      return true;
    },
  });
}

export function openTradeRequestWindow(
  windows: WindowManager,
  params: {
    request: TradeRequest;
    locale: () => 'ru' | 'en';
    onAnswer: (accepted: boolean) => void;
  },
  i18n: Pick<DelveI18n, 't'>,
): void {
  const { trader, gift } = params.request;
  windows.open({
    id: tradeRequestWindowId(params.request),
    memoryKey: 'trade-request',
    title: gift ? i18n.t('game.trade.ask.giftTitle') : i18n.t('game.trade.ask.title', { trader }),
    icon: gift ? 'gift' : 'arrow-left-right',
    width: 440,
    height: 210,
    minWidth: 320,
    minHeight: 180,
    component: TradeRequestWindow,
    props: params,
    beforeClose: () => {
      params.onAnswer(false);
      return true;
    },
  });
}

export function openImageWindow(
  windows: WindowManager,
  params: { src: string; title: string; onShare?: () => void },
): void {
  windows.open({
    id: `image:${params.title}:${params.src.slice(-80)}`,
    memoryKey: 'doc:image',
    title: params.title,
    icon: 'image',
    width: 480,
    height: 560,
    minWidth: 240,
    minHeight: 240,
    component: ImageWindow,
    props: params,
  });
}

export function openHudShortcutWindow(
  windows: WindowManager,
  params: {
    key: string;
    view: Pick<HudShortcutView, 'source' | 'item' | 'img' | 'title'>;
    isGm: boolean;
    /** The creature whose card it is: links in the text count with its numbers. */
    tokenId: string;
    pickImage?: (onPick: (src: string) => void) => void;
    onChat?: () => void;
    /** Own name and image of the shortcut; without it the window only shows the card. */
    onSave?: (custom: HudShortcutSource['custom']) => void;
  },
): void {
  const { key, view, ...rest } = params;
  windows.open({
    id: `hud-shortcut:${key}`,
    memoryKey: 'doc:hud-shortcut',
    title: view.title,
    icon: 'sparkles',
    width: 440,
    height: 380,
    minWidth: 320,
    minHeight: 200,
    component: HudShortcutWindow,
    props: { source: view.source, item: view.item, img: view.img, ...rest },
  });
}

export function openAvatarEditorWindow(
  windows: WindowManager,
  params: {
    actor: ActorDocument;
    resolveSrc: (src: string) => string;
    pickImage?: (onPick: (src: string) => void) => void;
    onSave: (avatar: AvatarData | null) => void;
  },
  i18n: Pick<DelveI18n, 't'>,
): void {
  windows.open({
    id: `avatar:${params.actor.id}`,
    memoryKey: 'doc:avatar',
    title: i18n.t('game.avatarEditor.title', { name: params.actor.name }),
    icon: 'image',
    width: 560,
    height: 540,
    minWidth: 520,
    minHeight: 500,
    component: AvatarEditorWindow,
    props: params,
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

export function openDocumentSheetWindow(
  windows: WindowManager,
  params: {
    ctx: SheetContext<ActorDocument | ItemDocument>;
    registry: ExtensionRegistry;
    documentId: string;
    documentName: string;
    documentType: 'Actor' | 'Item';
    subtype?: string;
  },
  i18n: Pick<DelveI18n, 't'>,
): void {
  const reg = params.registry.resolveSheet(params.documentType, params.subtype);
  const isActor = params.documentType === 'Actor';
  windows.open({
    id: `sheet:${params.documentType}:${params.documentId}`,
    memoryKey: isActor ? `sheet:actor:${params.subtype ?? 'default'}` : 'sheet:item',
    title: i18n.t('sheets.title', { name: params.documentName }),
    icon: isActor ? 'user' : 'backpack',
    width: reg?.defaultWidth ?? (isActor ? 820 : 580),
    height: reg?.defaultHeight ?? (isActor ? 660 : 520),
    minWidth: reg?.minWidth ?? (isActor ? 560 : 420),
    minHeight: reg?.minHeight ?? (isActor ? 440 : 360),
    heavy: isActor,
    component: DocumentSheetWindow,
    props: {
      ctx: params.ctx,
      registry: params.registry,
    },
  });
}

/** Window over a part of an actor; the click that opened it closes it, unless the panel stays open. */
export function toggleActorPanelWindow(
  windows: WindowManager,
  params: {
    ctx: SheetContext<ActorDocument | ItemDocument>;
    registry: ExtensionRegistry;
    actor: ActorDocument;
    panelId: string;
    arg: string;
  },
): void {
  const { tokenId } = params.ctx as { tokenId?: string };
  const owner = tokenId ? `token:${tokenId}` : params.actor.id;
  const panel = params.registry.getActorPanel(params.panelId);
  const id = [`panel:${params.panelId}:${owner}`, ...(panel?.single ? [] : [params.arg])].join(':');
  if (windows.stack.get(id) && !panel?.staysOpen) {
    windows.close(id);
    return;
  }
  const title = panel?.title(params.actor, params.arg, params.ctx.locale.value);
  if (!panel || !title) return;
  windows.open({
    id,
    memoryKey: `panel:${params.panelId}`,
    title,
    icon: panel.icon ?? 'swords',
    width: panel.defaultWidth ?? 520,
    ...(panel.defaultHeight
      ? { height: panel.defaultHeight, minWidth: 380, minHeight: 280 }
      : { height: 180, minHeight: 100, autoHeight: true }),
    component: DocumentSheetWindow,
    props: {
      ctx: params.ctx,
      registry: params.registry,
      panel: { component: panel.component, arg: params.arg },
    },
  });
}

export function openPrototypeTokenWindow(
  windows: WindowManager,
  editor: SceneEditorContext,
  params: {
    actorId: string;
    actorName: string;
    getPrototypeActor: () => ActorDocument | null;
    storedPrototype?: ActorDocument['prototypeToken'];
    onUpdatePrototype: (patch: Partial<ActorDocument['prototypeToken']>) => void;
  },
  i18n: Pick<DelveI18n, 't'>,
): void {
  windows.open({
    id: `proto:${params.actorId}`,
    memoryKey: 'cfg:prototype-token',
    title: i18n.t('sheets.prototypeTokenTitle', { name: params.actorName }),
    icon: 'user',
    width: 600,
    height: 540,
    minWidth: 460,
    minHeight: 400,
    component: TokenConfigWindow,
    props: {
      editor,
      objectId: `proto:${params.actorId}`,
      prototypeMode: true,
      getPrototypeActor: params.getPrototypeActor,
      storedPrototype: params.storedPrototype,
      onUpdatePrototype: params.onUpdatePrototype,
    },
  });
}

export function openSystemCompendiumBrowserWindow(
  windows: WindowManager,
  reg: SystemCompendiumBrowserRegistration,
  ctx: CompendiumBrowserContext,
  i18n: Pick<DelveI18n, 't'>,
): void {
  const titleName = ctx.locale.value === 'en' && reg.labelEn ? reg.labelEn : reg.label;
  windows.open({
    id: `sys-compendium:${reg.id}`,
    memoryKey: 'sys:compendium',
    title: i18n.t('sheets.systemBrowserTitle', { name: titleName }),
    icon: 'library',
    width: reg.defaultWidth ?? 860,
    height: reg.defaultHeight ?? 620,
    minWidth: 620,
    minHeight: 440,
    heavy: true,
    component: SystemBrowserWindow,
    props: {
      browserComponent: reg.component as Component,
      ctx,
    },
  });
}

export function openCharacterBuilderWindow(
  windows: WindowManager,
  reg: CharacterBuilderRegistration,
  ctx: CharacterBuilderContext,
  i18n: Pick<DelveI18n, 't'>,
): void {
  const titleName = ctx.locale.value === 'en' && reg.labelEn ? reg.labelEn : reg.label;
  windows.open({
    id: ctx.existingActor ? `builder:${ctx.existingActor.id}` : `builder:${reg.id}`,
    memoryKey: 'sys:builder',
    title: titleName || i18n.t('sheets.builderWindowTitle'),
    icon: 'wand-sparkles',
    width: reg.defaultWidth ?? 820,
    height: reg.defaultHeight ?? 640,
    minWidth: 600,
    minHeight: 460,
    heavy: true,
    component: CharacterBuilderWindow,
    props: {
      builderComponent: reg.component as Component,
      ctx,
    },
  });
}

export function openSystemToolWindow(
  windows: WindowManager,
  reg: SystemToolRegistration,
  ctx: SystemToolContext,
): void {
  const titleName = ctx.locale.value === 'en' && reg.labelEn ? reg.labelEn : reg.label;
  windows.open({
    id: `sys-tool:${reg.id}`,
    memoryKey: `sys-tool:${reg.id}`,
    title: titleName,
    icon: reg.icon || 'wrench',
    width: reg.defaultWidth ?? 860,
    height: reg.defaultHeight ?? 620,
    minWidth: reg.minWidth ?? 600,
    minHeight: reg.minHeight ?? 440,
    heavy: true,
    component: SystemToolWindow,
    props: {
      toolComponent: reg.component as Component,
      ctx,
    },
  });
}

/** World file library; in pick mode it calls `onPick` with an `asset:<hash>` reference. */
export function openFileBrowserWindow(
  windows: WindowManager,
  host: FileBrowserHostApi,
  i18n: Pick<DelveI18n, 't'>,
  options: {
    accept?: AcceptedMedia;
    onPick?: (ref: string, file: LibraryFile) => void;
    tiles?: TileBrowserApi;
  } = {},
): void {
  const mode = options.tiles ? 'tiles' : options.onPick ? 'picker' : 'browser';
  const titles = { tiles: 'files.tilesTitle', picker: 'files.pickerTitle', browser: 'files.title' };
  windows.open({
    id: `files:${mode}`,
    // Beside the tile browser the map has to be seen
    memoryKey: mode === 'tiles' ? 'files:tiles' : 'files:browser',
    title: i18n.t(titles[mode]),
    icon: 'folder-open',
    width: mode === 'tiles' ? 600 : 820,
    height: mode === 'tiles' ? 480 : 560,
    minWidth: 560,
    minHeight: 380,
    component: FileBrowserWindow,
    props: {
      host,
      accept: options.accept ?? 'all',
      onPick: options.onPick ?? null,
      tiles: options.tiles ?? null,
    },
  });
}

export function openSceneFromImageWindow(
  windows: WindowManager,
  host: SceneFromImageHostApi,
  i18n: Pick<DelveI18n, 't'>,
  file: LibraryFile,
): void {
  windows.open({
    id: `files:scene:${file.hash.slice(0, 16)}`,
    memoryKey: 'files:scene',
    title: i18n.t('files.scene.title'),
    icon: 'map',
    width: 860,
    height: 580,
    minWidth: 600,
    minHeight: 420,
    component: SceneFromImageWindow,
    props: { host, file },
  });
}
