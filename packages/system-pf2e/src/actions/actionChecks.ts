import type { ChatCardOutcomeNote, DegreeOfSuccess } from '@delve/shared';
import { DEGREE_OF_SUCCESS_LABELS } from '../constants/index.js';

/**
 * Checks of the skill and basic actions, matching `foundryvtt/pf2e`
 * (`src/module/system/action-macros/**`, `static/lang/action-en.json`): the statistic of the target that
 * sets the DC, traits, the text of every result and what the result does to the creatures.
 */

type Line = readonly [ru: string, en: string];

export type ActionOutcomeNotes = Partial<Record<DegreeOfSuccess, Line>>;

type Who = 'self' | 'target';

/** How long a condition lasts, by the turns of the creature that caused it. */
export type Until = 'turn-end' | 'next-turn-start' | 'next-turn-end';

/** What a result changes. The caller turns it into conditions and effect items. */
export interface OutcomeSink {
  /** Gives a condition; a valued one is only ever raised. */
  add(
    who: Who,
    condition: string,
    value?: number,
    lasts?: { readonly until: Until; readonly by: Who },
  ): void;
  /** Ends what `by` holds the creature with; the hold of somebody else stays. */
  release(who: Who, by: Who, ...conditions: string[]): void;
  /** Changes the value of a condition and returns the new one; at 0 the condition is gone. */
  change(who: 'self' | 'target', condition: string, delta: number): number;
  clear(who: 'self' | 'target', ...conditions: string[]): void;
  /** An effect of the compendium with the answers of its choices. */
  effect(who: 'self' | 'target', slug: string, choices?: Readonly<Record<string, unknown>>): void;
  /** Off-guard, but only for the melee attacks of the other creature. */
  offGuardAgainst(who: 'self' | 'target', until: 'next-attack' | 'next-turn'): void;
  has(who: 'self' | 'target', condition: string): boolean;
  /** The actor holds the target since an earlier Grapple. */
  readonly holds: boolean;
}

export interface ActionCheckDef {
  /** Statistic of the target whose DC the check is made against. */
  readonly against?: string;
  readonly traits?: readonly string[];
  /** Traits of the ways to do it, besides `traits`. */
  readonly variantTraits?: Readonly<Record<string, readonly string[]>>;
  /** Weapons with this trait add the item bonus of their potency rune. */
  readonly weaponTrait?: string;
  /** Movement that gives +4 to the check when the creature has a Speed for it. */
  readonly speedBonus?: 'climb' | 'swim';
  readonly notes?: ActionOutcomeNotes;
  readonly outcome?: Partial<Record<DegreeOfSuccess, (o: OutcomeSink) => void>>;
  /** What follows is up to the other creature. */
  readonly options?: Partial<Record<DegreeOfSuccess, readonly ActionOutcomeOption[]>>;
}

export interface ActionOutcomeOption {
  readonly id: string;
  readonly label: Line;
  readonly apply: (o: OutcomeSink) => void;
}

const FALL_PRONE = (o: OutcomeSink): void => o.add('self', 'prone');
const getFree = (o: OutcomeSink): void =>
  o.release('self', 'target', 'grabbed', 'immobilized', 'restrained');
const THIS_TURN = { until: 'turn-end', by: 'self' } as const;
const HELD = { until: 'next-turn-end', by: 'self' } as const;
const letGo = (o: OutcomeSink): void => {
  if (o.holds) o.release('target', 'self', 'grabbed', 'restrained');
};
const REST_OF_ROUND_RU = 'до конца вашего следующего хода';

