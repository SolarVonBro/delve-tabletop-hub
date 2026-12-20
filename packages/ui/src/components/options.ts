export interface SelectOption<V extends string | number = string> {
  value: V;
  label: string;
  icon?: string;
  description?: string;
  disabled?: boolean;
}

/** Case- and ё-insensitive search key (Russian users type "е" for "ё"). */
export function searchKey(text: string): string {
  return text.toLocaleLowerCase('ru').replace(/ё/g, 'е').trim();
}

/** Options whose label contains every word of the query, labels starting with the query first. */
export function filterOptions<V extends string | number>(
  options: SelectOption<V>[],
  query: string,
): SelectOption<V>[] {
  const q = searchKey(query);
  if (!q) return options;
  const words = q.split(/\s+/);
  const scored: { opt: SelectOption<V>; rank: number; i: number }[] = [];
  options.forEach((opt, i) => {
    const key = searchKey(opt.label);
    if (!words.every((w) => key.includes(w))) return;
    scored.push({ opt, rank: key.startsWith(q) ? 0 : 1, i });
  });
  scored.sort((a, b) => a.rank - b.rank || a.i - b.i);
  return scored.map((s) => s.opt);
}

/** Next enabled index from `from` in `direction`, wrapping; -1 when nothing is enabled. */
export function moveActive<V extends string | number>(
  options: SelectOption<V>[],
  from: number,
  direction: 1 | -1,
): number {
  const n = options.length;
  for (let step = 1; step <= n; step++) {
    const i = (((from + direction * step) % n) + n) % n;
    if (!options[i]!.disabled) return i;
  }
  return -1;
}

/** Typeahead: first enabled option after `from` whose label starts with `prefix`. */
export function typeahead<V extends string | number>(
  options: SelectOption<V>[],
  prefix: string,
  from: number,
): number {
  const p = searchKey(prefix);
  const n = options.length;
  for (let step = 1; step <= n; step++) {
    const i = (from + step) % n;
    const opt = options[i]!;
    if (!opt.disabled && searchKey(opt.label).startsWith(p)) return i;
  }
  return -1;
}
