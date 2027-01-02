import type { CanvasToolMode, CanvasToolParams, SceneLayerId } from '@delve/engine';
import type { WorldPermissionKey } from '@delve/shared';

export type LayerToolAction =
  | 'toggleUnconstrainedMovement'
  | 'worldClock'
  | 'togglePathfinding'
  | 'autoTarget'
  | 'toggleOverheadTiles'
  | 'browseTileAssets'
  | 'clearTiles'
  | 'toggleInterfaceDrawings'
  | 'configureDrawing'
  | 'clearDrawings'
  | 'toggleSnap'
  | 'weldWalls'
  | 'closeAllDoors'
  | 'clearWalls'
  | 'darknessAdjuster'
  | 'gmVision'
  | 'transitionDay'
  | 'transitionNight'
  | 'toggleGlobalLight'
  | 'resetFog'
  | 'clearLights'
  | 'previewSounds'
  | 'clearSounds'
  | 'toggleHoles'
  | 'toggleTemplateMode'
  | 'regionPalette'
  | 'regionList'
  | 'clearRegions'
  | 'toggleMapNotes'
  | 'clearNotes';

/** Lines of a tool's hint card: what can be done and with which keys (`game.clips.<item>`). */
export type ToolClipItem =
  | 'select'
  | 'selectMany'
  | 'selectAll'
  | 'move'
  | 'movePoint'
  | 'moveFree'
  | 'resize'
  | 'rotate'
  | 'rotateLight'
  | 'copy'
  | 'edit'
  | 'editToken'
  | 'openSheet'
  | 'openNote'
  | 'hud'
  | 'hide'
  | 'remove'
  | 'create'
  | 'createFree'
  | 'place'
  | 'corner'
  | 'cornerUndo'
  | 'cornerDone'
  | 'textFrame'
  | 'textAgain'
  | 'textDone'
  | 'dragFile'
  | 'placeFile'
  | 'foreground'
  | 'chain'
  | 'chainEnd'
  | 'joinWall'
  | 'selectChain'
  | 'door'
  | 'doorLock'
  | 'target'
  | 'targetMany'
  | 'measure'
  | 'waypoint'
  | 'measureEnd'
  | 'ping'
  | 'pingAlert'
  | 'pingPull'
  | 'split'
  | 'paint'
  | 'calibrate'
  | 'handles'
  | 'rotateRegion'
  | 'createAround'
  | 'even';

export interface SceneLayerToolSpec {
  id: string;
  labelKey: string;
  icon: string;
  /** Switches canvas tool mode when set. */
  mode?: CanvasToolMode;
  /** What the tool draws: several tools share a mode and differ in this. */
  params?: Pick<Partial<CanvasToolParams>, 'wallPreset'>;
  /** Runs an immediate toggle or action when set. */
  action?: LayerToolAction;
  /** Only shown to the GM even on shared layers. */
  gmOnly?: boolean;
  /** Only shown to those who have this right. */
  permission?: WorldPermissionKey;
  /** Visual danger emphasis for destructive clear actions. */
  danger?: boolean;
  /** Not there while new regions are areas of effects. */
  plainOnly?: boolean;
  /** Delve has it and Foundry does not: such tools stand at the end, under a line. */
  own?: boolean;
  clip?: readonly ToolClipItem[];
}

export interface SceneLayerSpec {
  id: SceneLayerId;
  hotkey: string;
  labelKey: string;
  icon: string;
  gmOnly: boolean;
  /** Only shown to those who have this right. */
  permission?: WorldPermissionKey;
  defaultToolId: string;
  tools: readonly SceneLayerToolSpec[];
}

type ToolExtra = Omit<SceneLayerToolSpec, 'id' | 'labelKey' | 'icon'>;

const tool = (id: string, icon: string, extra: ToolExtra): SceneLayerToolSpec => ({
  id,
  labelKey: `game.tools.${id}`,
  icon,
  ...extra,
});

/** Works on several layers: one switch for all of them. */
const SNAP_TOOL = tool('snap', 'magnet', { action: 'toggleSnap' });

