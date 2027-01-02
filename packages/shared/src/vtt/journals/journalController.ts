import {
  filterDocumentForUser,
  isGamemaster,
  stripSecretHtml,
  type AclUser,
  type VisibilityViewer,
} from '../../acl/index.js';
import {
  createDocument,
  type ItemDocument,
  type JournalEntryDocument,
  type JournalPageDocument,
} from '../../documents/index.js';
import { cloneDefault } from '../../schema/index.js';
import {
  CHECK_TAG,
  DAMAGE_TAG,
  INLINE_ROLL_TAG,
  formatLinkParams,
  documentCheckSourceOf,
  isDcHidden,
  parseLinkParams,
  checkGroup,
  splitCheckParams,
  splitFlavor,
  type DocumentCheckOrigin,
  type DocumentCheckSource,
  type LinkParams,
} from '../links/index.js';

export interface JournalTocItem {
  pageId: string;
  name: string;
  type: JournalPageDocument['type'];
  level: number;
  showTitle: boolean;
}

export interface EnrichedTokenMatch {
  kind: 'inlineRoll' | 'action' | 'uuid' | 'check' | 'damage' | 'template' | 'localize' | 'mention';
  raw: string;
  label: string;
  payload: Record<string, string>;
}

export interface ParsedCheckEnricher {
  type: string;
  dc: number | null;
  basic: boolean;
  traits: string[];
  label: string;
  raw: string;
  /** Every parameter of the link by its lower-case name. */
  params: Record<string, string>;
  /** The reader does not know the DC. */
  dcHidden?: boolean;
  /** The host-side document/journal check this link points to. */
  checkSource?: DocumentCheckSource;
}

export interface ParsedDamageEnricher {
  formula: string;
  damageType: string | null;
  options: string[];
  label: string;
  raw: string;
  /** Every parameter of the link by its lower-case name; the formula as it is written is `value`. */
  params: Record<string, string>;
}

/** `[[/gmr 1d4 #rounds]]{1d4 rounds}` */
export interface ParsedInlineRoll {
  readonly formula: string;
  readonly mode: string;
  readonly flavor: string;
}

export interface ParsedTemplateEnricher {
  /** Normalized MeasuredTemplate type: `circle` (burst/emanation), `cone`, `ray` (line), `rect`. */
  templateType: 'circle' | 'cone' | 'ray' | 'rect';
  /** Raw PF2e shape keyword (`burst`, `emanation`, `cone`, `line`, `rect`). */
  pf2eKind: string;
  distance: number;
  width: number;
  angle: number;
  label: string;
  raw: string;
}

export interface EnrichHtmlResult {
  html: string;
  tokens: EnrichedTokenMatch[];
}

export interface JournalShowEvent {
  entryId: string;
  pageId: string | null;
  entryName: string;
  pageName: string;
  targetUserIds: 'all' | string[];
  shownByUserId: string;
  timestamp: number;
}

/** Result of a roll that was made when the text was posted; the number is its place in `inlineRolls`. */
const ROLLED_TAG = /\[\[#(\d+)\]\](?:\{([^}]*)\})?/g;
const ACTION_TAG = /\[\[\/act\s+([a-z0-9-]+)([^\]]*)\]\](?:\{([^}]+)\})?/gi;
const UUID_TAG = /@UUID\[([^\]]+)\](?:\{([^}]+)\})?/g;
const TEMPLATE_TAG = /@Template\[((?:[^[\]]|\[[^\]]*\])+)\](?:\{([^}]+)\})?/g;
const LOCALIZE_TAG = /@Localize\[([^\]]+)\]/g;
const DELVE_MENTION_TAG = /(^|[\s(>])@([\p{L}\p{N}_-]{2,40})/gu;

/** Removes every serialized hint of a hidden DC (real value or link index). */
function withoutHiddenCheckDc(params: LinkParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === 'dc' || key === 'shown') continue;
    out[key] = value;
  }
  return out;
}

/** Also hides `@` and `[`: what is written once must not be taken for another link. */
function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/@/g, '&#64;')
    .replace(/\[/g, '&#91;');
}

