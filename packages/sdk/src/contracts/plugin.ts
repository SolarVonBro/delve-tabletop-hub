import type {
  RegionEvent,
  ActorDocument,
  ActorViewFilter,
  ChatCardActionHandler,
  ChatCardEntry,
  ChatCardOutcomeNote,
  CombatLifecyclePayload,
  CompendiumPackDocument,
  DamageRoll,
  DamageVocabulary,
  DegreeOfSuccess,
  DocumentFlags,
  EffectArea,
  InitiativeTieBreaker,
  ItemDocument,
  MessageDictionary,
  MigrationStep,
  OwnershipLevel,
  RollCheckRef,
  RollDamageRef,
  RollDcInfo,
  RollEdits,
  RollInspection,
  RollInspectionPart,
  RollMode,
  RollResult,
  Schema,
  SearchableEntry,
  StructuredRollInput,
  TokenDocument,
  TokenGroupRef,
  TokenRemains,
  UserDocument,
  UserRole,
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

/** A text in both languages of the interface. */
export interface BilingualText {
  readonly ru: string;
  readonly en: string;
}

/** A field of a behavior in the window of the region; its value is kept in the `config` under `key`. */
export interface RegionBehaviorField {
  /** May lead inside: `terrain.difficult`. */
  readonly key: string;
  readonly label: string | BilingualText;
  readonly hint?: string | BilingualText;
  /** `choices`: several of the options at once. */
  readonly type: 'text' | 'number' | 'boolean' | 'choice' | 'choices';
  readonly options?: readonly {
    readonly value: string | number | boolean | null;
    readonly label: string | BilingualText;
  }[];
  readonly default: unknown;
  /** Of a number. With a `step`, what is between two steps goes up to the next one. */
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  /** A number may be left out (`null`), and this is what the empty field stands for. */
  readonly whenEmpty?: string | BilingualText;
  /** A setting of the world decides unless this field does: the window offers to open the settings. */
  readonly overridesSetting?: boolean;
}

export interface RegionBehaviorContext {
  readonly event: RegionEvent;
  readonly sceneId: string;
  readonly regionId: string;
  /** `null`: it has happened to the region or to the behavior itself. */
  readonly tokenId: string | null;
  readonly config: Record<string, unknown>;
}

/** What a region does, by the rules of a game system or a module. It runs on the GM's side. */
export interface RegionBehaviorHandler {
  type: string;
  label: string | BilingualText;
  /** An icon of `@delve/ui`. */
  icon?: string;
  /** It tells what the place is like, and players get it with the scene. */
  isPublic?: boolean;
  fields?: readonly RegionBehaviorField[];
  onEvent?: (ctx: RegionBehaviorContext) => void | Promise<void>;
}

/** Where a creature stands, as far as the rules are interested in it. */
export interface PlaceView {
  /** What the game system keeps in the flags of the scene. */
  readonly scene: Readonly<Record<string, unknown>>;
  /** Behaviors with `isPublic` of the regions it is in. */
  readonly behaviors: readonly {
    readonly type: string;
    readonly config: Record<string, unknown>;
  }[];
}

/** What the whole scene is like by the rules of the system; kept in its flags under the id of the system. */
export type SceneFeatureField = RegionBehaviorField & {
  /** It belongs to what regions are about, and the list of the regions offers it, too. */
  readonly withRegions?: boolean;
};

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
  /** Display name: an i18n key (shown translated when it exists) or plain text. */
  name: string;
  /** Explanation under the field: an i18n key or plain text. */
  hint?: string;
  /**
   * `world`: kept by the GM and sent to every player (only game masters change it);
   * `client`: this computer only; `user`: per user, kept by the GM.
   */
  scope: 'world' | 'client' | 'user';
  /** `set`: any of the `choices`, stored as a list of their values. */
  type: 'boolean' | 'number' | 'string' | 'select' | 'set' | 'object';
  default: T;
  /** `select` and `set`: value -> label (i18n key or text). */
  choices?: Record<string, string>;
  /** `number`: allowed range; values outside are clamped. */
  range?: { min: number; max: number; step?: number };
  /** Not shown in the Settings window (stored and synced all the same). */
  hidden?: boolean;
  /** `string`: a path chosen in the file browser. */
  file?: 'image' | 'audio';
  /** Shown in the settings of the combat tracker as well. */
  combat?: boolean;
  onChange?: (nextValue: T, prevValue: T) => void;
}