const EDIT_CLIP = ['select', 'selectMany', 'selectAll', 'move', 'moveFree'] as const;
const DRAW_CLIP = ['create', 'createFree'] as const;
const POLYGON_CLIP = ['corner', 'cornerUndo', 'cornerDone'] as const;
const WALL_CLIP = ['create', 'chain', 'chainEnd', 'createFree', 'joinWall'] as const;

const wallTool = (
  id: string,
  icon: string,
  wallPreset: CanvasToolParams['wallPreset'],
): SceneLayerToolSpec => tool(id, icon, { mode: 'walls', params: { wallPreset }, clip: WALL_CLIP });

/** The layers and tools of Foundry in its order, then those of Delve. */
export const SCENE_LAYERS: readonly SceneLayerSpec[] = [
  {
    id: 'tokens',
    hotkey: 'Alt+1',
    labelKey: 'game.layers.tokens',
    icon: 'users',
    gmOnly: false,
    defaultToolId: 'select',
    tools: [
      tool('select', 'mouse-pointer-2', {
        mode: 'select',
        clip: [...EDIT_CLIP, 'rotate', 'hud', 'openSheet', 'editToken', 'ping'],
      }),
      tool('target', 'crosshair', { mode: 'target', clip: ['target', 'targetMany'] }),
      tool('ruler', 'ruler', { mode: 'ruler', clip: ['measure', 'waypoint', 'measureEnd'] }),
      tool('unconstrainedMovement', 'ghost', {
        action: 'toggleUnconstrainedMovement',
        gmOnly: true,
      }),
      tool('worldClock', 'clock', { action: 'worldClock' }),
      tool('tokenPlace', 'user-plus', {
        mode: 'tokenPlace',
        gmOnly: true,
        own: true,
        clip: ['place'],
      }),
      tool('ping', 'radio', { mode: 'ping', own: true, clip: ['place', 'pingAlert', 'pingPull'] }),
      tool('pathfinding', 'waypoints', { action: 'togglePathfinding', own: true }),
      tool('calibrateGrid', 'grid-3x3', {
        mode: 'calibrate',
        gmOnly: true,
        own: true,
        clip: ['calibrate'],
      }),
    ],
  },
  {
    id: 'tiles',
    hotkey: 'Alt+2',
    labelKey: 'game.layers.tiles',
    icon: 'layers',
    gmOnly: true,
    defaultToolId: 'tileSelect',
    tools: [
      tool('tileSelect', 'mouse-pointer-2', {
        mode: 'tileSelect',
        clip: [...EDIT_CLIP, 'resize', 'rotate', 'copy', 'hud', 'edit', 'remove'],
      }),
      tool('tilePlace', 'image', { mode: 'tilePlace', clip: DRAW_CLIP }),
      tool('browseTileAssets', 'folder-open', {
        action: 'browseTileAssets',
        clip: ['dragFile', 'createFree', 'placeFile'],
      }),
      tool('toggleOverheadTiles', 'house', {
        action: 'toggleOverheadTiles',
        clip: ['foreground'],
      }),
      SNAP_TOOL,
      tool('clearTiles', 'trash-2', { action: 'clearTiles', danger: true, own: true }),
    ],
  },
  {
    id: 'drawings',
    hotkey: 'Alt+3',
    labelKey: 'game.layers.drawings',
    icon: 'pencil',
    gmOnly: false,
    permission: 'drawingCreate',
    defaultToolId: 'drawSelect',
    tools: [
      tool('drawSelect', 'mouse-pointer-2', {
        mode: 'drawSelect',
        clip: [...EDIT_CLIP, 'resize', 'rotate', 'copy', 'hud', 'edit', 'remove'],
      }),
      tool('drawRect', 'square', { mode: 'drawRect', clip: DRAW_CLIP }),
      tool('drawEllipse', 'ellipse', { mode: 'drawEllipse', clip: DRAW_CLIP }),
      tool('drawPolygon', 'pentagon', { mode: 'drawPolygon', clip: POLYGON_CLIP }),
      tool('drawFreehand', 'brush', { mode: 'draw', clip: ['create'] }),
      tool('drawText', 'type', {
        mode: 'drawText',
        clip: ['textFrame', 'textAgain', 'textDone'],
      }),
      tool('interfaceDrawings', 'info', { action: 'toggleInterfaceDrawings' }),
      SNAP_TOOL,
      tool('configureDrawing', 'settings', { action: 'configureDrawing' }),
      tool('clearDrawings', 'trash-2', { action: 'clearDrawings', gmOnly: true, danger: true }),
    ],
  },
  {
    id: 'walls',
    hotkey: 'Alt+4',
    labelKey: 'game.layers.walls',
    icon: 'brick-wall',
    gmOnly: true,
    defaultToolId: 'walls',
    tools: [
      tool('wallSelect', 'mouse-pointer-2', {
        mode: 'wallSelect',
        clip: [
          ...EDIT_CLIP,
          'selectChain',
          'movePoint',
          'copy',
          'edit',
          'remove',
          'door',
          'doorLock',
        ],
      }),
      wallTool('walls', 'brick-wall', 'normal'),
      wallTool('wallTerrain', 'mountain', 'terrain'),
      wallTool('wallInvisible', 'eye-off', 'invisible'),
      wallTool('wallEthereal', 'ghost', 'ethereal'),
      wallTool('wallDoor', 'door-open', 'door'),
      wallTool('wallSecret', 'key-round', 'secretDoor'),
      wallTool('wallWindow', 'grid-2x2', 'window'),
      wallTool('wallClone', 'copy', 'clone'),
      SNAP_TOOL,
      tool('closeAllDoors', 'door-closed', { action: 'closeAllDoors' }),
      tool('clearWalls', 'trash-2', { action: 'clearWalls', danger: true }),
      tool('wallSplit', 'scissors', { mode: 'wallSplit', own: true, clip: ['split'] }),
      tool('wallWeld', 'link', { action: 'weldWalls', own: true }),
    ],
  },
  {
    id: 'lighting',
    hotkey: 'Alt+5',
    labelKey: 'game.layers.lighting',
    icon: 'lightbulb',
    gmOnly: true,
    defaultToolId: 'lightPlace',
    tools: [
      tool('lightPlace', 'lightbulb', {
        mode: 'lightPlace',
        clip: [...DRAW_CLIP, 'move', 'selectMany', 'rotateLight', 'copy', 'hide', 'edit', 'remove'],
      }),
      tool('darknessAdjuster', 'sun-moon', { action: 'darknessAdjuster' }),
      tool('gmVision', 'glasses', { action: 'gmVision' }),
      tool('transitionDay', 'sun', { action: 'transitionDay' }),
      tool('transitionNight', 'moon', { action: 'transitionNight' }),
      tool('fogReset', 'cloud-fog', { action: 'resetFog' }),
      tool('clearLights', 'trash-2', { action: 'clearLights', danger: true }),
      tool('darknessPlace', 'circle-dot', {
        mode: 'darknessPlace',
        own: true,
        clip: [...DRAW_CLIP, 'move', 'hide', 'edit', 'remove'],
      }),
      tool('toggleGlobalLight', 'globe', { action: 'toggleGlobalLight', own: true }),
      tool('fogReveal', 'eye', { mode: 'fogReveal', own: true, clip: ['paint'] }),
      tool('fogHide', 'eye-off', { mode: 'fogHide', own: true, clip: ['paint'] }),
    ],
  },
  {
    id: 'sounds',
    hotkey: 'Alt+6',
    labelKey: 'game.layers.sounds',
    icon: 'volume-2',
    gmOnly: true,
    defaultToolId: 'soundPlace',
    tools: [
      tool('soundPlace', 'music', {
        mode: 'soundPlace',
        clip: [...DRAW_CLIP, 'move', 'selectMany', 'copy', 'hide', 'edit', 'remove'],
      }),
      tool('previewSounds', 'headphones', { action: 'previewSounds' }),
      tool('clearSounds', 'trash-2', { action: 'clearSounds', danger: true }),
    ],
  },
  {
    id: 'regions',
    hotkey: 'Alt+7',
    labelKey: 'game.layers.regions',
    icon: 'shapes',
    gmOnly: false,
    permission: 'regionCreate',
    defaultToolId: 'regionSelect',
    tools: [
      tool('regionSelect', 'mouse-pointer-2', {
        mode: 'regionSelect',
        clip: [...EDIT_CLIP, 'handles', 'rotateRegion', 'copy', 'edit', 'remove'],
      }),
      tool('regionRect', 'square', { mode: 'regionRect', clip: [...DRAW_CLIP, 'even'] }),
      tool('regionCircle', 'circle', { mode: 'regionCircle', clip: DRAW_CLIP }),
      tool('regionEllipse', 'ellipse', {
        mode: 'regionEllipse',
        plainOnly: true,
        clip: [...DRAW_CLIP, 'even'],
      }),
      tool('regionCone', 'triangle', { mode: 'regionCone', clip: DRAW_CLIP }),
      tool('regionRing', 'circle-dot', { mode: 'regionRing', clip: DRAW_CLIP }),
      tool('regionLine', 'minus', { mode: 'regionLine', clip: DRAW_CLIP }),
      tool('regionEmanation', 'radio', {
        mode: 'regionEmanation',
        clip: ['createAround', 'createFree'],
      }),
      tool('regionPolygon', 'pentagon', {
        mode: 'regionPolygon',
        plainOnly: true,
        clip: POLYGON_CLIP,
      }),
      tool('regionHoles', 'eraser', { action: 'toggleHoles', plainOnly: true }),
      SNAP_TOOL,
      tool('regionPalette', 'palette', { action: 'regionPalette', plainOnly: true }),
      tool('regionList', 'list', { action: 'regionList', gmOnly: true }),
      tool('templateMode', 'ruler', { action: 'toggleTemplateMode' }),
      tool('clearRegions', 'trash-2', { action: 'clearRegions', danger: true }),
      tool('autoTarget', 'target', { action: 'autoTarget', own: true }),
    ],
  },
  {
    id: 'notes',
    hotkey: 'Alt+8',
    labelKey: 'game.layers.notes',
    icon: 'map-pin',
    gmOnly: false,
    defaultToolId: 'noteSelect',
    tools: [
      tool('noteSelect', 'mouse-pointer-2', {
        mode: 'noteSelect',
        clip: [...EDIT_CLIP, 'copy', 'openNote', 'editToken', 'remove'],
      }),
      tool('notePlace', 'map-pin', {
        mode: 'notePlace',
        permission: 'noteCreate',
        clip: ['place', 'createFree'],
      }),
      tool('toggleMapNotes', 'eye', { action: 'toggleMapNotes' }),
      tool('clearNotes', 'trash-2', { action: 'clearNotes', gmOnly: true, danger: true }),
    ],
  },
];

