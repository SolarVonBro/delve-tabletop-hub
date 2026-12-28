import type { ItemDocument } from '@delve/shared';
import { normalizeConditionSlug, type ConditionSlug } from '../conditions/index.js';

/** Stages, onset and progress of a disease, a poison or a curse (`AfflictionSystemData` of `foundryvtt/pf2e`). */

type Raw = Record<string, unknown>;

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
const list = (value: unknown): Raw[] =>
  Array.isArray(value) ? value.filter((it) => typeof it === 'object' && it !== null) : [];
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const int = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;

export interface TimeSpan {
  /** -1 without a limit. */
  readonly value: number;
  readonly unit: string;
}

export type StageDamageCategory = 'precision' | 'persistent' | 'splash';

export interface StageDamage {
  readonly formula: string;
  readonly damageType: string;
  readonly category: StageDamageCategory | null;
}

export interface StageCondition {
  readonly slug: string;
  readonly value: number | null;
  /** The condition goes away together with the stage. */
  readonly linked: boolean;
}

export interface AfflictionStage {
  readonly damage: readonly StageDamage[];
  readonly conditions: readonly StageCondition[];
  readonly effects: readonly { readonly uuid: string }[];
  readonly duration: TimeSpan;
}

export const NEW_STAGE: AfflictionStage = {
  damage: [],
  conditions: [],
  effects: [],
  duration: { value: -1, unit: 'unlimited' },
};

/** The moment something began to be measured. */
export interface EnteredStage {
  /** Stage that is measured (`stageKeyOf`). */
  readonly key: string;
  readonly value: number;
  readonly initiative: number | null;
  /** Its time is over: the creature owes a saving throw. */
  readonly saveDue: boolean;
}

export interface AfflictionStatus {
  /** The onset has not passed yet: the affliction does nothing so far. */
  readonly onset: boolean;
  readonly stage: number;
  /** Successes in a row against a virulent affliction. */
  readonly progress: number;
  /** Times the last stage had to be gone through again. */
  readonly repeats: number;
  readonly entered: EnteredStage | null;
  /** Values of the conditions it has put on the creature that outlast a stage. */
  readonly applied: Readonly<Record<string, number>>;
}

/**
 * Conditions with an end of their own stay when a stage or the whole affliction ends (`EXPIRING_CONDITIONS`).
 */
const LASTING: ReadonlySet<string> = new Set([
  'frightened',
  'sickened',
  'drained',
  'doomed',
  'stunned',
  'unconscious',
]);

const spanOf = (value: unknown): TimeSpan => {
  const { value: length, unit } = rec(value);
  return { value: int(length, -1), unit: text(unit) || 'unlimited' };
};

const CATEGORIES: ReadonlySet<unknown> = new Set(['precision', 'persistent', 'splash']);

export const stagesOf = (item: ItemDocument): AfflictionStage[] =>
  list(item.system.stages).map((stage) => ({
    damage: list(stage.damage).map(({ formula, damageType, category }) => ({
      formula: text(formula),
      damageType: text(damageType) || 'untyped',
      category: CATEGORIES.has(category) ? (category as StageDamageCategory) : null,
    })),
    conditions: list(stage.conditions).map(({ slug, value, linked }) => ({
      slug: text(slug),
      value: typeof value === 'number' ? Math.max(1, Math.trunc(value)) : null,
      linked: linked !== false,
    })),
    effects: list(stage.effects).flatMap(({ uuid }) => (text(uuid) ? [{ uuid: text(uuid) }] : [])),
    duration: spanOf(stage.duration),
  }));

export const maxStageOf = (item: ItemDocument): number => Math.max(1, stagesOf(item).length);

/** How long the affliction waits before its first stage; `null` = it begins at once. */
export function onsetOf(item: ItemDocument): TimeSpan | null {
  const { value, unit } = rec(item.system.onset);
  return text(unit) ? { value: int(value, 1), unit: text(unit) } : null;
}

