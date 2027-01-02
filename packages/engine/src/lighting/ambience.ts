import type { SceneAmbience, SceneDocument } from '@delve/shared';
import { clamp } from '../math/index.js';

export type GlobalLight = SceneDocument['globalLight'];
export type Rgb = readonly [red: number, green: number, blue: number];

/** PF2e `LightLevels`: up to this darkness the scene is brightly lit, then dimly. */
const BRIGHT_UP_TO = 0.25;
/** Foundry `CONFIG.Canvas`: what the night takes from any light, and how much dim light gives. */
const DARKNESS_LIGHT_PENALTY = 0.25;
const DIM_LIGHT = 0.25;

/** Whether a light with such an activation range shines at this darkness. */
export const shinesAt = ({ min, max }: { min: number; max: number }, darkness: number): boolean =>
  darkness >= min && darkness <= max;

export const isGlobalLightOn = (light: GlobalLight, darkness: number): boolean =>
  light.enabled && shinesAt({ min: light.darknessMin, max: light.darknessMax }, darkness);

/** Light everywhere in the scene, without its lamps: 0 none, 0.5 dim, 1 bright. */
export function ambientLightLevel(light: GlobalLight, darkness: number): number {
  if (!isGlobalLightOn(light, darkness)) return 0;
  return light.bright || darkness <= BRIGHT_UP_TO ? 1 : 0.5;
}

const lerp = (from: number, to: number, share: number): number => from + (to - from) * share;

/** The colours of the scene at this darkness: between those of the day and of the night. */
export function ambienceAt(
  { cycle, base, dark }: SceneDocument['environment'],
  darkness: number,
): SceneAmbience {
  if (!cycle) return base;
  // The hue without any strength does not count; between two it goes the shorter way round
  const from = base.intensity > 0 ? base.hue : dark.hue;
  const to = dark.intensity > 0 ? dark.hue : base.hue;
  const turn = ((((to - from) % 360) + 540) % 360) - 180;
  return {
    hue: (from + turn * darkness + 360) % 360,
    intensity: lerp(base.intensity, dark.intensity, darkness),
    luminosity: lerp(base.luminosity, dark.luminosity, darkness),
    saturation: lerp(base.saturation, dark.saturation, darkness),
    shadows: lerp(base.shadows, dark.shadows, darkness),
  };
}

/** A pure colour of the circle, each channel 0..1. */
function pureColor(hue: number): Rgb {
  const channel = (shift: number): number => {
    const k = (shift + hue / 60) % 6;
    return 1 - clamp(Math.min(k, 4 - k), 0, 1);
  };
  return [channel(5), channel(3), channel(1)];
}

/** What the map is multiplied by where no lamp shines. */
export function ambientColor(input: {
  darkness: number;
  /** `null` while it does not shine. */
  globalLight: GlobalLight | null;
  ambience: SceneAmbience;
  /** The colour of full darkness. */
  night: Rgb;
}): Rgb {
  const { darkness, globalLight, ambience, night } = input;
  const lit = 1 - DARKNESS_LIGHT_PENALTY * darkness;
  const reach = globalLight?.bright ? 1 : DIM_LIGHT;
  const strength = globalLight ? lerp(reach, 1, globalLight.luminosity) : 0;
  const tint = pureColor(ambience.hue);
  const channel = (index: 0 | 1 | 2): number => {
    let value = lerp(1, night[index], darkness);
    value = lerp(value, Math.max(value, lit), strength);
    value *= lerp(1, tint[index], ambience.intensity);
    value =
      ambience.luminosity < 0
        ? value * (1 + ambience.luminosity)
        : lerp(value, 1, ambience.luminosity);
    return clamp(value, 0.04, 1);
  };
  return [channel(0), channel(1), channel(2)];
}

/** Colour matrix of the map (4 rows of 5) for its saturation, contrast and shadows; `null`: nothing to change. */
export function sceneColorMatrix(look: {
  saturation: number;
  contrast: number;
  shadows: number;
}): number[] | null {
  const saturation = clamp(look.saturation, -1, 1);
  const contrast = clamp(look.contrast, -1, 1);
  const shadows = clamp(look.shadows, 0, 1);
  if (Math.abs(saturation) + Math.abs(contrast) + shadows < 0.005) return null;
  // Shadows raise the point below which everything is black
  const black = shadows * 0.35;
  const scale = (1 + contrast * 0.75) / (1 - black);
  const offset = (0.5 - 0.5 * (1 + contrast * 0.75) - black) / (1 - black);
  const grey = [0.299, 0.587, 0.114];
  const row = (channel: number): number[] => [
    ...grey.map(
      (weight, i) => scale * (weight * -saturation + (i === channel ? 1 + saturation : 0)),
    ),
    0,
    offset,
  ];
  return [...row(0), ...row(1), ...row(2), 0, 0, 0, 1, 0];
}
