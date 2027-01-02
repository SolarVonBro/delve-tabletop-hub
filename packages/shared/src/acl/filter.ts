import { hideCheckDcs } from '../vtt/links/index.js';
import { cloneDefault } from '../schema/index.js';
import {
  OWNERSHIP_LEVELS,
  createDocument,
  type ActorDocument,
  type CardsDocument,
  type ChatMessageDocument,
  type CombatDocument,
  type CompendiumPackDocument,
  type CoreDocumentType,
  type CoreDocumentTypeMap,
  type DocumentFlags,
  type FogExplorationDocument,
  type ItemDocument,
  type JournalEntryDocument,
  type JournalPageDocument,
  type NoteDocument,
  type MacroDocument,
  type PlaylistDocument,
  type RollTableDocument,
  type SceneDocument,
  type SettingDocument,
  type TokenAura,
  type TokenDocument,
  type UserDocument,
  type RegionDocument,
  type WallDocument,
} from '../documents/index.js';
import { isSharedBehavior } from '../vtt/regions/index.js';
import { isGmFlagKey } from './gmFlags.js';
import { isGamemaster, resolveOwnership, type AclUser } from './permissions.js';
import { hasPlayerOwner, withPlayerOwnedMark } from './playerOwner.js';
import { withRemains, type TokenRemains } from './remains.js';
import { withShownIcons } from './shownIcons.js';
import type { TokenHealthPrivacy, TokenPrivacy } from './tokenPrivacy.js';

export interface HostFilterContext {
  actorsById?: ReadonlyMap<string, ActorDocument>;
  journalsById?: ReadonlyMap<string, JournalEntryDocument>;
  /** Optional world token privacy settings used to strip enemy HP/delta/conditions on the host. */
  tokenPrivacy?: TokenPrivacy;
  /** Users of the world: tells players which tokens belong to a player's actor (Party Vision). */
  users?: readonly (AclUser & { readonly name?: string })[];
  /** Finds a token on any scene: decides whether players may read its name in the tracker and the chat. */
  findToken?: (tokenId: string) => TokenDocument | undefined;
  /** What the game system shows of an actor to a player who does not own it. */
  actorView?: ActorViewFilter;
  /** What a dead creature leaves to everybody. */
  tokenRemains?: TokenRemainsReader;
  /** World settings of the game system. */
  systemSetting?: (key: string) => unknown;
  /** Users whose token went to a scene that is not the active one: they see that scene. */
  sentTo?: ReadonlyMap<string, string>;
}

/** `actor` is the stored one; the token may have changed it. `null` = there is nothing to take. */
export type TokenRemainsReader = (
  token: TokenDocument,
  actor: ActorDocument,
  options: Pick<ActorViewOptions, 'systemSetting'>,
) => TokenRemains | null;

/** The part of an actor that a viewer without ownership receives instead of the whole system data. */
export type ActorView = Pick<ActorDocument, 'system' | 'items'>;

/**
 * Decides what a player who does not own the actor receives. `null` keeps the rule of the core: nothing
 * but the name and the portrait with limited access, everything with observer access.
 */
export type ActorViewFilter = (
  actor: ActorDocument,
  access: 'limited' | 'observer',
  options?: ActorViewOptions,
) => ActorView | null;

export interface ActorViewOptions {
  /** The world keeps conditions and effects of such creatures from the players. */
  readonly hidesConditions?: boolean;
  /** `actor` holds only what a token changed in its actor: the view adds nothing to it. */
  readonly isDelta?: boolean;
  /** The actor that the token has changed, together with `isDelta`. */
  readonly base?: ActorDocument;
  /** World settings of the game system. */
  readonly systemSetting?: (key: string) => unknown;
}

function hidesConditions(
  disposition: TokenDocument['disposition'],
  privacy: TokenPrivacy | undefined,
): boolean {
  const ally = disposition === 'friendly' ? privacy?.allyConditionsVisibility : undefined;
  return (ally ?? privacy?.enemyConditionsVisibility ?? 'all') !== 'all';
}

/** Nothing of an item that is meant for the GM alone. */
const withoutGmParts = (item: ItemDocument): ItemDocument => ({
  ...item,
  gmNotes: '',
  flags: stripGmFlags(item.flags),
});

/** PF2e `TokenDocument#playersCanSeeName`: the nameplate is shown to everyone, or a player owns the actor. */
function isNameHidden(
  token: Pick<TokenDocument, 'displayName'>,
  actor: ActorDocument | undefined,
  context: HostFilterContext,
): boolean {
  return (
    token.displayName !== 'always' &&
    token.displayName !== 'hover' &&
    !hasPlayerOwner(actor, context.users ?? [])
  );
}

