/**
 * Links in texts: `@Check[will|dc:20]`, `@Damage[2d6[fire]]`, `[[/r 1d4 #rounds]]{1d4 rounds}`. The game
 * system knows what they mean; here they are only found, read and written.
 */

export type LinkParams = Readonly<Record<string, string>>;

/** A check link that stands in a text page of a world journal. */
export interface JournalCheckSource {
  readonly kind: 'journal-page';
  readonly journalEntryId: string;
  readonly pageId: string;
  readonly referenceId: string;
}

/** A check that stands in a rich-text field of a world actor. */
export interface ActorCheckSource {
  readonly kind: 'actor';
  readonly actorId: string;
  readonly referenceId: string;
}

/** A check that stands in a rich-text field of a world item. */
export interface ItemCheckSource {
  readonly kind: 'item';
  readonly itemId: string;
  readonly referenceId: string;
}

/** A check that stands in an item embedded in an actor (directly or through nested items). */
export interface EmbeddedItemCheckSource {
  readonly kind: 'embedded-item';
  readonly actorId: string;
  readonly itemId: string;
  readonly referenceId: string;
}

/** A check that stands in a token's own (unlinked) actor data. */
export interface TokenCheckSource {
  readonly kind: 'token';
  readonly sceneId: string;
  readonly tokenId: string;
  readonly referenceId: string;
}

/** A check that stands in an item of a token's own (unlinked) actor data. */
export interface TokenItemCheckSource {
  readonly kind: 'token-item';
  readonly sceneId: string;
  readonly tokenId: string;
  readonly itemId: string;
  readonly referenceId: string;
}

/** A check that stands in the text or roll notes of a chat message. */
export interface ChatMessageCheckSource {
  readonly kind: 'chat-message';
  readonly messageId: string;
  readonly referenceId: string;
}

/** Where a check comes from; the host checks the reference against the source identity. */
export type DocumentCheckSource =
  | JournalCheckSource
  | ActorCheckSource
  | ItemCheckSource
  | EmbeddedItemCheckSource
  | TokenCheckSource
  | TokenItemCheckSource
  | ChatMessageCheckSource;

export type DocumentCheckKind = DocumentCheckSource['kind'];

/** What the client knows about the origin of a journal check when parsing a link. */
export interface JournalCheckOrigin {
  readonly journalEntryId?: string;
  readonly pageId?: string;
}

/** What a text window knows about the document it shows. No field path is ever sent by the client. */
export interface DocumentCheckOrigin extends JournalCheckOrigin {
  readonly actorId?: string;
  readonly itemId?: string;
  readonly sceneId?: string;
  readonly tokenId?: string;
  readonly messageId?: string;
}

/** Whose text it is: its links take their DCs and formulas from there. */
export interface TextOrigin {
  readonly actorId?: string;
  /** An unlinked creature differs from its actor. */
  readonly tokenId?: string;
  readonly itemId?: string;
  /** The rank a spell was cast at. */
  readonly rank?: number;
  readonly messageId?: string;
}

/** The link a roll comes from. */
export interface TextLinkRef extends TextOrigin {
  /** Parameters as the reader knows them: the DC may be missing. */
  readonly params: LinkParams;
  /** The host-side source of a check whose details only the host knows. */
  readonly checkSource?: DocumentCheckSource;
}

/** The opaque marker inside `dc` that keeps a journal check hidden from the player. */
export const JOURNAL_CHECK_REF_PREFIX = '#j:';
/** The parameter that carries the opaque reference of a visible journal check. */
export const JOURNAL_CHECK_REF_PARAM = 'jref';
/** Safe shape of document/reference ids accepted across the wire (`~` for spell variant ids). */
export const JOURNAL_CHECK_ID_PATTERN = /^[A-Za-z0-9._:~-]{1,128}$/;

/**
 * Host-generated grant tokens carry their source kind in front of the opaque id. The kind tells
 * the client which identity fields a check source needs; the field path, revision and nested item
 * chain stay on the host only.
 */