export const ACTION_CHECKS: Readonly<Record<string, ActionCheckDef>> = {
  // --- Perception --------------------------------------------------------------------------------
  seek: {
    traits: ['concentrate', 'secret'],
    notes: {
      criticalSuccess: [
        'Необнаруженное или спрятанное существо, против которого вы добились критического успеха, становится для вас обнаруженным. Вы узнаёте, где находятся предметы в области поиска.',
        'Any undetected or hidden creature you critically succeeded against becomes observed by you. You learn the location of objects in the area you critically succeeded against.',
      ],
      success: [
        'Необнаруженное существо становится для вас спрятанным, а спрятанное — обнаруженным. Вы узнаёте, где находится предмет, или получаете подсказку на усмотрение мастера.',
        'Any undetected creature you succeeded against becomes hidden from you instead of undetected, and any hidden creature you succeeded against becomes observed by you. You learn the location of any object or get a clue to its whereabouts, as determined by the GM.',
      ],
    },
  },
  'sense-motive': {
    against: 'deception',
    traits: ['concentrate', 'secret'],
    notes: {
      criticalSuccess: [
        'Вы понимаете истинные намерения существа и получаете ясное представление о ментальной магии, которая на него действует.',
        "You determine the creature's true intentions and get a solid idea of any mental magic affecting it.",
      ],
      success: [
        'Вы понимаете, ведёт ли себя существо как обычно, но не знаете его точных намерений и какая магия на него действует.',
        "You can tell whether the creature is behaving normally, but you don't know its exact intentions or what magic might be affecting it.",
      ],
      failure: [
        'Вы верите тому, во что вас хочет заставить поверить лжец. Если обмана нет, вы считаете, что существо ведёт себя как обычно.',
        "You detect what a deceptive creature wants you to believe. If they're not being deceptive, you believe they're behaving normally.",
      ],
      criticalFailure: [
        'Вы получаете ложное представление о намерениях существа.',
        "You get a false sense of the creature's intentions.",
      ],
    },
  },

  // --- Acrobatics --------------------------------------------------------------------------------
  balance: {
    traits: ['move'],
    notes: {
      criticalSuccess: [
        'Вы перемещаетесь на расстояние до своей Скорости.',
        'You move up to your Speed.',
      ],
      success: [
        'Вы перемещаетесь на расстояние до своей Скорости, считая поверхность труднопроходимой (каждые 5 футов стоят 10).',
        'You move up to your Speed, treating it as difficult terrain (every 5 feet costs 10 feet of movement).',
      ],
      failure: [
        'Вы остаётесь на месте, чтобы сохранить равновесие (действие потрачено), или падаете. Если вы падаете, ваш ход заканчивается.',
        'You must remain stationary to keep your balance (wasting the action) or you fall. If you fall, your turn ends.',
      ],
      criticalFailure: ['Вы падаете, и ваш ход заканчивается.', 'You fall and your turn ends.'],
    },
  },
  'tumble-through': {
    against: 'reflex',
    traits: ['move'],
    notes: {
      success: [
        'Вы проходите через пространство врага, считая его клетки труднопроходимыми. Если Скорости не хватает, чтобы пройти пространство целиком, результат как при провале.',
        "You move through the enemy's space, treating the squares in its space as difficult terrain (every 5 feet costs 10 feet of movement). If you don't have enough Speed to move all the way through its space, you get the same effect as a failure.",
      ],
      failure: [
        'Ваше перемещение заканчивается, и вы провоцируете реакции, как если бы вышли из клетки, с которой начали.',
        'Your movement ends, and you trigger reactions as if you had moved out of the square you started in.',
      ],
    },
  },
  'maneuver-in-flight': {
    traits: ['move'],
    notes: {
      success: ['Манёвр удался.', 'You succeed at the maneuver.'],
      failure: [
        'Манёвр не удался. Мастер решает, остаётесь ли вы на месте или происходит что-то похуже, подходящее к манёвру (например, вас сносит ветром).',
        "Your maneuver fails. The GM chooses if you simply can't move or if some other detrimental effect happens. The outcome should be appropriate for the maneuver you attempted.",
      ],
      criticalFailure: [
        'Как при провале, но последствия тяжелее.',
        'As failure, but the consequence is more dire.',
      ],
    },
  },
  squeeze: {
    traits: ['exploration', 'move'],
    notes: {
      criticalSuccess: [
        'Вы протискиваетесь: 1 минута на каждые 10 футов.',
        'You squeeze through the tight space in 1 minute per 10 feet of squeezing.',
      ],
      success: [
        'Вы протискиваетесь: 1 минута на каждые 5 футов.',
        'You squeeze through in 1 minute per 5 feet.',
      ],
      criticalFailure: [
        'Вы застряли. Пока вы не выбрались, можно потратить 1 минуту на новую проверку Акробатики с той же КС: любой результат, кроме критического провала, вас освобождает.',
        "You become stuck in the tight space. While you're stuck, you can spend 1 minute attempting another Acrobatics check at the same DC. Any result on that check other than a critical failure causes you to become unstuck.",
      ],
    },
  },

  // --- Knowledge and magic -----------------------------------------------------------------------
  'borrow-arcane-spell': { traits: ['concentrate', 'exploration'] },
  'recall-knowledge': {
    traits: ['concentrate', 'secret'],
    notes: {
      criticalSuccess: [
        'Вы точно вспоминаете сведения. Мастер правдиво отвечает на ваш вопрос и либо сообщает дополнительные сведения, либо отвечает на один уточняющий вопрос.',
        'You recall the knowledge accurately. The GM answers your question truthfully and either tells you additional information or context, or answers one follow-up question.',
      ],
      success: [
        'Вы точно вспоминаете сведения. Мастер правдиво отвечает на ваш вопрос.',
        'You recall the knowledge accurately. The GM answers your question truthfully.',
      ],
      criticalFailure: [
        'Вы вспоминаете неверные сведения. Мастер отвечает на ваш вопрос неправдой (или решает ничего не сообщать, как при провале).',
        'You recall incorrect information. The GM answers your question falsely (or decides to give you no information, as on a failure).',
      ],
    },
  },
  'decipher-writing': {
    traits: ['concentrate', 'exploration', 'secret'],
    notes: {
      criticalSuccess: [
        'Вы понимаете истинный смысл текста.',
        'You understand the true meaning of the text.',
      ],
      success: [
        'Вы понимаете истинный смысл текста. Если он зашифрован, вы знаете общий смысл, но не дословный перевод.',
        'You understand the true meaning of the text. If it was a coded document, you know the general meaning but might not have a word-for-word translation.',
      ],
      failure: [
        'Вы не понимаете текст и получаете штраф обстоятельства -2 к дальнейшим проверкам его расшифровки.',
        "You can't understand the text and take a -2 circumstance penalty to further checks to decipher it.",
      ],
      criticalFailure: [
        'Вы думаете, что поняли текст, но истолковали его неверно.',
        'You believe you understand the text on that page, but you have in fact misconstrued its message.',
      ],
    },
  },
  'identify-magic': {
    traits: ['concentrate', 'exploration', 'secret'],
    notes: {
      criticalSuccess: [
        'Вы узнаёте все свойства магии: название (для эффекта), что она делает, способ активации (для предмета или места) и лежит ли на ней проклятие.',
        'You learn all the attributes of the magic, including its name (for an effect), what it does, any means of activating it (for an item or location), and whether it is cursed.',
      ],
      success: [
        'Для предмета или места вы понимаете, что они делают и как их активировать. Для действующего эффекта узнаёте его название и действие.',
        "For an item or location, you get a sense of what it does and learn any means of activating it. For an ongoing effect, you learn the effect's name and what it does. You can't try again in hopes of getting a critical success.",
      ],
      failure: [
        'Опознать магию не удалось. Повторить попытку можно через 1 день.',
        "You fail to identify the magic and can't try again for 1 day.",
      ],
      criticalFailure: [
        'Вы принимаете магию за что-то другое по выбору мастера.',
        "You misidentify the magic as something else of the GM's choice.",
      ],
    },
  },
  'learn-a-spell': {
    traits: ['concentrate', 'exploration'],
    notes: {
      criticalSuccess: [
        'Вы тратите половину материалов и выучиваете заклинание.',
        'You expend half the materials and learn the spell.',
      ],
      success: [
        'Вы тратите материалы и выучиваете заклинание.',
        'You expend the materials and learn the spell.',
      ],
      failure: [
        'Выучить заклинание не удалось; повторить можно после получения уровня. Материалы не потрачены.',
        "You fail to learn the spell but can try again after you gain a level. The materials aren't expended.",
      ],
      criticalFailure: [
        'Выучить заклинание не удалось; повторить можно после получения уровня. Вы тратите половину материалов.',
        'You fail to learn the spell but can try again after you gain a level. You expend half the materials.',
      ],
    },
  },

  // --- Athletics ---------------------------------------------------------------------------------
  climb: {
    traits: ['move'],
    speedBonus: 'climb',
    notes: {
      criticalSuccess: [
        'Вы поднимаетесь, максимальное расстояние больше на 5 футов.',
        'You move along the incline, increasing the maximum distance by 5 feet.',
      ],
      success: ['Вы поднимаетесь.', 'You move along the incline.'],
      criticalFailure: [
        'Вы падаете. Если вы начали подъём с устойчивой поверхности, вы падаете ничком.',
        'You fall. If you began the climb on stable ground, you fall and land prone.',
      ],
    },
    outcome: { criticalFailure: FALL_PRONE },
  },
  'force-open': {
    traits: ['attack'],
    notes: {
      criticalSuccess: [
        'Вы открываете дверь, окно, ёмкость или ворота и можете их не повредить.',
        'You open the door, window, container, or gate and can avoid damaging it in the process.',
      ],
      success: [
        'Вы выламываете дверь, окно, ёмкость или ворота, и они получают состояние «Сломан».',
        "You break the door, window, container, or gate open, and it gains the broken condition. If it's especially sturdy, the GM might have it take damage but not be broken.",
      ],
      criticalFailure: [
        'Вы заклиниваете предмет: дальнейшие попытки выбить его получают штраф обстоятельства -2.',
        'Your attempt jams the door, window, container, or gate shut, imposing a -2 circumstance penalty on future attempts to Force it Open.',
      ],
    },
  },
  grapple: {
    against: 'fortitude',
    traits: ['attack'],
    weaponTrait: 'grapple',
    notes: {
      criticalSuccess: [
        `Цель скована ${REST_OF_ROUND_RU}, если вы не переместитесь, а она не освободится.`,
        'Your target is restrained until the end of your next turn unless you move or your target Escapes.',
      ],
      success: [
        `Цель схвачена ${REST_OF_ROUND_RU}, если вы не переместитесь, а она не освободится.`,
        'Your target is grabbed until the end of your next turn unless you move or your target Escapes.',
      ],
      failure: [
        'Схватить цель не удалось. Если вы уже удерживали её захватом, она освобождается.',
        'You fail to grab your target. If you already had the target grabbed or restrained using a Grapple, those conditions on the target end.',
      ],
      criticalFailure: [
        'Если вы удерживали цель, она вырывается. Цель может схватить вас, как при успешном Захвате, или заставить вас упасть ничком.',
        'If you already had the target grabbed or restrained, it breaks free. Your target can either grab you, as if it succeeded at using the Grapple action against you, or force you to fall and land prone.',
      ],
    },
    outcome: {
      criticalSuccess: (o) => {
        o.release('target', 'self', 'grabbed');
        o.add('target', 'restrained', undefined, HELD);
      },
      success: (o) => {
        o.release('target', 'self', 'restrained');
        o.add('target', 'grabbed', undefined, HELD);
      },
      failure: letGo,
      criticalFailure: letGo,
    },
    options: {
      criticalFailure: [
        {
          id: 'grab',
          label: ['Цель хватает вас', 'The target grabs you'],
          apply: (o) =>
            o.add('self', 'grabbed', undefined, { until: 'next-turn-end', by: 'target' }),
        },
        { id: 'prone', label: ['Вы падаете ничком', 'You fall prone'], apply: FALL_PRONE },
      ],
    },
  },
  'high-jump': {
    traits: ['move'],
    notes: {
      criticalSuccess: [
        'Вы прыгаете на 8 футов вверх и до 10 футов вперёд.',
        'You Leap up to 8 feet vertically and 10 feet horizontally.',
      ],
      success: [
        'Вы прыгаете на 5 футов вверх и до 5 футов вперёд.',
        'You Leap up to 5 feet vertically and 5 feet horizontally.',
      ],
      failure: ['Вы совершаете обычный Прыжок.', 'You Leap normally.'],
      criticalFailure: ['Вы падаете ничком в своей клетке.', 'You fall prone in your space.'],
    },
    outcome: { criticalFailure: FALL_PRONE },
  },
  'long-jump': {
    traits: ['move'],
    notes: {
      success: [
        'Вы прыгаете на расстояние, равное результату проверки с округлением вниз до 5 футов, но не дальше своей Скорости.',
        "You Leap up to a distance equal to your check result rounded down to the nearest 5 feet. You can't jump farther than your land Speed.",
      ],
      failure: ['Вы совершаете обычный Прыжок вперёд.', 'You make a normal horizontal Leap.'],
      criticalFailure: [
        'Вы совершаете обычный Прыжок вперёд, затем падаете ничком.',
        'You make a normal horizontal Leap, then fall and land prone.',
      ],
    },
    outcome: { criticalFailure: FALL_PRONE },
  },
  reposition: {
    against: 'fortitude',
    traits: ['attack'],
    notes: {
      criticalSuccess: [
        'Вы перемещаете существо на расстояние до 10 футов. Оно должно оставаться в вашей досягаемости, и его нельзя двигать в препятствия и сквозь них.',
        "You move the creature up to 10 feet. It must remain within your reach during this movement, and you can't move it into or through obstacles.",
      ],
      success: [
        'Вы перемещаете цель на расстояние до 5 футов. Она должна оставаться в вашей досягаемости, и её нельзя двигать в препятствия и сквозь них.',
        "You move the target up to 5 feet. It must remain within your reach during this movement, and you can't move it into or through obstacles.",
      ],
      criticalFailure: [
        'Цель может переместить вас на расстояние до 5 футов, как при успешном Перемещении.',
        'The target can move you up to 5 feet as though it successfully Repositioned you.',
      ],
    },
  },
  shove: {
    against: 'fortitude',
    traits: ['attack'],
    weaponTrait: 'shove',
    notes: {
      criticalSuccess: [
        'Вы отталкиваете цель на расстояние до 10 футов и можете пройти за ней на то же расстояние в том же направлении.',
        'You push your target up to 10 feet away from you. You can Stride after it, but you must move the same distance and in the same direction.',
      ],
      success: [
        'Вы отталкиваете цель на 5 футов и можете пройти за ней на то же расстояние в том же направлении.',
        'You push your target back 5 feet. You can Stride after it, but you must move the same distance and in the same direction.',
      ],
      criticalFailure: [
        'Вы теряете равновесие и падаете ничком.',
        'You lose your balance, fall, and land prone.',
      ],
    },
    outcome: { criticalFailure: FALL_PRONE },
  },
  swim: {
    traits: ['move'],
    speedBonus: 'swim',
    notes: {
      criticalSuccess: [
        'Вы плывёте, максимальное расстояние больше на 5 футов.',
        'You move through the water, increasing the maximum distance by 5 feet.',
      ],
      success: ['Вы плывёте.', 'You move through the water.'],
      criticalFailure: [
        'Вы не двигаетесь с места. Если вы задержали дыхание, теряете 1 раунд воздуха.',
        "You make no progress. If you're holding your breath, you lose 1 round of air.",
      ],
    },
  },
  trip: {
    against: 'reflex',
    traits: ['attack'],
    weaponTrait: 'trip',
    notes: {
      criticalSuccess: [
        'Цель падает ничком и получает 1d6 дробящего урона.',
        'The target falls and lands prone and takes 1d6 bludgeoning damage.',
      ],
      success: ['Цель падает ничком.', 'The target falls and lands prone.'],
      criticalFailure: [
        'Вы теряете равновесие и падаете ничком.',
        'You lose your balance and fall and land prone.',
      ],
    },
    outcome: {
      criticalSuccess: (o) => o.add('target', 'prone'),
      success: (o) => o.add('target', 'prone'),
      criticalFailure: FALL_PRONE,
    },
  },
  disarm: {
    against: 'reflex',
    traits: ['attack'],
    weaponTrait: 'disarm',
    notes: {
      criticalSuccess: [
        'Вы выбиваете предмет из рук цели, он падает на землю в её пространстве.',
        "You knock the item out of the target's grasp. It falls to the ground in the target's space.",
      ],
      success: [
        'Хватка цели ослабла: новые попытки Обезоружить её получают бонус обстоятельства +2, а она — штраф обстоятельства -2 к атакам этим предметом и проверкам, где нужна крепкая хватка. Эффект снимает Взаимодействие.',
        "You weaken your target's grasp on the item. Further attempts to Disarm the target of that item gain a +2 circumstance bonus, and the target takes a -2 circumstance penalty to attacks with the item or other checks requiring a firm grasp on the item. The creature can end the effect by Interacting to change its grip on the item.",
      ],
      criticalFailure: [
        'Вы теряете равновесие и застигнуты врасплох до начала вашего следующего хода.',
        'You lose your balance and become off-guard until the start of your next turn.',
      ],
    },
    outcome: {
      success: (o) => o.effect('target', 'effect-disarm-success'),
      criticalFailure: (o) =>
        o.add('self', 'off-guard', undefined, { until: 'next-turn-start', by: 'self' }),
    },
  },
  escape: {
    against: 'athletics',
    traits: ['attack'],
    notes: {
      criticalSuccess: [
        'Вы освобождаетесь и снимаете состояния «Схвачен», «Обездвижен» и «Скован», наложенные целью. Затем можете пройти до 5 футов.',
        'You get free and remove the grabbed, immobilized, and restrained conditions imposed by your chosen target. You can then Stride up to 5 feet.',
      ],
      success: [
        'Вы освобождаетесь и снимаете состояния «Схвачен», «Обездвижен» и «Скован», наложенные целью.',
        'You get free and remove the grabbed, immobilized, and restrained conditions imposed by your chosen target.',
      ],
      criticalFailure: [
        'Вы не освобождаетесь и не можете повторить попытку до своего следующего хода.',
        "You don't get free, and you can't attempt to Escape again until your next turn.",
      ],
    },
    outcome: {
      criticalSuccess: getFree,
      success: getFree,
    },
  },

  // --- Crafting ----------------------------------------------------------------------------------
  repair: {
    traits: ['exploration', 'manipulate'],
    notes: {
      criticalSuccess: [
        'Вы восстанавливаете предмету 10 ОЗ и ещё 10 ОЗ за каждый ранг мастерства в Ремесле.',
        'You restore 10 Hit Points to the item, plus an additional 10 Hit Points per proficiency rank you have in Crafting.',
      ],
      success: [
        'Вы восстанавливаете предмету 5 ОЗ и ещё 5 ОЗ за каждый ранг мастерства в Ремесле.',
        'You restore 5 Hit Points to the item, plus an additional 5 per proficiency rank you have in Crafting.',
      ],
      criticalFailure: [
        'Вы наносите предмету 2d6 урона с учётом его Твёрдости.',
        "You deal 2d6 damage to the item. Apply the item's Hardness to this damage.",
      ],
    },
  },
  craft: {
    traits: ['downtime', 'manipulate'],
    notes: {
      criticalSuccess: [
        'Попытка удалась. Каждый дополнительный день Создания снижает стоимость материалов по вашему уровню + 1 и рангу Ремесла.',
        'Your attempt is successful. Each additional day spent Crafting reduces the materials needed to complete the item by an amount based on your level + 1 and your proficiency rank in Crafting.',
      ],
      success: [
        'Попытка удалась. Каждый дополнительный день Создания снижает стоимость материалов по вашему уровню и рангу Ремесла.',
        'Your attempt is successful. Each additional day spent Crafting reduces the materials needed to complete the item by an amount based on your level and your proficiency rank.',
      ],
      failure: [
        'Закончить предмет не удалось. Материалы можно вернуть полностью. Чтобы попробовать снова, нужно начать сначала.',
        'You fail to complete the item. You can salvage the raw materials you supplied for their full value. If you want to try again, you must start over.',
      ],
      criticalFailure: [
        'Закончить предмет не удалось. 10% материалов испорчено, остальные можно вернуть. Чтобы попробовать снова, нужно начать сначала.',
        'You fail to complete the item. You ruin 10% of the raw materials you supplied, but you can salvage the rest. If you want to try again, you must start over.',
      ],
    },
  },
  'trick-magic-item': {
    traits: ['manipulate'],
    notes: {
      success: [
        'До конца этого хода вы можете активировать предмет так, как если бы умели им пользоваться.',
        'For the rest of the current turn, you can spend actions to activate the item as if you could normally use it.',
      ],
      failure: [
        'Вы не можете применить предмет и пытаться обмануть его снова в этом ходу.',
        "You can't use the item or try to trick it again this turn.",
      ],
      criticalFailure: [
        'Вы не можете применить предмет и пытаться обмануть его снова до следующих ежедневных приготовлений.',
        "You can't use the item, and you can't try to trick it again until your next daily preparations.",
      ],
    },
  },
  'identify-alchemy': {
    traits: ['concentrate', 'exploration', 'secret'],
    notes: {
      success: [
        'Вы опознаёте предмет и способ его активации.',
        'You identify the item and the means of activating it.',
      ],
      failure: [
        'Опознать предмет не удалось, но можно попробовать снова.',
        'You fail to identify the item but can try again.',
      ],
      criticalFailure: [
        'Вы принимаете предмет за другой по выбору мастера.',
        "You misidentify the item as another item of the GM's choice.",
      ],
    },
  },

  // --- Deception ---------------------------------------------------------------------------------
  'create-a-diversion': {
    against: 'perception',
    traits: ['mental'],
    variantTraits: {
      'distracting-words': ['auditory', 'linguistic'],
      gesture: ['manipulate'],
      trick: ['manipulate'],
    },
    notes: {
      success: [
        'Вы становитесь спрятанным от существ, чья КС Внимания не выше вашего результата, до конца хода или пока не сделаете что-то кроме Шага, Спрятаться или Красться. Удар по такому существу застаёт его врасплох, после чего вы обнаружены.',
        'You become hidden to each creature whose Perception DC is less than or equal to your result. This lasts until the end of your turn or until you do anything except Step or use the Stealth skill to Hide or Sneak. If you Strike a creature, the creature remains off-guard against that attack, and you then become observed.',
      ],
      failure: [
        'Вы не отвлекли существ, чья КС Внимания выше вашего результата, и они понимают, что вы пытались их обмануть.',
        "You don't divert the attention of any creatures whose Perception DC exceeds your result, and those creatures are aware you were trying to trick them.",
      ],
    },
    outcome: {
      criticalSuccess: (o) => o.add('self', 'hidden', undefined, THIS_TURN),
      success: (o) => o.add('self', 'hidden', undefined, THIS_TURN),
    },
  },
  impersonate: {
    against: 'perception',
    traits: ['concentrate', 'exploration', 'manipulate', 'secret'],
    notes: {
      success: [
        'Существо верит, что вы тот, за кого себя выдаёте. Если вы поведёте себя иначе, может понадобиться новая проверка.',
        "You trick the creature into thinking you're the person you're disguised as. You might have to attempt a new check if your behavior changes.",
      ],
      failure: [
        'Существо понимает, что вы не тот, за кого себя выдаёте.',
        "The creature can tell you're not who you claim to be.",
      ],
      criticalFailure: [
        'Существо понимает, что вы не тот, за кого себя выдаёте, и узнаёт вас, если знает вас в лицо.',
        "The creature can tell you're not who you claim to be, and it recognizes you if it would know you without a disguise.",
      ],
    },
  },
  lie: {
    against: 'perception',
    traits: ['auditory', 'concentrate', 'linguistic', 'mental', 'secret'],
    notes: {
      success: ['Цель верит вашей лжи.', 'The target believes your lie.'],
      failure: [
        'Цель не верит вашей лжи и до конца разговора получает бонус обстоятельства +4 против ваших попыток Солгать.',
        "The target doesn't believe your lie and gains a +4 circumstance bonus against your attempts to Lie for the duration of your conversation. The target is also more likely to be suspicious of you in the future.",
      ],
    },
  },
  feint: {
    against: 'perception',
    traits: ['mental'],
    notes: {
      criticalSuccess: [
        `Цель застигнута врасплох против ваших атак ближнего боя ${REST_OF_ROUND_RU}.`,
        "You throw your enemy's defenses against you entirely off. The target is off-guard against melee attacks that you attempt against it until the end of your next turn.",
      ],
      success: [
        'Цель застигнута врасплох против вашей следующей атаки ближнего боя до конца этого хода.',
        'Your foe is fooled, but only momentarily. The target is off-guard against the next melee attack that you attempt against it before the end of your current turn.',
      ],
      criticalFailure: [
        `Финт обернулся против вас: вы застигнуты врасплох против атак ближнего боя цели ${REST_OF_ROUND_RU}.`,
        'Your feint backfires. You are off-guard against melee attacks the target attempts against you until the end of your next turn.',
      ],
    },
    outcome: {
      criticalSuccess: (o) => o.offGuardAgainst('target', 'next-turn'),
      success: (o) => o.offGuardAgainst('target', 'next-attack'),
      criticalFailure: (o) => o.offGuardAgainst('self', 'next-turn'),
    },
  },

  // --- Diplomacy ---------------------------------------------------------------------------------
  'bon-mot': {
    against: 'will',
    traits: ['auditory', 'concentrate', 'emotion', 'linguistic', 'mental'],
    notes: {
      criticalSuccess: [
        'Цель отвлечена и получает штраф состояния -3 к Вниманию и спасброскам Воли на 1 минуту. Она может закончить эффект раньше, остроумно ответив вам действием.',
        'The target is distracted and takes a -3 status penalty to Perception and Will saves for 1 minute. The target can end the effect early with a retort to your Bon Mot.',
      ],
      success: [
        'Цель отвлечена и получает штраф состояния -2 к Вниманию и спасброскам Воли на 1 минуту. Она может закончить эффект раньше, остроумно ответив вам действием.',
        'The target is distracted and takes a -2 status penalty to Perception and Will saves for 1 minute. The target can end the effect early with a retort to your Bon Mot.',
      ],
      criticalFailure: [
        'Острота вышла ужасной: вы получаете тот же штраф, что получил бы враг при успехе, на 1 минуту или до вашей следующей удачной Остроты.',
        'Your quip is atrocious. You take the same penalty an enemy would take had you succeeded. This ends after 1 minute or if you issue another Bon Mot and succeed.',
      ],
    },
    outcome: {
      criticalSuccess: (o) => o.effect('target', 'effect-bon-mot', { penalty: -3 }),
      success: (o) => o.effect('target', 'effect-bon-mot', { penalty: -2 }),
      criticalFailure: (o) => o.effect('self', 'effect-bon-mot', { penalty: -2 }),
    },
  },
  'gather-information': {
    traits: ['exploration', 'secret'],
    notes: {
      success: [
        'Вы собираете сведения о человеке или теме. Подробности определяет мастер.',
        'You collect information about the individual or topic. The GM determines the specifics.',
      ],
      criticalFailure: [
        'Вы собираете неверные сведения.',
        'You collect incorrect information about the individual or topic.',
      ],
    },
  },
  'make-an-impression': {
    against: 'will',
    traits: ['auditory', 'concentrate', 'exploration', 'linguistic', 'mental'],
    notes: {
      criticalSuccess: [
        'Отношение цели к вам улучшается на две ступени.',
        "The target's attitude toward you improves by two steps.",
      ],
      success: [
        'Отношение цели к вам улучшается на одну ступень.',
        "The target's attitude toward you improves by one step.",
      ],
      criticalFailure: [
        'Отношение цели к вам ухудшается на одну ступень.',
        "The target's attitude toward you decreases by one step.",
      ],
    },
  },
  request: {
    traits: ['auditory', 'concentrate', 'linguistic', 'mental'],
    notes: {
      criticalSuccess: [
        'Цель соглашается на просьбу без оговорок.',
        'The target agrees to your request without qualifications.',
      ],
      success: [
        'Цель соглашается на просьбу, но может потребовать условий или изменений.',
        'The target agrees to your request, but they might demand added provisions or alterations to the request.',
      ],
      failure: [
        'Цель отказывает, но может предложить что-то менее обременительное.',
        'The target refuses the request, though they might propose an alternative that is less extreme.',
      ],
      criticalFailure: [
        'Цель отказывает, и её отношение к вам ухудшается на одну ступень.',
        'Not only does the target refuse the request, but their attitude toward you decreases by one step due to the temerity of the request.',
      ],
    },
  },

  // --- Intimidation ------------------------------------------------------------------------------
  coerce: {
    against: 'will',
    traits: ['auditory', 'concentrate', 'emotion', 'exploration', 'linguistic', 'mental'],
    notes: {
      criticalSuccess: [
        'Цель выдаёт сведения или выполняет указания, если они не грозят ей вредом, не дольше 1 дня. Затем она становится недоброжелательной, но слишком боится вас, чтобы мстить.',
        "The target gives you the information you seek or agrees to follow your directives so long as they aren't likely to harm the target in any way. The target continues to comply for an amount of time determined by the GM but not exceeding 1 day, at which point the target becomes unfriendly. However, the target is too scared of you to retaliate, at least in the short term.",
      ],
      success: [
        'Как при критическом успехе, но, став недоброжелательной, цель может действовать против вас.',
        'As critical success, but once the target becomes unfriendly, they might decide to act against you, for example by reporting you to the authorities or assisting your enemies.',
      ],
      failure: [
        'Цель не подчиняется и становится недоброжелательной, если ещё не была недоброжелательной или враждебной.',
        "The target doesn't do what you say, and if they were not already unfriendly or hostile, they become unfriendly.",
      ],
      criticalFailure: [
        'Цель отказывается, становится враждебной и не поддаётся вашему Принуждению как минимум 1 неделю.',
        "The target refuses to comply, becomes hostile if they weren't already, and is temporarily immune to your Coercion for at least 1 week.",
      ],
    },
  },
  demoralize: {
    against: 'will',
    traits: ['auditory', 'concentrate', 'emotion', 'fear', 'mental'],
    notes: {
      criticalSuccess: ['Цель получает «Испуг 2».', 'The target becomes frightened 2.'],
      success: ['Цель получает «Испуг 1».', 'The target becomes frightened 1.'],
    },
    outcome: {
      criticalSuccess: (o) => o.add('target', 'frightened', 2),
      success: (o) => o.add('target', 'frightened', 1),
    },
  },

  // --- Medicine ----------------------------------------------------------------------------------
  'administer-first-aid:stabilize': {
    traits: ['manipulate'],
    notes: {
      success: [
        'Цель теряет состояние «При смерти», но остаётся без сознания.',
        'The target loses the dying condition (but remains unconscious).',
      ],
      criticalFailure: [
        'Значение «При смерти» у цели увеличивается на 1.',
        "The target's dying value increases by 1.",
      ],
    },
    outcome: {
      criticalSuccess: stabilize,
      success: stabilize,
      criticalFailure: (o) => void o.change('target', 'dying', 1),
    },
  },
  'administer-first-aid:stop-bleeding': {
    traits: ['manipulate'],
    notes: {
      success: [
        'Цель сразу совершает чистую проверку против продолжительного кровотечения с пониженной КС.',
        'The target benefits from an assisted recovery with the lowered DC for particularly appropriate help.',
      ],
      criticalFailure: [
        'Цель сразу получает урон, равный её продолжительному кровотечению.',
        'The target immediately takes an amount of damage equal to its persistent bleed damage.',
      ],
    },
  },
  'treat-disease': treatAffliction(
    'effect-treat-disease',
    ['downtime', 'manipulate'],
    ['болезни', 'disease'],
  ),
  'treat-poison': treatAffliction('effect-treat-poison', ['manipulate'], ['яда', 'poison']),
  'treat-wounds': {
    traits: ['exploration', 'healing', 'manipulate'],
    notes: {
      criticalSuccess: [
        'Цель восстанавливает 4d8 ОЗ и теряет состояние «Ранен».',
        'The target regains 4d8 Hit Points and loses the wounded condition.',
      ],
      success: [
        'Цель восстанавливает 2d8 ОЗ и теряет состояние «Ранен».',
        'The target regains 2d8 Hit Points and loses the wounded condition.',
      ],
      criticalFailure: ['Цель получает 1d8 урона.', 'The target takes 1d8 damage.'],
    },
    outcome: {
      criticalSuccess: treatWounds,
      success: treatWounds,
      failure: (o) => o.effect('target', 'effect-treat-wounds-immunity'),
      criticalFailure: (o) => o.effect('target', 'effect-treat-wounds-immunity'),
    },
  },

  // --- Nature, performance, society --------------------------------------------------------------
  'command-an-animal': {
    against: 'will',
    traits: ['auditory', 'concentrate'],
    notes: {
      success: [
        'Животное выполняет команду в свой следующий ход.',
        'The animal does as you command on its next turn.',
      ],
      failure: [
        'Животное колеблется или упрямится и ничего не делает.',
        'The animal is hesitant or resistant, and it does nothing.',
      ],
      criticalFailure: [
        'Животное не слушается или понимает вас неправильно и делает что-то другое по выбору мастера.',
        'The animal misbehaves or misunderstands, and it takes some other action determined by the GM.',
      ],
    },
  },
  perform: {
    traits: ['concentrate'],
    variantTraits: {
      acting: ['auditory', 'linguistic', 'visual'],
      comedy: ['auditory', 'linguistic', 'visual'],
      dance: ['move', 'visual'],
      keyboards: ['auditory', 'manipulate'],
      oratory: ['auditory', 'linguistic'],
      percussion: ['auditory', 'manipulate'],
      singing: ['auditory', 'linguistic'],
      strings: ['auditory', 'manipulate'],
      winds: ['auditory', 'manipulate'],
    },
    notes: {
      criticalSuccess: [
        'Выступление впечатляет зрителей, и они, скорее всего, будут о нём рассказывать.',
        "Your performance impresses the observers, and they're likely to share stories of your ability.",
      ],
      success: [
        'Вы проявляете себя, и зрители ценят качество выступления.',
        'You prove yourself, and observers appreciate the quality of your performance.',
      ],
      failure: ['Выступление не удалось.', 'Your performance falls flat.'],
      criticalFailure: ['Вы показываете только неумение.', 'You demonstrate only incompetence.'],
    },
  },
  'create-forgery': {
    traits: ['downtime', 'secret'],
    notes: {
      success: ['Наблюдатель не замечает подделки.', 'The observer does not detect the forgery.'],
      failure: [
        'Наблюдатель понимает, что это подделка.',
        'The observer knows your document is a forgery.',
      ],
    },
  },
  subsist: {
    traits: ['downtime'],
    notes: {
      criticalSuccess: [
        'Вы обеспечиваете себя и ещё одно существо или живёте с удобством.',
        'You either provide a subsistence living for yourself and one additional creature, or you improve your own food and shelter, granting yourself a comfortable living.',
      ],
      success: [
        'Вы находите достаточно еды и простое укрытие от непогоды.',
        'You find enough food and shelter with basic protection from the elements to provide you a subsistence living.',
      ],
      failure: [
        'Вы страдаете от непогоды и недоедаете: вы утомлены, пока не найдёте еду и укрытие.',
        "You're exposed to the elements and don't get enough food, becoming fatigued until you attain sufficient food and shelter.",
      ],
      criticalFailure: [
        'Вы попадаете в неприятности: штраф обстоятельства -2 к проверкам Самообеспечения на 1 неделю, еды нет совсем.',
        "You attract trouble, eat something you shouldn't, or otherwise worsen your situation. You take a -2 circumstance penalty to checks to Subsist for 1 week. You don't find any food at all.",
      ],
    },
    outcome: {
      failure: (o) => o.add('self', 'fatigued'),
      criticalFailure: (o) => o.effect('self', 'effect-adverse-subsist-situation'),
    },
  },

  // --- Stealth -----------------------------------------------------------------------------------
  'avoid-notice': {
    traits: ['exploration'],
    notes: {
      success: [
        'Существо не обнаруживает вас во время перемещения и после него.',
        "You're undetected by the creature during your movement and remain undetected by the creature at the end of it.",
      ],
    },
  },
  'conceal-an-object': {
    against: 'perception',
    traits: ['manipulate', 'secret'],
    notes: {
      success: ['Предмет не замечен.', 'The object remains undetected.'],
      failure: ['Ищущий находит предмет.', 'The searcher finds the object.'],
    },
  },
  hide: {
    against: 'perception',
    traits: ['secret'],
    notes: {
      success: [
        'Если существо вас видело, теперь вы от него спрятаны. Если вы были спрятаны или не обнаружены, так и остаётся.',
        "If the creature could see you, you're now hidden from it instead of observed. If you were hidden from or undetected by the creature, you retain that condition.",
      ],
    },
    outcome: {
      criticalSuccess: hideSelf,
      success: hideSelf,
    },
  },
  sneak: {
    against: 'perception',
    traits: ['move', 'secret'],
    notes: {
      success: [
        'Существо не обнаруживает вас во время перемещения и после него.',
        "You're undetected by the creature during your movement and remain undetected by the creature at the end of it.",
      ],
      failure: [
        'Звук или другой признак выдаёт ваше положение, но вас не видно: вы спрятаны от существа.',
        "A telltale sound or other sign gives your position away, though you still remain unseen. You're hidden from the creature throughout your movement and remain so.",
      ],
      criticalFailure: [
        'Вас заметили: существо вас видит. Если вы невидимы и были спрятаны, вы остаётесь спрятаны.',
        "You're spotted! You're observed by the creature throughout your movement and remain so. If you're invisible and were hidden from the creature, instead of being observed you're hidden throughout your movement and remain so.",
      ],
    },
    outcome: {
      criticalSuccess: (o) => becomeUndetected(o),
      success: (o) => becomeUndetected(o),
      failure: (o) => {
        o.clear('self', 'undetected');
        o.add('self', 'hidden');
      },
      criticalFailure: (o) => {
        o.clear('self', 'undetected');
        if (o.has('self', 'invisible')) o.add('self', 'hidden');
        else o.clear('self', 'hidden');
      },
    },
  },

  // --- Survival ----------------------------------------------------------------------------------
  'sense-direction': {
    traits: ['exploration', 'secret'],
    notes: {
      criticalSuccess: [
        'Вы отлично понимаете, где находитесь, и точно знаете стороны света.',
        'You get an excellent sense of where you are. If you are in an environment with cardinal directions, you know them exactly.',
      ],
      success: [
        'Вы ориентируетесь достаточно, чтобы не заблудиться, и примерно представляете стороны света.',
        'You gain enough orientation to avoid becoming hopelessly lost. If you are in an environment with cardinal directions, you have a sense of those directions.',
      ],
    },
  },
  'cover-tracks': { traits: ['concentrate', 'exploration', 'move'] },
  track: {
    traits: ['concentrate', 'exploration', 'move'],
    notes: {
      success: [
        'Вы находите след или продолжаете идти по нему.',
        "You find the trail or continue to follow the one you're already following.",
      ],
      failure: [
        'Вы теряете след, но можете попробовать снова через 1 час.',
        'You lose the trail but can try again after a 1-hour delay.',
      ],
      criticalFailure: [
        'Вы теряете след и не можете пробовать снова 24 часа.',
        "You lose the trail and can't try again for 24 hours.",
      ],
    },
  },

  // --- Thievery ----------------------------------------------------------------------------------
  'palm-an-object': {
    against: 'perception',
    traits: ['manipulate'],
    notes: {
      success: [
        'Существо не замечает, как вы прячете предмет.',
        'The creature does not notice you Palming the Object.',
      ],
      failure: [
        'Существо замечает, как вы прячете предмет; его реакцию определяет мастер.',
        "The creature notices you Palming the Object, and the GM determines the creature's response.",
      ],
    },
  },
  steal: {
    against: 'perception',
    traits: ['manipulate'],
    notes: {
      success: [
        'Вы крадёте предмет незаметно для владельца и наблюдателей.',
        "You steal the item without the bearer noticing, or an observer doesn't see you take or attempt to take the item.",
      ],
      failure: [
        'Владелец замечает попытку раньше, чем вы взяли предмет, или кражу видит наблюдатель. Реакцию определяет мастер.',
        "The item's bearer notices your attempt before you can take the object, or an observer sees you take or attempt to take the item. The GM determines the response of any creature that notices your theft.",
      ],
    },
  },
  'disable-device': {
    traits: ['manipulate'],
    notes: {
      criticalSuccess: [
        'Вы обезвреживаете устройство или получаете два успеха, если их нужно несколько. Следов нет, и устройство можно взвести снова.',
        'You disable the device, or you achieve two successes toward disabling a device requiring more than one success. You leave no trace of your tampering, and you can rearm the device later, if that type of device can be rearmed.',
      ],
      success: [
        'Вы обезвреживаете устройство или получаете один успех, если их нужно несколько.',
        'You disable the device, or you achieve one success toward disabling a device that requires more than one success.',
      ],
      criticalFailure: ['Вы приводите устройство в действие.', 'You trigger the device.'],
    },
  },
  'pick-a-lock': {
    traits: ['manipulate'],
    notes: {
      criticalSuccess: [
        'Вы открываете замок или получаете два успеха, если их нужно несколько. Следов нет.',
        'You unlock the lock, or you achieve two successes toward opening a lock that requires more than one success. You leave no trace of your tampering.',
      ],
      success: [
        'Вы открываете замок или получаете один успех, если их нужно несколько. При осмотре видно, что замок взломан.',
        'You open the lock, or you achieve one success toward opening a lock that requires more than one success. You leave behind damage that indicates the lock was picked on close scrutiny.',
      ],
      criticalFailure: [
        'Вы ломаете инструменты и оставляете заметные следы. Инструменты нужно починить или заменить отмычки.',
        'You break your toolkit and leave behind obvious damage. Fixing a broken toolkit requires using Crafting to Repair it or else swapping in replacement picks.',
      ],
    },
  },

  // --- Extras ------------------------------------------------------------------------------------
  'arrest-a-fall': {
    notes: {
      success: ['Вы не получаете урона от падения.', 'You take no damage from the fall.'],
    },
  },
  'recovery-check': {
    notes: {
      criticalSuccess: ['«При смерти» уменьшается на 2.', 'Reduce your dying value by 2.'],
      success: ['«При смерти» уменьшается на 1.', 'Reduce your dying value by 1.'],
      failure: ['«При смерти» увеличивается на 1.', 'Increase your dying value by 1.'],
      criticalFailure: ['«При смерти» увеличивается на 2.', 'Increase your dying value by 2.'],
    },
    outcome: {
      criticalSuccess: recover(-2),
      success: recover(-1),
      failure: recover(1),
      criticalFailure: recover(2),
    },
  },
  'grab-an-edge': {
    traits: ['manipulate'],
    notes: {
      criticalSuccess: [
        'Вы хватаетесь за край, даже если руки заняты, и получаете урон от падения, как если бы пролетели на 30 футов меньше.',
        'You grab the edge or handhold, whether or not you have a hand free. You still take damage from the distance fallen so far, but you treat the fall as though it were 30 feet shorter.',
      ],
      success: [
        'Вы хватаетесь за край свободной рукой и получаете урон от падения, как если бы пролетели на 20 футов меньше.',
        'If you have at least one hand free, you grab the edge or handhold, stopping your fall. You still take damage from the distance fallen so far, but you treat the fall as though it were 20 feet shorter.',
      ],
      criticalFailure: [
        'Вы продолжаете падать и получаете 10 дробящего урона за каждые 20 футов, которые пролетели.',
        "You continue to fall, and if you've fallen 20 feet or more before you use this reaction, you take 10 bludgeoning damage from the impact for every 20 feet fallen.",
      ],
    },
  },
};