/** Whether a combatant or a chat message must not name this creature to players. */
export function isCreatureNameHidden(
  tokenId: string | null | undefined,
  actorId: string | null | undefined,
  context: HostFilterContext | undefined,
): boolean {
  if (!context?.tokenPrivacy?.namesFollowTokens) return false;
  const token = tokenId ? context.findToken?.(tokenId) : undefined;
  const actor = context.actorsById?.get(token?.actorId ?? actorId ?? '');
  // A token that is gone is judged by the prototype of its actor
  const shown = token ?? actor?.prototypeToken;
  return shown ? isNameHidden(shown, actor, context) : false;
}

const SECRET_TAG_NAMES = new Set(['section', 'div', 'aside', 'blockquote', 'span', 'p']);
const SECRET_ATTR_REGEX =
  /(?:\bdata-(?:delve-)?secret\b(?:\s*=\s*(?:"(?:true|1|gm|)"|'(?:true|1|gm|)'|true|1))?|\bclass\s*=\s*(?:"[^"]*\b(?:secret|gm-only|delve-secret)\b[^"]*"|'[^']*\b(?:secret|gm-only|delve-secret)\b[^']*'))/i;

/**
 * Strips GM-only secret HTML blocks (Foundry `<section class="secret">`, Delve `<div data-secret="true">`,
 * `<div data-delve-secret>`, `.gm-only`) safely even when blocks contain nested elements of the same tag.
 */
export function stripSecretHtml(html: string): string {
  if (!html) return html;
  const tagRegex = /<\/?([a-zA-Z][a-zA-Z0-9-]*)(\s[^<>]*)?\/?>/g;
  let result = '';
  let lastIndex = 0;
  let skipTagName: string | null = null;
  let skipDepth = 0;

  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(html)) !== null) {
    const fullTag = match[0];
    const tagName = match[1]!.toLowerCase();
    const attrs = match[2] ?? '';
    const isClosing = fullTag.startsWith('</');
    const isSelfClosing = fullTag.endsWith('/>');

    if (skipTagName !== null) {
      if (tagName === skipTagName && !isSelfClosing) {
        if (isClosing) {
          skipDepth -= 1;
          if (skipDepth === 0) {
            skipTagName = null;
            lastIndex = tagRegex.lastIndex;
          }
        } else {
          skipDepth += 1;
        }
      }
      continue;
    }

    if (!isClosing && SECRET_TAG_NAMES.has(tagName) && SECRET_ATTR_REGEX.test(attrs)) {
      result += html.slice(lastIndex, match.index);
      if (isSelfClosing) {
        lastIndex = tagRegex.lastIndex;
      } else {
        skipTagName = tagName;
        skipDepth = 1;
      }
    }
  }

  if (skipTagName === null) {
    result += html.slice(lastIndex);
  }
  return result.trim();
}

/** Whether a player sees the region at some time: always, or on the layer of the regions. */
function maySeeRegion({ visibility, ownership }: RegionDocument, user: AclUser): boolean {
  if (visibility === 'always') return true;
  return visibility !== 'gm' && resolveOwnership(ownership, user) >= OWNERSHIP_LEVELS.OBSERVER;
}

/** A player gets only the behaviors that change the place itself; what waits for somebody there is a secret. */
const sharedBehaviors = (region: RegionDocument): RegionDocument['behaviors'] =>
  region.behaviors.filter(isSharedBehavior).map((b) => ({ ...b, name: '', flags: {} }));

/** Of a region the player does not see only what it does to their screen is left. */
function unseenRegion(region: RegionDocument): RegionDocument[] {
  const behaviors = sharedBehaviors(region);
  if (behaviors.length === 0) return [];
  return [
    {
      ...region,
      name: '',
      visibility: 'gm',
      flags: {},
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
      attachment: { token: null },
      behaviors,
    },
  ];
}

export function stripGmFlags(flags: DocumentFlags): DocumentFlags {
  const cleaned: DocumentFlags = {};
  for (const [ns, data] of Object.entries(flags)) {
    if (isGmFlagKey(ns)) continue;
    const cleanNs: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data)) {
      if (isGmFlagKey(k)) continue;
      cleanNs[k] = cloneDefault(v);
    }
    cleaned[ns] = cleanNs;
  }
  return cleaned;
}

function filterActorForUser(
  doc: ActorDocument,
  user: AclUser,
  context?: HostFilterContext,
): ActorDocument | null {
  if (isGamemaster(user)) return cloneDefault(doc);
  const level = resolveOwnership(doc.ownership, user);
  if (level < OWNERSHIP_LEVELS.LIMITED) return null;

  const cloned = cloneDefault(doc);
  cloned.gmNotes = '';
  cloned.flags = stripGmFlags(cloned.flags);

  const limited = level === OWNERSHIP_LEVELS.LIMITED;
  const view =
    level < OWNERSHIP_LEVELS.OWNER
      ? (context?.actorView?.(cloned, limited ? 'limited' : 'observer', {
          hidesConditions: hidesConditions(cloned.prototypeToken.disposition, context.tokenPrivacy),
          systemSetting: context.systemSetting,
        }) ?? null)
      : null;
  if (limited) {
    cloned.effects = [];
    cloned.prototypeToken.auras = [];
  }
  cloned.system = view?.system ?? (limited ? {} : cloned.system);
  cloned.items = (view?.items ?? (limited ? [] : cloned.items)).map(withoutGmParts);
  return cloned;
}