const DOCUMENT_REF_PREFIXES = [
  ['token-item', 'tic:'],
  ['embedded-item', 'ec:'],
  ['actor', 'ac:'],
  ['item', 'ic:'],
  ['token', 'tc:'],
  ['chat-message', 'cc:'],
] as const satisfies readonly (readonly [Exclude<DocumentCheckKind, 'journal-page'>, string])[];

export function documentCheckReferencePrefix(
  kind: Exclude<DocumentCheckKind, 'journal-page'>,
): string {
  return DOCUMENT_REF_PREFIXES.find(([known]) => known === kind)![1];
}

export function documentCheckKindOfReference(referenceId: string): DocumentCheckKind {
  for (const [kind, prefix] of DOCUMENT_REF_PREFIXES) {
    if (referenceId.startsWith(prefix)) return kind;
  }
  return 'journal-page';
}

/** A reference id is bound to its source kind by its prefix. */
export function referenceHasKind(referenceId: string, kind: DocumentCheckKind): boolean {
  return documentCheckKindOfReference(referenceId) === kind;
}

const safeCheckId = (value: unknown): value is string =>
  typeof value === 'string' && JOURNAL_CHECK_ID_PATTERN.test(value);

const BODY = String.raw`((?:[^[\]]|\[[^\]]*\])+)\](?:\{([^}]*)\})?`;
export const CHECK_TAG = new RegExp(String.raw`@Check\[${BODY}`, 'g');
export const DAMAGE_TAG = new RegExp(String.raw`@Damage\[${BODY}`, 'g');
export const INLINE_ROLL_TAG =
  /\[\[(\/(?:r|roll|gmr|gmroll|br|broll|blindroll|sr|selfroll|pr|publicroll)\s+)?((?:[^[\]]|\[[^\]]*\])+)\]\](?:\{([^}]*)\})?/gi;

/** `will|dc:20|basic`: the first part is `value` unless it is named, any other part without a value is a flag. */
export function parseLinkParams(raw: string): Record<string, string> {
  const params: Record<string, string> = {};
  raw.split('|').forEach((part, i) => {
    const text = part.trim();
    if (!text) return;
    const colon = text.indexOf(':');
    if (colon > 0) params[text.slice(0, colon).trim().toLowerCase()] = text.slice(colon + 1).trim();
    else if (i === 0) params['value'] = text;
    else params[text.toLowerCase()] = 'true';
  });
  return params;
}

/** The way back; what would break the link is left out of the values. */
export const formatLinkParams = (params: LinkParams): string =>
  Object.entries(params)
    .filter(([, value]) => value !== '')
    .map(([key, value]) => `${key}:${value.replace(/[|[\]{}]/g, ' ').trim()}`)
    .join('|');

/** `type:arcana,religion|adjustment:0,-2`: one link for every statistic. */
export function splitCheckParams(params: LinkParams): Record<string, string>[] {
  const { value, type = value ?? '', adjustment = '', ...restParams } = params;
  const rest: Record<string, string> = { ...restParams };
  const types = type
    .split(',')
    .map((slug) => slug.trim())
    .filter(Boolean);
  if (types.length < 2)
    return [{ ...rest, type: types[0] ?? '', ...(adjustment ? { adjustment } : {}) }];
  const adjustments = adjustment.split(',').map((text) => text.trim());
  // Journal references and hidden markers are per variant when combined back into one tag.
  const splitList = (key: string, onlyJournal = false): string[] | null => {
    const raw = rest[key];
    if (typeof raw !== 'string' || !raw.includes(',')) return null;
    if (onlyJournal && !raw.includes(JOURNAL_CHECK_REF_PREFIX)) return null;
    const list = raw.split(',').map((text) => text.trim());
    if (list.length !== types.length) return null;
    delete rest[key];
    return list;
  };
  const dcList = splitList('dc', true);
  const jrefList = splitList(JOURNAL_CHECK_REF_PARAM);
  return types.map((slug, i) => ({
    ...rest,
    ...(dcList ? { dc: dcList[i]! } : {}),
    ...(jrefList ? { [JOURNAL_CHECK_REF_PARAM]: jrefList[i]! } : {}),
    type: slug,
    ...(Number(adjustments[i]) ? { adjustment: adjustments[i]! } : {}),
  }));
}

