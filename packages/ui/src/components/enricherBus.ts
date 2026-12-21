import { inject, provide, type InjectionKey } from 'vue';
import type {
  ParsedCheckEnricher,
  ParsedDamageEnricher,
  ParsedTemplateEnricher,
} from '@delve/shared';

export interface EnricherActionHandlers {
  onCheck?: (check: ParsedCheckEnricher, ev: MouseEvent) => void;
  onDamage?: (damage: ParsedDamageEnricher, ev: MouseEvent) => void;
  onTemplate?: (template: ParsedTemplateEnricher, ev: MouseEvent) => void;
  onUuid?: (uuid: string, label: string, ev: MouseEvent) => void;
  onInlineRoll?: (formula: string, mode: string, ev: MouseEvent) => void;
  localize?: (key: string) => string;
}

export const ENRICHER_HANDLERS_KEY: InjectionKey<EnricherActionHandlers> =
  Symbol('delve.enricherHandlers');

export function provideEnricherHandlers(handlers: EnricherActionHandlers): void {
  provide(ENRICHER_HANDLERS_KEY, handlers);
}

export function useEnricherHandlers(): EnricherActionHandlers | null {
  return inject(ENRICHER_HANDLERS_KEY, null);
}
