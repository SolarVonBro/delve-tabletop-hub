import type {
  ChatCardOutcomeNote,
  ChatCardTemplateMeta,
  ItemDocument,
  RollDamageRef,
  RollInspection,
} from '@delve/shared';
import type {
  ChatCardFollowUpAction,
  SheetChatCardRequest,
  TokenHudInteractionResult,
} from '@delve/sdk';
import { DEGREE_OF_SUCCESS_LABELS, SAVE_LABELS, type SaveType } from '../constants/index.js';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import { derivedOf } from '../checks/context.js';
import { inspection } from '../checks/inspection.js';
import { resolvePf2eIcon } from '../icons/index.js';
import {
  findSpell,
  isCantripSpell,
  isFocusSpell,
  loadSpell,
  spellDamageFormula,
  spellDamageKinds,
  spellVariants,
  type LoadedSpell,
} from '../magic/index.js';
import { spellCast } from '../magic/spellDamage.js';
import { formatCheckFormula, type RollInspectionReport } from '../rules/modifiers/index.js';
import { mapModifier, statisticModifiers, totalOf } from './actionRolls.js';
import {
  damageTypeOf,
  descriptionOf,
  num,
  rec,
  refuse,
  sysOf,
  text,
  type HudActionContext,
  type HudLocale,
} from './shared.js';
import { getStatistic } from './stats.js';

/**
 * The card of a cast spell, its buttons and what they roll (`templates/chat/spell-card.hbs`,
 * `SpellPF2e#getChatData`, `listeners/cards.ts`).
 */

export interface CastStatistic {
  /** Spellcasting entry the spell is cast with; empty = the creature has none. */
  readonly entryId: string;
  /** `null`: that of the entry, or none. */
  readonly tradition?: string | null;
  readonly dc: number | null;
  readonly attack: number | null;
  readonly attackReport?: RollInspectionReport;
  readonly counteract?: RollInspectionReport;
}

const levelOf = ({ prepared }: HudActionContext): number => {
  const d = rec(prepared.system.derived) as Partial<CharacterDerivedData & NpcDerivedData>;
  return num(d.level, num(d.effectiveLevel, 1));
};

const isSaveType = (value: unknown): value is SaveType =>
  typeof value === 'string' && value in SAVE_LABELS;

/** Multiple attack penalty of the second and the third attack of a turn. */
const penalties = (traits: readonly string[]): readonly [0, number, number] =>
  traits.includes('agile') ? [0, -4, -8] : [0, -5, -10];

/** Area the player puts on the canvas. An aura goes with its caster and has no button. */
export function spellTemplate(
  spell: LoadedSpell,
  locale: HudLocale,
): ChatCardTemplateMeta | undefined {
  const { area } = spell;
  if (!area || spell.traits.includes('aura')) return undefined;
  const [ru, en] = AREA_SHAPES[area.type];
  const label = locale === 'ru' ? `${ru}, ${area.value} фт.` : `${area.value}-foot ${en}`;
  const distance = area.value;
  switch (area.type) {
    case 'cone':
      return { t: 'cone', distance, angle: 90, label };
    case 'line':
      return { t: 'ray', distance, width: 5, label };
    case 'square':
      return { t: 'rect', distance, label };
    default:
      return { t: 'circle', distance, label };
  }
}

const AREA_SHAPES: Readonly<
  Record<NonNullable<LoadedSpell['area']>['type'], readonly [string, string]>
> = {
  burst: ['взрыв', 'burst'],
  cone: ['конус', 'cone'],
  emanation: ['эманация', 'emanation'],
  line: ['линия', 'line'],
  square: ['квадрат', 'square'],
};

/** The damage button of a spell cast at this rank and in this variant. */
export function spellDamageButton(
  item: ItemDocument,
  spell: LoadedSpell,
  entryId: string,
): Pick<SheetChatCardRequest, 'damageFormula' | 'damageType' | 'damageKinds'> & {
  damageRef?: RollDamageRef;
} {
  const damageFormula = spellDamageFormula(spell);
  if (!damageFormula) return {};
  const loaded = { ...item.system, damage: spell.damage, traits: { value: spell.traits } };
  return {
    damageFormula,
    damageType: damageTypeOf({ ...item, system: loaded }),
    damageKinds: spellDamageKinds(spell),
    damageRef: {
      source: 'spell',
      item: item.id,
      ...(entryId ? { entry: entryId } : {}),
      rank: spell.castRank,
      ...(spell.variantId ? { variant: spell.variantId } : {}),
    },
  };
}

interface SpellCardInput {
  readonly spell: ItemDocument;
  readonly rank: number;
  readonly stats: CastStatistic;
  /** Entry, scroll, wand or staff the spell comes from. */
  readonly source?: string;
  /** Takes the place of the line made of the kind, the rank and the source. */
  readonly subtitle?: string;
  readonly variantId?: string | null;
}

