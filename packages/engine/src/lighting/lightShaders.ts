import { GlProgram, GpuProgram, Shader, Texture, UniformGroup, type TextureSource } from 'pixi.js';
import type { LightConfig, PerformanceProfile } from '@delve/shared';

export type LightAnimationType = LightConfig['animation']['type'];

/**
 * Numeric shader IDs matching GLSL & WGSL branch tables for all 23 Foundry VTT light animations.
 */
export const LIGHT_ANIMATION_IDS: Readonly<Record<LightAnimationType, number>> = {
  none: 0,
  flame: 1,
  pulse: 2,
  chroma: 3,
  wave: 4,
  fog: 5,
  sunburst: 6,
  dome: 7,
  emanation: 8,
  hexa: 9,
  ghost: 10,
  energy: 11,
  roiling: 12,
  hole: 13,
  vortex: 14,
  witchwave: 15,
  rainbowswirl: 16,
  radialrainbow: 17,
  fairy: 18,
  grid: 19,
  starlight: 20,
  revolving: 21,
  siren: 22,
  smokepatch: 23,
  torch: 24,
  magicalGloom: 25,
  denseSmoke: 26,
  reactivepulse: 27,
};

/**
 * Foundry coloration techniques (`LightData.coloration`), in the order and with the ids of the
 * "Coloration Technique" list of the light window.
 */
export const LIGHT_COLORATION_TECHNIQUES = [
  { id: 0, key: 'legacy' },
  { id: 1, key: 'adaptiveLuminance' },
  { id: 2, key: 'internalHalo' },
  { id: 3, key: 'externalHalo' },
  { id: 4, key: 'colorBurn' },
  { id: 5, key: 'internalBurn' },
  { id: 6, key: 'externalBurn' },
  { id: 7, key: 'lowAbsorption' },
  { id: 8, key: 'highAbsorption' },
  { id: 9, key: 'invertAbsorption' },
  { id: 10, key: 'naturalLight' },
] as const;
export type LightColorationKey = (typeof LIGHT_COLORATION_TECHNIQUES)[number]['key'];

const DEFAULT_COLORATION = 1;

/** A stored technique as a known id; anything else falls back to Adaptive Luminance. */
export function resolveColorationTechnique(value: number): number {
  return LIGHT_COLORATION_TECHNIQUES.some((t) => t.id === value) ? value : DEFAULT_COLORATION;
}

/**
 * Whether a technique looks at the picture under the light. Legacy Coloration does not; the others need the
 * backdrop texture, which `eco` never renders: there the blend unit weighs the colour by the scene.
 */
export function colorationUsesBackdrop(technique: number): boolean {
  return technique !== 0;
}

/** Hardware blend mode the shader's output is made for (see pass 1 of the fragment shader). */
export function colorationBlendMode(technique: number, backdrop: boolean): 'screen' | 'multiply' {
  if (technique >= 4 && technique <= 6) return 'multiply';
  if (backdrop || technique === 0 || technique === 9) return 'screen';
  return 'multiply';
}

