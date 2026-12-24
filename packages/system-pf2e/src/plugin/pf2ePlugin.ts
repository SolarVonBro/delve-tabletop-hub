import {
  createDocument,
  type ActorDocument,
  type ItemDocument,
  type TokenDocument,
} from '@delve/shared';
import type {
  DelvePluginManifest,
  GameSystemContext,
  GameSystemPlugin,
  SettingDefinition,
  SystemHudAction,
} from '@delve/sdk';
import {
  PF2E_I18N_EN,
  PF2E_I18N_RU,
  SAVE_LABELS,
  SAVE_TYPES,
  SKILL_SLUGS,
} from '../constants/index.js';
import {
  PF2E_RULE_KEY_DESCRIPTORS,
  PF2E_RULE_PRESET_TEMPLATES,
  validateRuleElementJson,
} from '../rules/elements/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';
import {
  PF2E_CORE_COMPENDIUM_ENTRIES,
  Pf2eBilingualCompendium,
  type Pf2eCompendiumEntry,
} from '../compendium/index.js';
import { PF2E_ACTOR_DEFINITIONS, PF2E_ITEM_DEFINITIONS } from '../schemas/index.js';
import {
  preparePf2eActor,
  preparePf2eItem,
  type CharacterDerivedData,
  type HazardDerivedData,
  type NpcDerivedData,
  resolveActorChange,
  tempHpMessage,
} from '../actors/index.js';

import { PF2E_DELVE_ACTOR_MAPPER } from '../delve/delveActorMapper.js';
import { PF2E_COMBAT_AUTOMATION } from '../combat/index.js';
import { PF2E_CONDITION_VISUALS, PF2E_DEAD_OVERLAY_VISUAL, resolvePf2eIcon } from '../icons/index.js';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import { PF2E_TOKEN_SYNC_PROVIDER } from '../tokens/pf2eTokenSync.js';

export const PF2E_SYSTEM_ID = 'delve.system.pf2e';
export const SYSTEM_PF2E_PACKAGE_VERSION = '1.16.0';

export const PF2E_SYSTEM_MANIFEST: DelvePluginManifest & { kind: 'system' } = {
  id: PF2E_SYSTEM_ID,
  name: 'Pathfinder 2e Remaster',
  version: SYSTEM_PF2E_PACKAGE_VERSION,
  kind: 'system',
  minCoreVersion: '0.9.0',
  description:
    'Полный движок Pathfinder 2e Remaster (RU + EN): 7 типов акторов, 23 типа предметов, TEML-профессии, Bulk/контейнеры, руны, модификаторы, селекторы, предикаты и Roll Inspector.',
  author: 'Delve Tabletop Hub',
  dependencies: {},
  conflicts: [],
  permissions: ['documents', 'ui', 'canvas', 'chat'],
  entry: './dist/index.js',
  languages: [],
};

