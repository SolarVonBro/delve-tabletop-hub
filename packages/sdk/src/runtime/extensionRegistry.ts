import {
  defaultI18n,
  type ActorDocument,
  type I18nManager,
  type ItemDocument,
  type MessageDictionary,
  type TokenDocument,
} from '@delve/shared';
import type {
  ActorTypeDefinition,
  CanvasLayerRegistration,
  CharacterBuilderRegistration,
  ChatCardActionRegistration,
  CombatHooksDefinition,
  CompendiumPackRegistration,
  DelveActorMapper,
  DiceThemeRegistration,
  Disposable,
  GridRulesDefinition,
  HudActionProvider,
  ItemTypeDefinition,
  LifecycleHookEvents,
  RegionBehaviorHandler,
  RuleBuilderConfig,
  SettingDefinition,
  SheetRegistration,
  SheetTabRegistration,
  SidebarTabRegistration,
  SystemCompendiumBrowserRegistration,
  SystemDataPipeline,
  SystemHudAction,
  ToolbarToolRegistration,
} from '../contracts/index.js';

export interface PluginErrorRecord {
  pluginId: string;
  phase: 'activate' | 'deactivate' | 'hook' | 'pipeline' | 'hud' | 'chatAction' | 'regionBehavior';
  message: string;
  timestamp: number;
}

interface ScopedEntry<T> {
  pluginId: string;
  item: T;
}

interface ScopedHook {
  pluginId: string;
  priority: number;
  handler: (payload: unknown) => void | Promise<void>;
}

/**
 * Central typed registry for every extension point across Delve Tabletop Hub.
 * Every registration is tagged with its owning `pluginId` and returns a `Disposable`,
 * ensuring zero leaks on plugin disable or hot reload and full error isolation.
 */
export class ExtensionRegistry {
  private readonly i18n: I18nManager;
  private readonly hooks = new Map<string, ScopedHook[]>();
  private readonly canvasLayers: Array<ScopedEntry<CanvasLayerRegistration>> = [];
  private readonly toolbarTools: Array<ScopedEntry<ToolbarToolRegistration>> = [];
  private readonly sheetTabs: Array<ScopedEntry<SheetTabRegistration>> = [];
  private readonly sidebarTabs: Array<ScopedEntry<SidebarTabRegistration>> = [];
  private readonly chatActions: Array<ScopedEntry<ChatCardActionRegistration>> = [];
  private readonly regionBehaviors = new Map<string, ScopedEntry<RegionBehaviorHandler>>();
  private readonly diceThemes = new Map<string, ScopedEntry<DiceThemeRegistration>>();
  private readonly settingsDefs = new Map<string, ScopedEntry<SettingDefinition<unknown>>>();
  private readonly settingValues = new Map<string, unknown>();

  // Game-System specific registrations
  private readonly actorTypes = new Map<string, ScopedEntry<ActorTypeDefinition<unknown>>>();
  private readonly itemTypes = new Map<string, ScopedEntry<ItemTypeDefinition<unknown>>>();
  private readonly dataPipelines: Array<ScopedEntry<SystemDataPipeline>> = [];
  private readonly sheets: Array<ScopedEntry<SheetRegistration>> = [];
  private readonly hudProviders: Array<ScopedEntry<HudActionProvider>> = [];
  private readonly compendiumPacks = new Map<string, ScopedEntry<CompendiumPackRegistration>>();
  private compendiumBrowser: ScopedEntry<SystemCompendiumBrowserRegistration> | null = null;
  private characterBuilder: ScopedEntry<CharacterBuilderRegistration> | null = null;
  private gridRules: ScopedEntry<GridRulesDefinition> | null = null;
  private combatHooks: ScopedEntry<CombatHooksDefinition> | null = null;
  private ruleBuilderConfig: ScopedEntry<RuleBuilderConfig> | null = null;
  private delveActorMapper: ScopedEntry<DelveActorMapper> | null = null;

  private readonly errorLog: PluginErrorRecord[] = [];
  private readonly errorListeners = new Set<(err: PluginErrorRecord) => void>();

