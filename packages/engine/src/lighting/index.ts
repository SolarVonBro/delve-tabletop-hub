export {
  ambienceAt,
  ambientColor,
  ambientLightLevel,
  isGlobalLightOn,
  sceneColorMatrix,
  shinesAt,
  type GlobalLight,
  type Rgb,
} from './ambience.js';

export {
  TOKEN_LIGHT_PRESETS,
  collectActiveLightSources,
  evaluatePointIllumination,
  hasAnyAnimatedLight,
  stepSoundPulse,
  type ResolvedLightSource,
  type SoundLevels,
  type TokenLightPreset,
} from './lightingSystem.js';

export {
  LIGHT_ANIMATION_IDS,
  LIGHT_COLORATION_TECHNIQUES,
  LIGHT_SHADER_SOURCES,
  colorationBlendMode,
  colorationUsesBackdrop,
  createBackdropLightShaderInstance,
  createLightShaderInstance,
  createLightUniformGroup,
  getSharedLightGlProgram,
  getSharedLightGpuProgram,
  profileToShaderQuality,
  resolveColorationTechnique,
  triangulateVisibilityFan,
  type LightAnimationType,
  type LightColorationKey,
  type LightShaderInstance,
  type LightUniformBundle,
  type VisibilityFanMeshData,
} from './lightShaders.js';

export {
  LightingLayerRenderer,
  computeLightHandlePositions,
  resolveDarkvisionUniforms,
  type DarkvisionAppearance,
  type LightHandleHit,
  type LightHandleKind,
  type DarkArea,
  type LightCover,
  type LightHandlePositions,
  type LightingRenderInput,
  type ViewerVisionLightingState,
} from './lightingRenderer.js';