/** Recovery check: whoever stops dying stays unconscious and gains a wound. */
function recover(delta: number): (o: OutcomeSink) => void {
  return (o) => {
    if (!o.has('self', 'dying') || o.change('self', 'dying', delta) > 0) return;
    o.add('self', 'unconscious');
    o.change('self', 'wounded', 1);
  };
}

function stabilize(o: OutcomeSink): void {
  if (!o.has('target', 'dying')) return;
  o.clear('target', 'dying');
  o.add('target', 'unconscious');
  // Losing the dying condition always leaves a wound
  o.change('target', 'wounded', 1);
}

function treatWounds(o: OutcomeSink): void {
  o.clear('target', 'wounded');
  o.effect('target', 'effect-treat-wounds-immunity');
}

function hideSelf(o: OutcomeSink): void {
  if (!o.has('self', 'undetected')) o.add('self', 'hidden');
}

function becomeUndetected(o: OutcomeSink): void {
  o.clear('self', 'hidden');
  o.add('self', 'undetected');
}

function treatAffliction(slug: string, traits: readonly string[], kind: Line): ActionCheckDef {
  const note = (bonus: string): Line => [
    `Существо получает бонус обстоятельства ${bonus} к следующему спасброску против ${kind[0]}.`,
    `You grant the creature a ${bonus} circumstance bonus to its next saving throw against the ${kind[1]}.`,
  ];
  return {
    traits,
    notes: {
      criticalSuccess: note('+4'),
      success: note('+2'),
      criticalFailure: [
        `Существо получает штраф обстоятельства -2 к следующему спасброску против ${kind[0]}.`,
        `Your efforts cause the creature to take a -2 circumstance penalty to its next save against the ${kind[1]}.`,
      ],
    },
    outcome: {
      criticalSuccess: (o) => o.effect('target', slug, { bonus: 4 }),
      success: (o) => o.effect('target', slug, { bonus: 2 }),
      criticalFailure: (o) => o.effect('target', slug, { bonus: -2 }),
    },
  };
}

