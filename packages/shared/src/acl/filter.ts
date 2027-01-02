import {
  ACTOR_RICH_TEXT_FIELDS,
  CHECK_TAG,
  ITEM_RICH_TEXT_FIELDS,
  JOURNAL_CHECK_REF_PARAM,
  JOURNAL_CHECK_REF_PREFIX,
  containsCheckReference,
  formatLinkParams,
  hideCheckDcs,
  journalCheckReferenceId,
  mapTextLinks,
  parseLinkParams,
  resolveItemChain,
  setTextAtPath,
  splitCheckParams,
  textAtPath,
  walkItemChains,
  type DocumentCheckSource,
  type ItemChainStep,
  type LinkParams,
} from '../vtt/links/index.js';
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
  type MacroDocument,
  type PlaylistDocument,
  type RollTableDocument,
  type SceneDocument,
  type SettingDocument,
  type TokenAura,
  type TokenDocument,
  type UserDocument,
} from '../documents/index.js';
import { isGmFlagKey } from './gmFlags.js';
import { isGamemaster, resolveOwnership, type AclUser } from './permissions.js';
import { hasPlayerOwner, withPlayerOwnedMark } from './playerOwner.js';
import { withRemains, type TokenRemains } from './remains.js';
import { withShownIcons } from './shownIcons.js';
import type { TokenHealthPrivacy, TokenPrivacy } from './tokenPrivacy.js';

export interface JournalCheckFilterInput {
  readonly journalEntryId: string;
  readonly pageId: string;
  readonly page: JournalPageDocument;
  readonly user: AclUser;
  readonly viewer: VisibilityViewer;
  readonly checkIndex: number;
  readonly variantIndex: number;
  readonly params: LinkParams;
  readonly label: string | undefined;
}

/**
 * The host hands out references for checks in a journal page. Keeping the registry outside the shared
 * ACL keeps these pure: the filter only asks for the parameters to serialize for this viewer.
 */
export type JournalCheckFilter = (input: JournalCheckFilterInput) => LinkParams;

export interface DocumentCheckFilterInput {
  readonly kind: Exclude<DocumentCheckSource['kind'], 'journal-page'>;
  readonly actorId?: string;
  readonly itemId?: string;
  readonly sceneId?: string;
  readonly tokenId?: string;
  readonly messageId?: string;
  /** Host-only nested item chain; never sent by the client. */
  readonly chain?: readonly ItemChainStep[];
  /** Host-only exact field path inside the source document. */
  readonly fieldPath: string;
  /** Original host text of that field, for the revision. */
  readonly fieldText: string;
  readonly user: AclUser;
  readonly viewer: VisibilityViewer;
  readonly checkIndex: number;
  readonly variantIndex: number;
  readonly params: LinkParams;
  readonly label: string | undefined;
}

/** The host issues a text grant for checks in a supported rich-text field of a document. */
export type DocumentCheckFilter = (input: DocumentCheckFilterInput) => LinkParams;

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
  /** Host-side reference issuer for active checks in text pages of journals. */
  journalCheck?: JournalCheckFilter;
  /** Host-side reference issuer for checks in supported actor, item and token rich text. */
  documentCheck?: DocumentCheckFilter;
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

export interface VisibilityViewer {
  readonly isGm: boolean;
  /** The viewer owns the source document; `OBSERVER` and previews never count as ownership. */
  readonly viewerIsOwner?: boolean;
}

/** Foundry/PF2e `UserVisibilityPF2e`: `gm`, `owner`, `none`, `all`; unknown values are never shown. */
export function mayRenderVisibility(visibility: string, viewer: VisibilityViewer): boolean {
  switch (visibility.trim().toLowerCase()) {
    case 'gm':
      return viewer.isGm;
    case 'owner':
      return viewer.isGm || viewer.viewerIsOwner === true;
    case 'none':
      return false;
    case 'all':
      return true;
    default:
      return false;
  }
}

const SECRET_CLASS_TOKENS = new Set(['secret', 'gm-only', 'delve-secret']);
const SECRET_ATTR_NAMES = ['data-secret', 'data-delve-secret'] as const;
const VOID_TAG_NAMES = new Set([
  'area',
  'base',
  'br',
  'col',
  'command',
  'embed',
  'hr',
  'img',
  'input',
  'keygen',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);
/** Elements whose contents the HTML parser reads as text: markup inside them is not a tag. */
const RAW_TEXT_TAG_NAMES = new Set([
  'script',
  'style',
  'xmp',
  'iframe',
  'noembed',
  'noframes',
  'plaintext',
  'textarea',
  'title',
]);
const RESTRICTED_HTML_HINT = /data-visibility|data-(?:delve-)?secret|class\s*=/i;
const ASCII_WHITESPACE_SPLIT = /[ \t\n\f\r]+/;
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
};

const isHtmlSpace = (code: number): boolean =>
  code === 32 || code === 9 || code === 10 || code === 12 || code === 13;
