import type { ChatCardFollowUpAction, SheetChatCardRequest, SheetRollRequest } from '@delve/sdk';
import type { DegreeOfSuccess, ItemDocument } from '@delve/shared';
import {
  AFFLICTION_CATEGORIES,
  DAMAGE_TYPE_LABELS,
  SAVE_LABELS,
  type AfflictionCategory,
  type DamageType,
  type SaveType,
} from '../constants/index.js';
import { createDamageFormula, parseDamageTerms, type BaseDamage } from '../damage/index.js';
import { maxStageOf, stagesOf, statusOf } from '../effects/afflictionData.js';
import { descriptionOf, num, rec, text, traitsOf } from '../hud/shared.js';
import { resolvePf2eIcon } from '../icons/index.js';

/** Diseases, poisons and curses (`AfflictionPF2e` of `foundryvtt/pf2e`, with the timers the rules ask for). */

type Locale = 'ru' | 'en';

export const AFFLICTION_SAVE = 'affliction-save';

export const afflictionDc = (item: ItemDocument): number => num(rec(item.system.save).value, 15);

export const afflictionSaveType = (item: ItemDocument): SaveType => {
  const type = text(rec(item.system.save).type);
  return type in SAVE_LABELS ? (type as SaveType) : 'fortitude';
};

/** A disease, a poison or a curse, as its traits say. */
export const afflictionKindOf = (item: ItemDocument): AfflictionCategory | null =>
  AFFLICTION_CATEGORIES.find((kind) => traitsOf(item).includes(kind)) ?? null;

/** What everybody may read of it; the GM alone knows the name of one that is not identified. */
export const afflictionName = (item: ItemDocument, locale: Locale): string =>
  item.system.unidentified !== true
    ? item.name
    : locale === 'ru'
      ? 'Неопознанный недуг'
      : 'Unidentified Affliction';

/** "Onset" or "Stage 2". */
export function stageLabel(item: ItemDocument, locale: Locale): string {
  const { onset, stage } = statusOf(item);
  if (onset) return locale === 'ru' ? 'Инкубационный период' : 'Onset';
  return `${locale === 'ru' ? 'Стадия' : 'Stage'} ${stage}`;
}

/** The button of the card. */
export function afflictionSaveButton(item: ItemDocument, locale: Locale): ChatCardFollowUpAction {
  const save = SAVE_LABELS[afflictionSaveType(item)][locale];
  return {
    label: locale === 'ru' ? `${save}: спасбросок` : `${save} save`,
    actionId: `card:${AFFLICTION_SAVE}:${item.id}`,
    dc: afflictionDc(item),
  };
}

export function afflictionCard(item: ItemDocument, locale: Locale): SheetChatCardRequest {
  const isKnown = item.system.unidentified !== true;
  return {
    title: afflictionName(item, locale),
    subtitle: stageLabel(item, locale),
    traits: isKnown ? traitsOf(item) : [],
    content: isKnown ? descriptionOf(item) : '',
    img: resolvePf2eIcon(isKnown ? item.img : null, item.type),
    actions: [afflictionSaveButton(item, locale)],
  };
}

/** The time of a stage is over: the creature has to roll. */
export function afflictionSaveCard(item: ItemDocument, locale: Locale): SheetChatCardRequest {
  const stage = stageLabel(item, locale);
  return {
    ...afflictionCard(item, locale),
    subtitle: locale === 'ru' ? `${stage}: время вышло` : `${stage}: the time is up`,
    content:
      locale === 'ru'
        ? 'Нужен новый спасбросок против недуга.'
        : 'A new saving throw against the affliction is due.',
  };
}

export function afflictionSaveRoll(item: ItemDocument, locale: Locale): SheetRollRequest {
  const save = afflictionSaveType(item);
  return {
    label: `${afflictionName(item, locale)}: ${SAVE_LABELS[save][locale]}`,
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
  /** It got worse with nowhere to go: the last stage does everything once more. */
  readonly repeats?: boolean;
}

/** Where a saving throw leads; a virulent affliction gives way to two successes in a row or a critical one. */
export function stageAfterSave(item: ItemDocument, degree: DegreeOfSuccess): AfflictionProgress {
  const { onset, stage, progress } = statusOf(item);
  const step = STEPS[degree];
  // The initial saving throw: the affliction takes hold at the first or at the second stage
  if (onset) return { stage: step < 0 ? 0 : Math.min(maxStageOf(item), step), successes: 0 };
  if (step > 0) {
    const next = Math.min(maxStageOf(item), stage + step);
    return { stage: next, successes: 0, ...(next === stage ? { repeats: true } : {}) };
  }
  if (!traitsOf(item).includes('virulent')) {
    return { stage: Math.max(0, stage + step), successes: 0 };
  }
  const successes = progress + 1;
  return degree === 'criticalSuccess' || successes >= 2
    ? { stage: stage - 1, successes: 0 }
    : { stage, successes };
}

/** Damage that a stage deals as the creature reaches it (`AfflictionPF2e#getStageDamage`). */
export function stageDamageRoll(
  item: ItemDocument,
  stage: number,
  locale: Locale,
): SheetRollRequest | null {
  const base = (stagesOf(item)[stage - 1]?.damage ?? []).flatMap((part): BaseDamage[] => {
    const terms = parseDamageTerms(part.formula);
    const damageType = (
      part.damageType in DAMAGE_TYPE_LABELS ? part.damageType : 'untyped'
    ) as DamageType;
    return terms && terms.length > 0 ? [{ terms, damageType, category: part.category }] : [];
  });
  const formula = createDamageFormula({ base }, { locale })?.formula;
  if (!formula) return null;
  const label = `${afflictionName(item, locale)} - ${locale === 'ru' ? 'Стадия' : 'Stage'} ${stage}`;
  return {
    label,
    title: label,
    kind: 'damage',
    formula,
    damageType: base[0]!.damageType,
    traits: traitsOf(item),
    skipDialog: 'always',
    // Persistent damage is not dealt yet, it stays on the creature
    ...(base.some((part) => part.category === 'persistent') ? {} : { hitsSpeaker: true }),
  };
}
