import type { ItemDocument } from '@delve/shared';
import type { TokenHudDialog, TokenHudInteractionResult } from '@delve/sdk';
import { calculateLevelBasedDC } from '../actors/dcMath.js';
import { RARITY_LABELS, SKILL_DEFINITIONS, type SkillSlug } from '../constants/index.js';
import { formatSignedModifier } from '../rules/modifiers/index.js';
import {
  num,
  publicImgOf,
  publicNameOf,
  rec,
  sysOf,
  text,
  traitsOf,
  type HudActionContext,
} from './shared.js';

/**
 * The GM's "Identify Item" window of `foundryvtt/pf2e`: `item/identification.ts` (DCs) and
 * `actor/sheet/popups/identify-popup.ts` (difficulty, posting the checks to chat).
 */

const ADJUSTMENTS = [
  { value: 'incredibly-easy', mod: -10, ru: 'Невероятно легко', en: 'Incredibly Easy' },
  { value: 'very-easy', mod: -5, ru: 'Очень легко', en: 'Very Easy' },
  { value: 'easy', mod: -2, ru: 'Легко', en: 'Easy' },
  { value: 'normal', mod: 0, ru: 'Обычно', en: 'Normal' },
  { value: 'hard', mod: 2, ru: 'Сложно', en: 'Hard' },
  { value: 'very-hard', mod: 5, ru: 'Очень сложно', en: 'Very Hard' },
  { value: 'incredibly-hard', mod: 10, ru: 'Невероятно сложно', en: 'Incredibly Hard' },
] as const;

const TRADITION_SKILLS: Readonly<Record<string, SkillSlug>> = {
  arcane: 'arcana',
  primal: 'nature',
  divine: 'religion',
  occult: 'occultism',
};
const MAGIC_SKILLS: readonly SkillSlug[] = ['arcana', 'nature', 'occultism', 'religion'];

interface IdentifyRow {
  readonly skill: SkillSlug;
  readonly dc: number;
  readonly breakdown: string;
}

interface IdentifyData {
  readonly kind: 'magic' | 'alchemy' | 'generic';
  readonly adjustment: string;
  readonly rows: readonly IdentifyRow[];
}

function identifyData(ctx: HudActionContext, item: ItemDocument, chosen: string): IdentifyData {
  const { t, viewer, locale } = ctx;
  const traits = traitsOf(item);
  const traditions = traits.filter((tr) => tr in TRADITION_SKILLS);
  const magical = traits.includes('magical') || traditions.length > 0;
  const rarity = traits.includes('cursed')
    ? 'unique'
    : text(rec(sysOf(item).traits).rarity) || text(sysOf(item).rarity) || 'common';
  const byRarity =
    { uncommon: 'hard', rare: 'very-hard', unique: 'incredibly-hard' }[rarity] ?? 'normal';
  const adjustment = ADJUSTMENTS.find((a) => a.value === (chosen || byRarity)) ?? ADJUSTMENTS[3];
  const level = num(sysOf(item).level);
  const base = calculateLevelBasedDC(level, {
    proficiencyWithoutLevel: viewer.getSetting?.('proficiencyWithoutLevel') === true,
  });
  const offTradition = Number(
    viewer.getSetting?.('identifyMagicNotMatchingTraditionModifier') ?? 5,
  );
  const matching = new Set(traditions.map((tr) => TRADITION_SKILLS[tr]));

  const row = (skill: SkillSlug): IdentifyRow => {
    const extra = matching.size > 0 && !matching.has(skill) ? offTradition : 0;
    return {
      skill,
      dc: base + adjustment.mod + extra,
      breakdown: [
        t(`Уровень ${level}: КС ${base}`, `Level ${level} DC ${base}`),
        adjustment.mod ? `${adjustment[locale]} ${formatSignedModifier(adjustment.mod)}` : '',
        extra ? `${t('Чужая традиция', 'Off-tradition')} ${formatSignedModifier(extra)}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    };
  };
  return {
    kind: magical ? 'magic' : traits.includes('alchemical') ? 'alchemy' : 'generic',
    adjustment: adjustment.value,
    rows: magical ? MAGIC_SKILLS.map(row) : [row('crafting')],
  };
}

export function identifyDialog(
  ctx: HudActionContext,
  item: ItemDocument,
  adjustment = '',
): TokenHudInteractionResult {
  const { t, locale } = ctx;
  const data = identifyData(ctx, item, adjustment);
  const heading = {
    magic: t('КС опознания магии', 'Identify Magic DCs'),
    alchemy: t('КС опознания алхимии', 'Identify Alchemy DCs'),
    generic: t('КС опознания', 'Identify DCs'),
  }[data.kind];
  const rarity = text(rec(sysOf(item).traits).rarity) as keyof typeof RARITY_LABELS;
  const dialog: TokenHudDialog = {
    title: t('Опознать предмет', 'Identify Item'),
    hint: [item.name, RARITY_LABELS[rarity]?.[locale], heading].filter(Boolean).join(' · '),
    img: item.img || publicImgOf(item),
    rows: data.rows.map((r) => ({
      label: SKILL_DEFINITIONS[r.skill][locale],
      value: String(r.dc),
      hint: r.breakdown,
    })),
    select: {
      id: 'adjustment',
      label: t('Сложность', 'Difficulty'),
      selected: data.adjustment,
      options: ADJUSTMENTS.map((a) => ({
        value: a.value,
        label: `${a[locale]} (${formatSignedModifier(a.mod)})`,
      })),
      actionPrefix: `identify-dcs:${item.id}:`,
    },
    options: [
      {
        label: t('Отправить проверки в чат', 'Post skill checks to chat'),
        actionId: `identify-post:${item.id}:${data.adjustment}`,
      },
      {
        label: t('Опознать', 'Identify'),
        actionId: `toggle-identified:${item.id}:now`,
      },
    ],
  };
  return { dialog };
}

/** Everybody may roll from the card; it shows neither the DC nor what the item really is. */
export function postIdentifyChecks(
  ctx: HudActionContext,
  item: ItemDocument,
  adjustment: string,
): TokenHudInteractionResult {
  const { t, locale } = ctx;
  const data = identifyData(ctx, item, adjustment);
  const traits = data.kind === 'generic' ? 'concentrate,secret' : 'concentrate,exploration,secret';
  const checks = data.rows.map(
    (r) =>
      `<p>@Check[type:${r.skill}|dc:${r.dc}|traits:${traits}]{${SKILL_DEFINITIONS[r.skill][locale]}}</p>`,
  );
  return {
    chatCard: {
      title: publicNameOf(item, locale),
      content: `<p>${t('Опознать предмет: проверки навыков', 'Identify item: skill checks')}</p>${checks.join('')}`,
      img: publicImgOf(item),
    },
  };
}
