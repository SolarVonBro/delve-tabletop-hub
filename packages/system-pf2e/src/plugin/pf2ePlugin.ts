import { readFeatSettings } from '../feats/index.js';
import { PF2E_CALENDARS } from '../world/calendars.js';
import { USER_ROLES, createDocument, type ActorDocument, type ItemDocument } from '@delve/shared';
import type {
  DelvePluginManifest,
  EncounterView,
  PlaceView,
  GameSystemContext,
  GameSystemPlugin,
  SettingDefinition,
} from '@delve/sdk';
import { LANGUAGE_LABELS, PF2E_I18N_EN, PF2E_I18N_RU } from '../constants/index.js';
import {
  excludedFromInitiative,
  initiativeRoll,
  initiativeStatistics,
} from '../checks/initiative.js';
import {
  PF2E_CORE_COMPENDIUM_ENTRIES,
  Pf2eBilingualCompendium,
  type Pf2eCompendiumEntry,
} from '../compendium/index.js';
import { PF2E_ACTOR_DEFINITIONS, PF2E_ITEM_DEFINITIONS } from '../schemas/index.js';
import {
  pf2eActorView,
  preparePf2eActor,
  preparePf2eItem,
  livePreparation,
  setLivePreparation,
  actorChangeEffects,
} from '../actors/index.js';

