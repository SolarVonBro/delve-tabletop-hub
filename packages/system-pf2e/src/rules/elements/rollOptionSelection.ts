/**
 * Shared semantics of `RollOption` suboption selection (`RollOptionRuleElement` of the reference):
 * - an explicit selection that is still available is kept;
 * - otherwise the first available suboption is chosen;
 * - numeric selections are stored in flags as numbers;
 * - flags use the camel-dromedary key of the option.
 */

/** `rapid-evolution-energy-gland` -> `rapidEvolutionEnergyGland`. */
export const rollOptionFlagKey = (option: string): string =>
  option.replace(/-+([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());

/** Fully numeric selections are stored as numbers in `rulesSelections`. */
export const rollOptionFlagValue = (selection: string): string | number =>
  /^\d+$/.test(selection) ? Number(selection) : selection;

export const rollOptionSuboptionList = (
  raw: Readonly<Record<string, unknown>>,
): ReadonlyArray<Readonly<Record<string, unknown>>> =>
  (Array.isArray(raw.suboptions) ? raw.suboptions : []).filter(
    (s): s is Readonly<Record<string, unknown>> =>
      typeof s === 'object' && s !== null && !Array.isArray(s),
  );

export const rollOptionSuboptionValue = (suboption: Readonly<Record<string, unknown>>): string =>
  String(suboption.value ?? '');

export interface RollOptionPickInput {
  /** Values of the suboptions available after predicate filtering, in order. */
  readonly available: readonly string[];
  /** Explicit selection supplied by a runtime toggle map (`suboptionSelections`). */
  readonly externalSelection?: unknown;
  /** Selections written in the sources of the rules of the family, in order. */
  readonly ruleSelections?: readonly unknown[];
  /** Already stored selection of the item, kept when it is valid and still available. */
  readonly storedSelection?: unknown;
}

/**
 * Picks the effective selection: explicit/external/rule selection if available, then a valid stored
 * selection, then the first available suboption. No value is invented when nothing is available.
 */
export function pickRollOptionSelection(input: RollOptionPickInput): string | undefined {
  const available = input.available;
  if (available.length === 0) return undefined;
  const candidates = [
    input.externalSelection,
    ...(input.ruleSelections ?? []),
    input.storedSelection,
  ];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' && typeof candidate !== 'number') continue;
    const value = String(candidate);
    if (available.includes(value)) return value;
  }
  return available[0];
}
