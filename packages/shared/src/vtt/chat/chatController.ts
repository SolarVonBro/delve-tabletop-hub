import { filterDocumentForUser, type AclUser, type HostFilterContext } from '../../acl/index.js';
import { DiceEngine, type RollResult } from '../../dice/index.js';
import {
  USER_ROLES,
  createDocument,
  type ChatMessageDocument,
  type ItemDocument,
  type RollMode,
  type UserDocument,
} from '../../documents/index.js';
import { cloneDefault } from '../../schema/index.js';
import { parseLinkParams, type TextLinkRef, type TextOrigin } from '../links/index.js';
import {
  parseChatInput,
  type ChatInputError,
  type ChatStyle,
  type ParsedChatCommand,
} from './chatCommands.js';

export interface ChatBubbleEvent {
  tokenId: string;
  sceneId: string | null;
  alias: string;
  text: string;
  style: ChatStyle;
  createdAt: number;
  expiresAt: number;
}

export type ChatCardActionType =
  | 'applyDamage'
  | 'applyEffect'
  | 'reroll'
  | 'undoDamage'
  | 'placeTemplate'
  | 'clearTemplates'
  | 'setInitiative'
  | 'systemAction'
  | string;

export interface ChatCardTemplateMeta {
  t: 'circle' | 'cone' | 'ray' | 'rect';
  distance: number;
  width?: number;
  angle?: number;
  /** What the button that places it says: "cone, 30 ft." */
  label?: string;
}

export interface ChatCardFlatCheck {
  reasonRu: string;
  reasonEn: string;
  dc: number;
  rolled: number;
  passed: boolean;
}

/**
 * Another way to attack with the same weapon: a melee weapon that is thrown, a combination weapon in
 * melee, and that melee form thrown.
 */
export type StrikeUsage = 'thrown' | 'melee' | 'melee-thrown';

/** Action a check belongs to: the game system takes its DC from the target and applies its result. */
export interface RollCheckRef {
  readonly action: string;
  readonly variant?: string;
  /** Statistic the check is made with. */
  readonly statistic?: string;
  /** Button this roll answers: the DC is taken from there, the players do not always know it. */
  readonly card?: { readonly messageId: string; readonly actionId: string };
  /** Weapon, attack or spellcasting entry the roll is made with. */
  readonly item?: string;
  readonly usage?: StrikeUsage;
  /** Attacks already made this turn: the second and the third one get the multiple attack penalty. */
  readonly map?: 1 | 2;
  /** Roll options the source of the roll adds, e.g. those of a link in a text. */
  readonly options?: readonly string[];
  /** The link in a text that is rolled. */
  readonly link?: TextLinkRef;
  /** The creature of the text is the other side of the check, not the target of the roller. */
  readonly versus?: 'text';
  /** The total becomes the initiative of the creature in the active encounter. */
  readonly initiative?: true;
}

/** Damage that the game system counts itself: what deals it, and after which result. */
export interface RollDamageRef {
  /** `text`: a link in a text, that belongs to a creature or to nobody. */
  readonly source: 'strike' | 'spell' | 'blast' | 'text';
  /** Weapon, attack or spell; the element of a blast. */
  readonly item: string;
  /** Usage of a weapon; the kind of a blast. */
  readonly usage?: StrikeUsage | 'ranged';
  /** Spellcasting entry and rank a spell is cast with. */
  readonly entry?: string;
  readonly rank?: number;
  readonly variant?: string;
  /** Damage type and number of actions of a blast. */
  readonly damageType?: string;
  readonly cost?: 1 | 2;
  readonly outcome?: Exclude<DegreeOfSuccess, 'criticalFailure'>;
  /** Attacks made before the one that has hit. */
  readonly map?: 1 | 2;
  readonly options?: readonly string[];
  readonly link?: TextLinkRef;
  /** Message that keeps the item: a scroll is used up before its spell deals damage. */
  readonly message?: string;
}

/** Dice added in the dialog of a damage roll. */
export interface RollEditDice {
  readonly label: string;
  readonly number: number;
  readonly faces: number;
  readonly damageType?: string | null;
  readonly category?: string | null;
}

/** What the roller changed in the dialog; modifiers are named by their slugs. */
export interface RollEdits {
  readonly off?: readonly string[];
  readonly on?: readonly string[];
  readonly added?: readonly {
    readonly label: string;
    readonly value: number;
    readonly type: string;
    /** Of a damage roll only. */
    readonly damageType?: string | null;
    readonly category?: string | null;
  }[];
  readonly dice?: readonly RollEditDice[];
  /** Slug of the substitution used instead of the die; `null` = none. */
  readonly substitution?: string | null;
  readonly rollTwice?: 'normal' | 'fortune' | 'misfortune';
}

/** The DC on the card: whose it is and what circumstances have changed in it. */
export interface RollDcInfo {
  /** "AC", "Fortitude DC". */
  readonly label: string;
  /** The DC without its circumstance bonuses and penalties. */
  readonly preadjusted?: number;
  readonly circumstances?: readonly { readonly label: string; readonly value: number }[];
}

/** Dice or a modifier of a damage roll, as the GM inspects them. */
export interface RollInspectionPart {
  readonly kind: 'dice' | 'modifier';
  readonly slug: string;
  readonly label: string;
  /** "+1d6", "+4". */
  readonly value: string;
  /** Bonus type of a modifier. */
  readonly type?: string;
  readonly damageType?: string;
  readonly category?: string;
  /** `true` = only on a critical hit, `false` = not doubled by it. */
  readonly critical?: boolean;
  readonly enabled: boolean;
}

/** What stood behind a roll: the GM looks it up when a rule did not work as expected. Never sent to players. */
export interface RollInspection {
  readonly type: string;
  /** One name per line: hundreds of them are kept with every roll, and a single text is cheap to copy. */
  readonly domains: string;
  readonly options: string;
  /** Options known only after the dice fell. */
  readonly postRoll?: string;
  /** Dice and modifiers of damage; a check has them on its card. */
  readonly parts?: readonly RollInspectionPart[];
}