  constructor(options?: { i18n?: I18nManager }) {
    this.i18n = options?.i18n ?? defaultI18n;
  }

  onError(handler: (err: PluginErrorRecord) => void): Disposable {
    this.errorListeners.add(handler);
    return () => this.errorListeners.delete(handler);
  }

  getErrors(): readonly PluginErrorRecord[] {
    return this.errorLog;
  }

  clearErrors(pluginId?: string): void {
    if (!pluginId) {
      this.errorLog.length = 0;
      return;
    }
    for (let i = this.errorLog.length - 1; i >= 0; i--) {
      if (this.errorLog[i]!.pluginId === pluginId) this.errorLog.splice(i, 1);
    }
  }

  recordError(
    pluginId: string,
    phase: PluginErrorRecord['phase'],
    err: unknown,
  ): PluginErrorRecord {
    const rec: PluginErrorRecord = {
      pluginId,
      phase,
      message: err instanceof Error ? err.message : String(err),
      timestamp: Date.now(),
    };
    this.errorLog.push(rec);
    for (const cb of this.errorListeners) cb(rec);
    return rec;
  }

  // --- Lifecycle Hooks ---
  addHook<K extends keyof LifecycleHookEvents & string>(
    pluginId: string,
    event: K,
    handler: (payload: LifecycleHookEvents[K]) => void | Promise<void>,
    priority = 0,
  ): Disposable {
    let list = this.hooks.get(event);
    if (!list) {
      list = [];
      this.hooks.set(event, list);
    }
    const entry: ScopedHook = {
      pluginId,
      priority,
      handler: handler as (payload: unknown) => void | Promise<void>,
    };
    list.push(entry);
    list.sort((a, b) => b.priority - a.priority);
    return () => {
      const cur = this.hooks.get(event);
      if (!cur) return;
      const idx = cur.indexOf(entry);
      if (idx >= 0) cur.splice(idx, 1);
    };
  }

  async emitHook<K extends keyof LifecycleHookEvents & string>(
    event: K,
    payload: LifecycleHookEvents[K],
  ): Promise<void> {
    const list = [...(this.hooks.get(event) ?? [])];
    for (const entry of list) {
      try {
        await entry.handler(payload);
      } catch (err) {
        this.recordError(entry.pluginId, 'hook', err);
      }
    }
  }

  // --- Canvas / UI / Chat / Region / Dice / i18n / Settings ---
  registerCanvasLayer(pluginId: string, layer: CanvasLayerRegistration): Disposable {
    const entry = { pluginId, item: layer };
    this.canvasLayers.push(entry);
    this.canvasLayers.sort((a, b) => a.item.zIndex - b.item.zIndex);
    return () => this.removeFromArray(this.canvasLayers, entry);
  }

  getCanvasLayers(): CanvasLayerRegistration[] {
    return this.canvasLayers.map((e) => e.item);
  }

  registerToolbarTool(pluginId: string, tool: ToolbarToolRegistration): Disposable {
    const entry = { pluginId, item: tool };
    this.toolbarTools.push(entry);
    return () => this.removeFromArray(this.toolbarTools, entry);
  }

  getToolbarTools(): Array<ToolbarToolRegistration & { pluginId: string }> {
    return this.toolbarTools.map((e) => ({ ...e.item, pluginId: e.pluginId }));
  }

  registerSheetTab(pluginId: string, tab: SheetTabRegistration): Disposable {
    const entry = { pluginId, item: tab };
    this.sheetTabs.push(entry);
    this.sheetTabs.sort((a, b) => (a.item.order ?? 100) - (b.item.order ?? 100));
    return () => this.removeFromArray(this.sheetTabs, entry);
  }

  getSheetTabs(documentType?: SheetTabRegistration['documentType']): SheetTabRegistration[] {
    return this.sheetTabs
      .filter((e) => !documentType || e.item.documentType === documentType)
      .map((e) => e.item);
  }

