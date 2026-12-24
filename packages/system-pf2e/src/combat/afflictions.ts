import type { DegreeOfSuccess, ItemDocument } from '@delve/shared';
import type { ChatCardFollowUpAction, SheetRollRequest } from '@delve/sdk';
import { DAMAGE_TYPE_LABELS, SAVE_LABELS, type SaveType } from '../constants/index.js';
import { num, rec, text, traitsOf } from '../hud/shared.js';

/** Diseases, poisons and curses (`AfflictionPF2e#rollRecovery`). */

type Locale = 'ru' | 'en';

export const AFFLICTION_SAVE = 'affliction-save';

export const afflictionDc = (item: ItemDocument): number => num(item.system.saveDC, 15);

const saveOf = (item: ItemDocument): SaveType =>
  text(item.system.saveType) in SAVE_LABELS ? (item.system.saveType as SaveType) : 'fortitude';

/** The button of the card. */
export function afflictionSaveButton(item: ItemDocument, locale: Locale): ChatCardFollowUpAction {
  const save = SAVE_LABELS[saveOf(item)][locale];
  return {
    label: locale === 'ru' ? `${save}: спасбросок` : `${save} save`,
    actionId: `card:${AFFLICTION_SAVE}:${item.id}`,
    dc: afflictionDc(item),
  };
}

export function afflictionSaveRoll(item: ItemDocument, locale: Locale): SheetRollRequest {
  const save = saveOf(item);
  return {
    label: `${item.name}: ${SAVE_LABELS[save][locale]}`,
    formula: '1d20',
    kind: 'save',
    dc: afflictionDc(item),
    traits: traitsOf(item),
    check: { action: AFFLICTION_SAVE, statistic: save, item: item.id },
  };
}

const STEPS: Readonly<Record<DegreeOfSuccess, number>> = {
  criticalSuccess: -2,
  success: -1,
  failure: 1,
  criticalFailure: 2,
};

export interface AfflictionProgress {
  /** 0: the creature is rid of the affliction. */
  readonly stage: number;
  /** Successes in a row against a virulent affliction. */
  readonly successes: number;
}

/** Where a saving throw leads; a virulent affliction gives way to two successes in a row or a critical one. */
export function stageAfterSave(item: ItemDocument, degree: DegreeOfSuccess): AfflictionProgress {
  const stage = Math.max(1, num(item.system.stage, 1));
  const max = Math.max(1, Array.isArray(item.system.stages) ? item.system.stages.length : 1);
  const step = STEPS[degree];
  if (step > 0 || !traitsOf(item).includes('virulent')) {
    return { stage: Math.max(0, Math.min(max, stage + step)), successes: 0 };
  }
  const successes = num(item.system.virulentSuccesses) + 1;
  return degree === 'criticalSuccess' || successes >= 2
    ? { stage: stage - 1, successes: 0 }
    : { stage, successes };
}

/** Damage of a stage: `1d6`, `2d6 poison`. */
export function stageDamageRoll(
  item: ItemDocument,
  stage: number,
  locale: Locale,
): SheetRollRequest | null {
  const spec = rec((item.system.stages as readonly unknown[] | undefined)?.[stage - 1]);
  const parts = text(spec.damage)
    .split(/\s+\+\s+(?=\d+d\d)/)
    .flatMap((part) => {
      const [, dice, type] =
        /^\s*(\d+(?:d\d+)?(?:\s*[+-]\s*\d+)?)\s*([a-z]*)\s*$/i.exec(part) ?? [];
      return dice ? [{ dice, type: type && type in DAMAGE_TYPE_LABELS ? type : null }] : [];
    });
  if (parts.length === 0) return null;
  const own = item.system.category === 'poison' ? 'poison' : 'untyped';
  const label = `${item.name} - ${locale === 'ru' ? 'Стадия' : 'Stage'} ${stage}`;
  return {
    label,
    title: label,
    kind: 'damage',
    formula: `{${parts.map(({ dice, type }) => `(${dice})[${type ?? own}]`).join(',')}}`,
    damageType: parts[0]!.type ?? own,
    traits: traitsOf(item),
    skipDialog: 'always',
  };
}
