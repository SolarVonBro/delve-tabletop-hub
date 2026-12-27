import type { TextLink, TextSource, TokenHudModelProvider } from '@delve/sdk';
import {
  fillFormulaData,
  hiddenCheckParams,
  itemOfMessage,
  mapTextLinks,
  originOfMessage,
  splitFlavor,
  type ItemDocument,
  type LinkParams,
  type TextLinkRef,
  type TextOrigin,
} from '@delve/shared';
import type { CheckSubject, CheckWorld } from './checkOutcomes';

/** Links in texts (`@Check[…]`, `@Damage[…]`): whose they are and what their creature makes of them. */

export type LinkWorld = Pick<
  CheckWorld,
  'message' | 'token' | 'actorOfToken' | 'actor' | 'hasPlayerOwner' | 'item' | 'nestedItem'
>;

/** The creature and the item a text belongs to. */
export function sourceOfText(world: LinkWorld, origin: TextOrigin): TextSource {
  const message = origin.messageId ? world.message(origin.messageId) : null;
  const { actorId, tokenId, itemId, rank } = message ? originOfMessage(message) : origin;
  const token = tokenId ? world.token(tokenId) : null;
  const actor = token ? world.actorOfToken(token) : actorId ? world.actor(actorId) : null;
  const item: ItemDocument | null = itemId
    ? (itemOfMessage(message) ??
      actor?.items.find((it) => it.id === itemId) ??
      (actor && world.nestedItem?.(actor, itemId)) ??
      world.item?.(itemId) ??
      null)
    : null;
  return {
    actor,
    token,
    item,
    ...(rank ? { rank } : {}),
    hasPlayerOwner: actor !== null && world.hasPlayerOwner(actor),
  };
}

/** The link as the system reads it: a DC that was taken out of the text comes back from the message. */
export function linkOf(world: LinkWorld, link: TextLinkRef): TextLink {
  const message = link.messageId ? world.message(link.messageId) : null;
  const hidden = message && hiddenCheckParams(message.content, link.params);
  return { ...sourceOfText(world, link), params: { ...link.params, ...hidden } };
}

export const subjectOfLink = (world: LinkWorld, link: TextLinkRef): CheckSubject => {
  const { token = null, actor } = sourceOfText(world, link);
  return { token, actor };
};

export interface LinkRules {
  readonly provider: Pick<TokenHudModelProvider, 'checkLink' | 'damageLink'> | null;
  readonly rollData?: (source: TextSource) => Readonly<Record<string, unknown>>;
  readonly locale: 'ru' | 'en';
  readonly getSetting?: (key: string) => unknown;
}

const NO_DATA = {};

/** The formula with the numbers of the creature of the text. */
export const fillFormula = (formula: string, source: TextSource, { rollData }: LinkRules): string =>
  formula.includes('@') ? fillFormulaData(formula, rollData?.(source) ?? NO_DATA) : formula;

/**
 * A text on its way to the chat: its readers may know nothing about the creature, so its numbers go along
 * (`TextEditorPF2e` does the same when a card is made).
 */
export function settleLinks(text: string, source: TextSource, rules: LinkRules): string {
  const { provider, locale, getSetting } = rules;
  const viewer = { isGm: true, source, getSetting };
  return mapTextLinks(text, {
    check: (params) => provider?.checkLink?.(params, locale, viewer)?.params ?? null,
    damage: (raw, label) => {
      const known = label ?? provider?.damageLink?.(damageParams(raw), locale, viewer)?.label;
      return known === undefined ? null : { label: known, name: source.item?.name };
    },
    roll: (formula) => (formula.includes('@') ? fillFormula(formula, source, rules) : null),
  });
}

/** The formula of a damage link stands first and may hold colons and bars of its own kind. */
export function damageParams(raw: string): LinkParams {
  const [value = '', ...rest] = raw.split('|');
  return {
    ...Object.fromEntries(
      rest.map((part) => {
        const colon = part.indexOf(':');
        return colon > 0
          ? [part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim()]
          : [part.trim().toLowerCase(), 'true'];
      }),
    ),
    value: value.trim(),
  };
}

const ROLL_COMMAND =
  /^(\/(?:r|roll|gmr|gmroll|br|broll|blindroll|sr|selfroll|pr|publicroll)\s+)([\s\S]+)$/i;

/** What a user typed: `/r 1d20 + @abilities.str.mod` rolls with the numbers of the speaker. */
export function settleTyped(input: string, source: TextSource, rules: LinkRules): string {
  const [, command, body] = ROLL_COMMAND.exec(input) ?? [];
  if (!command || !body) return settleLinks(input, source, rules);
  if (!body.includes('@')) return input;
  const { formula, flavor } = splitFlavor(body);
  return `${command}${fillFormula(formula, source, rules)}${flavor ? ` # ${flavor}` : ''}`;
}