export type RerollKeep = 'new' | 'higher' | 'lower';

/** The other roll of a check that was rolled again; the message itself carries the one that counts. */
export interface RerollRecord {
  /** Which of the two counts. */
  readonly kept: 'old' | 'new';
  readonly other: Readonly<Record<string, unknown>>;
  readonly text: string;
  readonly icon: string;
  /** The new roll has other modifiers: its formula is worth showing. */
  readonly changed?: boolean;
}

/** What the rules make of a rolled total. */
export interface SettledRoll {
  readonly degree?: DegreeOfSuccess;
  /** The degree before the rules changed it. */
  readonly unadjusted?: DegreeOfSuccess;
  /** The rule that changed the degree. */
  readonly adjustedBy?: string;
  /** Notes for this result. */
  readonly notes?: readonly ChatCardOutcomeNote[];
  readonly flatChecks?: readonly ChatCardFlatCheck[];
  /** Effects of the roller that end with this roll. */
  readonly spentItems?: readonly string[];
  readonly inspect?: RollInspection;
}

/** What a result has already done to the creatures; the host keeps the data that takes it back. */
export interface RollOutcomeReport {
  /** Lines without names: "Target: Grabbed". */
  readonly lines: readonly string[];
  /** Shown to the GM instead of `lines`; never sent to the players. */
  readonly gmLines?: readonly string[];
  /** Nothing has happened yet: the GM decides with a button. */
  readonly pending?: boolean;
  /** What the GM still has to decide, one button each. */
  readonly options?: readonly { readonly id: string; readonly label: string }[];
  readonly undone?: boolean;
}

/** Button that continues a game-system action from its card, e.g. restoring Hit Points after Repair. */
export interface ChatCardFollowUp {
  readonly label: string;
  readonly actionId: string;
  /** Degrees of success the button is offered for; every result when omitted. */
  readonly outcomes?: readonly DegreeOfSuccess[];
  /** Made by the creatures the viewer has selected, not by the one the card belongs to: a saving throw. */
  readonly bySelected?: boolean;
  /** What the button rolls against. */
  readonly dc?: number;
  /** Only the GM and the author see the DC. */
  readonly dcHidden?: boolean;
  /** Stands after the damage button, or after the one that places the area, and not before them. */
  readonly after?: 'damage' | 'template';
  /** Buttons with the same name stand in one row. */
  readonly row?: string;
  /** Actions it costs, shown next to the label. */
  readonly actionCost?: string;
  /** Nobody can press it: nothing is left to use. */
  readonly disabled?: boolean;
}

/** Line of a roll card shown for some degrees of success only. */
export interface ChatCardOutcomeNote {
  readonly title?: string;
  readonly text: string;
  /** Shown to the GM, or to the GM and the owner of the creature only. */
  readonly visibility?: 'gm' | 'owner';
  readonly outcomes?: readonly DegreeOfSuccess[];
}

/** Only these ids may be run from a chat card: a card can come from another player. */
export const CARD_ACTION_PREFIX = 'card:';

/** What damage or healing did to one creature. */
export interface ChatDamageReport {
  readonly tokenId: string;
  readonly actorId: string | null;
  /** Empty when the player must not know it. */
  readonly name: string;
  /** `{actor}` stands for the name. */
  readonly text: string;
  readonly healing?: boolean;
  /** Persistent damage that began besides. */
  readonly persistent?: readonly string[];
  /** What changed the healing. */
  readonly breakdown?: readonly string[];
  /** Weaknesses and resistances that counted: for the GM, or for all when a player runs the creature. */
  readonly details?: readonly string[];
  readonly detailsForAll?: boolean;
}

/** The report in words. */
export const damageReportText = ({ text, name }: Pick<ChatDamageReport, 'text' | 'name'>): string =>
  text.split('{actor}').join(name);

export interface ChatCardActionPayload {
  messageId: string;
  action: ChatCardActionType;
  /** `applyDamage`: which roll of the message, and how much of it; a negative multiplier heals. */
  rollIndex?: number;
  multiplier?: number;
  /** Ask for a bonus or penalty first. */
  adjust?: boolean;
  /** The shield that takes a part of the blow: the one in use, or the one with this id. */
  shieldBlock?: string | true;
  /** `systemAction`: which follow-up button of the card was pressed. */
  systemActionId?: string;
  /** `reroll`: the point that pays for it, and which result counts. */
  resource?: string;
  keep?: RerollKeep;
  userId: string;
}

export type ChatCardActionHandler = (
  payload: ChatCardActionPayload,
  message: ChatMessageDocument,
) => void | Promise<void>;

/** `history`: the message is older than this machine's part in the game. */
export type ChatMessageListener = (msg: ChatMessageDocument, history: boolean) => void;

export interface PostChatContext {
  author: AclUser & { name: string };
  defaultRollMode?: RollMode;
  users?: readonly Pick<UserDocument, 'id' | 'name' | 'role'>[];
  /** Names of characters and the like; `users` are searched when omitted. */
  resolveWhisper?: (names: readonly string[]) => readonly string[];
  speaker?: {
    scene?: string | null;
    actor?: string | null;
    token?: string | null;
    alias?: string | null;
  };
  rollData?: Record<string, unknown>;
}

export type DamageKindName = 'damage' | 'healing';

export interface StructuredRollModifier {
  label: string;
  value: number;
  type?: string;
  enabled?: boolean;
  suppressed?: boolean;
  slug?: string;
  /** Another value took its place in a reroll. */
  replaced?: boolean;
}

