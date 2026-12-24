/** Number typed into a pool field: `12`, `=12`, or relative `+3` / `-3`. `null` = nothing to change. */
export function readPoolInput(input: string, current: number): number | null {
  const raw = input.trim();
  const typed = Number(raw.replace(/^=/, ''));
  if (raw === '' || !Number.isFinite(typed)) return null;
  const next = Math.max(0, Math.trunc(/^[+-]/.test(raw) ? current + typed : typed));
  return next === current ? null : next;
}
