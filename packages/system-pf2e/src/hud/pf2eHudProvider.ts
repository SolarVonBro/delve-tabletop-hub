import type { ActorDocument, ItemDocument, TokenDocument } from '@delve/shared';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudInteractionResult,
  TokenHudModel,
  TokenHudModelProvider,
  TokenHudResourceCounter,
  TokenHudStatPill,
  TokenHudToggle,
  TokenHudViewerContext,
} from '@delve/sdk';
import {
  preparePf2eActor,
  type CharacterDerivedData,
  type NpcDerivedData,
} from '../actors/index.js';
import { headerPoints, pointTexts, withPoints } from '../checks/rerolls.js';
import { formatTraitLabel } from '../compendium/traitLabels.js';
import { SAVE_LABELS, SAVE_TYPES, SKILL_DEFINITIONS } from '../constants/index.js';
import { collisionFormula } from '../damage/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';
import {
  buildActionItemSections,
  buildNpcStrikeSection,
  buildRollOptionSection,
  buildStanceSection,
  buildStrikeSection,
  handleSidebarAction,
} from './actions.js';
import { buildBlastSection } from './blasts.js';
import { conditionDurations, extractActiveEffects, handleEffectAction } from './effects.js';
import { handleAlternates } from './alternates.js';
import { handleActionLink, pf2eActionLink } from './actionLinks.js';
import { pf2eDamageLink } from '../checks/textDamage.js';
import { handleCheckLink, pf2eAreaLink, pf2eCheckLink } from './checkLinks.js';
import { handleDescribe } from './describe.js';
import { handleEarnIncome } from './earnIncome.js';
import { handleTreatWounds } from './treatWounds.js';
import { buildExtrasDrawer, handleExtraAction } from './extras.js';
import { buildFeatsDrawer } from './feats.js';
import { handleItemCard } from './itemCards.js';
import { handlePersistentDamage } from './persistent.js';
import { buildItemsDrawer, handleItemAction } from './items.js';
import { buildFamiliarHud, buildHazardHud, buildVehicleHud } from './otherActors.js';
import {
  critRuleOf,
  cloneActorSystem,
  foundryActionIcon,
  num,
  rec,
  replaceItem,
  sysOf,
  type HudActionContext,
} from './shared.js';
import { buildSkillsDrawer, handleSkillAction } from './skills.js';
import { buildSpellsDrawer, handleSpellAction } from './spells.js';
import {
  STAT_VISUALS,
  buildInfoBadges,
  buildSpeedsList,
  dispositionToAlliance,
  formatInspectorTooltip,
  formatIwrList,
} from './statBlock.js';
import { dyingLimitsOf, getDyingDeathThreshold } from '../combat/dying.js';
import { getStatistic, statisticCheck } from './stats.js';

const isReadyShield = (it: ItemDocument): boolean =>
  it.type === 'shield' && (sysOf(it).equipped === true || sysOf(it).carryType === 'held');

