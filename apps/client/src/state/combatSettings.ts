import type { CombatDocument, CombatantDocument } from '@delve/shared';
import { DEFAULT_TURN_MARKER, resolveEngineAssetUrl, type TurnMarkerSettings } from '@delve/engine';

/** World settings of the combat tracker that are edited in its own window. */
export const COMBAT_TURN_MARKER = 'combatTurnMarker';
export const COMBAT_SOUNDS = 'combatSounds';
export const COMBAT_RESOURCE = 'combatResource';

/** Moments of Foundry's combat themes; every one has a file of the world or stays silent. */
export const COMBAT_SOUND_EVENTS = ['startEncounter', 'yourTurn', 'nextUp'] as const;
export type CombatSoundEvent = (typeof COMBAT_SOUND_EVENTS)[number];
export type CombatSounds = Readonly<Record<CombatSoundEvent, string>>;

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

export function parseTurnMarker(value: unknown): TurnMarkerSettings {
  const { enabled, animation, src, disposition } = record(value);
  const known = (['spin', 'pulse', 'spinPulse', 'none'] as const).find((name) => name === animation);
  return {
    enabled: enabled !== false,
    animation: known ?? DEFAULT_TURN_MARKER.animation,
    src: typeof src === 'string' && src ? src : null,
    disposition: disposition === true,
  };
}

export function parseCombatSounds(value: unknown): CombatSounds {
  const sounds = record(value);
  const path = (event: CombatSoundEvent): string =>
    typeof sounds[event] === 'string' ? sounds[event] : '';
  return { startEncounter: path('startEncounter'), yourTurn: path('yourTurn'), nextUp: path('nextUp') };
}

/**
 * What to announce after a change of the encounter: its beginning to everybody, then to a player their own
 * turn and that they are next.
 */
export function combatSoundEvent(
  before: CombatDocument | null,
  after: CombatDocument | null,
  viewer: {
    readonly isGm: boolean;
    runs(combatant: CombatantDocument): boolean;
    /** Passed over, as the settings have it. */
    skips(combatant: CombatantDocument): boolean;
  },
): CombatSoundEvent | null {
  if (!after?.started || before?.id !== after.id) return null;
  if (!before.started) return 'startEncounter';
  const { combatants, turn, round } = after;
  const acting = turn === null ? undefined : combatants[turn];
  const acted = before.turn === null ? undefined : before.combatants[before.turn];
  if (!acting || viewer.isGm || (acting.id === acted?.id && round === before.round)) return null;
  if (viewer.runs(acting)) return 'yourTurn';
  const following = [...combatants.slice(turn! + 1), ...combatants.slice(0, turn!)];
  const next = following.find((combatant) => !viewer.skips(combatant));
  return next && viewer.runs(next) ? 'nextUp' : null;
}

/** Plays a file of the world once. */
export async function playSoundFile(src: string, volume: number): Promise<void> {
  if (!src || volume <= 0 || typeof Audio === 'undefined') return;
  const url = await resolveEngineAssetUrl(src);
  if (!url) return;
  const audio = new Audio(url);
  audio.volume = Math.min(1, volume);
  // The browser may forbid sound before the first click, and a file may be gone
  await audio.play().catch(() => undefined);
}
