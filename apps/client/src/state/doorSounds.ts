import type { DoorSoundKind } from '@delve/engine';
import { playSoundFile } from './combatSettings';

/** How loud each file is played: they were recorded at different levels. */
const LEVELS = {
  'wood-open': 0.42,
  'wood-close': 0.35,
  'wood-creaky-open': 0.97,
  'wood-creaky-close': 0.46,
  'wood-heavy-open': 0.43,
  'wood-heavy-close': 0.26,
  'wood-slide-open': 0.49,
  'wood-slide-close': 0.87,
  'wood-test': 0.69,
  'metal-open': 0.92,
  'metal-close': 0.82,
  'metal-slide-open': 0.69,
  'metal-slide-close': 0.56,
  'metal-heavy-open': 0.65,
  'metal-heavy-close': 0.4,
  'metal-test': 1,
  'industrial-open': 0.52,
  'industrial-close': 0.74,
  'industrial-creaky-open': 1,
  'jail-open': 0.89,
  'jail-close': 0.7,
  'jail-test': 0.69,
  'modern-open': 0.56,
  'modern-close': 0.62,
  'fast-open': 0.44,
  'fast-close': 0.5,
  'hydraulic-open': 0.46,
  'hydraulic-close': 0.51,
  'forcefield-open': 0.23,
  'forcefield-close': 0.23,
  'signal-lock': 0.97,
  'signal-unlock': 0.89,
  'signal-test': 0.37,
  'stone-open': 0.89,
  'stone-close': 0.86,
  'stone-rocky-open': 1,
  'stone-rocky-close': 1,
  'stone-sandy-open': 1,
  'stone-sandy-close': 1,
  'stone-test': 1,
  'magic-open': 0.58,
  'magic-close': 0.72,
  'magic-wall-open': 1,
  'magic-wall-close': 1,
  'magic-lock': 1,
  'magic-unlock': 1,
  'magic-test': 1,
  'key-lock': 1,
  'key-unlock': 1,
  'key-test': 1,
  'bolt-lock': 0.68,
  'bolt-unlock': 0.88,
} as const;

type SoundFile = keyof typeof LEVELS;
type DoorSoundSet = Readonly<Record<DoorSoundKind, SoundFile>>;

const set = (
  open: SoundFile,
  close: SoundFile,
  lock: 'key' | 'bolt' | 'signal' | 'magic',
  test: SoundFile,
): DoorSoundSet => ({ open, close, lock: `${lock}-lock`, unlock: `${lock}-unlock`, test });

/** `CONFIG.Wall.doorSounds` of Foundry: what a door may sound like. The names are its own. */
export const DOOR_SOUNDS = {
  futuristicFast: set('fast-open', 'fast-close', 'signal', 'signal-test'),
  futuristicHydraulic: set('hydraulic-open', 'hydraulic-close', 'signal', 'signal-test'),
  futuristicForcefield: set('forcefield-open', 'forcefield-close', 'signal', 'signal-test'),
  industrial: set('industrial-open', 'industrial-close', 'bolt', 'metal-test'),
  industrialCreaky: set('industrial-creaky-open', 'industrial-close', 'bolt', 'metal-test'),
  jail: set('jail-open', 'jail-close', 'key', 'jail-test'),
  magicDoor: set('magic-open', 'magic-close', 'magic', 'magic-test'),
  magicWall: set('magic-wall-open', 'magic-wall-close', 'magic', 'magic-test'),
  metal: set('metal-open', 'metal-close', 'key', 'metal-test'),
  slidingMetal: set('metal-slide-open', 'metal-slide-close', 'bolt', 'metal-test'),
  slidingMetalHeavy: set('metal-heavy-open', 'metal-heavy-close', 'bolt', 'metal-test'),
  slidingModern: set('modern-open', 'modern-close', 'signal', 'signal-test'),
  slidingWood: set('wood-slide-open', 'wood-slide-close', 'key', 'wood-test'),
  stoneBasic: set('stone-open', 'stone-close', 'key', 'stone-test'),
  stoneRocky: set('stone-rocky-open', 'stone-rocky-close', 'key', 'stone-test'),
  stoneSandy: set('stone-sandy-open', 'stone-sandy-close', 'key', 'stone-test'),
  woodBasic: set('wood-open', 'wood-close', 'key', 'wood-test'),
  woodCreaky: set('wood-creaky-open', 'wood-creaky-close', 'key', 'wood-test'),
  woodHeavy: set('wood-heavy-open', 'wood-heavy-close', 'bolt', 'wood-test'),
} as const satisfies Readonly<Record<string, DoorSoundSet>>;

export type DoorSoundId = keyof typeof DOOR_SOUNDS;
export const DOOR_SOUND_IDS = Object.keys(DOOR_SOUNDS) as DoorSoundId[];

/** What is heard at a door; a silent one still rattles when it is locked. */
export function doorSoundFile(
  sound: string | null,
  kind: DoorSoundKind,
): { src: string; level: number } | null {
  const files: DoorSoundSet | undefined = DOOR_SOUNDS[sound as DoorSoundId];
  const file = files?.[kind] ?? (kind === 'test' ? 'key-test' : null);
  return file && { src: `sounds/doors/${file}.ogg`, level: LEVELS[file] };
}

export async function playDoorSound(
  sound: string | null,
  kind: DoorSoundKind,
  volume: number,
): Promise<void> {
  const file = doorSoundFile(sound, kind);
  if (file) await playSoundFile(file.src, file.level * volume);
}

/** Pictures of doors that come with the program. */
export const DOOR_PICTURES = ['wood', 'wood-heavy', 'metal', 'jail', 'stone', 'paper'] as const;
export const doorPicture = (name: (typeof DOOR_PICTURES)[number]): string =>
  `canvas/doors/${name}.svg`;
