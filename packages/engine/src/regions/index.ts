export {
  RegionEngine,
  pointInRegion,
  type RegionActionResult,
  type RegionEventMap,
} from './regionEngine.js';

export {
  aimStep,
  coverRegion,
  isAimed,
  isEffectArea,
  snapArea,
  tokensInRegion,
  wallTest,
  type RegionCoverage,
  type WallTest,
} from './regionCoverage.js';

export { RegionLayerRenderer, shapeMeasure, type RegionRenderOptions } from './regionRenderer.js';

export {
  AREA_OF_SHAPE,
  drawnShape,
  RegionPlacement,
  type DrawnShapeOptions,
} from './regionDrafts.js';