export function statusOf(item: ItemDocument): AfflictionStatus {
  const status = rec(item.system.status);
  const entered = rec(status.entered);
  return {
    onset: onsetOf(item) !== null && status.onset !== false,
    stage: Math.max(1, Math.min(maxStageOf(item), int(status.stage, 1))),
    progress: Math.max(0, int(status.progress, 0)),
    repeats: Math.max(0, int(status.repeats, 0)),
    entered: text(entered.key)
      ? {
          key: text(entered.key),
          value: Number(entered.value) || 0,
          initiative: typeof entered.initiative === 'number' ? entered.initiative : null,
          saveDue: entered.saveDue === true,
        }
      : null,
    applied: rec(status.applied) as Record<string, number>,
  };
}

export const withStatus = (item: ItemDocument, patch: Partial<AfflictionStatus>): ItemDocument => ({
  ...item,
  system: { ...item.system, status: { ...statusOf(item), ...patch } },
});

const isRunning = (item: ItemDocument): boolean =>
  item.type === 'affliction' && item.system.expired !== true;

/** What the creature is going through now; it changes with every stage, a repeated one as well. */
export function stageKeyOf(item: ItemDocument): string {
  const { onset, stage, repeats } = statusOf(item);
  return onset ? 'onset' : `${stage}:${repeats}`;
}

/** The stage that works on the creature; `null` during the onset and after the end. */
export function activeStageOf(item: ItemDocument): AfflictionStage | null {
  if (!isRunning(item)) return null;
  const { onset, stage } = statusOf(item);
  return onset ? null : (stagesOf(item)[stage - 1] ?? null);
}

export interface PlacedCondition {
  readonly slug: ConditionSlug;
  readonly value: number;
}

/** Conditions of the current stage: those that last as long as it does, and those that outlast it. */
export function stageConditions(item: ItemDocument): {
  readonly held: readonly PlacedCondition[];
  readonly left: readonly (PlacedCondition & { readonly linked: boolean })[];
} {
  const all = (activeStageOf(item)?.conditions ?? []).flatMap(({ slug: raw, value, linked }) => {
    const slug = normalizeConditionSlug(raw);
    // Persistent damage has a formula: it belongs to the damage of the stage
    return slug && slug !== 'persistent-damage' ? [{ slug, value: value ?? 1, linked }] : [];
  });
  const isHeld = (it: { slug: string; linked: boolean }): boolean =>
    it.linked && !LASTING.has(it.slug);
  return { held: all.filter(isHeld), left: all.filter((it) => !isHeld(it)) };
}

/** One stage up or down; `null` ends the affliction, and the last stage has nothing above it. */
export function stepAffliction(item: ItemDocument, step: 1 | -1): ItemDocument | null {
  const { onset, stage } = statusOf(item);
  if (step > 0) {
    return onset
      ? withStatus(item, { onset: false })
      : withStatus(item, { stage: Math.min(maxStageOf(item), stage + 1), progress: 0 });
  }
  return stage > 1 ? withStatus(item, { stage: stage - 1, progress: 0 }) : null;
}

/** The affliction as a creature that has just caught it has it. */
export function freshAffliction(item: ItemDocument): ItemDocument {
  const { start: _start, ...system } = item.system;
  const status = { onset: onsetOf(item) !== null, stage: 1, progress: 0 };
  return { ...item, system: { ...system, status, expired: false } };
}

/** `self:affliction:<slug>` and with `:onset` or the stage: predicates ask what the creature suffers from. */
export function afflictionOptions(
  items: readonly ItemDocument[],
  slugOf: (item: ItemDocument) => string,
): string[] {
  return items.filter(isRunning).flatMap((item) => {
    const option = `self:affliction:${slugOf(item).replace(/^affliction-/, '')}`;
    const { onset, stage } = statusOf(item);
    return [option, `${option}:${onset ? 'onset' : stage}`];
  });
}
