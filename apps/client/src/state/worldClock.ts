import type { CalendarRegistration } from '@delve/sdk';

/** The world setting with the look of the clock (PF2e `worldClock`). */
export const WORLD_CLOCK = 'worldClock';

/** Hours and minutes. */
export type ClockTime = readonly [hour: number, minute: number];

export interface WorldClockSettings {
  /** Id of the calendar; `null`: the first one of the game system. */
  calendar: string | null;
  hours: 12 | 24;
  dawn: ClockTime;
  dusk: ClockTime;
  playersCanView: boolean;
  showButton: boolean;
  /** The darkness of scenes goes with the time of day, unless a scene says otherwise. */
  syncDarkness: boolean;
  /** The day the count of the world time starts from, `YYYY-MM-DD`; set when the GM first opens the clock. */
  startedOn: string | null;
}

export const TIMES_OF_DAY = ['dawn', 'noon', 'dusk', 'midnight'] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];

const SECONDS_PER_DAY = 86_400;

const DEFAULTS: WorldClockSettings = {
  calendar: null,
  hours: 24,
  dawn: [4, 58],
  dusk: [18, 34],
  playersCanView: false,
  showButton: true,
  syncDarkness: false,
  startedOn: null,
};

/** The calendar of the Earth is always there. */
export const EARTH_CALENDAR: CalendarRegistration = {
  id: 'CE',
  label: { ru: 'Григорианский календарь', en: 'Gregorian Calendar' },
  yearOffset: 0,
};

const readTime = (raw: unknown, fallback: ClockTime): ClockTime => {
  if (!Array.isArray(raw)) return fallback;
  const [hour, minute] = raw as unknown[];
  const fits = (value: unknown, limit: number): value is number =>
    Number.isInteger(value) && (value as number) >= 0 && (value as number) < limit;
  return fits(hour, 24) && fits(minute, 60) ? [hour, minute] : fallback;
};

export function parseWorldClock(raw: unknown): WorldClockSettings {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const flag = (key: 'playersCanView' | 'showButton' | 'syncDarkness'): boolean =>
    typeof data[key] === 'boolean' ? data[key] : DEFAULTS[key];
  return {
    calendar: typeof data.calendar === 'string' ? data.calendar : null,
    hours: data.hours === 12 ? 12 : 24,
    dawn: readTime(data.dawn, DEFAULTS.dawn),
    dusk: readTime(data.dusk, DEFAULTS.dusk),
    playersCanView: flag('playersCanView'),
    showButton: flag('showButton'),
    syncDarkness: flag('syncDarkness'),
    startedOn:
      typeof data.startedOn === 'string' && !Number.isNaN(Date.parse(data.startedOn))
        ? data.startedOn
        : null,
  };
}

/** The moment of the world as a date in UTC. */
export function clockDate(settings: WorldClockSettings, worldTime: number): Date {
  const start = settings.startedOn ?? new Date().toISOString().slice(0, 10);
  return new Date(Date.parse(start) + worldTime * 1000);
}

export function calendarOf(
  { calendar }: WorldClockSettings,
  calendars: readonly CalendarRegistration[],
): CalendarRegistration {
  return calendars.find(({ id }) => id === calendar) ?? calendars[0] ?? EARTH_CALENDAR;
}

const ordinal = (day: number): string => {
  const suffix = day % 100 > 10 && day % 100 < 14 ? undefined : ['st', 'nd', 'rd'][(day % 10) - 1];
  return `${day}${suffix ?? 'th'}`;
};

export function describeDate(
  date: Date,
  calendar: CalendarRegistration,
  locale: 'ru' | 'en',
): string {
  const { yearOffset, era, months, weekdays } = calendar;
  if (!era)
    return new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' }).format(date);
  const day = date.getUTCDate();
  const year = date.getUTCFullYear() + yearOffset;
  // With the day before it, so that Russian months are in the right case
  const parts = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    weekday: 'long',
    timeZone: 'UTC',
  }).formatToParts(date);
  const real = (type: 'month' | 'weekday'): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  const month = months?.[locale][date.getUTCMonth()] ?? real('month');
  const weekday = weekdays?.[locale][(date.getUTCDay() + 6) % 7] ?? real('weekday');
  return locale === 'ru'
    ? `${weekday}, ${day} ${month} ${year} ${era.ru}`
    : `${weekday}, ${ordinal(day)} of ${month}, ${year} ${era.en}`;
}

export function describeTime(date: Date, hours: 12 | 24, locale: 'ru' | 'en'): string {
  return new Intl.DateTimeFormat(hours === 12 ? 'en-US' : locale, {
    timeStyle: 'medium',
    hourCycle: hours === 12 ? 'h12' : 'h23',
    timeZone: 'UTC',
  }).format(date);
}

/** Seconds to the next time of day, or since the last one with a minus; the same time is a whole day away. */
export function secondsTo(
  target: TimeOfDay,
  date: Date,
  settings: WorldClockSettings,
  back: boolean,
): number {
  const [hour, minute] =
    target === 'dawn'
      ? settings.dawn
      : target === 'dusk'
        ? settings.dusk
        : [target === 'noon' ? 12 : 0, 0];
  const now = date.getUTCHours() * 3600 + date.getUTCMinutes() * 60 + date.getUTCSeconds();
  const forward = (hour * 3600 + minute * 60 - now + SECONDS_PER_DAY) % SECONDS_PER_DAY;
  if (back) return forward - SECONDS_PER_DAY;
  return forward || SECONDS_PER_DAY;
}
