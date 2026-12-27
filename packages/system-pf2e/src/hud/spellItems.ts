import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { TokenHudInteractionResult } from '@delve/sdk';
import { calculateLevelBasedDC, livePreparation } from '../actors/index.js';
import { SKILL_DEFINITIONS } from '../constants/index.js';
import {
  embeddedSpell,
  isSpellConsumable,
  isTrickSkill,
  trickEntryId,
  TRICK_MAGIC_ITEM,
  TRICK_SKILLS,
  type TrickSkill,
} from '../magic/index.js';
import { buildRollOptions, formatSignedModifier } from '../rules/modifiers/index.js';
import {
  consumableRank,
  entryForItem,
  entryWithId,
  spellEntriesOf,
  type SpellEntryView,
} from '../spells/index.js';
import { actionRollRequest } from './actionRolls.js';
import { usedUpText, spendConsumable, useConsumable, usesOf } from './items.js';
import {
  hasFeat,
  isUnidentifiedItem,
  num,
  publicImgOf,
  publicNameOf,
  rec,
  refuse,
  replaceItem,
  sysOf,
  traitsOf,
  type HudActionContext,
} from './shared.js';
import { spellCard, type CastStatistic } from './spellCards.js';
import { getStatistic } from './stats.js';

/**
 * Scrolls and wands (`ConsumablePF2e#consume`): whoever can cast the spell casts it, whoever has the feat
 * Trick Magic Item may try to, everybody else is told why it does not work.
 */

export const castStatistic = (entry: SpellEntryView | null): CastStatistic => ({
  entryId: entry?.id ?? '',
  tradition: entry?.tradition ?? null,
  dc: entry?.dc ?? null,
  attack: entry?.attack ?? null,
  attackReport: entry?.attackReport,
  counteract: entry?.counteract,
});

type Items = ActorDocument['items'];

const isWand = (item: ItemDocument): boolean => sysOf(item).category === 'wand';

/** The items without one use of this one; `null`: nothing is left. */
function spend(actor: ActorDocument, item: ItemDocument): Items | null {
  if (!isWand(item)) return spendConsumable(actor, item);
  // A wand is never used up: one cast per day
  const { value } = usesOf(item);
  return value > 0 && num(sysOf(item).quantity, 1) > 0
    ? replaceItem(actor, item.id, { uses: { ...rec(sysOf(item).uses), value: value - 1 } })
    : null;
}

/** Why the creature cannot use the thing right now, whatever it can cast. */
function obstacle({ actor, locale, t }: HudActionContext, item: ItemDocument): string | null {
  const name = publicNameOf(item, locale);
  if (isUnidentifiedItem(item)) {
    return t(`Предмет не опознан: ${name}`, `${name} has not been identified`);
  }
  if (actor.type === 'character' && sysOf(item).carryType !== 'held') {
    return t(`Сначала возьмите в руки: ${name}`, `Draw it first: ${name}`);
  }
  if (spend(actor, item)) return null;
  return isWand(item)
    ? t(`Жезл уже использован сегодня: ${name}`, `The wand was already used today: ${name}`)
    : t(`Нечего использовать: ${name}`, `Nothing left to use: ${name}`);
}

function cast(
  ctx: HudActionContext,
  item: ItemDocument,
  spell: ItemDocument,
  entry: SpellEntryView,
): TokenHudInteractionResult {
  return {
    actorItemsPatch: spend(ctx.actor, item)!,
    chatCard: spellCard(ctx, {
      spell,
      rank: consumableRank(item),
      stats: castStatistic(entry),
      source: publicNameOf(item, ctx.locale),
    }),
  };
}

/** Nothing is written in it: it is used like any other thing. */
function useBlank(ctx: HudActionContext, item: ItemDocument): TokenHudInteractionResult | null {
  if (!isWand(item)) return useConsumable(ctx, item);
  return {
    actorItemsPatch: spend(ctx.actor, item)!,
    chatCard: {
      title: usedUpText(publicNameOf(item, ctx.locale), usesOf(item), 1, ctx.t),
      content: '',
      traits: traitsOf(item),
      img: publicImgOf(item),
    },
  };
}

// ---------------------------------------------------------------------------
// Trick Magic Item
// ---------------------------------------------------------------------------
const TRICK_FEAT = [TRICK_MAGIC_ITEM.slug];

/** Skills of the traditions of the item and of its spell; an item without any yields to all four. */
export function trickSkillsOf(item: ItemDocument): TrickSkill[] {
  const spell = embeddedSpell(item);
  const own = spell ? sysOf(spell).traditions : null;
  const known = new Set([...traitsOf(item), ...(Array.isArray(own) ? own.map(String) : [])]);
  const skills = Object.keys(TRICK_SKILLS).filter(isTrickSkill);
  const fitting = skills.filter((skill) => known.has(TRICK_SKILLS[skill]));
  return fitting.length > 0 ? fitting : skills;
}