/** PF2e world settings (variant rules and table options). Names and hints are i18n keys `pf2e.settings.*`. */
export const PF2E_WORLD_SETTINGS: readonly SettingDefinition<unknown>[] = [
  {
    key: 'proficiencyWithoutLevel',
    name: 'pf2e.settings.proficiencyWithoutLevel.name',
    hint: 'pf2e.settings.proficiencyWithoutLevel.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'automaticBonusProgression',
    name: 'pf2e.settings.automaticBonusProgression.name',
    hint: 'pf2e.settings.automaticBonusProgression.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'freeArchetype',
    name: 'pf2e.settings.freeArchetype.name',
    hint: 'pf2e.settings.freeArchetype.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'gradualAbilityBoosts',
    name: 'pf2e.settings.gradualAbilityBoosts.name',
    hint: 'pf2e.settings.gradualAbilityBoosts.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'stamina',
    name: 'pf2e.settings.stamina.name',
    hint: 'pf2e.settings.stamina.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'dualClass',
    name: 'pf2e.settings.dualClass.name',
    hint: 'pf2e.settings.dualClass.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'ancestryParagon',
    name: 'pf2e.settings.ancestryParagon.name',
    hint: 'pf2e.settings.ancestryParagon.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'mythic',
    name: 'pf2e.settings.mythic.name',
    hint: 'pf2e.settings.mythic.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'relics',
    name: 'pf2e.settings.relics.name',
    hint: 'pf2e.settings.relics.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'defaultHeroPoints',
    name: 'pf2e.settings.defaultHeroPoints.name',
    hint: 'pf2e.settings.defaultHeroPoints.hint',
    scope: 'world',
    type: 'number',
    default: 1,
    range: { min: 0, max: 3, step: 1 },
  },
  {
    key: 'metagameShowDcs',
    name: 'pf2e.settings.metagameShowDcs.name',
    hint: 'pf2e.settings.metagameShowDcs.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'metagameSecretChecks',
    name: 'pf2e.settings.metagameSecretChecks.name',
    hint: 'pf2e.settings.metagameSecretChecks.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'metagameSecretDamage',
    name: 'pf2e.settings.metagameSecretDamage.name',
    hint: 'pf2e.settings.metagameSecretDamage.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'metagameSecretCondition',
    name: 'pf2e.settings.metagameSecretCondition.name',
    hint: 'pf2e.settings.metagameSecretCondition.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'automateActionResults',
    name: 'pf2e.settings.automateActionResults.name',
    hint: 'pf2e.settings.automateActionResults.hint',
    scope: 'world',
    type: 'boolean',
    default: true,
  },
  {
    key: 'rulesBasedVision',
    name: 'pf2e.settings.rulesBasedVision.name',
    hint: 'pf2e.settings.rulesBasedVision.hint',
    scope: 'world',
    type: 'boolean',
    default: true,
  },
  {
    key: 'tokensAutoscale',
    name: 'pf2e.settings.tokensAutoscale.name',
    hint: 'pf2e.settings.tokensAutoscale.hint',
    scope: 'world',
    type: 'boolean',
    default: true,
  },
  {
    key: 'identifyMagicNotMatchingTraditionModifier',
    name: 'pf2e.settings.identifyMagicModifier.name',
    hint: 'pf2e.settings.identifyMagicModifier.hint',
    scope: 'world',
    type: 'select',
    default: '5',
    choices: {
      '0': 'pf2e.settings.identifyMagicModifier.choices.0',
      '2': 'pf2e.settings.identifyMagicModifier.choices.2',
      '5': 'pf2e.settings.identifyMagicModifier.choices.5',
      '10': 'pf2e.settings.identifyMagicModifier.choices.10',
    },
  },
  {
    key: 'partyVision',
    name: 'pf2e.settings.partyVision.name',
    hint: 'pf2e.settings.partyVision.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'removeExpiredEffects',
    name: 'pf2e.settings.removeExpiredEffects.name',
    hint: 'pf2e.settings.removeExpiredEffects.hint',
    scope: 'world',
    type: 'boolean',
    default: true,
  },
  {
    key: 'flankingDetection',
    name: 'pf2e.settings.flankingDetection.name',
    hint: 'pf2e.settings.flankingDetection.hint',
    scope: 'world',
    type: 'boolean',
    default: true,
  },
  {
    key: 'reachEnforcement',
    name: 'pf2e.settings.reachEnforcement.name',
    hint: 'pf2e.settings.reachEnforcement.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'actorsDeadAtZero',
    name: 'pf2e.settings.actorsDeadAtZero.name',
    hint: 'pf2e.settings.actorsDeadAtZero.hint',
    scope: 'world',
    type: 'select',
    default: 'both',
    choices: {
      neither: 'pf2e.settings.actorsDeadAtZero.choices.neither',
      npcsOnly: 'pf2e.settings.actorsDeadAtZero.choices.npcsOnly',
      both: 'pf2e.settings.actorsDeadAtZero.choices.both',
    },
  },
  {
    key: 'tokenSetsNameVisibility',
    name: 'pf2e.settings.tokenSetsNameVisibility.name',
    hint: 'pf2e.settings.tokenSetsNameVisibility.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'showEffectPanel',
    name: 'pf2e.settings.showEffectPanel.name',
    hint: 'pf2e.settings.showEffectPanel.hint',
    scope: 'client',
    type: 'boolean',
    default: true,
  },
  {
    key: 'distanceDisplay',
    name: 'pf2e.settings.distanceDisplay.name',
    hint: 'pf2e.settings.distanceDisplay.hint',
    scope: 'client',
    type: 'select',
    default: 'always',
    choices: {
      always: 'pf2e.settings.distanceDisplay.choices.always',
      encounters: 'pf2e.settings.distanceDisplay.choices.encounters',
      never: 'pf2e.settings.distanceDisplay.choices.never',
    },
  },
];

