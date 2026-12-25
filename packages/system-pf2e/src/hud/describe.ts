import type { TokenHudInteractionResult } from '@delve/sdk';
import { formatTraitLabel } from '../compendium/index.js';
import { pf2eEffectLibrary, slugRef } from '../effects/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import type { HudActionContext } from './shared.js';

/**
 * Text of the general actions (Grapple, Escape, Aid…). The cards of `pf2e-hud` point to compendium items
 * (`sourceId`): the name opens the description, the icon sends it to the chat.
 */
const REFS: Readonly<Record<string, string>> = {
  'bon-mot': slugRef('feat', 'bon-mot'),
  'borrow-arcane-spell': slugRef('action', 'borrow-an-arcane-spell'),
  'disable-device': slugRef('action', 'disable-a-device'),
};

/** Ids of a card whose text comes from the compendium. */
export const infoOf = (key: string): { describeActionId: string; chatActionId: string } => ({
  describeActionId: `describe-action:${key}`,
  chatActionId: `action-to-chat:${key}`,
});

export function handleDescribe(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const match = /^(describe-action|action-to-chat):([a-z0-9-]+)$/.exec(actionId);
  if (!match) return undefined;
  const key = match[2]!;
  const ref = REFS[key] ?? slugRef('action', key);
  const entry = pf2eEffectLibrary.lookup(ref);
  if (entry === undefined) return { pending: pf2eEffectLibrary.load([ref]) };
  if (!entry) {
    return {
      refused: true,
      message: ctx.t('Описания нет в компендиуме', 'No description in the compendium'),
    };
  }
  const ru = ctx.locale === 'ru';
  const card = {
    title: ru ? entry.nameRu : entry.nameEn,
    img: resolvePf2eIcon(entry.img, entry.category),
    traits: entry.traits.map((trait) => formatTraitLabel(trait, ctx.locale)),
    content: ru ? entry.descRu : entry.descEn,
  };
  return match[1] === 'describe-action' ? { describe: card } : { chatCard: card };
}