/** Parses `@Check[type:athletics|dc:20|traits:attack,manipulate|basic:true]` parameters. */
export function parseCheckEnricher(
  rawParams: string,
  label?: string,
  origin?: DocumentCheckOrigin,
): ParsedCheckEnricher {
  const params = parseLinkParams(rawParams);
  const type = (params['type'] ?? params['value'] ?? 'check').trim().toLowerCase();
  const dcRaw = params['dc'] ? Number(params['dc']) : NaN;
  const dc = Number.isFinite(dcRaw) ? dcRaw : null;
  const basic = params['basic'] === 'true' || params['basic'] === '1';
  const traits = (params['traits'] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const defaultLabel = `${basic ? 'Basic ' : ''}${type}${dc !== null ? ` DC ${dc}` : ''}`;
  const dcHidden = isDcHidden(params);
  const checkSource = documentCheckSourceOf(params, origin);
  return {
    type,
    dc,
    basic,
    traits,
    label: (label ?? defaultLabel).trim(),
    raw: rawParams,
    params,
    ...(dcHidden ? { dcHidden: true } : {}),
    ...(checkSource ? { checkSource } : {}),
  };
}

/**
 * Parses `@Damage[(2d6+4)[fire]|options:area-damage]` or `@Damage[4d6[slashing]]`.
 * Strips PF2e `[type]` bracket syntax from the rollable dice formula while preserving `damageType`.
 */
export function parseDamageEnricher(rawExpr: string, label?: string): ParsedDamageEnricher {
  const [exprPart = '', ...rest] = rawExpr.split('|');
  const cleanExpr = exprPart.trim();
  const params: Record<string, string> = {
    ...parseLinkParams(`|${rest.join('|')}`),
    value: cleanExpr,
  };

  // Extract first bracketed damage type (e.g. `4d6[fire]`, `(2d6+4)[piercing,cold]`)
  const typeMatch = cleanExpr.match(/\[([a-zA-Z0-9,\s_-]+)\]/);
  const damageType = typeMatch?.[1]?.split(',')[0]?.trim().toLowerCase() ?? null;
  const rollFormula = cleanExpr
    .replace(/\[[^\]]+\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const options = (params['options'] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    params,
    formula: rollFormula || '1d6',
    damageType,
    options,
    label: (label ?? (damageType ? `${rollFormula} ${damageType}` : rollFormula)).trim(),
    raw: rawExpr,
  };
}

/**
 * Parses `@Template[type:cone|distance:15]` or `@Template[burst|distance:20]` into canvas template specs.
 */
export function parseTemplateEnricher(rawParams: string, label?: string): ParsedTemplateEnricher {
  const params = parseLinkParams(rawParams);
  const kind = (params['type'] ?? params['value'] ?? 'burst').trim().toLowerCase();
  const distRaw = Number(params['distance'] ?? '15');
  const distance = Number.isFinite(distRaw) && distRaw > 0 ? distRaw : 15;
  const widthRaw = Number(params['width'] ?? '5');
  const width = Number.isFinite(widthRaw) && widthRaw > 0 ? widthRaw : 5;

  const templateType: 'circle' | 'cone' | 'ray' | 'rect' =
    kind === 'cone'
      ? 'cone'
      : kind === 'line' || kind === 'ray'
        ? 'ray'
        : kind === 'rect' || kind === 'square' || kind === 'cube'
          ? 'rect'
          : 'circle';
  const angle = 90;

  return {
    templateType,
    pf2eKind: kind,
    distance,
    width,
    angle,
    label: (label ?? `${distance} ft ${kind}`).trim(),
    raw: rawParams,
  };
}

/**
 * Lightweight XSS sanitizer for untrusted HTML rendered inside sheets, chat cards, journals, and compendiums.
 */
export function sanitizeEnrichedHtml(raw: string): string {
  return raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\b(href|src)\s*=\s*(['"])\s*javascript:[^'"]*\2/gi, '$1=$2#$2');
}

export interface EnrichedCheck {
  readonly label: string;
  readonly icon?: string;
  /** The reader must not learn the DC. */
  readonly dcHidden?: boolean;
  /** What the link says once the creature and the item of the text are taken into account. */
  readonly params?: LinkParams;
  /** Words only: somebody else rolls it. */
  readonly plain?: boolean;
  /** What a repost is called, and who reads that name. */
  readonly name?: string;
}

export interface EnrichedDamage {
  readonly label: string;
  readonly icon?: string;
  readonly title?: string;
  /** The creature has changed the damage. */
  readonly altered?: boolean;
  /** What a creature gets when the link is dropped on it. */
  readonly dragItem?: Pick<ItemDocument, 'id' | 'name'>;
}

/** A place for an icon: the component that shows the text puts it there. */
const iconSlot = (icon: string | undefined): string =>
  icon ? `<i class="delve-link-icon" data-icon="${escapeAttr(icon)}"></i>` : '';

/** A link with the button that posts it to the chat. */
function withRepost(
  button: string,
  post: { readonly text: string; readonly name: string; readonly hidden: boolean },
  title: string | undefined,
): string {
  if (!title) return button;
  return (
    `<span class="delve-link">${button}<button type="button" class="delve-repost" data-text="${escapeAttr(post.text)}" ` +
    `data-name="${escapeAttr(post.name)}"${post.hidden ? ' data-hidden="true"' : ''} title="${escapeAttr(title)}" ` +
    `aria-label="${escapeAttr(title)}">${iconSlot('message-square')}</button></span>`
  );
}

/**
 * Enriches TipTap / PF2e / Delve HTML with interactive Foundry-parity tokens:
 * - Inline rolls `[[/r 2d6+4]]` / `[[/br 1d20+5]]`
 * - `[[/act grapple dc=20]]{Label}` buttons that use an action of the game system
 * - `@UUID[Collection.id]{Label}` clickable + draggable links
 * - `@Check[type:perception|dc:20|basic:true]{Label}` interactive check buttons
 * - `@Damage[(2d6+4)[fire]]{Label}` clickable damage roll buttons
 * - `@Template[type:cone|distance:15]{Label}` 1-click interactive canvas template placement buttons
 * - `@Localize[key]` i18n key expansion
 * - `@Упоминание` Delve wiki mentions
 *
 * Automatically strips GM secret blocks for non-GM viewers via `stripSecretHtml` and sanitizes XSS.
 */
export function enrichJournalHtml(
  rawHtml: string,
  options?: {
    viewer?: AclUser;
    isGm?: boolean;
    /** The viewer owns the source document: `data-visibility="owner"` blocks stay visible. */
    viewerIsOwner?: boolean;
    /** The viewer's own text: fallback DC visibility follows `pf2eCheckLink`. */
    knowsDc?: boolean;
    /** Read-only preview: hidden DCs are removed from every serialized parameter. */
    passive?: boolean;
    localize?: (key: string) => string;
    damageTypeLabel?: (slug: string) => string;
    /** What the game system makes of `@Check[…]`: its name, with the DC when the reader may know it. */
    checkLink?: (params: LinkParams, label: string | undefined) => EnrichedCheck | null;
    /** The same of `@Damage[…]`: the formula of the creature whose text it is. */
    damageLink?: (params: LinkParams, label: string | undefined) => EnrichedDamage | null;
    /** The same of `@Template[…]`; the distance may be a formula. */
    areaLink?: (params: LinkParams) => { label: string; icon?: string; distance: number } | null;
    /** Formula of `[[/r …]]` with the numbers of the creature. */
    fillFormula?: (formula: string) => string;
    /** Tooltip of the button that posts a link to the chat; without it there are no such buttons. */
    repostLabel?: string;
    /** Rolls the text refers to with `[[#0]]`. */
    inlineRolls?: readonly Readonly<Record<string, unknown>>[];
    /** Name and details of `[[/act <slug> …]]`; the game system knows its actions. */
    actionLink?: (
      slug: string,
      params: Readonly<Record<string, string>>,
      isGm: boolean,
    ) => {
      label: string;
      details?: string;
      glyph?: string;
      traits?: readonly string[];
    } | null;
  },
): EnrichHtmlResult {
  const isGm = options?.isGm ?? (options?.viewer ? isGamemaster(options.viewer) : false);
  const viewer: VisibilityViewer = {
    isGm,
    viewerIsOwner: options?.viewerIsOwner === true,
  };
  const fallbackCheckVisible = (params: LinkParams): boolean => {
    const visibility = (params['showdc'] ?? '').trim().toLowerCase();
    if (visibility === 'all') return true;
    if (!params['showdc'] && options?.knowsDc === true) return true;
    if (visibility !== 'none' && isGm) return true;
    if (visibility === 'owner' && viewer.viewerIsOwner === true) return true;
    return false;
  };
  let html = sanitizeEnrichedHtml(stripSecretHtml(rawHtml, viewer));
  const tokens: EnrichedTokenMatch[] = [];

  html = html.replace(LOCALIZE_TAG, (full, key: string) => {
    const cleanKey = key.trim();
    const resolved = options?.localize?.(cleanKey) ?? cleanKey.split('.').pop() ?? cleanKey;
    tokens.push({ kind: 'localize', raw: full, label: resolved, payload: { key: cleanKey } });
    return escapeAttr(resolved);
  });

  html = html.replace(ACTION_TAG, (full, rawSlug: string, rawParams: string, label?: string) => {
    const slug = rawSlug.toLowerCase();
    const params: Record<string, string> = {};
    for (const part of rawParams.trim().split(/\s+/)) {
      const [key, value] = part.split('=');
      if (key && value) params[key.toLowerCase()] = value;
    }
    const link = options?.actionLink?.(slug, params, isGm);
    const words = slug.replace(/-/g, ' ');
    const name = (label ?? link?.label ?? words.charAt(0).toUpperCase() + words.slice(1)).trim();
    const display = link?.details ? `${name} (${link.details})` : name;
    tokens.push({ kind: 'action', raw: full, label: display, payload: { ...params, slug } });
    const query = new URLSearchParams(params).toString();
    return withRepost(
      `<button type="button" class="delve-action-btn" data-action="${escapeAttr(slug)}" ` +
        `data-params="${escapeAttr(query)}" title="${escapeAttr((link?.traits ?? []).join(', '))}">` +
        (link?.glyph
          ? `<span class="delve-action-glyph">${escapeAttr(/^\d$/.test(link.glyph) ? `${link.glyph}A` : link.glyph)}</span>`
          : '') +
        `${escapeAttr(display)}</button>`,
      { text: full, name: '', hidden: false },
      options?.repostLabel,
    );
  });

  if (options?.inlineRolls) {
    const rolls = options.inlineRolls;
    html = html.replace(ROLLED_TAG, (_full, index: string, label: string | undefined) => {
      const roll = rolls[Number(index)];
      const total = roll ? String(roll['total'] ?? '') : '?';
      const how = roll
        ? `${String(roll['formula'] ?? '')}: ${String(roll['breakdown'] ?? '')}`
        : '';
      return (
        `<span class="delve-rolled" title="${escapeAttr(how)}">` +
        `${label ? `${escapeAttr(label.trim())}: ` : ''}<strong>${escapeAttr(total)}</strong></span>`
      );
    });
  }

  html = html.replace(
    INLINE_ROLL_TAG,
    (full, prefix: string | undefined, body: string, label: string | undefined) => {
      const { formula: written, flavor } = splitFlavor(body);
      const formula = options?.fillFormula?.(written) ?? written;
      const mode = (prefix ?? '/r').trim();
      const display = label?.trim() || formula;
      tokens.push({ kind: 'inlineRoll', raw: full, label: display, payload: { formula, mode } });
      return (
        `<button type="button" class="delve-inline-roll" data-formula="${escapeAttr(formula)}" ` +
        `data-mode="${escapeAttr(mode)}"${flavor ? ` data-flavor="${escapeAttr(flavor)}"` : ''} ` +
        `title="${escapeAttr([formula, flavor].filter(Boolean).join(' - '))}">` +
        `${escapeAttr(display)}</button>`
      );
    },
  );

  html = html.replace(UUID_TAG, (full, uuid: string, label: string | undefined) => {
    const cleanUuid = uuid.trim();
    const display = (label ?? cleanUuid.split('.').pop() ?? cleanUuid).trim();
    tokens.push({ kind: 'uuid', raw: full, label: display, payload: { uuid: cleanUuid } });
    return `<a class="delve-uuid-link" draggable="true" data-uuid="${escapeAttr(cleanUuid)}" data-label="${escapeAttr(display)}">${escapeAttr(display)}</a>`;
  });

  // A condition value written after the link (`{Frightened} 2`) belongs to its label: a drop and
  // a click need the whole `Frightened 2`, not `Frightened` alone.
  html = html.replace(
    /(<a class="delve-uuid-link"[^>]*data-uuid="[^"]*(?:conditionitems|conditions)[^"]*"[^>]*data-label=")([^"]*)("[^>]*>)([^<]*)(<\/a>)(\s+)(\d+)\b/g,
    (
      full,
      open: string,
      label: string,
      rest: string,
      text: string,
      close: string,
      _space,
      value,
    ) => {
      if (/\d\s*$/.test(label)) return full;
      return `${open}${label} ${value}${rest}${text} ${value}${close}`;
    },
  );

  html = html.replace(CHECK_TAG, (full, allParams: string, label: string | undefined) => {
    const links = splitCheckParams(parseLinkParams(allParams)).map((params) => {
      const link = options?.checkLink?.(params, label);
      const known = link?.params ?? params;
      const hidden = link
        ? link.dcHidden === true || isDcHidden(known)
        : isDcHidden(params) || !fallbackCheckVisible(params);
      // A passive preview has no resolver, so a hidden DC must not leave the serialized parameters.
      // Active texts keep their existing playable parameters (chat uses host `#index` + hiddenCheckParams).
      const serialized = hidden && options?.passive === true ? withoutHiddenCheckDc(known) : known;
      const dc = !hidden && known['dc'] ? ` КС ${known['dc']}` : '';
      const display = (
        label ??
        link?.label ??
        `${params['basic'] === 'true' ? 'Баз. ' : ''}${params['type']}${dc}`
      ).trim();
      tokens.push({ kind: 'check', raw: full, label: display, payload: { ...serialized } });
      const raw = formatLinkParams(serialized);
      return { link, raw, hidden, display, text: `@Check[${raw}]${label ? `{${label}}` : ''}` };
    });
    const buttons = links.map(({ link, raw, hidden, display, text }) =>
      link?.plain
        ? escapeAttr(display)
        : withRepost(
            `<button type="button" class="delve-check-btn" data-check="${escapeAttr(raw)}"` +
              `${hidden ? ' data-dc-hidden="true"' : ''} data-label="${escapeAttr(display)}">` +
              `${iconSlot(link?.icon)}${escapeAttr(display)}</button>`,
            {
              text,
              name: link?.name ?? '',
              hidden: hidden || (link?.params?.['showdc'] ?? 'all') !== 'all',
            },
            options?.repostLabel,
          ),
    );
    return buttons.length > 1 ? checkGroup(buttons) : (buttons[0] ?? '');
  });

  html = html.replace(DAMAGE_TAG, (full, expr: string, label: string | undefined) => {
    const parsed = parseDamageEnricher(expr, label);
    const link = options?.damageLink?.(parsed.params, label);
    const type = parsed.damageType && options?.damageTypeLabel?.(parsed.damageType).toLowerCase();
    const display = (
      link?.label ??
      label ??
      (type ? `${parsed.formula} ${type}` : parsed.label)
    ).trim();
    tokens.push({
      kind: 'damage',
      raw: full,
      label: display,
      payload: {
        formula: parsed.formula,
        ...(parsed.damageType ? { damageType: parsed.damageType } : {}),
      },
    });
    return (
      `<button type="button" class="delve-damage-btn${link?.altered ? ' altered' : ''}" ` +
      `data-damage="${escapeAttr(expr.trim())}" data-label="${escapeAttr(display)}"` +
      `${link?.dragItem ? ' draggable="true"' : ''}` +
      `${link?.title ? ` title="${escapeAttr(link.title)}"` : ''}>` +
      `${iconSlot(link?.icon)}${escapeAttr(display)}</button>`
    );
  });

  html = html.replace(TEMPLATE_TAG, (full, rawParams: string, label: string | undefined) => {
    const params = parseLinkParams(rawParams);
    const link = options?.areaLink?.({ ...params, type: params['type'] ?? params['value'] ?? '' });
    const raw = link
      ? rawParams.replace(/distance:[^|]*/i, `distance:${link.distance}`)
      : rawParams;
    const parsed = parseTemplateEnricher(raw, label);
    const display = (label ?? link?.label ?? parsed.label).trim();
    tokens.push({
      kind: 'template',
      raw: full,
      label: display,
      payload: {
        type: parsed.templateType,
        kind: parsed.pf2eKind,
        distance: String(parsed.distance),
        width: String(parsed.width),
      },
    });
    return `<button type="button" class="delve-template-btn" data-template="${escapeAttr(raw)}" data-label="${escapeAttr(display)}">${iconSlot(link?.icon)}${escapeAttr(display)}</button>`;
  });

  html = html.replace(/@Glyph\[([^\]]+)\]/gi, (_full, raw: string) => {
    const k = raw.trim().toLowerCase();
    const label =
      k === '1' || k === 'action' || k === 'one'
        ? '1A'
        : k === '2' || k === 'two'
          ? '2A'
          : k === '3' || k === 'three'
            ? '3A'
            : k === 'reaction' || k === 'r'
              ? 'R'
              : k === 'free' || k === 'f'
                ? 'F'
                : raw.trim();
    return `<span class="delve-action-glyph" data-glyph="${escapeAttr(k)}">${escapeAttr(label)}</span>`;
  });

  html = html.replace(
    /@Trait\[([^\]]+)\](?:\{([^}]+)\})?/gi,
    (_full, slug: string, label: string | undefined) => {
      const display = (label ?? slug).trim();
      return `<span class="delve-inline-trait" data-trait="${escapeAttr(slug.trim().toLowerCase())}">${escapeAttr(display)}</span>`;
    },
  );

  html = html.replace(
    /@Ref(?:\[([^\]]*)\])?\{([^}]+)\}/gi,
    (_full, refTarget: string | undefined, label: string) => {
      const cleanRef = (refTarget ?? '').trim();
      const cleanLabel = label.trim();
      if (cleanRef) {
        return `<span class="delve-inline-ref" draggable="true" data-ref="${escapeAttr(cleanRef)}" data-label="${escapeAttr(cleanLabel)}">${escapeAttr(cleanLabel)}</span>`;
      }
      return `<span class="delve-inline-ref">${escapeAttr(cleanLabel)}</span>`;
    },
  );

  html = html.replace(DELVE_MENTION_TAG, (full, lead: string, name: string) => {
    if (
      name === 'UUID' ||
      name === 'Check' ||
      name === 'Damage' ||
      name === 'Template' ||
      name === 'Localize' ||
      name === 'Glyph' ||
      name === 'Trait' ||
      name === 'Ref'
    ) {
      return full;
    }
    tokens.push({ kind: 'mention', raw: `@${name}`, label: `@${name}`, payload: { name } });
    return `${lead}<span class="delve-mention" data-mention="${escapeAttr(name)}">@${escapeAttr(name)}</span>`;
  });

  return { html, tokens };
}

