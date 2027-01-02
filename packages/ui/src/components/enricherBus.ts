import { getCurrentScope, inject, onScopeDispose, provide, type InjectionKey } from 'vue';
import type {
  ActorDocument,
  EnrichedCheck,
  EnrichedDamage,
  ItemDocument,
  LinkParams,
  ParsedCheckEnricher,
  ParsedDamageEnricher,
  ParsedInlineRoll,
  ParsedTemplateEnricher,
  TokenDocument,
} from '@delve/shared';

/** A prepared document context of a text (the same shape as `TextSource` of the SDK). */
export interface EnricherSource {
  readonly actor: ActorDocument | null;
  readonly token?: TokenDocument | null;
  readonly item: ItemDocument | null;
  readonly rank?: number;
  readonly hasPlayerOwner?: boolean;
  readonly actorIncomplete?: boolean;
  readonly itemIncomplete?: boolean;
}

/** Whose text it is, in the words of the screen: a sheet, an item, a message. */
export type EnricherOrigin = Readonly<Record<string, unknown>>;

export interface EnricherReader {
  readonly isGm: boolean;
  /** The text belongs to the reader: the DCs in it are no secret. */
  readonly knowsDc: boolean;
  /** The viewer owns the source document: `data-visibility="owner"` stays visible. */
  readonly viewerIsOwner?: boolean;
  readonly origin: EnricherOrigin;
  /** A local preview document (or another already prepared source) that is not in the world. */
  readonly source?: EnricherSource;
}

/** A link on its way to the chat. */
export interface EnricherPost {
  readonly text: string;
  /** What the link is about. */
  readonly name: string;
  /** Only the GM reads the name. */
  readonly hidden: boolean;
}

export interface EnricherActionHandlers {
  onCheck?: (check: ParsedCheckEnricher, ev: MouseEvent, origin: EnricherOrigin) => void;
  onDamage?: (damage: ParsedDamageEnricher, ev: MouseEvent, origin: EnricherOrigin) => void;
  onTemplate?: (template: ParsedTemplateEnricher, ev: MouseEvent, origin: EnricherOrigin) => void;
  onUuid?: (uuid: string, label: string, ev: MouseEvent) => void;
  onInlineRoll?: (roll: ParsedInlineRoll, ev: MouseEvent, origin: EnricherOrigin) => void;
  /** `[[/act …]]`: `query` holds the parameters of the link. */
  onAction?: (slug: string, query: string, ev: MouseEvent, origin: EnricherOrigin) => void;
  /** Several for checks to choose from. */
  onRepost?: (posts: readonly EnricherPost[], origin: EnricherOrigin) => void;
  /** Tooltip of the button that posts a link to the chat; `null` when the text is not the reader's. */
  repostLabel?: (origin: EnricherOrigin) => string | null;
  damageTypeLabel?: (slug: string) => string;
  checkLink?: (params: LinkParams, reader: EnricherReader) => EnrichedCheck | null;
  damageLink?: (
    params: LinkParams,
    label: string | undefined,
    reader: EnricherReader,
  ) => EnrichedDamage | null;
  areaLink?: (
    params: LinkParams,
    reader: EnricherReader,
  ) => { label: string; icon?: string; distance: number } | null;
  /** The formula with the numbers of the creature. */
  fillFormula?: (formula: string, origin: EnricherOrigin, source?: EnricherSource) => string;
  actionLink?: (
    slug: string,
    params: LinkParams,
    isGm: boolean,
  ) => {
    label: string;
    details?: string;
    glyph?: string;
    traits?: readonly string[];
  } | null;
  localize?: (key: string) => string;
}

export const ENRICHER_HANDLERS_KEY: InjectionKey<EnricherActionHandlers> =
  Symbol('delve.enricherHandlers');

interface ProvidedOrigin {
  readonly origin: () => EnricherOrigin;
  readonly knowsDc: () => boolean;
  readonly isPreview?: () => boolean;
  readonly viewerIsOwner?: () => boolean;
}

const ENRICHER_ORIGIN_KEY: InjectionKey<ProvidedOrigin> = Symbol('delve.enricherOrigin');

/** Handlers of the open screen for the windows: `DuiWindowHost` stands beside the screen, not inside it. */
let screenHandlers: EnricherActionHandlers | null = null;

export function provideEnricherHandlers(handlers: EnricherActionHandlers): void {
  provide(ENRICHER_HANDLERS_KEY, handlers);
  screenHandlers = handlers;
  if (!getCurrentScope()) return;
  onScopeDispose(() => {
    if (screenHandlers === handlers) screenHandlers = null;
  });
}

/**
 * The texts inside the calling window tell what document it shows.
 * `knowsDc`: the document belongs to the viewer, its DCs are no secret.
 * `isPreview`: the window shows a read-only compendium preview; active enrichers stay passive.
 */
export function provideEnricherOrigin(
  origin: () => EnricherOrigin,
  knowsDc: () => boolean,
  isPreview?: () => boolean,
  viewerIsOwner?: () => boolean,
): void {
  provide(ENRICHER_ORIGIN_KEY, { origin, knowsDc, isPreview, viewerIsOwner });
}

export const useEnricherOrigin = (): ProvidedOrigin | null => inject(ENRICHER_ORIGIN_KEY, null);

export function useEnricherHandlers(): EnricherActionHandlers | null {
  return inject(ENRICHER_HANDLERS_KEY, null) ?? screenHandlers;
}
