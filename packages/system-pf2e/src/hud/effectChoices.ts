import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { TokenHudInteractionResult } from '@delve/sdk';
import { entryFromItem } from '../creation/itemRules.js';
import {
  buildEffectItems,
  preloadSelfEffects,
  resolveSelfEffect,
  selfEffectUuid,
  type EffectBuildResult,
  type EffectChoiceRequest,
  type SelfEffect,
} from '../effects/index.js';
import { rec, type HudActionContext } from './shared.js';

/**
 * HUD side of effects with choices. Answers travel in the action id, `use-action:<itemId>?<json>`,
 * so every question is an ordinary dialog whose buttons run the same action with one more answer.
 */
export type EffectAnswers = Readonly<Record<string, unknown>>;

export function splitAnswers(arg: string): {
  readonly id: string;
  readonly answers: EffectAnswers;
} {
  const cut = arg.indexOf('?');
  if (cut < 0) return { id: arg, answers: {} };
  try {
    return {
      id: arg.slice(0, cut),
      answers: rec(JSON.parse(decodeURIComponent(arg.slice(cut + 1)))),
    };
  } catch {
    return { id: arg.slice(0, cut), answers: {} };
  }
}

export const withAnswers = (action: string, answers: EffectAnswers): string =>
  `${action}?${encodeURIComponent(JSON.stringify(answers))}`;

export function askChoice(
  request: EffectChoiceRequest,
  action: string,
  answers: EffectAnswers,
  prompt = request.prompt,
): TokenHudInteractionResult {
  return {
    dialog: {
      title: request.effectName,
      hint: prompt,
      img: request.img,
      options: [
        ...request.choices,
        ...(request.noneLabel ? [{ label: request.noneLabel, value: null }] : []),
      ].map((c) => ({
        label: c.label,
        img: 'img' in c ? c.img : undefined,
        actionId: withAnswers(action, { ...answers, [request.flag]: c.value }),
      })),
    },
  };
}

export type SelfEffectOutcome =
  | { readonly items: readonly ItemDocument[] }
  /** The effect could not be made yet: this is the answer to the click. */
  | { readonly result: TokenHudInteractionResult }
  /** `linked`: there should be an effect, but the installed compendium has none. */
  | { readonly none: true; readonly linked: boolean };

/** The effect of an action, feat or stance, ready to be put on its user. */
/** An effect made in this world, as an entry; `null` = the viewer has no access to it, or it is gone. */
function worldEffect(ctx: HudActionContext, item: ItemDocument): SelfEffect | null {
  const ref = selfEffectUuid(item.system);
  if (!ref?.startsWith('Item.')) return null;
  const effect = ctx.viewer.getWorldItems?.().find((it) => `Item.${it.id}` === ref);
  return effect?.type === 'effect'
    ? { state: 'ready', ref, entry: entryFromItem(effect, `item-${effect.id}`) }
    : null;
}

/** Why the effect that an item names has not been put on anybody. */
export function effectNotFound(ctx: HudActionContext, item: ItemDocument): string {
  return selfEffectUuid(item.system)?.startsWith('Item.')
    ? ctx.t(
        `Эффект способности «${item.name}» сделан в этом мире и вам не открыт: попросите ведущего дать к нему доступ`,
        `The effect of "${item.name}" was made in this world and is not shared with you: ask the GM for access`,
      )
    : ctx.t(
        `Эффект способности «${item.name}» не найден в компендиуме и не применён`,
        `The effect of "${item.name}" is not in the compendium and was not applied`,
      );
}

export function makeSelfEffect(
  ctx: HudActionContext,
  item: ItemDocument,
  action: string,
  answers: EffectAnswers,
  traits?: readonly string[],
): SelfEffectOutcome {
  const found = worldEffect(ctx, item) ?? resolveSelfEffect(item);
  if (found.state === 'loading') {
    return {
      result: {
        refused: true,
        message: ctx.t(
          `Загружаются данные эффекта: ${item.name}`,
          `Loading effect data: ${item.name}`,
        ),
        pending: preloadSelfEffects([item]),
      },
    };
  }
  if (found.state === 'none') return { none: true, linked: found.linked };
  const built: EffectBuildResult = buildEffectItems({
    entry: found.entry,
    ref: found.ref,
    actor: ctx.prepared,
    origin: ctx.prepared,
    locale: ctx.locale,
    choices: answers,
    sourceItem: item,
    traits,
  });
  return built.choice
    ? { result: askChoice(built.choice, action, answers) }
    : { items: built.items };
}

/** Starts loading the effects behind the cards that are shown; nothing waits for it. */
export function preloadFor(actor: ActorDocument, items: readonly ItemDocument[]): void {
  if (actor.items.length > 0 && items.length > 0) void preloadSelfEffects(items);
}