export function buildJournalToc(entry: JournalEntryDocument): JournalTocItem[] {
  return [...entry.pages]
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ru'))
    .map((p) => ({
      pageId: p.id,
      name: p.name,
      type: p.type,
      level: p.title.level,
      showTitle: p.title.show,
    }));
}

/**
 * Multi-Page Journal controller (TipTap HTML, images, PDF, video, TOC, secret isolation, «Показать игрокам»).
 */
export class JournalController {
  private readonly entries = new Map<string, JournalEntryDocument>();
  private readonly showListeners = new Set<(ev: JournalShowEvent) => void>();

  onShowToPlayers(handler: (ev: JournalShowEvent) => void): () => void {
    this.showListeners.add(handler);
    return () => this.showListeners.delete(handler);
  }

  loadEntry(doc: JournalEntryDocument): void {
    this.entries.set(doc.id, cloneDefault(doc));
  }

  /** Replaces every loaded entry: what a player receives from the host after ACL filtering. */
  replaceEntries(docs: readonly JournalEntryDocument[]): void {
    this.entries.clear();
    for (const doc of docs) this.entries.set(doc.id, cloneDefault(doc));
  }

  createEntry(input: {
    id?: string;
    name: string;
    folder?: string | null;
    img?: string | null;
    pages?: JournalPageDocument[];
    ownership?: JournalEntryDocument['ownership'];
  }): JournalEntryDocument {
    const entry = createDocument(
      'JournalEntry',
      {
        name: input.name,
        folder: input.folder ?? null,
        img: input.img ?? null,
        pages: input.pages ?? [
          createDocument('JournalPage', {
            type: 'text',
            name: 'Основная страница',
            content: '',
          }),
        ],
        ...(input.ownership ? { ownership: input.ownership } : {}),
      },
      input.id ? { id: input.id } : undefined,
    );
    this.entries.set(entry.id, entry);
    return cloneDefault(entry);
  }

