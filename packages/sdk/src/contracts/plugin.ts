import type {
  ActorDocument,
  ChatCardActionHandler,
  CombatLifecyclePayload,
  CompendiumPackDocument,
  InitiativeTieBreaker,
  ItemDocument,
  MessageDictionary,
  MigrationStep,
  Schema,
  SearchableEntry,
  TokenDocument,
} from '@delve/shared';
import type { DelvePluginManifest } from './manifest.js';

export type Disposable = () => void;

// ---------------------------------------------------------------------------
// Extension Point Registrations (Modules + Systems)
// ---------------------------------------------------------------------------
export interface CanvasLayerRegistration {
  id: string;
  label: string;
  zIndex: number;
  gmOnly?: boolean;
  onRender?: (ctx: { nowMs: number; scale: number }) => void;
}

export interface ToolbarToolRegistration {
  id: string;
  label: string;
  icon: string;
  group?: 'canvas' | 'tokens' | 'gm' | 'custom';
  gmOnly?: boolean;
  onActivate: () => void;
}

export interface SheetTabRegistration {
  id: string;
  documentType: 'Actor' | 'Item' | 'JournalEntry' | 'Scene';
  label: string;
  icon?: string;
  order?: number;
  render?: (doc: Record<string, unknown>) => unknown;
}

export interface SidebarTabRegistration {
  id: string;
  label: string;
  icon: string;
  order?: number;
  render?: () => unknown;
}

export interface ChatCardActionRegistration {
  action: string;
  label: string;
  handler: ChatCardActionHandler;
}

export interface RegionBehaviorHandler {
  type: string;
  label: string;
  onEvent: (ctx: {
    event: string;
    regionId: string;
    tokenId: string;
    config: Record<string, unknown>;
  }) => void | Promise<void>;
}

export interface DiceThemeRegistration {
  id: string;
  label: string;
  bodyColor: string;
  edgeColor: string;
  labelColor: string;
  highlightColor?: string;
  alpha?: number;
  metallic?: number;
}

export interface SettingDefinition<T = unknown> {
  key: string;
  name: string;
  hint?: string;
  scope: 'world' | 'client' | 'user';
  type: 'boolean' | 'number' | 'string' | 'select' | 'object';
  default: T;
  choices?: Record<string, string>;
  onChange?: (nextValue: T, prevValue: T) => void;
}

export interface LifecycleHookEvents {
  'world:ready': { worldId: string; coreVersion: string };
  'scene:activate': { sceneId: string };
  'scene:render': { sceneId: string };
  'combat:start': CombatLifecyclePayload;
  'combat:roundStart': CombatLifecyclePayload;
  'combat:turnStart': CombatLifecyclePayload;
  'combat:turnEnd': CombatLifecyclePayload;
  'combat:end': CombatLifecyclePayload;
  'token:move': { sceneId: string; tokenId: string; x: number; y: number; elevation: number };
  'chat:message': { messageId: string; authorId: string; content: string };
  [customEvent: string]: unknown;
}

// ---------------------------------------------------------------------------
// GameSystemPlugin Contracts (PF2e Remaster, D&D 5e, CoC, GURPS, etc.)
// ---------------------------------------------------------------------------
export interface ActorTypeDefinition<TSystem = Record<string, unknown>> {
  type: string;
  label: string;
  labelEn?: string;
  schema?: Schema<TSystem>;
  migrations?: MigrationStep[];
  defaults?: () => TSystem;
}

export interface ItemTypeDefinition<TSystem = Record<string, unknown>> {
  type: string;
  label: string;
  labelEn?: string;
  schema?: Schema<TSystem>;
  migrations?: MigrationStep[];
  defaults?: () => TSystem;
}

export interface SystemDataPipeline {
  prepareActorData?: (actor: ActorDocument) => ActorDocument | void;
  prepareItemData?: (item: ItemDocument, parentActor?: ActorDocument | null) => ItemDocument | void;
}

export interface SheetRegistration {
  id: string;
  documentType: 'Actor' | 'Item';
  types?: string[];
  label: string;
  isDefault?: boolean;
  component?: unknown;
}