export interface StructuredRollInput {
  label: string;
  formula: string;
  /** The dice have been rolled already, by the rules of the game system on this very machine. */
  evaluated?: RollResult;
  kind?: 'check' | 'attack' | 'damage' | 'spell' | 'save' | 'skill';
  modifiers?: readonly StructuredRollModifier[];
  traits?: readonly string[];
  dc?: number;
  degreeOfSuccess?: DegreeOfSuccess;
  damageFormula?: string;
  damageType?: string;
  flavor?: string;
  content?: string;
  rollMode?: RollMode;
  img?: string | null;
  actionCost?: string | number | null;
  rollTwice?: 'normal' | 'fortune' | 'misfortune';
  flatChecks?: readonly ChatCardFlatCheck[];
  targetName?: string | null;
  /** Lets the host withhold the name from players who cannot see the nameplate. */
  targetTokenId?: string | null;
  /** The DC belongs to a creature whose numbers the players do not know. */
  dcHidden?: boolean;
  check?: RollCheckRef;
  /** The damage this roll is; on any other card: the damage its buttons roll. */
  damageRef?: RollDamageRef;
  damageKinds?: readonly DamageKindName[];
  /** The creature of the message suffers the damage itself, whoever is selected: persistent damage. */
  hitsSpeaker?: boolean;
  /** What the damage does to the defenses of its target, in the words of the game system. */
  damageBypass?: Readonly<Record<string, unknown>>;
  /** What the rules of the one who is hit may ask about; never sent to the players. */
  damageOptions?: readonly string[];
  /** What the damage is made of: "Strength +4", "Flaming +1d6 Fire". */
  damageBreakdown?: readonly string[];
  edits?: RollEdits;
  dcInfo?: RollDcInfo;
  /** Which of `traits` belong to the item, not to the action. */
  itemTraits?: readonly string[];
  /** Further marks of the card: "Fortune (Assurance)", "Range increment 60 ft". */
  tags?: readonly string[];
  /** Players who do not own the creature see neither its modifiers nor the formula. */
  breakdownHidden?: boolean;
  /** Only the GM sees whether the check succeeded. */
  resultHidden?: boolean;
  /** Computes the result by the rules of the system. Lives where the roll is made, never sent. */
  settle?: (roll: { readonly total: number; readonly natural: number | undefined }) => SettledRoll;
  /** Item or spell the roll is made with, when the label says more. */
  title?: string;
  /** Results that count as better ones: `{ success: 'criticalSuccess' }`. */
  raise?: Partial<Record<DegreeOfSuccess, DegreeOfSuccess>>;
  inspect?: RollInspection;
  flanking?: boolean;
  template?: ChatCardTemplateMeta | null;
  actions?: readonly ChatCardFollowUp[];
  notes?: readonly ChatCardOutcomeNote[];
  /** The total is not damage to a creature: no "apply damage" buttons. */
  suppressDamageButtons?: boolean;
}

/** One of the things a card lists: a condition of the creature. */
export interface ChatCardEntry {
  readonly name: string;
  readonly img?: string | null;
  /** Explains it on hover. */
  readonly text?: string;
}

export interface StructuredChatCardInput {
  title: string;
  subtitle?: string;
  traits?: readonly string[];
  content: string;
  formula?: string;
  damageFormula?: string;
  damageType?: string;
  damageRef?: RollDamageRef;
  /** What the damage button of a spell rolls. */
  damageKinds?: readonly DamageKindName[];
  rollMode?: RollMode;
  img?: string | null;
  actionCost?: string | number | null;
  template?: ChatCardTemplateMeta | null;
  /** Small print: level, price, "heightened +2". */
  footer?: readonly string[];
  /** An unidentified item: only the GM reads the small print. */
  footerHidden?: boolean;
  entries?: readonly ChatCardEntry[];
  /** A long text starts folded. */
  collapsed?: boolean;
  isDamageReport?: boolean;
  damageReport?: ChatDamageReport;
  /** Takes the damage of the report back, in the words of the game system; stays on the host. */
  damageUndo?: Readonly<Record<string, unknown>> | null;
  notes?: readonly ChatCardOutcomeNote[];
  inspect?: RollInspection;
  /** Users who alone see the card, besides its author. */
  whisper?: readonly string[];
  /** Item of the speaker that the text belongs to: the links in it take their numbers from there. */
  itemId?: string;
  /** Cast rank of a spell card whose links need it. */
  rank?: number;
  /** The same item when the speaker does not have it any more. */
  item?: ItemDocument;
  actions?: readonly ChatCardFollowUp[];
}

/** What a descriptive card keeps in `rolls[0]`; `null` for a plain text. */
export function buildChatCardRecord(
  input: Omit<StructuredChatCardInput, 'content'>,
): Record<string, unknown> | null {
  const hasMeta = Boolean(
    input.formula ||
    input.damageFormula ||
    input.damageType ||
    input.damageRef ||
    (input.traits && input.traits.length > 0) ||
    input.img ||
    (input.actionCost !== undefined && input.actionCost !== null) ||
    input.template ||
    (input.footer && input.footer.length > 0) ||
    (input.actions && input.actions.length > 0) ||
    (input.notes && input.notes.length > 0) ||
    (input.entries && input.entries.length > 0) ||
    input.damageReport ||
    input.isDamageReport ||
    input.inspect,
  );
  if (!hasMeta) return null;
  return {
    cardOnly: true,
    title: input.title,
    traits: input.traits ? [...input.traits] : [],
    ...(input.formula ? { formula: input.formula } : {}),
    ...(input.damageFormula ? { damageFormula: input.damageFormula } : {}),
    ...(input.damageType ? { damageType: input.damageType } : {}),
    ...(input.damageRef ? { damageRef: cloneDefault(input.damageRef) } : {}),
    ...(input.damageKinds?.length ? { damageKinds: [...input.damageKinds] } : {}),
    ...(input.footer?.length ? { footer: [...input.footer] } : {}),
    ...(input.footer?.length && input.footerHidden ? { footerHidden: true } : {}),
    ...(input.entries?.length ? { entries: input.entries.map((entry) => ({ ...entry })) } : {}),
    ...(input.collapsed ? { collapsed: true } : {}),
    ...(input.img ? { img: input.img } : {}),
    ...(input.actionCost !== undefined && input.actionCost !== null
      ? { actionCost: input.actionCost }
      : {}),
    ...(input.template ? { template: { ...input.template } } : {}),
    ...(input.actions && input.actions.length > 0
      ? { actions: input.actions.map((a) => ({ ...a })) }
      : {}),
    ...(input.isDamageReport ? { isDamageReport: true } : {}),
    ...(input.damageReport ? { damageReport: cloneDefault(input.damageReport) } : {}),
    ...(input.damageUndo ? { damageUndo: cloneDefault(input.damageUndo) } : {}),
    ...(input.notes?.length ? { notes: input.notes.map((note) => ({ ...note })) } : {}),
    ...(input.inspect ? { inspect: cloneDefault(input.inspect) } : {}),
  };
}

