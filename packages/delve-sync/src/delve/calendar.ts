import type { DelveCalendarDate } from './types.js';

/**
 * Fantasy calendar date math of the Delve site (`src/data/calendar.ts`), ported 1-in-1 for the subset the
 * VTT needs: absolute day numbers ↔ dates (leap years, intercalary months, optional year zero) and the
 * weekday. The config lives in `entities/{calendarId}.fields.calendar`; only `current` is ever written back.
 *
 * Absolute day number (`dayIndex`) is 0 for year 1, month 1, day 1; earlier dates are negative.
 */
export interface DelveCalendarMonth {
  name: string;
  length: number;
  intercalary?: boolean;
  genitive?: string;
}

export interface DelveCalendarLeap {
  enabled: boolean;
  every: number;
  offset: number;
  month: number;
  amount: number;
}

export interface DelveCalendarConfig {
  months: DelveCalendarMonth[];
  weekdays: string[];
  current: DelveCalendarDate;
  suffix: string;
  startWeekday: number;
  skipYearZero: boolean;
  leap: DelveCalendarLeap;
}

const DEFAULT_MONTHS: ReadonlyArray<[string, string, number]> = [
  ['Январь', 'января', 31],
  ['Февраль', 'февраля', 28],
  ['Март', 'марта', 31],
  ['Апрель', 'апреля', 30],
  ['Май', 'мая', 31],
  ['Июнь', 'июня', 30],
  ['Июль', 'июля', 31],
  ['Август', 'августа', 31],
  ['Сентябрь', 'сентября', 30],
  ['Октябрь', 'октября', 31],
  ['Ноябрь', 'ноября', 30],
  ['Декабрь', 'декабря', 31],
];

export function defaultDelveCalendar(): DelveCalendarConfig {
  return {
    months: DEFAULT_MONTHS.map(([name, genitive, length]) => ({ name, genitive, length })),
    weekdays: ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'],
    current: { year: 1000, month: 1, day: 1 },
    suffix: 'г.',
    startWeekday: 0,
    skipYearZero: true,
    leap: { enabled: true, every: 4, offset: 0, month: 2, amount: 1 },
  };
}

export function mod(a: number, m: number): number {
  return ((a % m) + m) % m;
}

const num = (v: unknown, def: number): number => {
  const n = typeof v === 'string' ? Number(v.trim()) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : def;
};
const int = (v: unknown, def: number): number => Math.trunc(num(v, def));
const bool = (v: unknown, def: boolean): boolean =>
  v === undefined || v === null ? def : v === true || v === 1 || v === '1' || v === 'true';
const arr = (v: unknown): unknown[] => {
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return Object.values(v);
  return [];
};

export function parseDelveDate(s: string | null | undefined): DelveCalendarDate | null {
  const m = /^\s*(-?\d+)-(\d+)-(\d+)\s*$/.exec(s ?? '');
  return m ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) } : null;
}