export interface SystemHudAction {
  id: string;
  category: 'attacks' | 'spells' | 'skills' | 'actions' | 'stances' | 'items';
  label: string;
  formula?: string;
  subtitle?: string;
  execute?: () => void | Promise<void>;
}

export interface HudActionProvider {
  id: string;
  getActionsForToken: (token: TokenDocument, actor: ActorDocument | null) => SystemHudAction[];
}

export interface GridRulesDefinition {
  gridDistanceRule: '5-10-5' | '5-5-5' | 'euclidean' | 'exact';
  defaultGridDistance?: number;
  defaultUnits?: string;
  actionCostBands?: Array<{ actions: number; color: string; multiplier: number }>;
}

export interface CombatHooksDefinition {
  initiativeFormula?: (actor: ActorDocument | null) => string;
  tieBreaker?: InitiativeTieBreaker;
  onCombatStart?: (payload: CombatLifecyclePayload) => void;
  onRoundStart?: (payload: CombatLifecyclePayload) => void;
  onTurnStart?: (payload: CombatLifecyclePayload) => void;
  onTurnEnd?: (payload: CombatLifecyclePayload) => void;
  onCombatEnd?: (payload: CombatLifecyclePayload) => void;
}

export interface CompendiumPackRegistration {
  pack: CompendiumPackDocument;
  entries: SearchableEntry[];
}

export interface RuleBuilderFieldSpec {
  readonly name: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly type: 'text' | 'number' | 'boolean' | 'select' | 'string-list' | 'json';
  readonly default?: unknown;
  readonly placeholder?: string;
  readonly options?: readonly {
    readonly value: string;
    readonly labelRu: string;
    readonly labelEn: string;
  }[];
}

export interface RuleBuilderKeySpec {
  readonly key: string;
  readonly category: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly descriptionRu: string;
  readonly fields: readonly RuleBuilderFieldSpec[];
}

export interface RuleBuilderTemplateSpec {
  readonly id: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly descriptionRu: string;
  readonly category: string;
  readonly rule: Record<string, unknown>;
}

export interface RuleBuilderConfig {
  readonly systemId: string;
  readonly titleRu?: string;
  readonly keys: readonly RuleBuilderKeySpec[];
  readonly templates: readonly RuleBuilderTemplateSpec[];
  readonly validateRule?: (raw: unknown) => { ok: boolean; error?: string };
}

// ---------------------------------------------------------------------------
// Delve Platform actor mapping (Phase 13 — `@delve/delve-sync` stays system-agnostic)
// ---------------------------------------------------------------------------
export interface DelveActorMappingContext {
  readonly delveWorldId: string;
  readonly locale: 'ru' | 'en';
  /** Resolves a Delve gallery image id to a VTT image reference ('' while the image is not cached yet). */
  resolveImage(imageId: string | null | undefined): string;
  /** The actor already mirroring this record, so the system can keep runtime state (HP, conditions). */
  readonly existingActor?: ActorDocument | null;
}

/** A Delve `character` article (entities, type = character) as handed to the active game system. */
export interface DelveCharacterArticle {
  readonly id: string;
  readonly name: string;
  /** «PC» / «NPC» or a free subtype. */
  readonly kind: string;
  readonly imageId: string | null;
  readonly fields: Readonly<Record<string, unknown>>;
  /** Readable HTML (secret blocks already removed — safe for system fields players may see). */
  readonly readableHtml: string;
  readonly excerpt: string;
}

export interface DelveMappedActor {
  readonly type: string;
  readonly name?: string;
  readonly img?: string;
  readonly system: Record<string, unknown>;
  readonly items?: ItemDocument[];
  readonly gmNotes?: string;
  readonly tokenImg?: string;
}

/**
 * Registered by a game system so Delve characters and NPC Studio statblocks become fully prepared actors
 * of that system, and so statblock edits made in the VTT flow back to Delve.
 */