  deleteEntry(entryId: string): boolean {
    return this.entries.delete(entryId);
  }

  updateEntry(
    entryId: string,
    patch: Partial<Pick<JournalEntryDocument, 'name' | 'folder' | 'img' | 'ownership' | 'sort'>>,
  ): JournalEntryDocument | null {
    const entry = this.entries.get(entryId);
    if (!entry) return null;
    if (patch.name !== undefined) entry.name = patch.name;
    if (patch.folder !== undefined) entry.folder = patch.folder;
    if (patch.img !== undefined) entry.img = patch.img;
    if (patch.ownership !== undefined) entry.ownership = cloneDefault(patch.ownership);
    if (patch.sort !== undefined) entry.sort = patch.sort;
    entry.updatedAt = Date.now();
    return cloneDefault(entry);
  }

  getEntry(entryId: string, viewer?: AclUser): JournalEntryDocument | null {
    const doc = this.entries.get(entryId);
    if (!doc) return null;
    return viewer ? filterDocumentForUser('JournalEntry', doc, viewer) : cloneDefault(doc);
  }

  listEntries(viewer?: AclUser): JournalEntryDocument[] {
    const out: JournalEntryDocument[] = [];
    for (const doc of this.entries.values()) {
      const visible = viewer
        ? filterDocumentForUser('JournalEntry', doc, viewer)
        : cloneDefault(doc);
      if (visible) out.push(visible);
    }
    return out.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ru'));
  }