/** What is left of the roll that does not count: its dice. */
const diceOnly = (roll: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(['formula', 'total', 'terms', 'breakdown'].map((key) => [key, roll[key]]));

/** The part of a message a card fills. */
export function cardContent(
  input: StructuredChatCardInput,
): Pick<ChatMessageDocument, 'content' | 'flavor' | 'rolls'> {
  const record = buildChatCardRecord(input);
  return {
    flavor: input.subtitle ? `${input.title} — ${input.subtitle}` : input.title,
    content: input.content,
    rolls: record ? [record] : [],
  };
}

/**
 * Flags of a message whose text belongs to an item; a spell may have been cast at a higher rank. `item`: the
 * message keeps the item itself, because the speaker does not have it any more.
 */
export const textOriginFlags = (
  { itemId, rank }: TextOrigin,
  item?: ItemDocument | null,
): ChatMessageDocument['flags'] =>
  itemId
    ? {
        delve: { itemId, ...(rank ? { rank } : {}), ...(item ? { item: cloneDefault(item) } : {}) },
      }
    : {};

/** The item the message keeps. */
export function itemOfMessage(
  message: Pick<ChatMessageDocument, 'flags'> | null | undefined,
): ItemDocument | null {
  const item = message?.flags['delve']?.['item'];
  return typeof item === 'object' && item !== null ? (item as ItemDocument) : null;
}

/** Whose text the message carries. */
export function originOfMessage({ id, speaker, flags }: ChatMessageDocument): TextOrigin {
  const { itemId, rank } = flags['delve'] ?? {};
  return {
    messageId: id,
    ...(speaker.actor ? { actorId: speaker.actor } : {}),
    ...(speaker.token ? { tokenId: speaker.token } : {}),
    ...(typeof itemId === 'string' ? { itemId } : {}),
    ...(typeof rank === 'number' ? { rank } : {}),
  };
}

export type DegreeOfSuccess = 'criticalSuccess' | 'success' | 'failure' | 'criticalFailure';

/**
 * Four-step d20 outcome against a DC: beat it by 10 or more is a critical success, miss it by 10 or
 * more is a critical failure, and a natural 20 / natural 1 moves the result one step up / down.
 */
export function computeDegreeOfSuccess(
  total: number,
  dc: number,
  naturalD20?: number | null,
): DegreeOfSuccess {
  const diff = total - dc;
  let step = diff >= 10 ? 3 : diff >= 0 ? 2 : diff <= -10 ? 0 : 1;
  if (naturalD20 === 20) step = Math.min(3, step + 1);
  else if (naturalD20 === 1) step = Math.max(0, step - 1);
  return (['criticalFailure', 'failure', 'success', 'criticalSuccess'] as const)[step]!;
}

/** Card metadata a game-system sheet attaches to a roll (modifier breakdown, traits, DC, damage). */
export type StructuredRollCard = Omit<
  StructuredRollInput,
  'label' | 'formula' | 'flavor' | 'content' | 'rollMode'
>;

/** What the d20 shows; a substitution puts a plain number in its place. */
export function naturalResult(evaluated: RollResult): number | undefined {
  for (const term of evaluated.terms) {
    if (term.kind === 'die' && term.faces === 20) return term.results.find((r) => r.active)?.value;
  }
  const [first] = evaluated.terms;
  return first?.kind === 'number' ? first.value : undefined;
}

/**
 * Serialized roll plus the sheet card (`kind`, `modifiers`, `traits`, `dc`, `degreeOfSuccess`,
 * `damageFormula`, `damageType`): the shape chat cards render. Shared by the local chat and the host
 * engine so a player's roll evaluated on the host looks exactly like one rolled locally.
 */
export function buildStructuredRollRecord(
  evaluated: RollResult,
  card: StructuredRollCard,
): Record<string, unknown> {
  const natural = naturalResult(evaluated);
  const settled = card.settle?.({ total: evaluated.total, natural });
  let degree = settled ? settled.degree : card.degreeOfSuccess;
  if (!settled && !degree && typeof card.dc === 'number') {
    degree = computeDegreeOfSuccess(evaluated.total, card.dc, natural);
    degree = card.raise?.[degree] ?? degree;
  }
  const flatChecks = settled?.flatChecks ?? card.flatChecks;
  const applies = (entry: { readonly outcomes?: readonly DegreeOfSuccess[] }): boolean =>
    !entry.outcomes || (degree !== undefined && entry.outcomes.includes(degree));
  // Notes of one result would give a hidden one away: all of them are shown then
  const notes =
    settled?.notes ??
    (card.resultHidden
      ? card.notes
      : card.notes?.filter((n) => typeof card.dc !== 'number' || applies(n)));
  return {
    ...serializeRoll(evaluated),
    kind: card.kind ?? 'check',
    modifiers: (card.modifiers ?? []).map((m) => ({
      label: m.label,
      modifier: m.value,
      type: m.type ?? 'untyped',
      enabled: m.enabled ?? true,
      suppressed: m.suppressed ?? false,
      ...(m.slug ? { slug: m.slug } : {}),
      ...(m.replaced ? { replaced: true } : {}),
    })),
    traits: card.traits ? [...card.traits] : [],
    ...(typeof card.dc === 'number' ? { dc: card.dc } : {}),
    ...(degree ? { degreeOfSuccess: degree } : {}),
    ...(card.damageFormula ? { damageFormula: card.damageFormula } : {}),
    ...(card.damageType ? { damageType: card.damageType } : {}),
    ...(card.img ? { img: card.img } : {}),
    ...(card.actionCost !== undefined && card.actionCost !== null
      ? { actionCost: card.actionCost }
      : {}),
    ...(card.rollTwice && card.rollTwice !== 'normal' ? { rollTwice: card.rollTwice } : {}),
    ...(settled?.unadjusted && settled.unadjusted !== degree
      ? { unadjustedDegree: settled.unadjusted, adjustedBy: settled.adjustedBy ?? '' }
      : {}),
    ...(settled?.spentItems?.length ? { spentItems: [...settled.spentItems] } : {}),
    ...(card.itemTraits?.length ? { itemTraits: [...card.itemTraits] } : {}),
    ...(card.tags?.length ? { tags: [...card.tags] } : {}),
    ...(card.dcInfo ? { dcInfo: cloneDefault(card.dcInfo) } : {}),
    ...(card.edits ? { edits: cloneDefault(card.edits) } : {}),
    ...(card.breakdownHidden ? { breakdownHidden: true } : {}),
    ...(card.resultHidden && degree ? { resultHidden: true } : {}),
    ...(flatChecks && flatChecks.length > 0
      ? { flatChecks: flatChecks.map((fc) => ({ ...fc })) }
      : {}),
    ...(card.targetName ? { targetName: card.targetName } : {}),
    ...(card.targetTokenId ? { targetTokenId: card.targetTokenId } : {}),
    ...(card.dcHidden && typeof card.dc === 'number' ? { dcHidden: true } : {}),
    ...(card.check ? { check: { ...card.check } } : {}),
    ...(card.damageRef ? { damageRef: cloneDefault(card.damageRef) } : {}),
    ...(card.damageKinds?.length ? { damageKinds: [...card.damageKinds] } : {}),
    ...(card.hitsSpeaker ? { hitsSpeaker: true } : {}),
    ...(card.damageBypass ? { damageBypass: cloneDefault(card.damageBypass) } : {}),
    ...(card.damageOptions?.length ? { damageOptions: [...card.damageOptions] } : {}),
    ...(card.damageBreakdown?.length ? { damageBreakdown: [...card.damageBreakdown] } : {}),
    ...(card.title ? { title: card.title } : {}),
    ...(card.flanking ? { flanking: true } : {}),
    ...(card.template ? { template: { ...card.template } } : {}),
    ...(card.actions && card.actions.length > 0
      ? {
          actions: card.actions
            .filter(applies)
            .map((a) => ({ label: a.label, actionId: a.actionId })),
        }
      : {}),
    ...(notes && notes.length > 0
      ? {
          notes: notes.map(({ title, text, visibility }) => ({
            text,
            ...(title ? { title } : {}),
            ...(visibility ? { visibility } : {}),
          })),
        }
      : {}),
    ...(card.suppressDamageButtons ? { suppressDamageButtons: true } : {}),
    ...((settled?.inspect ?? card.inspect)
      ? { inspect: cloneDefault(settled?.inspect ?? card.inspect!) }
      : {}),
    ...(rerollable(card) ? { source: rerollable(card) } : {}),
  };
}

/**
 * The rolls of a card. Splash damage goes to every creature nearby, so it follows as rolls of its own that
 * are applied apart (`DamagePF2e.roll`).
 */
export function buildCardRolls(
  evaluated: RollResult,
  card: StructuredRollCard,
  engine: DiceEngine,
): Record<string, unknown>[] {
  const first = buildStructuredRollRecord(evaluated, card);
  const splash = (card.kind === 'damage' ? (evaluated.damage?.parts ?? []) : []).filter(
    (part) => part.splash > 0,
  );
  // All of it is splash damage already: there is nothing to tell apart
  if (
    splash.every((part) => part.splash === part.total) &&
    splash.length === evaluated.damage?.parts.length
  ) {
    return [{ ...first, ...(splash.length > 0 ? { splashOnly: true } : {}) }];
  }
  return [
    first,
    ...splash.map((part) => ({
      ...serializeRoll(
        engine.roll(`{(${part.splash}[splash])[${[part.type, ...part.materials].join(',')}]}`, {
          damage: true,
        }),
      ),
      kind: 'damage',
      splashOnly: true,
      ...(card.breakdownHidden ? { breakdownHidden: true } : {}),
    })),
  ];
}

/** Parts of a card that depend on the result: a reroll needs those of every result. */
export type StructuredRollSource = Pick<StructuredRollCard, 'notes' | 'actions' | 'raise'>;

function rerollable(card: StructuredRollCard): StructuredRollSource | null {
  const parts = [...(card.notes ?? []), ...(card.actions ?? [])];
  if (!card.raise && parts.length === 0) return null;
  return cloneDefault({
    ...(card.notes?.length ? { notes: card.notes } : {}),
    ...(card.actions?.length ? { actions: card.actions } : {}),
    ...(card.raise ? { raise: card.raise } : {}),
  });
}

function findUserIds(
  names: readonly string[],
  users: readonly Pick<UserDocument, 'id' | 'name' | 'role'>[],
): string[] {
  const wanted = names.map((name) => name.toLowerCase());
  return users
    .filter(
      (user) =>
        wanted.includes(user.name.toLowerCase()) ||
        wanted.includes(user.role >= USER_ROLES.ASSISTANT ? 'gm' : 'players'),
    )
    .map((user) => user.id);
}

export interface ChatPostResult {
  message: ChatMessageDocument | null;
  command: ParsedChatCommand;
  /** Nothing was posted; the author should be told why and keep the text. */
  error?: ChatInputError;
}

/** `[[2d6]]` is rolled when the message is posted; `[[/r 2d6]]` stays a button for the reader. */
const IMMEDIATE_ROLL = /\[\[(?![/#])((?:[^[\]]|\[[^\]]*\])+)\]\]/g;

/**
 * Rolls the immediate inline rolls of a text. The text keeps a reference (`[[#0]]`) to its roll, so a
 * result can only come from the machine that rolled it: a reference the author typed is taken apart.
 */
export function rollInlineFormulas(
  text: string,
  engine: DiceEngine,
  data?: Record<string, unknown>,
): { content: string; rolls: Record<string, unknown>[] } {
  const rolls: Record<string, unknown>[] = [];
  const content = text.replaceAll('[[#', '[ [#').replace(IMMEDIATE_ROLL, (full, expr: string) => {
    try {
      const evaluated = engine.roll(expr.trim(), { data });
      rolls.push({ ...serializeRoll(evaluated), inline: true });
      return `[[#${rolls.length - 1}]]`;
    } catch {
      return full;
    }
  });
  return { content, rolls };
}

/** The roll or card of a message; rolls inside its text are not one. */
export function cardOfMessage(msg: ChatMessageDocument): Record<string, unknown> | undefined {
  return msg.rolls.find((roll) => roll['inline'] !== true);
}

/** Text of a message with the results of its inline rolls written out. */
export function plainChatText(msg: Pick<ChatMessageDocument, 'content' | 'rolls'>): string {
  const words = msg.content.replace(
    /@(?:Check|Damage|Template|UUID)\[((?:[^[\]]|\[[^\]]*\])+)\](?:\{([^}]*)\})?/g,
    (_full, raw: string, label?: string) => {
      const { type, value = '' } = parseLinkParams(raw);
      return label ?? type ?? value;
    },
  );
  return words.replace(/\[\[#(\d+)\]\](?:\{([^}]*)\})?/g, (_full, index: string, label) => {
    const total = String(msg.rolls[Number(index)]?.['total'] ?? '');
    return label ? `${String(label)}: ${total}` : total;
  });
}

/** Fields that show a message to everyone, or to its author and the GMs only. */
export function chatVisibility(
  visible: boolean,
  gmIds: readonly string[],
): Pick<ChatMessageDocument, 'rollMode' | 'whisper' | 'blind'> {
  return visible
    ? { rollMode: 'public', whisper: [], blind: false }
    : { rollMode: 'gmroll', whisper: [...gmIds], blind: false };
}

/** Who says it and how: words of a creature are in character unless `/ooc` was typed. */
export function resolveChatVoice(
  command: Pick<ParsedChatCommand, 'style' | 'explicitStyle'>,
  hasCreature: boolean,
): { readonly style: ChatStyle; readonly asCreature: boolean } | null {
  if (command.explicitStyle) {
    if (command.style === 'ooc') return { style: 'ooc', asCreature: false };
    return hasCreature ? { style: command.style, asCreature: true } : null;
  }
  return hasCreature ? { style: 'ic', asCreature: true } : { style: 'ooc', asCreature: false };
}

export function serializeRoll(result: RollResult): Record<string, unknown> {
  const breakdown = result.terms
    .map((t) =>
      t.kind === 'die'
        ? `${t.expression} [${t.results.map((r) => r.value).join(', ')}]`
        : t.expression,
    )
    .join(' ');
  return {
    formula: result.formula,
    total: result.total,
    breakdown,
    ...(result.damage ? { damage: result.damage } : {}),
    terms: result.terms.map((t) => ({
      kind: t.kind,
      expression: t.expression,
      total: t.kind === 'number' ? t.value : t.total,
      faces: t.kind === 'die' ? t.faces : undefined,
      results:
        t.kind === 'die'
          ? t.results.map((r) => ({
              value: r.value,
              active: r.active,
              discarded: r.discarded,
              exploded: r.exploded,
              rerolled: r.rerolled,
              criticalSuccess: r.criticalSuccess,
              criticalFailure: r.criticalFailure,
            }))
          : undefined,
    })),
  };
}

/**
 * Core VTT Chat Controller:
 * - Full Foundry + RU slash commands (`/r`, `/gmr`, `/br`, `/sr`, `/w`, `/ic`, `/em`, `/ooc`).
 * - Inline roll evaluation (`[[/r 2d6+4]]`).
 * - Interactive chat card actions (damage, ½, ×2, heal, effect, reroll).
 * - Token speech bubbles (`onBubble`), ACL-filtered feeds, and log export (`txt`/`markdown`/`json`).
 */
export class ChatController {
  private readonly diceEngine: DiceEngine;
  private readonly maxMessages: number;
  private readonly messages: ChatMessageDocument[] = [];
  private readonly actionHandlers = new Map<ChatCardActionType, Set<ChatCardActionHandler>>();
  private readonly messageListeners = new Set<ChatMessageListener>();
  private readonly removeListeners = new Set<(messageIds: readonly string[]) => void>();
  private readonly bubbleListeners = new Set<(bubble: ChatBubbleEvent) => void>();

  constructor(options?: { diceEngine?: DiceEngine; maxMessages?: number }) {
    this.diceEngine = options?.diceEngine ?? new DiceEngine();
    this.maxMessages = Math.max(100, options?.maxMessages ?? 10_000);
  }

  onMessage(handler: ChatMessageListener): () => void {
    this.messageListeners.add(handler);
    return () => this.messageListeners.delete(handler);
  }

  onBubble(handler: (bubble: ChatBubbleEvent) => void): () => void {
    this.bubbleListeners.add(handler);
    return () => this.bubbleListeners.delete(handler);
  }

  registerCardAction(action: ChatCardActionType, handler: ChatCardActionHandler): () => void {
    let set = this.actionHandlers.get(action);
    if (!set) {
      set = new Set();
      this.actionHandlers.set(action, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  async triggerCardAction(payload: ChatCardActionPayload): Promise<boolean> {
    const msg = this.messages.find((m) => m.id === payload.messageId);
    if (!msg) return false;
    const handlers = this.actionHandlers.get(payload.action);
    if (!handlers || handlers.size === 0) return false;
    for (const handler of handlers) {
      await handler(payload, cloneDefault(msg));
    }
    return true;
  }

  /**
   * Posts what a user typed: words, whispers and rolls. `/macro`, `/clear` and `/help` are left to the
   * caller; an input with a mistake is not posted and comes back with an `error`.
   */
  postInput(rawInput: string, ctx: PostChatContext): ChatPostResult {
    const command = parseChatInput(rawInput, ctx.defaultRollMode ?? 'public');
    const fail = (code: ChatInputError['code'], detail?: string): ChatPostResult => ({
      message: null,
      command,
      error: { code, ...(detail ? { detail } : {}) },
    });
    const speaker = {
      scene: ctx.speaker?.scene ?? null,
      actor: ctx.speaker?.actor ?? null,
      token: ctx.speaker?.token ?? null,
      alias: ctx.speaker?.alias ?? ctx.author.name,
    };

    if (command.kind === 'invalid') return fail('unknownCommand', command.command);

    if (command.kind === 'roll') {
      const rolls: Record<string, unknown>[] = [];
      for (const { formula } of command.rolls ?? []) {
        try {
          rolls.push(serializeRoll(this.diceEngine.roll(formula, { data: ctx.rollData })));
        } catch {
          return fail('badFormula', formula);
        }
      }
      const message = this.appendMessage(
        createDocument('ChatMessage', {
          author: ctx.author.id,
          style: 'roll',
          rollMode: command.rollMode,
          blind: command.rollMode === 'blindroll',
          flavor: command.flavor ?? '',
          rolls,
          speaker,
        }),
      );
      return { message, command };
    }

    if (command.kind !== 'message' && command.kind !== 'whisper') return { message: null, command };
    if (!command.content) return fail('empty');

    let whisper: readonly string[] = [];
    if (command.kind === 'whisper') {
      const names = command.whisperTargetNames ?? [];
      whisper = command.reply
        ? this.lastWhisperTo(ctx.author.id)
        : (ctx.resolveWhisper?.(names) ?? findUserIds(names, ctx.users ?? []));
      if (whisper.length === 0) return fail('noRecipient', names.join(', '));
    }

    const voice = resolveChatVoice(command, Boolean(speaker.token ?? speaker.actor));
    if (!voice) return fail('noSpeaker');
    const { content, rolls } = rollInlineFormulas(command.content, this.diceEngine, ctx.rollData);
    const message = this.appendMessage(
      createDocument('ChatMessage', {
        author: ctx.author.id,
        style: voice.style,
        rollMode: command.rollMode,
        whisper: [...whisper],
        content,
        rolls,
        speaker: voice.asCreature
          ? speaker
          : { scene: speaker.scene, actor: null, token: null, alias: ctx.author.name },
      }),
    );
    return { message, command };
  }

  /** Author of the last whisper to a user: that is who `/reply` answers. */
  lastWhisperTo(userId: string): string[] {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const msg = this.messages[i]!;
      if (msg.author !== userId && msg.whisper.includes(userId) && !cardOfMessage(msg)) {
        return [msg.author];
      }
    }
    return [];
  }

  /**
   * Posts a structured game-system roll card with full modifier breakdown, traits, DC, degree of success,
   * and optional follow-up damage formula button (used by registered Actor/Item sheets via `@delve/sdk`).
   */
  postStructuredRoll(input: StructuredRollInput, ctx: PostChatContext): ChatMessageDocument {
    const rollMode = input.rollMode ?? ctx.defaultRollMode ?? 'public';
    const evaluated =
      input.evaluated ??
      this.diceEngine.roll(input.formula || '1d20', {
        data: ctx.rollData,
        evaluatePersistent: input.hitsSpeaker,
      });

    return this.appendMessage(
      createDocument('ChatMessage', {
        author: ctx.author.id,
        style: 'roll',
        rollMode,
        blind: rollMode === 'blindroll',
        flavor: input.flavor ?? input.label,
        content: input.content ?? '',
        rolls: buildCardRolls(evaluated, input, this.diceEngine),
        speaker: {
          scene: ctx.speaker?.scene ?? null,
          actor: ctx.speaker?.actor ?? null,
          token: ctx.speaker?.token ?? null,
          alias: ctx.speaker?.alias ?? ctx.author.name,
        },
      }),
    );
  }

  /**
   * Rolls the check of a message once more (`Check.rerollFromMessage`): the message gives way to a new one
   * with both rolls. A kept old roll stays what it was, with everything its result has done.
   */
  rerollMessage(
    messageId: string,
    formula: string,
    card: StructuredRollCard,
    {
      keep,
      ...said
    }: Pick<RerollRecord, 'text' | 'icon' | 'changed'> & { readonly keep: RerollKeep },
  ): ChatMessageDocument | null {
    const old = this.messages.find((msg) => msg.id === messageId);
    const before = old && cardOfMessage(old);
    if (!old || !before) return null;
    const after = buildStructuredRollRecord(this.diceEngine.roll(formula), card);
    const change = Number(after['total']) - Number(before['total']);
    const keepsOld = (keep === 'higher' && change < 0) || (keep === 'lower' && change > 0);
    const reroll: RerollRecord = {
      ...said,
      kept: keepsOld ? 'old' : 'new',
      other: diceOnly(keepsOld ? after : before),
    };
    const { author, style, rollMode, blind, whisper, flavor, content, speaker } = cloneDefault(old);
    const next = createDocument('ChatMessage', {
      ...{ author, style, rollMode, blind, whisper, flavor, content, speaker },
      rolls: [{ ...(keepsOld ? cloneDefault(before) : after), reroll }],
    });
    this.removeMessages([messageId]);
    return this.appendMessage(next);
  }

  /**
   * Posts a descriptive system card (item, spell, feat, action, or damage-applied report) to chat
   * with optional quick roll, damage, template, or Undo Damage buttons.
   */
  postCard(input: StructuredChatCardInput, ctx: PostChatContext): ChatMessageDocument {
    const rollMode = input.rollMode ?? ctx.defaultRollMode ?? 'public';
    return this.appendMessage(
      createDocument('ChatMessage', {
        author: ctx.author.id,
        style: input.isDamageReport || input.damageReport ? 'system' : 'ic',
        rollMode,
        whisper: [...(input.whisper ?? [])],
        ...cardContent(input),
        flags: textOriginFlags(
          { itemId: input.itemId, rank: input.rank ?? input.damageRef?.rank },
          input.item,
        ),
        speaker: {
          scene: ctx.speaker?.scene ?? null,
          actor: ctx.speaker?.actor ?? null,
          token: ctx.speaker?.token ?? null,
          alias: ctx.speaker?.alias ?? ctx.author.name,
        },
      }),
    );
  }

  /** Takes a newer version of a message the host has changed. */
  replaceMessage(doc: ChatMessageDocument): boolean {
    const at = this.messages.findIndex((m) => m.id === doc.id);
    if (at < 0) return false;
    this.messages[at] = doc;
    return true;
  }

  /** Puts another card into a message: a different variant of the spell. Who sees it stays as it was. */
  replaceCard(messageId: string, input: StructuredChatCardInput): ChatMessageDocument | null {
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg) return null;
    Object.assign(msg, cardContent(input));
    msg.updatedAt = Math.max(Date.now(), msg.updatedAt + 1);
    return cloneDefault(msg);
  }

  /** Adds data to the roll of a message; returns the changed message. */
  patchRoll(messageId: string, patch: Record<string, unknown>): ChatMessageDocument | null {
    const msg = this.messages.find((m) => m.id === messageId);
    const first = msg && cardOfMessage(msg);
    if (!msg || !first) return null;
    Object.assign(first, patch);
    msg.updatedAt = Math.max(Date.now(), msg.updatedAt + 1);
    return cloneDefault(msg);
  }

  /** `history`: the message is not new, only new to this machine; it is not spoken over a token. */
  appendMessage(doc: ChatMessageDocument, options?: { history?: boolean }): ChatMessageDocument {
    const copy = cloneDefault(doc);
    this.messages.push(copy);
    if (this.messages.length > this.maxMessages) {
      this.messages.shift();
    }
    for (const cb of this.messageListeners) cb(cloneDefault(copy), options?.history === true);
    if (!options?.history) this.speakBubble(copy);
    return cloneDefault(copy);
  }

  /** Words said by a creature appear over its token; cards, whispers and requests (they are HTML) do not. */
  private speakBubble(msg: ChatMessageDocument): void {
    const spoken = msg.style === 'ic' || msg.style === 'emote';
    if (
      !spoken ||
      !msg.speaker.token ||
      msg.whisper.length > 0 ||
      msg.flavor ||
      cardOfMessage(msg)
    ) {
      return;
    }
    if (msg.content.startsWith('<')) {
      return;
    }
    const text = plainChatText(msg);
    const now = Date.now();
    const bubble: ChatBubbleEvent = {
      tokenId: msg.speaker.token,
      sceneId: msg.speaker.scene,
      alias: msg.speaker.alias ?? '',
      text,
      style: msg.style,
      createdAt: now,
      expiresAt: now + Math.max(3000, Math.min(9000, text.length * 70)),
    };
    for (const cb of this.bubbleListeners) cb(bubble);
  }

  getMessage(messageId: string): ChatMessageDocument | null {
    const msg = this.messages.find((m) => m.id === messageId);
    return msg ? cloneDefault(msg) : null;
  }

  /** The log of a saved world: nobody is told about it. */
  loadMessages(docs: readonly ChatMessageDocument[]): void {
    this.messages.splice(
      0,
      this.messages.length,
      ...docs.map((doc) => cloneDefault(doc)).sort((a, b) => a.timestamp - b.timestamp),
    );
  }

  /** Changes the message itself (who sees it); returns the new version. */
  updateMessage(
    messageId: string,
    patch: Partial<Pick<ChatMessageDocument, 'rollMode' | 'whisper' | 'blind'>>,
  ): ChatMessageDocument | null {
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg) return null;
    Object.assign(msg, cloneDefault(patch));
    msg.updatedAt = Math.max(Date.now(), msg.updatedAt + 1);
    return cloneDefault(msg);
  }

  /** Deletes messages here; `onRemove` hears which ones were there. */
  removeMessages(ids: readonly string[]): string[] {
    const gone = new Set(ids);
    const removed = this.messages.filter((msg) => gone.has(msg.id)).map((msg) => msg.id);
    if (removed.length === 0) return removed;
    const kept = this.messages.filter((msg) => !gone.has(msg.id));
    this.messages.splice(0, this.messages.length, ...kept);
    for (const cb of this.removeListeners) cb(removed);
    return removed;
  }

  onRemove(handler: (messageIds: readonly string[]) => void): () => void {
    this.removeListeners.add(handler);
    return () => this.removeListeners.delete(handler);
  }

  /** `context` names the actors: without them nobody counts as the owner of the creature that speaks. */
  getMessagesForUser(user: AclUser, context?: HostFilterContext): ChatMessageDocument[] {
    const out: ChatMessageDocument[] = [];
    for (const msg of this.messages) {
      const filtered = filterDocumentForUser('ChatMessage', msg, user, context);
      if (filtered) out.push(filtered);
    }
    return out;
  }

  getAllMessages(): ChatMessageDocument[] {
    return this.messages.map((m) => cloneDefault(m));
  }

  clearLog(): string[] {
    return this.removeMessages(this.messages.map((msg) => msg.id));
  }

  exportLog(format: 'txt' | 'markdown' | 'json', user?: AclUser): string {
    const list = user ? this.getMessagesForUser(user) : this.getAllMessages();
    if (format === 'json') {
      return JSON.stringify(list, null, 2);
    }

    return list
      .map((m) => {
        const time = new Date(m.timestamp).toLocaleTimeString('ru-RU');
        const speaker = m.speaker.alias ?? m.author;
        const rolls = m.rolls
          .filter((r) => r['inline'] !== true && r['total'] !== undefined)
          .map((r) => `${String(r['formula'] ?? '')} = ${String(r['total'])}`)
          .join(', ');
        const report = cardOfMessage(m)?.['damageReport'] as ChatDamageReport | undefined;
        const text = [m.flavor, plainChatText(m), report && damageReportText(report), rolls]
          .filter(Boolean)
          .join(' — ');
        return format === 'markdown'
          ? `- **${time}** _${speaker}_: ${text}`
          : `[${time}] ${speaker}: ${text}`;
      })
      .join('\n');
  }
}