/** Checks to choose from: they stand together and go to the chat together. */
export const checkGroup = (links: readonly string[]): string =>
  `<span class="delve-check-group">${links.join('<br>')}</span>`;

export interface TextLinkChanges {
  /** Every check of the text; `null` leaves it as it is. */
  check?(params: Record<string, string>, label: string | undefined): LinkParams | null;
  /** Another label of the damage, and what deals it. */
  damage?(
    raw: string,
    label: string | undefined,
  ): { readonly label: string; readonly name?: string } | null;
  /** Another formula of the roll. */
  roll?(formula: string): string | null;
}

const labelled = (label: string | undefined): string => (label ? `{${label}}` : '');

/** Writes the links of a text anew. */
export function mapTextLinks(content: string, changes: TextLinkChanges): string {
  if (!content.includes('[')) return content;
  let text = content;
  const { check, damage, roll } = changes;
  if (check) {
    text = text.replace(CHECK_TAG, (full, raw: string, label: string | undefined) => {
      const known = splitCheckParams(parseLinkParams(raw)).map((params) => check(params, label));
      if (known.some((params) => params === null)) return full;
      const links = known.map((params) => `@Check[${formatLinkParams(params!)}]${labelled(label)}`);
      return links.length > 1 ? checkGroup(links) : links[0]!;
    });
  }
  if (damage) {
    text = text.replace(DAMAGE_TAG, (full, raw: string, label: string | undefined) => {
      const next = damage(raw, label);
      if (next === null) return full;
      const name =
        next.name && !/\|\s*name:/i.test(raw) ? `|${formatLinkParams({ name: next.name })}` : '';
      return `@Damage[${raw}${name}]${labelled(next.label.replace(/[{}]/g, ''))}`;
    });
  }
  if (roll) {
    text = text.replace(
      INLINE_ROLL_TAG,
      (full, command: string | undefined, body: string, label: string | undefined) => {
        const { formula, flavor } = splitFlavor(body);
        const next = roll(formula);
        return next === null
          ? full
          : `[[${command ?? ''}${next}${flavor ? ` #${flavor}` : ''}]]${labelled(label)}`;
      },
    );
  }
  return text;
}

/** `1d4 #rounds`: what is rolled and what for. */
export function splitFlavor(body: string): { readonly formula: string; readonly flavor: string } {
  const hash = body.indexOf('#');
  const formula = (hash < 0 ? body : body.slice(0, hash)).trim();
  return { formula, flavor: hash < 0 ? '' : body.slice(hash + 1).trim() };
}

const HIDDEN_DC = /^#(\d+)$/;

/** The opaque reference of a journal check, from `dc: #j:<id>` or `jref:<id>`. */
export function journalCheckReferenceId(params: LinkParams): string | null {
  const dc = params['dc'];
  if (dc?.startsWith(JOURNAL_CHECK_REF_PREFIX)) {
    const id = dc.slice(JOURNAL_CHECK_REF_PREFIX.length);
    return JOURNAL_CHECK_ID_PATTERN.test(id) && !id.includes(',') ? id : null;
  }
  const ref = params[JOURNAL_CHECK_REF_PARAM];
  if (ref && JOURNAL_CHECK_ID_PATTERN.test(ref) && !ref.includes(',')) return ref;
  return null;
}

/** The link is a journal check whose hidden complexity lives only on the host. */
export function isJournalCheckReference(params: LinkParams): boolean {
  return journalCheckReferenceId(params) !== null;
}