function buildCharacterHud(
  token: TokenDocument,
  actor: ActorDocument,
  locale: 'ru' | 'en',
  viewer: TokenHudViewerContext,
): TokenHudModel {
  const isRu = locale === 'ru';
  const d = actor.system.derived as CharacterDerivedData;
  const sys = actor.system as Record<string, unknown>;
  const details = (sys.details as Record<string, unknown> | undefined) ?? {};
  const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
  const conds = (sys.conditions as Record<string, unknown> | undefined) ?? {};
  const togglesMap = (sys.rollOptionToggles as Record<string, boolean> | undefined) ?? {};

  const classItem = actor.items.find((it) => it.type === 'class');
  const level = Number(details.level ?? d.level ?? 1);
  const subtitle = classItem
    ? `${classItem.name} · ${isRu ? 'Ур.' : 'Lv.'} ${level}`
    : `${isRu ? 'Персонаж' : 'Character'} · ${isRu ? 'Ур.' : 'Lv.'} ${level}`;

  const perception: TokenHudStatPill = {
    id: 'perception',
    label: isRu ? 'Внимание' : 'Perception',
    shortLabel: isRu ? 'Вним' : 'Per',
    value: formatSignedModifier(d.perception.totalModifier),
    formula: formatCheckFormula(d.perception.totalModifier),
    kind: 'check',
    check: statisticCheck('perception'),
    icon: STAT_VISUALS.perception.icon,
    color: STAT_VISUALS.perception.color,
    clickable: true,
    tooltip: formatInspectorTooltip(
      isRu ? 'Внимание' : 'Perception',
      d.perception.totalModifier,
      d.perception.appliedModifiers,
      locale,
    ),
  };

  const saves: TokenHudStatPill[] = SAVE_TYPES.map((st) => {
    const rep = d.saves[st];
    const lbl = isRu ? SAVE_LABELS[st].ru : SAVE_LABELS[st].en;
    const short =
      st === 'fortitude'
        ? isRu ? 'Стойк' : 'Fort'
        : st === 'reflex'
          ? isRu ? 'Реакц' : 'Ref'
          : isRu ? 'Воля' : 'Will';
    return {
      id: `save-${st}`,
      label: lbl,
      shortLabel: short,
      value: formatSignedModifier(rep.totalModifier),
      formula: formatCheckFormula(rep.totalModifier),
      kind: 'save',
      check: statisticCheck(st),
      icon: STAT_VISUALS[st].icon,
      color: STAT_VISUALS[st].color,
      clickable: true,
      tooltip: formatInspectorTooltip(lbl, rep.totalModifier, rep.appliedModifiers, locale),
    };
  });

  const quickSkills: TokenHudStatPill[] = (['stealth', 'athletics'] as const).map((slug) => {
    const sk = d.skills[slug];
    const def = SKILL_DEFINITIONS[slug];
    const lbl = isRu ? def.ru : def.en;
    return {
      id: `skill-${slug}`,
      label: lbl,
      shortLabel: slug === 'stealth' ? (isRu ? 'Скрыт' : 'Stl') : isRu ? 'Атлет' : 'Ath',
      value: formatSignedModifier(sk.totalModifier),
      formula: formatCheckFormula(sk.totalModifier),
      kind: 'skill',
      check: statisticCheck(slug),
      icon: STAT_VISUALS[slug].icon,
      color: STAT_VISUALS[slug].color,
      clickable: true,
      tooltip: formatInspectorTooltip(lbl, sk.totalModifier, sk.inspector.appliedModifiers, locale),
    };
  });

  const points = headerPoints(actor, viewer.getSetting);
  const pointNames = pointTexts(points.slug, locale);
  const focusObj = (attrs.focusPoints as { value?: number; max?: number } | undefined) ?? {
    value: 0,
    max: 0,
  };
  const resources: TokenHudResourceCounter[] = [
    {
      id: 'hero-points',
      label: pointNames.name,
      value: points.value,
      max: points.max,
      icon: pointNames.icon,
      tone: 'accent',
      actionId: 'cycle-hero-point',
      tooltip: pointNames.name,
    },
  ];
  if (Number(focusObj.max ?? 0) > 0) {
    resources.push({
      id: 'focus-points',
      label: isRu ? 'Фокус' : 'Focus',
      value: Number(focusObj.value ?? 0),
      max: Number(focusObj.max ?? 0),
      icon: 'zap',
      tone: 'info',
      actionId: 'cycle-focus-point',
    });
  }

  const dyingVal = Number(conds.dying ?? 0);
  const woundedVal = Number(conds.wounded ?? 0);
  const doomedVal = Number(conds.doomed ?? 0);
  const dyingInfo = {
    value: dyingVal,
    max: getDyingDeathThreshold(doomedVal, d.dying.max),
    wounded: woundedVal,
    doomed: doomedVal,
  };

  const equippedShield = actor.items.find(
    (it) =>
      it.type === 'shield' &&
      ((it.system as Record<string, unknown>).equipped === true ||
        (it.system as Record<string, unknown>).carryType === 'held'),
  );
  const shieldInfo = d.shield
    ? {
        current: d.shield.hp,
        max: d.shield.maxHp,
        acBonus: d.shield.acBonus,
        hardness: d.shield.hardness,
        raised: d.shield.raised,
        broken: d.shield.broken,
      }
    : equippedShield
      ? (() => {
          const s = equippedShield.system as Record<string, unknown>;
          const shp = (s.hp as { value?: number; max?: number } | undefined) ?? {};
          const cur = Number(shp.value ?? 20);
          const max = Math.max(1, Number(shp.max ?? 20));
          return {
            current: cur,
            max,
            acBonus: Number(s.acBonus ?? 2),
            hardness: Number(s.hardness ?? 5),
            raised: Boolean(s.raised),
            broken: cur <= Math.floor(max / 2),
          };
        })()
      : null;

  const toggles: TokenHudToggle[] = [];
  if (equippedShield) {
    const sSys = equippedShield.system as Record<string, unknown>;
    toggles.push({
      id: 'toggle-raise-shield',
      label: isRu ? 'Поднять щит' : 'Raise Shield',
      active: Boolean(sSys.raised),
      icon: 'shield',
      tooltip: isRu
        ? `Поднять щит (+${shieldInfo?.acBonus ?? 2} КБ обст.)`
        : `Raise Shield (+${shieldInfo?.acBonus ?? 2} circumstance AC)`,
    });
  }
  toggles.push({
    id: 'toggle-take-cover',
    label: isRu ? 'Укрытие' : 'Take Cover',
    active: Boolean(togglesMap['take-cover']),
    icon: 'brick-wall',
    tooltip: isRu ? 'Укрытие (+2 КБ / Реакция)' : 'Take Cover (+2 AC / Reflex)',
  });

  // --- Drawer 1: Actions (toggles, stances, blasts, strikes, actions; skill actions live in Skills) ---
  const combatStateItems: TokenHudDrawerItem[] = toggles.map((tog) => ({
    id: `hud-tog-${tog.id}`,
    label: tog.label,
    img: tog.id === 'toggle-raise-shield' ? './systems/pf2e/icons/actions/raise-a-shield.webp' : foundryActionIcon('1'),
    kind: 'toggle',
    actionId: tog.id,
    toggleActive: tog.active,
    actionGlyph: '1',
    proficient: true,
  }));

  const actionsDrawer: TokenHudDrawerGroup = {
    id: 'actions',
    label: isRu ? 'Действия' : 'Actions',
    icon: 'swords',
    columns: 2,
    sections: [
      { title: isRu ? 'Состояния боя' : 'Combat States', items: combatStateItems },
      buildRollOptionSection(actor, locale),
      buildStanceSection(actor, locale),
      buildBlastSection(actor, locale),
      buildStrikeSection(actor, locale, critRuleOf(viewer)),
      ...buildActionItemSections(actor, locale, true),
    ].filter((sec) => sec !== null),
  };

  const itemsDrawer = buildItemsDrawer(actor, locale, viewer.isGm === true, d.bulk);
  const spellsDrawer = buildSpellsDrawer(actor, locale);
  const skillsDrawer = buildSkillsDrawer(actor, locale, viewer);
  const featsDrawer = buildFeatsDrawer(actor, locale);
  const extrasDrawer = buildExtrasDrawer(actor, locale, viewer);

  const iwrFormatted = formatIwrList(d.iwr, locale);
  const sensesList = (d.senses ?? []).map((s) =>
    typeof s === 'string' ? s : s.range ? `${s.type} ${s.range} ${isRu ? 'фт' : 'ft'}` : s.type,
  );

  return {
    systemId: 'pf2e',
    actorType: 'character',
    subtitle,
    level,
    alliance: dispositionToAlliance(token.disposition),
    ac: {
      value: d.ac.totalModifier,
      tooltip: formatInspectorTooltip(
        isRu ? 'КБ' : 'AC',
        d.ac.totalModifier,
        d.ac.appliedModifiers,
        locale,
      ),
    },
    shield: shieldInfo,
    dying: dyingInfo,
    tempHp: d.tempHp,
    stamina: d.stamina ? { value: d.stamina.value, max: d.stamina.max } : null,
    resolve: d.stamina
      ? { value: resolvePoints(attrs, d.stamina.maxResolve), max: d.stamina.maxResolve, canSteel: hasSteelYourResolve(actor) }
      : null,
    speeds: buildSpeedsList(d.speeds as unknown as Record<string, unknown>, locale),
    perception,
    saves,
    quickSkills,
    infoBadges: buildInfoBadges(actor, iwrFormatted, sensesList, locale),
    resources,
    activeEffects: extractActiveEffects(actor, locale, viewer.worldTime),
    canRest: true,
    iwr: iwrFormatted,
    toggles,
    drawers: [actionsDrawer, itemsDrawer, spellsDrawer, skillsDrawer, featsDrawer, extrasDrawer],
  };
}

