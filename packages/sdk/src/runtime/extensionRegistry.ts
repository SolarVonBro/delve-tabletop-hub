import {
  defaultI18n,
  setSystemDamageVocabulary,
  type ActorDocument,
  type ActorViewFilter,
  type DamageVocabulary,
  type I18nManager,
  type ItemDocument,
  type MessageDictionary,
  type TokenDocument,
} from '@delve/shared';
import type {
  ActorItemsProvider,
  ActorPanelRegistration,
  ActorTypeDefinition,
  CanvasLayerRegistration,
  CalendarRegistration,
  CharacterBuilderRegistration,
  ChatCardActionRegistration,
  CombatAutomationProvider,
  CombatHooksDefinition,
  CompendiumPackRegistration,
  ConditionVisualSpec,
  DelveActorMapper,
  DiceThemeRegistration,
  Disposable,
  EntityIconResolver,
  GridRulesDefinition,
  HudActionProvider,
  ItemTypeDefinition,
  LifecycleHookEvents,
  RegionBehaviorContext,
  RegionBehaviorHandler,
  SceneFeatureField,
  SettingChange,
  SettingDefinition,
  SheetRegistration,
  SheetTabRegistration,
  SidebarTabRegistration,
  SystemCompendiumBrowserRegistration,
  ActorChangeEffects,
  SystemDataPipeline,
  SystemHudAction,
  SystemToolRegistration,
  TokenHudModel,
  TokenHudModelProvider,
  TokenHudViewerContext,
  TokenSyncContext,
  TokenSyncPatchResult,
  TokenSyncProvider,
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
  private readonly settingListeners = new Set<(change: SettingChange) => void>();

  // Game-System specific registrations
  private readonly actorTypes = new Map<string, ScopedEntry<ActorTypeDefinition<unknown>>>();
  private readonly itemTypes = new Map<string, ScopedEntry<ItemTypeDefinition<unknown>>>();
  private readonly dataPipelines: Array<ScopedEntry<SystemDataPipeline>> = [];
  private readonly sheets: Array<ScopedEntry<SheetRegistration>> = [];
  private readonly hudProviders: Array<ScopedEntry<HudActionProvider>> = [];
  private tokenHudProvider: ScopedEntry<TokenHudModelProvider> | null = null;
  private tokenSyncProvider: ScopedEntry<TokenSyncProvider> | null = null;
  private sceneFields: ScopedEntry<readonly SceneFeatureField[]> | null = null;
  private readonly compendiumPacks = new Map<string, ScopedEntry<CompendiumPackRegistration>>();
  private compendiumBrowser: ScopedEntry<SystemCompendiumBrowserRegistration> | null = null;
  private characterBuilder: ScopedEntry<CharacterBuilderRegistration> | null = null;
  private readonly systemTools: Array<ScopedEntry<SystemToolRegistration>> = [];
  private readonly calendars: Array<ScopedEntry<CalendarRegistration>> = [];
  private gridRules: ScopedEntry<GridRulesDefinition> | null = null;
  private combatHooks: ScopedEntry<CombatHooksDefinition> | null = null;
  private delveActorMapper: ScopedEntry<DelveActorMapper> | null = null;
  private actorView: ScopedEntry<ActorViewFilter> | null = null;
  private readonly actorPanels = new Map<string, ScopedEntry<ActorPanelRegistration>>();
  private actorItems: ScopedEntry<ActorItemsProvider> | null = null;
  private readonly conditionVisuals = new Map<string, ScopedEntry<ConditionVisualSpec>>();
  private iconResolver: ScopedEntry<EntityIconResolver> | null = null;
  private combatAutomation: ScopedEntry<CombatAutomationProvider> | null = null;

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
    // What is drawn asks for prepared data again after each report: the same mistake told anew
    // each time would keep a sheet drawing itself forever
    const isRead = phase === 'pipeline' || phase === 'hud';
    const known = isRead
      ? this.errorLog.find(
          (it) => it.pluginId === pluginId && it.phase === phase && it.message === rec.message,
        )
      : undefined;
    if (known) {
      known.timestamp = rec.timestamp;
      return known;
    }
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

  async invokeRegionBehavior(type: string, ctx: RegionBehaviorContext): Promise<boolean> {
    const entry = this.regionBehaviors.get(type);
    if (!entry) return false;
    try {
      await entry.item.onEvent?.(ctx);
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
    // A value restored before the plugin registered (world storage, the host) wins over the default.
    this.settingValues.set(
      fullKey,
      this.settingValues.has(fullKey)
        ? coerceSettingValue(def as SettingDefinition<unknown>, this.settingValues.get(fullKey))
        : def.default,
    );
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

  /**
   * Stores a value. A registered setting's value is coerced to its definition (type, range, choices),
   * so values from storage or the network cannot break a plugin. Values for settings not registered yet
   * are kept and used once the plugin registers them.
   */
  setSetting<T>(pluginId: string, key: string, value: T): void {
    const fullKey = `${pluginId}.${key}`;
    const def = this.settingsDefs.get(fullKey)?.item;
    const prev = this.getSetting<T>(pluginId, key);
    const next = (def ? coerceSettingValue(def, value) : value) as T;
    if (Object.is(prev, next) || (isPlainData(prev) && isPlainData(next) && sameJson(prev, next))) {
      this.settingValues.set(fullKey, next);
      return;
    }
    this.settingValues.set(fullKey, next);
    if (def?.onChange) {
      try {
        def.onChange(next, prev);
      } catch (err) {
        this.recordError(pluginId, 'hook', err);
      }
    }
    const change: SettingChange = {
      pluginId,
      key,
      scope: def?.scope ?? 'world',
      value: next,
      previous: prev,
    };
    for (const listener of [...this.settingListeners]) {
      try {
        listener(change);
      } catch (err) {
        this.recordError(pluginId, 'hook', err);
      }
    }
  }

  /** Every setting change of every plugin (the host persists and syncs world settings from here). */
  onSettingChange(listener: (change: SettingChange) => void): Disposable {
    this.settingListeners.add(listener);
    return () => {
      this.settingListeners.delete(listener);
    };
  }

  /**
   * Silently returns settings of the given scopes to their defaults and forgets values of settings no
   * plugin registers (opening another world must not inherit the previous world's rules).
   */
  resetSettingValues(scopes: ReadonlyArray<SettingDefinition['scope']>): void {
    for (const fullKey of [...this.settingValues.keys()]) {
      const def = this.settingsDefs.get(fullKey)?.item;
      if (!def) this.settingValues.delete(fullKey);
      else if (scopes.includes(def.scope)) this.settingValues.set(fullKey, def.default);
    }
  }

  getSettingDefinition(pluginId: string, key: string): SettingDefinition<unknown> | null {
    return this.settingsDefs.get(`${pluginId}.${key}`)?.item ?? null;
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

  runPrepareActorData(actor: ActorDocument, tokenId?: string | null): ActorDocument {
    let current = actor;
    for (const entry of this.dataPipelines) {
      if (!entry.item.prepareActorData) continue;
      try {
        const res = entry.item.prepareActorData(current, tokenId);
        if (res) current = res;
      } catch (err) {
        this.recordError(entry.pluginId, 'pipeline', err);
      }
    }
    return current;
  }

  /** Consequences of an actor edit, in the order of the plugins. */
  runActorChanged(
    before: ActorDocument,
    after: ActorDocument,
    locale: 'ru' | 'en' = 'ru',
  ): ActorChangeEffects[] {
    const out: ActorChangeEffects[] = [];
    for (const entry of this.dataPipelines) {
      try {
        const res = entry.item.onActorChanged?.(before, after, locale);
        if (res) out.push(res);
      } catch (err) {
        this.recordError(entry.pluginId, 'pipeline', err);
      }
    }
    return out;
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

  registerTokenHudProvider(pluginId: string, provider: TokenHudModelProvider): Disposable {
    this.tokenHudProvider = { pluginId, item: provider };
    return () => {
      if (this.tokenHudProvider?.pluginId === pluginId) {
        this.tokenHudProvider = null;
      }
    };
  }

  getTokenHudProvider(): TokenHudModelProvider | null {
    return this.tokenHudProvider?.item ?? null;
  }

  buildTokenHudModel(
    token: TokenDocument,
    actor: ActorDocument | null,
    locale: 'ru' | 'en',
    viewer?: TokenHudViewerContext,
  ): TokenHudModel | null {
    if (!this.tokenHudProvider) return null;
    try {
      return this.tokenHudProvider.item.buildHudModel(token, actor, locale, viewer);
    } catch (err) {
      this.recordError(this.tokenHudProvider.pluginId, 'hud', err);
      return null;
    }
  }

  registerSceneFields(pluginId: string, fields: readonly SceneFeatureField[]): Disposable {
    this.sceneFields = { pluginId, item: fields };
    return () => {
      if (this.sceneFields?.pluginId === pluginId) this.sceneFields = null;
    };
  }

  /** What the system keeps about a whole scene, and under which name in its flags. */
  getSceneFields(): {
    readonly scope: string;
    readonly fields: readonly SceneFeatureField[];
  } | null {
    return this.sceneFields && { scope: this.sceneFields.pluginId, fields: this.sceneFields.item };
  }

  registerTokenSyncProvider(pluginId: string, provider: TokenSyncProvider): Disposable {
    this.tokenSyncProvider = { pluginId, item: provider };
    return () => {
      if (this.tokenSyncProvider?.pluginId === pluginId) {
        this.tokenSyncProvider = null;
      }
    };
  }

  getTokenSyncProvider(): TokenSyncProvider | null {
    return this.tokenSyncProvider?.item ?? null;
  }

  syncTokenFromActor(
    token: TokenDocument,
    actor: ActorDocument,
    ctx?: TokenSyncContext,
  ): TokenSyncPatchResult | null {
    if (!this.tokenSyncProvider?.item.syncTokenFromActor) return null;
    try {
      return this.tokenSyncProvider.item.syncTokenFromActor(token, actor, ctx);
    } catch (err) {
      this.recordError(this.tokenSyncProvider.pluginId, 'pipeline', err);
      return null;
    }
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

  registerSystemTool(pluginId: string, reg: SystemToolRegistration): Disposable {
    const existingIdx = this.systemTools.findIndex((e) => e.item.id === reg.id);
    if (existingIdx >= 0) {
      this.systemTools.splice(existingIdx, 1);
    }
    const entry = { pluginId, item: reg };
    this.systemTools.push(entry);
    return () => this.removeFromArray(this.systemTools, entry);
  }

  getSystemTools(): SystemToolRegistration[] {
    return this.systemTools.map((e) => e.item);
  }

  getSystemTool(id: string): SystemToolRegistration | null {
    return this.systemTools.find((e) => e.item.id === id)?.item ?? null;
  }

  registerCalendar(pluginId: string, reg: CalendarRegistration): Disposable {
    const entry = { pluginId, item: reg };
    this.calendars.push(entry);
    return () => this.removeFromArray(this.calendars, entry);
  }

  getCalendars(): CalendarRegistration[] {
    return this.calendars.map((e) => e.item);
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

  registerActorView(pluginId: string, filter: ActorViewFilter): Disposable {
    this.actorView = { pluginId, item: filter };
    return () => {
      if (this.actorView?.pluginId === pluginId) this.actorView = null;
    };
  }

  /** What the active game system shows of an actor to a player who does not own it. */
  getActorView(): ActorViewFilter | null {
    return this.actorView?.item ?? null;
  }

  registerActorItems(pluginId: string, provider: ActorItemsProvider): Disposable {
    this.actorItems = { pluginId, item: provider };
    return () => {
      if (this.actorItems?.pluginId === pluginId) this.actorItems = null;
    };
  }

  /** How the active game system adds and removes items of actors; `null` = as they are. */
  getActorItems(): ActorItemsProvider | null {
    return this.actorItems?.item ?? null;
  }

  registerActorPanel(pluginId: string, panel: ActorPanelRegistration): Disposable {
    this.actorPanels.set(panel.id, { pluginId, item: panel });
    return () => {
      if (this.actorPanels.get(panel.id)?.pluginId === pluginId) this.actorPanels.delete(panel.id);
    };
  }

  getActorPanel(id: string): ActorPanelRegistration | null {
    return this.actorPanels.get(id)?.item ?? null;
  }

  registerConditionVisuals(pluginId: string, specs: readonly ConditionVisualSpec[]): Disposable {
    for (const spec of specs) {
      this.conditionVisuals.set(spec.slug, { pluginId, item: spec });
    }
    return () => {
      for (const spec of specs) {
        if (this.conditionVisuals.get(spec.slug)?.pluginId === pluginId) {
          this.conditionVisuals.delete(spec.slug);
        }
      }
    };
  }

  /** Conditions to choose from; overlay pictures are available through `getConditionVisual` only. */
  getConditionVisuals(): readonly ConditionVisualSpec[] {
    return Array.from(this.conditionVisuals.values())
      .map((e) => e.item)
      .filter((spec) => !spec.overlayOnly);
  }

  getConditionVisual(slug: string): ConditionVisualSpec | null {
    const clean = slug.split(':')[0]?.trim().toLowerCase() ?? '';
    return this.conditionVisuals.get(clean)?.item ?? null;
  }

  registerIconResolver(pluginId: string, resolver: EntityIconResolver): Disposable {
    this.iconResolver = { pluginId, item: resolver };
    return () => {
      if (this.iconResolver?.pluginId === pluginId) {
        this.iconResolver = null;
      }
    };
  }

  resolveEntityIcon(imgPath: string | null | undefined, category?: string): string | null {
    if (this.iconResolver) {
      try {
        const resolved = this.iconResolver.item.resolveIcon(imgPath, category);
        if (resolved) return resolved;
      } catch (err) {
        this.recordError(this.iconResolver.pluginId, 'pipeline', err);
      }
    }
    return imgPath && imgPath.trim() ? imgPath : null;
  }

  registerCombatAutomation(pluginId: string, provider: CombatAutomationProvider): Disposable {
    this.combatAutomation = { pluginId, item: provider };
    return () => {
      if (this.combatAutomation?.pluginId === pluginId) {
        this.combatAutomation = null;
      }
    };
  }

  registerDamageVocabulary(vocabulary: DamageVocabulary): Disposable {
    setSystemDamageVocabulary(vocabulary);
    return () => setSystemDamageVocabulary(null);
  }

  getCombatAutomation(): CombatAutomationProvider | null {
    return this.combatAutomation?.item ?? null;
  }

  private removeFromArray<T>(arr: T[], item: T): void {
    const idx = arr.indexOf(item);
    if (idx >= 0) arr.splice(idx, 1);
  }
}

function isPlainData(v: unknown): boolean {
  return v !== null && typeof v === 'object';
}

function sameJson(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/** A value of the type the setting declares; anything else falls back to the default. */
export function coerceSettingValue(def: SettingDefinition<unknown>, value: unknown): unknown {
  switch (def.type) {
    case 'boolean':
      return typeof value === 'boolean' ? value : Boolean(def.default);
    case 'number': {
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(n)) return def.default;
      if (!def.range) return n;
      return Math.min(def.range.max, Math.max(def.range.min, n));
    }
    case 'string':
      return typeof value === 'string' ? value : String(def.default ?? '');
    case 'select': {
      const key = typeof value === 'string' ? value : String(value);
      return def.choices && Object.prototype.hasOwnProperty.call(def.choices, key)
        ? key
        : def.default;
    }
    case 'set': {
      const chosen: unknown = Array.isArray(value) ? value : def.default;
      return Object.keys(def.choices ?? {}).filter(
        (key) => Array.isArray(chosen) && chosen.includes(key),
      );
    }
    case 'object':
      return value !== null && typeof value === 'object' ? value : def.default;
    default:
      return value;
  }
}
