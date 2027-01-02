import type { SceneDocument } from '@delve/shared';
import { TIMES_OF_DAY, secondsTo, type WorldClockSettings } from './worldClock';

/** A change of the darkness that everybody sees. */
export interface DarknessStep {
  level: number;
  fadeMs: number;
}

const SECONDS_PER_DAY = 86_400;
/** The light goes this much before dawn and after dusk. */
const TWILIGHT_SECONDS = 30 * 60;
const LIGHT_CURVE = 0.5;
const MAX_FADE_MS = 6_000;
const REVERSE_FADE_MS = 100;

/** Whether the darkness of the scene goes with the time of day (PF2e `darknessSyncedToTime`). */
export const isDarknessSynced = (
  { darknessLock, syncDarkness }: Pick<SceneDocument, 'darknessLock' | 'syncDarkness'>,
  clock: Pick<WorldClockSettings, 'syncDarkness'>,
): boolean =>
  !darknessLock &&
  (syncDarkness === 'enabled' || (syncDarkness === 'default' && clock.syncDarkness));

/** How dark it is at this hour (PF2e `darknessLevelAtTime`). */
export function darknessAt(
  date: Date,
  { dawn, dusk }: Pick<WorldClockSettings, 'dawn' | 'dusk'>,
): number {
  const now = date.getUTCHours() * 3600 + date.getUTCMinutes() * 60 + date.getUTCSeconds();
  const start = dawn[0] * 3600 + dawn[1] * 60 - TWILIGHT_SECONDS;
  const end = dusk[0] * 3600 + dusk[1] * 60 + TWILIGHT_SECONDS;
  const share = Math.min(1, Math.max(0, (now - start) / Math.max(1, end - start)));
  // The sine of a whole half-turn is not quite zero
  const light = Math.max(0, Math.sin(Math.PI * share)) ** LIGHT_CURVE;
  return Math.round((1 - light) * 10_000) / 10_000;
}

/** What the light goes through while the clock goes from one moment to another. */
export function darknessSteps(
  from: Date,
  to: Date,
  settings: WorldClockSettings,
  current: number,
): DarknessStep[] {
  const total = (to.getTime() - from.getTime()) / 1000;
  if (total === 0) return [];
  if (total < 0) return [{ level: darknessAt(to, settings), fadeMs: REVERSE_FADE_MS }];
  // Of a longer time only the last day shows
  const seconds = Math.min(total, SECONDS_PER_DAY);
  const start = new Date(to.getTime() - seconds * 1000);
  const turns = TIMES_OF_DAY.filter((time) => time === 'dawn' || time === 'dusk')
    .map((time) => secondsTo(time, start, settings, false))
    .filter((offset) => offset < seconds)
    .sort((a, b) => a - b);
  return [...turns, seconds].map((offset) => {
    const level = darknessAt(new Date(start.getTime() + offset * 1000), settings);
    const mean = (Math.abs(current - level) * 0.5 + seconds / SECONDS_PER_DAY) / 2;
    return { level, fadeMs: Math.round(Math.min(MAX_FADE_MS, mean * MAX_FADE_MS)) };
  });
}