function filterItemForUser(doc: ItemDocument, user: AclUser): ItemDocument | null {
  if (isGamemaster(user)) return cloneDefault(doc);
  const level = resolveOwnership(doc.ownership, user);
  if (level < OWNERSHIP_LEVELS.LIMITED) return null;

  const cloned = cloneDefault(doc);
  cloned.gmNotes = '';
  cloned.flags = stripGmFlags(cloned.flags);

  if (level === OWNERSHIP_LEVELS.LIMITED) {
    cloned.system = {};
    cloned.effects = [];
  }
  return cloned;
}

function filterJournalPageForUser(
  page: JournalPageDocument,
  parent: JournalEntryDocument,
  user: AclUser,
): JournalPageDocument | null {
  const level = resolveOwnership(page.ownership, user, parent.ownership);
  if (level < OWNERSHIP_LEVELS.OBSERVER) return null;

  const cloned = cloneDefault(page);
  cloned.gmNotes = '';
  cloned.flags = stripGmFlags(cloned.flags);
  if (cloned.type === 'text') {
    cloned.content = stripSecretHtml(cloned.content);
    cloned.secretHtml = '';
  }
  return cloned;
}

function filterJournalForUser(
  doc: JournalEntryDocument,
  user: AclUser,
): JournalEntryDocument | null {
  if (isGamemaster(user)) return cloneDefault(doc);
  const pages = doc.pages.flatMap((page) => filterJournalPageForUser(page, doc, user) ?? []);
  // Pages granted on their own open even when the entry itself does not
  if (resolveOwnership(doc.ownership, user) < OWNERSHIP_LEVELS.LIMITED && pages.length === 0) {
    return null;
  }
  const cloned = cloneDefault({ ...doc, pages });
  cloned.gmNotes = '';
  cloned.flags = stripGmFlags(cloned.flags);
  return cloned;
}

/** Flag of a pin for a player: the picture they may look at although its page is closed to them. */
export const PIN_PICTURE_FLAG = 'delvePinPicture';

export type PinPicture = { readonly src: string; readonly title: string };

/**
 * A pin as this player has it (`Note#isVisible` and `#_canView` of Foundry), `null` when they have no access
 * to its page or entry. What they see of a page that stays closed comes with the pin: its name, and the
 * picture when it is a page with a picture.
 */
function filterNoteForUser(
  note: NoteDocument,
  user: AclUser,
  journals: HostFilterContext['journalsById'],
): NoteDocument | null {
  if (note.hidden) return null;
  const shown = { ...note, flags: stripGmFlags(note.flags) };
  if (!note.entryId || !journals) return shown;
  const entry = journals.get(note.entryId);
  // The entry is gone, and nobody can tell any more who might know of it
  if (!entry) return null;
  const page = entry.pages.find(({ id }) => id === note.pageId);
  const level = page
    ? resolveOwnership(page.ownership, user, entry.ownership)
    : resolveOwnership(entry.ownership, user);
  if (level < OWNERSHIP_LEVELS.LIMITED) return null;
  if (!page || level >= OWNERSHIP_LEVELS.OBSERVER) return shown;
  shown.text ||= page.name;
  if (page.type === 'image') {
    const picture: PinPicture = { src: page.src, title: page.caption || page.name };
    shown.flags = { ...shown.flags, [PIN_PICTURE_FLAG]: picture };
  }
  return shown;
}

/** HP of a token as a non-owner may know it: exact, as a percentage, or nothing. */
function maskTokenDelta(
  delta: TokenDocument['delta'],
  mode: TokenHealthPrivacy,
): TokenDocument['delta'] {
  const sys = (delta['system'] ?? {}) as Record<string, unknown>;
  const attrs = (sys['attributes'] ?? {}) as Record<string, unknown>;
  const hp = (attrs['hp'] ?? sys['hp']) as
    { value?: number; max?: number; temp?: number } | undefined;
  if (mode === 'none' || !hp || typeof hp.max !== 'number') return {};
  const max = Math.max(1, Number(hp.max));
  const value = Number(hp.value ?? hp.max);
  if (mode === 'numbers') {
    return { system: { attributes: { hp: { value, max, temp: Number(hp.temp ?? 0) } } } };
  }
  // Rounding must not make a wounded creature look healthy or a living one dead.
  let percent = Math.round((value / max) * 100);
  if (value > 0) percent = Math.max(1, percent);
  if (value < max) percent = Math.min(99, percent);
  return { system: { attributes: { hp: { value: percent, max: 100, temp: 0 } } } };
}

