import type { CustomHealthStatusEntry } from '@delve/engine';

/**
 * Health Status labels shown to players instead of exact HP (`pf2e-hud` `health-status/data.ts`).
 * `entries` are sorted by `marker` (percent, 1-99): a creature gets the entry with the highest
 * marker that its HP percent reaches; 0 HP gives `dead`, full HP gives `full`.
 */
export interface HealthStatusData {
  enabled: boolean;
  dead: string;
  full: string;
  entries: CustomHealthStatusEntry[];
}

export const HEALTH_STATUS_DEFAULT_LABEL = '???';

const DEFAULT_LABELS = {
  ru: ['Без сознания', 'При смерти', 'Тяжело ранен', 'Ранен', 'Слегка ранен', 'Невредим'],
  en: ['Down', 'Near Death', 'Badly Injured', 'Injured', 'Barely Injured', 'Uninjured'],
} as const;

export function defaultHealthStatus(locale: 'ru' | 'en'): HealthStatusData {
  const labels = DEFAULT_LABELS[locale];
  return {
    enabled: true,
    dead: labels[0],
    full: labels[5],
    entries: [1, 25, 50, 75].map((marker, i) => ({ marker, label: labels[i + 1]! })),
  };
}

/** Sorts entries and drops the ones whose marker collides with a neighbour or leaves 1-99. */
export function normalizeHealthEntries(
  entries: readonly CustomHealthStatusEntry[],
): CustomHealthStatusEntry[] {
  const out: CustomHealthStatusEntry[] = [];
  const sorted = entries
    .filter((e) => Number.isFinite(e.marker))
    .map((e) => ({ label: e.label, marker: Math.round(e.marker) }))
    .sort((a, b) => a.marker - b.marker);
  for (const entry of sorted) {
    if (entry.marker < 1 || entry.marker > 99) continue;
    if (out.some((e) => e.marker === entry.marker)) continue;
    out.push(entry);
  }
  return out;
}

function isEntry(value: unknown): value is CustomHealthStatusEntry {
  const v = value as Partial<CustomHealthStatusEntry> | null;
  return Boolean(v) && typeof v!.label === 'string' && typeof v!.marker === 'number';
}

/** Reads the stored world setting; anything missing or broken falls back to the localized defaults. */
export function parseHealthStatus(raw: unknown, locale: 'ru' | 'en'): HealthStatusData {
  const base = defaultHealthStatus(locale);
  if (!raw || typeof raw !== 'object') return base;
  const v = raw as Record<string, unknown>;
  const entries = Array.isArray(v.entries) ? normalizeHealthEntries(v.entries.filter(isEntry)) : null;
  return {
    enabled: typeof v.enabled === 'boolean' ? v.enabled : base.enabled,
    dead: typeof v.dead === 'string' ? v.dead : base.dead,
    full: typeof v.full === 'string' ? v.full : base.full,
    entries:
      entries === null
        ? base.entries
        : entries.length > 0
          ? entries
          : [{ label: HEALTH_STATUS_DEFAULT_LABEL, marker: 50 }],
  };
}

/** Validates pasted JSON; the lowest entry must start at 1 %, otherwise low HP would have no label. */
export function importHealthStatus(json: string): Omit<HealthStatusData, 'enabled'> | null {
  try {
    const v = JSON.parse(json) as Record<string, unknown> | null;
    if (!v || typeof v.dead !== 'string' || typeof v.full !== 'string') return null;
    if (!Array.isArray(v.entries) || !v.entries.every(isEntry)) return null;
    const entries = normalizeHealthEntries(v.entries);
    if (entries[0]?.marker !== 1) return null;
    return { dead: v.dead, full: v.full, entries };
  } catch {
    return null;
  }
}

export function exportHealthStatus(data: HealthStatusData): string {
  return JSON.stringify({ dead: data.dead, full: data.full, entries: data.entries });
}

/** Editor rows, highest marker first, with the allowed range and the marker a new entry would get. */
export function healthStatusRows(entries: readonly CustomHealthStatusEntry[]): Array<
  CustomHealthStatusEntry & { index: number; min: number; max: number; add: number | null }
> {
  return entries
    .map((entry, index) => {
      const previous = entries[index - 1]?.marker ?? 0;
      const next = entries[index + 1]?.marker ?? 100;
      return {
        ...entry,
        index,
        min: previous + 1,
        max: next - 1,
        add: next - entry.marker > 1 ? Math.floor((entry.marker + next) / 2) : null,
      };
    })
    .reverse();
}

/** `computeHealthEstimate` input: `dead` at 0, `full` at 100, entries in between. */
export function healthStatusTiers(data: HealthStatusData): CustomHealthStatusEntry[] {
  return [{ label: data.dead, marker: 0 }, ...data.entries, { label: data.full, marker: 100 }];
}
