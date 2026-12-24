import type { ActorDocument, ItemDocument } from '@delve/shared';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudDrawerSection,
  TokenHudDrawerVariantChip,
  TokenHudInteractionResult,
  TokenHudViewerContext,
} from '@delve/sdk';
import { SKILL_SLUGS } from '../constants/index.js';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';
import {
  cloneActorSystem,
  foundryActionIcon,
  num,
  rec,
  refuse,
  slugOf,
  sysOf,
  text,
  withItemSystem,
  type HudActionContext,
  type HudLocale,
  type Raw,
} from './shared.js';
import { PF2E_EXTRA_ACTIONS } from './skillActionsCatalog.js';
import { loresOf } from './skills.js';
import { restoreDailySpells } from './spells.js';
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

const escapeHtml = (raw: string): string =>
  raw.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Escape uses the best of the unarmed attack, Acrobatics and Athletics. */
export function escapeModifier(prepared: ActorDocument, locale: HudLocale): number {
  const mods = ['acrobatics', 'athletics'].map(
    (slug) => getStatistic(prepared, slug, locale)?.mod ?? 0,
  );
  if (prepared.type === 'character') {
    const fist = (prepared.system.derived as CharacterDerivedData).strikes.find(
      (s) => s.itemId === 'unarmed-fist' || s.slug === 'fist',
    );
    if (fist) mods.push(fist.attackModifier);
  }
  return Math.max(...mods);
}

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

const isResourceRule = (raw: unknown, slug: string, item: ItemDocument): boolean => {
  const rule = rec(raw);
  return rule.key === 'SpecialResource' && (text(rule.slug) || slugOf(item)) === slug;
};

