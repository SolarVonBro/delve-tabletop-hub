import type { ActorDocument, TokenDocument } from '@delve/shared';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudDrawerSection,
  TokenHudModel,
  TokenHudStatPill,
  TokenHudViewerContext,
} from '@delve/sdk';
import type {
  FamiliarDerivedData,
  HazardDerivedData,
  VehicleDerivedData,
} from '../actors/index.js';
import { SAVE_LABELS, SAVE_TYPES, condenseSenses, senseLabel } from '../constants/index.js';
import { getDyingDeathThreshold } from '../combat/dying.js';
import {
  buildActionItemSections,
  buildNpcStrikeSection,
  buildRollOptionSection,
} from './actions.js';
import { extractActiveEffects } from './effects.js';
import { buildExtrasDrawer } from './extras.js';
import { buildItemsDrawer } from './items.js';
import { critRuleOf, foundryActionIcon, num, rec, text, type HudLocale } from './shared.js';
import { buildSkillsDrawer } from './skills.js';
import {
  buildInfoBadges,
  buildSpeedsList,
  dispositionToAlliance,
  flatStatPill,
  formatInspectorTooltip,
  formatIwrList,
  statisticPill,
} from './statBlock.js';

/** HUD models of hazards, vehicles and familiars (`pf2e-hud` `src/hud/base/advanced.ts` and `statistics`). */

const levelText = (level: number, locale: HudLocale): string =>
  `${locale === 'ru' ? 'Ур.' : 'Lv.'} ${level}`;

const card = (
  id: string,
  label: string,
  description: string,
  extra: Partial<TokenHudDrawerItem> = {},
): TokenHudDrawerItem => ({
  id,
  label,
  description,
  img: foundryActionIcon('P'),
  kind: 'action',
  proficient: true,
  ...extra,
});

function actionsDrawer(
  sections: readonly TokenHudDrawerSection[],
  locale: HudLocale,
): TokenHudDrawerGroup {
  const filled = sections.filter((sec) => sec.items.length > 0);
  return {
    id: 'actions',
    label: locale === 'ru' ? 'Действия' : 'Actions',
    icon: 'swords',
    columns: 2,
    disabled: filled.length === 0,
    sections: filled,
  };
}

export function buildHazardHud(
  token: TokenDocument,
  actor: ActorDocument,
  locale: HudLocale,
  viewer: TokenHudViewerContext,
): TokenHudModel {
  const ru = locale === 'ru';
  const t = (r: string, e: string): string => (ru ? r : e);
  const d = actor.system.derived as HazardDerivedData;
  const strikes = buildNpcStrikeSection(actor, locale, critRuleOf(viewer));
  const details = rec(actor.system.details);
  const iwr = formatIwrList(d.iwr, locale);

  // How the hazard works and is disabled is known to the GM only
  const gmItems: TokenHudDrawerItem[] = [];
  if (viewer.isGm === true) {
    if (text(details.disable)) {
      gmItems.push(card('hazard-disable', t('Обезвреживание', 'Disable'), text(details.disable)));
    }
    if (text(details.routine)) {
      gmItems.push(card('hazard-routine', t('Порядок действий', 'Routine'), text(details.routine)));
    }
    if (text(details.reset)) {
      gmItems.push(card('hazard-reset', t('Перезарядка', 'Reset'), text(details.reset)));
    }
  }

  const stealthPill = statisticPill(actor, 'stealth', locale);
  return {
    systemId: 'pf2e',
    actorType: 'hazard',
    subtitle: `${d.isComplex ? t('Сложная опасность', 'Complex Hazard') : t('Опасность', 'Hazard')} · ${levelText(d.level, locale)}`,
    level: d.level,
    alliance: dispositionToAlliance(token.disposition),
    ...(d.ac ? { ac: { value: d.ac.totalModifier } } : {}),
    hardness: d.hardness,
    saves: SAVE_TYPES.flatMap((st) => statisticPill(actor, st, locale) ?? []),
    quickSkills: stealthPill ? [stealthPill] : [],
    activeEffects: extractActiveEffects(actor, locale, viewer.worldTime, viewer.isGm === true),
    iwr,
    drawers: [
      actionsDrawer(
        [
          strikes ?? { title: '', items: [] },
          ...buildActionItemSections(actor, locale, false),
          { title: t('Устройство опасности', 'Hazard Details'), items: gmItems },
        ],
        locale,
      ),
    ],
  };
}

