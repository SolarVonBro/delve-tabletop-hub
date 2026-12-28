import type { ActorDocument, ItemDocument, RollCheckRef } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { pushToast } from '@delve/ui';
import { selfEffectUuid } from '../effects/index.js';
import { frequencyOf } from '../hud/actions.js';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import { getStatistic, statisticCheck } from '../hud/stats.js';
import type { RollInspectionReport } from '../rules/modifiers/index.js';
import type { Pf2eLocale } from './pf2eSheetHelpers.js';

/** Which check a number of the sheet stands for: the system prepares it again against the target. */
export function checkOfReport(
  actor: ActorDocument,
  report: RollInspectionReport,
): RollCheckRef | undefined {
  if (report.selector === 'spell-attack-roll') {
    const { spellcasting = [] } = (actor.system.derived ?? {}) as {
      spellcasting?: readonly { entryId: string; spellAttack: RollInspectionReport }[];
    };
    // The sheet shows a reactive copy of the report: the text tells them apart
    const text = JSON.stringify(report);
    const entry = spellcasting.find((e) => JSON.stringify(e.spellAttack) === text);
    return entry && { action: 'spell-attack', item: entry.entryId };
  }
  return getStatistic(actor, report.selector, 'en') ? statisticCheck(report.selector) : undefined;
}

type RollingSheet = Pick<SheetContext, 'getRawDocument' | 'roll' | 'isCompendiumPreview'>;
type ActingSheet = RollingSheet &
  Pick<
    SheetContext,
    | 'editable'
    | 'isGm'
    | 'locale'
    | 'updateDocument'
    | 'postChatCard'
    | 'getSystemSetting'
    | 'initiativeBlock'
    | 'showActionDialog'
    | 'toggleActorPanel'
    | 'openItemSheet'
    | 'receiveItems'
    | 'getWorldItems'
  >;

const actorOf = (ctx: Pick<SheetContext, 'getRawDocument'>): ActorDocument | null =>
  ctx.getRawDocument() as ActorDocument | null;

function rollLikeHud(ctx: RollingSheet, action: string, locale: Pf2eLocale, ev?: MouseEvent): void {
  if (ctx.isCompendiumPreview) return;
  const actor = actorOf(ctx);
  if (!actor) return;
  const res = PF2E_TOKEN_HUD_PROVIDER.onHudAction?.(actor, action, locale);
  if (res?.message) pushToast({ tone: res.refused ? 'warning' : 'info', title: res.message });
  if (res?.rollRequest) {
    ctx.roll({
      ...res.rollRequest,
      skipDialog: res.rollRequest.skipDialog ?? (ev?.shiftKey ? true : undefined),
      speakerAlias: actor.name,
    });
  }
}

/** Does on the sheet what the same button of the HUD does: spends, rolls, posts the card. */
export function actOnSheet(
  ctx: ActingSheet,
  action: string,
  ev?: MouseEvent,
  retried = false,
): void {
  if (ctx.isCompendiumPreview) return;
  const actor = actorOf(ctx);
  if (!actor) return;
  const res = PF2E_TOKEN_HUD_PROVIDER.onHudAction?.(actor, action, ctx.locale.value, {
    isGm: ctx.isGm,
    inCombat: ctx.initiativeBlock ? ctx.initiativeBlock() !== 'noEncounter' : undefined,
    getSetting: (key) => ctx.getSystemSetting?.(key),
    getWorldItems: () => ctx.getWorldItems?.() ?? [],
  });
  if (!res) return;
  if (res.pending && !retried) {
    if (res.message) pushToast({ tone: 'info', title: res.message });
    void res.pending.then(() => actOnSheet(ctx, action, ev, true));
    return;
  }
  if (res.panel && ctx.toggleActorPanel) {
    ctx.toggleActorPanel(res.panel.id, res.panel.arg);
    return;
  }
  if (res.openItemSheet) {
    const { itemId } = res.openItemSheet;
    const item = actor.items.find((it) => it.id === itemId);
    if (item) ctx.openItemSheet?.(item);
    return;
  }
  if (res.dialog) {
    ctx.showActionDialog?.(res.dialog, (next) => actOnSheet(ctx, next, ev));
    return;
  }
  if (res.message) pushToast({ tone: res.refused ? 'warning' : 'info', title: res.message });
  if (res.refused) return;
  const { actorItemsPatch: items, actorSystemPatch: system } = res;
  if (ctx.editable && (items || system)) {
    ctx.updateDocument({ ...(items ? { items } : {}), ...(system ? { system } : {}) });
  }
  if (ctx.editable && res.receiveItems) void ctx.receiveItems?.(res.receiveItems);
  const speakerAlias = actor.name;
  if (res.rollRequest) {
    ctx.roll({
      ...res.rollRequest,
      skipDialog: res.rollRequest.skipDialog ?? (ev?.shiftKey ? true : undefined),
      speakerAlias,
    });
  }
  if (res.chatCard) ctx.postChatCard({ ...res.chatCard, speakerAlias });
}

const craftsForResource = (item: ItemDocument): boolean => {
  const { rules } = item.system as { rules?: readonly Record<string, unknown>[] };
  return Boolean(
    rules?.some((it) => it.key === 'CraftingAbility' && it.resource && !it.isPrepared),
  );
};

/** The sheet has a "Use" button for actions that are counted, craft, or put an effect on their user. */
export const isUsableAction = (item: ItemDocument): boolean =>
  frequencyOf(item) !== null || craftsForResource(item) || selfEffectUuid(item.system) !== null;

/** A strike from the sheet is the one from the HUD: with its ammunition and against the same target. */
export function rollStrikeOnSheet(
  ctx: RollingSheet,
  itemId: string,
  step: 0 | 1 | 2,
  locale: Pf2eLocale,
  ev?: MouseEvent,
): void {
  rollLikeHud(ctx, `strike-attack:${itemId}:${step}`, locale, ev);
}

export function rollStrikeDamageOnSheet(
  ctx: RollingSheet,
  itemId: string,
  critical: boolean,
  locale: Pf2eLocale,
  ev?: MouseEvent,
): void {
  const outcome = critical ? 'crit' : 'normal';
  rollLikeHud(ctx, `strike-damage:${itemId}:${outcome}`, locale, ev);
}