  addPage(
    entryId: string,
    pageInput:
      | { type: 'text'; name: string; content?: string; secretHtml?: string; level?: number }
      | { type: 'image'; name: string; src: string; caption?: string; level?: number }
      | { type: 'pdf'; name: string; src: string; pageNumber?: number; level?: number }
      | { type: 'video'; name: string; src: string; loop?: boolean; level?: number },
  ): JournalPageDocument {
    const entry = this.entries.get(entryId);
    if (!entry) throw new Error(`JournalEntry ${entryId} not found`);
    const sort = entry.pages.length * 10;
    const title = { show: true, level: pageInput.level ?? 1 };

    let page: JournalPageDocument;
    if (pageInput.type === 'text') {
      page = createDocument('JournalPage', {
        type: 'text',
        name: pageInput.name,
        content: pageInput.content ?? '',
        secretHtml: pageInput.secretHtml ?? '',
        sort,
        title,
      });
    } else if (pageInput.type === 'image') {
      page = createDocument('JournalPage', {
        type: 'image',
        name: pageInput.name,
        src: pageInput.src,
        caption: pageInput.caption ?? '',
        sort,
        title,
      });
    } else if (pageInput.type === 'pdf') {
      page = createDocument('JournalPage', {
        type: 'pdf',
        name: pageInput.name,
        src: pageInput.src,
        pageNumber: pageInput.pageNumber ?? 1,
        sort,
        title,
      });
    } else {
      page = createDocument('JournalPage', {
        type: 'video',
        name: pageInput.name,
        src: pageInput.src,
        loop: pageInput.loop ?? false,
        sort,
        title,
      });
    }

    entry.pages.push(page);
    entry.updatedAt = Date.now();
    return cloneDefault(page);
  }

