export {
  createWallFromPreset,
  distanceToWall,
  getEffectiveWallRestriction,
  getWallLength,
  getWallMidpoint,
  thresholdReach,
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
  linkedWalls,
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
  type DoorEventMap,
  type DoorInteractionResult,
  type DoorSound,
  type DoorSoundKind,
} from './doorController.js';

export { doorLeaves, hasDoorPicture, type DoorLeaf } from './doorPose.js';
export { DoorPictureRenderer } from './doorPictures.js';

export { WallLayerRenderer, type WallPreviewState } from './wallRenderer.js';