/** Reference ids of all `@Check` links in a rich text. */
export function checkReferenceIdsInText(text: string): string[] {
  if (!text || !text.includes('@Check[')) return [];
  const ids: string[] = [];
  const re = new RegExp(CHECK_TAG.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const params = parseLinkParams(match[1] ?? '');
    for (const variant of splitCheckParams(params)) {
      const id = journalCheckReferenceId(variant);
      if (id && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

/** Whether a rich text holds at least one host check reference (hidden DC or allowed public link). */
export function containsCheckReference(text: string): boolean {
  return checkReferenceIdsInText(text).length > 0;
}

/**
 * Whether a filtered rich text still shows a hidden-DC marker (`dc:#j:...`). Such a field was
 * partially hidden on the host and must not be edited on a client sheet.
 */
export function containsHiddenCheckReference(text: string): boolean {
  if (!text || !text.includes('@Check[')) return false;
  const re = new RegExp(CHECK_TAG.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const params = parseLinkParams(match[1] ?? '');
    for (const variant of splitCheckParams(params)) {
      if (variant['dc']?.startsWith(JOURNAL_CHECK_REF_PREFIX)) return true;
    }
  }
  return false;
}

/** The reader does not know the DC of the link: only the host can say it. */
export const isDcHidden = (params: LinkParams): boolean =>
  HIDDEN_DC.test(params['dc'] ?? '') || Boolean(params['dc']?.startsWith(JOURNAL_CHECK_REF_PREFIX));

/** The source of a journal check, when the window knows which journal page it is on. */
export function journalCheckSourceOf(
  params: LinkParams,
  origin?: JournalCheckOrigin,
): JournalCheckSource | undefined {
  const referenceId = journalCheckReferenceId(params);
  if (!referenceId || documentCheckKindOfReference(referenceId) !== 'journal-page') {
    return undefined;
  }
  const journalEntryId = origin?.journalEntryId;
  const pageId = origin?.pageId;
  if (!journalEntryId || !pageId) return undefined;
  if (!safeCheckId(journalEntryId) || !safeCheckId(pageId)) return undefined;
  return { kind: 'journal-page', journalEntryId, pageId, referenceId };
}

/** The source of a check in a document text; identity comes from the window origin, kind from the reference. */
export function documentCheckSourceOf(
  params: LinkParams,
  origin?: DocumentCheckOrigin,
): DocumentCheckSource | undefined {
  const referenceId = journalCheckReferenceId(params);
  if (!referenceId) return undefined;
  const kind = documentCheckKindOfReference(referenceId);
  if (kind === 'journal-page') return journalCheckSourceOf(params, origin);
  if (kind === 'actor') {
    const actorId = origin?.actorId;
    return safeCheckId(actorId) ? { kind, actorId, referenceId } : undefined;
  }
  if (kind === 'item') {
    const itemId = origin?.itemId;
    return safeCheckId(itemId) ? { kind, itemId, referenceId } : undefined;
  }
  if (kind === 'embedded-item') {
    const { actorId, itemId } = origin ?? {};
    return safeCheckId(actorId) && safeCheckId(itemId)
      ? { kind, actorId, itemId, referenceId }
      : undefined;
  }
  if (kind === 'token') {
    const { sceneId, tokenId } = origin ?? {};
    return safeCheckId(sceneId) && safeCheckId(tokenId)
      ? { kind, sceneId, tokenId, referenceId }
      : undefined;
  }
  if (kind === 'chat-message') {
    const messageId = origin?.messageId;
    return safeCheckId(messageId) ? { kind, messageId, referenceId } : undefined;
  }
  const { sceneId, tokenId, itemId } = origin ?? {};
  return safeCheckId(sceneId) && safeCheckId(tokenId) && safeCheckId(itemId)
    ? { kind: 'token-item', sceneId, tokenId, itemId, referenceId }
    : undefined;
}

/**
 * Takes the DCs out of a text. In their place stands the number of the link, by which the host finds the
 * DC in its own copy (`hiddenCheckParams`).
 */
export function hideCheckDcs(
  content: string,
  mayRead: (visibility: string | undefined) => boolean,
): string {
  let index = -1;
  return content.replace(CHECK_TAG, (full, raw: string, label: string | undefined) => {
    index += 1;
    const { shown, ...params } = parseLinkParams(raw);
    if ((!params['dc'] && !shown) || isDcHidden(params) || mayRead(params['showdc'])) return full;
    const { value, ...rest } = params;
    return `@Check[${formatLinkParams({
      ...(value ? { type: value } : {}),
      ...rest,
      ...(params['dc'] ? { dc: `#${index}` } : {}),
    })}]${labelled(label)}`;
  });
}

/**
 * Whether a candidate check carries every distinguishing parameter of a legacy `#index` link:
 * type, adjustment, traits, basic, visibility and other settings. Missing optional fields in the
 * link are not invented, but two candidates that differ in them stay ambiguous.
 */
export function legacyCheckMatches(candidate: LinkParams, requested: LinkParams): boolean {
  const candidateType = candidate['type'] ?? candidate['value'] ?? '';
  const requestedType = requested['type'] ?? requested['value'] ?? '';
  if (candidateType !== requestedType) return false;
  for (const [key, value] of Object.entries(requested)) {
    if (
      key === 'dc' ||
      key === 'shown' ||
      key === 'type' ||
      key === 'value' ||
      key === JOURNAL_CHECK_REF_PARAM
    ) {
      continue;
    }
    if ((candidate[key] ?? '') !== (value ?? '')) return false;
  }
  return true;
}

/** What `hideCheckDcs` has hidden behind a link: the same link in the text of the host. */
export function hiddenCheckParams(
  content: string,
  params: LinkParams,
): Record<string, string> | null {
  const index = HIDDEN_DC.exec(params['dc'] ?? '')?.[1];
  if (!index) return null;
  const raw = [...content.matchAll(CHECK_TAG)][Number(index)]?.[1];
  if (!raw) return null;
  const links = splitCheckParams(parseLinkParams(raw)).filter((link) =>
    legacyCheckMatches(link, params),
  );
  if (links.length === 0) return null;
  // Two variants of the same tag that differ in a parameter absent from the link are ambiguous.
  const first = JSON.stringify(links[0]);
  return links.every((link) => JSON.stringify(link) === first) ? links[0]! : null;
}

interface PathLookup {
  readonly found: boolean;
  readonly value: unknown;
}

/** Value at a dotted path of nested data; `found` tells a real `undefined` from an absent path. */
function lookupPath(data: unknown, path: string): PathLookup {
  let value = data;
  for (const key of path.split('.')) {
    if (
      typeof value !== 'object' ||
      value === null ||
      !Object.prototype.hasOwnProperty.call(value, key)
    ) {
      return { found: false, value: undefined };
    }
    value = (value as Record<string, unknown>)[key];
  }
  return { found: true, value };
}

/**
 * Paths may contain hyphens (`flags.system.my-flag`, `...martial-firearms-crossbows.rank`), while
 * a hyphen is also subtraction (`@actor.level-1`). The same scanner is used for extraction and
 * substitution: the exact path in the data wins; without it a hyphenated suffix is arithmetic
 * only when the suffix is a number/die/function and the split is unambiguous.
 */
const FORMULA_PATH =
  /^[A-Za-z_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?(?:\.[A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?)*$/;
const FORMULA_REFERENCE =
  /@([A-Za-z_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?(?:\.[A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?)*)/g;
const ARITHMETIC_TAIL = /^-(?:\d+(?:\.\d+)?(?:d\d+)?)(?:-\d+(?:\.\d+)?(?:d\d+)?)*$/i;
const FUNCTION_TAIL = /^-[A-Za-z_][A-Za-z0-9_]*$/;

interface FormulaReference {
  readonly start: number;
  readonly end: number;
  readonly path: string;
  readonly suffix: string;
}

function isArithmeticTail(suffix: string, formula: string, end: number): boolean {
  if (ARITHMETIC_TAIL.test(suffix)) return true;
  // `@actor.level-floor(...)`: the parenthesised call starts right after the matched name.
  return FUNCTION_TAIL.test(suffix) && formula[end] === '(';
}

function chosenReference(
  formula: string,
  candidate: string,
  end: number,
  data: Readonly<Record<string, unknown>> | null,
): Pick<FormulaReference, 'path' | 'suffix'> {
  if (lookupPath(data, candidate).found) return { path: candidate, suffix: '' };
  const splits: { path: string; suffix: string; found: boolean }[] = [];
  for (let index = 1; index < candidate.length - 1; index += 1) {
    if (candidate[index] !== '-') continue;
    const path = candidate.slice(0, index);
    const suffix = candidate.slice(index);
    if (!FORMULA_PATH.test(path) || !isArithmeticTail(suffix, formula, end)) continue;
    splits.push({ path, suffix, found: lookupPath(data, path).found });
  }
  const existing = splits.filter((split) => split.found);
  const unambiguous =
    existing.length === 1
      ? existing[0]
      : existing.length === 0 && splits.length === 1
        ? splits[0]
        : undefined;
  return unambiguous
    ? { path: unambiguous.path, suffix: unambiguous.suffix }
    : { path: candidate, suffix: '' };
}

function formulaReferences(
  formula: string,
  data: Readonly<Record<string, unknown>> | null,
): FormulaReference[] {
  const references: FormulaReference[] = [];
  const pattern = new RegExp(FORMULA_REFERENCE.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(formula))) {
    const candidate = match[1]!;
    const end = match.index + match[0].length;
    const chosen = chosenReference(formula, candidate, end, data);
    references.push({ start: match.index, end, ...chosen });
  }
  return references;
}

/** The paths of `@…` in a formula, in the order they stand there. */
export const formulaVariables = (
  formula: string,
  data: Readonly<Record<string, unknown>> | null = null,
): string[] => {
  const names: string[] = [];
  for (const reference of formulaReferences(formula, data)) {
    const name = `@${reference.path}`;
    if (!names.includes(name)) names.push(name);
  }
  return names;
};

/**
 * The formula with its `@…` replaced by what the data really has. Unlike `fillFormulaData`, a path
 * that is absent, `null`, an empty string or of another kind is never invented as `0`: the result
 * names every missing path instead, and never returns a partially substituted formula.
 */
export type FormulaDataResolution =
  | { readonly status: 'resolved'; readonly formula: string }
  | { readonly status: 'missing-context'; readonly missing: readonly string[] };

function resolvedValue(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 0 ? `(${value})` : String(value);
  }
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function resolveFormulaData(
  formula: string,
  data: Readonly<Record<string, unknown>> | null,
): FormulaDataResolution {
  const missing: string[] = [];
  let resolved = '';
  let cursor = 0;
  for (const reference of formulaReferences(formula, data)) {
    resolved += formula.slice(cursor, reference.start);
    const { value } = lookupPath(data, reference.path);
    const replacement = resolvedValue(value);
    if (replacement !== null) {
      resolved += replacement + reference.suffix;
    } else {
      const name = `@${reference.path}`;
      if (!missing.includes(name)) missing.push(name);
      resolved += formula.slice(reference.start, reference.end);
    }
    cursor = reference.end;
  }
  resolved += formula.slice(cursor);
  return missing.length > 0
    ? { status: 'missing-context', missing }
    : { status: 'resolved', formula: resolved };
}

/** `1d20 + @abilities.str.mod` with the numbers of the creature; a path nobody knows is worth 0. */
export const fillFormulaData = (
  formula: string,
  data: Readonly<Record<string, unknown>> | null,
): string => {
  let filled = '';
  let cursor = 0;
  for (const reference of formulaReferences(formula, data)) {
    filled += formula.slice(cursor, reference.start);
    const replacement = resolvedValue(lookupPath(data, reference.path).value);
    filled += (replacement ?? '0') + reference.suffix;
    cursor = reference.end;
  }
  filled += formula.slice(cursor);
  return filled;
};
