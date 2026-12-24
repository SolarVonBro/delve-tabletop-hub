export {
  VisibilityEngine,
  computeVisibilityPolygon,
  headingDegToMathRad,
  pointInVisibilityPolygon,
  type ComputedLightPolygon,
  type LightSourceInput,
  type VisibilityPolygonRequest,
  type VisibilityPolygonResult,
} from './visibilityPolygon.js';

export {
  evaluateTokenDetection,
  hasTokenStatus,
  isTokenBlinded,
  hasLineOfSense,
  type DarknessZoneInput,
  type DetectionEvaluationContext,
  type DetectionModeId,
  type IlluminatedPointState,
  type TokenDetectionResult,
} from './detectionModes.js';

export { VisibilityWorkerClient, type VisibilityWorkerClientOptions } from './workerClient.js';

export type { VisibilityWorkerRequest, VisibilityWorkerResponse } from './workerProtocol.js';
