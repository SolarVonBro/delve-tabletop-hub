export {
  createWallFromPreset,
  getEffectiveWallRestriction,
  getWallLength,
  getWallMidpoint,
  proximityWallBlocksAtDistance,
  wallAppliesAtElevation,
  wallBlocksFromSide,
  wallPointSide,
  type SenseChannel,
  type WallElevationFilter,
  type WallPresetType,
} from './presets.js';

export {
  WallBvh,
  rayIntersectSegment,
  segmentIntersectSegment,
  type RaycastHit,
  type WallSegmentEntry,
} from './bvh.js';

export {
  createCircleWalls,
  createRectangleWalls,
  createWallChain,
  dragSharedVertex,
  extractWallsFromUvtt,
  simplifyPolyline,
  snapWallPoint,
  splitWallSegment,
  traceWallsFromMask,
  weldWallVertices,
  type MaskTraceOptions,
  type SnapVertexResult,
  type UvttPoint,
  type UvttPortal,
  type UvttWallImportInput,
  type WallSnapOptions,
} from './wallEditor.js';

export {
  DoorController,
  type DoorAnimationState,
  type DoorEventMap,
  type DoorInteractionResult,
  type DoorSoundEventKind,
} from './doorController.js';

export { WallLayerRenderer, type WallPreviewState } from './wallRenderer.js';
