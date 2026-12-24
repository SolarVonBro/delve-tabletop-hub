import type { ActorDocument } from '@delve/shared';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudDrawerSection,
  TokenHudDrawerVariantChip,
  TokenHudInteractionResult,
  TokenHudViewerContext,
} from '@delve/sdk';
import { SKILL_SLUGS } from '../constants/index.js';
import { actionCheckOf, actionTraitsOf, outcomeNotesOf } from '../actions/actionChecks.js';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';
import { actionRollRequest, escapeStatistic, statisticModifiers } from './actionRolls.js';
import { infoOf } from './describe.js';
import {
  descriptionOf,
  cloneActorSystem,
  foundryActionIcon,
  num,
  rec,
  refuse,
  type HudActionContext,
  type HudLocale,
} from './shared.js';
import { restCard, restForTheNight, withResourceValue } from './rest.js';
import { PF2E_EXTRA_ACTIONS } from './skillActionsCatalog.js';
import { loresOf } from './skills.js';
import { getStatistic, secretRollMode } from './stats.js';

/** Extras sidebar, matching `reonZ/pf2e-hud` `src/hud/sidebar/extras/**` and `templates/sidebar/extras.hbs`. */

const KNOWLEDGE_SKILLS = [
  'arcana',
  'crafting',
  'medicine',
  'nature',
  'occultism',
  'religion',
  'society',
] as const;
const AID_DC = 15;

/** Statistics offered by an action; the first one is the default. */
const CHOICES: Readonly<Record<string, readonly string[]>> = {
  'arrest-a-fall': ['reflex', 'acrobatics'],
  'grab-an-edge': ['reflex', 'acrobatics', 'athletics'],
};
const CHOICE_ACTIONS: Readonly<Record<string, string>> = {
  'arrest-a-fall': 'roll-arrest-fall',
  'grab-an-edge': 'roll-grab-edge',
};

// ---------------------------------------------------------------------------
// Resources
// ---------------------------------------------------------------------------
interface HudResource {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly source: string;
}

function resourcesOf(prepared: ActorDocument, locale: HudLocale): HudResource[] {
  const ru = locale === 'ru';
  const out: HudResource[] = [];
  const crafting = rec(prepared.system.crafting);
  for (const [key, label] of [
    ['versatileVials', ru ? 'Универсальные склянки' : 'Versatile Vials'],
    ['dailyInfusions', ru ? 'Ежедневные вытяжки' : 'Daily Infusions'],
  ] as const) {
    const pool = rec(crafting[key]);
    if (num(pool.max) > 0) {
      out.push({ key, label, value: num(pool.value), max: num(pool.max), source: '' });
    }
  }
  const derived = prepared.system.derived as Partial<CharacterDerivedData & NpcDerivedData>;
  for (const res of derived.synthetics?.specialResources ?? []) {
    if (res.max <= 0 || out.some((r) => r.key === res.slug)) continue;
    out.push({
      key: res.slug,
      label: res.label || res.slug,
      value: res.value,
      max: res.max,
      source: res.source ?? '',
    });
  }
  return out;
}

function adjustResource(
  ctx: HudActionContext,
  key: string,
  delta: number,
): TokenHudInteractionResult | null {
  const res = resourcesOf(ctx.prepared, ctx.locale).find((r) => r.key === key);
  if (!res) return null;
  const value = Math.max(0, Math.min(res.max, res.value + delta));
  if (value === res.value) return null;
  if (key === 'versatileVials' || key === 'dailyInfusions') {
    const sys = cloneActorSystem(ctx.actor);
    const crafting = rec(sys.crafting);
    sys.crafting = { ...crafting, [key]: { ...rec(crafting[key]), value, max: res.max } };
    return { actorSystemPatch: sys };
  }
  const items = ctx.actor.items.map((it) => withResourceValue(it, key, value));
  return items.some((it, i) => it !== ctx.actor.items[i]) ? { actorItemsPatch: items } : null;
}

