export {
  TOKEN_LIGHT_PRESETS,
  collectActiveLightSources,
  computeDayNightState,
  evaluateLightAnimation,
  evaluatePointIllumination,
  hasAnyAnimatedLight,
  type DayNightPhase,
  type DayNightState,
  type EvaluatedLightAnimation,
  type ResolvedLightSource,
  type TokenLightPreset,
} from './lightingSystem.js';

export {
  LIGHT_ANIMATION_IDS,
  LIGHT_SHADER_SOURCES,
  createLightShaderInstance,
  createLightUniformGroup,
  getSharedLightGlProgram,
  getSharedLightGpuProgram,
  profileToShaderQuality,
  triangulateVisibilityFan,
  type LightAnimationType,
  type LightShaderInstance,
  type LightUniformBundle,
  type VisibilityFanMeshData,
} from './lightShaders.js';

export {
  LightingLayerRenderer,
  computeLightHandlePositions,
  type LightHandleHit,
  type LightHandleKind,
  type LightHandlePositions,
  type LightingRenderInput,
  type ViewerVisionLightingState,
} from './lightingRenderer.js';