  updateTextPage(
    entryId: string,
    pageId: string,
    patch: { name?: string; content?: string; secretHtml?: string; level?: number },
  ): JournalPageDocument {
    const entry = this.entries.get(entryId);
    if (!entry) throw new Error(`JournalEntry ${entryId} not found`);
    const page = entry.pages.find((p) => p.id === pageId);
    if (!page || page.type !== 'text') {
      throw new Error(`Text page ${pageId} not found in journal ${entryId}`);
    }
    if (patch.name !== undefined) page.name = patch.name;
    if (patch.content !== undefined) page.content = patch.content;
    if (patch.secretHtml !== undefined) page.secretHtml = patch.secretHtml;
    if (patch.level !== undefined) {
      page.title = { ...page.title, level: Math.max(1, Math.min(4, patch.level)) };
    }
    entry.updatedAt = Date.now();
    return cloneDefault(page);
  }

  updateMediaPage(
    entryId: string,
    pageId: string,
    patch: {
      name?: string;
      src?: string;
      caption?: string;
      pageNumber?: number;
      loop?: boolean;
      level?: number;
    },
  ): JournalPageDocument {
    const entry = this.entries.get(entryId);
    if (!entry) throw new Error(`JournalEntry ${entryId} not found`);
    const page = entry.pages.find((p) => p.id === pageId);
    if (!page || page.type === 'text') {
      throw new Error(`Media page ${pageId} not found in journal ${entryId}`);
    }
    if (patch.name !== undefined) page.name = patch.name;
    if (patch.src !== undefined) page.src = patch.src;
    if (patch.level !== undefined) {
      page.title = { ...page.title, level: Math.max(1, Math.min(4, patch.level)) };
    }
    if (page.type === 'image' && patch.caption !== undefined) page.caption = patch.caption;
    if (page.type === 'pdf' && patch.pageNumber !== undefined) page.pageNumber = patch.pageNumber;
    if (page.type === 'video' && patch.loop !== undefined) page.loop = patch.loop;
    entry.updatedAt = Date.now();
    return cloneDefault(page);
  }

