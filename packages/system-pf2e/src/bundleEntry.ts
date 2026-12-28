import { defineComponent, h } from 'vue';
import './ui/pf2eSheet.css';
import { attackPanelTitle } from './hud/attackPanel.js';
import { SPELL_PREPARATION_PANEL, spellPreparationTitle } from './spells/index.js';
import { PERSISTENT_PANEL } from './combat/persistentDamage.js';
import { ATTACK_PANEL } from './hud/blasts.js';
import { CRAFT_ANY_PANEL, FORMULA_PICKER_PANEL, formulaPickerTitle } from './hud/crafting.js';
import Pf2eAttackPanel from './ui/character/Pf2eAttackPanel.vue';
import Pf2eFormulaPicker from './ui/character/Pf2eFormulaPicker.vue';
import Pf2ePersistentDamageEditor from './ui/character/Pf2ePersistentDamageEditor.vue';
import Pf2eSpellPreparation from './ui/character/Pf2eSpellPreparation.vue';
import type {
  CompendiumBrowserContext,
  GameSystemContext,
  GameSystemPlugin,
  SystemBundleLoadOptions,
  SystemToolContext,
} from '@delve/sdk';
import { createPf2eSystemPlugin, PF2E_SYSTEM_MANIFEST } from './plugin/pf2ePlugin.js';
import { pf2eEffectLibrary } from './effects/index.js';
import { LazyPf2eCompendiumStore } from './ui/lazyCompendiumStore.js';
import CompendiumWorker from './compendium/compendiumWorker.ts?worker&inline';
import Pf2eCharacterSheet from './ui/Pf2eCharacterSheet.vue';
import Pf2eNpcSheet from './ui/Pf2eNpcSheet.vue';
import Pf2eHazardSheet from './ui/Pf2eHazardSheet.vue';
import Pf2eLootSheet from './ui/Pf2eLootSheet.vue';
import Pf2eVehicleSheet from './ui/Pf2eVehicleSheet.vue';
import Pf2eFamiliarSheet from './ui/Pf2eFamiliarSheet.vue';
import Pf2ePartySheet from './ui/Pf2ePartySheet.vue';
import Pf2eItemSheet from './ui/Pf2eItemSheet.vue';
import Pf2eCompendiumBrowser from './ui/Pf2eCompendiumBrowser.vue';
import Pf2eEncounterBuilder from './ui/tools/Pf2eEncounterBuilder.vue';
import Pf2eCheckPrompt from './ui/tools/Pf2eCheckPrompt.vue';
import Pf2eTreasureGenerator from './ui/tools/Pf2eTreasureGenerator.vue';
import Pf2eImportWindow from './ui/tools/Pf2eImportWindow.vue';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from './ui/i18n/pf2eUiMessages.js';

/**
 * Standalone ESM System Bundle Entrypoint (`systems/pf2e/index.js`).
 *
 * Loaded dynamically by the host client via `@delve/sdk` (`loadGameSystemForWorld`) WITHOUT any
 * static import from `@delve/system-pf2e` in core packages or `apps/client`.
 * Vue and `@delve/ui` are provided by the host runtime bridge (`globalThis.__DELVE_RUNTIME__`).
 */
