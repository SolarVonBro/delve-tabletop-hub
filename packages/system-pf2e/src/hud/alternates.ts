import type { ChatCardOutcomeNote } from '@delve/shared';
import type { TokenHudDialogField, TokenHudInteractionResult } from '@delve/sdk';
import { SKILL_DEFINITIONS, SKILL_SLUGS } from '../constants/index.js';
import { actionRollRequest, escapeStatistic } from './actionRolls.js';
import { num, type HudActionContext, type Pf2eActionGlyph } from './shared.js';
import { loresOf, skillStatistic } from './skills.js';
import { PF2E_EXTRA_ACTIONS, PF2E_SKILL_ACTION_GROUPS } from './skillActionsCatalog.js';
import { getStatistic } from './stats.js';
import { askThingToCraft } from './crafting.js';
import { openTreatWounds } from './treatWounds.js';

/**
 * "Action Variants" of `reonZ/pf2e-hud` (`sidebar/statistic.ts` getAlternates): the right button on a
 * statistic action asks for another statistic, DC or multiple attack penalty before rolling.
 *
 * `alternates:<statistic>:<action>[:<variant>]` opens the window; a variant is a MAP step or a sub-action
 * slug. `use-alternate:<same>[?statistic=..&dc=..&map=..&agile=..]` rolls; without a query it is the action
 * as its card shows it, so every statistic action of the HUD goes this way.
 */

/** Actions of the Extras sidebar that offer variants. Escape picks its own statistic. */
const EXTRAS: Readonly<Record<string, { statistic: string | null; dc?: number; map?: boolean }>> = {
  aid: { statistic: 'perception', dc: 15 },
  escape: { statistic: null, map: true },
  'recall-knowledge': { statistic: 'arcana' },
  'arrest-a-fall': { statistic: 'reflex', dc: 15 },
  'grab-an-edge': { statistic: 'reflex' },
};

/** What the helped ally gets, by degree of success and the helper's proficiency. */
const aidNotes = (ctx: HudActionContext, rank: number | null): ChatCardOutcomeNote[] => {
  const line = (bonus: string): string =>
    ctx.t(`Бонус обстоятельства союзника: ${bonus}`, `Circumstance bonus of the ally: ${bonus}`);
  return [
    { outcomes: ['criticalSuccess'], text: line(rank === 4 ? '+4' : rank === 3 ? '+3' : '+2') },
    { outcomes: ['success'], text: line('+1') },
    { outcomes: ['criticalFailure'], text: ctx.t('Штраф союзника: -1', 'Penalty of the ally: -1') },
  ];
};

interface AlternateSpec {
  readonly label: string;
  readonly key: string;
  /** `null`: the action chooses the statistic itself. */
  readonly statistic: string | null;
  readonly dc?: number;
  readonly map: { readonly step: number; readonly agile: boolean } | null;
  readonly variant?: string;
  readonly glyph?: Pf2eActionGlyph;
  readonly img?: string;
  /** Id of the card in the sidebar. */
  readonly card: string;
}

function specOf(
  ctx: HudActionContext,
  statistic: string,
  key: string,
  variant: string,
): AlternateSpec | null {
  const { t } = ctx;
  const extra = statistic === 'extra' ? EXTRAS[key] : undefined;
  if (extra) {
    const def = PF2E_EXTRA_ACTIONS.find((a) => a.key === key);
    return {
      label: def ? t(def.labelRu, def.labelEn) : key,
      key,
      statistic: extra.statistic,
      dc: extra.dc,
      map: extra.map ? { step: num(variant), agile: false } : null,
      glyph: def?.actionGlyph,
      img: def?.img,
      card: `extra-${key}`,
    };
  }
  const def = PF2E_SKILL_ACTION_GROUPS.find((g) => g.statistic === statistic)?.actions.find(
    (a) => a.key === key,
  );
  if (!def) return null;
  const isMap = def.mapAgile !== undefined && def.mapAgile !== null;
  const sub = def.subVariants?.find((v) => v.slug === variant);
  return {
    label: sub ? t(sub.labelRu, sub.labelEn) : t(def.labelRu, def.labelEn),
    key,
    statistic,
    dc: def.dc,
    map: isMap ? { step: num(variant), agile: def.mapAgile === true } : null,
    variant: sub?.slug,
    glyph: def.actionGlyph,
    img: def.img,
    card: `skact-${statistic}-${key}`,
  };
}