const isAsciiAlpha = (code: number): boolean =>
  (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
const isTagNameChar = (code: number): boolean =>
  isAsciiAlpha(code) || (code >= 48 && code <= 57) || code === 58 || code === 45;

/** Decodes character references the way an HTML parser does in attribute values. */
function decodeHtmlEntities(value: string): string {
  if (!value.includes('&')) return value;
  return value.replace(
    /&(?:#(?:x([0-9a-f]+)|([0-9]+));?|([a-z][a-z0-9]*);)/gi,
    (full, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
      if (name !== undefined) return NAMED_ENTITIES[name.toLowerCase()] ?? full;
      const code = hex !== undefined ? Number.parseInt(hex, 16) : Number.parseInt(dec ?? '', 10);
      if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff) return full;
      if (code >= 0xd800 && code <= 0xdfff) return full;
      return String.fromCodePoint(code);
    },
  );
}

interface ScannedTag {
  /** Lower-case tag name; empty for comments and declarations. */
  readonly name: string;
  readonly closing: boolean;
  readonly selfClosing: boolean;
  /** Lower-case attribute name to decoded value; the first occurrence wins (HTML parsing rules). */
  readonly attrs: ReadonlyMap<string, string> | null;
  /** Index right after the tag (or the end of input for an unterminated tag). */
  readonly end: number;
}

/**
 * Reads one tag at `start` (`html[start] === '<'`). Attribute values follow HTML tokenizer rules:
 * double/single quoted, unquoted or absent; duplicate names keep the first value; character references
 * are decoded. Returns `null` when `<` does not start a tag (plain text).
 */
function scanTag(html: string, start: number): ScannedTag | null {
  const len = html.length;
  let i = start + 1;
  if (i >= len) return null;

  const first = html.charCodeAt(i);
  if (first === 33) {
    // `<!-- comment -->` or `<!DOCTYPE …>`
    if (html.startsWith('!--', i)) {
      const close = html.indexOf('-->', i + 3);
      return {
        name: '',
        closing: false,
        selfClosing: false,
        attrs: null,
        end: close < 0 ? len : close + 3,
      };
    }
    const close = html.indexOf('>', i + 1);
    return {
      name: '',
      closing: false,
      selfClosing: false,
      attrs: null,
      end: close < 0 ? len : close + 1,
    };
  }
  if (first === 63) {
    const close = html.indexOf('>', i + 1);
    return {
      name: '',
      closing: false,
      selfClosing: false,
      attrs: null,
      end: close < 0 ? len : close + 1,
    };
  }

  const closing = first === 47;
  if (closing) i += 1;
  if (i >= len || !isAsciiAlpha(html.charCodeAt(i))) return null;

  const nameStart = i;
  while (i < len && isTagNameChar(html.charCodeAt(i))) i += 1;
  const name = html.slice(nameStart, i).toLowerCase();

  if (closing) {
    const close = html.indexOf('>', i);
    return {
      name,
      closing: true,
      selfClosing: false,
      attrs: null,
      end: close < 0 ? len : close + 1,
    };
  }

  let selfClosing = false;
  let attrs: Map<string, string> | null = null;
  while (i < len) {
    while (i < len && isHtmlSpace(html.charCodeAt(i))) i += 1;
    if (i >= len) break;
    const ch = html.charCodeAt(i);
    if (ch === 62) {
      i += 1;
      break;
    }
    if (ch === 47) {
      if (html.charCodeAt(i + 1) === 62) {
        selfClosing = true;
        i += 2;
        break;
      }
      i += 1;
      continue;
    }
    const attrStart = i;
    while (i < len) {
      const code = html.charCodeAt(i);
      if (isHtmlSpace(code) || code === 61 || code === 62 || code === 47) break;
      i += 1;
    }
    if (i === attrStart) {
      i += 1;
      continue;
    }
    const attrName = html.slice(attrStart, i).toLowerCase();
    while (i < len && isHtmlSpace(html.charCodeAt(i))) i += 1;
    let value = '';
    if (html.charCodeAt(i) === 61) {
      i += 1;
      while (i < len && isHtmlSpace(html.charCodeAt(i))) i += 1;
      if (i < len) {
        const quote = html.charCodeAt(i);
        if (quote === 34 || quote === 39) {
          const quoteChar = quote === 34 ? '"' : "'";
          i += 1;
          const valueStart = i;
          const close = html.indexOf(quoteChar, i);
          if (close < 0) {
            value = html.slice(valueStart);
            i = len;
          } else {
            value = html.slice(valueStart, close);
            i = close + 1;
          }
        } else {
          const valueStart = i;
          while (i < len) {
            const code = html.charCodeAt(i);
            if (isHtmlSpace(code) || code === 62) break;
            i += 1;
          }
          value = html.slice(valueStart, i);
        }
      }
    }
    attrs ??= new Map();
    // HTML ignores later duplicate attributes; the first value is the one the browser sees.
    if (!attrs.has(attrName)) attrs.set(attrName, decodeHtmlEntities(value));
  }
  return { name, closing: false, selfClosing, attrs, end: i };
}

/** Position of the closing tag that ends a raw-text element (`<script>`, `<style>`, …). */
function findRawTextEnd(html: string, from: number, tagName: string): number {
  if (tagName === 'plaintext') return html.length;
  const re = new RegExp(`</${tagName}(?=[\\s/>])`, 'gi');
  re.lastIndex = from;
  const match = re.exec(html);
  return match ? match.index : html.length;
}

const tagHasHiddenAttributes = (
  attrs: ReadonlyMap<string, string> | null,
  viewer: VisibilityViewer,
): boolean => {
  if (!attrs) return false;
  if (!viewer.isGm) {
    if (SECRET_ATTR_NAMES.some((name) => attrs.has(name))) return true;
    const classes = attrs.get('class');
    if (classes !== undefined) {
      for (const token of classes.split(ASCII_WHITESPACE_SPLIT)) {
        if (SECRET_CLASS_TOKENS.has(token.toLowerCase())) return true;
      }
    }
  }
  if (attrs.has('data-visibility')) {
    return !mayRenderVisibility(attrs.get('data-visibility') ?? '', viewer);
  }
  return false;
};

const htmlNeedsFiltering = (value: string): boolean =>
  value.includes('<') && RESTRICTED_HTML_HINT.test(value);

interface HtmlRange {
  readonly start: number;
  readonly end: number;
}

type ViewerMode = 'gm' | 'owner' | 'other';

const viewerModeOf = (viewer?: VisibilityViewer): ViewerMode =>
  viewer?.isGm === true ? 'gm' : viewer?.viewerIsOwner === true ? 'owner' : 'other';

interface TextScanCacheEntry {
  ranges: Partial<Record<ViewerMode, HtmlRange[]>>;
  tags?: Partial<Record<ViewerMode, JournalCheckTagScan[]>>;
}

/**
 * Parsing of the original text (HTML visibility ranges and `@Check` tags) does not depend on the
 * viewer's grants or on the document: only on the text and the viewer mode. Keep a bounded LRU so
 * unchanged descriptions are not tokenized again on every delta/snapshot for every player.
 */
const TEXT_SCAN_CACHE_LIMIT = 4096;
const textScanCache = new Map<string, TextScanCacheEntry>();

function textScanEntry(html: string, create: boolean): TextScanCacheEntry | undefined {
  let entry = textScanCache.get(html);
  if (entry) {
    textScanCache.delete(html);
    textScanCache.set(html, entry);
    return entry;
  }
  if (!create) return undefined;
  entry = { ranges: {} };
  textScanCache.set(html, entry);
  if (textScanCache.size > TEXT_SCAN_CACHE_LIMIT) {
    const oldest = textScanCache.keys().next().value;
    if (oldest !== undefined) textScanCache.delete(oldest);
  }
  return entry;
}

function computeVisibleHtmlRanges(html: string, viewer?: VisibilityViewer): HtmlRange[] {
  const effective: VisibilityViewer = {
    isGm: viewer?.isGm === true,
    viewerIsOwner: viewer?.viewerIsOwner === true,
  };
  const len = html.length;
  const ranges: HtmlRange[] = [];
  let lastIndex = 0;
  let skipTagName: string | null = null;
  let skipDepth = 0;
  let i = 0;

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    const tag = scanTag(html, lt);
    if (!tag) {
      i = lt + 1;
      continue;
    }
    i = tag.end;
    const tagName = tag.name;
    const isClosing = tag.closing;
    const isVoid = VOID_TAG_NAMES.has(tagName);

    if (skipTagName !== null) {
      if (!isClosing) {
        if (RAW_TEXT_TAG_NAMES.has(tagName)) {
          // Raw-text content cannot close the skipped element (e.g. `</div>` inside a script).
          i = findRawTextEnd(html, i, tagName);
          continue;
        }
        // In HTML a slash on a non-void element does not close it.
        if (tagName === skipTagName && !isVoid) skipDepth += 1;
      } else if (tagName === skipTagName && !isVoid) {
        skipDepth -= 1;
        if (skipDepth === 0) {
          skipTagName = null;
          lastIndex = tag.end;
        }
      }
      continue;
    }

    if (!tagName || isClosing) continue;

    if (!tagHasHiddenAttributes(tag.attrs, effective)) {
      if (RAW_TEXT_TAG_NAMES.has(tagName)) i = findRawTextEnd(html, i, tagName);
      continue;
    }

    if (lt > lastIndex) ranges.push({ start: lastIndex, end: lt });
    if (isVoid) {
      lastIndex = tag.end;
    } else {
      skipTagName = tagName;
      skipDepth = 1;
      if (RAW_TEXT_TAG_NAMES.has(tagName)) i = findRawTextEnd(html, i, tagName);
    }
  }

  if (skipTagName === null && lastIndex < len) {
    ranges.push({ start: lastIndex, end: len });
  }
  return ranges;
}

