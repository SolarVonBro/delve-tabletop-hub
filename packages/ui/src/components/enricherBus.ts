import { getCurrentScope, inject, onScopeDispose, provide, type InjectionKey } from 'vue';
import type {
  ParsedCheckEnricher,
  ParsedDamageEnricher,
  ParsedTemplateEnricher,
} from '@delve/shared';

export interface EnricherActionHandlers {
  /** `origin`: what the window that holds the text shows (the sheet context of a document). */
  onCheck?: (check: ParsedCheckEnricher, ev: MouseEvent, origin?: unknown) => void;
  onDamage?: (damage: ParsedDamageEnricher, ev: MouseEvent, origin?: unknown) => void;
  onTemplate?: (template: ParsedTemplateEnricher, ev: MouseEvent) => void;
  onUuid?: (uuid: string, label: string, ev: MouseEvent) => void;
  onInlineRoll?: (formula: string, mode: string, ev: MouseEvent) => void;
  /** `[[/act …]]`: `query` holds the parameters of the link. */
  onAction?: (slug: string, query: string, ev: MouseEvent) => void;
  damageTypeLabel?: (slug: string) => string;
  checkLink?: (
    params: Readonly<Record<string, string>>,
    viewer: { readonly isGm: boolean; readonly knowsDc: boolean },
  ) => { label: string; dcHidden?: boolean } | null;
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
  localize?: (key: string) => string;
}

export const ENRICHER_HANDLERS_KEY: InjectionKey<EnricherActionHandlers> =
  Symbol('delve.enricherHandlers');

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
 * The links inside the calling window tell what document it shows.
 * `knowsDc`: the document belongs to the viewer, its DCs are no secret.
 */
export function provideEnricherOrigin(origin: () => unknown, knowsDc: () => boolean): void {
  const outer = useEnricherHandlers();
  if (!outer) return;
  provide(ENRICHER_HANDLERS_KEY, {
    ...outer,
    checkLink: (params, viewer) =>
      outer.checkLink?.(params, { ...viewer, knowsDc: viewer.knowsDc || knowsDc() }) ?? null,
    onCheck: (check, ev) => outer.onCheck?.(check, ev, origin()),
    onDamage: (damage, ev) => outer.onDamage?.(damage, ev, origin()),
  });
}

export function useEnricherHandlers(): EnricherActionHandlers | null {
  return inject(ENRICHER_HANDLERS_KEY, null) ?? screenHandlers;
}