/** Definition of an action, or of one of its variants when they differ (Administer First Aid). */
export function actionCheckOf(action: string, variant?: string): ActionCheckDef | undefined {
  return (variant ? ACTION_CHECKS[`${action}:${variant}`] : undefined) ?? ACTION_CHECKS[action];
}

export function actionTraitsOf(action: string, variant?: string): string[] {
  const def = actionCheckOf(action, variant);
  return [...(def?.traits ?? []), ...((variant && def?.variantTraits?.[variant]) || [])].sort();
}

const DEGREES: readonly DegreeOfSuccess[] = [
  'criticalSuccess',
  'success',
  'failure',
  'criticalFailure',
];

/** Names the result a note belongs to: without a DC all of them are shown (`Notes.success` and the rest). */
export function withResultNames(
  notes: readonly ChatCardOutcomeNote[],
  locale: 'ru' | 'en',
): ChatCardOutcomeNote[] {
  return notes.map((note) => {
    const { outcomes } = note;
    if (note.title || !outcomes?.length) return note;
    const plain = (['success', 'failure'] as const).find((degree) => outcomes.includes(degree));
    return { ...note, title: DEGREE_OF_SUCCESS_LABELS[plain ?? outcomes[0]!][locale] };
  });
}

/** A result without a text of its own reads as the plain one: a critical success as a success. */
export function outcomeNotesOf(
  def: ActionCheckDef | undefined,
  locale: 'ru' | 'en',
): { text: string; outcomes: DegreeOfSuccess[] }[] {
  const out: { text: string; outcomes: DegreeOfSuccess[] }[] = [];
  for (const degree of DEGREES) {
    const plain =
      degree === 'criticalSuccess' ? 'success' : degree === 'criticalFailure' ? 'failure' : degree;
    const line = def?.notes?.[degree] ?? def?.notes?.[plain];
    if (!line) continue;
    const text = line[locale === 'ru' ? 0 : 1];
    const known = out.find((n) => n.text === text);
    if (known) known.outcomes.push(degree);
    else out.push({ text, outcomes: [degree] });
  }
  return out;
}