/** Open ranges of an HTML text as the viewer may see them; hidden blocks are skipped. */
function visibleHtmlRanges(html: string, viewer?: VisibilityViewer): HtmlRange[] {
  if (!html) return [];
  if (!htmlNeedsFiltering(html)) return [{ start: 0, end: html.length }];
  const mode = viewerModeOf(viewer);
  const entry = textScanEntry(html, true)!;
  const cached = entry.ranges[mode];
  if (cached) return cached;
  const computed = computeVisibleHtmlRanges(html, viewer);
  entry.ranges[mode] = computed;
  return computed;
}

/**
 * Strips GM-only/restricted HTML blocks safely even when blocks contain nested elements:
 * - `.secret`, `data-secret`, `data-delve-secret`, `.gm-only` for non-GM viewers;
 * - `data-visibility="gm|owner|none|all"` for every viewer (unknown values are hidden).
 *
 * Open content is returned byte-for-byte: no whitespace, newlines or `pre`/`code` text is trimmed.
 * Shared code stays DOM-free for Node and Worker environments.
 */
export function stripSecretHtml(html: string, viewer?: VisibilityViewer): string {
  if (!html || !htmlNeedsFiltering(html)) return html;
  const ranges = visibleHtmlRanges(html, viewer);
  if (ranges.length === 1 && ranges[0]!.start === 0 && ranges[0]!.end === html.length) {
    return html;
  }
  let result = '';
  for (const range of ranges) result += html.slice(range.start, range.end);
  return result;
}

export interface VisibleJournalCheck {
  readonly checkIndex: number;
  readonly variantIndex: number;
  readonly params: Record<string, string>;
  readonly label: string | undefined;
  readonly full: string;
  readonly start: number;
  readonly end: number;
}

interface JournalCheckTagScan {
  readonly start: number;
  readonly end: number;
  readonly checkIndex: number;
  readonly full: string;
  readonly raw: string;
  readonly label: string | undefined;
  readonly variants: Record<string, string>[];
}

/** Every @Check tag that survives hidden HTML removal, numbered by its place in the original text. */
function scanVisibleJournalCheckTags(
  html: string,
  viewer?: VisibilityViewer,
): JournalCheckTagScan[] {
  if (!html || !html.includes('@Check[')) return [];
  const mode = viewerModeOf(viewer);
  const entry = textScanEntry(html, true)!;
  entry.tags ??= {};
  const cached = entry.tags[mode];
  if (cached) return cached;
  const ranges = visibleHtmlRanges(html, viewer);
  const tags: JournalCheckTagScan[] = [];
  if (ranges.length > 0) {
    const re = new RegExp(CHECK_TAG.source, 'g');
    let rangeIndex = 0;
    let checkIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(html))) {
      const start = match.index;
      const end = start + match[0].length;
      while (rangeIndex < ranges.length && ranges[rangeIndex]!.end <= start) rangeIndex += 1;
      const range = ranges[rangeIndex];
      if (range && start >= range.start && end <= range.end) {
        const raw = match[1] ?? '';
        tags.push({
          start,
          end,
          checkIndex,
          full: match[0],
          raw,
          label: match[2],
          variants: splitCheckParams(parseLinkParams(raw)),
        });
      }
      checkIndex += 1;
    }
  }
  entry.tags[mode] = tags;
  return tags;
}

/** Check variants visible to this viewer with their original @Check position and variant index. */
export function visibleJournalChecks(
  html: string,
  viewer?: VisibilityViewer,
): VisibleJournalCheck[] {
  const out: VisibleJournalCheck[] = [];
  for (const tag of scanVisibleJournalCheckTags(html, viewer)) {
    tag.variants.forEach((params, variantIndex) => {
      out.push({
        checkIndex: tag.checkIndex,
        variantIndex,
        params,
        label: tag.label,
        full: tag.full,
        start: tag.start,
        end: tag.end,
      });
    });
  }
  return out;
}

