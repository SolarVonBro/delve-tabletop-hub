import type { InjectionKey, Ref } from 'vue';

export interface AccordionGroup {
  /** Open item ids. */
  open: Ref<string[]>;
  toggle(id: string): void;
}

export const ACCORDION_KEY: InjectionKey<AccordionGroup> = Symbol('dui-accordion');

/** Next set of open ids after toggling `id`; `exclusive` keeps at most one open. */
export function toggleOpen(open: readonly string[], id: string, exclusive: boolean): string[] {
  if (open.includes(id)) return open.filter((x) => x !== id);
  return exclusive ? [id] : [...open, id];
}