/** What the game system shows of the changes that an unlinked token made to its actor, if it decides that. */
function viewOfDelta(
  token: TokenDocument,
  actor: ActorDocument | undefined,
  access: 'limited' | 'observer',
  context: HostFilterContext | undefined,
): TokenDocument['delta'] | null {
  const { system, items, deletedItemIds, img } = token.delta;
  if (!actor || !context?.actorView || token.actorLink) return null;
  const own = {
    ...actor,
    system: cloneDefault((system ?? {}) as ActorDocument['system']),
    items: cloneDefault(Array.isArray(items) ? (items as ItemDocument[]) : []),
  };
  const view = context.actorView(own, access, {
    hidesConditions: hidesConditions(token.disposition, context.tokenPrivacy),
    isDelta: true,
    base: actor,
  });
  if (!view) return null;
  const seen = (context.actorView(actor, access) ?? actor).items;
  const removed = Array.isArray(deletedItemIds)
    ? deletedItemIds.filter((id) => seen.some((item) => item.id === id))
    : [];
  return {
    ...(typeof img === 'string' ? { img } : {}),
    ...(Object.keys(view.system).length > 0 ? { system: view.system } : {}),
    ...(view.items.length > 0 ? { items: view.items.map(withoutGmParts) } : {}),
    ...(removed.length > 0 ? { deletedItemIds: removed } : {}),
  };
}

/** GM-only parts of an unlinked token's own actor data (the same fields the actor filter strips). */
function stripGmDelta(delta: TokenDocument['delta']): TokenDocument['delta'] {
  const { gmNotes: _notes, ownership: _ownership, ...rest } = delta;
  const out: TokenDocument['delta'] = rest;
  if (out['flags'] && typeof out['flags'] === 'object') {
    out['flags'] = stripGmFlags(out['flags'] as DocumentFlags);
  }
  if (Array.isArray(out['items'])) {
    out['items'] = (out['items'] as Record<string, unknown>[]).map((item) => ({
      ...item,
      ...('gmNotes' in item ? { gmNotes: '' } : {}),
      ...(item['flags'] ? { flags: stripGmFlags(item['flags'] as DocumentFlags) } : {}),
    }));
  }
  return out;
}

/** The picture of an aura is for everyone; the rest of an aura of the GM does not leave the host. */
function pictureOfAura(aura: TokenAura, index: number): TokenAura | [] {
  const { id: _id, name: _name, traits: _traits, systemSlug: _slug, look, ...shape } = aura;
  if (!look?.texture) return [];
  return {
    ...shape,
    id: `aura-picture-${index}`,
    name: '',
    color: '#c9b07a',
    systemSlug: null,
    look: { border: null, texture: look.texture },
  };
}

/**
 * A token as a player gets it. A `secret` token of somebody else looks like any plain neutral token
 * without an actor: every field that could tell it apart is set to an ordinary value.
 */
function filterTokenForUser(
  token: TokenDocument,
  user: AclUser,
  context?: HostFilterContext,
): TokenDocument | null {
  // Hidden tokens NEVER leave the host.
  if (token.hidden) return null;
  const actor = token.actorId ? context?.actorsById?.get(token.actorId) : undefined;
  const level = actor ? resolveOwnership(actor.ownership, user) : OWNERSHIP_LEVELS.NONE;
  const isOwner = level >= OWNERSHIP_LEVELS.OWNER;

  if (token.disposition === 'secret' && !isOwner) {
    return createDocument(
      'Token',
      {
        x: token.x,
        y: token.y,
        elevation: token.elevation,
        sort: token.sort,
        width: token.width,
        height: token.height,
        depth: token.depth,
        shape: token.shape,
        rotation: token.rotation,
        lockRotation: token.lockRotation,
        alpha: token.alpha,
        occludable: token.occludable,
        texture: token.texture,
        circularMask: token.circularMask,
        selectionShape: token.selectionShape,
        ring: token.ring,
        light: token.light,
        name: '',
        displayName: 'none',
        displayBars: 'none',
        disposition: 'neutral',
      },
      { id: token.id },
    );
  }

  const clean: TokenDocument = {
    ...token,
    gmNotes: '',
    flags: withPlayerOwnedMark(
      stripGmFlags(token.flags),
      hasPlayerOwner(actor, context?.users ?? []),
    ),
    delta: stripGmDelta(token.delta),
    auras: token.auras.flatMap((aura, index) => {
      if (aura.visibility === 'gm') return pictureOfAura(aura, index);
      return aura.visibility !== 'owner' || isOwner ? aura : [];
    }),
  };
  if (context?.tokenPrivacy?.namesFollowTokens && isNameHidden(token, actor, context))
    clean.name = '';
  if (isOwner) return clean;

  const { systemSetting } = context ?? {};
  const remains = (actor && context?.tokenRemains?.(token, actor, { systemSetting })) ?? null;
  clean.flags = withRemains(
    clean.flags,
    remains && { ...remains, items: remains.items.map(withoutGmParts) },
  );

  // Other forms of the creature (a disguise, a second phase) are for its owner only.
  clean.variants = [];
  clean.activeVariantId = null;
  if (level >= OWNERSHIP_LEVELS.OBSERVER) {
    const view = viewOfDelta(token, actor, 'observer', context);
    if (view) {
      const { items } = clean.delta;
      clean.delta = { ...clean.delta, ...view, ...(items ? { items: view['items'] ?? [] } : {}) };
    }
    return clean;
  }

  // It may have come through places the player does not see
  clean.movementHistory = [];
  const privacy = context?.tokenPrivacy;
  const ally = token.disposition === 'friendly';
  const health =
    (ally ? privacy?.allyHealthMode : undefined) ?? privacy?.enemyHealthMode ?? 'numbers';
  if (hidesConditions(token.disposition, privacy)) {
    clean.statusEffects = [];
    clean.flags = withShownIcons(clean.flags, []);
    // Everyone sees that a creature is down; any other big icon is a condition too.
    clean.overlayEffect = token.overlayEffect === 'dead' ? 'dead' : null;
  }
  const masked = maskTokenDelta(token.delta, health);
  const shown: TokenDocument['delta'] =
    (level >= OWNERSHIP_LEVELS.LIMITED && viewOfDelta(token, actor, 'limited', context)) || {};
  const system = {
    ...(shown['system'] as object | undefined),
    ...(masked['system'] as object | undefined),
  };
  clean.delta = { ...shown, ...masked, ...(Object.keys(system).length > 0 ? { system } : {}) };
  return clean;
}