export interface CreatePf2ePluginOptions {
  /** Optional provider for resolving cross-actor references (Familiar -> Master, Party -> Members). */
  getWorldActors?: () => ReadonlyMap<string, ActorDocument> | readonly ActorDocument[];
  /** Optional extra PF2e compendium entries (e.g., full compiled Delve Wiki or Foundry JSON pack). */
  extraCompendiumEntries?: readonly Pf2eCompendiumEntry[];
}

function resolveInitiativeFormulaForActor(actor: ActorDocument | null): string {
  if (!actor) return '1d20';
  const prepared = actor.system.derived !== undefined ? actor : preparePf2eActor(actor);

  if (prepared.type === 'character') {
    const d = prepared.system.derived as CharacterDerivedData;
    return formatCheckFormula(d.initiativeModifier);
  }
  if (prepared.type === 'npc') {
    const d = prepared.system.derived as NpcDerivedData;
    return formatCheckFormula(d.perception.totalModifier);
  }
  if (prepared.type === 'hazard') {
    const d = prepared.system.derived as HazardDerivedData;
    return formatCheckFormula(d.stealthBonus);
  }
  return '1d20';
}

function buildHudActionsForPf2eActor(
  _token: TokenDocument,
  actor: ActorDocument | null,
): SystemHudAction[] {
  if (!actor) return [];
  const prepared = actor.system.derived !== undefined ? actor : preparePf2eActor(actor);
  const actions: SystemHudAction[] = [];
  const itemsById = new Map(actor.items.map((it) => [it.id, it]));

  if (prepared.type === 'character') {
    const d = prepared.system.derived as CharacterDerivedData;

    for (const strike of d.strikes) {
      const item = itemsById.get(strike.itemId);
      actions.push({
        id: `pf2e-strike-${strike.itemId}`,
        category: 'attacks',
        kind: 'strike',
        actorId: actor.id,
        itemId: strike.itemId,
        label: strike.name,
        img: resolvePf2eIcon(item?.img, 'weapon'),
        formula: formatCheckFormula(strike.attackModifier),
        damageFormula: strike.damage.formula,
        damageType: strike.damage.damageType,
        traits: strike.traits,
        subtitle: `${formatSignedModifier(strike.attackModifier)} · MAP ${strike.map[1]}/${strike.map[2]} · ${strike.damage.formula}`,
      });
    }

    // Actual spells owned by this actor (real spells, never fabricated!)
    for (const item of actor.items) {
      if (item.type !== 'spell') continue;
      const sys = item.system as Record<string, unknown>;
      const rank = typeof sys.rank === 'number' ? sys.rank : 1;
      const isCantrip = Boolean(sys.isCantrip);
      const dmgFormula = typeof sys.damageFormula === 'string' ? sys.damageFormula : undefined;
      const dmgType = typeof sys.damageType === 'string' ? sys.damageType : undefined;
      const desc = typeof sys.description === 'string' ? sys.description : undefined;
      const sc = d.spellcasting[0];
      actions.push({
        id: `pf2e-spell-${item.id}`,
        category: 'spells',
        kind: 'spell',
        actorId: actor.id,
        itemId: item.id,
        label: item.name,
        img: resolvePf2eIcon(item.img, 'spell'),
        formula: sc?.spellAttack.formula,
        damageFormula: dmgFormula,
        damageType: dmgType,
        description: desc,
        subtitle: isCantrip
          ? `Заговор · ${dmgFormula ?? 'Заклинание'}`
          : `Ранг ${rank}${dmgFormula ? ` · ${dmgFormula}` : ''}`,
      });
    }

    // Consumables & usable actions owned by this actor
    for (const item of actor.items) {
      if (item.type !== 'consumable' && item.type !== 'action') continue;
      const sys = item.system as Record<string, unknown>;
      const qty = typeof sys.quantity === 'number' ? sys.quantity : 1;
      if (item.type === 'consumable' && qty <= 0) continue;
      actions.push({
        id: `pf2e-item-${item.id}`,
        category: item.type === 'consumable' ? 'items' : 'actions',
        kind: item.type === 'consumable' ? 'item' : 'action',
        actorId: actor.id,
        itemId: item.id,
        label: item.name,
        img: resolvePf2eIcon(item.img, item.type),
        description: typeof sys.description === 'string' ? sys.description : undefined,
        subtitle: item.type === 'consumable' ? `×${qty}` : undefined,
      });
    }

    actions.push({
      id: 'pf2e-perception',
      category: 'skills',
      kind: 'skill',
      actorId: actor.id,
      label: 'Внимание',
      img: resolvePf2eIcon(null, 'perception'),
      formula: d.perception.formula,
      subtitle: `${formatSignedModifier(d.perception.totalModifier)} (КС ${d.perception.dc})`,
    });

    for (const save of SAVE_TYPES) {
      const rep = d.saves[save];
      actions.push({
        id: `pf2e-save-${save}`,
        category: 'actions',
        kind: 'save',
        actorId: actor.id,
        label: SAVE_LABELS[save].ru,
        img: resolvePf2eIcon(null, 'save'),
        formula: rep.formula,
        subtitle: formatSignedModifier(rep.totalModifier),
      });
    }

    for (const slug of SKILL_SLUGS) {
      const sk = d.skills[slug];
      if (sk.rank === 0) continue;
      actions.push({
        id: `pf2e-skill-${slug}`,
        category: 'skills',
        kind: 'skill',
        actorId: actor.id,
        label: sk.labelRu,
        img: resolvePf2eIcon(null, 'skill'),
        formula: sk.inspector.formula,
        subtitle: formatSignedModifier(sk.totalModifier),
      });
    }

    for (const lore of d.loreSkills) {
      actions.push({
        id: `pf2e-lore-${lore.slug}`,
        category: 'skills',
        kind: 'skill',
        actorId: actor.id,
        label: lore.labelRu,
        img: resolvePf2eIcon(null, 'lore'),
        formula: lore.inspector.formula,
        subtitle: formatSignedModifier(lore.totalModifier),
      });
    }
  } else if (prepared.type === 'npc') {
    const d = prepared.system.derived as NpcDerivedData;
    for (const strike of d.strikes) {
      const item = itemsById.get(strike.itemId);
      actions.push({
        id: `pf2e-npc-strike-${strike.itemId}`,
        category: 'attacks',
        kind: 'strike',
        actorId: actor.id,
        itemId: strike.itemId,
        label: strike.name,
        img: resolvePf2eIcon(item?.img, 'melee'),
        formula: formatCheckFormula(strike.attackModifier),
        damageFormula: strike.damageRolls[0]?.damage,
        damageType: strike.damageRolls[0]?.damageType,
        traits: strike.traits,
        subtitle: `${formatSignedModifier(strike.attackModifier)} · ${strike.damageRolls[0]?.damage ?? ''}`,
      });
    }
    actions.push({
      id: 'pf2e-npc-perception',
      category: 'skills',
      kind: 'skill',
      actorId: actor.id,
      label: 'Внимание',
      img: resolvePf2eIcon(null, 'perception'),
      formula: d.perception.formula,
      subtitle: formatSignedModifier(d.perception.totalModifier),
    });
    for (const save of SAVE_TYPES) {
      actions.push({
        id: `pf2e-npc-save-${save}`,
        category: 'actions',
        kind: 'save',
        actorId: actor.id,
        label: SAVE_LABELS[save].ru,
        img: resolvePf2eIcon(null, 'save'),
        formula: d.saves[save].formula,
        subtitle: formatSignedModifier(d.saves[save].totalModifier),
      });
    }
  }

  return actions;
}

