import type { TextLink, TextSource, TokenHudModelProvider } from '@delve/sdk';
import {
  fillFormulaData,
  hiddenCheckParams,
  itemOfMessage,
  legacyCheckMatches,
  mapTextLinks,
  originOfMessage,
  resolveFormulaData,
  splitFlavor,
  visibleJournalChecks,
  type ActorDocument,
  type FormulaDataResolution,
  type ItemDocument,
  type LinkParams,
  type TextLinkRef,
  type TextOrigin,
  type VisibilityViewer,
} from '@delve/shared';
import type { CheckSubject, CheckWorld } from './checkOutcomes';

/** Links in texts (`@Check[…]`, `@Damage[…]`): whose they are and what their creature makes of them. */

export type LinkWorld = Pick<
  CheckWorld,
  'message' | 'token' | 'actorOfToken' | 'actor' | 'hasPlayerOwner' | 'item' | 'nestedItem'
> &
  Partial<Pick<CheckWorld, 'source' | 'sourceOfToken'>>;

/** A limited NPC/character view has no attributes or abilities; its defaults are not real numbers. */
export function actorSourceIsIncomplete(actor: ActorDocument | null | undefined): boolean {
  if (!actor) return false;
  const system = actor.system as Record<string, unknown> | undefined;
  if (!system || typeof system !== 'object') return true;
  if (Object.keys(system).length === 0) return true;
  if (
    actor.type === 'character' ||
    actor.type === 'npc' ||
    actor.type === 'hazard' ||
    actor.type === 'vehicle'
  ) {
    return system['attributes'] === undefined && system['abilities'] === undefined;
  }
  return false;
}

/** An item the viewer may not read has no fields; a formula never invents them. */
export function itemSourceIsIncomplete(item: ItemDocument | null | undefined): boolean {
  if (!item) return false;
  const system = item.system as Record<string, unknown> | undefined;
  return !system || typeof system !== 'object' || Object.keys(system).length === 0;
}

/** The creature and the item a text belongs to. */
export function sourceOfText(
  world: LinkWorld,
  origin: TextOrigin,
  /** A temporary document of a preview, or the prepared document of the open sheet. */
  local?: TextSource,
): TextSource {
  const message = origin.messageId ? world.message(origin.messageId) : null;
  const { actorId, tokenId, itemId, rank } = message ? originOfMessage(message) : origin;
  const localApplies = local !== undefined && !message;
  const token = localApplies
    ? (local.token ?? (tokenId ? world.token(tokenId) : null))
    : tokenId
      ? world.token(tokenId)
      : null;
  const actor = localApplies
    ? (local.actor ?? (token ? world.actorOfToken(token) : actorId ? world.actor(actorId) : null))
    : token
      ? world.actorOfToken(token)
      : actorId
        ? world.actor(actorId)
        : null;
  const snapshot = message ? itemOfMessage(message) : null;
  const rawActor = localApplies
    ? null
    : token
      ? (world.sourceOfToken?.(token) ??
        (token.actorId ? world.source?.(token.actorId) : null) ??
        null)
      : actorId
        ? (world.source?.(actorId) ?? null)
        : null;
  let item: ItemDocument | null = null;
  if (itemId) {
    if (snapshot && snapshot.id === itemId) item = snapshot;
    else if (localApplies && local.item && local.item.id === itemId) item = local.item;
    else if (actor) {
      item =
        actor.items.find((it) => it.id === itemId) ?? world.nestedItem?.(actor, itemId) ?? null;
    } else if (!actorId && !tokenId) {
      // A world item of its own; an embedded item of a missing actor is never replaced by one
      // that happens to have the same id.
      item = world.item?.(itemId) ?? null;
    }
  } else if (localApplies) {
    item = local.item ?? null;
  }
  const rawItem = item
    ? (rawActor?.items.find((it) => it.id === item.id) ??
      (rawActor ? world.nestedItem?.(rawActor, item.id) : null) ??
      null)
    : null;
  const actorIncomplete = localApplies
    ? local.actorIncomplete === true
    : actor !== null && actorSourceIsIncomplete(rawActor);
  const itemIncomplete = localApplies
    ? local.itemIncomplete === true
    : item !== null &&
      (snapshot && snapshot.id === item.id
        ? itemSourceIsIncomplete(snapshot)
        : itemSourceIsIncomplete(rawItem ?? item));
  const finalRank = rank ?? local?.rank;
  return {
    actor,
    token,
    item,
    ...(finalRank !== undefined ? { rank: finalRank } : {}),
    hasPlayerOwner:
      localApplies && local.hasPlayerOwner !== undefined
        ? local.hasPlayerOwner
        : actor !== null && world.hasPlayerOwner(actor),
    ...(actorIncomplete ? { actorIncomplete: true } : {}),
    ...(itemIncomplete ? { itemIncomplete: true } : {}),
  };
}

/** The link as the system reads it: a DC that was taken out of the text comes back from the message. */
export function linkOf(world: LinkWorld, link: TextLinkRef): TextLink {
  const message = link.messageId ? world.message(link.messageId) : null;
  const hidden = message && hiddenCheckParams(message.content, link.params);
  return { ...sourceOfText(world, link), params: { ...link.params, ...hidden } };
}