// ---------------------------------------------------------------------------
// Drawer
// ---------------------------------------------------------------------------
export function buildExtrasDrawer(
  prepared: ActorDocument,
  locale: HudLocale,
  viewer: TokenHudViewerContext,
): TokenHudDrawerGroup {
  const ru = locale === 'ru';
  const t = (r: string, e: string): string => (ru ? r : e);
  const isCharacter = prepared.type === 'character';
  const stat = (slug: string) => getStatistic(prepared, slug, locale);
  const statChip = (slug: string, action: string): TokenHudDrawerVariantChip[] => {
    const s = stat(slug);
    return s
      ? [{ id: slug, label: `${s.label} ${formatSignedModifier(s.mod)}`, actionId: `${action}:${slug}` }]
      : [];
  };

  const actions = PF2E_EXTRA_ACTIONS.map((ea): TokenHudDrawerItem => {
    let variantChips: TokenHudDrawerVariantChip[] | undefined;
    let actionId = ea.actionId;
    if (ea.key === 'escape') {
      const { mod } = escapeStatistic(prepared, locale);
      actionId = 'use-alternate:extra:escape:0';
      variantChips = [0, 1, 2].map((i) => ({
        id: `esc-${i}`,
        label: formatSignedModifier(mod - i * 5),
        tone: 'attack',
        actionId: `use-alternate:extra:escape:${i}`,
        alternateActionId: `alternates:extra:escape:${i}`,
      }));
    } else if (CHOICES[ea.key]) {
      variantChips = CHOICES[ea.key]!.flatMap((slug) => statChip(slug, CHOICE_ACTIONS[ea.key]!));
    } else if (ea.key === 'recall-knowledge') {
      actionId = 'roll-recall-knowledge:all';
      variantChips = [
        ...KNOWLEDGE_SKILLS.flatMap((slug) => statChip(slug, 'roll-recall-knowledge')),
        ...loresOf(prepared, locale).flatMap((l) => statChip(l.slug, 'roll-recall-knowledge')),
      ];
    }
    return {
      id: `extra-${ea.key}`,
      label: ru ? ea.labelRu : ea.labelEn,
      img: ea.img,
      actionGlyph: ea.actionGlyph,
      kind: 'action',
      ...infoOf(ea.key),
      actionId,
      alternateActionId:
        ea.key === 'recall-knowledge' ? 'alternates:extra:recall-knowledge' : undefined,
      variantChips: variantChips?.length ? variantChips : undefined,
      chooseVariant: ea.key in CHOICES || undefined,
      noRoll: ea.key === 'point-out' || undefined,
      proficient: true,
    };
  });

  const sections: TokenHudDrawerSection[] = [];
  if (isCharacter) {
    sections.push({
      title: t('Отдых и подготовка', 'Rest & Recovery'),
      items: [
        {
          id: 'extra-rest',
          label: t('Отдых за ночь', 'Rest for the Night'),
          description: t(
            '<p>После 8 часов отдыха вы восстанавливаете ОЗ в размере модификатора Телосложения (не меньше 1), умноженного на уровень, а также ячейки заклинаний, очки фокусировки и ежедневные применения. Истощение и Обречённость уменьшаются на 1, Утомление проходит.</p>',
            '<p>After 8 hours of rest you regain Hit Points equal to your Constitution modifier (minimum 1) multiplied by your level, your spell slots, Focus Points and daily uses. Drained and doomed decrease by 1, fatigued ends.</p>',
          ),
          noRoll: true,
          img: foundryActionIcon('P'),
          actionGlyph: 'P',
          kind: 'action',
          actionId: 'rest-for-night',
          proficient: true,
        },
        {
          id: 'extra-recovery',
          label: t('Проверка восстановления', 'Recovery Check'),
          description: t(
            '<p>При смерти в начале своего хода вы совершаете простую проверку с КС 10 + значение состояния «При смерти». Крит. успех уменьшает его на 2, успех на 1, провал увеличивает на 1, крит. провал на 2.</p>',
            '<p>While dying, at the start of your turn attempt a flat check with a DC of 10 + your current dying value. Critical success reduces it by 2, success by 1, failure increases it by 1, critical failure by 2.</p>',
          ),
          img: foundryActionIcon('P'),
          actionGlyph: 'P',
          kind: 'action',
          actionId: 'dying-recovery',
          proficient: true,
        },
      ],
    });
  }
  const resources = resourcesOf(prepared, locale);
  if (resources.length > 0) {
    sections.push({
      title: t('Ресурсы', 'Resources'),
      items: resources.map((res) => {
        const source = prepared.items.find((it) => it.name === res.source || it.id === res.source);
        return {
          id: `resource-${res.key}`,
          description: source ? descriptionOf(source) : undefined,
          label: /^PF2E\./.test(res.label) ? (source?.name ?? res.key) : res.label,
          img: source ? resolvePf2eIcon(source.img, source.type) : foundryActionIcon('P'),
          kind: 'action',
          itemId: source?.id,
          actorId: prepared.id,
          proficient: true,
          counters: [
            {
              id: 'value',
              label: res.label,
              value: res.value,
              max: res.max,
              decActionId: `adjust-resource:${res.key}:-1`,
              incActionId: `adjust-resource:${res.key}:1`,
            },
          ],
        };
      }),
    });
  }
  sections.push({ title: t('Базовые действия PF2e', 'Basic PF2e Actions'), items: actions });
  if (viewer.macros?.length) {
    sections.push({
      title: t('Макросы', 'Macros'),
      items: viewer.macros.map((m) => ({
        id: `macro-${m.id}`,
        label: m.name,
        img: m.img ?? foundryActionIcon('P'),
        kind: 'macro',
        actionId: `run-macro:${m.id}`,
        proficient: true,
        controls: [
          {
            id: 'use',
            label: t('Выполнить', 'Execute'),
            icon: 'play',
            actionId: `run-macro:${m.id}`,
          },
          {
            id: 'edit',
            label: t('Изменить макрос', 'Edit Macro'),
            icon: 'pencil',
            actionId: `edit-macro:${m.id}`,
          },
          {
            id: 'unpin',
            label: t('Убрать из списка', 'Remove from the list'),
            icon: 'trash-2',
            actionId: `unpin-macro:${m.id}`,
            tone: 'danger' as const,
          },
        ],
      })),
    });
  }

  return {
    id: 'extras',
    label: t('Дополнительно', 'Extras'),
    icon: 'box',
    columns: 1,
    initiativeBar:
      isCharacter || prepared.type === 'npc'
        ? {
            selected:
              (isCharacter &&
                (prepared.system.derived as CharacterDerivedData).initiativeStatistic) ||
              'perception',
            options: ['perception', ...SKILL_SLUGS].flatMap((slug) => {
              const s = stat(slug);
              return s ? [{ value: slug, label: s.label }] : [];
            }),
          }
        : undefined,
    sections,
  };
}