/** Whether a check's DC may be shown to this viewer (matches the D1 visibility rules). */
function checkDcVisibleTo(params: LinkParams, viewer: VisibilityViewer): boolean {
  if (viewer.isGm) return true;
  const show = (params['showdc'] ?? '').trim().toLowerCase();
  if (show === 'all') return true;
  if (show === 'owner') return viewer.viewerIsOwner === true;
  return false;
}

const HIDDEN_CHECK_X_KEYS = new Set([
  'dc',
  'shown',
  'adjustment',
  'against',
  'defense',
  'immutable',
]);

/** Removes the hidden DC and its derivation parameters, keeping only a host reference. */
export function redactJournalCheckParams(
  params: LinkParams,
  referenceId?: string,
): Record<string, string> {
  const hasDc = params['dc'] !== undefined;
  const hasShown = params['shown'] !== undefined;
  if (!hasDc && !hasShown) {
    return referenceId ? { ...params, [JOURNAL_CHECK_REF_PARAM]: referenceId } : { ...params };
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (hasDc && HIDDEN_CHECK_X_KEYS.has(key)) continue;
    if (!hasDc && key === 'shown') continue;
    out[key] = value;
  }
  if (hasDc) {
    if (referenceId) out['dc'] = `${JOURNAL_CHECK_REF_PREFIX}${referenceId}`;
  } else if (referenceId) {
    out[JOURNAL_CHECK_REF_PARAM] = referenceId;
  }
  return out;
}

/** Adds the opaque reference to the check parameters a player receives. */
export function serializeJournalCheckParams(
  params: LinkParams,
  referenceId: string,
  viewer: VisibilityViewer,
): Record<string, string> {
  const visible = checkDcVisibleTo(params, viewer);
  if (visible) {
    return { ...params, [JOURNAL_CHECK_REF_PARAM]: referenceId };
  }
  return redactJournalCheckParams(params, referenceId);
}

const sameLinkParams = (a: LinkParams, b: LinkParams): boolean => {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => a[key] === b[key]);
};

function combineVariantParams(variants: Record<string, string>[]): Record<string, string> {
  if (variants.length === 1) return { ...variants[0]! };
  const out: Record<string, string> = {};
  const keys: string[] = [];
  for (const variant of variants) {
    for (const key of Object.keys(variant)) {
      if (!keys.includes(key)) keys.push(key);
    }
  }
  for (const key of keys) {
    if (key === 'value') continue;
    if (key === 'type') {
      out['type'] = variants.map((variant) => variant['type'] ?? variant['value'] ?? '').join(',');
      continue;
    }
    if (key === 'adjustment') {
      const values = variants.map((variant) => variant['adjustment'] ?? '');
      if (values.some((value) => value !== '')) out['adjustment'] = values.join(',');
      continue;
    }
    if (key === JOURNAL_CHECK_REF_PARAM) {
      const values = variants.map((variant) => variant[JOURNAL_CHECK_REF_PARAM] ?? '');
      if (values.some((value) => value !== '')) out[JOURNAL_CHECK_REF_PARAM] = values.join(',');
      continue;
    }
    if (key === 'dc') {
      const values = variants.map((variant) => variant['dc'] ?? '');
      if (values.every((value) => value === values[0])) {
        if (values[0]) out['dc'] = values[0]!;
      } else {
        out['dc'] = values.join(',');
      }
      continue;
    }
    const values = variants.map((variant) => variant[key]);
    if (values.every((value) => value === values[0])) {
      if (values[0] !== undefined) out[key] = values[0]!;
    } else {
      const present = values.find((value) => value !== undefined && value !== '');
      if (present !== undefined) out[key] = present;
    }
  }
  return out;
}

/**
 * Rewrites @Check parameters only in the HTML that survived hidden-block removal. Hidden tags are
 * counted in the original text, so removing a GM block never shifts the reference of a visible check.
 */
export function rewriteVisibleJournalChecks(
  html: string,
  viewer: VisibilityViewer | undefined,
  rewrite: (check: VisibleJournalCheck) => LinkParams,
): string {
  if (!html) return '';
  const ranges = visibleHtmlRanges(html, viewer);
  if (ranges.length === 0) return '';
  if (!html.includes('@Check[')) return stripSecretHtml(html, viewer);
  const tags = scanVisibleJournalCheckTags(html, viewer);
  if (tags.length === 0) {
    let open = '';
    for (const range of ranges) open += html.slice(range.start, range.end);
    return open;
  }
  const byStart = new Map(tags.map((tag) => [tag.start, tag]));
  let result = '';
  for (const range of ranges) {
    const segment = html.slice(range.start, range.end);
    const re = new RegExp(CHECK_TAG.source, 'g');
    let cursor = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(segment))) {
      const tag = byStart.get(range.start + match.index);
      if (!tag) continue;
      result += segment.slice(cursor, match.index);
      const nextVariants = tag.variants.map((params, variantIndex) => {
        const next = rewrite({
          checkIndex: tag.checkIndex,
          variantIndex,
          params,
          label: tag.label,
          full: tag.full,
          start: tag.start,
          end: tag.end,
        });
        return next as Record<string, string>;
      });
      const unchanged =
        nextVariants.length === tag.variants.length &&
        nextVariants.every((next, index) => sameLinkParams(next, tag.variants[index]!));
      if (unchanged) {
        result += match[0];
      } else {
        const combined = combineVariantParams(nextVariants);
        result += `@Check[${formatLinkParams(combined)}]${
          tag.label !== undefined ? `{${tag.label}}` : ''
        }`;
      }
      cursor = match.index + match[0].length;
    }
    result += segment.slice(cursor);
  }
  return result;
}

interface DocumentFieldSource {
  readonly kind: Exclude<DocumentCheckSource['kind'], 'journal-page'>;
  readonly actorId?: string;
  readonly itemId?: string;
  readonly sceneId?: string;
  readonly tokenId?: string;
  readonly chain?: readonly ItemChainStep[];
  readonly fieldPath: string;
}