const canonicalCheckParams = (params: LinkParams): string =>
  JSON.stringify(
    Object.entries(params)
      .filter(([key]) => key !== 'shown' && key !== 'jref')
      .sort(([a], [b]) => a.localeCompare(b)),
  );

const sameCheckParams = (a: LinkParams, b: LinkParams): boolean =>
  canonicalCheckParams(a) === canonicalCheckParams(b);

/**
 * Restores the exact check of an old `#index` / public link from the current host message. The
 * visible text is checked too, so a check in a closed HTML block is never returned. `null` means
 * the link is stale, hidden or ambiguous and the caller must refresh the message instead of
 * picking the first check with the same type and DC.
 */
export function legacyChatCheckParams(
  originalContent: string,
  visibleContent: string,
  params: LinkParams,
  viewer: VisibilityViewer,
): Record<string, string> | null {
  const dc = params['dc'] ?? '';
  const hiddenIndex = /^#(\d+)$/.exec(dc);
  if (hiddenIndex) {
    const index = Number(hiddenIndex[1]);
    const written = hiddenCheckParams(originalContent, params);
    if (!written) return null;
    const visible = visibleJournalChecks(originalContent, viewer).filter(
      (candidate) =>
        candidate.checkIndex === index &&
        legacyCheckMatches(candidate.params, params) &&
        sameCheckParams(candidate.params, written),
    );
    if (visible.length === 0) return null;
    return visible.every((candidate) => sameCheckParams(candidate.params, written))
      ? { ...written }
      : null;
  }
  if (!dc) return null;
  const candidates = visibleJournalChecks(visibleContent, viewer).filter(
    (candidate) => candidate.params['dc'] === dc && legacyCheckMatches(candidate.params, params),
  );
  if (candidates.length === 0) return null;
  const first = candidates[0]!.params;
  return candidates.every((candidate) => sameCheckParams(candidate.params, first))
    ? { ...first }
    : null;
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
  /**
   * Chat publication: do not bake an automatically calculated damage label into the message.
   * Every reader resolves it from what ACL lets them see; an authored label is kept as written.
   */
  readonly deferDamageLabels?: boolean;
}

const NO_DATA = {};

/** Incomplete views (limited actors, unreadable items) never give a formula their defaults. */
const formulaSource = (source: TextSource): TextSource =>
  source.actorIncomplete || source.itemIncomplete
    ? {
        ...source,
        actor: source.actorIncomplete ? null : source.actor,
        item: source.itemIncomplete ? null : source.item,
      }
    : source;

/** The formula with the numbers of the creature of the text, or the context it is missing. */
export const resolveFormula = (
  formula: string,
  source: TextSource,
  { rollData }: Pick<LinkRules, 'rollData'>,
): FormulaDataResolution => {
  if (!formula.includes('@')) return { status: 'resolved', formula };
  const data = rollData?.(formulaSource(source)) ?? NO_DATA;
  return resolveFormulaData(formula, data);
};

/** The formula with the numbers of the creature of the text; a formula without context stays as written. */
export const fillFormula = (
  formula: string,
  source: TextSource,
  rules: Pick<LinkRules, 'rollData'>,
): string => {
  const resolved = resolveFormula(formula, source, rules);
  return resolved.status === 'resolved' ? resolved.formula : formula;
};

/**
 * A text on its way to the chat: its readers may know nothing about the creature, so its numbers go along
 * (`TextEditorPF2e` does the same when a card is made).
 */
export function settleLinks(text: string, source: TextSource, rules: LinkRules): string {
  const { provider, locale, getSetting, deferDamageLabels } = rules;
  const viewer = { isGm: true, source, getSetting };
  return mapTextLinks(text, {
    check: (params) => provider?.checkLink?.(params, locale, viewer)?.params ?? null,
    damage: (raw, label) => {
      // A published chat card keeps only what its author wrote: an automatic label would carry
      // numbers derived from the creature into every reader's copy, including those denied the
      // creature. Each client resolves it from its own ACL-filtered source instead.
      if (deferDamageLabels) return label ? { label } : null;
      const link = provider?.damageLink?.(damageParams(raw), locale, viewer);
      // A formula whose context is missing is left for the reader who has the creature.
      if (!label && link?.resolution && link.resolution.status !== 'resolved') return null;
      const known = label ?? link?.label;
      return known === undefined ? null : { label: known, name: source.item?.name };
    },
    roll: (formula) => {
      if (!formula.includes('@')) return null;
      const resolved = resolveFormula(formula, source, rules);
      return resolved.status === 'resolved' ? resolved.formula : null;
    },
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
  // What a user typed by hand keeps the Foundry `replaceFormulaData` rule (a missing path is 0).
  const filled = fillFormulaData(formula, rules.rollData?.(formulaSource(source)) ?? NO_DATA);
  return `${command}${filled}${flavor ? ` # ${flavor}` : ''}`;
}