const STILL: WallDocument['animation'] = createDocument('Wall').animation;

/**
 * A wall as the players know it. A secret door is a plain wall for them, open or not: only its picture
 * stays, since it is drawn on the map. A locked door looks closed until somebody tries it.
 */
function wallForPlayers(wall: WallDocument): WallDocument {
  const flags = stripGmFlags(wall.flags);
  const isOpen = wall.door !== 'none' && wall.ds === 'open';
  const ds = isOpen ? 'open' : 'closed';
  if (wall.door === 'door') return { ...wall, flags, ds };
  const pictured = wall.door === 'secret' && Boolean(wall.animation.texture);
  return {
    ...wall,
    flags,
    ds: pictured ? ds : 'closed',
    door: 'none',
    doorSound: null,
    animation: pictured ? wall.animation : STILL,
    ...(isOpen ? { move: 'none', sight: 'none', light: 'none', sound: 'none' } : {}),
  };
}

/** Whether a player may look at a scene on their own: it is in the navigation bar, and not only for the GM. */
export const mayBrowseScene = (
  { navigation, ownership }: Pick<SceneDocument, 'navigation' | 'ownership'>,
  user: AclUser,
): boolean =>
  isGamemaster(user) ||
  (navigation && resolveOwnership(ownership, user) >= OWNERSHIP_LEVELS.LIMITED);

function filterSceneForUser(
  doc: SceneDocument,
  user: AclUser,
  context?: HostFilterContext,
): SceneDocument | null {
  if (isGamemaster(user)) return cloneDefault(doc);
  const isHere = doc.active || context?.sentTo?.get(user.id) === doc.id;
  if (!isHere && !mayBrowseScene(doc, user)) return null;

  const cloned = cloneDefault(doc);
  cloned.gmNotes = '';
  cloned.flags = stripGmFlags(cloned.flags);

  cloned.tokens = cloned.tokens
    .map((token) => filterTokenForUser(token, user, context))
    .filter((token): token is TokenDocument => token !== null);

  cloned.walls = cloned.walls.map(wallForPlayers);

  cloned.lights = cloned.lights
    .filter((l) => !l.hidden)
    .map((l) => ({ ...l, flags: stripGmFlags(l.flags) }));

  cloned.sounds = cloned.sounds
    .filter((snd) => !snd.hidden)
    .map((snd) => ({ ...snd, flags: stripGmFlags(snd.flags) }));

  cloned.tiles = cloned.tiles
    .filter((tile) => !tile.hidden)
    .map((tile) => ({ ...tile, flags: stripGmFlags(tile.flags) }));

  // Hiding a drawing takes it from the others, not from the one who drew it
  cloned.drawings = cloned.drawings
    .filter((d) => !d.hidden || d.author === user.id)
    .map((d) => ({ ...d, flags: stripGmFlags(d.flags) }));

  cloned.notes = cloned.notes.flatMap(
    (note) => filterNoteForUser(note, user, context?.journalsById) ?? [],
  );

  cloned.regions = cloned.regions.flatMap((region) => {
    if (!maySeeRegion(region, user)) return unseenRegion(region);
    return {
      ...region,
      flags: stripGmFlags(region.flags),
      behaviors: sharedBehaviors(region),
    };
  });

  return cloned;
}

