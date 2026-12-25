import type { TokenHudInteractionResult } from '@delve/sdk';
import { rec, sysOf, togglesOf, withItemSystem, type HudActionContext } from './shared.js';

/** Chooses a suboption of a toggle: `set-suboption:<option>=<value>`. */
export function setSuboption(
  ctx: HudActionContext,
  payload: string,
): TokenHudInteractionResult | null {
  const cut = payload.lastIndexOf('=');
  const option = payload.slice(0, cut);
  const value = payload.slice(cut + 1);
  const entry = togglesOf(ctx.prepared).find((toggle) => toggle.option === option);
  if (!entry?.suboptions.some((s) => s.value === value)) return null;
  // All rules of the family remember the choice, so that the first of them can be removed
  let isKnown = false;
  const items = ctx.actor.items.map((item) => {
    const rules = Array.isArray(sysOf(item).rules) ? (sysOf(item).rules as unknown[]) : [];
    const isOfToggle = (raw: unknown): boolean => {
      const rule = rec(raw);
      return rule.key === 'RollOption' && rule.option === option && Array.isArray(rule.suboptions);
    };
    if (!rules.some(isOfToggle)) return item;
    isKnown = true;
    return withItemSystem(item, {
      rules: rules.map((r) => (isOfToggle(r) ? { ...rec(r), selection: value } : r)),
    });
  });
  return isKnown ? { actorItemsPatch: items } : null;
}