/** The value of a special resource is stored in the rule of its source item, as in Foundry. */
function withResourceValue(item: ItemDocument, slug: string, value: number): ItemDocument {
  const rules = Array.isArray(sysOf(item).rules) ? (sysOf(item).rules as unknown[]) : [];
  return rules.some((r) => isResourceRule(r, slug, item))
    ? withItemSystem(item, {
        rules: rules.map((r) => (isResourceRule(r, slug, item) ? { ...rec(r), value } : r)),
      })
    : item;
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
      const mod = escapeModifier(prepared, locale);
      variantChips = [0, 1, 2].map((i) => ({
        id: `esc-${i}`,
        label: formatSignedModifier(mod - i * 5),
        formula: formatCheckFormula(mod - i * 5),
        tone: 'attack',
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
      actionId,
      alternateActionId:
        ea.key === 'recall-knowledge' ? 'alternates:extra:recall-knowledge' : undefined,
      variantChips: variantChips?.length ? variantChips : undefined,
      chooseVariant: ea.key in CHOICES || undefined,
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
          subtitle: t('Восстановить ОЗ и ячейки', 'Restore HP & slots'),
          img: foundryActionIcon('P'),
          actionGlyph: 'P',
          kind: 'action',
          actionId: 'rest-for-night',
          proficient: true,
        },
        {
          id: 'extra-recovery',
          label: t('Проверка восстановления (При смерти)', 'Recovery Check (Dying)'),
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
const isDaily = (per: unknown): boolean => !/week|month|year|^P\d+[WMY]/i.test(text(per));

function restForTheNight(ctx: HudActionContext): TokenHudInteractionResult | null {
  const { actor, prepared, t } = ctx;
  if (actor.type !== 'character') return null;
  const derived = prepared.system.derived as CharacterDerivedData;
  const sys = cloneActorSystem(actor);
  const attrs = rec(sys.attributes);
  const hp = rec(attrs.hp);
  const current = num(hp.value, derived.currentHp);
  const heal = Math.max(1, derived.abilities.con) * Math.max(1, derived.level);
  const nextHp = Math.max(current, Math.min(derived.maxHp, current + heal));

  const nextAttrs: Raw = { ...attrs, hp: { ...hp, value: nextHp } };
  const focusMax = num(rec(attrs.focusPoints).max);
  if (focusMax > 0) nextAttrs.focusPoints = { ...rec(attrs.focusPoints), value: focusMax };
  if (derived.stamina) {
    nextAttrs.sp = { ...rec(attrs.sp), value: derived.stamina.max };
    nextAttrs.resolve = { ...rec(attrs.resolve), value: derived.stamina.maxResolve };
  }
  sys.attributes = nextAttrs;

  const crafting = rec(sys.crafting);
  const pools = ['versatileVials', 'dailyInfusions'].filter((k) => num(rec(crafting[k]).max) > 0);
  if (pools.length > 0) {
    sys.crafting = {
      ...crafting,
      ...Object.fromEntries(
        pools.map((k) => [k, { ...rec(crafting[k]), value: num(rec(crafting[k]).max) }]),
      ),
    };
  }

  const conditions = { ...rec(sys.conditions) };
  delete conditions.fatigued;
  delete conditions.dying;
  if (nextHp >= derived.maxHp) delete conditions.wounded;
  for (const slug of ['doomed', 'drained']) {
    const value = num(conditions[slug]);
    if (value > 1) conditions[slug] = value - 1;
    else delete conditions[slug];
  }
  sys.conditions = conditions;

  let items = restoreDailySpells(actor).map((it) => {
    const freq = rec(sysOf(it).frequency);
    return num(freq.max) > 0 && isDaily(freq.per)
      ? withItemSystem(it, { frequency: { ...freq, value: num(freq.max) } })
      : it;
  });
  for (const res of derived.synthetics.specialResources) {
    if (res.value < res.max) items = items.map((it) => withResourceValue(it, res.slug, res.max));
  }
  return {
    actorSystemPatch: sys,
    actorItemsPatch: items,
    message: t(
      `Отдых за ночь: +${nextHp - current} ОЗ (${nextHp}/${derived.maxHp}), ячейки восстановлены`,
      `Rest for the Night: +${nextHp - current} HP (${nextHp}/${derived.maxHp}), slots restored`,
    ),
  };
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------
function rollRecallKnowledge(ctx: HudActionContext, slug: string): TokenHudInteractionResult | null {
  const { prepared, locale, t } = ctx;
  const title = t('Вспомнить знания', 'Recall Knowledge');
  if (slug && slug !== 'all') {
    const stat = getStatistic(prepared, slug, locale);
    if (!stat) return null;
    return {
      rollRequest: {
        label: `${title}: ${stat.label}`,
        formula: formatCheckFormula(stat.mod),
        kind: 'skill',
        traits: ['concentrate', 'secret'],
        rollMode: secretRollMode(ctx.viewer),
      },
    };
  }
  // As in the module: a single d20 for every knowledge skill, the GM reads the totals
  const stats = [
    ...KNOWLEDGE_SKILLS.flatMap((s) => getStatistic(prepared, s, locale) ?? []),
    ...loresOf(prepared, locale),
  ];
  return {
    rollRequest: {
      label: title,
      formula: '1d20',
      kind: 'skill',
      traits: ['concentrate', 'secret'],
      rollMode: secretRollMode(ctx.viewer),
      // Without a skill the id comes from the "Recall Knowledge DC" button of an NPC
      dc:
        !slug && prepared.type === 'npc'
          ? (prepared.system.derived as NpcDerivedData).recallKnowledgeDC
          : undefined,
      content:
        slug === 'all'
          ? `<ul>${stats
              .map((s) => `<li>${escapeHtml(s.label)} ${formatSignedModifier(s.mod)}</li>`)
              .join('')}</ul>`
          : undefined,
    },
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
      return rollStat(ctx, t('Мягкое приземление', 'Arrest a Fall'), arg || 'reflex', {
        dc: 15,
      });
    case 'roll-grab-edge':
      return rollStat(ctx, t('Удержаться за край', 'Grab an Edge'), arg || 'reflex');
    case 'roll-escape':
      return {
        rollRequest: {
          label: t('Освобождение', 'Escape'),
          formula: formatCheckFormula(escapeModifier(prepared, locale)),
          kind: 'check',
          traits: ['attack'],
        },
      };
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
        },
      };
    }
    case 'rest-for-night':
      return restForTheNight(ctx);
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