function filterCombatForUser(
  doc: CombatDocument,
  user: AclUser,
  context?: HostFilterContext,
): CombatDocument {
  const cloned = cloneDefault(doc);
  if (isGamemaster(user)) return cloned;

  cloned.flags = stripGmFlags(cloned.flags);
  const visible = cloned.combatants.filter((c) => !c.hidden);
  // Nobody has the turn while a hidden creature acts
  const current = cloned.turn === null ? undefined : cloned.combatants[cloned.turn];
  cloned.turn = current && !current.hidden ? visible.indexOf(current) : null;
  cloned.combatants = visible.map((c) => ({
    ...c,
    ...(isCreatureNameHidden(c.tokenId, c.actorId, context) ? { name: '' } : {}),
    gmNotes: '',
    flags: stripGmFlags(c.flags),
  }));
  return cloned;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
const asId = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function ownsSpeaker(
  { speaker }: ChatMessageDocument,
  user: AclUser,
  context: HostFilterContext | undefined,
): boolean {
  const actor = context?.actorsById?.get(speaker.actor ?? '');
  return !!actor && resolveOwnership(actor.ownership, user) >= OWNERSHIP_LEVELS.OWNER;
}

/**
 * Takes out of a message what this player must not learn: names of creatures whose nameplate they cannot
 * see, their weaknesses, and what a damage report keeps for its Undo button.
 */
function hideCreatureData(
  msg: ChatMessageDocument,
  user: AclUser,
  context: HostFilterContext | undefined,
): void {
  if (msg.speaker.alias && isCreatureNameHidden(msg.speaker.token, msg.speaker.actor, context)) {
    msg.speaker.alias = context?.users?.find((u) => u.id === msg.author)?.name ?? '';
  }
  msg.rolls = msg.rolls.map((raw) => {
    const roll = { ...asRecord(raw) };
    if (roll['targetName'] && isCreatureNameHidden(asId(roll['targetTokenId']), null, context)) {
      delete roll['targetName'];
    }
    if (roll['dcHidden']) {
      delete roll['dc'];
      delete roll['dcHidden'];
      delete roll['dcInfo'];
    }
    const owns = ownsSpeaker(msg, user, context);
    if (roll['breakdownHidden'] && !owns) hideBreakdown(roll);
    delete roll['breakdownHidden'];
    if (roll['footerHidden']) {
      delete roll['footer'];
      delete roll['footerHidden'];
    }
    if (roll['resultHidden']) {
      for (const key of ['degreeOfSuccess', 'unadjustedDegree', 'adjustedBy']) delete roll[key];
      // What happened to the target tells the result as well
      delete roll['outcome'];
    }
    if (Array.isArray(roll['notes'])) {
      roll['notes'] = roll['notes'].filter((note) => {
        const { visibility } = asRecord(note);
        return visibility === undefined || (visibility === 'owner' && owns);
      });
    }
    // Notes of every result and used up effects: only the host needs them
    delete roll['source'];
    delete roll['spentItems'];
    if (Array.isArray(roll['actions']) && msg.author !== user.id) {
      roll['actions'] = roll['actions']
        // Buttons of the owner carry the modifiers of the creature
        .filter((entry) => owns || asRecord(entry)['bySelected'] === true)
        .map((entry) => {
          const { dc, dcHidden, ...rest } = asRecord(entry);
          return dcHidden || dc === undefined ? rest : { ...rest, dc };
        });
    }
    delete roll['outcomeUndo'];
    if (roll['outcome']) {
      const outcome = { ...asRecord(roll['outcome']) };
      delete outcome['gmLines'];
      roll['outcome'] = outcome;
    }
    delete roll['damageOptions'];
    delete roll['inspect'];
    if (roll['damageReport']) {
      const { details, ...report } = asRecord(roll['damageReport']);
      const actorId = asId(report['actorId']);
      const isHidden = isCreatureNameHidden(asId(report['tokenId']), actorId, context);
      const creature = context?.actorsById?.get(actorId ?? '');
      roll['damageReport'] = {
        ...report,
        ...(isHidden ? { name: '' } : {}),
        ...(details && report['detailsForAll'] ? { details } : {}),
      };
      if (isHidden) msg.content = '';
      if (
        roll['damageUndo'] &&
        creature &&
        resolveOwnership(creature.ownership, user) >= OWNERSHIP_LEVELS.OWNER
      ) {
        roll['mayUndo'] = true;
      }
    }
    delete roll['damageUndo'];
    return roll;
  }) as ChatMessageDocument['rolls'];
}

/** How the total came about: the modifiers, the dice and whatever repeats them. */
function hideBreakdown(roll: Record<string, unknown>): void {
  for (const key of [
    'modifiers',
    'terms',
    'breakdown',
    'damageBreakdown',
    'damageFormula',
    'edits',
  ]) {
    delete roll[key];
  }
  const damage = asRecord(roll['damage']);
  if (Array.isArray(damage['parts'])) {
    roll['damage'] = {
      ...damage,
      parts: damage['parts'].map((raw) => {
        const { type, persistent, materials, kinds, total, splash, formula: dice } = asRecord(raw);
        // Persistent damage is its dice until the turn ends
        return {
          type,
          persistent,
          materials,
          kinds,
          total,
          splash,
          ...(persistent ? { formula: dice } : {}),
        };
      }),
    };
  }
  const reroll = asRecord(roll['reroll']);
  if (reroll['other']) {
    const other = { ...asRecord(reroll['other']) };
    hideBreakdown(other);
    roll['reroll'] = { ...reroll, other };
  }
  const formula = typeof roll['formula'] === 'string' ? roll['formula'] : '';
  const dice =
    roll['kind'] === 'damage' ? undefined : /^\s*\d*d20(?:k[hl]\d*)?/i.exec(formula)?.[0];
  roll['formula'] = dice ? `${dice.trim()} + ??` : '???';
}

function filterChatMessageForUser(
  doc: ChatMessageDocument,
  user: AclUser,
  context?: HostFilterContext,
): ChatMessageDocument | null {
  const gm = isGamemaster(user);
  const isAuthor = doc.author === user.id;

  // Self-rolls are strictly private to their author (not even sent to GM).
  if (doc.rollMode === 'selfroll') {
    if (!isAuthor) return null;
    const cloned = cloneDefault(doc);
    if (!gm) {
      cloned.gmNotes = '';
      cloned.flags = stripGmFlags(cloned.flags);
    }
    return cloned;
  }

  // Blind rolls: GM sees full result; rolling player gets redacted acknowledgement; others get nothing.
  if (doc.rollMode === 'blindroll' || doc.blind) {
    if (gm) return cloneDefault(doc);
    if (!isAuthor) return null;
    const cloned = cloneDefault(doc);
    cloned.blindRedacted = true;
    cloned.rolls = [];
    cloned.content = '';
    cloned.gmNotes = '';
    cloned.flags = stripGmFlags(cloned.flags);
    return cloned;
  }

  // GM rolls: visible to GM, author, and explicit whisper targets.
  if (doc.rollMode === 'gmroll') {
    if (!gm && !isAuthor && !doc.whisper.includes(user.id)) {
      return null;
    }
  }

  // Whispers are between their author and recipients: a GM who was not addressed does not read them
  // (Foundry `ChatMessage#visible`). Rolls and cards kept from the players stay visible to the GM.
  const isPrivateTalk = doc.rollMode === 'public' && doc.rolls.every((r) => r['inline'] === true);
  if (
    doc.whisper.length > 0 &&
    !isAuthor &&
    !doc.whisper.includes(user.id) &&
    (!gm || isPrivateTalk)
  ) {
    return null;
  }

  const cloned = cloneDefault(doc);
  if (!gm) {
    cloned.gmNotes = '';
    cloned.flags = stripGmFlags(cloned.flags);
    if (!isAuthor) {
      cloned.content = hideCheckDcs(stripSecretHtml(cloned.content), (visibility) =>
        visibility === 'owner' ? ownsSpeaker(cloned, user, context) : visibility === 'all',
      );
      // Only who presses the buttons of the card needs what it was made of
      const own = cloned.flags['delve'];
      if (own?.['item'] && !ownsSpeaker(cloned, user, context)) {
        const { item: _, ...rest } = own;
        cloned.flags = { ...cloned.flags, delve: rest };
      }
    }
    hideCreatureData(cloned, user, context);
  }
  return cloned;
}

function filterCardsForUser(doc: CardsDocument, user: AclUser): CardsDocument | null {
  if (isGamemaster(user)) return cloneDefault(doc);
  const level = resolveOwnership(doc.ownership, user);
  if (level < OWNERSHIP_LEVELS.LIMITED) return null;

  const cloned = cloneDefault(doc);
  cloned.flags = stripGmFlags(cloned.flags);

  // Players without OBSERVER on a hand/deck cannot peek at face-down or private card faces.
  if (level < OWNERSHIP_LEVELS.OBSERVER) {
    cloned.cards = cloned.cards.map((card) => ({
      ...card,
      name: '',
      description: '',
      suit: '',
      value: null,
      faces: [],
      face: null,
      flags: stripGmFlags(card.flags),
    }));
  }
  return cloned;
}

function filterUserForUser(doc: UserDocument, viewer: AclUser): UserDocument {
  const cloned = cloneDefault(doc);
  // Secrets like passwordHash and sessionToken NEVER leave the host, even for the same user.
  cloned.passwordHash = null;
  cloned.sessionToken = null;

  const isSelf = doc.id === viewer.id;
  if (!isSelf && !isGamemaster(viewer)) {
    cloned.email = null;
    cloned.hotbar = {};
    cloned.flags = stripGmFlags(cloned.flags);
  }
  return cloned;
}

function filterFogForUser(
  doc: FogExplorationDocument,
  user: AclUser,
): FogExplorationDocument | null {
  if (isGamemaster(user) || doc.shared || doc.userId === user.id) {
    return cloneDefault(doc);
  }
  return null;
}

function filterSettingForUser(doc: SettingDocument, user: AclUser): SettingDocument | null {
  if (doc.scope === 'world') return cloneDefault(doc);
  if (doc.scope === 'user' && (doc.userId === user.id || isGamemaster(user))) {
    return cloneDefault(doc);
  }
  if (doc.scope === 'client' && doc.userId === user.id) {
    return cloneDefault(doc);
  }
  return null;
}

function filterCompendiumPackForUser(
  doc: CompendiumPackDocument,
  user: AclUser,
): CompendiumPackDocument | null {
  if (isGamemaster(user)) return cloneDefault(doc);
  if (doc.private) return null;
  if (resolveOwnership(doc.ownership, user) < OWNERSHIP_LEVELS.LIMITED) return null;
  const cloned = cloneDefault(doc);
  cloned.flags = stripGmFlags(cloned.flags);
  return cloned;
}

function filterOwnedBasicForUser<T extends RollTableDocument | MacroDocument | PlaylistDocument>(
  doc: T,
  user: AclUser,
): T | null {
  if (isGamemaster(user)) return cloneDefault(doc);
  if (resolveOwnership(doc.ownership, user) < OWNERSHIP_LEVELS.LIMITED) return null;
  const cloned = cloneDefault(doc);
  cloned.flags = stripGmFlags(cloned.flags);
  return cloned;
}

/**
 * Host-side ACL & secret filter.
 * Guarantees that GM secrets, hidden tokens, secret doors, private rolls, other players' hands,
 * unshared fog of war, and private user credentials are NEVER serialized to unauthorized clients.
 */
export function filterDocumentForUser<K extends CoreDocumentType>(
  type: K,
  doc: CoreDocumentTypeMap[K],
  user: AclUser,
  context?: HostFilterContext,
): CoreDocumentTypeMap[K] | null {
  switch (type) {
    case 'Actor':
      return filterActorForUser(doc as ActorDocument, user, context) as
        CoreDocumentTypeMap[K] | null;
    case 'Item':
      return filterItemForUser(doc as ItemDocument, user) as CoreDocumentTypeMap[K] | null;
    case 'JournalEntry':
      return filterJournalForUser(doc as JournalEntryDocument, user) as
        CoreDocumentTypeMap[K] | null;
    case 'Scene':
      return filterSceneForUser(doc as SceneDocument, user, context) as
        CoreDocumentTypeMap[K] | null;
    case 'Combat':
      return filterCombatForUser(doc as CombatDocument, user, context) as CoreDocumentTypeMap[K];
    case 'ChatMessage':
      return filterChatMessageForUser(doc as ChatMessageDocument, user, context) as
        CoreDocumentTypeMap[K] | null;
    case 'Cards':
      return filterCardsForUser(doc as CardsDocument, user) as CoreDocumentTypeMap[K] | null;
    case 'User':
      return filterUserForUser(doc as UserDocument, user) as CoreDocumentTypeMap[K];
    case 'FogExploration':
      return filterFogForUser(doc as FogExplorationDocument, user) as CoreDocumentTypeMap[K] | null;
    case 'Setting':
      return filterSettingForUser(doc as SettingDocument, user) as CoreDocumentTypeMap[K] | null;
    case 'CompendiumPack':
      return filterCompendiumPackForUser(doc as CompendiumPackDocument, user) as
        CoreDocumentTypeMap[K] | null;
    case 'RollTable':
      return filterOwnedBasicForUser(doc as RollTableDocument, user) as
        CoreDocumentTypeMap[K] | null;
    case 'Macro':
      return filterOwnedBasicForUser(doc as MacroDocument, user) as CoreDocumentTypeMap[K] | null;
    case 'Playlist':
      return filterOwnedBasicForUser(doc as PlaylistDocument, user) as
        CoreDocumentTypeMap[K] | null;
    case 'World':
    case 'Folder': {
      const cloned = cloneDefault(doc);
      if (!isGamemaster(user)) {
        cloned.flags = stripGmFlags(cloned.flags);
      }
      return cloned;
    }
  }
}

export function filterCollectionForUser<K extends CoreDocumentType>(
  type: K,
  docs: readonly CoreDocumentTypeMap[K][],
  user: AclUser,
  context?: HostFilterContext,
): CoreDocumentTypeMap[K][] {
  const result: CoreDocumentTypeMap[K][] = [];
  for (const doc of docs) {
    const filtered = filterDocumentForUser(type, doc, user, context);
    if (filtered !== null) {
      result.push(filtered);
    }
  }
  return result;
}