// ---------------------------------------------------------------------------
// Rest
// ---------------------------------------------------------------------------
/** Frequencies longer than a day are not restored by a night of rest. */
function restAfterQuestion(ctx: HudActionContext, confirmed: boolean): TokenHudInteractionResult | null {
  const { actor, locale, t } = ctx;
  if (actor.type !== 'character') return null;
  if (!confirmed) {
    return {
      dialog: {
        title: t('Отдых за ночь', 'Rest for the Night'),
        hint: t('Отдохнуть за ночь?', 'Rest for the night?'),
        options: [{ label: t('Отдохнуть', 'Rest'), actionId: 'rest-for-night:confirmed' }],
      },
    };
  }
  const rest = restForTheNight(actor, locale);
  return (
    rest && {
      actorSystemPatch: rest.system,
      actorItemsPatch: rest.items,
      chatCard: restCard(actor, rest, locale),
    }
  );
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------
function rollRecallKnowledge(ctx: HudActionContext, slug: string): TokenHudInteractionResult | null {
  const { prepared, locale, t } = ctx;
  const label = t('Вспомнить знания', 'Recall Knowledge');
  const action = 'recall-knowledge';
  if (slug && slug !== 'all') {
    const statistic = getStatistic(prepared, slug, locale);
    return statistic
      ? { rollRequest: actionRollRequest(ctx, { action, label, glyph: '1', statistic }) }
      : null;
  }
  // As in the module: a single d20 for every knowledge skill. The totals, and the results against a
  // targeted NPC, are added to the message by `resolveCheckOutcome`
  return {
    rollRequest: {
      label,
      formula: '1d20',
      kind: 'skill',
      actionCost: '1',
      skipDialog: slug === 'all' || undefined,
      traits: actionTraitsOf(action),
      rollMode: secretRollMode(ctx.viewer),
      check: slug === 'all' ? { action } : undefined,
      // Without a skill the id comes from the "Recall Knowledge DC" button of an NPC
      dc:
        !slug && prepared.type === 'npc'
          ? (prepared.system.derived as NpcDerivedData).recallKnowledgeDC
          : undefined,
    },
  };
}

/** Arrest a Fall and Grab an Edge: the statistic is chosen on the card. */
function rollReaction(
  ctx: HudActionContext,
  action: string,
  slug: string,
  dc?: number,
): TokenHudInteractionResult | null {
  const def = PF2E_EXTRA_ACTIONS.find((a) => a.key === action);
  const statistic = getStatistic(ctx.prepared, slug || 'reflex', ctx.locale);
  if (!def || !statistic) return null;
  return {
    rollRequest: actionRollRequest(ctx, {
      action,
      label: ctx.t(def.labelRu, def.labelEn),
      glyph: def.actionGlyph,
      img: def.img,
      statistic,
      dc,
    }),
  };
}

function rollStat(
  ctx: HudActionContext,
  title: string,
  slug: string,
  extra: Partial<NonNullable<TokenHudInteractionResult['rollRequest']>> = {},
): TokenHudInteractionResult | null {
  const stat = getStatistic(ctx.prepared, slug, ctx.locale);
  if (!stat) return null;
  const isSave = ['fortitude', 'reflex', 'will'].includes(slug);
  return {
    rollRequest: {
      label: `${title} (${stat.label})`,
      formula: formatCheckFormula(stat.mod),
      kind: isSave ? 'save' : slug === 'perception' ? 'check' : 'skill',
      modifiers: statisticModifiers(stat, ctx.locale),
      ...extra,
    },
  };
}

const CARDS = {
  'post-point-out': {
    ru: 'Указать на цель',
    en: 'Point Out',
    glyph: '1',
    descRu:
      'Вы указываете союзникам на необнаруженное существо, делая его скрытым вместо необнаруженного.',
    descEn: 'You indicate a creature that you can see to allies, making it hidden instead of undetected.',
  },
} as const;

/** Handles the Extras sidebar. Returns `undefined` when `actionId` belongs to another module. */
export function handleExtraAction(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const { actor, prepared, locale, t } = ctx;
  const [verb, arg = '', arg2 = ''] = actionId.split(':') as [string, ...string[]];
  switch (verb) {
    case 'roll-initiative':
      return rollStat(ctx, t('Инициатива', 'Initiative'), arg || 'perception', { kind: 'check' });
    case 'set-initiative-stat': {
      if (actor.type !== 'character' || !getStatistic(prepared, arg, locale)) return null;
      const sys = cloneActorSystem(actor);
      sys.attributes = { ...rec(sys.attributes), initiativeStatistic: arg };
      return { actorSystemPatch: sys };
    }
    case 'roll-aid':
      return rollStat(ctx, t('Помощь', 'Aid'), arg || 'perception', { dc: AID_DC });
    case 'roll-recall-knowledge':
      return rollRecallKnowledge(ctx, arg);
    case 'roll-arrest-fall':
      return rollReaction(ctx, 'arrest-a-fall', arg, 15);
    case 'roll-grab-edge':
      return rollReaction(ctx, 'grab-an-edge', arg);
    case 'dying-recovery': {
      const dying = num(rec(actor.system.conditions).dying);
      if (dying < 1) {
        return refuse(t('Персонаж не при смерти', 'The character is not dying'));
      }
      return {
        rollRequest: {
          label: t(`Проверка восстановления (При смерти ${dying})`, `Recovery Check (Dying ${dying})`),
          formula: '1d20',
          kind: 'check',
          dc: 10 + dying,
          skipDialog: true,
          check: { action: 'recovery-check' },
          notes: outcomeNotesOf(actionCheckOf('recovery-check'), locale),
        },
      };
    }
    case 'rest-for-night':
      return restAfterQuestion(ctx, arg === 'confirmed');
    case 'adjust-resource':
      return adjustResource(ctx, arg, num(arg2));
    case 'run-macro':
      return ctx.viewer.macros?.some((m) => m.id === arg) ? { executeMacroId: arg } : null;
    case 'post-point-out': {
      const info = CARDS[verb];
      return {
        chatCard: {
          title: t(info.ru, info.en),
          content: t(info.descRu, info.descEn),
          img: foundryActionIcon(info.glyph),
        },
      };
    }
    default:
      return undefined;
  }
}