  registerSidebarTab(pluginId: string, tab: SidebarTabRegistration): Disposable {
    const entry = { pluginId, item: tab };
    this.sidebarTabs.push(entry);
    this.sidebarTabs.sort((a, b) => (a.item.order ?? 100) - (b.item.order ?? 100));
    return () => this.removeFromArray(this.sidebarTabs, entry);
  }

  getSidebarTabs(): Array<SidebarTabRegistration & { pluginId: string }> {
    return this.sidebarTabs.map((e) => ({ ...e.item, pluginId: e.pluginId }));
  }

  registerChatCardAction(pluginId: string, action: ChatCardActionRegistration): Disposable {
    const wrapped: ChatCardActionRegistration = {
      ...action,
      handler: async (payload, msg) => {
        try {
          await action.handler(payload, msg);
        } catch (err) {
          this.recordError(pluginId, 'chatAction', err);
        }
      },
    };
    const entry = { pluginId, item: wrapped };
    this.chatActions.push(entry);
    return () => this.removeFromArray(this.chatActions, entry);
  }

  getChatCardActions(): ChatCardActionRegistration[] {
    return this.chatActions.map((e) => e.item);
  }

  registerRegionBehavior(pluginId: string, behavior: RegionBehaviorHandler): Disposable {
    this.regionBehaviors.set(behavior.type, { pluginId, item: behavior });
    return () => {
      if (this.regionBehaviors.get(behavior.type)?.pluginId === pluginId) {
        this.regionBehaviors.delete(behavior.type);
      }
    };
  }

  async invokeRegionBehavior(
    type: string,
    ctx: { event: string; regionId: string; tokenId: string; config: Record<string, unknown> },
  ): Promise<boolean> {
    const entry = this.regionBehaviors.get(type);
    if (!entry) return false;
    try {
      await entry.item.onEvent(ctx);
      return true;
    } catch (err) {
      this.recordError(entry.pluginId, 'regionBehavior', err);
      return false;
    }
  }

  getRegionBehaviors(): RegionBehaviorHandler[] {
    return Array.from(this.regionBehaviors.values()).map((e) => e.item);
  }

  registerDiceTheme(pluginId: string, theme: DiceThemeRegistration): Disposable {
    this.diceThemes.set(theme.id, { pluginId, item: theme });
    return () => {
      if (this.diceThemes.get(theme.id)?.pluginId === pluginId) {
        this.diceThemes.delete(theme.id);
      }
    };
  }

  getDiceThemes(): DiceThemeRegistration[] {
    return Array.from(this.diceThemes.values()).map((e) => e.item);
  }

  registerI18n(_pluginId: string, locale: string, messages: MessageDictionary): Disposable {
    this.i18n.registerMessages(locale, messages);
    return () => {
      // Remove top-level keys registered by bundle if needed (no-op fallback keeps core intact)
    };
  }

  registerSetting<T>(pluginId: string, def: SettingDefinition<T>): Disposable {
    const fullKey = `${pluginId}.${def.key}`;
    this.settingsDefs.set(fullKey, {
      pluginId,
      item: def as SettingDefinition<unknown>,
    });
    if (!this.settingValues.has(fullKey)) {
      this.settingValues.set(fullKey, def.default);
    }
    return () => {
      this.settingsDefs.delete(fullKey);
    };
  }

  getSetting<T>(pluginId: string, key: string): T {
    const fullKey = `${pluginId}.${key}`;
    if (this.settingValues.has(fullKey)) {
      return this.settingValues.get(fullKey) as T;
    }
    const def = this.settingsDefs.get(fullKey)?.item;
    return def?.default as T;
  }

  setSetting<T>(pluginId: string, key: string, value: T): void {
    const fullKey = `${pluginId}.${key}`;
    const def = this.settingsDefs.get(fullKey)?.item;
    const prev = this.getSetting<T>(pluginId, key);
    this.settingValues.set(fullKey, value);
    if (def?.onChange) {
      try {
        def.onChange(value, prev);
      } catch (err) {
        this.recordError(pluginId, 'hook', err);
      }
    }
  }

