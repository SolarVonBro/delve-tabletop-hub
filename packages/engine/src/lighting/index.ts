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

export { LightingLayerRenderer, type LightingRenderInput } from './lightingRenderer.js';