/** Rewrites checks of one supported rich-text field for the viewer; hidden blocks are removed too. */
function rewriteDocumentField(
  original: string,
  viewer: VisibilityViewer,
  user: AclUser,
  source: DocumentFieldSource,
  context: HostFilterContext | undefined,
): string {
  return rewriteVisibleJournalChecks(original, viewer, (check) => {
    if (journalCheckReferenceId(check.params) !== null) return check.params;
    if (context?.documentCheck) {
      return context.documentCheck({
        kind: source.kind,
        ...(source.actorId ? { actorId: source.actorId } : {}),
        ...(source.itemId ? { itemId: source.itemId } : {}),
        ...(source.sceneId ? { sceneId: source.sceneId } : {}),
        ...(source.tokenId ? { tokenId: source.tokenId } : {}),
        ...(source.chain ? { chain: source.chain } : {}),
        fieldPath: source.fieldPath,
        fieldText: original,
        user,
        viewer,
        checkIndex: check.checkIndex,
        variantIndex: check.variantIndex,
        params: check.params,
        label: check.label,
      });
    }
    const visible = checkDcVisibleTo(check.params, viewer);
    if (visible) return check.params;
    if (check.params['dc'] === undefined && check.params['shown'] === undefined) {
      return check.params;
    }
    return redactJournalCheckParams(check.params);
  });
}

/** Rewrites the supported rich-text fields of a cloned system object from the original system. */
function rewriteSystemFields(
  clone: Record<string, unknown>,
  original: Record<string, unknown>,
  paths: readonly string[],
  viewer: VisibilityViewer,
  user: AclUser,
  makeSource: (fieldPath: string) => DocumentFieldSource,
  context: HostFilterContext | undefined,
): void {
  for (const path of paths) {
    if (typeof textAtPath(clone, path) !== 'string') continue;
    const originalText = textAtPath(original, path);
    if (originalText === undefined) continue;
    const next = rewriteDocumentField(originalText, viewer, user, makeSource(path), context);
    setTextAtPath(clone, path, next);
  }
}

function rewriteNestedItem(
  clone: ItemDocument,
  original: ItemDocument,
  chain: readonly ItemChainStep[],
  viewer: VisibilityViewer,
  user: AclUser,
  ids: { actorId?: string; sceneId?: string; tokenId?: string; worldItem?: boolean },
  context: HostFilterContext | undefined,
): void {
  const kind: DocumentFieldSource['kind'] = ids.worldItem
    ? 'item'
    : ids.tokenId
      ? 'token-item'
      : 'embedded-item';
  const makeSource = (fieldPath: string): DocumentFieldSource => ({
    kind,
    ...(ids.actorId ? { actorId: ids.actorId } : {}),
    ...(ids.sceneId ? { sceneId: ids.sceneId } : {}),
    ...(ids.tokenId ? { tokenId: ids.tokenId } : {}),
    ...(kind === 'item' || kind === 'embedded-item' || kind === 'token-item'
      ? { itemId: clone.id, chain }
      : {}),
    fieldPath,
  });
  rewriteSystemFields(
    clone as unknown as Record<string, unknown>,
    original as unknown as Record<string, unknown>,
    ITEM_RICH_TEXT_FIELDS,
    viewer,
    user,
    makeSource,
    context,
  );
}

/**
 * Rewrites item rich text and nested items of a list, matching the original by id and position.
 * `chain` is the host-only path of the item from the root of the list (actor items / world item).
 */
function rewriteItemsList(
  clones: readonly ItemDocument[],
  originals: readonly ItemDocument[],
  viewer: VisibilityViewer,
  user: AclUser,
  ids: { actorId?: string; sceneId?: string; tokenId?: string; worldItem?: boolean },
  context: HostFilterContext | undefined,
): void {
  const chains: { item: ItemDocument; chain: readonly ItemChainStep[] }[] = [];
  walkItemChains(clones, (item, chain) => chains.push({ item, chain }));
  for (const { item, chain } of chains) {
    const original = resolveItemChain(originals, chain);
    if (!original) continue;
    rewriteNestedItem(item, original, chain, viewer, user, ids, context);
  }
}

/** A rich-text field is protected for this viewer when the host removed hidden blocks or check parameters. */
export function textNeedsProtectionForViewer(original: string, viewer: VisibilityViewer): boolean {
  if (!original) return false;
  if (stripSecretHtml(original, viewer) !== original) return true;
  return visibleJournalChecks(original, viewer).some((check) => {
    if (check.params['dc'] === undefined && check.params['shown'] === undefined) return false;
    return !checkDcVisibleTo(check.params, viewer);
  });
}

/** True when a saved copy differs from the host original only inside `@Check` tags (normal round-trip). */
export function sameTextOutsideChecks(
  original: string,
  incoming: string,
  viewer: VisibilityViewer,
): boolean {
  const re = new RegExp(CHECK_TAG.source, 'g');
  const withoutChecks = (text: string): string => text.replace(re, '');
  return withoutChecks(stripSecretHtml(original, viewer)) === withoutChecks(incoming);
}

/** Last-resort removal of host-only check references when no host original can be restored. */
export function stripHostCheckReferences(text: string): string {
  if (!text.includes('@Check[')) return text;
  return text.replace(CHECK_TAG, (full, raw: string, label: string | undefined) => {
    const params = parseLinkParams(raw);
    const variants = splitCheckParams(params);
    if (variants.some((variant) => journalCheckReferenceId(variant) !== null)) {
      return label ? label : '';
    }
    return full;
  });
}

/**
 * Cleans a filtered rich-text value coming back from a player. A field whose hidden parts were
 * removed for this viewer is never trusted: the host keeps its own original byte-for-byte. For
 * editable fields the host-only `jref` markers are removed. Service markers never reach storage.
 */
export function sanitizeTextOnPlayerSave(
  original: string | undefined,
  incoming: string | undefined,
  viewer: VisibilityViewer,
): { readonly text: string; readonly protected: boolean } {
  const hostOriginal = original ?? '';
  if (!hostOriginal) return { text: incoming ?? '', protected: false };
  if (textNeedsProtectionForViewer(hostOriginal, viewer)) {
    return { text: hostOriginal, protected: true };
  }
  if (incoming === undefined) return { text: hostOriginal, protected: false };
  if (!containsCheckReference(incoming)) return { text: incoming, protected: false };
  let hiddenMarker = false;
  const cleaned = mapTextLinks(incoming, {
    check: (params) => {
      if (params['dc']?.startsWith(JOURNAL_CHECK_REF_PREFIX)) {
        hiddenMarker = true;
        return { ...params };
      }
      if (params[JOURNAL_CHECK_REF_PARAM] === undefined) {
        return { ...params };
      }
      const { [JOURNAL_CHECK_REF_PARAM]: _ref, ...rest } = params;
      return rest;
    },
  });
  if (hiddenMarker) return { text: hostOriginal, protected: true };
  return { text: cleaned, protected: false };
}