/** Same coercions as the site's `normalizeCalendar` (null → the default calendar). */
export function normalizeDelveCalendar(raw: unknown): DelveCalendarConfig {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = null;
    }
  }
  const def = defaultDelveCalendar();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Record<string, unknown>;

  let months: DelveCalendarMonth[] = arr(r.months)
    .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === 'object')
    .map((m) => {
      const out: DelveCalendarMonth = {
        name: String(m.name ?? '').trim() || 'Месяц',
        length: Math.max(0, int(m.length, 30)),
      };
      if (m.intercalary === true || m.type === 'intercalary') out.intercalary = true;
      if (typeof m.genitive === 'string' && m.genitive.trim()) out.genitive = m.genitive.trim();
      return out;
    });
  if (!months.length) months = def.months;
  if (!months.some((m) => m.length > 0))
    months = months.map((m, i) => (i === 0 ? { ...m, length: 1 } : m));
  if (months.every((m) => m.intercalary)) {
    months = months.map((m, i) => {
      if (i !== 0) return m;
      const regular: DelveCalendarMonth = { name: m.name, length: m.length };
      if (m.genitive) regular.genitive = m.genitive;
      return regular;
    });
  }

  let weekdays = arr(r.weekdays)
    .map((w) => String(w ?? '').trim())
    .filter(Boolean);
  if (!weekdays.length) weekdays = def.weekdays;

  const l = (r.leap && typeof r.leap === 'object' ? r.leap : {}) as Record<string, unknown>;
  const cfg: DelveCalendarConfig = {
    months,
    weekdays,
    current: { year: 1, month: 1, day: 1 },
    suffix: r.suffix === null || r.suffix === undefined ? '' : String(r.suffix),
    startWeekday: mod(int(r.startWeekday, 0), weekdays.length),
    skipYearZero: bool(r.skipYearZero, false),
    leap: {
      enabled: bool(l.enabled, false),
      every: Math.max(1, int(l.every, 4)),
      offset: int(l.offset, 0),
      month: Math.min(months.length, Math.max(1, int(l.month, 1))),
      amount: int(l.amount, 1),
    },
  };
  const c =
    r.current && typeof r.current === 'object'
      ? (r.current as Record<string, unknown>)
      : typeof r.current === 'string'
        ? (parseDelveDate(r.current) as Record<string, unknown> | null)
        : null;
  cfg.current = clampDelveDate(cfg, {
    year: int(c?.year, 1),
    month: int(c?.month, 1),
    day: int(c?.day, 1),
  });
  return cfg;
}

export function linearYear(cfg: DelveCalendarConfig, year: number): number {
  if (!cfg.skipYearZero) return year;
  return year > 0 ? year : year === 0 ? 1 : year + 1;
}

export function yearFromLinear(cfg: DelveCalendarConfig, l: number): number {
  if (!cfg.skipYearZero) return l;
  return l > 0 ? l : l - 1;
}

export function isLeapYear(cfg: DelveCalendarConfig, year: number): boolean {
  const l = cfg.leap;
  if (!l.enabled || !(l.every >= 1)) return false;
  return mod(year - l.offset, l.every) === 0;
}

function leapCount(cfg: DelveCalendarConfig, a: number, b: number): number {
  const l = cfg.leap;
  if (a > b || !l.enabled || !(l.every >= 1)) return 0;
  let n = Math.floor((b - l.offset) / l.every) - Math.floor((a - 1 - l.offset) / l.every);
  if (cfg.skipYearZero && a <= 0 && b >= 0 && isLeapYear(cfg, 0)) n--;
  return n;
}

function leapMonthIndex(cfg: DelveCalendarConfig): number {
  return Math.min(cfg.months.length, Math.max(1, Math.trunc(cfg.leap.month))) - 1;
}

function monthLen(cfg: DelveCalendarConfig, i: number, leap: boolean): number {
  const m = cfg.months[i];
  if (!m) return 0;
  return Math.max(
    0,
    m.length + (leap && cfg.leap.enabled && i === leapMonthIndex(cfg) ? cfg.leap.amount : 0),
  );
}

export function daysInMonth(cfg: DelveCalendarConfig, year: number, month: number): number {
  return monthLen(cfg, month - 1, isLeapYear(cfg, year));
}

type Kind = 'all' | 'week';

function yearLengths(cfg: DelveCalendarConfig, kind: Kind): { base: number; leap: number } {
  let base = 0;
  let leap = 0;
  for (let i = 0; i < cfg.months.length; i++) {
    if (kind === 'week' && cfg.months[i]!.intercalary) continue;
    base += monthLen(cfg, i, false);
    leap += monthLen(cfg, i, true);
  }
  return { base, leap };
}

function daysBeforeYear(cfg: DelveCalendarConfig, year: number, kind: Kind = 'all'): number {
  const { base, leap } = yearLengths(cfg, kind);
  const extra = leap - base;
  const L = linearYear(cfg, year);
  if (L >= 1) {
    const n = L - 1;
    return n * base + (n > 0 ? leapCount(cfg, 1, n) : 0) * extra;
  }
  const n = 1 - L;
  const leaps = leapCount(cfg, yearFromLinear(cfg, L), yearFromLinear(cfg, 0));
  return -(n * base + leaps * extra);
}

