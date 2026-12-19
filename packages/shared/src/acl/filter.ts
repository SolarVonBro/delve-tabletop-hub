import { cloneDefault } from '../schema/index.js';
import {
  OWNERSHIP_LEVELS,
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
  type MacroDocument,
  type PlaylistDocument,
  type RollTableDocument,
  type SceneDocument,
  type SettingDocument,
  type UserDocument,
} from '../documents/index.js';
import { isGamemaster, resolveOwnership, type AclUser } from './permissions.js';

export interface HostFilterContext {
  actorsById?: ReadonlyMap<string, ActorDocument>;
  journalsById?: ReadonlyMap<string, JournalEntryDocument>;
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

export function stripGmFlags(flags: DocumentFlags): DocumentFlags {
  const cleaned: DocumentFlags = {};
  for (const [ns, data] of Object.entries(flags)) {
    const lowerNs = ns.toLowerCase();
    if (
      lowerNs === 'gm' ||
      lowerNs === '__gm' ||
      lowerNs.startsWith('_gm') ||
      lowerNs === 'secret'
    ) {
      continue;
    }
    const cleanNs: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data)) {
      const lowerKey = k.toLowerCase();
      if (
        lowerKey === 'gm' ||
        lowerKey === '__gm' ||
        lowerKey.startsWith('_gm') ||
        lowerKey === 'secret'
      ) {
        continue;
      }
      cleanNs[k] = cloneDefault(v);
    }
    cleaned[ns] = cleanNs;
  }
  return cleaned;
}

function filterActorForUser(doc: ActorDocument, user: AclUser): ActorDocument | null {
  if (isGamemaster(user)) return cloneDefault(doc);
  const level = resolveOwnership(doc.ownership, user);
  if (level < OWNERSHIP_LEVELS.LIMITED) return null;

  const cloned = cloneDefault(doc);
  cloned.gmNotes = '';
  cloned.flags = stripGmFlags(cloned.flags);

  if (level === OWNERSHIP_LEVELS.LIMITED) {
    cloned.system = {};
    cloned.items = [];
    cloned.effects = [];
    cloned.prototypeToken.auras = [];
    return cloned;
  }

  cloned.items = cloned.items.map((item) => ({
    ...item,
    gmNotes: '',
    flags: stripGmFlags(item.flags),
  }));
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
  const level = resolveOwnership(doc.ownership, user);
  if (level < OWNERSHIP_LEVELS.LIMITED) return null;

  const cloned = cloneDefault(doc);
  cloned.gmNotes = '';
  cloned.flags = stripGmFlags(cloned.flags);

  if (level === OWNERSHIP_LEVELS.LIMITED) {
    // Allow explicitly granted pages even if the journal itself is LIMITED, otherwise empty.
    cloned.pages = cloned.pages
      .filter(
        (page) =>
          resolveOwnership(page.ownership, user, doc.ownership) >= OWNERSHIP_LEVELS.OBSERVER,
      )
      .map((page) => filterJournalPageForUser(page, doc, user))
      .filter((p): p is JournalPageDocument => p !== null);
    return cloned;
  }

  cloned.pages = cloned.pages
    .map((page) => filterJournalPageForUser(page, doc, user))
    .filter((p): p is JournalPageDocument => p !== null);
  return cloned;
}

