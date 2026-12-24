/** The dice panel above the chat box, after `src/hud/dice.ts` of `pf2e-hud`. */

export const PANEL_DICE = [4, 6, 8, 10, 12, 20, 100] as const;

/** A check that is one click away: a flat check of the game system. */
export interface QuickRoll {
  readonly label: string;
  /** Written on the die. */
  readonly text: string;
}

const ROLL = /^\/(?:r|roll|publicroll|pr|gmroll|gmr|gm|blindroll|broll|br|selfroll|sr) .+/i;
const LAST_INLINE = /\[\[((?:\/r )?[\dd+ -]+)\]\]$/i;

function countDie(formula: string, faces: number): string {
  const die = new RegExp(`(?<!- *|\\d)(\\d+)d${faces}(?!\\d)`, 'i');
  return die.test(formula)
    ? formula.replace(die, (_die, count: string) => `${Number(count) + 1}d${faces}`)
    : `${formula} + 1d${faces}`;
}

/** One die more in the text of the chat box. */
export function addDieToText(text: string, faces: number): string {
  const [last = '', ...before] = text.trimEnd().split('\n').reverse();
  const lines = (line: string): string => [...before.reverse(), line].join('\n');
  if (!text.trim()) return `/r 1d${faces}`;
  if (ROLL.test(last.trim())) return lines(countDie(last.trim(), faces));
  const inline = LAST_INLINE.exec(last);
  return lines(
    inline
      ? `${last.slice(0, inline.index)}[[${countDie(inline[1]!.trim(), faces)}]]`
      : `${last} [[1d${faces}]]`,
  );
}