export function createSystemPlugin(options: SystemBundleLoadOptions = {}): GameSystemPlugin {
  const basePlugin = createPf2eSystemPlugin({
    getWorldActors: options.getWorldActors,
    getEncounter: options.getEncounter,
  });

  const store = new LazyPf2eCompendiumStore({
    compendiumUrl: options.compendiumUrl,
    backend: options.compendiumBackend,
    fetchImpl: options.fetchImpl,
    versionStamp: PF2E_SYSTEM_MANIFEST.version,
    workerFactory: typeof Worker === 'undefined' ? null : () => new CompendiumWorker(),
  });
  // Self-applied effects and aura effects are taken from the same compendium
  pf2eEffectLibrary.setSource(store);

  // Bind store into browser and tool wrapper components cleanly without global state leaks
  /* eslint-disable vue/one-component-per-file -- tiny wrappers that hand this world's store to the browser and the tools */
  const BoundBrowser = defineComponent({
    name: 'Pf2eBoundCompendiumBrowser',
    props: {
      ctx: { type: Object as () => CompendiumBrowserContext, required: true },
    },
    setup(props) {
      return () => h(Pf2eCompendiumBrowser, { ctx: props.ctx, store });
    },
  });

  const BoundEncounterBuilder = defineComponent({
    name: 'Pf2eBoundEncounterBuilder',
    props: {
      ctx: { type: Object as () => SystemToolContext, required: true },
    },
    setup(props) {
      return () => h(Pf2eEncounterBuilder, { ctx: props.ctx, store });
    },
  });

  const BoundCheckPrompt = defineComponent({
    name: 'Pf2eBoundCheckPrompt',
    props: {
      ctx: { type: Object as () => SystemToolContext, required: true },
    },
    setup(props) {
      return () => h(Pf2eCheckPrompt, { ctx: props.ctx, store });
    },
  });

  const BoundTreasureGenerator = defineComponent({
    name: 'Pf2eBoundTreasureGenerator',
    props: {
      ctx: { type: Object as () => SystemToolContext, required: true },
    },
    setup(props) {
      return () => h(Pf2eTreasureGenerator, { ctx: props.ctx, store });
    },
  });
  /* eslint-enable vue/one-component-per-file */

  return {
    manifest: {
      ...basePlugin.manifest,
      id: options.systemIdOverride ?? basePlugin.manifest.id,
    },

    activate(ctx: GameSystemContext): void {
      // Register core PF2e data models, Rule Elements, HUD, Delve mapper, Grid/Combat hooks
      basePlugin.activate(ctx);

      // Interface strings of the sheets, compendium browser and tools (`pf2e.*` keys)
      ctx.registerI18n('ru', pf2eUiMessagesRu);
      ctx.registerI18n('en', pf2eUiMessagesEn);

      // Register all 7 PF2e Actor Sheets (Step 1 + Step 2)
      ctx.registerActorPanel({
        id: ATTACK_PANEL,
        component: Pf2eAttackPanel,
        defaultWidth: 540,
        title: attackPanelTitle,
      });
      ctx.registerActorPanel({
        id: SPELL_PREPARATION_PANEL,
        component: Pf2eSpellPreparation,
        icon: 'wand-sparkles',
        defaultWidth: 515,
        defaultHeight: 600,
        staysOpen: true,
        title: spellPreparationTitle,
      });
      ctx.registerActorPanel({
        id: FORMULA_PICKER_PANEL,
        component: Pf2eFormulaPicker,
        icon: 'hammer',
        defaultWidth: 480,
        defaultHeight: 600,
        title: formulaPickerTitle,
      });
      ctx.registerActorPanel({
        id: PERSISTENT_PANEL,
        component: Pf2ePersistentDamageEditor,
        icon: 'droplet',
        defaultWidth: 420,
        staysOpen: true,
        single: true,
        title: ({ name }, _arg, locale) =>
          `${locale === 'ru' ? 'Продолжительный урон' : 'Persistent Damage'} (${name})`,
      });
      ctx.registerActorPanel({
        id: CRAFT_ANY_PANEL,
        component: Pf2eFormulaPicker,
        icon: 'hammer',
        defaultWidth: 480,
        defaultHeight: 320,
        title: formulaPickerTitle,
      });
      ctx.registerSheet({
        id: 'pf2e-ui-character',
        documentType: 'Actor',
        types: ['character'],
        label: 'Лист персонажа PF2e',
        isDefault: true,
        component: Pf2eCharacterSheet,
        defaultWidth: 750,
        defaultHeight: 750,
        minWidth: 640,
        minHeight: 480,
      });

      ctx.registerSheet({
        id: 'pf2e-ui-npc',
        documentType: 'Actor',
        types: ['npc'],
        label: 'Лист NPC PF2e',
        isDefault: true,
        component: Pf2eNpcSheet,
        defaultWidth: 740,
        defaultHeight: 620,
        minWidth: 560,
        minHeight: 440,
      });

      ctx.registerSheet({
        id: 'pf2e-ui-hazard',
        documentType: 'Actor',
        types: ['hazard'],
        label: 'Лист опасности PF2e',
        isDefault: true,
        component: Pf2eHazardSheet,
        defaultWidth: 680,
        defaultHeight: 560,
      });

      ctx.registerSheet({
        id: 'pf2e-ui-loot',
        documentType: 'Actor',
        types: ['loot'],
        label: 'Лист лута / торговца PF2e',
        isDefault: true,
        component: Pf2eLootSheet,
        defaultWidth: 760,
        defaultHeight: 680,
      });

      ctx.registerSheet({
        id: 'pf2e-ui-vehicle',
        documentType: 'Actor',
        types: ['vehicle'],
        label: 'Лист транспорта PF2e',
        isDefault: true,
        component: Pf2eVehicleSheet,
        defaultWidth: 740,
        defaultHeight: 600,
        minWidth: 640,
        minHeight: 480,
      });

      ctx.registerSheet({
        id: 'pf2e-ui-familiar',
        documentType: 'Actor',
        types: ['familiar'],
        label: 'Лист фамильяра PF2e',
        isDefault: true,
        component: Pf2eFamiliarSheet,
        defaultWidth: 650,
        defaultHeight: 680,
        minWidth: 560,
        minHeight: 460,
      });

      ctx.registerSheet({
        id: 'pf2e-ui-party',
        documentType: 'Actor',
        types: ['party'],
        label: 'Лист отряда PF2e',
        isDefault: true,
        component: Pf2ePartySheet,
        defaultWidth: 740,
        defaultHeight: 720,
        minWidth: 620,
        minHeight: 500,
      });

      // Register unified 23-type PF2e Item Sheet
      ctx.registerSheet({
        id: 'pf2e-ui-item',
        documentType: 'Item',
        label: 'Лист предмета PF2e',
        isDefault: true,
        component: Pf2eItemSheet,
        defaultWidth: 720,
        defaultHeight: 560,
        minWidth: 480,
        minHeight: 400,
      });

      // Register lazy FTS5 Bilingual 6-tab PF2e Compendium Browser
      ctx.registerCompendiumBrowser({
        id: 'pf2e-remaster-browser',
        label: 'PF2e Remaster',
        labelEn: 'PF2e Remaster',
        component: BoundBrowser,
        defaultWidth: 1020,
        defaultHeight: 660,
        ensureLoaded: () => store.ensureLoaded(),
        resolveUuid: (uuid: string) => store.resolveUuid(uuid),
        instantiateEntry: (entryId: string, locale?: 'ru' | 'en') =>
          store.instantiateEntry(entryId, locale ?? 'ru'),
      });

      ctx.registerSystemTool({
        id: 'pf2e-encounter-builder',
        label: 'Конструктор столкновений',
        labelEn: 'Encounter Builder',
        icon: 'swords',
        category: 'encounter',
        gmOnly: true,
        component: BoundEncounterBuilder,
        defaultWidth: 920,
        defaultHeight: 620,
        minWidth: 680,
        minHeight: 460,
      });

      ctx.registerSystemTool({
        id: 'pf2e-treasure-generator',
        label: 'Сокровища и лавка',
        labelEn: 'Treasure & Shop',
        icon: 'coins',
        category: 'treasure',
        gmOnly: true,
        component: BoundTreasureGenerator,
        defaultWidth: 780,
        defaultHeight: 600,
        minWidth: 580,
        minHeight: 460,
      });

      ctx.registerSystemTool({
        id: 'pf2e-check-prompt',
        label: 'Создать проверку',
        labelEn: 'Check Prompt Generator',
        icon: 'dice-d20',
        category: 'gm',
        gmOnly: true,
        component: BoundCheckPrompt,
        defaultWidth: 420,
        defaultHeight: 640,
        minWidth: 360,
        minHeight: 420,
      });

      ctx.registerSystemTool({
        id: 'pf2e-actor-importer',
        label: 'Импорт Pathbuilder / Foundry',
        labelEn: 'Import Pathbuilder / Foundry',
        icon: 'upload',
        category: 'import',
        gmOnly: false,
        component: Pf2eImportWindow,
        defaultWidth: 720,
        defaultHeight: 580,
        minWidth: 540,
        minHeight: 440,
      });
    },
  };
}