/** The skill the item has been tricked with; it works until the end of that turn. */
export function trickedWith(actor: ActorDocument, itemId: string): TrickSkill | null {
  for (const it of actor.items) {
    if (it.type !== 'effect' || sysOf(it).expired === true) continue;
    const mark = rec(rec(rec(it.flags).pf2e).trickedItem);
    if (mark.item === itemId && isTrickSkill(mark.skill)) return mark.skill;
  }
  return null;
}

function trickDialog(ctx: HudActionContext, item: ItemDocument): TokenHudInteractionResult {
  const { prepared, locale, t } = ctx;
  return {
    dialog: {
      title: TRICK_MAGIC_ITEM[locale],
      hint: t(
        `Выберите навык, чтобы обмануть предмет: ${publicNameOf(item, locale)}.`,
        `Select a skill to use with Trick Magic Item: ${publicNameOf(item, locale)}.`,
      ),
      img: publicImgOf(item),
      options: trickSkillsOf(item).map((skill) => ({
        label: `${SKILL_DEFINITIONS[skill][locale]} (${formatSignedModifier(getStatistic(prepared, skill, locale)?.mod ?? 0)})`,
        actionId: `trick-item:${item.id}:${skill}`,
      })),
    },
  };
}

const holderOf = (actor: ActorDocument, itemId: string): ItemDocument | null =>
  actor.items.find((it) => it.id === itemId && isSpellConsumable(it)) ?? null;

/** The check that comes before a scroll or a wand somebody cannot use. */
export function rollTrick(
  ctx: HudActionContext,
  itemId: string,
  skill: string,
): TokenHudInteractionResult | null {
  const { actor, prepared, locale, t } = ctx;
  const item = holderOf(actor, itemId);
  if (!item || !isTrickSkill(skill) || !trickSkillsOf(item).includes(skill)) return null;
  if (!hasFeat(actor, TRICK_FEAT)) return null;
  const why = obstacle(ctx, item);
  if (why) return refuse(why);
  const statistic = getStatistic(prepared, skill, locale);
  if (!statistic) return null;
  const { proficiencyWithoutLevel } = livePreparation();
  const request = actionRollRequest(ctx, {
    action: TRICK_MAGIC_ITEM.slug,
    label: `${TRICK_MAGIC_ITEM[locale]}: ${publicNameOf(item, locale)}`,
    glyph: '1',
    img: publicImgOf(item),
    statistic,
    dc: calculateLevelBasedDC(num(sysOf(item).level), { proficiencyWithoutLevel }),
  });
  return {
    rollRequest: {
      ...request,
      check: { ...request.check!, item: item.id, options: [...buildRollOptions({ item })] },
      actions: [
        {
          label: t('Сотворить', 'Cast'),
          actionId: `card:trick-cast:${item.id}:${skill}`,
          outcomes: ['criticalSuccess', 'success'],
        },
      ],
    },
  };
}

const trickEntry = ({ prepared, locale }: HudActionContext, skill: TrickSkill) =>
  entryWithId(prepared, trickEntryId(skill), locale);

/** The button of a successful check. In an encounter it works until the end of the turn. */
export function castTricked(
  ctx: HudActionContext,
  itemId: string,
  skill: string,
): TokenHudInteractionResult | null {
  const { actor, viewer, t } = ctx;
  if (!isTrickSkill(skill)) return null;
  const item = holderOf(actor, itemId);
  const spell = item && embeddedSpell(item);
  if (!item || !spell) return refuse(t('Этого предмета больше нет', 'This item is gone'));
  if (viewer.inCombat && trickedWith(actor, itemId) !== skill) {
    return refuse(
      t(
        'Этот ход закончился: чтобы применить предмет, его нужно обмануть снова.',
        'That turn is over: the item has to be tricked again before it can be used.',
      ),
    );
  }
  const why = obstacle(ctx, item);
  const entry = trickEntry(ctx, skill);
  if (why || !entry) return why ? refuse(why) : null;
  return cast(ctx, item, spell, entry);
}

// ---------------------------------------------------------------------------
// Use
// ---------------------------------------------------------------------------
/** Casts the spell of a scroll or a wand. */
export function useSpellItem(
  ctx: HudActionContext,
  itemId: string,
): TokenHudInteractionResult | null {
  const { actor, prepared, locale, t } = ctx;
  const item = holderOf(actor, itemId);
  if (!item) return null;
  const why = obstacle(ctx, item);
  if (why) return refuse(why);
  const spell = embeddedSpell(item);
  if (!spell) return useBlank(ctx, item);
  const entry = entryForItem(prepared, spellEntriesOf(prepared, locale), spell, item);
  if (entry) return cast(ctx, item, spell, entry);
  if (actor.type === 'character' && hasFeat(actor, TRICK_FEAT)) {
    const skill = trickedWith(actor, itemId);
    const tricked = skill && trickEntry(ctx, skill);
    return tricked ? cast(ctx, item, spell, tricked) : trickDialog(ctx, item);
  }
  return refuse(
    t(
      `${actor.name}: не хватает владения, чтобы применить «${spell.name}», и нет черты «${TRICK_MAGIC_ITEM.ru}».`,
      `${actor.name} lacks the proficiency to use ${spell.name} and does not have the Trick Magic Item feat.`,
    ),
  );
}