export interface DelveActorMapper {
  readonly systemId: string;
  /** Delve character article → actor type + system data (`null` = keep the system-neutral actor). */
  mapCharacterArticle?(
    article: DelveCharacterArticle,
    ctx: DelveActorMappingContext,
  ): DelveMappedActor | null;
  /** Delve NPC Studio record (`worlds/{wid}/pf2eNpcs/{id}`) → actor. */
  mapNpcRecord?(
    record: Readonly<Record<string, unknown>>,
    ctx: DelveActorMappingContext,
  ): DelveMappedActor | null;
  /**
   * Two-way fields of an NPC record as stored on Delve (keys may be dotted paths, e.g. `hp.max`).
   * Must return the same keys as `npcRecordPatchFromActor`.
   */
  projectNpcRecord?(record: Readonly<Record<string, unknown>>): Record<string, unknown>;
  /** The same two-way fields read from the VTT actor — written back to Delve as an update patch. */
  npcRecordPatchFromActor?(
    actor: ActorDocument,
    record: Readonly<Record<string, unknown>>,
  ): Record<string, unknown>;
  /** Dotted path inside the actor where the readable article text is mirrored (e.g. `system.details.biography`). */
  articleHtmlPath?(actorType: string): string | null;
}

// ---------------------------------------------------------------------------
// Scoped PluginContext & GameSystemContext (auto-cleaned on disable/hot-reload)
// ---------------------------------------------------------------------------
export interface PluginContext {
  readonly pluginId: string;
  readonly manifest: DelvePluginManifest;
  readonly coreVersion: string;

  /** Registers an arbitrary cleanup callback executed automatically on plugin disable/reload. */
  onDispose(cleanup: Disposable): void;

  /** Lifecycle hooks (`world:ready`, `combat:turnStart`, `token:move`, custom). */
  onHook<K extends keyof LifecycleHookEvents & string>(
    event: K,
    handler: (payload: LifecycleHookEvents[K]) => void | Promise<void>,
    priority?: number,
  ): Disposable;

  registerCanvasLayer(layer: CanvasLayerRegistration): Disposable;
  registerToolbarTool(tool: ToolbarToolRegistration): Disposable;
  registerSheetTab(tab: SheetTabRegistration): Disposable;
  registerSidebarTab(tab: SidebarTabRegistration): Disposable;
  registerChatCardAction(action: ChatCardActionRegistration): Disposable;
  registerRegionBehavior(behavior: RegionBehaviorHandler): Disposable;
  registerDiceTheme(theme: DiceThemeRegistration): Disposable;
  registerI18n(locale: string, messages: MessageDictionary): Disposable;
  registerSetting<T>(def: SettingDefinition<T>): Disposable;

  getSetting<T>(key: string, scope?: SettingDefinition['scope']): T;
  setSetting<T>(key: string, value: T, scope?: SettingDefinition['scope']): void;
}

export interface GameSystemContext extends PluginContext {
  defineActorType<TSystem = Record<string, unknown>>(def: ActorTypeDefinition<TSystem>): Disposable;
  defineItemType<TSystem = Record<string, unknown>>(def: ItemTypeDefinition<TSystem>): Disposable;
  registerDataPipeline(pipeline: SystemDataPipeline): Disposable;
  registerSheet(sheet: SheetRegistration): Disposable;
  registerHudProvider(provider: HudActionProvider): Disposable;
  registerGridRules(rules: GridRulesDefinition): Disposable;
  registerCombatHooks(hooks: CombatHooksDefinition): Disposable;
  registerCompendiumPack(reg: CompendiumPackRegistration): Disposable;
  registerWorldSettings(settings: ReadonlyArray<SettingDefinition<unknown>>): Disposable;
  registerRuleBuilderConfig(config: RuleBuilderConfig): Disposable;
  registerDelveActorMapper(mapper: DelveActorMapper): Disposable;
}

export interface DelvePlugin {
  readonly manifest: DelvePluginManifest;
  activate(ctx: PluginContext): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}

export interface GameSystemPlugin {
  readonly manifest: DelvePluginManifest & { kind: 'system' };
  activate(ctx: GameSystemContext): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}

export type AnyDelvePlugin = DelvePlugin | GameSystemPlugin;