import { PF2E_DELVE_ACTOR_MAPPER } from '../delve/delveActorMapper.js';
import { PF2E_DAMAGE_VOCABULARY } from '../damage/index.js';
import { PF2E_COMBAT_AUTOMATION } from '../combat/index.js';
import { createActorItemsProvider } from '../creation/index.js';
import { analyzeEncounter, describeEncounter } from '../combat/encounterMetrics.js';
import {
  PF2E_CONDITION_VISUALS,
  PF2E_DEAD_OVERLAY_VISUAL,
  resolvePf2eIcon,
} from '../icons/index.js';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import {
  PF2E_REGION_BEHAVIORS,
  PF2E_SCENE_FIELDS,
  followsVisionRules,
} from '../scene/environment.js';
import { PF2E_TOKEN_SYNC_PROVIDER, doorReachFt } from '../tokens/pf2eTokenSync.js';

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
    key: 'minimumRulesUI',
    name: 'pf2e.settings.minimumRulesUI.name',
    hint: 'pf2e.settings.minimumRulesUI.hint',
    scope: 'world',
    type: 'select',
    default: String(USER_ROLES.ASSISTANT),
    choices: Object.fromEntries(
      [USER_ROLES.PLAYER, USER_ROLES.TRUSTED, USER_ROLES.ASSISTANT, USER_ROLES.GM].map((role) => [
        role,
        `pf2e.settings.minimumRulesUI.choices.${role}`,
      ]),
    ),
  },
  {
    key: 'mythic',
    name: 'pf2e.settings.mythic.name',
    hint: 'pf2e.settings.mythic.hint',
    scope: 'world',
    type: 'select',
    default: 'disabled',
    choices: {
      disabled: 'pf2e.settings.mythic.choices.disabled',
      enabled: 'pf2e.settings.mythic.choices.enabled',
      'variant-tiers': 'pf2e.settings.mythic.choices.variant-tiers',
    },
  },
  {
    key: 'campaignFeats',
    name: 'pf2e.settings.campaignFeats.name',
    hint: 'pf2e.settings.campaignFeats.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'commonLanguage',
    name: 'pf2e.settings.commonLanguage.name',
    hint: 'pf2e.settings.commonLanguage.hint',
    scope: 'world',
    type: 'select',
    default: 'taldane',
    choices: Object.fromEntries(
      ['none', ...Object.keys(LANGUAGE_LABELS)]
        .filter((slug) => slug !== 'common')
        .map((slug) => [slug, `pf2e.settings.commonLanguage.choices.${slug}`]),
    ),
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
    key: 'metagameShowResults',
    name: 'pf2e.settings.metagameShowResults.name',
    hint: 'pf2e.settings.metagameShowResults.hint',
    scope: 'world',
    type: 'boolean',
    default: true,
  },
  {
    key: 'metagameShowBreakdowns',
    name: 'pf2e.settings.metagameShowBreakdowns.name',
    hint: 'pf2e.settings.metagameShowBreakdowns.hint',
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
    key: 'showPartyStats',
    name: 'pf2e.settings.showPartyStats.name',
    hint: 'pf2e.settings.showPartyStats.hint',
    scope: 'world',
    type: 'boolean',
    default: true,
  },
  {
    key: 'activeParty',
    name: 'pf2e.settings.activeParty.name',
    hint: 'pf2e.settings.activeParty.hint',
    scope: 'world',
    type: 'string',
    default: '',
    hidden: true,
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
    key: 'iwr',
    name: 'pf2e.settings.iwr.name',
    hint: 'pf2e.settings.iwr.hint',
    scope: 'world',
    type: 'boolean',
    default: true,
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
    key: 'encumbrance',
    name: 'pf2e.settings.encumbrance.name',
    hint: 'pf2e.settings.encumbrance.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'critRule',
    name: 'pf2e.settings.critRule.name',
    hint: 'pf2e.settings.critRule.hint',
    scope: 'world',
    type: 'select',
    default: 'doubledamage',
    choices: {
      doubledamage: 'pf2e.settings.critRule.choices.doubledamage',
      doubledice: 'pf2e.settings.critRule.choices.doubledice',
    },
  },
  {
    key: 'automaticFlatChecks',
    name: 'pf2e.settings.automaticFlatChecks.name',
    hint: 'pf2e.settings.automaticFlatChecks.hint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    key: 'lootableNPCs',
    name: 'pf2e.settings.lootableNPCs.name',
    hint: 'pf2e.settings.lootableNPCs.hint',
    scope: 'world',
    type: 'boolean',
    default: true,
  },
  {
    key: 'reachEnforcement',
    name: 'pf2e.settings.reachEnforcement.name',
    hint: 'pf2e.settings.reachEnforcement.hint',
    scope: 'world',
    type: 'set',
    default: ['doors'],
    choices: {
      corpses: 'pf2e.settings.reachEnforcement.choices.corpses',
      doors: 'pf2e.settings.reachEnforcement.choices.doors',
      loot: 'pf2e.settings.reachEnforcement.choices.loot',
      merchants: 'pf2e.settings.reachEnforcement.choices.merchants',
    },
  },
  {
    key: 'statusEffectShowCombatMessage',
    name: 'pf2e.settings.statusEffectShowCombatMessage.name',
    hint: 'pf2e.settings.statusEffectShowCombatMessage.hint',
    scope: 'world',
    type: 'boolean',
    default: true,
    combat: true,
  },
  {
    key: 'turnAutomation',
    name: 'pf2e.settings.turnAutomation.name',
    hint: 'pf2e.settings.turnAutomation.hint',
    scope: 'world',
    type: 'boolean',
    default: true,
    combat: true,
  },
  {
    key: 'deathIcon',
    name: 'pf2e.settings.deathIcon.name',
    hint: 'pf2e.settings.deathIcon.hint',
    scope: 'world',
    type: 'string',
    default: '',
    file: 'image',
    combat: true,
  },
  {
    key: 'actorsDeadAtZero',
    name: 'pf2e.settings.actorsDeadAtZero.name',
    hint: 'pf2e.settings.actorsDeadAtZero.hint',
    scope: 'world',
    combat: true,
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
  getEncounter?: () => EncounterView | null;
  getPlace?: (actorId: string, tokenId?: string) => PlaceView | null;
  /** Optional extra PF2e compendium entries (e.g., full compiled Delve Wiki or Foundry JSON pack). */
  extraCompendiumEntries?: readonly Pf2eCompendiumEntry[];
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
      for (const calendar of PF2E_CALENDARS) ctx.registerCalendar(calendar);

      // 3. All 7 PF2e Actor Types
      for (const actorDef of PF2E_ACTOR_DEFINITIONS) {
        ctx.defineActorType(actorDef);
      }

      // 4. All 23 PF2e Item Types
      for (const itemDef of PF2E_ITEM_DEFINITIONS) {
        ctx.defineItemType(itemDef);
      }

      // 5. Derived Data Pipeline (respects live world settings for PWL, ABP, Stamina & Dual Class)
      setLivePreparation(() => ({
        proficiencyWithoutLevel: Boolean(ctx.getSetting<boolean>('proficiencyWithoutLevel')),
        automaticBonusProgression: Boolean(ctx.getSetting<boolean>('automaticBonusProgression')),
        stamina: Boolean(ctx.getSetting<boolean>('stamina')),
        dualClass: Boolean(ctx.getSetting<boolean>('dualClass')),
        gradualAbilityBoosts: Boolean(ctx.getSetting<boolean>('gradualAbilityBoosts')),
        encumbrance: Boolean(ctx.getSetting<boolean>('encumbrance')),
        worldActors: options.getWorldActors?.(),
        encounter: options.getEncounter?.(),
        getPlace: options.getPlace,
      }));
      const prepareActor = (actor: ActorDocument, tokenId?: string | null): ActorDocument =>
        preparePf2eActor(actor, { ...livePreparation(), tokenId });
      ctx.registerDataPipeline({
        prepareActorData: prepareActor,
        onActorChanged: (before, after, locale) =>
          actorChangeEffects(before, after, (actor) => prepareActor(actor), locale),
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
        initiativeRoll,
        initiativeStatistics,
        excludes: excludedFromInitiative,
        membersOf: ({ type, system }) =>
          type === 'party'
            ? ((system.details as { memberIds?: string[] } | undefined)?.memberIds ?? [])
            : null,
        tieBreaker: 'npc-first',
        metrics(fighters, party, locale) {
          const withoutLevel = Boolean(ctx.getSetting<boolean>('proficiencyWithoutLevel'));
          const analysis = analyzeEncounter(fighters, party, withoutLevel);
          return analysis && describeEncounter(analysis, locale);
        },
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

      // 9. HUD of a token
      ctx.registerTokenHudProvider(PF2E_TOKEN_HUD_PROVIDER);
      for (const behavior of PF2E_REGION_BEHAVIORS) ctx.registerRegionBehavior(behavior);
      ctx.registerSceneFields(PF2E_SCENE_FIELDS);
      ctx.registerTokenSyncProvider({
        ...PF2E_TOKEN_SYNC_PROVIDER,
        globalLight: {
          isManaged: (scene) =>
            followsVisionRules(scene, ctx.getSetting<boolean>('rulesBasedVision') !== false),
          // Darker than dim light
          darknessMax: 0.749,
        },
        doorReach: {
          isChecked: () => ctx.getSetting<string[]>('reachEnforcement')?.includes('doors') === true,
          of: doorReachFt,
        },
      });

      // 9b. Official foundryvtt/pf2e color icons & all 42 condition visuals (Phase 25)
      ctx.registerConditionVisuals([...PF2E_CONDITION_VISUALS, PF2E_DEAD_OVERLAY_VISUAL]);
      ctx.registerIconResolver({
        resolveIcon: (img, category) => resolvePf2eIcon(img, category),
      });

      // 9c. Live PF2e Combat Automation (Flanking, Cover, Flat Checks, IWR, Shield Block, Turn Hooks, Hero Points)
      ctx.registerCombatAutomation(PF2E_COMBAT_AUTOMATION);
      ctx.registerDamageVocabulary(PF2E_DAMAGE_VOCABULARY);

      // 10. Delve Platform autosync (Phase 13): NPC Studio statblocks and wiki characters → PF2e actors
      ctx.registerDelveActorMapper(PF2E_DELVE_ACTOR_MAPPER);
      ctx.registerActorView(pf2eActorView);
      ctx.registerActorItems(
        createActorItemsProvider({
          prepare: (actor) => prepareActor(actor),
          settings: () => readFeatSettings((key) => ctx.getSetting(key)),
          checksReach: (kind) =>
            ctx.getSetting<string[]>('reachEnforcement')?.includes(kind) === true,
          lootsCreatures: () => ctx.getSetting<boolean>('lootableNPCs') !== false,
        }),
      );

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
