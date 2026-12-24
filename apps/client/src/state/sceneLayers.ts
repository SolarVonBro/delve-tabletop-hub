import type { CanvasToolMode, SceneLayerId } from '@delve/engine';

export type LayerToolAction =
  | 'toggleUnconstrainedMovement'
  | 'togglePathfinding'
  | 'autoTarget'
  | 'clearTemplates'
  | 'toggleOverheadTiles'
  | 'browseTileAssets'
  | 'clearTiles'
  | 'clearDrawings'
  | 'weldWalls'
  | 'closeAllDoors'
  | 'clearWalls'
  | 'transitionDay'
  | 'transitionNight'
  | 'toggleGlobalLight'
  | 'resetFog'
  | 'clearLights'
  | 'clearSounds'
  | 'clearRegions'
  | 'toggleMapNotes'
  | 'clearNotes';

export interface SceneLayerToolSpec {
  id: string;
  labelKey: string;
  icon: string;
  /** Switches canvas tool mode when set. */
  mode?: CanvasToolMode;
  /** Runs an immediate toggle or action when set. */
  action?: LayerToolAction;
  /** Only shown to the GM even on shared layers. */
  gmOnly?: boolean;
  /** Visual danger emphasis for destructive clear actions. */
  danger?: boolean;
}

export interface SceneLayerSpec {
  id: SceneLayerId;
  hotkey: string;
  labelKey: string;
  icon: string;
  gmOnly: boolean;
  defaultToolId: string;
  tools: readonly SceneLayerToolSpec[];
}