function filterSceneForUser(
  doc: SceneDocument,
  user: AclUser,
  context?: HostFilterContext,
): SceneDocument | null {
  if (isGamemaster(user)) return cloneDefault(doc);
  const level = resolveOwnership(doc.ownership, user);
  if (!doc.active && !doc.navigation && level < OWNERSHIP_LEVELS.LIMITED) {
    return null;
  }

  const cloned = cloneDefault(doc);
  cloned.gmNotes = '';
  cloned.flags = stripGmFlags(cloned.flags);

  // Hidden tokens NEVER leave the host.
  cloned.tokens = cloned.tokens
    .filter((t) => !t.hidden)
    .map((t) => {
      const actor = t.actorId ? context?.actorsById?.get(t.actorId) : undefined;
      const isOwner = actor
        ? resolveOwnership(actor.ownership, user) >= OWNERSHIP_LEVELS.OWNER
        : false;
      return {
        ...t,
        gmNotes: '',
        flags: stripGmFlags(t.flags),
        auras: t.auras.filter((aura) => {
          if (aura.visibility === 'gm') return false;
          if (aura.visibility === 'owner' && !isOwner) return false;
          return true;
        }),
      };
    });

  // Closed or locked secret doors are disguised as ordinary walls so players cannot inspect JSON.
  cloned.walls = cloned.walls.map((w) => {
    const cleanWall = { ...w, flags: stripGmFlags(w.flags) };
    if (cleanWall.door === 'secret' && cleanWall.ds !== 'open') {
      return {
        ...cleanWall,
        door: 'none' as const,
        ds: 'closed' as const,
        doorSound: null,
      };
    }
    return cleanWall;
  });

  cloned.lights = cloned.lights
    .filter((l) => !l.hidden)
    .map((l) => ({ ...l, flags: stripGmFlags(l.flags) }));

  cloned.sounds = cloned.sounds
    .filter((snd) => !snd.hidden)
    .map((snd) => ({ ...snd, flags: stripGmFlags(snd.flags) }));

  cloned.tiles = cloned.tiles
    .filter((tile) => !tile.hidden)
    .map((tile) => ({ ...tile, flags: stripGmFlags(tile.flags) }));

  cloned.drawings = cloned.drawings
    .filter((d) => !d.hidden)
    .map((d) => ({ ...d, flags: stripGmFlags(d.flags) }));

  cloned.templates = cloned.templates
    .filter((tpl) => !tpl.hidden)
    .map((tpl) => ({ ...tpl, flags: stripGmFlags(tpl.flags) }));

  cloned.notes = cloned.notes
    .filter((note) => {
      if (note.hidden) return false;
      if (note.entryId && context?.journalsById) {
        const entry = context.journalsById.get(note.entryId);
        if (entry && resolveOwnership(entry.ownership, user) < OWNERSHIP_LEVELS.LIMITED) {
          return false;
        }
      }
      return true;
    })
    .map((note) => ({ ...note, flags: stripGmFlags(note.flags) }));

  // GM-only regions and GM-only trigger internals never leak to players.
  cloned.regions = cloned.regions
    .filter((region) => region.visibility !== 'gm')
    .map((region) => ({
      ...region,
      flags: stripGmFlags(region.flags),
      behaviors: region.behaviors
        .filter((b) => !(b.type === 'notify' && b.gmOnly))
        .map((b) => {
          const cleanBehavior = { ...b, flags: stripGmFlags(b.flags) };
          if (cleanBehavior.type === 'executeMacro') {
            return { ...cleanBehavior, script: '' };
          }
          return cleanBehavior;
        }),
    }));

  return cloned;
}

function filterCombatForUser(doc: CombatDocument, user: AclUser): CombatDocument {
  const cloned = cloneDefault(doc);
  if (isGamemaster(user)) return cloned;

  cloned.flags = stripGmFlags(cloned.flags);
  cloned.combatants = cloned.combatants
    .filter((c) => !c.hidden)
    .map((c) => ({
      ...c,
      gmNotes: '',
      flags: stripGmFlags(c.flags),
    }));
  return cloned;
}

function filterChatMessageForUser(
  doc: ChatMessageDocument,
  user: AclUser,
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

  // Explicit whispers: visible only to author, recipients, and GM.
  if (doc.whisper.length > 0 && !gm && !isAuthor && !doc.whisper.includes(user.id)) {
    return null;
  }

  const cloned = cloneDefault(doc);
  if (!gm) {
    cloned.gmNotes = '';
    cloned.flags = stripGmFlags(cloned.flags);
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
      return filterActorForUser(doc as ActorDocument, user) as CoreDocumentTypeMap[K] | null;
    case 'Item':
      return filterItemForUser(doc as ItemDocument, user) as CoreDocumentTypeMap[K] | null;
    case 'JournalEntry':
      return filterJournalForUser(doc as JournalEntryDocument, user) as
        CoreDocumentTypeMap[K] | null;
    case 'Scene':
      return filterSceneForUser(doc as SceneDocument, user, context) as
        CoreDocumentTypeMap[K] | null;
    case 'Combat':
      return filterCombatForUser(doc as CombatDocument, user) as CoreDocumentTypeMap[K];
    case 'ChatMessage':
      return filterChatMessageForUser(doc as ChatMessageDocument, user) as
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