export function buildVehicleHud(
  token: TokenDocument,
  actor: ActorDocument,
  locale: HudLocale,
  viewer: TokenHudViewerContext,
): TokenHudModel {
  const t = (r: string, e: string): string => (locale === 'ru' ? r : e);
  const d = actor.system.derived as VehicleDerivedData;
  const details = rec(actor.system.details);
  const fortPill =
    statisticPill(actor, 'fortitude', locale) ??
    flatStatPill('fortitude', d.fortitude, SAVE_LABELS.fortitude[locale], locale);
  const rollOptionsSection = buildRollOptionSection(actor, locale);
  const iwr = formatIwrList(d.iwr, locale);
  return {
    systemId: 'pf2e',
    actorType: 'vehicle',
    subtitle: `${t('Транспорт', 'Vehicle')} · ${levelText(d.level, locale)}`,
    level: d.level,
    alliance: dispositionToAlliance(token.disposition),
    ac: {
      value: d.ac,
      tooltip: formatInspectorTooltip(t('КБ', 'AC'), d.ac, d.acReport.appliedModifiers, locale),
    },
    hardness: d.hardness,
    tempHp: d.tempHp,
    speeds: buildSpeedsList(d.speeds, locale),
    saves: [fortPill],
    activeEffects: extractActiveEffects(actor, locale, viewer.worldTime, viewer.isGm === true),
    iwr,
    drawers: [
      actionsDrawer(
        [
          ...(rollOptionsSection ? [rollOptionsSection] : []),
          {
            title: t('Управление', 'Piloting'),
            items: [
              card(
                'vehicle-piloting',
                t('Проверка управления', 'Piloting Check'),
                text(details.crew),
                {
                  subtitle: d.pilotingCheck
                    ? `${d.pilotingCheck} · ${t('КС', 'DC')} ${d.pilotingDC}`
                    : `${t('КС', 'DC')} ${d.pilotingDC}`,
                },
              ),
              card('vehicle-collision', t('Столкновение', 'Collision'), '', {
                subtitle: `${SAVE_LABELS.reflex[locale]} ${t('КС', 'DC')} ${d.collisionDC}`,
                chipRows: d.collisionDamage
                  ? [
                      {
                        id: 'damage',
                        chips: [
                          {
                            id: 'collision-damage',
                            label: d.collisionDamage,
                            actionId: 'roll-collision-damage',
                            tone: 'damage',
                          },
                        ],
                      },
                    ]
                  : undefined,
              }),
            ],
          },
          ...buildActionItemSections(actor, locale, false),
        ],
        locale,
      ),
      buildItemsDrawer(actor, locale, viewer.isGm === true),
    ],
  };
}

export function buildFamiliarHud(
  token: TokenDocument,
  actor: ActorDocument,
  locale: HudLocale,
  viewer: TokenHudViewerContext,
): TokenHudModel {
  const t = (r: string, e: string): string => (locale === 'ru' ? r : e);
  const d = actor.system.derived as FamiliarDerivedData;
  const conds = rec(actor.system.conditions);
  const dyingVal = num(conds.dying);
  const woundedVal = num(conds.wounded);
  const doomedVal = num(conds.doomed);
  const iwr = formatIwrList(d.iwr, locale);
  const senses = condenseSenses(d.senses).map((s) => senseLabel(s, locale));
  const pills = (slugs: ReadonlyArray<Parameters<typeof statisticPill>[1]>): TokenHudStatPill[] =>
    slugs.flatMap((slug) => statisticPill(actor, slug, locale) ?? []);
  const rollOptionsSection = buildRollOptionSection(actor, locale);
  return {
    systemId: 'pf2e',
    actorType: 'familiar',
    subtitle: [t('Фамильяр', 'Familiar'), d.masterName ?? '', levelText(d.level, locale)]
      .filter(Boolean)
      .join(' · '),
    level: d.level,
    alliance: dispositionToAlliance(token.disposition),
    ac: {
      value: d.ac.dc,
      tooltip: formatInspectorTooltip(t('КБ', 'AC'), d.ac.dc, d.ac.appliedModifiers, locale),
    },
    dying: {
      value: dyingVal,
      max: getDyingDeathThreshold(doomedVal, d.dying.max),
      wounded: woundedVal,
      doomed: doomedVal,
    },
    tempHp: d.tempHp,
    speeds: buildSpeedsList(d.speeds, locale),
    perception: statisticPill(actor, 'perception', locale),
    saves: pills(SAVE_TYPES),
    quickSkills: pills(['stealth', 'athletics']),
    infoBadges: buildInfoBadges(actor, iwr, senses, locale),
    activeEffects: extractActiveEffects(actor, locale, viewer.worldTime, viewer.isGm === true),
    iwr,
    drawers: [
      actionsDrawer(
        [
          ...(rollOptionsSection ? [rollOptionsSection] : []),
          ...buildActionItemSections(actor, locale, false),
        ],
        locale,
      ),
      buildSkillsDrawer(actor, locale, viewer),
      buildExtrasDrawer(actor, locale, viewer),
    ],
  };
}