export interface VisibilityFanMeshData {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

/**
 * Triangulates any star-shaped visibility polygon around its light origin `(ox, oy)` into an exact
 * triangle fan. Vertex UVs store `(pt - origin) / radius`, so GPU linear interpolation produces the
 * exact Euclidean polar coordinate `(dist / dimRadius, angle)` at every pixel inside the walls —
 * eliminating polygon-scaling artifacts with zero extra stencil pass!
 */
export function triangulateVisibilityFan(
  polygon: Float32Array,
  ox: number,
  oy: number,
  radiusPx: number,
): VisibilityFanMeshData {
  const safeR = Math.max(1, radiusPx);
  const rawCount = polygon.length >>> 1;
  if (rawCount < 3) {
    return {
      positions: new Float32Array(0),
      uvs: new Float32Array(0),
      indices: new Uint32Array(0),
    };
  }

  // Detect cone visibility polygon whose first point is already the light origin
  const firstDx = polygon[0]! - ox;
  const firstDy = polygon[1]! - oy;
  const startsAtOrigin = firstDx * firstDx + firstDy * firstDy <= 0.25;

  const rimStart = startsAtOrigin ? 1 : 0;
  const rimCount = rawCount - rimStart;
  if (rimCount < 2) {
    return {
      positions: new Float32Array(0),
      uvs: new Float32Array(0),
      indices: new Uint32Array(0),
    };
  }

  const vertCount = 1 + rimCount;
  const positions = new Float32Array(vertCount * 2);
  const uvs = new Float32Array(vertCount * 2);

  // Vertex 0: light center
  positions[0] = ox;
  positions[1] = oy;
  uvs[0] = 0;
  uvs[1] = 0;

  for (let i = 0; i < rimCount; i++) {
    const px = polygon[(rimStart + i) * 2]!;
    const py = polygon[(rimStart + i) * 2 + 1]!;
    const vi = (i + 1) * 2;
    positions[vi] = px;
    positions[vi + 1] = py;
    uvs[vi] = (px - ox) / safeR;
    uvs[vi + 1] = (py - oy) / safeR;
  }

  const triCount = startsAtOrigin ? rimCount - 1 : rimCount;
  const indices = new Uint32Array(triCount * 3);
  for (let i = 0; i < triCount; i++) {
    const a = 1 + i;
    const b = i + 1 < rimCount ? 1 + i + 1 : 1;
    indices[i * 3] = 0;
    indices[i * 3 + 1] = a;
    indices[i * 3 + 2] = b;
  }

  return { positions, uvs, indices };
}

export function profileToShaderQuality(profile: PerformanceProfile): number {
  if (profile === 'ultra') return 2;
  if (profile === 'balanced') return 1;
  return 0;
}

// ---------------------------------------------------------------------------
// Shared WebGL2 / WebGL1 GLSL Vertex & Fragment Shader (all Foundry animations)
// ---------------------------------------------------------------------------
const LIGHT_VERTEX_GLSL = `
precision highp float;

attribute vec2 aPosition;
attribute vec2 aUV;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

uniform vec4 uLightView;

varying vec2 vUV;
varying vec2 vView;

void main() {
  vUV = aUV;
  vView = aPosition * uLightView.xy + uLightView.zw;
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}
`;

const lightFragmentGlsl = (backdrop: boolean): string => `
precision highp float;

varying vec2 vUV;

// Packed vec4 uniforms matching WGSL struct layout 1-to-1 (prefixed uLight* so they NEVER collide with PixiJS MeshPipe localUniforms.uColor!)
uniform vec4 uLightColor;     // (r, g, b, alpha)
uniform vec4 uLightRadii;     // (brightRatio, attenuation, luminosity, shadows)
uniform vec4 uLightColorMod;  // (saturation, contrast, passMode [0=illum,1=color,2=dark], quality [0=eco,1=bal,2=ultra])
uniform vec4 uLightAnim;      // (timeSec, animId [0..26], speed [0..10], intensity [0..10])
uniform vec4 uLightAnimExtra; // (reverse [+1/-1], isNegative [0/1], seed, darkvisionLift)
uniform vec4 uLightCone;      // (cosHalfCone, dirX, dirY, isCone [0/1])
uniform vec4 uLightTechnique; // (coloration technique [0..10], scene darkness [0..1], roofs not above the light, roofs [0/1])
uniform sampler2D uLightCoverTexture;
varying vec2 vView;
${backdrop ? 'uniform sampler2D uLightBackdropTexture;' : ''}

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p, float quality) {
  float v = vnoise(p);
  if (quality > 1.5) {
    v = v * 0.65 + vnoise(p * 2.13 + vec2(3.7, 1.9)) * 0.35;
  }
  return v;
}

vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-5;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

float hexDist(vec2 p) {
  p = abs(p);
  return max(dot(p, normalize(vec2(1.0, 1.7320508))), p.x);
}

float hexGrid(vec2 uv) {
  vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  vec2 a = mod(uv, r) - h;
  vec2 b = mod(uv - h, r) - h;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b;
  float edge = 0.5 - hexDist(gv);
  return smoothstep(0.08, 0.015, edge);
}

float computeFalloff(float dist, float brightRatio, float attenuation) {
  if (dist >= 1.0) return 0.0;
  float att = clamp(attenuation, 0.02, 1.0);
  float edgeFade = smoothstep(1.0, max(0.0, 1.0 - att * 0.45), dist);
  if (brightRatio >= 0.999) {
    return edgeFade;
  }
  float dimSpan = max(0.001, 1.0 - brightRatio);
  float dimT = clamp((dist - brightRatio) / dimSpan, 0.0, 1.0);
  float power = mix(0.45, 2.15, att);
  float dimCurve = pow(1.0 - dimT, power);
  // Smooth blend from bright plateau (1.0) into dim falloff (0.58 -> 0.0)
  float brightMask = 1.0 - smoothstep(max(0.0, brightRatio - 0.08 * att), brightRatio + 0.08 * att, dist);
  float radial = mix(dimCurve * 0.62, 1.0, brightMask);
  return clamp(radial * edgeFade, 0.0, 1.0);
}

vec3 applyColorAdjust(vec3 col, float sat, float contrast) {
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 c = mix(vec3(lum), col, clamp(1.0 + sat, 0.0, 2.0));
  c = (c - 0.5) * clamp(1.0 + contrast * 0.75, 0.25, 2.0) + 0.5;
  return clamp(c, 0.0, 1.0);
}

// Strength of the glow over the light's area: Internal Halo flares inside the bright radius, External Halo
// makes a ring in the dim one, Natural Light grows with the darkness of the scene.
float techniqueGlow(int technique, float dist, float brightRatio, float darknessLevel) {
  if (technique == 2 || technique == 5) {
    return 0.55 + 1.65 * (1.0 - smoothstep(0.0, max(brightRatio, 0.05), dist));
  }
  if (technique == 3 || technique == 6) {
    float ringStart = brightRatio * 0.5;
    float ringPeak = max(mix(brightRatio, 1.0, 0.35), ringStart + 0.05);
    return 0.3 + 2.1 * smoothstep(ringStart, ringPeak, dist);
  }
  if (technique == 10) return darknessLevel;
  return 1.0;
}

// Per-channel multiplier of the scene (0..2) as premultiplied output for the 'multiply' blend mode:
// dst * src + dst * (1 - alpha) = dst * m.
vec4 encodeSceneMultiplier(vec3 m) {
  vec3 c = clamp(m, 0.0, 2.0);
  float keep = min(1.0, min(c.r, min(c.g, c.b)));
  return vec4(c - vec3(keep), 1.0 - keep);
}

void main() {
  float dist = length(vUV);
  if (dist > 1.005) discard;
  // A roof above the light stays dark
  if (uLightTechnique.w > 0.5
    && texture2D(uLightCoverTexture, vView).r * 255.0 > uLightTechnique.z + 0.5) discard;

  float brightRatio = clamp(uLightRadii.x, 0.0, 1.0);
  float attenuation = clamp(uLightRadii.y, 0.0, 1.0);
  float luminosity = clamp(uLightRadii.z, -1.0, 1.0);
  float shadows = clamp(uLightRadii.w, 0.0, 1.0);
  float sat = uLightColorMod.x;
  float contrast = uLightColorMod.y;
  float passMode = uLightColorMod.z;
  float quality = uLightColorMod.w;

  float timeSec = uLightAnim.x;
  int animId = int(uLightAnim.y + 0.5);
  float speed = uLightAnim.z;
  float intensity = uLightAnim.w;
  float dirSign = uLightAnimExtra.x;
  float seed = uLightAnimExtra.z;

  // Cone angular feathering
  float coneMask = 1.0;
  if (uLightCone.w > 0.5 && dist > 0.005) {
    vec2 n = vUV / dist;
    float cosA = dot(n, uLightCone.yz);
    coneMask = smoothstep(uLightCone.x - 0.05, uLightCone.x + 0.03, cosA);
    if (coneMask <= 0.001) discard;
  }

  float animated = (quality > 0.5 && animId > 0 && speed > 0.01 && intensity > 0.01) ? 1.0 : 0.0;
  float t = timeSec * (speed * 0.55) * dirSign + seed * 0.17;
  float amp = clamp(intensity / 10.0, 0.05, 1.0);
  float angle = atan(vUV.y, vUV.x);

  float animBoost = 1.0;
  float pattern = 0.0;
  vec3 tint = uLightColor.rgb;
  float distMod = dist;

  if (animated > 0.5) {
    if (animId == 1) {
      // 1. flame — warm organic flickering flame + subtle radius breath
      float f1 = sin(t * 6.7) * 0.5 + sin(t * 14.3 + 1.2) * 0.3 + cos(t * 9.9) * 0.2;
      float n = fbm(vUV * 4.5 + vec2(t * 0.9, -t * 1.3), quality);
      distMod = dist * (1.0 - f1 * 0.04 * amp);
      animBoost = 1.0 + (f1 * 0.14 + (n - 0.5) * 0.28) * amp;
      pattern = ((n - 0.35) * 0.45 + (1.0 - dist) * 0.22) * amp;
      tint = mix(tint, vec3(1.0, 0.68, 0.26), clamp(0.24 * amp * (0.5 + f1 * 0.5), 0.0, 0.4));
    } else if (animId == 2) {
      // 2. pulse — smooth rhythmic breathing
      float p = sin(t * 2.4);
      distMod = dist * (1.0 - p * 0.06 * amp);
      animBoost = 1.0 + p * 0.26 * amp;
    } else if (animId == 3) {
      // 3. chroma — smooth spectral hue shift
      vec3 hsv = rgb2hsv(max(tint, vec3(0.05)));
      hsv.x = fract(hsv.x + t * 0.14);
      hsv.y = max(hsv.y, 0.65);
      tint = mix(tint, hsv2rgb(hsv), amp);
    } else if (animId == 4) {
      // 4. wave — outward concentric pulse waves
      float w = 0.5 + 0.5 * sin(dist * 18.0 - t * 4.5);
      animBoost = mix(1.0, 0.75 + 0.55 * w, amp);
      pattern = (w - 0.5) * 0.45 * amp;
    } else if (animId == 5) {
      // 5. fog — drifting atmospheric mist banks
      float n = fbm(vUV * 3.2 + vec2(t * 0.35, -t * 0.22), quality);
      float n2 = fbm(vUV * 5.6 - vec2(t * 0.25, t * 0.31), quality);
      float cloud = mix(n, n2, 0.5);
      animBoost = mix(1.0, 0.65 + 0.75 * cloud, amp);
      pattern = (cloud - 0.45) * 0.55 * amp;
    } else if (animId == 6) {
      // 6. sunburst — rotating solar rays from center
      float rays = 0.5 + 0.5 * cos(angle * 10.0 - t * 1.4);
      float rays2 = 0.5 + 0.5 * cos(angle * 5.0 + t * 0.8);
      float beam = pow(mix(rays, rays2, 0.4), 1.6);
      animBoost = mix(1.0, 0.65 + 0.75 * beam, amp);
      pattern = beam * 0.48 * amp * (1.0 - dist * 0.4);
    } else if (animId == 7) {
      // 7. dome — force dome with bright luminous perimeter rim
      float rim = smoothstep(0.68, 0.94, dist) * (1.0 - smoothstep(0.95, 1.0, dist));
      float ripple = 0.5 + 0.5 * sin(angle * 6.0 + t * 2.5);
      animBoost = mix(1.0, 0.75 + 0.35 * ripple, amp * 0.6);
      pattern = rim * (0.75 + 0.35 * ripple) * amp;
    } else if (animId == 8) {
      // 8. emanation — crisp expanding arcane rings
      float ring = pow(0.5 + 0.5 * sin(dist * 24.0 - t * 5.5), 4.0);
      animBoost = 1.0 + ring * 0.35 * amp;
      pattern = ring * 0.6 * amp;
    } else if (animId == 9) {
      // 9. hexa — hexagonal arcane energy dome
      float hx = hexGrid(vUV * 7.5);
      float sweep = 0.5 + 0.5 * sin(dist * 10.0 - t * 3.2);
      pattern = hx * (0.35 + 0.65 * sweep) * amp;
      animBoost = 1.0 + hx * 0.25 * amp;
    } else if (animId == 10) {
      // 10. ghost — wispy ethereal ectoplasm
      float n = fbm(vec2(vUV.x * 3.5 + sin(t + vUV.y * 4.0) * 0.4, vUV.y * 3.5 - t * 0.7), quality);
      float wisp = smoothstep(0.32, 0.78, n);
      animBoost = mix(1.0, 0.55 + 0.8 * wisp, amp);
      pattern = wisp * 0.5 * amp;
    } else if (animId == 11) {
      // 11. energy — high-frequency crackling plasma field
      float e1 = vnoise(vUV * 12.0 + vec2(t * 2.8, -t * 2.2));
      float e2 = vnoise(vUV * 18.0 - vec2(t * 3.4, t * 1.9));
      float bolt = smoothstep(0.55, 0.85, abs(e1 - e2) * 2.2 + 0.35);
      animBoost = 1.0 + (bolt - 0.3) * 0.45 * amp;
      pattern = bolt * 0.65 * amp;
    } else if (animId == 12) {
      // 12. roiling — churning turbulent shadow/magma mass
      vec2 warp = vec2(fbm(vUV * 3.0 + t * 0.5, quality), fbm(vUV * 3.0 - t * 0.4 + 4.1, quality));
      float r = fbm(vUV * 4.5 + warp * 1.8 - t * 0.6, quality);
      animBoost = mix(1.0, 0.55 + 0.9 * r, amp);
      pattern = (r - 0.35) * 0.65 * amp;
    } else if (animId == 13) {
      // 13. hole — black-hole gravity well with accretion ring
      float swirl = 0.5 + 0.5 * sin(angle * 4.0 + (1.0 - dist) * 14.0 - t * 3.5);
      float core = smoothstep(0.18, 0.52, dist);
      float ring = smoothstep(0.32, 0.55, dist) * (1.0 - smoothstep(0.62, 0.88, dist));
      animBoost = mix(1.0, core * (0.75 + 0.4 * swirl), amp);
      pattern = ring * (0.5 + 0.5 * swirl) * amp;
    } else if (animId == 14) {
      // 14. vortex — twisting spiral energy vortex
      float spiral = 0.5 + 0.5 * sin(angle * 5.0 + dist * 16.0 - t * 4.2);
      float arm = pow(spiral, 1.8);
      animBoost = mix(1.0, 0.68 + 0.65 * arm, amp);
      pattern = arm * 0.55 * amp;
    } else if (animId == 15) {
      // 15. witchwave — undulating eldritch warped waves
      float wobble = sin(angle * 3.0 + t * 1.7) * 0.14;
      float w = 0.5 + 0.5 * sin((dist + wobble) * 16.0 - t * 3.4);
      animBoost = mix(1.0, 0.65 + 0.7 * w, amp);
      pattern = w * 0.5 * amp;
    } else if (animId == 16) {
      // 16. rainbowswirl — spinning spiral rainbow
      float hue = fract(angle / TAU + dist * 0.85 - t * 0.25);
      tint = mix(tint, hsv2rgb(vec3(hue, 0.88, 1.0)), amp);
      pattern = 0.32 * amp;
    } else if (animId == 17) {
      // 17. radialrainbow — concentric expanding rainbow bands
      float hue = fract(dist * 1.6 - t * 0.32);
      tint = mix(tint, hsv2rgb(vec3(hue, 0.88, 1.0)), amp);
      pattern = 0.32 * amp;
    } else if (animId == 18) {
      // 18. fairy — sparkling floating fireflies / motes
      vec2 cell = floor(vUV * 9.0);
      vec2 local = fract(vUV * 9.0) - 0.5;
      float h = hash21(cell);
      vec2 drift = vec2(sin(t * 1.4 + h * TAU), cos(t * 1.7 + h * 11.3)) * 0.28;
      float dSpark = length(local - drift);
      float twinkle = 0.5 + 0.5 * sin(t * 3.8 + h * 25.0);
      float spark = smoothstep(0.16, 0.02, dSpark) * twinkle * step(0.45, h);
      vec3 fairyHue = hsv2rgb(vec3(fract(h + t * 0.08), 0.72, 1.0));
      tint = mix(tint, fairyHue, clamp(spark * 0.85, 0.0, 0.85));
      pattern = spark * 0.9 * amp;
    } else if (animId == 19) {
      // 19. grid — illuminated arcane tactical grid
      vec2 g = abs(fract(vUV * 8.0 - 0.5) - 0.5);
      float line = 1.0 - smoothstep(0.03, 0.08, min(g.x, g.y));
      float pulseG = 0.5 + 0.5 * sin(dist * 10.0 - t * 3.0);
      pattern = line * (0.35 + 0.65 * pulseG) * amp;
      animBoost = 1.0 + line * 0.2 * amp;
    } else if (animId == 20) {
      // 20. starlight — twinkling celestial starfield
      vec2 cell = floor(vUV * 13.0);
      vec2 local = fract(vUV * 13.0) - 0.5;
      float h = hash21(cell);
      vec2 pos = (vec2(h, hash21(cell + 17.3)) - 0.5) * 0.65;
      float star = smoothstep(0.14, 0.015, length(local - pos)) * step(0.62, h);
      float tw = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(t * 4.5 + h * 40.0), 2.0);
      pattern = star * tw * 0.95 * amp;
    } else if (animId == 21) {
      // 21. revolving — rotating twin lighthouse beams
      float beam = pow(abs(cos(angle - t * 1.4)), 6.0);
      animBoost = mix(1.0, 0.38 + 0.95 * beam, amp);
      pattern = beam * 0.55 * amp;
    } else if (animId == 22) {
      // 22. siren — rotating dual-color red/blue beacon
      float aRot = angle - t * 2.2;
      float b1 = pow(max(0.0, cos(aRot)), 4.0);
      float b2 = pow(max(0.0, -cos(aRot)), 4.0);
      vec3 sirenCol = vec3(1.0, 0.16, 0.18) * b1 + vec3(0.18, 0.48, 1.0) * b2;
      tint = mix(tint, sirenCol, amp);
      animBoost = mix(1.0, 0.45 + 0.85 * max(b1, b2), amp);
      pattern = max(b1, b2) * 0.6 * amp;
    } else if (animId == 23) {
      // 23. smokepatch — billowing smoldering smoke clouds
      float s1 = fbm(vUV * 3.8 + vec2(t * 0.28, t * 0.19), quality);
      float s2 = fbm(vUV * 6.5 - vec2(t * 0.21, -t * 0.26), quality);
      float smoke = smoothstep(0.28, 0.76, mix(s1, s2, 0.45));
      animBoost = mix(1.0, 0.55 + 0.65 * smoke, amp);
      pattern = (smoke - 0.3) * 0.5 * amp;
    } else if (animId == 24) {
      // 24. torch — unreliable light: uneven gusts that dim and shrink it
      float gust = smoothstep(0.2, 0.8, vnoise(vec2(t * 1.6, seed * 0.37)));
      float shiver = vnoise(vec2(t * 7.0, seed * 0.61 + 9.0)) - 0.5;
      distMod = dist * (1.0 + (1.0 - gust) * 0.16 * amp);
      animBoost = 1.0 + ((gust - 0.75) * 0.6 + shiver * 0.18) * amp;
    } else if (animId == 25) {
      // 25. magicalGloom — slow swirls of gloom around the middle
      float swirl = angle + (1.0 - dist) * 2.4 - t * 0.35;
      vec2 at = vec2(cos(swirl), sin(swirl)) * dist * 3.4;
      float g = fbm(at + fbm(at * 1.4 + t * 0.2, quality) * 1.6, quality);
      float wisp = smoothstep(0.3, 0.75, g) * (0.35 + 0.65 * dist);
      animBoost = mix(1.0, 0.7 + 0.5 * wisp, amp);
      pattern = (wisp - 0.25) * 0.8 * amp;
    } else if (animId == 26) {
      // 26. denseSmoke — heavy smoke rolling over the area
      float s1 = fbm(vUV * 2.6 + vec2(t * 0.16, -t * 0.1), quality);
      float s2 = fbm(vUV * 5.2 + vec2(s1 * 1.5 - t * 0.12, t * 0.14), quality);
      float smoke = smoothstep(0.22, 0.8, mix(s1, s2, 0.5));
      animBoost = mix(1.0, 0.7 + 0.45 * smoke, amp);
      pattern = (smoke - 0.4) * 0.95 * amp;
    } else if (animId == 27) {
      // 27. reactivepulse: instead of the time comes how loud it is now (0..1)
      distMod = dist * (1.08 - timeSec * 0.16);
      animBoost = 0.7 + timeSec * 0.5;
    }
  }

  float radial = computeFalloff(distMod, brightRatio, attenuation) * coneMask;
  if (radial <= 0.001) discard;

  if (passMode < 0.5) {
    // PASS 0 — ILLUMINATION CHANNEL (rendered onto lightmap RT with hardware 'screen' blend)
    float lumScale = clamp(0.65 + luminosity * 0.65, 0.15, 1.2);
    float shadowDamp = 1.0 - shadows * 0.35 * dist;
    float lightStrength = clamp(radial * animBoost * lumScale * shadowDamp, 0.0, 1.0);
    // Warm-tinted illumination preserves full map contrast and never blows out overlapping lights
    vec3 illumCol = mix(vec3(1.0), max(tint, vec3(0.32)), 0.38);
    gl_FragColor = vec4(illumCol * lightStrength, lightStrength);
  } else if (passMode < 1.5) {
    // PASS 1 — COLORATION CHANNEL (blend mode per technique: colorationBlendMode)
    vec3 adj = applyColorAdjust(tint, sat, contrast);
    float lumBoost = clamp(0.75 + luminosity * 0.45, 0.25, 1.25);
    float baseTint = 0.36 * animBoost;
    float patternGlow = max(0.0, pattern) * 0.78;
    float strength = uLightColor.a * radial * (baseTint + patternGlow) * lumBoost;
    int technique = int(uLightTechnique.x + 0.5);
    float glow = techniqueGlow(technique, dist, brightRatio, clamp(uLightTechnique.y, 0.0, 1.0));
    bool burn = technique >= 4 && technique <= 6;
${
  backdrop
    ? `
    vec3 base = texture2D(uLightBackdropTexture, vView).rgb;
    float lum = sqrt(dot(base * base, vec3(0.299, 0.587, 0.114)));
    if (burn) {
      vec3 burned = vec3(1.0) - min(vec3(1.0), (vec3(1.0) - base) / clamp(adj * 0.85, vec3(0.2), vec3(1.0)));
      vec3 ratio = burned / max(base, vec3(0.04)) + adj * smoothstep(0.55, 0.9, lum) * 0.6;
      vec3 m = mix(vec3(1.0), ratio, clamp(strength * glow * 1.6, 0.0, 1.0));
      gl_FragColor = encodeSceneMultiplier(m * (vec3(1.0) + adj * strength * max(0.0, glow - 1.0)));
    } else {
      float inv = 1.0 - lum;
      float reflected = 2.0 * lum;
      if (technique == 0) reflected = 1.0;
      else if (technique == 7) reflected = 2.2 * lum * smoothstep(0.2, 0.6, lum);
      else if (technique == 8) reflected = 2.4 * lum * smoothstep(0.45, 0.85, lum);
      else if (technique == 9) reflected = 2.2 * inv * smoothstep(0.2, 0.6, inv);
      float s = clamp(strength * glow * reflected, 0.0, 0.85);
      gl_FragColor = vec4(adj * s, s);
    }`
    : `
    if (burn) {
      vec3 m = mix(vec3(1.0), adj * 0.85, clamp(strength * glow * 1.6, 0.0, 1.0));
      gl_FragColor = encodeSceneMultiplier(m * (vec3(1.0) + adj * strength * max(0.0, glow - 1.0)));
    } else if (technique == 0 || technique == 9) {
      float s = clamp(strength, 0.0, 0.68);
      gl_FragColor = vec4(adj * s, s);
    } else {
      // Matched to the backdrop formula on mid-bright ground, where most maps are
      float gain = technique == 7 ? 0.75 : (technique == 8 ? 0.5 : 1.0);
      gl_FragColor = vec4(clamp(adj * strength * glow * gain, 0.0, 1.0), 0.0);
    }`
}
  } else {
    // PASS 2 — TRUE DARKNESS SOURCE (rendered with 'normal' premultiplied alpha)
    float darkPattern = animated > 0.5 ? clamp(0.82 + pattern * 0.45, 0.62, 1.0) : 1.0;
    float darkAlpha = clamp(uLightColor.a * radial * darkPattern, 0.0, 0.98);
    vec3 darkCol = mix(vec3(0.02, 0.015, 0.045), tint * 0.35, clamp(pattern + 0.15, 0.0, 0.5));
    gl_FragColor = vec4(darkCol * darkAlpha, darkAlpha);
  }
}
`;

// ---------------------------------------------------------------------------
// Shared WebGPU WGSL Vertex & Fragment Shader (exact parity with GLSL above)
// ---------------------------------------------------------------------------
const lightShaderWgsl = (backdrop: boolean): string => `
struct GlobalUniforms {
  uProjectionMatrix: mat3x3<f32>,
  uWorldTransformMatrix: mat3x3<f32>,
  uWorldColorAlpha: vec4<f32>,
  uResolution: vec2<f32>,
};

struct LocalUniforms {
  uTransformMatrix: mat3x3<f32>,
  uColor: vec4<f32>,
  uRound: f32,
};

struct LightUniforms {
  uLightColor: vec4<f32>,
  uLightRadii: vec4<f32>,
  uLightColorMod: vec4<f32>,
  uLightAnim: vec4<f32>,
  uLightAnimExtra: vec4<f32>,
  uLightCone: vec4<f32>,
  uLightTechnique: vec4<f32>,
  uLightView: vec4<f32>,
};

@group(0) @binding(0) var<uniform> globalUniforms : GlobalUniforms;
@group(1) @binding(0) var<uniform> localUniforms : LocalUniforms;
@group(2) @binding(0) var<uniform> lightUniforms : LightUniforms;
@group(2) @binding(1) var uLightCoverTexture : texture_2d<f32>;
@group(2) @binding(2) var uLightCoverSampler : sampler;
${
  backdrop
    ? '@group(2) @binding(3) var uLightBackdropTexture : texture_2d<f32>;\n@group(2) @binding(4) var uLightBackdropSampler : sampler;'
    : ''
}

struct VSOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) vUV: vec2<f32>,
  @location(1) vView: vec2<f32>,
};

@vertex
fn mainVert(
  @location(0) aPosition: vec2<f32>,
  @location(1) aUV: vec2<f32>,
) -> VSOutput {
  var out: VSOutput;
  out.vUV = aUV;
  out.vView = aPosition * lightUniforms.uLightView.xy + lightUniforms.uLightView.zw;
  let mvp = globalUniforms.uProjectionMatrix * globalUniforms.uWorldTransformMatrix * localUniforms.uTransformMatrix;
  let clip = (mvp * vec3<f32>(aPosition, 1.0)).xy;
  out.position = vec4<f32>(clip, 0.0, 1.0);
  return out;
}

const TAU: f32 = 6.28318530718;

fn hash21(p_in: vec2<f32>) -> f32 {
  var p = fract(p_in * vec2<f32>(123.34, 456.21));
  p += vec2<f32>(dot(p, p + vec2<f32>(45.32)));
  return fract(p.x * p.y);
}

fn vnoise(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2<f32>(3.0) - 2.0 * f);
  let a = hash21(i);
  let b = hash21(i + vec2<f32>(1.0, 0.0));
  let c = hash21(i + vec2<f32>(0.0, 1.0));
  let d = hash21(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn fbm(p: vec2<f32>, quality: f32) -> f32 {
  var v = vnoise(p);
  if (quality > 1.5) {
    v = v * 0.65 + vnoise(p * 2.13 + vec2<f32>(3.7, 1.9)) * 0.35;
  }
  return v;
}

fn hsv2rgb(c: vec3<f32>) -> vec3<f32> {
  let K = vec4<f32>(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  let p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, vec3<f32>(0.0), vec3<f32>(1.0)), c.y);
}

fn rgb2hsv(c: vec3<f32>) -> vec3<f32> {
  let K = vec4<f32>(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  let p = mix(vec4<f32>(c.bg, K.wz), vec4<f32>(c.gb, K.xy), step(c.b, c.g));
  let q = mix(vec4<f32>(p.xyw, c.r), vec4<f32>(c.r, p.yzx), step(p.x, c.r));
  let d = q.x - min(q.w, q.y);
  let e = 1.0e-5;
  return vec3<f32>(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

fn hexDist(p_in: vec2<f32>) -> f32 {
  let p = abs(p_in);
  return max(dot(p, normalize(vec2<f32>(1.0, 1.7320508))), p.x);
}

fn hexGrid(uv: vec2<f32>) -> f32 {
  let r = vec2<f32>(1.0, 1.7320508);
  let h = r * 0.5;
  let a = uv - r * floor(uv / r) - h;
  let b = (uv - h) - r * floor((uv - h) / r) - h;
  let gv = select(b, a, dot(a, a) < dot(b, b));
  let edge = 0.5 - hexDist(gv);
  return smoothstep(0.08, 0.015, edge);
}

fn computeFalloff(dist: f32, brightRatio: f32, attenuation: f32) -> f32 {
  if (dist >= 1.0) { return 0.0; }
  let att = clamp(attenuation, 0.02, 1.0);
  let edgeFade = smoothstep(1.0, max(0.0, 1.0 - att * 0.45), dist);
  if (brightRatio >= 0.999) { return edgeFade; }
  let dimSpan = max(0.001, 1.0 - brightRatio);
  let dimT = clamp((dist - brightRatio) / dimSpan, 0.0, 1.0);
  let power = mix(0.45, 2.15, att);
  let dimCurve = pow(1.0 - dimT, power);
  let brightMask = 1.0 - smoothstep(max(0.0, brightRatio - 0.08 * att), brightRatio + 0.08 * att, dist);
  let radial = mix(dimCurve * 0.62, 1.0, brightMask);
  return clamp(radial * edgeFade, 0.0, 1.0);
}

fn applyColorAdjust(col: vec3<f32>, sat: f32, contrast: f32) -> vec3<f32> {
  let lum = dot(col, vec3<f32>(0.299, 0.587, 0.114));
  var c = mix(vec3<f32>(lum), col, clamp(1.0 + sat, 0.0, 2.0));
  c = (c - vec3<f32>(0.5)) * clamp(1.0 + contrast * 0.75, 0.25, 2.0) + vec3<f32>(0.5);
  return clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));
}

// Strength of the glow over the light's area: Internal Halo flares inside the bright radius, External Halo
// makes a ring in the dim one, Natural Light grows with the darkness of the scene.
fn techniqueGlow(technique: i32, dist: f32, brightRatio: f32, darknessLevel: f32) -> f32 {
  if (technique == 2 || technique == 5) {
    return 0.55 + 1.65 * (1.0 - smoothstep(0.0, max(brightRatio, 0.05), dist));
  }
  if (technique == 3 || technique == 6) {
    let ringStart = brightRatio * 0.5;
    let ringPeak = max(mix(brightRatio, 1.0, 0.35), ringStart + 0.05);
    return 0.3 + 2.1 * smoothstep(ringStart, ringPeak, dist);
  }
  if (technique == 10) { return darknessLevel; }
  return 1.0;
}

// Per-channel multiplier of the scene (0..2) as premultiplied output for the 'multiply' blend mode:
// dst * src + dst * (1 - alpha) = dst * m.
fn encodeSceneMultiplier(m: vec3<f32>) -> vec4<f32> {
  let c = clamp(m, vec3<f32>(0.0), vec3<f32>(2.0));
  let keep = min(1.0, min(c.r, min(c.g, c.b)));
  return vec4<f32>(c - vec3<f32>(keep), 1.0 - keep);
}

@fragment
fn mainFrag(
  @location(0) vUV: vec2<f32>,
  @location(1) vView: vec2<f32>,
) -> @location(0) vec4<f32> {
  let dist = length(vUV);
  if (dist > 1.005) { discard; }
  if (lightUniforms.uLightTechnique.w > 0.5
    && textureSampleLevel(uLightCoverTexture, uLightCoverSampler, vView, 0.0).r * 255.0
      > lightUniforms.uLightTechnique.z + 0.5) { discard; }

  let brightRatio = clamp(lightUniforms.uLightRadii.x, 0.0, 1.0);
  let attenuation = clamp(lightUniforms.uLightRadii.y, 0.0, 1.0);
  let luminosity = clamp(lightUniforms.uLightRadii.z, -1.0, 1.0);
  let shadows = clamp(lightUniforms.uLightRadii.w, 0.0, 1.0);
  let sat = lightUniforms.uLightColorMod.x;
  let contrast = lightUniforms.uLightColorMod.y;
  let passMode = lightUniforms.uLightColorMod.z;
  let quality = lightUniforms.uLightColorMod.w;

  let timeSec = lightUniforms.uLightAnim.x;
  let animId = i32(lightUniforms.uLightAnim.y + 0.5);
  let speed = lightUniforms.uLightAnim.z;
  let intensity = lightUniforms.uLightAnim.w;
  let dirSign = lightUniforms.uLightAnimExtra.x;
  let seed = lightUniforms.uLightAnimExtra.z;

  var coneMask: f32 = 1.0;
  if (lightUniforms.uLightCone.w > 0.5 && dist > 0.005) {
    let n = vUV / dist;
    let cosA = dot(n, lightUniforms.uLightCone.yz);
    coneMask = smoothstep(lightUniforms.uLightCone.x - 0.05, lightUniforms.uLightCone.x + 0.03, cosA);
    if (coneMask <= 0.001) { discard; }
  }

  let animated = (quality > 0.5 && animId > 0 && speed > 0.01 && intensity > 0.01);
  let t = timeSec * (speed * 0.55) * dirSign + seed * 0.17;
  let amp = clamp(intensity / 10.0, 0.05, 1.0);
  let angle = atan2(vUV.y, vUV.x);

  var animBoost: f32 = 1.0;
  var pattern: f32 = 0.0;
  var tint: vec3<f32> = lightUniforms.uLightColor.rgb;
  var distMod: f32 = dist;

  if (animated) {
    switch (animId) {
      case 1: {
        let f1 = sin(t * 6.7) * 0.5 + sin(t * 14.3 + 1.2) * 0.3 + cos(t * 9.9) * 0.2;
        let n = fbm(vUV * 4.5 + vec2<f32>(t * 0.9, -t * 1.3), quality);
        distMod = dist * (1.0 - f1 * 0.04 * amp);
        animBoost = 1.0 + (f1 * 0.14 + (n - 0.5) * 0.28) * amp;
        pattern = ((n - 0.35) * 0.45 + (1.0 - dist) * 0.22) * amp;
        tint = mix(tint, vec3<f32>(1.0, 0.68, 0.26), clamp(0.24 * amp * (0.5 + f1 * 0.5), 0.0, 0.4));
      }
      case 2: {
        let p = sin(t * 2.4);
        distMod = dist * (1.0 - p * 0.06 * amp);
        animBoost = 1.0 + p * 0.26 * amp;
      }
      case 3: {
        var hsv = rgb2hsv(max(tint, vec3<f32>(0.05)));
        hsv.x = fract(hsv.x + t * 0.14);
        hsv.y = max(hsv.y, 0.65);
        tint = mix(tint, hsv2rgb(hsv), amp);
      }
      case 4: {
        let w = 0.5 + 0.5 * sin(dist * 18.0 - t * 4.5);
        animBoost = mix(1.0, 0.75 + 0.55 * w, amp);
        pattern = (w - 0.5) * 0.45 * amp;
      }
      case 5: {
        let n = fbm(vUV * 3.2 + vec2<f32>(t * 0.35, -t * 0.22), quality);
        let n2 = fbm(vUV * 5.6 - vec2<f32>(t * 0.25, t * 0.31), quality);
        let cloud = mix(n, n2, 0.5);
        animBoost = mix(1.0, 0.65 + 0.75 * cloud, amp);
        pattern = (cloud - 0.45) * 0.55 * amp;
      }
      case 6: {
        let rays = 0.5 + 0.5 * cos(angle * 10.0 - t * 1.4);
        let rays2 = 0.5 + 0.5 * cos(angle * 5.0 + t * 0.8);
        let beam = pow(mix(rays, rays2, 0.4), 1.6);
        animBoost = mix(1.0, 0.65 + 0.75 * beam, amp);
        pattern = beam * 0.48 * amp * (1.0 - dist * 0.4);
      }
      case 7: {
        let rim = smoothstep(0.68, 0.94, dist) * (1.0 - smoothstep(0.95, 1.0, dist));
        let ripple = 0.5 + 0.5 * sin(angle * 6.0 + t * 2.5);
        animBoost = mix(1.0, 0.75 + 0.35 * ripple, amp * 0.6);
        pattern = rim * (0.75 + 0.35 * ripple) * amp;
      }
      case 8: {
        let ring = pow(0.5 + 0.5 * sin(dist * 24.0 - t * 5.5), 4.0);
        animBoost = 1.0 + ring * 0.35 * amp;
        pattern = ring * 0.6 * amp;
      }
      case 9: {
        let hx = hexGrid(vUV * 7.5);
        let sweep = 0.5 + 0.5 * sin(dist * 10.0 - t * 3.2);
        pattern = hx * (0.35 + 0.65 * sweep) * amp;
        animBoost = 1.0 + hx * 0.25 * amp;
      }
      case 10: {
        let n = fbm(vec2<f32>(vUV.x * 3.5 + sin(t + vUV.y * 4.0) * 0.4, vUV.y * 3.5 - t * 0.7), quality);
        let wisp = smoothstep(0.32, 0.78, n);
        animBoost = mix(1.0, 0.55 + 0.8 * wisp, amp);
        pattern = wisp * 0.5 * amp;
      }
      case 11: {
        let e1 = vnoise(vUV * 12.0 + vec2<f32>(t * 2.8, -t * 2.2));
        let e2 = vnoise(vUV * 18.0 - vec2<f32>(t * 3.4, t * 1.9));
        let bolt = smoothstep(0.55, 0.85, abs(e1 - e2) * 2.2 + 0.35);
        animBoost = 1.0 + (bolt - 0.3) * 0.45 * amp;
        pattern = bolt * 0.65 * amp;
      }
      case 12: {
        let warp = vec2<f32>(fbm(vUV * 3.0 + vec2<f32>(t * 0.5), quality), fbm(vUV * 3.0 - vec2<f32>(t * 0.4) + vec2<f32>(4.1), quality));
        let r = fbm(vUV * 4.5 + warp * 1.8 - vec2<f32>(t * 0.6), quality);
        animBoost = mix(1.0, 0.55 + 0.9 * r, amp);
        pattern = (r - 0.35) * 0.65 * amp;
      }
      case 13: {
        let swirl = 0.5 + 0.5 * sin(angle * 4.0 + (1.0 - dist) * 14.0 - t * 3.5);
        let core = smoothstep(0.18, 0.52, dist);
        let ring = smoothstep(0.32, 0.55, dist) * (1.0 - smoothstep(0.62, 0.88, dist));
        animBoost = mix(1.0, core * (0.75 + 0.4 * swirl), amp);
        pattern = ring * (0.5 + 0.5 * swirl) * amp;
      }
      case 14: {
        let spiral = 0.5 + 0.5 * sin(angle * 5.0 + dist * 16.0 - t * 4.2);
        let arm = pow(spiral, 1.8);
        animBoost = mix(1.0, 0.68 + 0.65 * arm, amp);
        pattern = arm * 0.55 * amp;
      }
      case 15: {
        let wobble = sin(angle * 3.0 + t * 1.7) * 0.14;
        let w = 0.5 + 0.5 * sin((dist + wobble) * 16.0 - t * 3.4);
        animBoost = mix(1.0, 0.65 + 0.7 * w, amp);
        pattern = w * 0.5 * amp;
      }
      case 16: {
        let hue = fract(angle / TAU + dist * 0.85 - t * 0.25);
        tint = mix(tint, hsv2rgb(vec3<f32>(hue, 0.88, 1.0)), amp);
        pattern = 0.32 * amp;
      }
      case 17: {
        let hue = fract(dist * 1.6 - t * 0.32);
        tint = mix(tint, hsv2rgb(vec3<f32>(hue, 0.88, 1.0)), amp);
        pattern = 0.32 * amp;
      }
      case 18: {
        let cell = floor(vUV * 9.0);
        let local = fract(vUV * 9.0) - vec2<f32>(0.5);
        let h = hash21(cell);
        let drift = vec2<f32>(sin(t * 1.4 + h * TAU), cos(t * 1.7 + h * 11.3)) * 0.28;
        let dSpark = length(local - drift);
        let twinkle = 0.5 + 0.5 * sin(t * 3.8 + h * 25.0);
        let spark = smoothstep(0.16, 0.02, dSpark) * twinkle * step(0.45, h);
        let fairyHue = hsv2rgb(vec3<f32>(fract(h + t * 0.08), 0.72, 1.0));
        tint = mix(tint, fairyHue, clamp(spark * 0.85, 0.0, 0.85));
        pattern = spark * 0.9 * amp;
      }
      case 19: {
        let g = abs(fract(vUV * 8.0 - vec2<f32>(0.5)) - vec2<f32>(0.5));
        let line = 1.0 - smoothstep(0.03, 0.08, min(g.x, g.y));
        let pulseG = 0.5 + 0.5 * sin(dist * 10.0 - t * 3.0);
        pattern = line * (0.35 + 0.65 * pulseG) * amp;
        animBoost = 1.0 + line * 0.2 * amp;
      }
      case 20: {
        let cell = floor(vUV * 13.0);
        let local = fract(vUV * 13.0) - vec2<f32>(0.5);
        let h = hash21(cell);
        let pos = (vec2<f32>(h, hash21(cell + vec2<f32>(17.3))) - vec2<f32>(0.5)) * 0.65;
        let star = smoothstep(0.14, 0.015, length(local - pos)) * step(0.62, h);
        let tw = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(t * 4.5 + h * 40.0), 2.0);
        pattern = star * tw * 0.95 * amp;
      }
      case 21: {
        let beam = pow(abs(cos(angle - t * 1.4)), 6.0);
        animBoost = mix(1.0, 0.38 + 0.95 * beam, amp);
        pattern = beam * 0.55 * amp;
      }
      case 22: {
        let aRot = angle - t * 2.2;
        let b1 = pow(max(0.0, cos(aRot)), 4.0);
        let b2 = pow(max(0.0, -cos(aRot)), 4.0);
        let sirenCol = vec3<f32>(1.0, 0.16, 0.18) * b1 + vec3<f32>(0.18, 0.48, 1.0) * b2;
        tint = mix(tint, sirenCol, amp);
        animBoost = mix(1.0, 0.45 + 0.85 * max(b1, b2), amp);
        pattern = max(b1, b2) * 0.6 * amp;
      }
      case 23: {
        let s1 = fbm(vUV * 3.8 + vec2<f32>(t * 0.28, t * 0.19), quality);
        let s2 = fbm(vUV * 6.5 - vec2<f32>(t * 0.21, -t * 0.26), quality);
        let smoke = smoothstep(0.28, 0.76, mix(s1, s2, 0.45));
        animBoost = mix(1.0, 0.55 + 0.65 * smoke, amp);
        pattern = (smoke - 0.3) * 0.5 * amp;
      }
      case 24: {
        let gust = smoothstep(0.2, 0.8, vnoise(vec2<f32>(t * 1.6, seed * 0.37)));
        let shiver = vnoise(vec2<f32>(t * 7.0, seed * 0.61 + 9.0)) - 0.5;
        distMod = dist * (1.0 + (1.0 - gust) * 0.16 * amp);
        animBoost = 1.0 + ((gust - 0.75) * 0.6 + shiver * 0.18) * amp;
      }
      case 25: {
        let swirl = angle + (1.0 - dist) * 2.4 - t * 0.35;
        let at = vec2<f32>(cos(swirl), sin(swirl)) * dist * 3.4;
        let g = fbm(at + vec2<f32>(fbm(at * 1.4 + vec2<f32>(t * 0.2), quality) * 1.6), quality);
        let wisp = smoothstep(0.3, 0.75, g) * (0.35 + 0.65 * dist);
        animBoost = mix(1.0, 0.7 + 0.5 * wisp, amp);
        pattern = (wisp - 0.25) * 0.8 * amp;
      }
      case 26: {
        let s1 = fbm(vUV * 2.6 + vec2<f32>(t * 0.16, -t * 0.1), quality);
        let s2 = fbm(vUV * 5.2 + vec2<f32>(s1 * 1.5 - t * 0.12, t * 0.14), quality);
        let smoke = smoothstep(0.22, 0.8, mix(s1, s2, 0.5));
        animBoost = mix(1.0, 0.7 + 0.45 * smoke, amp);
        pattern = (smoke - 0.4) * 0.95 * amp;
      }
      case 27: {
        distMod = dist * (1.08 - timeSec * 0.16);
        animBoost = 0.7 + timeSec * 0.5;
      }
      default: {}
    }
  }

  let radial = computeFalloff(distMod, brightRatio, attenuation) * coneMask;
  if (radial <= 0.001) { discard; }

  if (passMode < 0.5) {
    let lumScale = clamp(0.65 + luminosity * 0.65, 0.15, 1.2);
    let shadowDamp = 1.0 - shadows * 0.35 * dist;
    let lightStrength = clamp(radial * animBoost * lumScale * shadowDamp, 0.0, 1.0);
    let illumCol = mix(vec3<f32>(1.0), max(tint, vec3<f32>(0.32)), 0.38);
    return vec4<f32>(illumCol * lightStrength, lightStrength);
  } else if (passMode < 1.5) {
    let adj = applyColorAdjust(tint, sat, contrast);
    let lumBoost = clamp(0.75 + luminosity * 0.45, 0.25, 1.25);
    let baseTint = 0.36 * animBoost;
    let patternGlow = max(0.0, pattern) * 0.78;
    let strength = lightUniforms.uLightColor.a * radial * (baseTint + patternGlow) * lumBoost;
    let technique = i32(lightUniforms.uLightTechnique.x + 0.5);
    let glow = techniqueGlow(technique, dist, brightRatio, clamp(lightUniforms.uLightTechnique.y, 0.0, 1.0));
    let burn = technique >= 4 && technique <= 6;
    let one = vec3<f32>(1.0);
${
  backdrop
    ? `
    let base = textureSampleLevel(uLightBackdropTexture, uLightBackdropSampler, vView, 0.0).rgb;
    let lum = sqrt(dot(base * base, vec3<f32>(0.299, 0.587, 0.114)));
    if (burn) {
      let burned = one - min(one, (one - base) / clamp(adj * 0.85, vec3<f32>(0.2), one));
      let ratio = burned / max(base, vec3<f32>(0.04)) + adj * smoothstep(0.55, 0.9, lum) * 0.6;
      let m = mix(one, ratio, clamp(strength * glow * 1.6, 0.0, 1.0));
      return encodeSceneMultiplier(m * (one + adj * strength * max(0.0, glow - 1.0)));
    }
    let inv = 1.0 - lum;
    var reflected = 2.0 * lum;
    if (technique == 0) { reflected = 1.0; }
    else if (technique == 7) { reflected = 2.2 * lum * smoothstep(0.2, 0.6, lum); }
    else if (technique == 8) { reflected = 2.4 * lum * smoothstep(0.45, 0.85, lum); }
    else if (technique == 9) { reflected = 2.2 * inv * smoothstep(0.2, 0.6, inv); }
    let s = clamp(strength * glow * reflected, 0.0, 0.85);
    return vec4<f32>(adj * s, s);`
    : `
    if (burn) {
      let m = mix(one, adj * 0.85, clamp(strength * glow * 1.6, 0.0, 1.0));
      return encodeSceneMultiplier(m * (one + adj * strength * max(0.0, glow - 1.0)));
    }
    if (technique == 0 || technique == 9) {
      let s = clamp(strength, 0.0, 0.68);
      return vec4<f32>(adj * s, s);
    }
    var gain = 1.0;
    if (technique == 7) { gain = 0.75; }
    else if (technique == 8) { gain = 0.5; }
    return vec4<f32>(clamp(adj * strength * glow * gain, vec3<f32>(0.0), one), 0.0);`
}
  } else {
    let darkPattern = select(1.0, clamp(0.82 + pattern * 0.45, 0.62, 1.0), animated);
    let darkAlpha = clamp(lightUniforms.uLightColor.a * radial * darkPattern, 0.0, 0.98);
    let darkCol = mix(vec3<f32>(0.02, 0.015, 0.045), tint * 0.35, clamp(pattern + 0.15, 0.0, 0.5));
    return vec4<f32>(darkCol * darkAlpha, darkAlpha);
  }
}
`;

const LIGHT_FRAGMENT_GLSL = lightFragmentGlsl(false);
const LIGHT_SHADER_WGSL = lightShaderWgsl(false);
/** The same shaders reading the picture under the light (coloration techniques; never used in `eco`). */
const BACKDROP_FRAGMENT_GLSL = lightFragmentGlsl(true);
const BACKDROP_SHADER_WGSL = lightShaderWgsl(true);

let sharedGlProgram: GlProgram | null = null;
let sharedGpuProgram: GpuProgram | null = null;

export function getSharedLightGlProgram(): GlProgram {
  if (!sharedGlProgram) {
    sharedGlProgram = GlProgram.from({
      name: 'delve-light-gl',
      vertex: LIGHT_VERTEX_GLSL,
      fragment: LIGHT_FRAGMENT_GLSL,
    });
  }
  return sharedGlProgram;
}

export function getSharedLightGpuProgram(): GpuProgram {
  if (!sharedGpuProgram) {
    sharedGpuProgram = GpuProgram.from({
      name: 'delve-light-gpu',
      vertex: {
        source: LIGHT_SHADER_WGSL,
        entryPoint: 'mainVert',
      },
      fragment: {
        source: LIGHT_SHADER_WGSL,
        entryPoint: 'mainFrag',
      },
    });
  }
  return sharedGpuProgram;
}

let sharedBackdropGlProgram: GlProgram | null = null;
let sharedBackdropGpuProgram: GpuProgram | null = null;

function getSharedBackdropGlProgram(): GlProgram {
  sharedBackdropGlProgram ??= GlProgram.from({
    name: 'delve-light-backdrop-gl',
    vertex: LIGHT_VERTEX_GLSL,
    fragment: BACKDROP_FRAGMENT_GLSL,
  });
  return sharedBackdropGlProgram;
}

function getSharedBackdropGpuProgram(): GpuProgram {
  sharedBackdropGpuProgram ??= GpuProgram.from({
    name: 'delve-light-backdrop-gpu',
    vertex: { source: BACKDROP_SHADER_WGSL, entryPoint: 'mainVert' },
    fragment: { source: BACKDROP_SHADER_WGSL, entryPoint: 'mainFrag' },
  });
  return sharedBackdropGpuProgram;
}

export const LIGHT_SHADER_SOURCES = {
  vertexGlsl: LIGHT_VERTEX_GLSL,
  fragmentGlsl: LIGHT_FRAGMENT_GLSL,
  wgsl: LIGHT_SHADER_WGSL,
  backdropFragmentGlsl: BACKDROP_FRAGMENT_GLSL,
  backdropWgsl: BACKDROP_SHADER_WGSL,
} as const;

export interface LightUniformBundle {
  uniforms: UniformGroup;
  uLightColor: Float32Array;
  uLightRadii: Float32Array;
  uLightColorMod: Float32Array;
  uLightAnim: Float32Array;
  uLightAnimExtra: Float32Array;
  uLightCone: Float32Array;
  uLightTechnique: Float32Array;
  /** World to the textures of the size of the viewport: (scaleX, scaleY, offsetX, offsetY). */
  uLightView: Float32Array;
}

export interface LightShaderInstance extends LightUniformBundle {
  shader: Shader;
}

/**
 * Creates the packed `UniformGroup` for one light source (pure JS, works in Node tests without WebGL).
 */
export function createLightUniformGroup(): LightUniformBundle {
  const uLightColor = new Float32Array([1, 0.82, 0.55, 0.5]);
  const uLightRadii = new Float32Array([0.5, 0.5, 0.5, 0]);
  const uLightColorMod = new Float32Array([0, 0, 0, 1]);
  const uLightAnim = new Float32Array([0, 0, 5, 5]);
  const uLightAnimExtra = new Float32Array([1, 0, 0, 0]);
  const uLightCone = new Float32Array([-1, 0, -1, 0]);
  const uLightTechnique = new Float32Array([0, 0, 0, 0]);
  const uLightView = new Float32Array([0, 0, 0, 0]);

  const uniforms = new UniformGroup({
    uLightColor: { value: uLightColor, type: 'vec4<f32>' },
    uLightRadii: { value: uLightRadii, type: 'vec4<f32>' },
    uLightColorMod: { value: uLightColorMod, type: 'vec4<f32>' },
    uLightAnim: { value: uLightAnim, type: 'vec4<f32>' },
    uLightAnimExtra: { value: uLightAnimExtra, type: 'vec4<f32>' },
    uLightCone: { value: uLightCone, type: 'vec4<f32>' },
    uLightTechnique: { value: uLightTechnique, type: 'vec4<f32>' },
    uLightView: { value: uLightView, type: 'vec4<f32>' },
  });

  return {
    uniforms,
    uLightColor,
    uLightRadii,
    uLightColorMod,
    uLightAnim,
    uLightAnimExtra,
    uLightCone,
    uLightTechnique,
    uLightView,
  };
}

/**
 * Creates a per-light PixiJS v8 Shader sharing the single precompiled GLSL + WGSL program. `cover` holds the
 * roofs that lights below them do not reach.
 */
export function createLightShaderInstance(
  cover: TextureSource = Texture.WHITE.source,
): LightShaderInstance {
  const bundle = createLightUniformGroup();

  const shader = new Shader({
    glProgram: getSharedLightGlProgram(),
    gpuProgram: getSharedLightGpuProgram(),
    resources: {
      lightUniforms: bundle.uniforms,
      uLightCoverTexture: cover,
      uLightCoverSampler: cover.style,
    },
  });

  return {
    shader,
    ...bundle,
  };
}

/** Coloration shader that also samples the scene under the light (`backdrop`, same size as the viewport). */
export function createBackdropLightShaderInstance(
  backdrop: TextureSource,
  cover: TextureSource = Texture.WHITE.source,
): LightShaderInstance {
  const bundle = createLightUniformGroup();
  const shader = new Shader({
    glProgram: getSharedBackdropGlProgram(),
    gpuProgram: getSharedBackdropGpuProgram(),
    resources: {
      lightUniforms: bundle.uniforms,
      uLightCoverTexture: cover,
      uLightCoverSampler: cover.style,
      uLightBackdropTexture: backdrop,
      uLightBackdropSampler: backdrop.style,
    },
  });
  return { shader, ...bundle };
}