export interface SettingChange {
  pluginId: string;
  key: string;
  scope: SettingDefinition['scope'];
  value: unknown;
  previous: unknown;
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

/** What the system adds to a change of an actor. */
export interface ActorChangeEffects {
  /** Merged into the system data of the actor, or into the delta of an unlinked token. */
  readonly systemPatch: Record<string, unknown>;
  /** Conditions the change brings or, with `null`, takes away. */
  readonly conditions?: Readonly<Record<string, number | true | null>>;
  /** New versions of items the actor has. */
  readonly items?: readonly ItemDocument[];
  /** Rolls the change calls for: the damage of a new stage. */
  readonly rolls?: readonly SheetRollRequest[];
  /** Told only to the owners of the actor. */
  readonly messages?: ReadonlyArray<Readonly<Record<'ru' | 'en', string>>>;
}

export interface SystemDataPipeline {
  /**
   * Called when an actor (or the actor of an unlinked token) is edited, by the one who edits it,
   * with source data from before and after the change.
   */
  onActorChanged?: (
    before: ActorDocument,
    after: ActorDocument,
    locale: 'ru' | 'en',
  ) => ActorChangeEffects | null;
  /** `tokenId`: the actor of an unlinked token, who shares its id with every copy. */
  prepareActorData?: (actor: ActorDocument, tokenId?: string | null) => ActorDocument | void;
  prepareItemData?: (item: ItemDocument, parentActor?: ActorDocument | null) => ItemDocument | void;
}

export interface SheetModifierEntry {
  slug?: string;
  label: string;
  type?: string;
  modifier: number;
  enabled?: boolean;
  suppressed?: boolean;
  /** Another value took its place in a reroll. */
  replaced?: boolean;
}

export interface CombatFlatCheckReport {
  readonly reasonRu: string;
  readonly reasonEn: string;
  readonly dc: number;
  readonly rolled: number;
  readonly passed: boolean;
}

/** Changes of one creature: of its actor, or of the token when the token has a state of its own. */
export interface CreaturePatches {
  readonly actorSystemPatch?: Record<string, unknown>;
  readonly actorItemsPatch?: ItemDocument[];
  readonly tokenDeltaPatch?: Record<string, unknown>;
  readonly tokenStatusEffects?: string[];
}

export interface CombatDamageApplyInput {
  /** The creature that takes it; its token is known. */
  readonly target: CheckSide;
  /** The creature that deals it. */
  readonly origin?: CheckSide | null;
  /** Rolled damage goes through weaknesses and resistances, a number does not; a negative one heals. */
  readonly damage: DamageRoll | number;
  /** Exactly this much, whatever the creature is made of: hit points typed over a token. */
  readonly final?: boolean;
  /** Persistent damage of the roll hurts now, at the end of a turn, and does not begin anew. */
  readonly persistentNow?: boolean;
  /** What the roll was about, as `PreparedDamage.options` told. */
  readonly options?: readonly string[];
  readonly outcome?: DegreeOfSuccess;
  readonly bypass?: Readonly<Record<string, unknown>>;
  /** The shield that takes a part of the blow: the one in use, or the one with this id. */
  readonly shieldBlock?: string | true;
  readonly locale?: 'ru' | 'en';
  readonly getSetting?: (key: string) => unknown;
}

export interface CombatDamageApplyResult extends CreaturePatches {
  /** Hit points lost, those past zero as well; below zero: regained. */
  readonly applied: number;
  readonly hpAfter: number;
  /** The creature died at once: a death effect or massive damage. */
  readonly instantDeath: boolean;
  /** What happened, for the chat; `{actor}` stands for the name. */
  readonly text: string;
  /** Persistent damage that began besides the damage. */
  readonly persistent: readonly string[];
  /** Weaknesses, resistances and the like: only for those who know the creature. */
  readonly details: readonly string[];
  /** What changed the healing: "Curse −2". */
  readonly breakdown: readonly string[];
  readonly notes: readonly ChatCardOutcomeNote[];
  /** For the one who applied it: the shield is broken or was not raised. */
  readonly warnings: readonly string[];
  readonly inspect?: RollInspection;
  /** Takes it back (`undoDamage`); `null` when nothing changed. */
  readonly undo: Readonly<Record<string, unknown>> | null;
}

export interface CombatDamageUndoInput {
  readonly target: CheckSide;
  readonly undo: Readonly<Record<string, unknown>>;
  readonly locale?: 'ru' | 'en';
}

export interface CombatDamageUndoResult extends CreaturePatches {
  readonly hpAfter: number;
  readonly message: string;
}

export interface ShieldOption {
  readonly id: string;
  readonly name: string;
  readonly hint: string;
}

export interface CombatTurnTickInput {
  actor: ActorDocument | null;
  token: TokenDocument | null;
  /** Prepared actor of the token, with the items of its delta. */
  effectiveActor?: ActorDocument | null;
  hasPlayerOwner?: boolean;
  /** The turn was passed over: it has begun, but nobody acts in it. */
  passed?: boolean;
  /** The players do not see the combatant. */
  hiddenCombatant?: boolean;
  round?: number;
  locale?: 'ru' | 'en';
  getSetting?: (key: string) => unknown;
}

export interface CombatTurnTickMessage {
  title: string;
  detail: string;
  tone?: 'info' | 'warning' | 'danger' | 'success';
  /** Only for the owners of the actor. */
  ownersOnly?: boolean;
  gmOnly?: boolean;
  /** Things listed under the text, each explained on hover. */
  entries?: readonly ChatCardEntry[];
}

export interface CombatTurnTickResult {
  actorSystemPatch?: Record<string, unknown>;
  tokenStatusEffects?: string[];
  tokenDeltaPatch?: Record<string, unknown>;
  messages: CombatTurnTickMessage[];
  /** Rolls the turn calls for: persistent damage. The creature itself makes them. */
  rolls?: readonly SheetRollRequest[];
}

/** A check against a creature, before the roll. The host asks for it: only the host knows every actor. */
export interface CheckTargetInput {
  readonly check: RollCheckRef;
  readonly actor: ActorDocument | null;
  readonly token: TokenDocument | null;
  readonly targetActor: ActorDocument | null;
  readonly targetToken: TokenDocument | null;
  /** Somebody besides the GM owns the target: its numbers are no secret to the players. */
  readonly targetHasPlayerOwner: boolean;
  readonly locale?: 'ru' | 'en';
  readonly getSetting?: (key: string) => unknown;
}

export interface CheckOutcomeInput extends CheckTargetInput {
  /** Missing when the check had no DC. */
  readonly degree?: 'criticalSuccess' | 'success' | 'failure' | 'criticalFailure';
  readonly total: number;
  /** Attack against the target instead of an action (`check.action` is `strike`). */
  readonly isMelee?: boolean;
  /** Which of the `options` of the result was picked. */
  readonly option?: string;
}

/** What a result does to one creature. */
export interface CheckOutcomeChange {
  readonly who: 'self' | 'target';
  /** Conditions to set; `null` takes one off. */
  readonly conditions?: Readonly<Record<string, number | boolean | null>>;
  readonly addItems?: readonly ItemDocument[];
  readonly removeItemIds?: readonly string[];
  /** Fields of the system data that get a new value. */
  readonly system?: Readonly<Record<string, unknown>>;
}

/** A choice that belongs to somebody else than the one who rolled. */
export interface CheckOutcomeOption {
  readonly id: string;
  readonly label: string;
}

export interface CheckOutcomeResult {
  readonly changes: readonly CheckOutcomeChange[];
  /** Lines of the card without names, "Target: Grabbed". */
  readonly lines: readonly string[];
  /** What the GM reads instead: DCs and results the players must not know. */
  readonly gmLines?: readonly string[];
  /** The world wants the GM to press a button first. */
  readonly manual?: boolean;
  /** The result goes on as somebody decides: the GM presses one, and the check is resolved with it. */
  readonly options?: readonly CheckOutcomeOption[];
  /** Rolls the result calls for, e.g. the healing of Treat Wounds. */
  readonly rolls?: readonly SheetRollRequest[];
  /** Compendium data is being loaded: call again when the promise is done (it never rejects). */
  readonly pending?: Promise<void>;
}

/** One of the two creatures of a roll. */
export interface CheckSide {
  readonly token: TokenDocument | null;
  /** With derived data and the changes of the token. */
  readonly actor: ActorDocument | null;
  /** The same actor without derived data: the system prepares it again for this roll. */
  readonly source: ActorDocument | null;
}

/** A modifier of a check that is being prepared. */
export interface CheckModifierRow {
  readonly slug: string;
  readonly label: string;
  readonly type: string;
  readonly modifier: number;
  /** Counts in the total: it is on and no better modifier of its type covers it. */
  readonly enabled: boolean;
  /** Switched off, by its own condition or by the roller. */
  readonly ignored: boolean;
  /** Its condition is not met and the rule asks not to offer it. */
  readonly hidden?: boolean;
}

export interface CheckSubstitutionRow {
  readonly slug: string;
  readonly label: string;
  /** Used instead of the d20. */
  readonly value: number;
  readonly selected: boolean;
  /** The rules leave no choice. */
  readonly required: boolean;
}

/** What the dialog shows before the roll. */
export interface CheckPreview {
  readonly modifiers: readonly CheckModifierRow[];
  readonly total: number;
  readonly substitutions: readonly CheckSubstitutionRow[];
  readonly rollTwice: 'normal' | 'fortune' | 'misfortune';
  readonly traits: readonly string[];
  readonly itemTraits: readonly string[];
  readonly flanking: boolean;
}

/** What damage may be, for the dialogs and cards. */
export interface DamageKindOption {
  readonly value: string;
  readonly label: string;
  /** Name of a UI icon. */
  readonly icon?: string;
  /** Colour of the design system: `fire` = `--dui-dmg-fire`. */
  readonly color?: string;
}

export interface DamageDiceRow {
  readonly slug: string;
  readonly label: string;
  /** "2d6", "+1 die", "Upgrade Die Size". */
  readonly value: string;
  readonly damageType: string | null;
  readonly category: string | null;
  readonly enabled: boolean;
  /** Changes the dice of the base damage; the same dice may also be added to it. */
  readonly override?: boolean;
  readonly hidden?: boolean;
}

export interface DamageModifierRow extends CheckModifierRow {
  readonly damageType: string | null;
  readonly category: string | null;
}

/** What the dialog of a damage roll shows. */
export interface DamagePreview {
  /** What deals the damage. */
  readonly name: string;
  readonly critical: boolean;
  /** Formulas with types: `{(1d8 + 4)[slashing],1d6[fire]}`. */
  readonly base: string;
  readonly formula: string;
  /** Changes of the base dice first, then the dice that are added. */
  readonly dice: readonly DamageDiceRow[];
  readonly modifiers: readonly DamageModifierRow[];
  readonly traits: readonly string[];
  readonly itemTraits: readonly string[];
}

/** Damage with everything the rules add to it against this target. */
export interface PreparedDamage extends DamagePreview {
  /** "Sneak Attack +1d6". */
  readonly breakdown: readonly string[];
  readonly tags: readonly string[];
  readonly notes: readonly ChatCardOutcomeNote[];
  readonly bypass?: Readonly<Record<string, unknown>>;
  /** What weaknesses and other rules of the one who is hit may ask about; the host keeps it to itself. */
  readonly options?: readonly string[];
  readonly inspect?: RollInspection;
  /** Result of the attack the damage follows from. */
  readonly outcome?: DegreeOfSuccess;
  /** The target counts: the damage comes from an attack. */
  readonly aimed: boolean;
  readonly warning?: string;
}

export type DamagePrepareInput = Omit<CheckPrepareInput, 'check' | 'reroll' | 'dc' | 'dcHidden'> & {
  readonly damage: RollDamageRef;
  /** What deals the damage, when only the message still has it (`RollDamageRef.message`). */
  readonly item?: ItemDocument | null;
};

/** A check with everything the rules add to it, ready to be rolled. */
export interface PreparedCheck extends CheckPreview {
  readonly formula: string;
  readonly tags: readonly string[];
  readonly dc?: number;
  readonly dcHidden?: boolean;
  readonly dcInfo?: RollDcInfo;
  /** The target counts for this check. */
  readonly aimed: boolean;
  /** Why the check makes no sense, e.g. the target is not dying. */
  readonly warning?: string;
  readonly settle: NonNullable<StructuredRollInput['settle']>;
}

export interface CheckPrepareInput {
  readonly check: RollCheckRef;
  readonly edits?: RollEdits;
  /** The check is rolled again: nothing is rolled twice and no effect ends because of it. */
  readonly reroll?: { readonly resource?: string };
  readonly self: CheckSide;
  /** The creature the check is made against, or the one that a saving throw is made because of. */
  readonly target: CheckSide;
  readonly targetHasPlayerOwner?: boolean;
  /** Where both stand; `null` when the target is on no scene. */
  readonly scene: {
    readonly tokens: readonly TokenDocument[];
    readonly gridSize: number;
    readonly gridDistance: number;
    readonly actorOf: (token: TokenDocument) => ActorDocument | null;
  } | null;
  readonly traits?: readonly string[];
  readonly notes?: readonly ChatCardOutcomeNote[];
  /** A DC known without the target: of a link or of the card the roll answers. */
  readonly dc?: number;
  readonly dcHidden?: boolean;
  /** The link in a text that is rolled. */
  readonly link?: TextLink;
  readonly locale: 'ru' | 'en';
  readonly getSetting?: (key: string) => unknown;
}

export interface RerollResourceInput {
  /** The creature that made the check. */
  readonly actor: ActorDocument;
  /** Somebody else may pay: the master of a familiar. */
  readonly actorOf: (id: string) => ActorDocument | null;
  readonly locale: 'ru' | 'en';
  readonly getSetting?: (key: string) => unknown;
}

export interface RerollResource {
  readonly id: string;
  /** The item of the message menu: "Reroll using a Hero Point". */
  readonly label: string;
  /** Also a button of the card itself, under this name. */
  readonly button?: string;
  /** Said by the new message. */
  readonly spent: string;
  /** Names of UI icons. */
  readonly icon: string;
  /** Who pays. */
  readonly payerId: string;
}

export interface RerollPaymentInput {
  readonly resource: string;
  readonly payer: ActorDocument;
  /** The creature that rolls. */
  readonly actor: ActorDocument;
  readonly modifiers: readonly SheetModifierEntry[];
  readonly locale: 'ru' | 'en';
  readonly getSetting?: (key: string) => unknown;
}

export interface RerollPayment {
  /** System data of the payer without the point. */
  readonly system: Record<string, unknown>;
  /** The roll changes with it: its new modifiers and what they add to the total. */
  readonly modifiers?: readonly SheetModifierEntry[];
  readonly bonus?: number;
}

/** Compendium data is being loaded: call again when the promise is done (it never rejects). */
export interface PendingCheck {
  readonly pending: Promise<void>;
}

/** A moment of the encounter as one creature lives it; `other-turn` = somebody else's turn begins. */
export type EncounterEventKind = 'initiative-roll' | 'turn-start' | 'turn-end' | 'other-turn';

export interface EncounterEventInput {
  /** Source data of the actor, with the items of its token. */
  readonly actor: ActorDocument;
  readonly event: EncounterEventKind;
}

/** Dice the system has rolled for an effect; the chat only shows them. */
export interface EffectRoll {
  readonly label: string;
  readonly img?: string | null;
  readonly result: RollResult;
}

export interface EncounterEventResult {
  /** New versions of items the actor has. */
  readonly items: readonly ItemDocument[];
  readonly rolls: readonly EffectRoll[];
}

export interface ClockCombatant {
  readonly tokenId: string | null;
  /** All segment token ids represented by this combatant when it is a multi-token group (troop). */
  readonly tokenIds?: readonly string[];
  readonly actorId: string | null;
  /** Every token of the actor is the same creature. */
  readonly linked: boolean;
  readonly initiative: number | null;
  /** What was rolled for initiative. */
  readonly statistic?: string | null;
}

/** The running encounter as the rules see it. */
export interface EncounterView {
  readonly combatants: readonly ClockCombatant[];
  readonly turn: number;
  readonly round: number;
  readonly threat?: string | null;
}

/** What durations are measured by. */
export interface GameClock {
  /** Seconds. */
  readonly worldTime: number;
  /** The running encounter. */
  readonly combat: EncounterView | null;
  /** An encounter has just ended for this creature. */
  readonly encounterEnded?: boolean;
}

export interface EffectTrackInput {
  /** Source data of the actor, with the items of its token. */
  readonly actor: ActorDocument;
  readonly token: TokenDocument | null;
  /** Slugs of the conditions the creature has. */
  readonly conditions: readonly string[];
  readonly clock: GameClock;
  readonly getSetting?: (key: string) => unknown;
  readonly locale?: 'ru' | 'en';
}

export interface EffectTrackResult {
  /** New versions of items the actor has. */
  readonly items: readonly ItemDocument[];
  readonly removeItemIds: readonly string[];
  readonly endConditions: readonly string[];
  /** Values of new effects that were rolled. */
  readonly rolls?: readonly EffectRoll[];
  /** What the time asks of the creature: a saving throw against an affliction. */
  readonly cards?: readonly SheetChatCardRequest[];
}

export interface CombatAutomationProvider {
  /** World time that passes in a round. */
  readonly roundSeconds?: number;
  /** What the time does to the effects of an actor; `null` = nothing. Runs on the host only. */
  trackEffects?(input: EffectTrackInput): EffectTrackResult | null;
  /** What a moment of the encounter does to the items of a creature. */
  onEncounterEvent?(input: EncounterEventInput): EncounterEventResult | null;
  /** Actors without a place in the order that act on the turn of this one. */
  companionsOf?(actor: ActorDocument, actors: readonly ActorDocument[]): readonly ActorDocument[];
  /** Cards that go to the chat when the creature is defeated. */
  deathNotes?(actor: ActorDocument, locale: 'ru' | 'en'): readonly SheetChatCardRequest[];
  /** Whether the action has a target at all: a player's screen names it before the host adds the DC. */
  concernsTarget?(check: RollCheckRef): boolean;
  /** The total of the check may become the initiative of its creature. */
  setsInitiative?(check: RollCheckRef, traits: readonly string[]): boolean;
  /**
   * Prepares a check the system knows by its reference: modifiers against this very target, DC,
   * substitutions and what the result means. `null` = the request goes as it is.
   */
  prepareCheck?(input: CheckPrepareInput): PreparedCheck | PendingCheck | null;
  /** Prepares damage the system knows by its reference; `null` = nothing is dealt. */
  prepareDamage?(input: DamagePrepareInput): PreparedDamage | PendingCheck | null;
  /** What `@actor.level` and the like mean in the formulas of a creature. */
  rollData?(source: TextSource): Readonly<Record<string, unknown>>;
  damageTypes?(locale: 'ru' | 'en'): readonly DamageKindOption[];
  /** Persistent, precision and splash damage. */
  damageCategories?(locale: 'ru' | 'en'): readonly DamageKindOption[];
  /** Applies the stacking rules to the modifiers in the dialog. */
  stackModifiers?(rows: readonly CheckModifierRow[]): readonly CheckModifierRow[];
  /** Types a modifier added in the dialog can have, the default one first. */
  readonly modifierTypes?: readonly string[];
  /** Conditions and effects that follow from the result of a check. Runs on the host only. */
  resolveCheckOutcome?(input: CheckOutcomeInput): CheckOutcomeResult | null;
  /** Damage or healing of one creature. */
  applyDamage(input: CombatDamageApplyInput): CombatDamageApplyResult | PendingCheck;
  /** Takes damage back without losing what happened since. */
  undoDamage(input: CombatDamageUndoInput): CombatDamageUndoResult;
  /** Shields a creature can block with, when it has a choice. */
  blockingShields?(actor: ActorDocument, locale: 'ru' | 'en'): ShieldOption[];
  runTurnStart(input: CombatTurnTickInput): CombatTurnTickResult;
  runTurnEnd(input: CombatTurnTickInput): CombatTurnTickResult;
  /** What is said in the chat when the turn passes to the creature; `null` = nothing. */
  turnCard?(input: CombatTurnTickInput): CombatTurnTickMessage | null;
  /** Points this creature may pay with to roll its check again; only those that are left. */
  rerollResources?(input: RerollResourceInput): RerollResource[];
  /** Takes the point; `null` when this check cannot be rolled with it. */
  payReroll?(input: RerollPaymentInput): RerollPayment | null;
  /** What the rules may ask about dice or a modifier of a roll: shown by the inspector. */
  partOptions?(part: RollInspectionPart, domains: readonly string[]): string[];
  /** Attack reach for the flanking highlight; `null` when the token cannot flank. */
  getFlankingReach?(
    token: TokenDocument,
    actor: ActorDocument | null,
    getSetting?: (key: string) => unknown,
  ): number | null;
  /**
   * Applies aura rules to a changed board and returns what to add to or take from the tokens. Effect items
   * (`addItems`) follow from the position alone and are given at any call, once per actor. Runs on the
   * host only.
   */
  evaluateAuras?(input: AuraAutomationInput): readonly AuraAutomationAction[];
}

export interface AuraAutomationInput {
  readonly sceneId: string;
  readonly tokens: readonly TokenDocument[];
  readonly getActor: (token: TokenDocument) => ActorDocument | null;
  /** Membership test of the canvas, so walls and distance match the drawing. */
  readonly isInside: (
    sourceTokenId: string,
    targetTokenId: string,
    aura: {
      readonly radius: number;
      readonly wallsBlock: boolean;
      readonly traits: readonly string[];
    },
  ) => boolean;
  readonly gridSize?: number;
  readonly gridDistance?: number;
  /** A turn that starts or ends now: aura effects with that event reach the token whose turn it is. */
  readonly event?: { readonly type: 'turn-start' | 'turn-end'; readonly tokenId: string };
  /** Language of the items the system creates. */
  readonly locale?: 'ru' | 'en';
  /**
   * Effect data of the auras was not loaded yet and is ready now. The host runs the same check
   * again, with the same `event`.
   */
  readonly onReady?: () => void;
}

export interface AuraAutomationAction {
  readonly kind: 'apply' | 'remove';
  readonly sourceTokenId: string;
  readonly targetTokenId: string;
  readonly auraSlug: string;
  readonly effectSlug: string;
  readonly value?: number;
  /**
   * Items to add to the actor of the target token (`apply`). When present, `effectSlug` is not a
   * condition. The first item is the effect, the rest are items it grants.
   */
  readonly addItems?: readonly ItemDocument[];
  /** Ids of items to delete from the actor of the target token (`remove`). */
  readonly removeItemIds?: readonly string[];
}

/**
 * Button on a chat card that continues a system action, e.g. "Restore 15 Hit Points" after a
 * successful Repair. Pressing it runs `actionId` through `TokenHudModelProvider.onHudAction` for the
 * actor of the card; `{total}` in it stands for the total of the roll.
 */
export interface ChatCardFollowUpAction {
  readonly label: string;
  /** Has to start with `card:`: other HUD actions are never run from chat. */
  readonly actionId: string;
  /** Degrees of success the button is offered for; every result when omitted. */
  readonly outcomes?: readonly ('criticalSuccess' | 'success' | 'failure' | 'criticalFailure')[];
  /** Made by the creatures the viewer has selected, not by the one the card belongs to: a saving throw. */
  readonly bySelected?: boolean;
  /** What the button rolls against. */
  readonly dc?: number;
  /** Stands after the damage button, or after the one that places the area, and not before them. */
  readonly after?: 'damage' | 'template';
  /** Buttons with the same name stand in one row. */
  readonly row?: string;
  /** Actions it costs, shown next to the label. */
  readonly actionCost?: string;
  /** Nobody can press it: nothing is left to use. */
  readonly disabled?: boolean;
}

export interface SheetRollRequest {
  /** Item or spell the roll is made with, when the label says more: names its damage. */
  title?: string;
  label: string;
  formula: string;
  kind?: 'check' | 'attack' | 'damage' | 'spell' | 'save' | 'skill';
  modifiers?: readonly SheetModifierEntry[];
  traits?: readonly string[];
  dc?: number;
  flavor?: string;
  content?: string;
  damageFormula?: string;
  damageType?: string;
  rollMode?: RollMode;
  speakerAlias?: string;
  /** Token the roll is made for, when it is not the selected one. */
  speakerTokenId?: string;
  /** Shift+click: the opposite of what the user has chosen. `always` = a roll without any choice. */
  skipDialog?: boolean | 'always';
  img?: string | null;
  actionCost?: string | number | null;
  rollTwice?: 'normal' | 'fortune' | 'misfortune';
  flatChecks?: readonly CombatFlatCheckReport[];
  targetName?: string | null;
  targetTokenId?: string | null;
  /** The action the check belongs to: the DC and the result come from the target. */
  check?: RollCheckRef;
  /** The damage this roll is; for an attack or a spell: the damage the buttons of its card roll. */
  damageRef?: RollDamageRef;
  /** What the damage button of a spell rolls. */
  damageKinds?: StructuredRollInput['damageKinds'];
  /** The creature of the message suffers the damage itself, whoever is selected. */
  hitsSpeaker?: boolean;
  damageBypass?: StructuredRollInput['damageBypass'];
  damageOptions?: StructuredRollInput['damageOptions'];
  damageBreakdown?: readonly string[];
  /** Result of the attack that damage follows from. */
  degreeOfSuccess?: DegreeOfSuccess;
  dcHidden?: boolean;
  raise?: StructuredRollInput['raise'];
  edits?: RollEdits;
  dcInfo?: RollDcInfo;
  itemTraits?: readonly string[];
  tags?: readonly string[];
  settle?: StructuredRollInput['settle'];
  flanking?: boolean;
  breakdownHidden?: boolean;
  resultHidden?: boolean;
  /** What the roll uses up: gives the items of the roller after it, `null` = nothing changes. */
  spend?: (items: readonly ItemDocument[]) => readonly ItemDocument[] | null;
  /** Says in the chat what was used up. */
  spentText?: string;
  inspect?: StructuredRollInput['inspect'];
  actions?: readonly ChatCardFollowUpAction[];
  notes?: readonly ChatCardOutcomeNote[];
  /** The total is not damage to a creature: no "apply damage" buttons. */
  suppressDamageButtons?: boolean;
}

export interface SheetChatCardRequest {
  title: string;
  subtitle?: string;
  traits?: readonly string[];
  content: string;
  formula?: string;
  damageFormula?: string;
  damageType?: string;
  damageRef?: RollDamageRef;
  damageKinds?: StructuredRollInput['damageKinds'];
  rollMode?: RollMode;
  speakerAlias?: string;
  /** The item the text belongs to: its links take their numbers from there. */
  itemId?: string;
  /** The same item when the actor has it no more or never had it: the message keeps it for the buttons. */
  item?: ItemDocument;
  img?: string | null;
  actionCost?: string | number | null;
  /** Small print: level, price, "heightened +2". */
  footer?: readonly string[];
  /** An unidentified item: only the GM reads the small print. */
  footerHidden?: boolean;
  /** A long text starts folded. */
  collapsed?: boolean;
  notes?: readonly ChatCardOutcomeNote[];
  template?: EffectArea | null;
  /** Buttons that go on from the card. They run `onHudAction`, ids start with `card:`. */
  actions?: readonly ChatCardFollowUpAction[];
  /** Token the card belongs to: an unlinked one has its own statistics. */
  speakerTokenId?: string;
  inspect?: RollInspection;
}

export interface SheetDropPayload {
  kind: string;
  id: string;
  name: string;
  packId?: string;
  documentType?: string;
  rawDocument?: Record<string, unknown>;
  /** Name of a dragged condition in the system, and its value. */
  slug?: string;
  conditionValue?: number | null;
  /** Actor the item was dragged from, when it was another sheet. */
  actorId?: string;
  /** Token the item was dragged from: an unlinked one carries things of its own. */
  tokenId?: string;
  /** Item of that actor, for cards whose `id` is not the item. */
  itemId?: string;
  /** Dropped with Shift: a thing for somebody else's character is a present, not an offer to trade. */
  gift?: boolean;
  /** Optional target container item id when dropping into an inventory container. */
  targetContainerId?: string | null;
  /** Place on the sheet that only the system understands: a feat slot, for one. */
  targetSlot?: string | null;
}

/**
 * Typed host API injected into every Actor / Item sheet registered via `GameSystemPlugin`.
 * Handles DataModel updates, ownership ACL (OWNER / OBSERVER / LIMITED), embedded items,
 * structured chat rolls with modifier breakdown, prototype token editing, player assignment,
 * compendium opening, and drag-and-drop — keeping sheets completely decoupled from client internals.
 */
export interface SheetContext<
  TDoc extends ActorDocument | ItemDocument = ActorDocument | ItemDocument,
> {
  readonly documentType: 'Actor' | 'Item';
  /** Prepared document (after active system `prepareActorData` / `prepareItemData`). */
  getDocument(): TDoc | null;
  /** Raw persisted document before derived calculation. */
  getRawDocument(): TDoc | null;
  readonly revision: { readonly value: number };
  readonly isGm: boolean;
  /** Role of the viewer among the users of the world (`USER_ROLES`). */
  readonly viewerRole?: UserRole;
  /** Color of the user that this actor, or the owner of this item, belongs to. */
  getUserColor?(): string | undefined;
  readonly permission: OwnershipLevel;
  /** `true` when viewer can edit (`isGm || permission >= OWNER`). */
  readonly editable: boolean;
  /** `true` when non-GM viewer only holds LIMITED visibility (hides full mechanical details). */
  readonly isLimited: boolean;
  /**
   * The viewer does not own the actor, but takes things from it and puts things into it: a chest, a shop,
   * a dead creature (`ActorLootProvider`). They are dropped on the sheet like on any other.
   */
  readonly isLootable?: boolean;
  /** Takes a thing from such an actor for the creature of the viewer; absent when they have none. */
  readonly takeItem?: (itemId: string) => void;
  /** Tokens the GM has selected, other than those of this actor. */
  getSelectedTokens?(): readonly {
    readonly id: string;
    readonly name: string;
    readonly img: string;
    readonly isPlayerOwned: boolean;
  }[];
  /** Everything that these tokens carry goes to this actor; the answer says how many had something. */
  lootTokens?(tokenIds: readonly string[]): Promise<number>;
  /** Everything this actor carries goes to another one of the world. */
  sendEverything?(actorId: string): Promise<boolean>;
  readonly locale: { readonly value: 'ru' | 'en' };
  readonly parentActorId?: string | null;
  /** Token whose own copy of the actor is open. */
  readonly tokenId?: string;
  /** That token as the viewer knows it: its name is empty while it is hidden from the players. */
  getToken?(): Pick<TokenDocument, 'name' | 'overlayEffect' | 'flags'> | null;
  /** Patches top-level or nested `system` fields on the document with ACL validation and live re-prep. */
  updateDocument(patch: Partial<TDoc> & { system?: Record<string, unknown> }): void;
  /** Embedded Item helpers (applicable to Actor sheets). The item may ask for choices first. */
  addEmbeddedItem(item: ItemDocument): void;
  /** Puts made or bought things into the inventory one after another: each joins an equal stack. */
  receiveItems?(items: readonly ReceivedItem[]): Promise<void>;
  updateEmbeddedItem(
    itemId: string,
    patch: Partial<ItemDocument> & { system?: Record<string, unknown> },
  ): void;
  deleteEmbeddedItem(itemId: string): void;
  /** Posts a structured roll card into Chat with full modifier breakdown. */
  roll(request: SheetRollRequest): void;
  /** Posts a descriptive item/spell/action card to Chat. */
  postChatCard(request: SheetChatCardRequest): void;
  /** Opens a floating Item sheet window for an embedded or world item. */
  openItemSheet(item: ItemDocument): void;
  /** Opens TokenConfigWindow in Prototype Token mode for this actor. */
  openPrototypeTokenConfig(): void;
  /** Opens OwnershipWindow for this document. */
  openOwnership(): void;
  /** Opens the active system Compendium Browser (with optional tab/category/facet deep-link filter). */
  openCompendium(filter?: CompendiumBrowserFilter): void;
  /** Opens the active system Character Builder wizard (creating or updating this actor). */
  openCharacterBuilder?(actorId?: string): void;
  /** Opens the world File Browser to pick an image/media asset (e.g. actor portrait or item icon). */
  openFilePicker?(options: {
    accept?: 'image' | 'audio' | 'video' | 'all';
    onPick: (ref: string) => void;
  }): void;
  /** Address for `<img>` of a stored picture: files of the world library are kept as `asset:<hash>`. */
  imageUrl?(src: string): string;
  /** Optional initial tab requested when opening the sheet (e.g. from Party links or `showSheet`). */
  readonly initialTab?: string;
  /** Opens a picture in its own window; the GM can show it to the players from there. */
  showImage?(image: { src: string; title: string }): void;
  /** Broadcasts this sheet to connected players who have permission to view it (GM only). */
  showSheetToPlayers?(tab?: string): void;
  /** Seconds of the game clock: how long the effects still last. */
  getWorldTime?(): number;
  /** Items of the world the viewer may see. */
  getWorldItems?(): readonly ItemDocument[];
  /** Opens a sheet to read: `Item.<id>` of the world or the id of a compendium entry. */
  viewItem?(ref: string): void;
  /** Optional lazy TipTap rich-text editor component provided by the host (zero bundle duplication). */
  readonly richTextEditor?: unknown;
  /** Reads a registered world/system setting value (e.g. PF2e variant rules like `freeArchetype`). */
  getSystemSetting?<T = unknown>(key: string): T | undefined;
  /** Updates a registered world/system setting value (GM only, e.g. `showPartyStats`, `activeParty`). */
  setSystemSetting?(key: string, value: unknown): void;
  /** Asks what an action needs to know (`TokenHudInteractionResult.dialog`); the answer runs the next one. */
  showActionDialog?(dialog: TokenHudDialog, run: (actionId: string) => void): void;
  /** Opens a window registered with `registerActorPanel` for this actor; when it is open, closes or raises it. */
  toggleActorPanel?(panelId: string, arg: string): void;
  /** Why the actor cannot roll initiative now; `null` = it can. */
  initiativeBlock?(): 'noEncounter' | 'alreadyRolled' | null;
  /** The person puts the area on the scene with the mouse; an emanation goes around the actor's token. */
  placeTemplate?(area: EffectArea): void;
  /** Places a token for this actor on the current scene. */
  spawnTokenOnScene?(): void;
  /** Places a token for any world actor on the current scene (GM only; e.g. Party sheet). */
  spawnActorToken?(actorId: string): void;
  /** Opens another world actor's sheet window (e.g. clicking a Party member or Familiar master). */
  openActorSheet?(actorId: string, tab?: string): void;
  /** Rolls a check on behalf of another world actor (GM only, e.g. Party secret Perception). */
  rollActor?(actorId: string, request: SheetRollRequest): void;
  /** Delivers a dropped item/coin payload onto another actor (e.g. Party Stash member sidebar). */
  dropOnActor?(targetActorId: string, payload: SheetDropPayload): void;
  /** Opens a tool window of the system. */
  openSystemTool?(toolId: string): void;
  /** Returns all world actors (for Familiar→Master, Party→Members, Loot→Split coins). */
  getWorldActors(): readonly ActorDocument[];
  /** Updates another world actor (e.g., Party group rest, XP distribution, Loot transfers). */
  updateWorldActor?(
    actorId: string,
    patch: Partial<ActorDocument> & { system?: Record<string, unknown> },
  ): void;
  /** Returns all world users for character assignment. */
  getWorldUsers(): readonly UserDocument[];
  /** Assigns (or unassigns when `userId === null`) this actor as a player's character + grants OWNER. */
  assignCharacterToUser(userId: string | null): void;
  /** Handles a drag-and-drop payload from world directories or compendium browser onto the sheet. */
  handleDrop(payload: SheetDropPayload): void;
  /** Item of another actor behind a dragged card, if the viewer may take it. */
  draggedItem?(payload: SheetDropPayload): ItemDocument | null;
  /** Any item behind a dragged card, for an item sheet that keeps a reference to it. */
  droppedItem?(payload: SheetDropPayload): Promise<ItemDocument | null>;
  /** Sheet of the actor that has this item: what happens to things on the item goes through it. */
  ownerSheet?(): SheetContext<ActorDocument>;
  /** Module-contributed extra tabs for this document type. */
  getExtraTabs(): readonly SheetTabRegistration[];
}

/** A small window over a part of an actor, `AttackPopout` of PF2e: an attack without the whole sheet. */
export interface ActorPanelRegistration {
  readonly id: string;
  /** Gets the `SheetContext` of the actor as `ctx` and what the window is about as `arg`. */
  readonly component: unknown;
  readonly defaultWidth?: number;
  /** Height of a window that scrolls; without it the window is as high as what it shows. */
  readonly defaultHeight?: number;
  readonly icon?: string;
  /** An open window comes to the front instead of closing at the second click. */
  readonly staysOpen?: boolean;
  /** One window per actor, whatever `arg` says. */
  readonly single?: boolean;
  /** `null` when the actor has nothing of the kind: the window does not open. */
  title(actor: ActorDocument, arg: string, locale: 'ru' | 'en'): string | null;
}

export interface SheetRegistration {
  id: string;
  documentType: 'Actor' | 'Item';
  types?: string[];
  label: string;
  isDefault?: boolean;
  component?: unknown;
  defaultWidth?: number;
  defaultHeight?: number;
  minWidth?: number;
  minHeight?: number;
}

// ---------------------------------------------------------------------------
// Lazy Compendium + Desktop SQLite FTS5 Backend & System Browser / Builder
// ---------------------------------------------------------------------------
export interface CompendiumBackendRecord {
  id: string;
  name: string;
  altName?: string;
  type: string;
  description?: string;
  payload: Record<string, unknown>;
}

export interface CompendiumBackendSearchOptions {
  text?: string;
  type?: string;
  limit?: number;
  offset?: number;
}

/**
 * Pluggable compendium index storage provided by the host app:
 * - On Desktop (Tauri): backed by SQLite WAL + FTS5 trigram search (`DesktopStorageAdapter`).
 * - On Web / tests: backed by in-memory / IndexedDB lazy storage.
 */
export interface CompendiumSearchBackend {
  readonly backend: 'sqlite-fts5' | 'memory';
  /** Returns currently stored pack version stamp (or null if not seeded yet). */
  getSeededVersion(packKey: string): Promise<string | null>;
  /** Seeds/replaces pack records inside the backend (runs once per version stamp). */
  seedPack(
    packKey: string,
    version: string,
    records: readonly CompendiumBackendRecord[],
  ): Promise<void>;
  /** Full-text search over seeded records (trigram FTS5 on desktop). */
  search(
    packKey: string,
    query: CompendiumBackendSearchOptions,
  ): Promise<CompendiumBackendRecord[]>;
  /** Returns total seeded count for a pack. */
  count(packKey: string): Promise<number>;
}

/**
 * Deep-link filter payload accepted by `SheetContext.openCompendium(...)` and
 * `CompendiumBrowserContext` (e.g., opening the Feats tab pre-filtered by class/level/traits).
 */
export interface CompendiumBrowserFilter {
  readonly tab?: string;
  readonly category?: string;
  readonly text?: string;
  readonly filters?: Readonly<{
    category?: string;
    categories?: readonly string[];
    minLevel?: number;
    maxLevel?: number;
    rarities?: readonly string[];
    traits?: readonly string[];
    traitMode?: 'and' | 'or';
    /** Entries with any of these traits are left out. */
    omitTraits?: readonly string[];
    traditions?: readonly string[];
    /** Cost of actions: `1`, `2`, `3`, `reaction`, `free`, `passive`. */
    actionCosts?: readonly string[];
    actionCategory?: string;
    actionCategories?: readonly string[];
    /** Ranks of spells; 0 = cantrips. */
    spellRanks?: readonly number[];
    /** Kinds of spells: `cantrip`, `focus`, `ritual`, `spell`. */
    spellCategories?: readonly string[];
    source?: string;
    featCategory?: string;
    featCategories?: readonly string[];
    onlyTranslated?: boolean;
    [key: string]: unknown;
  }>;
}

export interface CompendiumBrowserContext {
  readonly locale: { readonly value: 'ru' | 'en' };
  readonly isGm: boolean;
  readonly initialTab?: string;
  readonly initialCategory?: string;
  readonly initialQuery?: string;
  readonly initialFilters?: CompendiumBrowserFilter['filters'];
  /** Reactive deep-link filter request: lets an already-open browser jump to a new tab/filter. */
  readonly filterRequest?: { readonly value: CompendiumBrowserFilter | null };
  importActor(actor: ActorDocument): void;
  importItem(item: ItemDocument): void;
  spawnActorOnScene(actor: ActorDocument): void;
  postChatCard?(request: SheetChatCardRequest): void;
  openActorSheet?(actorId: string): void;
  openItemSheet?(itemId: string): void;
  close(): void;
}

export interface SystemCompendiumBrowserRegistration {
  id: string;
  label: string;
  labelEn?: string;
  component: unknown;
  defaultWidth?: number;
  defaultHeight?: number;
  /** Optional lazy loader trigger so the host can pre-warm or report stats. */
  ensureLoaded?: () => Promise<{ count: number; backend: 'sqlite-fts5' | 'memory' }>;
  /** Instantiates a compendium entry by id (used for drag-and-drop directly from compendium to sheet/canvas). */
  instantiateEntry?: (
    entryId: string,
    locale?: 'ru' | 'en',
  ) => Promise<{ kind: 'Actor'; doc: ActorDocument } | { kind: 'Item'; doc: ItemDocument } | null>;
}

export interface CharacterBuilderContext {
  readonly locale: { readonly value: 'ru' | 'en' };
  readonly existingActor?: ActorDocument | null;
  onComplete(actor: ActorDocument, isUpdate: boolean): void;
  close(): void;
}

export interface CharacterBuilderRegistration {
  id: string;
  label: string;
  labelEn?: string;
  component: unknown;
  defaultWidth?: number;
  defaultHeight?: number;
}

export type SystemToolCategory = 'encounter' | 'treasure' | 'import' | 'gm' | 'player';

export interface SystemToolSpawnTokenInput {
  readonly actor: ActorDocument;
  readonly x?: number;
  readonly y?: number;
  readonly name?: string;
  readonly hidden?: boolean;
  readonly disposition?: TokenDocument['disposition'];
  readonly scale?: number;
}

export interface SystemToolContext {
  readonly locale: { readonly value: 'ru' | 'en' };
  readonly isGm: boolean;
  readonly revision: { readonly value: number };
  getWorldActors(): readonly ActorDocument[];
  getSceneGrid(): { size: number; distance: number; width: number; height: number } | null;
  /** Creates or upserts an Actor in the world and returns the prepared actor document. */
  createActor(
    actor: ActorDocument,
    options?: { openSheet?: boolean; spawnOnScene?: boolean },
  ): ActorDocument;
  /** Spawns one or more tokens on the active scene (creating world actors if needed) and optionally adds them to Combat. */
  spawnTokensOnScene(
    entries: readonly SystemToolSpawnTokenInput[],
    options?: { addToCombat?: boolean; startCombat?: boolean },
  ): readonly TokenDocument[];
  openActorSheet(actorId: string): void;
  postChatCard?(request: SheetChatCardRequest): void;
  notify?(message: string, tone?: 'info' | 'success' | 'warning' | 'danger'): void;
  close(): void;
}

export interface SystemToolRegistration {
  id: string;
  label: string;
  labelEn?: string;
  description?: string;
  descriptionEn?: string;
  icon: string;
  category: SystemToolCategory;
  gmOnly?: boolean;
  component: unknown;
  defaultWidth?: number;
  defaultHeight?: number;
  minWidth?: number;
  minHeight?: number;
}

/**
 * The calendar the clock of the world shows. It counts the days of the Earth under other names; without
 * `era` it is the calendar of the Earth itself.
 */
export interface CalendarRegistration {
  id: string;
  label: { ru: string; en: string };
  /** Added to the year of the Earth. */
  yearOffset: number;
  era?: { ru: string; en: string };
  /** Twelve names from January on; the Russian ones in the genitive ("5 abadiya"). */
  months?: { ru: readonly string[]; en: readonly string[] };
  /** Seven names from Monday on. */
  weekdays?: { ru: readonly string[]; en: readonly string[] };
}

export interface SystemBundleLoadOptions {
  /** Overrides manifest.id to align with catalog id (e.g. `'pf2e'`). */
  systemIdOverride?: string;
  getWorldActors?: () => ReadonlyMap<string, ActorDocument> | readonly ActorDocument[];
  getEncounter?: () => EncounterView | null;
  /** Where the creature is: its token, or the first one of the actor in the scene on the canvas. */
  getPlace?: (actorId: string, tokenId?: string) => PlaceView | null;
  compendiumBackend?: CompendiumSearchBackend | null;
  compendiumUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface SystemBundleModule {
  createSystemPlugin: (options?: SystemBundleLoadOptions) => GameSystemPlugin;
}

export interface ConditionVisualSpec {
  readonly slug: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly descriptionRu?: string;
  readonly descriptionEn?: string;
  /** Resolved URL/path to the official color icon (e.g. `./systems/pf2e/icons/conditions/frightened.webp`). */
  readonly img: string;
  readonly valued: boolean;
  readonly maxValue?: number;
  readonly color?: string;
  /** Not a condition: only the picture of a token overlay such as `dead`. */
  readonly overlayOnly?: boolean;
}

export interface EntityIconResolver {
  /** Resolves an entity's raw image path (or category fallback) to a servable color icon URL. */
  resolveIcon(imgPath: string | null | undefined, category?: string): string | null;
}

export interface SystemHudAction {
  id: string;
  category: 'attacks' | 'spells' | 'skills' | 'actions' | 'stances' | 'items';
  label: string;
  formula?: string;
  subtitle?: string;
  img?: string;
  itemId?: string;
  actorId?: string;
  kind?: 'strike' | 'spell' | 'skill' | 'save' | 'action' | 'item';
  damageFormula?: string;
  damageType?: string;
  /** The check and the damage as the system knows them; then `formula` is only shown. */
  check?: RollCheckRef;
  damageRef?: RollDamageRef;
  traits?: readonly string[];
  description?: string;
  execute?: () => void | Promise<void>;
}

export interface HudActionProvider {
  id: string;
  getActionsForToken: (token: TokenDocument, actor: ActorDocument | null) => SystemHudAction[];
}

// ---------------------------------------------------------------------------
// PF2e-HUD-Style Rich Persistent HUD & Hover Tooltip Contracts (System-Agnostic)
// ---------------------------------------------------------------------------
export interface TokenHudStatPill {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly value: string;
  readonly formula?: string;
  readonly kind?: 'save' | 'skill' | 'check' | 'ac' | 'dc';
  /** What a click rolls; `formula` alone is a bare number. */
  readonly check?: RollCheckRef;
  /** Minimalist Lucide icon name (e.g. 'castle', 'zap', 'sparkles', 'eye', 'eye-off', 'hand'). */
  readonly icon?: string;
  /** Semantic color accent matching PF2e HUD stat blocks. */
  readonly color?: string;
  readonly tooltip?: string;
  readonly clickable?: boolean;
}

export interface TokenHudResourceCounter {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly icon: string;
  readonly tone?: 'accent' | 'danger' | 'info' | 'warning';
  readonly actionId?: string;
  readonly tooltip?: string;
}

export interface TokenHudToggle {
  readonly id: string;
  readonly label: string;
  readonly active: boolean;
  readonly icon?: string;
  readonly tooltip?: string;
}

export interface TokenHudEffectBadge {
  readonly id: string;
  readonly label: string;
  readonly img?: string;
  readonly badge?: string;
  readonly duration?: string;
  readonly slug?: string;
  readonly isCondition?: boolean;
  readonly tooltip?: string;
  readonly removeActionId?: string;
  /** Source item of the effect (missing for plain conditions). */
  readonly itemId?: string;
  /**
   * A condition here is one the system knows more about than its value: something else keeps it on the
   * creature, or there are several of the kind. It takes the place of the status with its slug.
   */
  readonly group?: 'affliction' | 'condition' | 'effect';
  readonly description?: string;
  /** Localized remaining duration, e.g. "3 rounds remaining". */
  readonly remaining?: string;
  readonly expired?: boolean;
  /** Must be hidden from players: `label` and `description` hold the real data. */
  readonly unidentified?: boolean;
  readonly isAura?: boolean;
  /** Held by another item: it cannot be changed or removed. */
  readonly locked?: boolean;
  readonly sustained?: boolean;
  readonly badgeType?: 'counter' | 'formula' | 'value';
  readonly increaseActionId?: string;
  readonly decreaseActionId?: string;
  readonly chatActionId?: string;
  /** Opens the sheet or the editor behind it. */
  readonly editActionId?: string;
  /** Click, when it does something else than count up: rolls the damage. */
  readonly rollActionId?: string;
  /** One more button of the tooltip. */
  readonly extraAction?: { readonly label: string; readonly actionId: string };
  /** What keeps it on the creature, in the viewer's language. */
  readonly appliedBy?: string;
}

export interface TokenHudShieldInfo {
  readonly current: number;
  readonly max: number;
  readonly acBonus: number;
  readonly hardness: number;
  readonly raised: boolean;
  readonly broken: boolean;
}

export interface TokenHudDyingInfo {
  readonly value: number;
  readonly max: number;
  readonly wounded: number;
  readonly doomed?: number;
}

export interface TokenHudInfoBadge {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly active: boolean;
  readonly tooltip?: string;
}

export interface TokenHudNpcExtras {
  readonly recallKnowledgeDc: number | null;
  readonly recallKnowledgeTooltip?: string;
  readonly traitsTooltip?: string;
  readonly hasNotes?: boolean;
  /** NPC notes popup. `privateNotes` is filled for the GM only. */
  readonly notes?: {
    readonly traits: readonly string[];
    readonly blurb: string;
    readonly publicNotes: string;
    readonly privateNotes: string;
  };
}

export interface TokenHudDrawerVariantChip {
  readonly id: string;
  readonly label: string;
  readonly formula?: string;
  readonly actionId?: string;
  readonly tone?: 'attack' | 'damage' | 'crit' | 'trait' | 'default';
  readonly tooltip?: string;
  /** Run by the right button: asks for another statistic, DC or penalty first. */
  readonly alternateActionId?: string;
  /** Selected state of a toggle chip (versatile damage type, two-hand grip, blast action cost). */
  readonly active?: boolean;
  readonly disabled?: boolean;
}

/** One extra line of chips on a card (versatile types, grip, draw / stow, alternative damage). */
export interface TokenHudDrawerChipRow {
  readonly id: string;
  readonly label?: string;
  readonly chips: readonly TokenHudDrawerVariantChip[];
}

/** Small icon button of a card (carry type, invest, repair, identify, edit, delete...). */
export interface TokenHudItemControl {
  readonly id: string;
  readonly label: string;
  /** Lucide icon name from the `@delve/ui` registry. */
  readonly icon: string;
  readonly actionId: string;
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly tone?: 'default' | 'danger';
  /** The UI must ask for a second click before it sends `actionId`. */
  readonly confirm?: boolean;
}

/** Numeric field of a card: quantity, uses, charges, frequency. */
export interface TokenHudItemCounter {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly max?: number;
  readonly decActionId: string;
  readonly incActionId: string;
}

/** Drop-down of a card. The UI sends `actionPrefix + value`. */
export interface TokenHudItemSelect {
  readonly id: string;
  readonly label: string;
  readonly selected: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly actionPrefix: string;
}

export interface TokenHudDrawerItem {
  readonly id: string;
  readonly label: string;
  /** What `formula` rolls: the system prepares it against the target. */
  readonly check?: RollCheckRef;
  /** Run by the right button: asks for another statistic, DC or penalty first. */
  readonly alternateActionId?: string;
  /** Opens the text of the action, when it is not on the card itself (`description`). */
  readonly describeActionId?: string;
  /** Sends that text to the chat. */
  readonly chatActionId?: string;
  /** The button of the card does something without dice (rest, a message in the chat). */
  readonly noRoll?: boolean;
  /** Overrides the roll mode of the chat, e.g. for secret checks. */
  readonly rollMode?: SheetRollRequest['rollMode'];
  readonly subtitle?: string;
  readonly img?: string;
  readonly actionCost?: string;
  readonly actionGlyph?: '1' | '2' | '3' | 'R' | 'F' | 'P';
  readonly rankCode?: 'U' | 'T' | 'E' | 'M' | 'L';
  readonly rarity?: 'common' | 'uncommon' | 'rare' | 'unique';
  readonly badges?: readonly string[];
  readonly formula?: string;
  readonly mapButtons?: readonly {
    readonly label: string;
    readonly formula: string;
    /** When set, the UI sends this action instead of rolling `formula` (attacks that spend ammunition). */
    readonly actionId?: string;
  }[];
  /** General clickable variant chips (skill sub-actions, attack MAP, damage/crit, traits). */
  readonly variantChips?: readonly TokenHudDrawerVariantChip[];
  readonly damageFormula?: string;
  readonly damageType?: string;
  /** Damage the system counts itself: the item offers a damage and a critical damage button. */
  readonly damageRef?: RollDamageRef;
  /** Hints of the two buttons: "2 * (1d8 + 4) slashing". */
  readonly damageText?: string;
  readonly critDamageText?: string;
  readonly traits?: readonly string[];
  /** `traits` in the viewer's language, in the same order. */
  readonly traitLabels?: readonly string[];
  readonly kind?:
    | 'strike'
    | 'spell'
    | 'skill'
    | 'save'
    | 'action'
    | 'feat'
    | 'item'
    | 'condition'
    | 'toggle'
    | 'macro';
  readonly itemId?: string;
  readonly actorId?: string;
  readonly conditionSlug?: string;
  readonly actionId?: string;
  readonly toggleActive?: boolean;
  readonly proficient?: boolean;
  /** Cast rank of a spell. Rituals have none. */
  readonly rank?: number;
  /** A click must ask which of `variantChips` to use (Arrest a Fall, Grab an Edge). */
  readonly chooseVariant?: boolean;
  readonly requireTrained?: boolean;
  readonly bulkText?: string;
  readonly secondaryAction?: { readonly label: string; readonly actionId: string };
  readonly uses?: { readonly value: number; readonly max: number };
  readonly description?: string;
  readonly template?: Readonly<EffectArea> | null;
  /**
   * Window of the game system that a click on the hotbar opens and closes instead of the use of the
   * card (`registerActorPanel`).
   */
  readonly panel?: { readonly id: string; readonly arg: string };
  /** Nesting level: contents of a container, feats granted by another feat. */
  readonly depth?: number;
  /** Spent, stowed or otherwise unavailable card, drawn dimmed. */
  readonly inactive?: boolean;
  readonly chipRows?: readonly TokenHudDrawerChipRow[];
  readonly controls?: readonly TokenHudItemControl[];
  readonly counters?: readonly TokenHudItemCounter[];
  readonly selects?: readonly TokenHudItemSelect[];
}

export interface TokenHudDrawerSection {
  readonly title: string;
  readonly badge?: string;
  /** Optional numeric modifier shown on clickable Skill block headers (`+7 Атлетика [Э]`). */
  readonly headerMod?: string;
  readonly headerFormula?: string;
  readonly headerCheck?: RollCheckRef;
  readonly headerRankCode?: 'U' | 'T' | 'E' | 'M' | 'L';
  readonly headerRankLabel?: string;
  readonly headerActionId?: string;
  /** Optional counter slider on section header (e.g. Focus Pool `< 1/1 >`). */
  readonly headerCounter?: {
    readonly value: number;
    readonly max: number;
    readonly decActionId: string;
    readonly incActionId: string;
  };
  readonly items: readonly TokenHudDrawerItem[];
}

export interface TokenHudDrawerGroup {
  readonly id: 'actions' | 'items' | 'spells' | 'skills' | 'feats' | 'extras';
  readonly label: string;
  readonly icon: string;
  readonly disabled?: boolean;
  readonly columns?: 1 | 2 | 3;
  readonly supportsHideUntrained?: boolean;
  readonly wealth?: { readonly coinsGp: string; readonly totalGp: string };
  readonly bulkBar?: {
    readonly carried: string;
    readonly encumberedAfter: number;
    readonly max: number;
    readonly pct: number;
    readonly isEncumbered: boolean;
    readonly isOverMax: boolean;
  };
  readonly initiativeBar?: {
    readonly selected: string;
    readonly options: readonly { readonly value: string; readonly label: string }[];
  };
  readonly headerSummary?: string;
  readonly headerAction?: {
    readonly label: string;
    readonly actionId: string;
    readonly icon?: string;
  };
  readonly sections: readonly TokenHudDrawerSection[];
}

export interface TokenHudModel {
  readonly systemId: string;
  readonly actorType?: string;
  readonly subtitle?: string;
  readonly level?: number | null;
  readonly alliance?: 'party' | 'opposition' | 'neutral' | null;
  readonly ac?: { readonly value: number; readonly tooltip?: string } | null;
  readonly shield?: TokenHudShieldInfo | null;
  readonly dying?: TokenHudDyingInfo | null;
  /** `type` is the system's movement type (`land`, `fly`...); the HUD remembers which one is shown. */
  readonly speeds?: readonly {
    readonly label: string;
    readonly value: number;
    readonly type?: string;
  }[];
  readonly perception?: TokenHudStatPill | null;
  readonly saves?: readonly TokenHudStatPill[];
  /** Key tactical skills displayed directly on the HUD (Stealth & Athletics in PF2e HUD). */
  readonly quickSkills?: readonly TokenHudStatPill[];
  /** 5 vertical Info badges matching PF2e HUD (Languages, Senses, Immunities, Resistances, Weaknesses). */
  readonly infoBadges?: readonly TokenHudInfoBadge[];
  /** NPC quick info (Recall Knowledge DC, Traits, Notes) replacing PC Hero/Dying/Wounded sliders. */
  readonly npcExtras?: TokenHudNpcExtras | null;
  readonly resources?: readonly TokenHudResourceCounter[];
  readonly activeEffects?: readonly TokenHudEffectBadge[];
  /** How long conditions last, by slug; those that do not end by themselves are left out. */
  readonly conditionDurations?: Readonly<Record<string, string>>;
  readonly canRest?: boolean;
  readonly iwr?: {
    readonly immunities: readonly string[];
    readonly weaknesses: readonly string[];
    readonly resistances: readonly string[];
  } | null;
  readonly toggles?: readonly TokenHudToggle[];
  readonly drawers?: readonly TokenHudDrawerGroup[];
  /** Hardness of hazards and vehicles. */
  readonly hardness?: number | null;
  readonly tempHp?: number | null;
  readonly stamina?: { readonly value: number; readonly max: number } | null;
  /** Resolve Points (Stamina variant rule); `canSteel` = the actor has Steel Your Resolve. */
  readonly resolve?: {
    readonly value: number;
    readonly max: number;
    readonly canSteel?: boolean;
  } | null;
}

/** What the provider may know about the viewer. Without it the viewer is treated as a player. */
export interface TokenHudViewerContext {
  readonly isGm?: boolean;
  /** `false` blocks actions that need an encounter (stances). */
  readonly inCombat?: boolean;
  /** Seconds, for what effects have left. */
  readonly worldTime?: number;
  /** Reads a world setting of the active game system. */
  readonly getSetting?: (key: string) => unknown;
  /** Items of the world that the viewer sees. */
  readonly getWorldItems?: () => readonly ItemDocument[];
  /** Macros pinned to this actor, listed in the Extras sidebar. */
  readonly macros?: readonly {
    readonly id: string;
    readonly name: string;
    readonly img?: string | null;
  }[];
  /** Chat card whose button is pressed. */
  readonly card?: {
    readonly title: string;
    readonly subtitle?: string;
    readonly traits: readonly string[];
    readonly img?: string;
    readonly damageFormula?: string;
    readonly damageType?: string;
    readonly damageRef?: RollDamageRef;
    readonly damageKinds?: StructuredRollInput['damageKinds'];
    /** Item the message keeps (`SheetChatCardRequest.item`). */
    readonly item?: ItemDocument;
  };
}

export interface TokenHudDialogField {
  readonly id: string;
  readonly label: string;
  readonly type: 'select' | 'number' | 'checkbox';
  readonly value: string | number | boolean;
  /** `select` */
  readonly options?: readonly { readonly value: string; readonly label: string }[];
  /** `number` */
  readonly min?: number;
  readonly max?: number;
  readonly slider?: boolean;
}

/** A question the HUD asks before an action goes on: a choice, an amount, or both. */
export interface TokenHudDialog {
  readonly title: string;
  readonly hint?: string;
  readonly img?: string;
  /** Facts shown above the controls, e.g. the DC of every skill that identifies an item. */
  readonly rows?: readonly {
    readonly label: string;
    readonly value: string;
    readonly hint?: string;
  }[];
  /** Changing the selection runs `actionPrefix + value` and shows the dialog it returns. */
  readonly select?: TokenHudItemSelect;
  readonly form?: {
    readonly fields: readonly TokenHudDialogField[];
    /** Gets the values appended as a query string: `dc=15&agile=true`. */
    readonly actionPrefix: string;
    readonly confirmLabel: string;
    /** What follows the label and depends on the values: a price. */
    readonly confirmNote?: (values: Readonly<Record<string, string | number | boolean>>) => string;
    /** Another button that sends the form, with `id=true` in the answer. */
    readonly alternative?: { readonly id: string; readonly label: string };
    /** The filled in form can be dragged to a shortcut or to the hotbar as this card. */
    readonly drag?: {
      readonly ref: string;
      readonly name: string;
      readonly img?: string;
      /** An attack: the slot asks for the penalty (`map`) on every use. */
      readonly attack?: boolean;
    };
  };
  readonly options?: readonly {
    readonly label: string;
    readonly img?: string;
    readonly hint?: string;
    readonly actionId: string;
  }[];
}

/** A thing that comes into the inventory with what belongs to it: a scroll with its spell. */
export interface ReceivedItem {
  readonly item: ItemDocument;
  readonly companions?: readonly ItemDocument[];
}

export interface TokenHudInteractionResult {
  readonly actorSystemPatch?: Record<string, unknown>;
  readonly actorItemsPatch?: ItemDocument[];
  /** Things the creature gets after the patches, through the `ActorItemsProvider`: they join equal stacks. */
  readonly receiveItems?: readonly ReceivedItem[];
  readonly tokenDispositionPatch?: TokenDocument['disposition'];
  readonly rollRequest?: SheetRollRequest;
  readonly chatCard?: SheetChatCardRequest;
  /** The card takes the place of the one whose button was pressed: another variant of the spell. */
  readonly replacesCard?: boolean;
  /** Show this text in a window of the viewer. */
  readonly describe?: {
    readonly title: string;
    readonly img?: string;
    /** Trait names in the viewer's language. */
    readonly traits?: readonly string[];
    readonly content: string;
  };
  readonly message?: string;
  /** The action was not performed; `message` says why. */
  readonly refused?: boolean;
  /** Conditions to set on the token of the HUD; `null` takes one off. */
  readonly conditions?: Readonly<Record<string, number | boolean | null>>;
  /** Ask the client to open the sheet of an embedded item. */
  readonly openItemSheet?: { readonly itemId: string; readonly actorId: string };
  /** Ask the client to run a macro. */
  readonly executeMacroId?: string;
  /** Nothing happened yet: the answer runs the next action. */
  readonly dialog?: TokenHudDialog;
  /** Opens this window of the actor instead of `dialog`; a token without an actor of its own gets the dialog. */
  readonly panel?: { readonly id: string; readonly arg: string };
  /**
   * Nothing happened yet: the action needs compendium data that is being loaded. The host waits for
   * the promise (it never rejects) and runs the same action once more.
   */
  readonly pending?: Promise<void>;
}

/** How a link to an action (`[[/act grapple dc=20]]`) of a rules text looks. */
export interface TextActionLink {
  readonly label: string;
  /** DC and statistic, shown in brackets. */
  readonly details?: string;
  readonly glyph?: string;
  readonly traits?: readonly string[];
}

/** Whose text it is: the numbers of its links come from there. */
export interface TextSource {
  /** Prepared. */
  readonly actor: ActorDocument | null;
  readonly token?: TokenDocument | null;
  readonly item: ItemDocument | null;
  /** The rank a spell was cast at. */
  readonly rank?: number;
  readonly hasPlayerOwner?: boolean;
}

/** A link that is rolled, with the creature and the item of its text. */
export interface TextLink extends TextSource {
  readonly params: Readonly<Record<string, string>>;
}

/** How a link to a check (`@Check[will|dc:20]`) of a rules text looks. */
export interface TextCheckLink {
  readonly label: string;
  /** Name of a registry icon. */
  readonly icon?: string;
  /** The viewer must not learn the DC from the text, nor from the roll. */
  readonly dcHidden?: boolean;
  /** The link with everything the creature and the item of the text add to it. */
  readonly params?: Readonly<Record<string, string>>;
  /** Words only: the creature of the text makes the check, and it is not the viewer's. */
  readonly plain?: boolean;
  /** What the check is about: the item. */
  readonly name?: string;
}

/** How a link to damage (`@Damage[(@actor.level)d6[fire]]`) looks. */
export interface TextDamageLink {
  readonly label: string;
  readonly icon?: string;
  readonly title?: string;
  /** The creature changes the damage of the text. */
  readonly altered?: boolean;
  /** What a creature gets when the link is dropped on it: persistent damage. */
  readonly dragItem?: ItemDocument;
}

/** How a link to an area (`@Template[cone|distance:15]`) looks. */
export interface TextAreaLink {
  readonly label: string;
  readonly icon?: string;
  /** Feet; the text may hold a formula. */
  readonly distance: number;
}

/** Who reads the text. */
export interface TextLinkViewer {
  readonly isGm: boolean;
  /** The text belongs to a creature or a message of the viewer. */
  readonly knowsDc?: boolean;
  /** The viewer plays the creature of the text. */
  readonly mayAct?: boolean;
  readonly source?: TextSource;
  getSetting?(key: string): unknown;
}

export interface TokenHudModelProvider {
  readonly id: string;
  /**
   * A link to an action in a rules text; `null` for an unknown action. A click sends
   * `act-link:<slug>?<params>` to `onHudAction` of the selected creature.
   */
  actionLink?(
    slug: string,
    params: Readonly<Record<string, string>>,
    locale: 'ru' | 'en',
    isGm: boolean,
  ): TextActionLink | null;
  /** A link to a check. A click sends `check-link:<params>` to `onHudAction` of the creature that rolls. */
  checkLink?(
    params: Readonly<Record<string, string>>,
    locale: 'ru' | 'en',
    viewer: TextLinkViewer,
  ): TextCheckLink | null;
  /** A link to damage; a click rolls `damageRef` with the source `text`. */
  damageLink?(
    params: Readonly<Record<string, string>>,
    locale: 'ru' | 'en',
    viewer: TextLinkViewer,
    label?: string,
  ): TextDamageLink | null;
  areaLink?(
    params: Readonly<Record<string, string>>,
    locale: 'ru' | 'en',
    viewer: TextLinkViewer,
  ): TextAreaLink | null;
  /** Checks for the panel of dice in the chat; `text` stands on the die. */
  quickRolls?(
    locale: 'ru' | 'en',
  ): readonly { readonly text: string; readonly request: SheetRollRequest }[];
  /** Name of a trait in the viewer's language, for cards and dialogs that carry its slug. */
  traitLabel?(slug: string, locale: 'ru' | 'en'): string;
  buildHudModel(
    token: TokenDocument,
    actor: ActorDocument | null,
    locale: 'ru' | 'en',
    viewer?: TokenHudViewerContext,
  ): TokenHudModel | null;
  onHudAction?(
    actor: ActorDocument,
    actionId: string,
    locale: 'ru' | 'en',
    viewer?: TokenHudViewerContext,
  ): TokenHudInteractionResult | null;
}

// ---------------------------------------------------------------------------
// System-Agnostic Token <-> Actor Synchronization Contract (Foundry v13 / PF2e RBV, Size, Bars, Auras)
// ---------------------------------------------------------------------------
/** A scene, as far as its rules for senses are concerned. */
export interface SceneRulesView {
  readonly tokenVision: boolean;
  /** What the game system keeps in the flags of the scene. */
  readonly flags: Readonly<Record<string, unknown>>;
}

export interface TokenSyncContext {
  readonly rulesBasedVision?: boolean;
  /** The scene the token stands in; it may have rules of its own. */
  readonly scene?: SceneRulesView;
  readonly autoscale?: boolean;
  readonly isCreate?: boolean;
  /** Colour of the user who plays the actor: that of the character's player, else of the game master. */
  readonly userColor?: string;
}

export interface TokenSyncPatchResult {
  readonly tokenPatch?: Partial<TokenDocument>;
  readonly defaultActorLink?: boolean;
  readonly forceActorLink?: boolean;
  /** Tokens of this actor are always unlinked (`actorLink: false`), e.g. PF2e troop segments. */
  readonly forceUnlinked?: boolean;
}

/** Spawning specification for multi-token creatures (e.g. PF2e troops with up to 4 contiguous 2×2 segments). */
export interface MultiTokenSpawnSpec {
  /** Total number of segment tokens to create (1..N, based on current actor state such as HP thresholds). */
  readonly count: number;
  /** Footprint multipliers `[dx, dy]` for segments `1..count-1` relative to segment `0`. */
  readonly offsets: ReadonlyArray<readonly [number, number]>;
  /** Force every segment token to be unlinked (`actorLink: false`), recording link intent on the group. */
  readonly forceUnlinked?: boolean;
  /** Optional system-specific flags merged onto every segment token alongside `flags.core.tokenGroup`. */
  readonly buildFlags?: (group: TokenGroupRef) => DocumentFlags;
}

export interface TokenSyncProvider {
  readonly id: string;
  /** True when the system replaces the 4-way Disposition select in TokenConfig with a "Secret Disposition" checkbox (PF2e). */
  readonly usesSecretDispositionOnly?: boolean;
  /** Default prototypeToken overrides applied when creating a new actor of `actor.type`. */
  getDefaultPrototypeToken?(actor: ActorDocument): Partial<ActorDocument['prototypeToken']>;
  /** Returns multi-token spawn details when dropping this actor spawns grouped segment tokens (e.g. PF2e troops). */
  getMultiTokenSpawn?(actor: ActorDocument): MultiTokenSpawnSpec | null;
  /** True when tokens of this actor must stay unlinked (e.g. PF2e troop segments). */
  isForceUnlinked?(actor: ActorDocument): boolean;
  /** Synchronizes derived actor state (size, autoscale, RBV vision/senses, alliance, auras, tokenOverrides) onto a token. */
  syncTokenFromActor?(
    token: TokenDocument,
    actor: ActorDocument,
    ctx?: TokenSyncContext,
  ): TokenSyncPatchResult | null;
  /** Tracked bar attributes offered in TokenConfig Resources (HP, Stamina, Shield, Focus, Resolve, SpecialResources). */
  getTrackedAttributeOptions?(
    actor: ActorDocument | null,
    locale: 'ru' | 'en',
  ): ReadonlyArray<{ readonly value: string; readonly label: string }>;
  /** HUD action that sets a bar edited on the token; `null` when the bar is read-only. */
  getBarActionId?(attribute: string, value: number, current: number): string | null;
  /** Reads a bar attribute value/max/temp/shield from an ActorDocument. */
  readBarAttribute?(
    actor: ActorDocument,
    attribute: string,
  ): {
    readonly value: number;
    readonly max: number;
    readonly temp?: number;
    readonly shield?: number;
    readonly editable?: boolean;
  } | null;
  /** Returns an actor's effective movement speed in feet for a given TokenMovementAction (used by v13 Drag Ruler). */
  getMovementSpeed?(actor: ActorDocument, action: TokenDocument['movementAction']): number;
  /**
   * What a step costs in difficult terrain, in units of the scene. `distance`: what it would cost elsewhere,
   * `difficulty`: 2 for difficult terrain, 3 for greater. Without it the distance is multiplied.
   */
  getTerrainCost?(
    actor: ActorDocument | null,
    step: { readonly distance: number; readonly difficulty: number; readonly gridDistance: number },
  ): number;
  /** Rules of vision that decide about the global light instead of each scene. */
  readonly globalLight?: {
    /** Whether the world or this scene asks for it. */
    isManaged(scene: SceneRulesView): boolean;
    /** Up to this darkness the whole scene is lit. */
    readonly darknessMax: number;
  };
  /** Players open only the doors that a creature of theirs reaches. Without it they open all they see. */
  readonly doorReach?: {
    /** Whether the world asks for it. */
    isChecked(): boolean;
    /** How far the creature reaches, in units of the scene; `null` = it opens no doors. */
    of(actor: ActorDocument, token: TokenDocument): number | null;
  };
}

export interface GridRulesDefinition {
  gridDistanceRule: '5-10-5' | '5-5-5' | 'euclidean' | 'exact';
  defaultGridDistance?: number;
  defaultUnits?: string;
  actionCostBands?: Array<{ actions: number; color: string; multiplier: number }>;
}

/** Somebody in an encounter, with the attitude of its token. */
export interface EncounterFighter {
  readonly actor: ActorDocument;
  readonly disposition: TokenDocument['disposition'];
}

/** What the header of the combat tracker tells the GM about the encounter. */
export interface EncounterMetrics {
  readonly threat: {
    /** Name of the threat for the rules. */
    readonly slug: string;
    readonly label: string;
    readonly value: string;
    readonly color: string;
    readonly tooltip: string;
  };
  readonly award: { readonly label: string; readonly value: string; readonly tooltip: string };
}

export interface InitiativeStatistics {
  readonly selected: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
}

export interface CombatHooksDefinition {
  /** Initiative of a creature as a check of the system; without it a plain `1d20` is rolled. */
  initiativeRoll?: (
    actor: ActorDocument,
    locale: 'ru' | 'en',
    statistic?: string,
  ) => SheetRollRequest | null;
  /** What initiative can be rolled with instead of the usual statistic. */
  initiativeStatistics?: (actor: ActorDocument, locale: 'ru' | 'en') => InitiativeStatistics | null;
  tieBreaker?: InitiativeTieBreaker;
  /** What kind of creature never rolls initiative of its own (a minion); `null` = it does. */
  excludes?: (actor: ActorDocument, locale: 'ru' | 'en') => string | null;
  /** Actors that enter the encounter instead of this one: the members of a party; `null` = it is no group. */
  membersOf?: (actor: ActorDocument) => readonly string[] | null;
  /** Threat and award of the encounter; `null` = nothing to tell yet. */
  metrics?: (
    fighters: readonly EncounterFighter[],
    party: readonly ActorDocument[],
    locale: 'ru' | 'en',
  ) => EncounterMetrics | null;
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
  /** Dotted path inside the actor where the readable article text is mirrored (e.g. `system.details.biography.backstory`). */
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
  /** Called after this plugin's setting changes (from the Settings window or from the GM over the network). */
  onSettingChange<T>(key: string, handler: (value: T, previous: T) => void): Disposable;
}

/** A possible answer to a question that adding an item raises. */
export interface ActorItemChoice {
  readonly value: unknown;
  readonly label: string;
  readonly img?: string;
  /** Item behind the answer: the id of a compendium entry, or `Item.<id>` for one of the world. */
  readonly ref?: string;
  /** Answers of one kind stand together under this name. */
  readonly group?: string;
}

/** A field of a question with several of them: what kind of item to make, of which rank. */
export type ActorItemField = {
  readonly name: string;
  readonly label: string;
} & (
  | { readonly kind: 'checkbox'; readonly initial: boolean }
  | {
      readonly kind: 'select';
      /** The first of the options that fit is chosen to begin with. */
      readonly options: readonly {
        readonly value: string;
        readonly label: string;
        /** Item behind the option, as in `ActorItemChoice`. */
        readonly ref?: string;
        /** Offered only while the other selects have these values. */
        readonly when?: Readonly<Record<string, string>>;
      }[];
    }
);

/** What an item has to know before it can be added: the skill of a feat, the feat of a feat. */
export interface ActorItemQuestion {
  readonly flag: string;
  /** Item that asks; granted items ask as well. */
  readonly itemName: string;
  readonly prompt: string;
  readonly img: string;
  readonly choices: readonly ActorItemChoice[];
  /** The question may be left open; label of that answer. */
  readonly noneLabel?: string;
  /** An answer that is not on the list may be typed in. */
  readonly allowCustom?: boolean;
  /** An item may be dropped on the question; says which. */
  readonly dropLabel?: string;
  /** Why the previous answer was not accepted. */
  readonly note?: string;
  /** Fields in place of the choices; the answer is a record of their values. */
  readonly form?: { readonly fields: readonly ActorItemField[]; readonly submitLabel: string };
}

export type ActorItemAnswer =
  | { readonly kind: 'value'; readonly value: unknown }
  | { readonly kind: 'custom'; readonly text: string }
  | { readonly kind: 'drop'; readonly item: ItemDocument }
  | { readonly kind: 'none' };

/** Difference to the items of an actor: applied to the items as they are when it arrives. */
export interface ActorItemsChange {
  /** New items; the added item goes first, what it granted follows. */
  readonly create: readonly ItemDocument[];
  readonly update: readonly ItemDocument[];
  readonly remove: readonly string[];
  /** Fields of the system data that change as well: coins go into the purse, not among the items. */
  readonly system?: Readonly<Record<string, unknown>>;
  /** Window over the actor where the user goes on: a condition that is more than a value. */
  readonly panel?: { readonly id: string; readonly arg: string };
  readonly notices: readonly { readonly level: 'info' | 'warning'; readonly text: string }[];
}

interface ActorItemsRequest {
  /** Stored actor, without derived data. */
  readonly actor: ActorDocument;
  readonly locale: 'ru' | 'en';
}

/**
 * What the game system does when items get on and off an actor: questions, items that come and go
 * together, one class in place of another.
 */
/** A thing or a kind of coins that a creature can give away in a trade. */
export interface TradeGood {
  readonly id: string;
  /** Name everybody sees: an unidentified thing keeps its secret. */
  readonly name: { readonly ru: string; readonly en: string };
  readonly img: string;
  readonly quantity: number;
  /** Put away into a bag: the other side does not see it. */
  readonly stowed: boolean;
  /** Name as a link to the thing, for a message. */
  readonly link?: string;
}

/** One side of a trade: stored actor and how many pieces of its goods (`TradeGood.id`) it gives. */
export interface TradeOffer {
  readonly actor: ActorDocument;
  readonly marked: Readonly<Record<string, number>>;
}

/** Exchange of things between two creatures; the host runs it for both sides. */
export interface ActorTradeProvider {
  /** Allies see what the other one carries, neutral ones only what is offered; `null` = no trade. */
  relation(self: ActorDocument, other: ActorDocument): 'ally' | 'neutral' | null;
  /** Whether the world lets only those trade who reach each other. */
  checksReach(): boolean;
  /** How far the creature hands things over, in units of the scene. */
  reach(actor: ActorDocument, token: TokenDocument): number;
  goods(actor: ActorDocument): readonly TradeGood[];
  /** What changes on each side; `null` = something offered is not there any more. */
  exchange(
    sides: readonly [TradeOffer, TradeOffer],
    locale: 'ru' | 'en',
  ): Promise<readonly [ActorItemsChange, ActorItemsChange] | null>;
  /** What the table reads during an encounter. `good` is absent when both sides gave something. */
  card(
    exchange: { readonly giver: string; readonly receiver: string; readonly good?: TradeGood },
    locale: 'ru' | 'en',
  ): {
    readonly title: string;
    readonly content: string;
    readonly traits: readonly string[];
    readonly img: string;
    readonly actionCost: string;
  };
}

/** Why a thing stays where it is: it is gone, the bag is not empty, the buyer or the merchant is short of coins. */
export type LootRefusal = 'gone' | 'container' | 'funds' | 'merchantFunds';

export interface LootTransferRequest {
  /** Stored actors, without derived data. */
  readonly from: ActorDocument;
  readonly to: ActorDocument;
  /** Id of an item, or of a kind of coins (`TradeGood.id`). */
  readonly itemId: string;
  /** All by default. */
  readonly quantity?: number;
  readonly containerId?: string | null;
  readonly newStack?: boolean;
  /** The merchant among the two is paid, or pays. */
  readonly isPaid: boolean;
  readonly locale: 'ru' | 'en';
}

/** Changes of the giver and of the receiver. */
export type LootChanges = readonly [ActorItemsChange, ActorItemsChange];

/**
 * Creatures whose things are open to those who do not own them: a chest, a shop, a dead body. The host
 * moves the things for the player who asks.
 */
export interface ActorLootProvider {
  /**
   * Somebody with this access may take things from the actor and put things into it. A token may be
   * marked as dead on its own.
   */
  isOpen(
    actor: ActorDocument,
    access: OwnershipLevel,
    token?: Pick<TokenDocument, 'overlayEffect'> | null,
  ): boolean;
  /** The list of actors names it to those with this access; the others find it on the map. */
  isListed(actor: ActorDocument, access: OwnershipLevel): boolean;
  /**
   * What everybody finds on a dead creature, whatever they may know of it otherwise; `null` = it is
   * alive or not to be looted.
   */
  remains(
    actor: ActorDocument,
    token?: Pick<TokenDocument, 'overlayEffect'> | null,
  ): TokenRemains | null;
  /** Whether the world lets only those take the things who reach the token. */
  checksReach(actor: ActorDocument): boolean;
  /** One of the two is a merchant: the thing is bought from it or sold to it. */
  dealOf(from: ActorDocument, to: ActorDocument): 'purchase' | 'sale' | null;
  /** The thing behind the id: an item, or coins as goods. */
  good(actor: ActorDocument, itemId: string): TradeGood | null;
  /** What to ask before the thing changes hands; `null` = nothing. */
  ask(
    request: Omit<LootTransferRequest, 'quantity' | 'newStack' | 'isPaid'> & {
      /** The viewer may give the thing away for nothing as well. */
      readonly mayGive: boolean;
    },
  ): {
    readonly quantity: number;
    readonly max: number;
    readonly stackable: boolean;
    /** Price of so many pieces, in a deal with a merchant. */
    readonly price?: (quantity: number) => string;
  } | null;
  transfer(request: LootTransferRequest): Promise<LootChanges | LootRefusal>;
  /** Everything the giver carries, coins too; `null` = it has nothing. */
  transferAll(
    from: ActorDocument,
    to: ActorDocument,
    locale: 'ru' | 'en',
  ): Promise<LootChanges | null>;
  /** What the table reads about it. The names are those of the tokens. */
  message(
    deal: {
      readonly from: {
        readonly actor: ActorDocument;
        readonly name: string;
        readonly owned: boolean;
      };
      readonly to: {
        readonly actor: ActorDocument;
        readonly name: string;
        readonly owned: boolean;
      };
      /** Creature of the player who asked, for things that go from one chest to another. */
      readonly requester: string;
      /** Absent when the buyer is short of coins. */
      readonly good?: TradeGood;
      readonly quantity: number;
      readonly isPaid: boolean;
    },
    locale: 'ru' | 'en',
  ): {
    /** Who does it. */
    readonly speaker: string;
    readonly title: string;
    readonly content: string;
    readonly traits: readonly string[];
    readonly img: string;
    readonly actionCost: string;
  };
}

export interface ActorItemsProvider {
  readonly trade?: ActorTradeProvider;
  readonly loot?: ActorLootProvider;
  /** Things in a creature's hands or bags: they change hands, other items are only copied. */
  isGear?(item: ItemDocument): boolean;
  /**
   * Takes pieces of an item off its owner, all by default. `given` is what the other one gets: the item
   * first, then what goes along with it. `null` = there is nothing to take.
   */
  takeItem?(
    request: ActorItemsRequest & { readonly id: string; readonly quantity?: number },
  ): { readonly given: readonly ItemDocument[]; readonly left: ActorItemsChange } | null;
  /** How many pieces can change hands and whether the receiver has such a stack; `null` = all or nothing. */
  askQuantity?(
    request: ActorItemsRequest & {
      readonly item: ItemDocument;
      readonly containerId?: string | null;
    },
  ): { readonly max: number; readonly stackable: boolean } | null;
  /** What a player reads in place of the sheet of an item that is still a secret; `null` = it opens. */
  sheetRefusal?(item: ItemDocument, locale: 'ru' | 'en'): string | null;
  /** An item kept inside one of these, such as a weapon attached to a shield. */
  findNested?(items: readonly ItemDocument[], id: string): ItemDocument | null;
  /** The items with a new version of an item kept inside another one. */
  replaceNested?(items: readonly ItemDocument[], item: ItemDocument): ItemDocument[];
  /** `null` = the user closed a question, and nothing is added. */
  addItem(
    request: ActorItemsRequest & {
      readonly item: ItemDocument;
      /** Where on the sheet it was dropped (`SheetDropPayload.targetSlot`). */
      readonly targetSlot?: string | null;
      /** Container of the actor it goes into (`SheetDropPayload.targetContainerId`). */
      readonly containerId?: string | null;
      /** The item comes from another actor, together with these (`takeItem`). */
      readonly companions?: readonly ItemDocument[];
      /** An item from another actor stays apart from the same ones. */
      readonly newStack?: boolean;
      readonly worldItems?: readonly ItemDocument[];
      /** `null` = closed without an answer. */
      readonly choose: (question: ActorItemQuestion) => Promise<ActorItemAnswer | null>;
    },
  ): Promise<ActorItemsChange | null>;
  removeItems(request: ActorItemsRequest & { readonly ids: readonly string[] }): ActorItemsChange;
  /** Items that follow the state of the actor, such as its level; `null` = nothing to change. */
  refreshItems?(
    request: ActorItemsRequest & {
      readonly worldItems?: readonly ItemDocument[];
      /** `null` = closed: the item comes without the choice. */
      readonly choose?: (question: ActorItemQuestion) => Promise<ActorItemAnswer | null>;
    },
  ): Promise<ActorItemsChange | null>;
}

export interface GameSystemContext extends PluginContext {
  defineActorType<TSystem = Record<string, unknown>>(def: ActorTypeDefinition<TSystem>): Disposable;
  defineItemType<TSystem = Record<string, unknown>>(def: ItemTypeDefinition<TSystem>): Disposable;
  registerDataPipeline(pipeline: SystemDataPipeline): Disposable;
  registerSheet(sheet: SheetRegistration): Disposable;
  registerHudProvider(provider: HudActionProvider): Disposable;
  registerTokenHudProvider(provider: TokenHudModelProvider): Disposable;
  registerTokenSyncProvider(provider: TokenSyncProvider): Disposable;
  /** What a whole scene is like by these rules; the GM sets it in the list of regions. */
  registerSceneFields(fields: readonly SceneFeatureField[]): Disposable;
  registerGridRules(rules: GridRulesDefinition): Disposable;
  registerCombatHooks(hooks: CombatHooksDefinition): Disposable;
  registerCompendiumPack(reg: CompendiumPackRegistration): Disposable;
  registerCompendiumBrowser(reg: SystemCompendiumBrowserRegistration): Disposable;
  registerCharacterBuilder(reg: CharacterBuilderRegistration): Disposable;
  registerSystemTool(reg: SystemToolRegistration): Disposable;
  registerCalendar(reg: CalendarRegistration): Disposable;
  registerWorldSettings(settings: ReadonlyArray<SettingDefinition<unknown>>): Disposable;
  registerDelveActorMapper(mapper: DelveActorMapper): Disposable;
  /** What a player who does not own an actor receives of it: the host cuts the rest off before sending. */
  registerActorView(filter: ActorViewFilter): Disposable;
  registerActorItems(provider: ActorItemsProvider): Disposable;
  registerActorPanel(panel: ActorPanelRegistration): Disposable;
  registerConditionVisuals(specs: readonly ConditionVisualSpec[]): Disposable;
  registerIconResolver(resolver: EntityIconResolver): Disposable;
  registerCombatAutomation(provider: CombatAutomationProvider): Disposable;
  /** Damage types and materials of the system: the dice engine rolls damage by types from then on. */
  registerDamageVocabulary(vocabulary: DamageVocabulary): Disposable;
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