/** Removes restricted HTML from every string field of a document system (works on a private clone). */
function stripHtmlFieldsForViewer(
  value: unknown,
  viewer: VisibilityViewer,
  seen = new WeakSet<object>(),
): void {
  if (!value || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const item = value[index];
      if (typeof item === 'string') {
        if (htmlNeedsFiltering(item)) value[index] = stripSecretHtml(item, viewer);
      } else {
        stripHtmlFieldsForViewer(item, viewer, seen);
      }
    }
    return;
  }
  const record = value as Record<string, unknown>;
  for (const [key, field] of Object.entries(record)) {
    if (typeof field === 'string') {
      if (htmlNeedsFiltering(field)) record[key] = stripSecretHtml(field, viewer);
    } else if (field && typeof field === 'object') {
      stripHtmlFieldsForViewer(field, viewer, seen);
    }
  }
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
  const visibilityViewer: VisibilityViewer = {
    isGm: false,
    viewerIsOwner: level >= OWNERSHIP_LEVELS.OWNER,
  };
  stripHtmlFieldsForViewer(cloned.system, visibilityViewer);
  for (const item of cloned.items) stripHtmlFieldsForViewer(item.system, visibilityViewer);
  if (cloned.system && typeof cloned.system === 'object') {
    rewriteSystemFields(
      cloned as unknown as Record<string, unknown>,
      doc as unknown as Record<string, unknown>,
      ACTOR_RICH_TEXT_FIELDS,
      visibilityViewer,
      user,
      (fieldPath) => ({ kind: 'actor', actorId: doc.id, fieldPath }),
      context,
    );
  }
  rewriteItemsList(cloned.items, doc.items, visibilityViewer, user, { actorId: doc.id }, context);
  return cloned;
}

function filterItemForUser(
  doc: ItemDocument,
  user: AclUser,
  context?: HostFilterContext,
): ItemDocument | null {
  if (isGamemaster(user)) return cloneDefault(doc);
  const level = resolveOwnership(doc.ownership, user);
  if (level < OWNERSHIP_LEVELS.LIMITED) return null;

  const cloned = cloneDefault(doc);
  cloned.gmNotes = '';
  cloned.flags = stripGmFlags(cloned.flags);

  const visibilityViewer: VisibilityViewer = {
    isGm: false,
    viewerIsOwner: level >= OWNERSHIP_LEVELS.OWNER,
  };
  if (level === OWNERSHIP_LEVELS.LIMITED) {
    cloned.system = {};
    cloned.effects = [];
  } else {
    stripHtmlFieldsForViewer(cloned.system, visibilityViewer);
    const rootChain: ItemChainStep[] = [{ rel: 'item', id: doc.id, nth: 0 }];
    rewriteSystemFields(
      cloned as unknown as Record<string, unknown>,
      doc as unknown as Record<string, unknown>,
      ITEM_RICH_TEXT_FIELDS,
      visibilityViewer,
      user,
      (fieldPath) => ({
        kind: 'item',
        itemId: doc.id,
        chain: rootChain,
        fieldPath,
      }),
      context,
    );
    // Nested items of a world item are embedded in that item; keep their identity exact.
    if (
      (cloned.system as Record<string, unknown>)['subitems'] !== undefined ||
      (cloned.system as Record<string, unknown>)['spell'] !== undefined
    ) {
      const chains: { item: ItemDocument; chain: readonly ItemChainStep[] }[] = [];
      walkItemChains([cloned], (item, chain) => {
        if (item !== cloned) chains.push({ item, chain });
      });
      for (const { item, chain } of chains) {
        const original = resolveItemChain([doc], chain);
        if (!original) continue;
        rewriteNestedItem(
          item,
          original,
          chain,
          visibilityViewer,
          user,
          { worldItem: true },
          context,
        );
      }
    }
  }
  return cloned;
}

function filterJournalPageForUser(
  page: JournalPageDocument,
  parent: JournalEntryDocument,
  user: AclUser,
  context?: HostFilterContext,
): JournalPageDocument | null {
  const level = resolveOwnership(page.ownership, user, parent.ownership);
  if (level < OWNERSHIP_LEVELS.OBSERVER) return null;

  const cloned = cloneDefault(page);
  cloned.gmNotes = '';
  cloned.flags = stripGmFlags(cloned.flags);
  if (cloned.type === 'text') {
    const viewer: VisibilityViewer = {
      isGm: false,
      viewerIsOwner: level >= OWNERSHIP_LEVELS.OWNER,
    };
    const originalContent = page.type === 'text' ? page.content : '';
    cloned.content = rewriteVisibleJournalChecks(originalContent, viewer, (check) => {
      if (journalCheckReferenceId(check.params) !== null) return check.params;
      if (context?.journalCheck) {
        return context.journalCheck({
          journalEntryId: parent.id,
          pageId: page.id,
          page,
          user,
          viewer,
          checkIndex: check.checkIndex,
          variantIndex: check.variantIndex,
          params: check.params,
          label: check.label,
        });
      }
      const visible = checkDcVisibleTo(check.params, viewer);
      if (visible) return check.params;
      if (check.params['dc'] === undefined && check.params['shown'] === undefined) {
        return check.params;
      }
      return redactJournalCheckParams(check.params);
    });
    cloned.secretHtml = '';
  }
  return cloned;
}

/** Whether this user may read any page of the journal at all (matches `filterJournalForUser`). */
export function canReadJournalEntry(doc: JournalEntryDocument, user: AclUser): boolean {
  if (isGamemaster(user)) return true;
  return resolveOwnership(doc.ownership, user) >= OWNERSHIP_LEVELS.LIMITED;
}

/** Whether this user may read this page of the journal (matches `filterJournalPageForUser`). */
export function canReadJournalPage(
  doc: JournalEntryDocument,
  page: JournalPageDocument,
  user: AclUser,
): boolean {
  if (!canReadJournalEntry(doc, user)) return false;
  return resolveOwnership(page.ownership, user, doc.ownership) >= OWNERSHIP_LEVELS.OBSERVER;
}

