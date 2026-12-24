import type { RollInspection, RollInspectionPart } from '@delve/shared';
import type { DamageType } from '../constants/index.js';
import { damageTypeGroup } from '../damage/index.js';

/** Plain options first, then those with a namespace, each in the order of the alphabet. */
const sorted = (options: Iterable<string>): string[] =>
  [...new Set(options)].sort(
    (a, b) => Number(a.includes(':')) - Number(b.includes(':')) || (a < b ? -1 : a > b ? 1 : 0),
  );

/** What the Roll Inspector of `foundryvtt/pf2e` shows about a roll (`ChatContextFlag`). */
export const inspection = (
  type: string,
  domains: Iterable<string>,
  options: Iterable<string>,
  postRoll: readonly string[] = [],
): RollInspection => ({
  type,
  domains: [...new Set(domains)].sort().join('\n'),
  options: sorted(options).join('\n'),
  ...(postRoll.length > 0 ? { postRoll: postRoll.join('\n') } : {}),
});

/** Bonuses and penalties are named by their sign, the rest are plain modifiers. */
function kindOf({ kind, type = 'untyped', value }: RollInspectionPart): string {
  if (kind === 'dice') return 'dice';
  if (Number(value) < 0 && type !== 'ability') return 'penalty';
  return ['circumstance', 'item', 'potency', 'proficiency', 'status'].includes(type) ? 'bonus' : 'modifier';
}

/** `getRollOptions` of modifiers and damage dice: what a `DamageAlteration` may ask about. */
export function partOptions(part: RollInspectionPart, domains: readonly string[]): string[] {
  const kind = kindOf(part);
  const kinds = ['damage', 'healing'].filter((name) => domains.some((d) => new RegExp(`\\b${name}$`).test(d)));
  const group = part.damageType ? damageTypeGroup(part.damageType as DamageType) : null;
  const about = [
    ...(part.damageType ? [`type:${part.damageType}`] : []),
    ...(group ? [`category:${group}`] : []),
    ...(part.category ? [`category:${part.category}`] : []),
  ];
  const [, number, faces] = /(\d+)(d\d+)/.exec(part.value) ?? [];
  return sorted([
    `${kind}:slug:${part.slug}`,
    ...(part.kind === 'dice'
      ? [...(number ? [`dice:number:${number}`, `dice:faces:${faces}`] : [])]
      : [`${kind}:type:${part.type ?? 'untyped'}`, `${kind}:value:${Number(part.value)}`]),
    ...kinds.flatMap((name) => [
      name,
      `${kind}:${name}`,
      ...about.flatMap((option) => [`${name}:${option}`, `${kind}:${name}:${option}`]),
    ]),
  ]);
}