export function spellCard(ctx: HudActionContext, input: SpellCardInput): SheetChatCardRequest {
  const { t, locale } = ctx;
  const { spell, stats } = input;
  const loaded = loadSpell(spell, {
    rank: input.rank,
    actorLevel: levelOf(ctx),
    variantId: input.variantId ?? null,
  });
  const { castRank: rank, baseRank, variantId } = loaded;
  const kind =
    sysOf(spell).isRitual === true
      ? t('Ритуал', 'Ritual')
      : isCantripSpell(spell)
        ? t('Заговор', 'Cantrip')
        : isFocusSpell(spell)
          ? t('Фокусное заклинание', 'Focus Spell')
          : t('Заклинание', 'Spell');
  const tradition =
    stats.tradition ||
    text(sysOf(ctx.prepared.items.find((it) => it.id === stats.entryId) ?? spell).tradition);
  const card: SheetChatCardRequest = {
    itemId: spell.id,
    // A scroll is gone with its spell, but the buttons of the card still need it
    ...(ctx.actor.items.some((it) => it.id === spell.id) ? {} : { item: spell }),
    title: loaded.name,
    subtitle:
      input.subtitle ??
      [kind, `${t('Круг', 'Rank')} ${rank}`, input.source].filter(Boolean).join(' · '),
    traits: [...new Set([...loaded.traits, ...(tradition ? [tradition] : [])])],
    content: descriptionOf(spell),
    img: resolvePf2eIcon(spell.img, 'spell'),
    actionCost: loaded.time,
    footer:
      rank > baseRank
        ? [
            t(`Базовый круг: ${baseRank}`, `Base Rank: ${baseRank}`),
            t(`Усиление: +${rank - baseRank}`, `Heightened: +${rank - baseRank}`),
          ]
        : [],
  };
  const variantAction = (id: string): string =>
    `card:spell-variant:${spell.id}:${rank}:${stats.entryId}:${id}`;
  const variants = spellVariants(spell);
  // Until a variant is chosen there is nothing to roll
  if (variants.length > 0 && !variantId) {
    return {
      ...card,
      actions: variants.map((variant) => ({
        label: variant.name || spell.name,
        actionId: variantAction(variant.id),
        actionCost: loadSpell(spell, { rank, variantId: variant.id }).time,
      })),
    };
  }

  const actions: ChatCardFollowUpAction[] = [];
  const save = loaded.defenseSave;
  if (isSaveType(save) && stats.dc !== null) {
    const name = SAVE_LABELS[save][locale];
    actions.push({
      label: loaded.basicSave
        ? t(`${name}: базовый спасбросок`, `Basic ${name} save`)
        : t(`${name}: спасбросок`, `${name} save`),
      // The rank decides whom an incapacitating spell stops
      actionId: `card:save:${save}:${rank}`,
      bySelected: true,
      dc: stats.dc,
    });
  }
  if (loaded.traits.includes('attack') && stats.attack !== null) {
    penalties(loaded.traits).forEach((penalty, step) =>
      actions.push({
        label: penalty === 0 ? t('Атака', 'Attack') : t(`ШМА ${penalty}`, `MAP ${penalty}`),
        actionId: `card:spell-attack:${step}:${stats.entryId}:${rank}`,
        row: 'attack',
      }),
    );
  }
  if (sysOf(spell).counteraction === true && stats.counteract) {
    actions.push({
      label: t('Нейтрализация', 'Counteract'),
      actionId: `card:counteract:${stats.entryId}:${rank}`,
      after: 'damage',
    });
  }
  if (variantId) {
    actions.push({
      label: t('Выбрать другой вариант', 'Select Other Variant'),
      actionId: variantAction(''),
      after: 'template',
    });
  }
  const defended = isSaveType(save) || loaded.traits.includes('attack');
  return {
    ...card,
    ...(defended && stats.dc !== null
      ? { inspect: castInspection(ctx, spell, stats.entryId, loaded) }
      : {}),
    ...spellDamageButton(spell, loaded, stats.entryId),
    actions,
    template: spellTemplate(loaded, locale) ?? null,
  };
}

/** The DC of a cast spell and what the rules know about it (`SpellCastContextFlag`). */
function castInspection(
  { prepared }: HudActionContext,
  spell: ItemDocument,
  entryId: string,
  { castRank: rank, variantId }: LoadedSpell,
): RollInspection {
  const cast = spellCast(
    prepared,
    {
      item: spell.id,
      entry: entryId,
      rank,
      ...(variantId ? { variant: variantId } : {}),
    },
    spell,
  );
  const tradition = cast?.tradition ? [`${cast.tradition}-spell-dc`] : [];
  return inspection(
    'spell-cast',
    ['all', `${cast?.attribute ?? 'cha'}-based`, 'spell-attack-dc', ...tradition, 'spell-dc'],
    [...(derivedOf(prepared).rollOptions ?? []), ...(cast?.itemOptions ?? [])],
  );
}