function buildNpcHud(
  token: TokenDocument,
  actor: ActorDocument,
  locale: 'ru' | 'en',
  viewer: TokenHudViewerContext,
): TokenHudModel {
  const isRu = locale === 'ru';
  const d = actor.system.derived as NpcDerivedData;
  const sys = actor.system as Record<string, unknown>;
  const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
  const speeds = buildSpeedsList(d.speeds as unknown as Record<string, unknown>, locale);

  const adjLabel =
    d.adjustment === 'elite'
      ? isRu ? 'Элитный' : 'Elite'
      : d.adjustment === 'weak'
        ? isRu ? 'Слабый' : 'Weak'
        : '';
  const subtitle = [
    isRu ? 'Существо' : 'Creature',
    adjLabel,
    `${isRu ? 'Ур.' : 'Lv.'} ${d.effectiveLevel}`,
  ]
    .filter(Boolean)
    .join(' · ');

  const perception: TokenHudStatPill = {
    id: 'perception',
    label: isRu ? 'Внимание' : 'Perception',
    shortLabel: isRu ? 'Вним' : 'Per',
    value: formatSignedModifier(d.perception.totalModifier),
    formula: formatCheckFormula(d.perception.totalModifier),
    kind: 'check',
    check: statisticCheck('perception'),
    icon: STAT_VISUALS.perception.icon,
    color: STAT_VISUALS.perception.color,
    clickable: true,
    tooltip: formatInspectorTooltip(
      isRu ? 'Внимание' : 'Perception',
      d.perception.totalModifier,
      d.perception.appliedModifiers,
      locale,
    ),
  };

  const saves: TokenHudStatPill[] = SAVE_TYPES.map((st) => {
    const rep = d.saves[st];
    const lbl = isRu ? SAVE_LABELS[st].ru : SAVE_LABELS[st].en;
    const short =
      st === 'fortitude'
        ? isRu ? 'Стойк' : 'Fort'
        : st === 'reflex'
          ? isRu ? 'Реакц' : 'Ref'
          : isRu ? 'Воля' : 'Will';
    return {
      id: `save-${st}`,
      label: lbl,
      shortLabel: short,
      value: formatSignedModifier(rep.totalModifier),
      formula: formatCheckFormula(rep.totalModifier),
      kind: 'save',
      check: statisticCheck(st),
      icon: STAT_VISUALS[st].icon,
      color: STAT_VISUALS[st].color,
      clickable: true,
      tooltip: formatInspectorTooltip(lbl, rep.totalModifier, rep.appliedModifiers, locale),
    };
  });

  const quickSkills: TokenHudStatPill[] = (['stealth', 'athletics'] as const).map((slug) => {
    const mod = getStatistic(actor, slug, locale)?.mod ?? 0;
    const def = SKILL_DEFINITIONS[slug];
    return {
      id: `npc-skill-${slug}`,
      label: isRu ? def.ru : def.en,
      shortLabel: slug === 'stealth' ? (isRu ? 'Скрыт' : 'Stl') : isRu ? 'Атлет' : 'Ath',
      value: formatSignedModifier(mod),
      formula: formatCheckFormula(mod),
      kind: 'skill',
      check: statisticCheck(slug),
      icon: STAT_VISUALS[slug].icon,
      color: STAT_VISUALS[slug].color,
      clickable: true,
    };
  });

  const actionSections = [
    buildNpcStrikeSection(actor, locale, critRuleOf(viewer)),
    buildRollOptionSection(actor, locale),
    ...buildActionItemSections(actor, locale, false),
  ].filter((sec) => sec !== null);
  const actionsDrawer: TokenHudDrawerGroup = {
    id: 'actions',
    label: isRu ? 'Действия' : 'Actions',
    icon: 'swords',
    columns: 2,
    disabled: actionSections.length === 0,
    sections: actionSections,
  };
  const itemsDrawer = buildItemsDrawer(actor, locale, viewer.isGm === true);
  const spellsDrawer = buildSpellsDrawer(actor, locale);
  const skillsDrawer = buildSkillsDrawer(actor, locale, viewer);
  const extrasDrawer = buildExtrasDrawer(actor, locale, viewer);

  const details = rec(sys.details);
  const iwrFormatted = formatIwrList(d.iwr, locale);
  const traitNames = d.traits.map((slug) => formatTraitLabel(slug, locale));
  const rawSenses = Array.isArray(attrs.senses) ? (attrs.senses as Array<string | { type?: string }>) : [];
  const sensesList = rawSenses.map((s) => (typeof s === 'string' ? s : String(s.type ?? ''))).filter(Boolean);

  return {
    systemId: 'pf2e',
    actorType: 'npc',
    subtitle,
    level: d.effectiveLevel,
    alliance: dispositionToAlliance(token.disposition),
    ac: {
      value: d.ac.totalModifier,
      tooltip: formatInspectorTooltip(
        isRu ? 'КБ' : 'AC',
        d.ac.totalModifier,
        d.ac.appliedModifiers,
        locale,
      ),
    },
    tempHp: num(rec(attrs.hp).temp),
    speeds,
    perception,
    saves,
    quickSkills,
    infoBadges: buildInfoBadges(actor, iwrFormatted, sensesList, locale),
    npcExtras: {
      recallKnowledgeDc: d.recallKnowledgeDC,
      recallKnowledgeTooltip: isRu
        ? `Вспомнить знания · КС ${d.recallKnowledgeDC} (клик — слепой бросок)`
        : `Recall Knowledge · DC ${d.recallKnowledgeDC} (click to roll blind)`,
      traitsTooltip: traitNames.length > 0 ? traitNames.join(', ') : isRu ? 'Трейты не указаны' : 'No traits',
      hasNotes: Boolean(details.blurb || details.publicNotes || (viewer.isGm && actor.gmNotes)),
      notes: {
        traits: traitNames,
        blurb: String(details.blurb ?? ''),
        publicNotes: String(details.publicNotes ?? ''),
        privateNotes: viewer.isGm ? actor.gmNotes : '',
      },
    },
    activeEffects: extractActiveEffects(actor, locale, viewer.worldTime),
    iwr: iwrFormatted,
    toggles: [
      {
        id: 'toggle-take-cover',
        label: isRu ? 'Укрытие' : 'Take Cover',
        active: Boolean((sys.rollOptionToggles as Record<string, boolean> | undefined)?.['take-cover']),
        icon: 'brick-wall',
      },
    ],
    drawers: [actionsDrawer, itemsDrawer, spellsDrawer, skillsDrawer, extrasDrawer],
  };
}