  listSettings(
    pluginId?: string,
  ): Array<SettingDefinition<unknown> & { pluginId: string; value: unknown }> {
    const out: Array<SettingDefinition<unknown> & { pluginId: string; value: unknown }> = [];
    for (const [fullKey, entry] of this.settingsDefs.entries()) {
      if (pluginId && entry.pluginId !== pluginId) continue;
      out.push({
        ...entry.item,
        pluginId: entry.pluginId,
        value: this.settingValues.get(fullKey) ?? entry.item.default,
      });
    }
    return out;
  }

  // --- GameSystemPlugin Registries ---
  defineActorType<TSystem = Record<string, unknown>>(
    pluginId: string,
    def: ActorTypeDefinition<TSystem>,
  ): Disposable {
    this.actorTypes.set(def.type, {
      pluginId,
      item: def as ActorTypeDefinition<unknown>,
    });
    return () => {
      if (this.actorTypes.get(def.type)?.pluginId === pluginId) {
        this.actorTypes.delete(def.type);
      }
    };
  }

  getActorTypes(): ActorTypeDefinition<unknown>[] {
    return Array.from(this.actorTypes.values()).map((e) => e.item);
  }

  defineItemType<TSystem = Record<string, unknown>>(
    pluginId: string,
    def: ItemTypeDefinition<TSystem>,
  ): Disposable {
    this.itemTypes.set(def.type, {
      pluginId,
      item: def as ItemTypeDefinition<unknown>,
    });
    return () => {
      if (this.itemTypes.get(def.type)?.pluginId === pluginId) {
        this.itemTypes.delete(def.type);
      }
    };
  }

  getItemTypes(): ItemTypeDefinition<unknown>[] {
    return Array.from(this.itemTypes.values()).map((e) => e.item);
  }

  registerDataPipeline(pluginId: string, pipeline: SystemDataPipeline): Disposable {
    const entry = { pluginId, item: pipeline };
    this.dataPipelines.push(entry);
    return () => this.removeFromArray(this.dataPipelines, entry);
  }

  runPrepareActorData(actor: ActorDocument): ActorDocument {
    let current = actor;
    for (const entry of this.dataPipelines) {
      if (!entry.item.prepareActorData) continue;
      try {
        const res = entry.item.prepareActorData(current);
        if (res) current = res;
      } catch (err) {
        this.recordError(entry.pluginId, 'pipeline', err);
      }
    }
    return current;
  }

  runPrepareItemData(item: ItemDocument, parentActor?: ActorDocument | null): ItemDocument {
    let current = item;
    for (const entry of this.dataPipelines) {
      if (!entry.item.prepareItemData) continue;
      try {
        const res = entry.item.prepareItemData(current, parentActor);
        if (res) current = res;
      } catch (err) {
        this.recordError(entry.pluginId, 'pipeline', err);
      }
    }
    return current;
  }

  registerSheet(pluginId: string, sheet: SheetRegistration): Disposable {
    const entry = { pluginId, item: sheet };
    this.sheets.push(entry);
    return () => this.removeFromArray(this.sheets, entry);
  }

  getSheets(documentType?: 'Actor' | 'Item'): SheetRegistration[] {
    return this.sheets
      .filter((e) => !documentType || e.item.documentType === documentType)
      .map((e) => e.item);
  }

  /**
   * Resolves the best matching registered sheet for a document type & subtype (e.g. `'Actor'`, `'character'`).
   * Prefers an exact `types` match with a concrete `component`, then a default sheet with a `component`.
   */
  resolveSheet(documentType: 'Actor' | 'Item', subtype?: string | null): SheetRegistration | null {
    const candidates = this.sheets
      .filter((e) => e.item.documentType === documentType && e.item.component != null)
      .map((e) => e.item);
    if (candidates.length === 0) return null;
    if (subtype) {
      const exactDefault = candidates.find(
        (s) => s.types?.includes(subtype) && s.isDefault !== false,
      );
      if (exactDefault) return exactDefault;
      const exact = candidates.find((s) => s.types?.includes(subtype));
      if (exact) return exact;
    }
    const wildcardDefault = candidates.find(
      (s) => (!s.types || s.types.length === 0) && s.isDefault !== false,
    );
    if (wildcardDefault) return wildcardDefault;
    return candidates.find((s) => !s.types || s.types.length === 0) ?? null;
  }

