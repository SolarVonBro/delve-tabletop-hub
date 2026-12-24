/**
 * Links in texts: `@Check[will|dc:20]`, `@Damage[2d6[fire]]`, `[[/r 1d4 #rounds]]{1d4 rounds}`. The game
 * system knows what they mean; here they are only found, read and written.
 */

export type LinkParams = Readonly<Record<string, string>>;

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
}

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
  const { value, type = value ?? '', adjustment = '', ...rest } = params;
  const types = type
    .split(',')
    .map((slug) => slug.trim())
    .filter(Boolean);
  if (types.length < 2) return [{ ...rest, type: types[0] ?? '', ...(adjustment ? { adjustment } : {}) }];
  const adjustments = adjustment.split(',').map((text) => text.trim());
  return types.map((slug, i) => ({
    ...rest,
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
  damage?(raw: string, label: string | undefined): { readonly label: string; readonly name?: string } | null;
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
      const name = next.name && !/\|\s*name:/i.test(raw) ? `|${formatLinkParams({ name: next.name })}` : '';
      return `@Damage[${raw}${name}]${labelled(next.label.replace(/[{}]/g, ''))}`;
    });
  }
  if (roll) {
    text = text.replace(INLINE_ROLL_TAG, (full, command: string | undefined, body: string, label: string | undefined) => {
      const { formula, flavor } = splitFlavor(body);
      const next = roll(formula);
      return next === null
        ? full
        : `[[${command ?? ''}${next}${flavor ? ` #${flavor}` : ''}]]${labelled(label)}`;
    });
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

/** The reader does not know the DC of the link: only the host can say it. */
export const isDcHidden = (params: LinkParams): boolean => HIDDEN_DC.test(params['dc'] ?? '');

/**
 * Takes the DCs out of a text. In their place stands the number of the link, by which the host finds the
 * DC in its own copy (`hiddenCheckParams`).
 */
export function hideCheckDcs(content: string, mayRead: (visibility: string | undefined) => boolean): string {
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

/** What `hideCheckDcs` has hidden behind a link: the same link in the text of the host. */
export function hiddenCheckParams(content: string, params: LinkParams): Record<string, string> | null {
  const index = HIDDEN_DC.exec(params['dc'] ?? '')?.[1];
  if (!index) return null;
  const raw = [...content.matchAll(CHECK_TAG)][Number(index)]?.[1];
  if (!raw) return null;
  const links = splitCheckParams(parseLinkParams(raw));
  return links.find((link) => link['type'] === params['type']) ?? null;
}

/** Value at a dotted path of nested data. */
function valueAt(data: unknown, path: string): unknown {
  let value = data;
  for (const key of path.split('.')) {
    if (typeof value !== 'object' || value === null || !Object.prototype.hasOwnProperty.call(value, key)) {
      return undefined;
    }
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/** `1d20 + @abilities.str.mod` with the numbers of the creature; a path nobody knows is worth 0. */
export const fillFormulaData = (formula: string, data: Readonly<Record<string, unknown>> | null): string =>
  formula.replace(/@([a-z_][\w-]*(?:\.[\w-]+)*)/gi, (_full, path: string) => {
    const value = valueAt(data, path);
    if (typeof value === 'number' && Number.isFinite(value)) return value < 0 ? `(${value})` : String(value);
    return typeof value === 'string' && value ? value : '0';
  });