/** Counters and toggles of the main HUD panel. */
function handleStatusAction(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null {
  const { actor, prepared, t } = ctx;
  const [verb, arg = ''] = actionId.split(':') as [string, string?];
  const sys = cloneActorSystem(actor);
  const attrs = rec(sys.attributes);

  switch (verb) {
    case 'toggle-raise-shield': {
      const shield = actor.items.find(isReadyShield);
      if (!shield) return null;
      const raised = sysOf(shield).raised !== true;
      return {
        actorItemsPatch: replaceItem(actor, shield.id, { raised }),
        message: raised ? t('Щит поднят', 'Shield raised') : t('Щит опущен', 'Shield lowered'),
      };
    }
    case 'toggle-take-cover': {
      const toggles = rec(sys.rollOptionToggles);
      const next = toggles['take-cover'] !== true;
      sys.rollOptionToggles = { ...toggles, 'take-cover': next };
      return {
        actorSystemPatch: sys,
        message: next
          ? t('В укрытии (+2 КБ)', 'Taking Cover (+2 AC)')
          : t('Выход из укрытия', 'Left Cover'),
      };
    }
    case 'cycle-hero-point':
    case 'inc-hero-point':
    case 'dec-hero-point':
    case 'set-hero-point': {
      const points = headerPoints(actor, ctx.viewer.getSetting);
      const { value: cur, max } = points;
      const next =
        verb === 'set-hero-point'
          ? num(arg, cur)
          : verb === 'inc-hero-point'
            ? cur + 1
            : verb === 'dec-hero-point'
              ? cur - 1
              : cur >= max
                ? 0
                : cur + 1;
      sys.attributes = withPoints(attrs, points, next);
      return { actorSystemPatch: sys };
    }
    case 'inc-dying':
    case 'dec-dying':
    case 'inc-wounded':
    case 'dec-wounded': {
      const key = verb.endsWith('dying') ? 'dying' : 'wounded';
      const conditions = { ...rec(sys.conditions) };
      // Doomed lowers the dying value at which the character dies
      const limit = dyingLimitsOf(prepared).max;
      const max =
        key === 'dying' ? getDyingDeathThreshold(num(conditions.doomed), limit) : limit - 1;
      const next = num(conditions[key]) + (verb.startsWith('inc-') ? 1 : -1);
      if (next <= 0) delete conditions[key];
      else conditions[key] = Math.min(max, next);
      sys.conditions = conditions;
      return { actorSystemPatch: sys };
    }
    case 'cycle-focus-point':
    case 'inc-focus':
    case 'dec-focus':
    case 'set-focus':
    case 'refocus': {
      const pool = rec(attrs.focusPoints);
      const max = num(pool.max);
      if (max <= 0) return null;
      const cur = num(pool.value);
      const next =
        verb === 'set-focus'
          ? Math.max(0, Math.min(max, Math.trunc(num(arg, cur))))
          : verb === 'inc-focus' || verb === 'refocus'
          ? Math.min(max, cur + 1)
          : verb === 'dec-focus'
            ? Math.max(0, cur - 1)
            : cur <= 0
              ? max
              : cur - 1;
      sys.attributes = { ...attrs, focusPoints: { value: next, max } };
      return {
        actorSystemPatch: sys,
        message:
          verb === 'refocus' ? t(`Фокусировка: ${next}/${max}`, `Refocused: ${next}/${max}`) : undefined,
      };
    }
    case 'set-temp-hp': {
      if (!['character', 'npc', 'familiar'].includes(actor.type)) return null;
      sys.attributes = {
        ...attrs,
        hp: { ...rec(attrs.hp), temp: Math.max(0, Math.trunc(num(arg))) },
      };
      return { actorSystemPatch: sys };
    }
    case 'set-stamina': {
      if (actor.type !== 'character') return null;
      const { stamina } = prepared.system.derived as CharacterDerivedData;
      if (!stamina) return null;
      const value = Math.max(0, Math.min(stamina.max, Math.trunc(num(arg))));
      sys.attributes = { ...attrs, sp: { ...rec(attrs.sp), value } };
      return { actorSystemPatch: sys };
    }
    case 'set-resolve': {
      const { stamina } = (prepared.system.derived ?? {}) as Partial<CharacterDerivedData>;
      if (actor.type !== 'character' || !stamina) return null;
      const value = Math.max(0, Math.min(stamina.maxResolve, Math.trunc(num(arg))));
      sys.attributes = { ...attrs, resolve: { ...rec(attrs.resolve), value } };
      return { actorSystemPatch: sys };
    }
    case 'use-resolve': {
      const { stamina } = (prepared.system.derived ?? {}) as Partial<CharacterDerivedData>;
      if (actor.type !== 'character' || !stamina) return null;
      if (stamina.value >= stamina.max) {
        return { refused: true, message: t('Выносливость уже полная', 'Stamina is already full') };
      }
      const resolve = resolvePoints(attrs, stamina.maxResolve);
      if (resolve < 1) {
        return { refused: true, message: t('Не осталось очков решимости', 'No Resolve Points left') };
      }
      const steel = arg === 'steel';
      if (steel && !hasSteelYourResolve(actor)) return null;
      const value = steel
        ? Math.min(stamina.max, stamina.value + Math.floor(stamina.max / 2))
        : stamina.max;
      sys.attributes = {
        ...attrs,
        sp: { ...rec(attrs.sp), value },
        resolve: { ...rec(attrs.resolve), value: resolve - 1 },
      };
      const ratio = `${stamina.value}/${stamina.max}`;
      return {
        actorSystemPatch: sys,
        chatCard: {
          title: steel ? t('Собрать волю', 'Steel Your Resolve') : t('Передышка', 'Take a Breather'),
          content: steel
            ? t(
                `${actor.name}: выносливость ${ratio}. Тратит очко решимости и восстанавливает половину выносливости.`,
                `${actor.name} has ${ratio} SP, spends a Resolve Point and regains half their Stamina.`,
              )
            : t(
                `${actor.name}: выносливость ${ratio}. Тратит очко решимости и отдыхает 10 минут. Выносливость восстановлена.`,
                `${actor.name} has ${ratio} SP and spends a Resolve Point, taking a 10 minute breather. Stamina refreshed.`,
              ),
        },
      };
    }
    case 'set-alliance': {
      if (arg !== 'party' && arg !== 'opposition' && arg !== 'neutral') return null;
      return {
        tokenDispositionPatch:
          arg === 'party' ? 'friendly' : arg === 'opposition' ? 'hostile' : 'neutral',
      };
    }
    case 'cycle-alliance': {
      const next: TokenDocument['disposition'] =
        arg === 'party' ? 'neutral' : arg === 'neutral' ? 'hostile' : 'friendly';
      return {
        tokenDispositionPatch: next,
        message:
          next === 'friendly'
            ? t('Альянс: Партия', 'Alliance: Party')
            : next === 'hostile'
              ? t('Альянс: Противники', 'Alliance: Opposition')
              : t('Альянс: Нейтрал', 'Alliance: Neutral'),
      };
    }
    case 'roll-collision-damage': {
      if (actor.type !== 'vehicle') return null;
      const formula = String(rec(sys.details).collisionDamage ?? '');
      return formula
        ? {
            rollRequest: {
              label: `${t('Столкновение', 'Collision')}: ${actor.name}`,
              formula: collisionFormula(formula),
              kind: 'damage',
              damageType: 'bludgeoning',
            },
          }
        : null;
    }
    default:
      return null;
  }
}

/** Prepared data must never be written back into the document. */
function withoutDerived(result: TokenHudInteractionResult | null): TokenHudInteractionResult | null {
  if (!result?.actorItemsPatch) return result;
  return {
    ...result,
    actorItemsPatch: result.actorItemsPatch.map((it) => {
      if (sysOf(it).derived === undefined) return it;
      const system = { ...sysOf(it) };
      delete system.derived;
      return { ...it, system };
    }),
  };
}

const HANDLERS = [
  handleActionLink,
  handleCheckLink,
  handleDescribe,
  handleAlternates,
  handleEarnIncome,
  handleTreatWounds,
  handleSidebarAction,
  handleItemAction,
  handleItemCard,
  handlePersistentDamage,
  handleSpellAction,
  handleSkillAction,
  handleExtraAction,
] as const;

const prepare = (actor: ActorDocument): ActorDocument =>
  actor.system.derived !== undefined ? actor : preparePf2eActor(actor);

/**
 * Full PF2e HUD Model Provider (1-to-1 with Foundry VTT's `reonZ/pf2e-hud`)
 * registered strictly through `@delve/sdk` (`ctx.registerTokenHudProvider`).
 */

/** Resolve Points left; an actor that never spent any has them all. */
function resolvePoints(attrs: Record<string, unknown>, max: number): number {
  return Math.max(0, Math.min(max, num(rec(attrs.resolve).value, max)));
}

function hasSteelYourResolve(actor: ActorDocument): boolean {
  return actor.items.some(
    (it) => it.type === 'feat' && /steel your resolve|собрать волю/i.test(`${it.name} ${String(sysOf(it).slug ?? '').replace(/-/g, ' ')}`),
  );
}

function buildModel(
  token: TokenDocument,
  prepared: ActorDocument,
  locale: 'ru' | 'en',
  viewer: TokenHudViewerContext,
): TokenHudModel | null {
  switch (prepared.type) {
    case 'character':
      return buildCharacterHud(token, prepared, locale, viewer);
    case 'npc':
      return buildNpcHud(token, prepared, locale, viewer);
    case 'hazard':
      return buildHazardHud(token, prepared, locale, viewer);
    case 'vehicle':
      return buildVehicleHud(token, prepared, locale, viewer);
    case 'familiar':
      return buildFamiliarHud(token, prepared, locale, viewer);
    default:
      return null;
  }
}

/** Slugs stay in `traits` for the rules; the HUD shows the labels. */
function withTraitLabels(model: TokenHudModel, locale: 'ru' | 'en'): TokenHudModel {
  return {
    ...model,
    drawers: model.drawers?.map((drawer) => ({
      ...drawer,
      sections: drawer.sections.map((section) => ({
        ...section,
        items: section.items.map((item) =>
          item.traits?.length
            ? { ...item, traitLabels: item.traits.map((slug) => formatTraitLabel(slug, locale)) }
            : item,
        ),
      })),
    })),
  };
}

export const PF2E_TOKEN_HUD_PROVIDER: TokenHudModelProvider = {
  id: 'pf2e-hud-provider',

  traitLabel: (slug, locale) => formatTraitLabel(slug, locale),
  actionLink: pf2eActionLink,
  checkLink: pf2eCheckLink,
  damageLink: pf2eDamageLink,
  areaLink: pf2eAreaLink,
  quickRolls: (locale) =>
    [5, 11].map((dc) => ({
      text: String(dc),
      request: {
        label: locale === 'ru' ? `Чистая проверка, КС ${dc}` : `Flat Check DC ${dc}`,
        formula: '1d20',
        kind: 'check',
        dc,
        check: { action: 'flat-check' },
      },
    })),

  buildHudModel(token, actor, locale, viewer = {}): TokenHudModel | null {
    const model = actor && buildModel(token, prepare(actor), locale, viewer);
    if (!actor || !model) return null;
    return {
      ...withTraitLabels(model, locale),
      conditionDurations: conditionDurations(actor, locale, viewer.worldTime),
    };
  },

  onHudAction(actor, actionId, locale, viewer = {}): TokenHudInteractionResult | null {
    const effectResult = handleEffectAction(actor, actionId, locale);
    if (effectResult !== undefined) return withoutDerived(effectResult);
    const ctx: HudActionContext = {
      actor,
      prepared: prepare(actor),
      locale,
      viewer,
      t: (ru, en) => (locale === 'ru' ? ru : en),
    };
    for (const handle of HANDLERS) {
      const result = handle(ctx, actionId);
      if (result !== undefined) return withoutDerived(result);
    }
    return withoutDerived(handleStatusAction(ctx, actionId));
  },
};