/**
 * Official Pathfinder 2e Remaster `GameSystemPlugin` registered strictly through `@delve/sdk`.
 * Core packages and `apps/client` never import `@delve/system-pf2e` directly.
 */
export function createPf2eSystemPlugin(options: CreatePf2ePluginOptions = {}): GameSystemPlugin {
  return {
    manifest: PF2E_SYSTEM_MANIFEST,

    activate(ctx: GameSystemContext): void {
      // 1. Bilingual RU + EN i18n bundles
      ctx.registerI18n('ru', PF2E_I18N_RU);
      ctx.registerI18n('en', PF2E_I18N_EN);

      // 2. World Settings (PF2e Remaster Variant Rules & defaults)
      ctx.registerWorldSettings(PF2E_WORLD_SETTINGS);

      // 3. All 7 PF2e Actor Types
      for (const actorDef of PF2E_ACTOR_DEFINITIONS) {
        ctx.defineActorType(actorDef);
      }

      // 4. All 23 PF2e Item Types
      for (const itemDef of PF2E_ITEM_DEFINITIONS) {
        ctx.defineItemType(itemDef);
      }

      // 5. Derived Data Pipeline (respects live world settings for PWL, ABP, Stamina & Dual Class)
      const prepareActor = (actor: ActorDocument): ActorDocument =>
        preparePf2eActor(actor, {
          proficiencyWithoutLevel: Boolean(ctx.getSetting<boolean>('proficiencyWithoutLevel')),
          automaticBonusProgression: Boolean(
            ctx.getSetting<boolean>('automaticBonusProgression'),
          ),
          stamina: Boolean(ctx.getSetting<boolean>('stamina')),
          dualClass: Boolean(ctx.getSetting<boolean>('dualClass')),
          worldActors: options.getWorldActors?.(),
        });
      ctx.registerDataPipeline({
        prepareActorData: prepareActor,
        onActorChanged: (before, after) => {
          const change = resolveActorChange(before, after, prepareActor);
          if (!change) return null;
          const { hp, tempGain } = change;
          return {
            systemPatch: { attributes: { hp } },
            messages: tempGain
              ? [
                  {
                    ru: tempHpMessage(after.name, tempGain, 'ru'),
                    en: tempHpMessage(after.name, tempGain, 'en'),
                  },
                ]
              : [],
          };
        },
        prepareItemData: (item: ItemDocument, parentActor?: ActorDocument | null) =>
          preparePf2eItem(item, parentActor),
      });

      // 6. PF2e Grid & Drag Ruler Rules (5-10-5 diagonals, 3-action color bands)
      ctx.registerGridRules({
        gridDistanceRule: '5-10-5',
        defaultGridDistance: 5,
        defaultUnits: 'ft',
        actionCostBands: [
          { actions: 1, color: '#4ea86d', multiplier: 1 },
          { actions: 2, color: '#c9b07a', multiplier: 2 },
          { actions: 3, color: '#d4784a', multiplier: 3 },
        ],
      });

      // 7. PF2e Combat Hooks (Perception/Skill initiative, NPC-first tie-breaker)
      ctx.registerCombatHooks({
        initiativeFormula: resolveInitiativeFormulaForActor,
        tieBreaker: 'npc-first',
      });

      // 8. PF2e Sheets descriptors for all 7 actor types & items
      for (const actorDef of PF2E_ACTOR_DEFINITIONS) {
        ctx.registerSheet({
          id: `pf2e-sheet-actor-${actorDef.type}`,
          documentType: 'Actor',
          types: [actorDef.type],
          label: `Лист PF2e: ${actorDef.label}`,
          isDefault: true,
        });
      }
      ctx.registerSheet({
        id: 'pf2e-sheet-item-default',
        documentType: 'Item',
        label: 'Лист предмета PF2e',
        isDefault: true,
      });

      // 9. PF2e Token Action HUD Provider + Full PF2e HUD Model Provider
      ctx.registerHudProvider({
        id: 'pf2e-core-hud',
        getActionsForToken: buildHudActionsForPf2eActor,
      });
      ctx.registerTokenHudProvider(PF2E_TOKEN_HUD_PROVIDER);
      ctx.registerTokenSyncProvider(PF2E_TOKEN_SYNC_PROVIDER);

      // 9b. Official foundryvtt/pf2e color icons & all 42 condition visuals (Phase 25)
      ctx.registerConditionVisuals([...PF2E_CONDITION_VISUALS, PF2E_DEAD_OVERLAY_VISUAL]);
      ctx.registerIconResolver({
        resolveIcon: (img, category) => resolvePf2eIcon(img, category),
      });

      // 9c. Live PF2e Combat Automation (Flanking, Cover, Flat Checks, IWR, Shield Block, Turn Hooks, Hero Points)
      ctx.registerCombatAutomation(PF2E_COMBAT_AUTOMATION);

      // 10. Delve Platform autosync (Phase 13): NPC Studio statblocks and wiki characters → PF2e actors
      ctx.registerDelveActorMapper(PF2E_DELVE_ACTOR_MAPPER);

      // 11. PF2e Visual Rule Element Constructor (all 41 keys + 1-click presets + JSON validator)
      ctx.registerRuleBuilderConfig({
        systemId: PF2E_SYSTEM_ID,
        titleRu: 'Конструктор Rule Elements (PF2e Remaster — 38 ключей)',
        keys: PF2E_RULE_KEY_DESCRIPTORS,
        templates: PF2E_RULE_PRESET_TEMPLATES,
        validateRule: validateRuleElementJson,
      });

      // 11. Built-in Bilingual PF2e Remaster Compendium Packs (RU + EN)
      const compendium = new Pf2eBilingualCompendium([
        ...PF2E_CORE_COMPENDIUM_ENTRIES,
        ...(options.extraCompendiumEntries ?? []),
      ]);

      const itemEntries = compendium.toGlobalSearchEntries('pf2e-remaster-items', 'Item');
      const itemsPack = createDocument(
        'CompendiumPack',
        {
          label: 'PF2e Remaster: Предметы, Заклинания, Черты и Классы (RU/EN)',
          documentType: 'Item',
          system: PF2E_SYSTEM_ID,
          packageId: PF2E_SYSTEM_ID,
          locked: true,
          entryCount: itemEntries.length,
        },
        { id: 'pf2e-remaster-items' },
      );
      ctx.registerCompendiumPack({ pack: itemsPack, entries: itemEntries });

      const actorEntries = compendium.toGlobalSearchEntries('pf2e-remaster-actors', 'Actor');
      const actorsPack = createDocument(
        'CompendiumPack',
        {
          label: 'PF2e Remaster: Бестиарий, Опасности и Транспорт (RU/EN)',
          documentType: 'Actor',
          system: PF2E_SYSTEM_ID,
          packageId: PF2E_SYSTEM_ID,
          locked: true,
          entryCount: actorEntries.length,
        },
        { id: 'pf2e-remaster-actors' },
      );
      ctx.registerCompendiumPack({ pack: actorsPack, entries: actorEntries });
    },
  };
}
