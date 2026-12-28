import type { SheetRollRequest } from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { stageDamageRoll } from '../combat/afflictions.js';
import { CONDITION_CATALOG } from '../conditions/index.js';
import { stageConditions, stageKeyOf, statusOf, withStatus } from '../effects/afflictionData.js';

export interface StageChange {
  /** Conditions the new stage leaves on the creature: they outlast it. */
  readonly conditions: Record<string, number | true>;
  /** Afflictions that remember what they have put on the creature. */
  readonly items: ItemDocument[];
  readonly rolls: SheetRollRequest[];
}

const afflictionsOf = (actor: ActorDocument): ItemDocument[] =>
  (actor.items ?? []).filter((it) => it.type === 'affliction' && it.system.expired !== true);

/**
 * What a creature goes through as an affliction reaches a stage (`AfflictionPF2e#handleStageChange`): the
 * damage of the stage and the conditions with an end of their own. Those that last as long as the stage
 * are never written down (`ConditionState`). `null` = no affliction has moved.
 */
export function enterStages(
  before: ActorDocument,
  after: ActorDocument,
  locale: 'ru' | 'en',
  isImmune: (slug: string) => boolean,
): StageChange | null {
  const old = new Map(afflictionsOf(before).map((it) => [it.id, it]));
  const reached = afflictionsOf(after).filter((item) => {
    const was = old.get(item.id);
    return !statusOf(item).onset && (!was || stageKeyOf(was) !== stageKeyOf(item));
  });
  if (reached.length === 0) return null;

  const change: StageChange = { conditions: {}, items: [], rolls: [] };
  const stored = (after.system.conditions ?? {}) as Record<string, number | boolean | undefined>;
  for (const item of reached) {
    const { stage, applied } = statusOf(item);
    const marks: Record<string, number> = { ...applied };
    for (const { slug, value, linked } of stageConditions(item).left) {
      if (isImmune(slug)) continue;
      if (!CONDITION_CATALOG[slug].valued) {
        change.conditions[slug] = true;
        continue;
      }
      const current = Number(change.conditions[slug] ?? stored[slug] ?? 0);
      // A milder stage lowers what this affliction itself has done, not what came from elsewhere
      const isOwn = linked && marks[slug] !== undefined && current <= marks[slug];
      change.conditions[slug] = isOwn ? value : Math.max(current, value);
      if (linked) marks[slug] = value;
    }
    if (JSON.stringify(marks) !== JSON.stringify(applied)) {
      change.items.push(withStatus(item, { applied: marks }));
    }
    const damage = stageDamageRoll(item, stage, locale);
    if (damage) change.rolls.push(damage);
  }
  return change;
}