function daysBeforeMonth(
  cfg: DelveCalendarConfig,
  year: number,
  month: number,
  kind: Kind = 'all',
): number {
  const leap = isLeapYear(cfg, year);
  let s = 0;
  const last = Math.min(cfg.months.length, month - 1);
  for (let i = 0; i < last; i++) {
    if (kind === 'week' && cfg.months[i]!.intercalary) continue;
    s += monthLen(cfg, i, leap);
  }
  return s;
}

const clampMonth = (cfg: DelveCalendarConfig, m: number): number =>
  Math.min(cfg.months.length, Math.max(1, Math.trunc(m) || 1));

/** Absolute day number; 0 = year 1, month 1, day 1. */
export function delveDayIndex(cfg: DelveCalendarConfig, date: DelveCalendarDate): number {
  const month = clampMonth(cfg, date.month);
  return (
    daysBeforeYear(cfg, date.year) +
    daysBeforeMonth(cfg, date.year, month) +
    (Math.trunc(date.day) - 1)
  );
}

export function delveDateFromDayIndex(cfg: DelveCalendarConfig, index: number): DelveCalendarDate {
  index = Math.floor(index);
  const { base, leap } = yearLengths(cfg, 'all');
  const l = cfg.leap;
  let avg = base + (l.enabled && l.every >= 1 ? (leap - base) / l.every : 0);
  if (!(avg > 0)) avg = Math.max(base, leap, 1);
  let L = Math.floor(index / avg) + 1;
  let guard = 0;
  while (daysBeforeYear(cfg, yearFromLinear(cfg, L)) > index && guard++ < 100000) L--;
  while (daysBeforeYear(cfg, yearFromLinear(cfg, L + 1)) <= index && guard++ < 100000) L++;
  const year = yearFromLinear(cfg, L);
  let rem = index - daysBeforeYear(cfg, year);
  const isLeap = isLeapYear(cfg, year);
  for (let i = 0; i < cfg.months.length; i++) {
    const dim = monthLen(cfg, i, isLeap);
    if (rem < dim) return { year, month: i + 1, day: rem + 1 };
    rem -= dim;
  }
  const lastMonth = cfg.months.length;
  return { year, month: lastMonth, day: Math.max(1, monthLen(cfg, lastMonth - 1, isLeap)) };
}

export function clampDelveDate(cfg: DelveCalendarConfig, d: DelveCalendarDate): DelveCalendarDate {
  let year = Math.trunc(Number(d.year)) || 0;
  if (cfg.skipYearZero && year === 0) year = 1;
  const month = clampMonth(cfg, Number(d.month));
  const day = Math.min(
    Math.max(1, Math.trunc(Number(d.day)) || 1),
    Math.max(1, daysInMonth(cfg, year, month)),
  );
  return { year, month, day };
}

export function sameDelveDate(a: DelveCalendarDate, b: DelveCalendarDate): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/** Weekday index (0-based) or -1 for days of intercalary months. */
export function delveWeekdayOf(cfg: DelveCalendarConfig, date: DelveCalendarDate): number {
  const month = clampMonth(cfg, date.month);
  if (cfg.months[month - 1]?.intercalary) return -1;
  const w =
    daysBeforeYear(cfg, date.year, 'week') +
    daysBeforeMonth(cfg, date.year, month, 'week') +
    (Math.trunc(date.day) - 1);
  return mod(cfg.startWeekday + w, cfg.weekdays.length);
}

/** «4 января 1203 г.» */
export function formatDelveDate(cfg: DelveCalendarConfig, date: DelveCalendarDate): string {
  const m = cfg.months[clampMonth(cfg, date.month) - 1];
  const monthName = m?.genitive ?? m?.name ?? String(date.month);
  return `${date.day} ${monthName} ${date.year}${cfg.suffix ? ` ${cfg.suffix}` : ''}`;
}