/** Filters one page exactly as a full journal filter would, without touching or sending its siblings. */
export function filterJournalPageForUserById(
  doc: JournalEntryDocument,
  pageId: string,
  user: AclUser,
  context?: HostFilterContext,
): JournalPageDocument | null {
  const page = doc.pages.find((candidate) => candidate.id === pageId);
  if (!page) return null;
  if (isGamemaster(user)) return cloneDefault(page);
  if (!canReadJournalEntry(doc, user)) return null;
  return filterJournalPageForUser(page, doc, user, context);
}

function filterJournalForUser(
  doc: JournalEntryDocument,
  user: AclUser,
  context?: HostFilterContext,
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
      .map((page) => filterJournalPageForUser(page, doc, user, context))
      .filter((p): p is JournalPageDocument => p !== null);
    return cloned;
  }

  cloned.pages = cloned.pages
    .map((page) => filterJournalPageForUser(page, doc, user, context))
    .filter((p): p is JournalPageDocument => p !== null);
  return cloned;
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
  context: HostFilterContext | undefined,
  sceneId: string | undefined,
): TokenDocument | null {
  // Hidden tokens NEVER leave the host.
  if (token.hidden) return null;
  const actor = token.actorId ? context?.actorsById?.get(token.actorId) : undefined;
  const level = actor ? resolveOwnership(actor.ownership, user) : OWNERSHIP_LEVELS.NONE;
  const isOwner = level >= OWNERSHIP_LEVELS.OWNER;
  const viewer: VisibilityViewer = { isGm: false, viewerIsOwner: isOwner };
  const rawDelta = token.delta as Record<string, unknown>;
  const rawDeltaSystem =
    rawDelta['system'] && typeof rawDelta['system'] === 'object'
      ? (rawDelta['system'] as Record<string, unknown>)
      : undefined;
  const rawDeltaItems = Array.isArray(rawDelta['items'])
    ? (rawDelta['items'] as ItemDocument[])
    : [];

  /** Rewrites token-owned actor text and token-owned items for the player copy. */
  const rewriteTokenDelta = (doc: TokenDocument): TokenDocument => {
    if (!sceneId || token.actorLink) return doc;
    const delta = doc.delta as Record<string, unknown>;
    const sys = delta['system'];
    if (sys && typeof sys === 'object' && rawDeltaSystem) {
      rewriteSystemFields(
        { system: sys as Record<string, unknown> },
        { system: rawDeltaSystem },
        ACTOR_RICH_TEXT_FIELDS,
        viewer,
        user,
        (fieldPath) => ({ kind: 'token', sceneId, tokenId: token.id, fieldPath }),
        context,
      );
      stripHtmlFieldsForViewer(sys, viewer);
    }
    const items = delta['items'];
    if (Array.isArray(items)) {
      const chains: { item: ItemDocument; chain: readonly ItemChainStep[] }[] = [];
      walkItemChains(items as ItemDocument[], (item, chain) => chains.push({ item, chain }));
      for (const { item, chain } of chains) {
        const original = resolveItemChain(rawDeltaItems, chain);
        if (!original) continue;
        rewriteNestedItem(
          item,
          original,
          chain,
          viewer,
          user,
          { sceneId, tokenId: token.id },
          context,
        );
        stripHtmlFieldsForViewer(item.system, viewer);
      }
    }
    return doc;
  };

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
  if (isOwner) return rewriteTokenDelta(clean);

  const { systemSetting } = context ?? {};
  const remains = (actor && context?.tokenRemains?.(token, actor, { systemSetting })) ?? null;
  let filteredRemains: typeof remains = remains;
  if (remains) {
    const sourceItems = remains.items;
    const rewrittenItems = cloneDefault(sourceItems) as ItemDocument[];
    if (sceneId) {
      const chains: { item: ItemDocument; chain: readonly ItemChainStep[] }[] = [];
      walkItemChains(rewrittenItems, (item, chain) => chains.push({ item, chain }));
      for (const { item, chain } of chains) {
        const original = resolveItemChain(sourceItems, chain);
        if (!original) continue;
        rewriteNestedItem(
          item,
          original,
          chain,
          viewer,
          user,
          { sceneId, tokenId: token.id },
          context,
        );
        stripHtmlFieldsForViewer(item.system, viewer);
      }
    }
    filteredRemains = { ...remains, items: rewrittenItems };
  }
  clean.flags = withRemains(
    clean.flags,
    filteredRemains && { ...filteredRemains, items: filteredRemains.items.map(withoutGmParts) },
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
    return rewriteTokenDelta(clean);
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
  return rewriteTokenDelta(clean);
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

  cloned.tokens = cloned.tokens
    .map((token) => filterTokenForUser(token, user, context, doc.id))
    .filter((token): token is TokenDocument => token !== null);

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

/** A card speaks for a creature whose mechanics the viewer may read; no speaker needs no actor. */
function readsSpeaker(
  { speaker }: ChatMessageDocument,
  user: AclUser,
  context: HostFilterContext | undefined,
): boolean {
  if (!speaker.actor) return true;
  const actor = context?.actorsById?.get(speaker.actor);
  return !!actor && resolveOwnership(actor.ownership, user) >= OWNERSHIP_LEVELS.OBSERVER;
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
  const readsMechanics = readsSpeaker(msg, user, context);
  msg.rolls = msg.rolls.map((raw) => {
    const roll = { ...asRecord(raw) };
    const wasDcHidden = roll['dcHidden'] === true;
    const owns = ownsSpeaker(msg, user, context);
    // A card of a creature the viewer cannot read never carries its derived damage formula,
    // source reference or damage kinds. A completed public roll keeps its own result and formula.
    if (!readsMechanics) {
      for (const key of [
        'damageFormula',
        'damageType',
        'damageRef',
        'damageKinds',
        'damageBreakdown',
        'damageBypass',
        'damageOptions',
      ]) {
        delete roll[key];
      }
    }
    if (roll['targetName'] && isCreatureNameHidden(asId(roll['targetTokenId']), null, context)) {
      delete roll['targetName'];
    }
    if (roll['dcHidden']) {
      delete roll['dc'];
      delete roll['dcHidden'];
      delete roll['dcInfo'];
    }
    // A roll remembers the link it came from; a journal or hidden check's link still carries the
    // host's original parameters, so a player's copy never receives it.
    const check = asRecord(roll['check']);
    if (check['link'] && typeof check['link'] === 'object') {
      const linkRecord = asRecord(check['link']);
      const linkParams = asRecord(linkRecord['params']);
      const showdc = typeof linkParams['showdc'] === 'string' ? linkParams['showdc'] : '';
      const journalLink = linkRecord['checkSource'] !== undefined;
      const hiddenParams =
        showdc === 'gm' ||
        showdc === 'none' ||
        (showdc === 'owner' &&
          (!owns ||
            (typeof linkRecord['messageId'] === 'string' && linkRecord['messageId'] !== msg.id))) ||
        Object.values(linkParams).some(
          (value) => typeof value === 'string' && value.includes(JOURNAL_CHECK_REF_PREFIX),
        );
      if (wasDcHidden || journalLink || hiddenParams) {
        const { link: _link, ...restCheck } = check;
        roll['check'] = restCheck;
        if (hiddenParams && roll['dc'] !== undefined) {
          delete roll['dc'];
          delete roll['dcInfo'];
        }
      } else {
        const link = { ...linkRecord };
        delete link['checkSource'];
        const params = { ...linkParams };
        delete params[JOURNAL_CHECK_REF_PARAM];
        link['params'] = params;
        roll['check'] = { ...check, link };
      }
    }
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
    const damageRef = asRecord(roll['damageRef']);
    if (damageRef['link'] && typeof damageRef['link'] === 'object') {
      const linkRecord = asRecord(damageRef['link']);
      const linkParams = asRecord(linkRecord['params']);
      const showdc = typeof linkParams['showdc'] === 'string' ? linkParams['showdc'] : '';
      const hiddenLink =
        linkRecord['checkSource'] !== undefined ||
        showdc === 'gm' ||
        showdc === 'none' ||
        (showdc === 'owner' && !owns) ||
        Object.values(linkParams).some(
          (value) => typeof value === 'string' && value.includes(JOURNAL_CHECK_REF_PREFIX),
        );
      if (hiddenLink) {
        const { link: _link, ...restRef } = damageRef;
        roll['damageRef'] = restRef;
      } else {
        const link = { ...linkRecord };
        delete link['checkSource'];
        const params = { ...linkParams };
        delete params[JOURNAL_CHECK_REF_PARAM];
        link['params'] = params;
        roll['damageRef'] = { ...damageRef, link };
      }
    }
    if (Array.isArray(roll['actions']) && (msg.author !== user.id || wasDcHidden)) {
      roll['actions'] = roll['actions']
        // Buttons of the owner carry the modifiers of the creature
        .filter((entry) => msg.author === user.id || owns || asRecord(entry)['bySelected'] === true)
        .map((entry) => {
          const { dc, dcHidden, ...rest } = asRecord(entry);
          return dcHidden || wasDcHidden || dc === undefined ? rest : { ...rest, dc };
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

/** Rewrites one chat text field for a viewer: hidden HTML/blocks and host check grants. */
function rewriteChatTextField(
  original: string,
  fieldPath: string,
  messageId: string,
  viewer: VisibilityViewer,
  user: AclUser,
  context: HostFilterContext | undefined,
  owner: boolean,
): string {
  if (!original.includes('@Check[')) return stripSecretHtml(original, viewer);
  if (context?.documentCheck) {
    return rewriteVisibleJournalChecks(original, viewer, (check) => {
      if (journalCheckReferenceId(check.params) !== null) return check.params;
      return context.documentCheck!({
        kind: 'chat-message',
        messageId,
        fieldPath,
        fieldText: original,
        user,
        viewer,
        checkIndex: check.checkIndex,
        variantIndex: check.variantIndex,
        params: check.params,
        label: check.label,
      });
    });
  }
  // Standalone filter (tests, legacy mirrors): keep the old `#index` markers without a DC.
  const withHiddenDc = hideCheckDcs(original, (visibility) =>
    visibility === 'owner' ? owner : visibility === 'all',
  );
  return stripSecretHtml(withHiddenDc, viewer);
}

/**
 * Hides restricted HTML and hidden check DCs in a chat message clone. With a host filter context,
 * visible checks are replaced by this user's opaque references before the clone leaves the host.
 */
function stripChatHtmlForViewer(
  msg: ChatMessageDocument,
  viewer: VisibilityViewer,
  owner: boolean,
  user: AclUser,
  context: HostFilterContext | undefined,
): void {
  msg.content = rewriteChatTextField(msg.content, 'content', msg.id, viewer, user, context, owner);
  msg.rolls = msg.rolls.map((roll, rollIndex) => {
    const record = asRecord(roll);
    if (!Array.isArray(record['notes'])) return roll;
    return {
      ...record,
      notes: record['notes'].map((note, noteIndex) => {
        const entry = asRecord(note);
        return typeof entry['text'] === 'string'
          ? {
              ...entry,
              text: rewriteChatTextField(
                entry['text'],
                `rolls.${rollIndex}.notes.${noteIndex}.text`,
                msg.id,
                viewer,
                user,
                context,
                owner,
              ),
            }
          : note;
      }),
    };
  }) as ChatMessageDocument['rolls'];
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
      const owner = ownsSpeaker(cloned, user, context);
      stripChatHtmlForViewer(cloned, { isGm: false, viewerIsOwner: owner }, owner, user, context);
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

  // Blind rolls are hidden from other players; GM and author see the redacted clone above.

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
    const owner = ownsSpeaker(cloned, user, context);
    const readsMechanics = readsSpeaker(cloned, user, context);
    stripChatHtmlForViewer(cloned, { isGm: false, viewerIsOwner: owner }, owner, user, context);
    if (!isAuthor) {
      // Only who presses the buttons of the card needs what it was made of
      const own = cloned.flags['delve'];
      if (own?.['item'] && !owner) {
        const { item: _, ...rest } = own;
        cloned.flags = { ...cloned.flags, delve: rest };
      }
    }
    if (!readsMechanics) {
      const own = asRecord(cloned.flags['delve']);
      if ('rank' in own) {
        const { rank: _rank, ...rest } = own;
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
      return filterItemForUser(doc as ItemDocument, user, context) as CoreDocumentTypeMap[K] | null;
    case 'JournalEntry':
      return filterJournalForUser(doc as JournalEntryDocument, user, context) as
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