export const SCENE_LAYERS: readonly SceneLayerSpec[] = [
  {
    id: 'tokens',
    hotkey: 'Alt+1',
    labelKey: 'game.layers.tokens',
    icon: 'users',
    gmOnly: false,
    defaultToolId: 'select',
    tools: [
      { id: 'select', labelKey: 'game.tools.select', icon: 'mouse-pointer-2', mode: 'select' },
      { id: 'target', labelKey: 'game.tools.target', icon: 'crosshair', mode: 'target' },
      { id: 'ruler', labelKey: 'game.tools.ruler', icon: 'ruler', mode: 'ruler' },
      {
        id: 'unconstrainedMovement',
        labelKey: 'game.tools.unconstrainedMovement',
        icon: 'ghost',
        action: 'toggleUnconstrainedMovement',
        gmOnly: true,
      },
      {
        id: 'tokenPlace',
        labelKey: 'game.tools.tokenPlace',
        icon: 'user-plus',
        mode: 'tokenPlace',
        gmOnly: true,
      },
      { id: 'ping', labelKey: 'game.tools.ping', icon: 'radio', mode: 'ping' },
      {
        id: 'calibrate',
        labelKey: 'game.tools.calibrateGrid',
        icon: 'grid-3x3',
        mode: 'calibrate',
        gmOnly: true,
      },
    ],
  },
  {
    id: 'measure',
    hotkey: 'Alt+2',
    labelKey: 'game.layers.measure',
    icon: 'ruler',
    gmOnly: false,
    defaultToolId: 'ruler',
    tools: [
      { id: 'ruler', labelKey: 'game.tools.ruler', icon: 'ruler', mode: 'ruler' },
      {
        id: 'pathfinding',
        labelKey: 'game.tools.pathfinding',
        icon: 'waypoints',
        action: 'togglePathfinding',
      },
      { id: 'template', labelKey: 'game.tools.template', icon: 'triangle', mode: 'template' },
      {
        id: 'autoTarget',
        labelKey: 'game.tools.autoTarget',
        icon: 'target',
        action: 'autoTarget',
      },
      {
        id: 'clearTemplates',
        labelKey: 'game.tools.clearTemplates',
        icon: 'trash-2',
        action: 'clearTemplates',
        danger: true,
      },
    ],
  },
  {
    id: 'tiles',
    hotkey: 'Alt+3',
    labelKey: 'game.layers.tiles',
    icon: 'layers',
    gmOnly: true,
    defaultToolId: 'tileSelect',
    tools: [
      {
        id: 'tileSelect',
        labelKey: 'game.tools.tileSelect',
        icon: 'mouse-pointer-2',
        mode: 'tileSelect',
      },
      { id: 'tilePlace', labelKey: 'game.tools.tilePlace', icon: 'image', mode: 'tilePlace' },
      {
        id: 'toggleOverheadTiles',
        labelKey: 'game.tools.toggleOverheadTiles',
        icon: 'layers',
        action: 'toggleOverheadTiles',
      },
      {
        id: 'browseTileAssets',
        labelKey: 'game.tools.browseTileAssets',
        icon: 'folder-open',
        action: 'browseTileAssets',
      },
      {
        id: 'clearTiles',
        labelKey: 'game.tools.clearTiles',
        icon: 'trash-2',
        action: 'clearTiles',
        danger: true,
      },
    ],
  },
  {
    id: 'drawings',
    hotkey: 'Alt+4',
    labelKey: 'game.layers.drawings',
    icon: 'pencil',
    gmOnly: false,
    defaultToolId: 'drawSelect',
    tools: [
      {
        id: 'drawSelect',
        labelKey: 'game.tools.drawSelect',
        icon: 'mouse-pointer-2',
        mode: 'drawSelect',
      },
      { id: 'draw', labelKey: 'game.tools.drawFreehand', icon: 'brush', mode: 'draw' },
      { id: 'drawRect', labelKey: 'game.tools.drawRect', icon: 'square', mode: 'drawRect' },
      {
        id: 'drawEllipse',
        labelKey: 'game.tools.drawEllipse',
        icon: 'circle',
        mode: 'drawEllipse',
      },
      {
        id: 'drawPolygon',
        labelKey: 'game.tools.drawPolygon',
        icon: 'pentagon',
        mode: 'drawPolygon',
      },
      { id: 'drawText', labelKey: 'game.tools.drawText', icon: 'type', mode: 'drawText' },
      {
        id: 'clearDrawings',
        labelKey: 'game.tools.clearDrawings',
        icon: 'eraser',
        action: 'clearDrawings',
        gmOnly: true,
        danger: true,
      },
    ],
  },
  {
    id: 'walls',
    hotkey: 'Alt+5',
    labelKey: 'game.layers.walls',
    icon: 'brick-wall',
    gmOnly: true,
    defaultToolId: 'walls',
    tools: [
      { id: 'walls', labelKey: 'game.tools.wallChain', icon: 'pen-tool', mode: 'walls' },
      {
        id: 'wallSelect',
        labelKey: 'game.tools.wallSelect',
        icon: 'mouse-pointer-2',
        mode: 'wallSelect',
      },
      { id: 'wallSplit', labelKey: 'game.tools.wallSplit', icon: 'scissors', mode: 'wallSplit' },
      { id: 'wallWeld', labelKey: 'game.tools.wallWeld', icon: 'magnet', action: 'weldWalls' },
      {
        id: 'closeAllDoors',
        labelKey: 'game.tools.closeAllDoors',
        icon: 'door-closed',
        action: 'closeAllDoors',
      },
      {
        id: 'clearWalls',
        labelKey: 'game.tools.clearWalls',
        icon: 'trash-2',
        action: 'clearWalls',
        danger: true,
      },
    ],
  },
  {
    id: 'lighting',
    hotkey: 'Alt+6',
    labelKey: 'game.layers.lighting',
    icon: 'lightbulb',
    gmOnly: true,
    defaultToolId: 'lightSelect',
    tools: [
      {
        id: 'lightSelect',
        labelKey: 'game.tools.lightSelect',
        icon: 'mouse-pointer-2',
        mode: 'lightSelect',
      },
      { id: 'lightPlace', labelKey: 'game.tools.lightPlace', icon: 'sun', mode: 'lightPlace' },
      {
        id: 'darknessPlace',
        labelKey: 'game.tools.darknessPlace',
        icon: 'moon',
        mode: 'darknessPlace',
      },
      {
        id: 'transitionDay',
        labelKey: 'game.tools.transitionDay',
        icon: 'sun',
        action: 'transitionDay',
      },
      {
        id: 'transitionNight',
        labelKey: 'game.tools.transitionNight',
        icon: 'moon',
        action: 'transitionNight',
      },
      {
        id: 'toggleGlobalLight',
        labelKey: 'game.tools.toggleGlobalLight',
        icon: 'lightbulb',
        action: 'toggleGlobalLight',
      },
      { id: 'fogReveal', labelKey: 'game.tools.fogReveal', icon: 'eye', mode: 'fogReveal' },
      { id: 'fogHide', labelKey: 'game.tools.fogHide', icon: 'cloud-fog', mode: 'fogHide' },
      { id: 'fogReset', labelKey: 'game.tools.fogReset', icon: 'refresh-cw', action: 'resetFog' },
      {
        id: 'clearLights',
        labelKey: 'game.tools.clearLights',
        icon: 'trash-2',
        action: 'clearLights',
        danger: true,
      },
    ],
  },
  {
    id: 'sounds',
    hotkey: 'Alt+7',
    labelKey: 'game.layers.sounds',
    icon: 'volume-2',
    gmOnly: true,
    defaultToolId: 'soundSelect',
    tools: [
      {
        id: 'soundSelect',
        labelKey: 'game.tools.soundSelect',
        icon: 'mouse-pointer-2',
        mode: 'soundSelect',
      },
      {
        id: 'soundPlace',
        labelKey: 'game.tools.soundPlace',
        icon: 'volume-1',
        mode: 'soundPlace',
      },
      {
        id: 'clearSounds',
        labelKey: 'game.tools.clearSounds',
        icon: 'trash-2',
        action: 'clearSounds',
        danger: true,
      },
    ],
  },
  {
    id: 'regions',
    hotkey: 'Alt+8',
    labelKey: 'game.layers.regions',
    icon: 'shapes',
    gmOnly: true,
    defaultToolId: 'regionSelect',
    tools: [
      {
        id: 'regionSelect',
        labelKey: 'game.tools.regionSelect',
        icon: 'mouse-pointer-2',
        mode: 'regionSelect',
      },
      {
        id: 'regionRect',
        labelKey: 'game.tools.regionRect',
        icon: 'square-dashed',
        mode: 'regionRect',
      },
      {
        id: 'regionEllipse',
        labelKey: 'game.tools.regionEllipse',
        icon: 'circle',
        mode: 'regionEllipse',
      },
      {
        id: 'regionPolygon',
        labelKey: 'game.tools.regionPolygon',
        icon: 'pentagon',
        mode: 'regionPolygon',
      },
      {
        id: 'clearRegions',
        labelKey: 'game.tools.clearRegions',
        icon: 'trash-2',
        action: 'clearRegions',
        danger: true,
      },
    ],
  },
  {
    id: 'notes',
    hotkey: 'Alt+9',
    labelKey: 'game.layers.notes',
    icon: 'map-pin',
    gmOnly: false,
    defaultToolId: 'noteSelect',
    tools: [
      {
        id: 'noteSelect',
        labelKey: 'game.tools.noteSelect',
        icon: 'mouse-pointer-2',
        mode: 'noteSelect',
      },
      {
        id: 'notePlace',
        labelKey: 'game.tools.notePlace',
        icon: 'map-pin',
        mode: 'notePlace',
        gmOnly: true,
      },
      {
        id: 'toggleMapNotes',
        labelKey: 'game.tools.toggleMapNotes',
        icon: 'eye',
        action: 'toggleMapNotes',
      },
      {
        id: 'clearNotes',
        labelKey: 'game.tools.clearNotes',
        icon: 'trash-2',
        action: 'clearNotes',
        gmOnly: true,
        danger: true,
      },
    ],
  },
];

export function getVisibleSceneLayers(isGm: boolean): SceneLayerSpec[] {
  return SCENE_LAYERS.filter((layer) => isGm || !layer.gmOnly);
}

export function getVisibleToolsForLayer(
  layerId: SceneLayerId,
  isGm: boolean,
): SceneLayerToolSpec[] {
  const layer = SCENE_LAYERS.find((l) => l.id === layerId);
  if (!layer) return [];
  return layer.tools.filter((tool) => isGm || !tool.gmOnly);
}
