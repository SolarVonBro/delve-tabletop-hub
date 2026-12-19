import {
  delveDateFromDayIndex,
  delveDayIndex,
  normalizeDelveCalendar,
  type DelveCalendarConfig,
} from '../delve/calendar.js';
import type { DelveCalendarDate, DelveEntity } from '../delve/types.js';

/**
 * Delve world calendar ↔ VTT game time (`WorldDocument.worldTime`, seconds; the day/night cycle of the
 * canvas derives darkness from it). Delve keeps only a date, the VTT also keeps the time of day, so the
 * link remembers an anchor: VTT second `anchorWorldTime` is the start of Delve day `anchorDay`.
 */
export const SECONDS_PER_DAY = 86_400;

export interface CalendarAnchor {
  readonly anchorDay: number;
  /** VTT worldTime (seconds) at 00:00 of `anchorDay`. */
  readonly anchorWorldTime: number;
}

export function calendarConfigOf(entity: DelveEntity): DelveCalendarConfig {
  return normalizeDelveCalendar(entity.fields.calendar ?? null);
}

/** Absolute day of the calendar's current date. */
export function currentCalendarDay(entity: DelveEntity): number {
  const cfg = calendarConfigOf(entity);
  return delveDayIndex(cfg, cfg.current);
}

export const timeOfDay = (worldTime: number): number =>
  ((worldTime % SECONDS_PER_DAY) + SECONDS_PER_DAY) % SECONDS_PER_DAY;

/** First binding: today in Delve = the current VTT day, keeping the VTT time of day. */
export function createCalendarAnchor(day: number, worldTime: number): CalendarAnchor {
  return { anchorDay: day, anchorWorldTime: worldTime - timeOfDay(worldTime) };
}

export function dayOfWorldTime(anchor: CalendarAnchor, worldTime: number): number {
  return anchor.anchorDay + Math.floor((worldTime - anchor.anchorWorldTime) / SECONDS_PER_DAY);
}

/** New VTT time when Delve moved the date: same time of day, the Delve day. */
export function worldTimeForDay(
  anchor: CalendarAnchor,
  day: number,
  currentWorldTime: number,
): number {
  return (
    anchor.anchorWorldTime +
    (day - anchor.anchorDay) * SECONDS_PER_DAY +
    timeOfDay(currentWorldTime)
  );
}

export function dateForDay(entity: DelveEntity, day: number): DelveCalendarDate {
  return delveDateFromDayIndex(calendarConfigOf(entity), day);
}