function openAlternates(
  ctx: HudActionContext,
  id: string,
  spec: AlternateSpec,
): TokenHudInteractionResult {
  const { t, locale, prepared } = ctx;
  const statistics = [
    { value: 'perception', label: t('Внимание', 'Perception') },
    ...SKILL_SLUGS.map((slug) => ({
      value: slug as string,
      label: SKILL_DEFINITIONS[slug][locale],
    })),
    ...loresOf(prepared, locale).map((l) => ({ value: l.slug, label: l.label })),
  ]
    .filter((s) => getStatistic(prepared, s.value, locale))
    .sort((a, b) => a.label.localeCompare(b.label, locale));

  const fields: TokenHudDialogField[] = [];
  if (spec.statistic) {
    fields.push({
      id: 'statistic',
      label: t('Характеристика', 'Statistic'),
      type: 'select',
      value: spec.statistic,
      options: statistics,
    });
  }
  if (spec.dc !== undefined) {
    fields.push({
      id: 'dc',
      label: t('Класс сложности', 'Difficulty Class'),
      type: 'number',
      value: spec.dc,
      min: 0,
      max: 99,
    });
  }
  if (spec.map) {
    fields.push(
      {
        id: 'map',
        label: t('Штраф за множественные атаки', 'Multiple Attack Penalty'),
        type: 'select',
        value: String(spec.map.step),
        options: [0, 1, 2].map((i) => ({ value: String(i), label: String(i) })),
      },
      { id: 'agile', label: t('Быстрое', 'Agile'), type: 'checkbox', value: spec.map.agile },
    );
  }
  return {
    dialog: {
      title: `${t('Варианты действия', 'Action Variants')}: ${spec.label}`,
      form: {
        fields,
        actionPrefix: `use-alternate:${id}?`,
        confirmLabel: t('Бросить', 'Use Variants'),
        drag: { ref: spec.card, name: spec.label, img: spec.img, attack: spec.map !== null },
      },
    },
  };
}

function rollAlternate(
  ctx: HudActionContext,
  spec: AlternateSpec,
  values: URLSearchParams,
): TokenHudInteractionResult | null {
  const slug = values.get('statistic') || spec.statistic;
  const statistic = slug
    ? // The card of a chirurgeon shows Medicine with the modifier of Crafting
      (slug === spec.statistic ? skillStatistic : getStatistic)(ctx.prepared, slug, ctx.locale)
    : escapeStatistic(ctx.prepared, ctx.locale);
  if (!statistic) return null;
  const step = Math.max(0, Math.min(2, Math.trunc(num(values.get('map'), spec.map?.step))));
  const agile = values.has('agile') ? values.get('agile') === 'true' : spec.map?.agile === true;
  const dc = Math.max(0, Math.min(99, num(values.get('dc'), values.has('dc') ? 0 : spec.dc)));
  return {
    rollRequest: actionRollRequest(ctx, {
      action: spec.key,
      variant: spec.variant,
      label: spec.label,
      glyph: spec.glyph,
      img: spec.img,
      statistic,
      map: spec.map ? -step * (agile ? 4 : 5) : 0,
      // An empty DC means that the GM decides
      dc: dc || undefined,
      notes: spec.key === 'aid' ? aidNotes(ctx, statistic.rank) : undefined,
    }),
  };
}

/** Handles the variants dialog. Returns `undefined` when `actionId` belongs to another module. */
export function handleAlternates(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  // Shortcuts made before the chips of Escape had ids of their own
  if (actionId === 'roll-escape') return handleAlternates(ctx, 'use-alternate:extra:escape');
  const match = /^(alternates|use-alternate):([^:?]+):([^:?]+)(?::([^:?]+))?(?:\?(.*))?$/.exec(
    actionId,
  );
  if (!match) return undefined;
  const [, verb, statistic, key, variant = '', query = ''] = match as unknown as [
    string,
    string,
    string,
    string,
    string | undefined,
    string | undefined,
  ];
  const spec = specOf(ctx, statistic, key, variant);
  if (!spec) return null;
  if (key === 'treat-wounds') return openTreatWounds(ctx, statistic);
  if (key === 'craft' && verb === 'use-alternate') {
    return askThingToCraft(ctx, new URLSearchParams(query));
  }
  const id = [statistic, key, variant].filter(Boolean).join(':');
  return verb === 'alternates'
    ? openAlternates(ctx, id, spec)
    : rollAlternate(ctx, spec, new URLSearchParams(query));
}