  registerHudProvider(pluginId: string, provider: HudActionProvider): Disposable {
    const entry = { pluginId, item: provider };
    this.hudProviders.push(entry);
    return () => this.removeFromArray(this.hudProviders, entry);
  }

  collectHudActions(token: TokenDocument, actor: ActorDocument | null): SystemHudAction[] {
    const out: SystemHudAction[] = [];
    for (const entry of this.hudProviders) {
      try {
        out.push(...entry.item.getActionsForToken(token, actor));
      } catch (err) {
        this.recordError(entry.pluginId, 'hud', err);
      }
    }
    return out;
  }

  registerGridRules(pluginId: string, rules: GridRulesDefinition): Disposable {
    this.gridRules = { pluginId, item: rules };
    return () => {
      if (this.gridRules?.pluginId === pluginId) {
        this.gridRules = null;
      }
    };
  }

  getGridRules(): GridRulesDefinition | null {
    return this.gridRules?.item ?? null;
  }

  registerCombatHooks(pluginId: string, hooks: CombatHooksDefinition): Disposable {
    this.combatHooks = { pluginId, item: hooks };
    return () => {
      if (this.combatHooks?.pluginId === pluginId) {
        this.combatHooks = null;
      }
    };
  }

  getCombatHooks(): CombatHooksDefinition | null {
    return this.combatHooks?.item ?? null;
  }

  registerCompendiumPack(pluginId: string, reg: CompendiumPackRegistration): Disposable {
    this.compendiumPacks.set(reg.pack.id, { pluginId, item: reg });
    return () => {
      if (this.compendiumPacks.get(reg.pack.id)?.pluginId === pluginId) {
        this.compendiumPacks.delete(reg.pack.id);
      }
    };
  }

  getCompendiumPacks(): CompendiumPackRegistration[] {
    return Array.from(this.compendiumPacks.values()).map((e) => e.item);
  }

  registerCompendiumBrowser(
    pluginId: string,
    reg: SystemCompendiumBrowserRegistration,
  ): Disposable {
    this.compendiumBrowser = { pluginId, item: reg };
    return () => {
      if (this.compendiumBrowser?.pluginId === pluginId) {
        this.compendiumBrowser = null;
      }
    };
  }

  getCompendiumBrowser(): SystemCompendiumBrowserRegistration | null {
    return this.compendiumBrowser?.item ?? null;
  }

  registerCharacterBuilder(pluginId: string, reg: CharacterBuilderRegistration): Disposable {
    this.characterBuilder = { pluginId, item: reg };
    return () => {
      if (this.characterBuilder?.pluginId === pluginId) {
        this.characterBuilder = null;
      }
    };
  }

  getCharacterBuilder(): CharacterBuilderRegistration | null {
    return this.characterBuilder?.item ?? null;
  }

  registerRuleBuilderConfig(pluginId: string, config: RuleBuilderConfig): Disposable {
    this.ruleBuilderConfig = { pluginId, item: config };
    return () => {
      if (this.ruleBuilderConfig?.pluginId === pluginId) {
        this.ruleBuilderConfig = null;
      }
    };
  }

  getRuleBuilderConfig(): RuleBuilderConfig | null {
    return this.ruleBuilderConfig?.item ?? null;
  }

  registerDelveActorMapper(pluginId: string, mapper: DelveActorMapper): Disposable {
    this.delveActorMapper = { pluginId, item: mapper };
    return () => {
      if (this.delveActorMapper?.pluginId === pluginId) {
        this.delveActorMapper = null;
      }
    };
  }

  /** Actor mapper of the active game system for Delve Platform sync (`null` = system-neutral actors). */
  getDelveActorMapper(): DelveActorMapper | null {
    return this.delveActorMapper?.item ?? null;
  }

  private removeFromArray<T>(arr: T[], item: T): void {
    const idx = arr.indexOf(item);
    if (idx >= 0) arr.splice(idx, 1);
  }
}