/** The same cast in another variant, or the choice again: the card stays where it is. */
export function changeSpellVariant(
  ctx: HudActionContext,
  input: Pick<SpellCardInput, 'rank' | 'stats' | 'variantId'> & { readonly spellId: string },
): TokenHudInteractionResult {
  const spell = findSpell(ctx.prepared.items, input.spellId) ?? ctx.viewer.card?.item;
  if (spell?.type !== 'spell') return refuse(ctx.t('Этого заклинания больше нет', 'This spell is gone'));
  const subtitle = ctx.viewer.card?.subtitle;
  return { chatCard: spellCard(ctx, { ...input, spell, subtitle }), replacesCard: true };
}

/** `SpellPF2e#rollCounteract`: nobody sets the DC, the text of every result says what it is enough for. */
export function rollCounteract(
  ctx: HudActionContext,
  stat: CastStatistic,
  rank: number,
): TokenHudInteractionResult | null {
  const { t, locale } = ctx;
  const { card } = ctx.viewer;
  if (!card || !stat.counteract) return null;
  const label = t('Проверка нейтрализации', 'Counteract Check');
  const modifiers = statisticModifiers(
    {
      slug: 'counteract',
      mod: stat.counteract.totalModifier,
      rank: null,
      label,
      report: stat.counteract,
    },
    locale,
  );
  const upTo = (highest: number): string =>
    t(
      `Эффект нейтрализуется, если его круг нейтрализации равен ${highest} или ниже.`,
      `Counteract the target if its counteract rank is ${highest} or less.`,
    );
  const results = {
    criticalSuccess: upTo(rank + 3),
    success: upTo(rank + 1),
    failure: t(
      `Эффект нейтрализуется, если его круг нейтрализации ниже ${rank}.`,
      `Counteract the target if its counteract rank is less than ${rank}.`,
    ),
    criticalFailure: t(
      'Вам не удаётся нейтрализовать эффект.',
      'You fail to counteract the target.',
    ),
  };
  const notes: ChatCardOutcomeNote[] = [
    {
      text: t(
        'Если вы нейтрализуете недуг, КС указана в его описании, а если заклинание — используйте КС заклинателя. Ведущий также может рассчитать КС по уровню эффекта.',
        "If you're counteracting an affliction, the DC is in the affliction's stat block. If it's a spell, use the caster's DC. The GM can also calculate a DC based on the target effect's level.",
      ),
    },
    ...(['criticalSuccess', 'success', 'failure', 'criticalFailure'] as const).map((degree) => ({
      title: DEGREE_OF_SUCCESS_LABELS[degree][locale],
      text: results[degree],
      outcomes: [degree],
    })),
  ];
  return {
    rollRequest: {
      label: `${label}: ${card.title}`,
      title: card.title,
      formula: formatCheckFormula(stat.counteract.totalModifier),
      kind: 'check',
      check: {
        action: 'counteract',
        item: stat.entryId,
        options: ['item:type:spell', `item:rank:${rank}`],
      },
      modifiers,
      traits: card.traits,
      img: card.img,
      notes,
    },
  };
}

export function rollSpellAttack(
  ctx: HudActionContext,
  stat: CastStatistic,
  step: number,
  rank: number,
): TokenHudInteractionResult | null {
  const { t, locale } = ctx;
  const card = ctx.viewer.card;
  if (!card || stat.attack === null) return null;
  const label = t('Атака заклинанием', 'Spell Attack');
  const penalty = penalties(card.traits)[step] ?? 0;
  const modifiers = [
    ...statisticModifiers(
      { slug: 'spell-attack', mod: stat.attack, rank: null, label, report: stat.attackReport },
      locale,
    ),
    ...(penalty < 0 ? [mapModifier(ctx, penalty)] : []),
  ];
  return {
    rollRequest: {
      label: `${label}: ${card.title}`,
      title: card.title,
      formula: formatCheckFormula(totalOf(modifiers)),
      kind: 'spell',
      check: {
        action: 'spell-attack',
        item: stat.entryId,
        ...(step === 1 || step === 2 ? { map: step } : {}),
        options: ['item:type:spell', `item:rank:${rank}`],
      },
      modifiers,
      traits: card.traits,
      img: card.img,
      damageFormula: card.damageFormula,
      damageType: card.damageType,
      damageRef: card.damageRef,
      damageKinds: card.damageKinds,
    },
  };
}

/** Saving throw of a selected creature; the client takes the DC from the card. */
export function rollCardSave(ctx: HudActionContext, save: string): TokenHudInteractionResult {
  const { t, locale, prepared } = ctx;
  const card = ctx.viewer.card;
  const stat = isSaveType(save) ? getStatistic(prepared, save, locale) : null;
  if (!stat) {
    return refuse(
      t(`${prepared.name}: нет такого спасброска`, `${prepared.name} has no such save`),
    );
  }
  const modifiers = statisticModifiers(stat, locale);
  const label = `${t('Спасбросок', 'Saving Throw')}: ${stat.label}`;
  return {
    rollRequest: {
      label: card?.title ? `${label} (${text(card.title)})` : label,
      formula: formatCheckFormula(stat.mod),
      kind: 'save',
      check: { action: 'card', statistic: stat.slug, options: ['item:type:spell'] },
      modifiers,
      traits: card?.traits,
    },
  };
}