  removePage(entryId: string, pageId: string): boolean {
    const entry = this.entries.get(entryId);
    if (!entry) return false;
    const before = entry.pages.length;
    entry.pages = entry.pages.filter((p) => p.id !== pageId);
    if (entry.pages.length !== before) {
      entry.updatedAt = Date.now();
      return true;
    }
    return false;
  }

  reorderPage(entryId: string, pageId: string, toIndex: number): JournalTocItem[] {
    const entry = this.entries.get(entryId);
    if (!entry) throw new Error(`JournalEntry ${entryId} not found`);
    entry.pages.sort((a, b) => a.sort - b.sort);
    const fromIdx = entry.pages.findIndex((p) => p.id === pageId);
    if (fromIdx < 0) throw new Error(`Page ${pageId} not found`);
    const clamped = Math.max(0, Math.min(entry.pages.length - 1, toIndex));
    const [moved] = entry.pages.splice(fromIdx, 1);
    entry.pages.splice(clamped, 0, moved!);
    entry.pages.forEach((p, idx) => {
      p.sort = idx * 10;
    });
    entry.updatedAt = Date.now();
    return buildJournalToc(entry);
  }

  showToPlayers(
    entryId: string,
    options: { pageId?: string | null; targetUserIds?: 'all' | string[]; shownByUserId: string },
  ): JournalShowEvent {
    const entry = this.entries.get(entryId);
    if (!entry) throw new Error(`JournalEntry ${entryId} not found`);
    const page =
      options.pageId != null
        ? (entry.pages.find((p) => p.id === options.pageId) ?? entry.pages[0] ?? null)
        : (entry.pages[0] ?? null);

    const ev: JournalShowEvent = {
      entryId: entry.id,
      pageId: page?.id ?? null,
      entryName: entry.name,
      pageName: page?.name ?? entry.name,
      targetUserIds: options.targetUserIds ?? 'all',
      shownByUserId: options.shownByUserId,
      timestamp: Date.now(),
    };
    for (const cb of this.showListeners) cb(ev);
    return ev;
  }
}