/** Layers with their tools as this person may use them. */
export function getVisibleSceneLayers(viewer: {
  isGm: boolean;
  may: (key: WorldPermissionKey) => boolean;
  /** The clock of the world is there for this person. */
  clock?: boolean;
  /** New regions are areas of effects (`CanvasToolParams.templateMode`). */
  templateMode?: boolean;
  /** The darkness of the scene is locked or goes with the time of day. */
  darknessFixed?: boolean;
  /** A rule of the game system decides about the global light. */
  globalLightManaged?: boolean;
}): SceneLayerSpec[] {
  const shown = ({ gmOnly, permission }: Pick<SceneLayerToolSpec, 'gmOnly' | 'permission'>) =>
    viewer.isGm || (!gmOnly && (!permission || viewer.may(permission)));
  const taken = new Set<LayerToolAction>([
    ...(viewer.clock ? [] : (['worldClock'] as const)),
    ...(viewer.darknessFixed
      ? (['darknessAdjuster', 'transitionDay', 'transitionNight'] as const)
      : []),
    ...(viewer.globalLightManaged ? (['toggleGlobalLight'] as const) : []),
  ]);
  return SCENE_LAYERS.filter(shown).map((layer) => ({
    ...layer,
    tools: layer.tools.filter(
      (item) =>
        shown(item) &&
        !(item.action && taken.has(item.action)) &&
        !(item.plainOnly && viewer.templateMode),
    ),
  }));
}

/** Whether the tool is the one in use: its mode, and what it draws, are those of the canvas. */
export function isToolInUse(
  { mode, params }: SceneLayerToolSpec,
  current: { mode: CanvasToolMode; params: CanvasToolParams },
): boolean {
  if (!mode || mode !== current.mode) return false;
  return Object.entries(params ?? {}).every(
    ([key, value]) => current.params[key as keyof CanvasToolParams] === value,
  );
}
