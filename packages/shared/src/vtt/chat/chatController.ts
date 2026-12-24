import { filterDocumentForUser, type AclUser } from '../../acl/index.js';
import { DiceEngine, type RollResult } from '../../dice/index.js';
import {
  createDocument,
  type ChatMessageDocument,
  type RollMode,
  type UserDocument,
} from '../../documents/index.js';
import { cloneDefault } from '../../schema/index.js';

export type ChatStyle = ChatMessageDocument['style'];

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
  | 'applyHalfDamage'
  | 'applyDoubleDamage'
  | 'applyHealing'
  | 'applyShieldBlock'
  | 'applyEffect'
  | 'reroll'
  | 'heroPointReroll'
  | 'undoDamage'
  | 'placeTemplate'
  | 'systemAction'
  | string;

export interface ChatCardTemplateMeta {
  t: 'circle' | 'cone' | 'ray' | 'rect';
  distance: number;
  width?: number;
  angle?: number;
}

export interface ChatCardFlatCheck {
  reasonRu: string;
  reasonEn: string;
  dc: number;
  rolled: number;
  passed: boolean;
}

/** Action a check belongs to: the game system takes its DC from the target and applies its result. */
export interface RollCheckRef {
  readonly action: string;
  readonly variant?: string;
  /** Statistic the check is made with. */
  readonly statistic?: string;
  /** Button this roll answers: the DC is taken from there, the players do not always know it. */
  readonly card?: { readonly messageId: string; readonly actionId: string };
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
}

/** Line of a roll card shown for some degrees of success only. */
export interface ChatCardOutcomeNote {
  readonly text: string;
  readonly outcomes?: readonly DegreeOfSuccess[];
}

/** Only these ids may be run from a chat card: a card can come from another player. */
export const CARD_ACTION_PREFIX = 'card:';

export interface ChatCardUndoEntry {
  tokenId: string;
  /** Name that opens this creature's line of the report; the host takes both out for players. */
  name?: string;
  actorId: string | null;
  hpBefore: number;
  hpAfter: number;
  hpMax: number;
  tempBefore: number;
  tempAfter: number;
  shieldBefore: number | null;
  shieldAfter: number | null;
  /** Weaknesses and resistances that counted: for the GM and the owner of the creature only. */
  details?: string;
}

export interface ChatCardActionPayload {
  messageId: string;
  action: ChatCardActionType;
  amount?: number;
  damageType?: string;
  effectSlug?: string;
  /** `systemAction`: which follow-up button of the card was pressed. */
  systemActionId?: string;
  targetTokenIds?: string[];
  userId: string;
}

export type ChatCardActionHandler = (
  payload: ChatCardActionPayload,
  message: ChatMessageDocument,
) => void | Promise<void>;

export interface ParsedChatCommand {
  kind: 'message' | 'roll' | 'whisper' | 'macro' | 'clear' | 'help';
  style: ChatStyle;
  rollMode: RollMode;
  formula?: string;
  content: string;
  flavor?: string;
  whisperTargetNames?: string[];
  macroName?: string;
}

export interface PostChatContext {
  author: AclUser & { name: string };
  defaultRollMode?: RollMode;
  users?: readonly Pick<UserDocument, 'id' | 'name' | 'role'>[];
  speaker?: {
    scene?: string | null;
    actor?: string | null;
    token?: string | null;
    alias?: string | null;
  };
  rollData?: Record<string, unknown>;
}

export interface StructuredRollModifier {
  label: string;
  value: number;
  type?: string;
  enabled?: boolean;
  suppressed?: boolean;
}

export interface StructuredRollInput {
  label: string;
  formula: string;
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
  heroPointReroll?: boolean;
  flatChecks?: readonly ChatCardFlatCheck[];
  targetName?: string | null;
  /** Lets the host withhold the name from players who cannot see the nameplate. */
  targetTokenId?: string | null;
  /** The DC belongs to a creature whose numbers the players do not know. */
  dcHidden?: boolean;
  check?: RollCheckRef;
  /** Item or spell the roll is made with, when the label says more. */
  title?: string;
  /** Results that count as better ones: `{ success: 'criticalSuccess' }`. */
  raise?: Partial<Record<DegreeOfSuccess, DegreeOfSuccess>>;
  /** Message this roll replaces (Hero Point reroll): what its result did is taken back first. */
  rerollOf?: string;
  flanking?: boolean;
  template?: ChatCardTemplateMeta | null;
  actions?: readonly ChatCardFollowUp[];
  notes?: readonly ChatCardOutcomeNote[];
  /** The total is not damage to a creature: no "apply damage" buttons. */
  suppressDamageButtons?: boolean;
}

export interface StructuredChatCardInput {
  title: string;
  subtitle?: string;
  traits?: readonly string[];
  content: string;
  formula?: string;
  damageFormula?: string;
  damageType?: string;
  rollMode?: RollMode;
  img?: string | null;
  actionCost?: string | number | null;
  template?: ChatCardTemplateMeta | null;
  undoEntries?: readonly ChatCardUndoEntry[];
  isDamageReport?: boolean;
  /** Stands in for the names players must not see in a damage report. */
  targetLabel?: string;
  /** Users who alone see the card, besides its author. */
  whisper?: readonly string[];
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
    (input.traits && input.traits.length > 0) ||
    input.img ||
    (input.actionCost !== undefined && input.actionCost !== null) ||
    input.template ||
    (input.actions && input.actions.length > 0) ||
    (input.undoEntries && input.undoEntries.length > 0) ||
    input.isDamageReport,
  );
  if (!hasMeta) return null;
  return {
    cardOnly: true,
    title: input.title,
    traits: input.traits ? [...input.traits] : [],
    ...(input.formula ? { formula: input.formula } : {}),
    ...(input.damageFormula ? { damageFormula: input.damageFormula } : {}),
    ...(input.damageType ? { damageType: input.damageType } : {}),
    ...(input.img ? { img: input.img } : {}),
    ...(input.actionCost !== undefined && input.actionCost !== null
      ? { actionCost: input.actionCost }
      : {}),
    ...(input.template ? { template: { ...input.template } } : {}),
    ...(input.actions && input.actions.length > 0
      ? { actions: input.actions.map((a) => ({ ...a })) }
      : {}),
    ...(input.undoEntries && input.undoEntries.length > 0
      ? { undoEntries: input.undoEntries.map((e) => ({ ...e })) }
      : {}),
    ...(input.isDamageReport ? { isDamageReport: true } : {}),
    ...(input.targetLabel ? { targetLabel: input.targetLabel } : {}),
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

/**
 * Serialized roll plus the sheet card (`kind`, `modifiers`, `traits`, `dc`, `degreeOfSuccess`,
 * `damageFormula`, `damageType`): the shape chat cards render. Shared by the local chat and the host
 * engine so a player's roll evaluated on the host looks exactly like one rolled locally.
 */
export function buildStructuredRollRecord(
  evaluated: RollResult,
  card: StructuredRollCard,
): Record<string, unknown> {
  let degree = card.degreeOfSuccess;
  if (!degree && typeof card.dc === 'number') {
    const d20Term = evaluated.terms.find(
      (t): t is Extract<RollResult['terms'][number], { kind: 'die' }> =>
        t.kind === 'die' && t.faces === 20,
    );
    const natural = d20Term?.results.find((r) => r.active)?.value;
    degree = computeDegreeOfSuccess(evaluated.total, card.dc, natural);
    degree = card.raise?.[degree] ?? degree;
  }
  const applies = (entry: { readonly outcomes?: readonly DegreeOfSuccess[] }): boolean =>
    !entry.outcomes || (degree !== undefined && entry.outcomes.includes(degree));
  return {
    ...serializeRoll(evaluated),
    kind: card.kind ?? 'check',
    modifiers: (card.modifiers ?? []).map((m) => ({
      label: m.label,
      modifier: m.value,
      type: m.type ?? 'untyped',
      enabled: m.enabled ?? true,
      suppressed: m.suppressed ?? false,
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
    ...(card.heroPointReroll ? { heroPointReroll: true } : {}),
    ...(card.flatChecks && card.flatChecks.length > 0
      ? { flatChecks: card.flatChecks.map((fc) => ({ ...fc })) }
      : {}),
    ...(card.targetName ? { targetName: card.targetName } : {}),
    ...(card.targetTokenId ? { targetTokenId: card.targetTokenId } : {}),
    ...(card.dcHidden && typeof card.dc === 'number' ? { dcHidden: true } : {}),
    ...(card.check ? { check: { ...card.check } } : {}),
    ...(card.title ? { title: card.title } : {}),
    ...(card.rerollOf ? { rerollOf: card.rerollOf } : {}),
    ...(card.flanking ? { flanking: true } : {}),
    ...(card.template ? { template: { ...card.template } } : {}),
    ...(card.actions && card.actions.length > 0
      ? {
          actions: card.actions
            .filter(applies)
            .map((a) => ({ label: a.label, actionId: a.actionId })),
        }
      : {}),
    ...(card.notes && card.notes.length > 0
      ? { notes: card.notes.filter(applies).map((n) => n.text) }
      : {}),
    ...(card.suppressDamageButtons ? { suppressDamageButtons: true } : {}),
    ...(rerollable(card) ? { source: rerollable(card) } : {}),
  };
}

/** Parts of a card that depend on the result: a reroll needs those of every result. */
export type StructuredRollSource = Pick<StructuredRollCard, 'notes' | 'actions' | 'raise'>;

function rerollable(card: StructuredRollCard): StructuredRollSource | null {
  const parts = [...(card.notes ?? []), ...(card.actions ?? [])];
  if (!card.raise && !parts.some((p) => p.outcomes)) return null;
  return cloneDefault({
    ...(card.notes?.length ? { notes: card.notes } : {}),
    ...(card.actions?.length ? { actions: card.actions } : {}),
    ...(card.raise ? { raise: card.raise } : {}),
  });
}

export interface ChatPostResult {
  message: ChatMessageDocument | null;
  command: ParsedChatCommand;
  bubble?: ChatBubbleEvent;
}

const INLINE_ROLL_REGEX =
  /\[\[(\/(?:r|roll|gmr|gmroll|br|broll|blindroll|sr|selfroll)\s+)?([^\]]+)\]\]/gi;

/**
 * Parses Foundry-compatible slash commands (`/r`, `/gmroll`, `/blindroll`, `/selfroll`,
 * `/w`, `/ic`, `/ooc`, `/em`, `/macro`, `/clear`, `/help`).
 */
export function parseChatInput(
  raw: string,
  defaultRollMode: RollMode = 'public',
): ParsedChatCommand {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) {
    return {
      kind: 'message',
      style: 'ooc',
      rollMode: defaultRollMode,
      content: trimmed,
    };
  }

  const spaceIdx = trimmed.indexOf(' ');
  const cmd = (spaceIdx < 0 ? trimmed.slice(1) : trimmed.slice(1, spaceIdx)).toLowerCase();
  const rest = spaceIdx < 0 ? '' : trimmed.slice(spaceIdx + 1).trim();

  const splitFormulaAndFlavor = (expr: string): { formula: string; flavor?: string } => {
    const hashIdx = expr.indexOf('#');
    if (hashIdx < 0) return { formula: expr.trim() };
    return {
      formula: expr.slice(0, hashIdx).trim(),
      flavor: expr.slice(hashIdx + 1).trim() || undefined,
    };
  };

  switch (cmd) {
    case 'r':
    case 'roll': {
      const { formula, flavor } = splitFormulaAndFlavor(rest);
      return {
        kind: 'roll',
        style: 'roll',
        rollMode: defaultRollMode,
        formula,
        content: rest,
        flavor,
      };
    }
    case 'gmr':
    case 'gmroll': {
      const { formula, flavor } = splitFormulaAndFlavor(rest);
      return { kind: 'roll', style: 'roll', rollMode: 'gmroll', formula, content: rest, flavor };
    }
    case 'br':
    case 'broll':
    case 'blindroll': {
      const { formula, flavor } = splitFormulaAndFlavor(rest);
      return { kind: 'roll', style: 'roll', rollMode: 'blindroll', formula, content: rest, flavor };
    }
    case 'sr':
    case 'selfroll': {
      const { formula, flavor } = splitFormulaAndFlavor(rest);
      return { kind: 'roll', style: 'roll', rollMode: 'selfroll', formula, content: rest, flavor };
    }
    case 'w':
    case 'whisper': {
      // Supports `/w [Игрок 1, Мастер] текст` or `/w Ария текст`
      let targetNames: string[] = [];
      let content = rest;
      if (rest.startsWith('[')) {
        const closeIdx = rest.indexOf(']');
        if (closeIdx > 0) {
          targetNames = rest
            .slice(1, closeIdx)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          content = rest.slice(closeIdx + 1).trim();
        }
      } else {
        const nextSpace = rest.indexOf(' ');
        if (nextSpace > 0) {
          targetNames = [rest.slice(0, nextSpace).trim()];
          content = rest.slice(nextSpace + 1).trim();
        }
      }
      return {
        kind: 'whisper',
        style: 'ooc',
        rollMode: 'public',
        content,
        whisperTargetNames: targetNames,
      };
    }
    case 'ic':
      return { kind: 'message', style: 'ic', rollMode: 'public', content: rest };
    case 'ooc':
      return { kind: 'message', style: 'ooc', rollMode: 'public', content: rest };
    case 'em':
    case 'emote':
    case 'me':
      return { kind: 'message', style: 'emote', rollMode: 'public', content: rest };
    case 'macro':
      return { kind: 'macro', style: 'system', rollMode: 'public', content: rest, macroName: rest };
    case 'clear':
      return { kind: 'clear', style: 'system', rollMode: 'public', content: '' };
    case 'help':
      return { kind: 'help', style: 'system', rollMode: 'public', content: '' };
    default:
      return { kind: 'message', style: 'ooc', rollMode: defaultRollMode, content: trimmed };
  }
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
  private readonly messageListeners = new Set<(msg: ChatMessageDocument) => void>();
  private readonly bubbleListeners = new Set<(bubble: ChatBubbleEvent) => void>();

  constructor(options?: { diceEngine?: DiceEngine; maxMessages?: number }) {
    this.diceEngine = options?.diceEngine ?? new DiceEngine();
    this.maxMessages = Math.max(100, options?.maxMessages ?? 10_000);
  }

  onMessage(handler: (msg: ChatMessageDocument) => void): () => void {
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
   * Parses and posts user input (plain chat, slash commands, whispers, inline rolls).
   */
  postInput(rawInput: string, ctx: PostChatContext): ChatPostResult {
    const parsed = parseChatInput(rawInput, ctx.defaultRollMode ?? 'public');

    if (parsed.kind === 'clear') {
      this.clearLog();
      return { message: null, command: parsed };
    }

    if (parsed.kind === 'help') {
      const helpMsg = this.appendMessage(
        createDocument('ChatMessage', {
          author: ctx.author.id,
          style: 'system',
          rollMode: 'selfroll',
          content:
            'Команды: /r [формула], /gmr [формула], /br [слепой], /sr [себе], /w [имя] [текст], /ic, /ooc, /em, /macro [имя], /clear',
          speaker: { alias: 'Система' },
        }),
      );
      return { message: helpMsg, command: parsed };
    }

    if (parsed.kind === 'macro') {
      return { message: null, command: parsed };
    }

    if (parsed.kind === 'roll') {
      const evaluated = this.diceEngine.roll(parsed.formula || '1d20', { data: ctx.rollData });
      const msg = this.appendMessage(
        createDocument('ChatMessage', {
          author: ctx.author.id,
          style: 'roll',
          rollMode: parsed.rollMode,
          blind: parsed.rollMode === 'blindroll',
          flavor: parsed.flavor ?? '',
          content: `${evaluated.total}`,
          rolls: [serializeRoll(evaluated)],
          speaker: {
            scene: ctx.speaker?.scene ?? null,
            actor: ctx.speaker?.actor ?? null,
            token: ctx.speaker?.token ?? null,
            alias: ctx.speaker?.alias ?? ctx.author.name,
          },
        }),
      );
      return { message: msg, command: parsed };
    }

    // Resolve whisper recipients by case-insensitive user name or "gm" / "мастер"
    const whisperIds: string[] = [];
    if (parsed.kind === 'whisper' && parsed.whisperTargetNames && ctx.users) {
      for (const targetName of parsed.whisperTargetNames) {
        const lower = targetName.toLowerCase();
        if (lower === 'gm' || lower === 'мастер') {
          for (const u of ctx.users) {
            if (u.role >= 3 && !whisperIds.includes(u.id)) whisperIds.push(u.id);
          }
        } else {
          const found = ctx.users.find((u) => u.name.toLowerCase() === lower);
          if (found && !whisperIds.includes(found.id)) whisperIds.push(found.id);
        }
      }
    }

    // Expand inline rolls `[[/r 2d6+4]]`
    const inlineRolls: Record<string, unknown>[] = [];
    const expandedContent = parsed.content.replace(
      INLINE_ROLL_REGEX,
      (_full, _prefix: string | undefined, expr: string) => {
        try {
          const ev = this.diceEngine.roll(expr.trim(), { data: ctx.rollData });
          inlineRolls.push(serializeRoll(ev));
          return `[${ev.formula} = ${ev.total}]`;
        } catch {
          return _full;
        }
      },
    );

    const msg = this.appendMessage(
      createDocument('ChatMessage', {
        author: ctx.author.id,
        style: parsed.style,
        rollMode: parsed.rollMode,
        whisper: whisperIds,
        content: expandedContent,
        rolls: inlineRolls,
        speaker: {
          scene: ctx.speaker?.scene ?? null,
          actor: ctx.speaker?.actor ?? null,
          token: ctx.speaker?.token ?? null,
          alias: ctx.speaker?.alias ?? ctx.author.name,
        },
      }),
    );

    let bubble: ChatBubbleEvent | undefined;
    if ((parsed.style === 'ic' || parsed.style === 'emote') && ctx.speaker?.token) {
      const now = Date.now();
      bubble = {
        tokenId: ctx.speaker.token,
        sceneId: ctx.speaker.scene ?? null,
        alias: ctx.speaker.alias ?? ctx.author.name,
        text: expandedContent,
        style: parsed.style,
        createdAt: now,
        expiresAt: now + Math.max(3000, Math.min(9000, expandedContent.length * 70)),
      };
      for (const cb of this.bubbleListeners) cb(bubble);
    }

    return { message: msg, command: parsed, bubble };
  }

  /**
   * Posts a structured game-system roll card with full modifier breakdown, traits, DC, degree of success,
   * and optional follow-up damage formula button (used by registered Actor/Item sheets via `@delve/sdk`).
   */
  postStructuredRoll(input: StructuredRollInput, ctx: PostChatContext): ChatMessageDocument {
    const rollMode = input.rollMode ?? ctx.defaultRollMode ?? 'public';
    const evaluated = this.diceEngine.roll(input.formula || '1d20', { data: ctx.rollData });
    const enrichedRoll = buildStructuredRollRecord(evaluated, input);

    return this.appendMessage(
      createDocument('ChatMessage', {
        author: ctx.author.id,
        style: 'roll',
        rollMode,
        blind: rollMode === 'blindroll',
        flavor: input.flavor ?? input.label,
        content: input.content ?? '',
        rolls: [enrichedRoll],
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
   * Posts a descriptive system card (item, spell, feat, action, or damage-applied report) to chat
   * with optional quick roll, damage, template, or Undo Damage buttons.
   */
  postCard(input: StructuredChatCardInput, ctx: PostChatContext): ChatMessageDocument {
    const rollMode = input.rollMode ?? ctx.defaultRollMode ?? 'public';
    const record = buildChatCardRecord(input);
    return this.appendMessage(
      createDocument('ChatMessage', {
        author: ctx.author.id,
        style: input.isDamageReport ? 'system' : 'ic',
        rollMode,
        whisper: [...(input.whisper ?? [])],
        flavor: input.subtitle ? `${input.title} — ${input.subtitle}` : input.title,
        content: input.content,
        rolls: record ? [record] : [],
        speaker: {
          scene: ctx.speaker?.scene ?? null,
          actor: ctx.speaker?.actor ?? null,
          token: ctx.speaker?.token ?? null,
          alias: ctx.speaker?.alias ?? ctx.author.name,
        },
      }),
    );
  }

  /** Marks a damage-applied report card as undone so Undo Damage cannot be applied twice. */
  markMessageUndone(messageId: string): boolean {
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg) return false;
    const first = msg.rolls[0] as Record<string, unknown> | undefined;
    if (!first || first['undone'] === true) return false;
    first['undone'] = true;
    return true;
  }

  /** Takes a newer version of a message the host has changed. */
  replaceMessage(doc: ChatMessageDocument): boolean {
    const at = this.messages.findIndex((m) => m.id === doc.id);
    if (at < 0) return false;
    this.messages[at] = doc;
    return true;
  }

  /** Adds data to the roll of a message; returns the changed message. */
  patchRoll(messageId: string, patch: Record<string, unknown>): ChatMessageDocument | null {
    const msg = this.messages.find((m) => m.id === messageId);
    const first = msg?.rolls[0] as Record<string, unknown> | undefined;
    if (!msg || !first) return null;
    Object.assign(first, patch);
    msg.updatedAt = Math.max(Date.now(), msg.updatedAt + 1);
    return cloneDefault(msg);
  }

  appendMessage(doc: ChatMessageDocument): ChatMessageDocument {
    const copy = cloneDefault(doc);
    this.messages.push(copy);
    if (this.messages.length > this.maxMessages) {
      this.messages.shift();
    }
    for (const cb of this.messageListeners) cb(cloneDefault(copy));
    return cloneDefault(copy);
  }

  getMessagesForUser(user: AclUser): ChatMessageDocument[] {
    const out: ChatMessageDocument[] = [];
    for (const msg of this.messages) {
      const filtered = filterDocumentForUser('ChatMessage', msg, user);
      if (filtered) out.push(filtered);
    }
    return out;
  }

  getAllMessages(): ChatMessageDocument[] {
    return this.messages.map((m) => cloneDefault(m));
  }

  clearLog(): void {
    this.messages.length = 0;
  }

  exportLog(format: 'txt' | 'markdown' | 'json', user?: AclUser): string {
    const list = user ? this.getMessagesForUser(user) : this.getAllMessages();
    if (format === 'json') {
      return JSON.stringify(list, null, 2);
    }

    return list
      .map((m) => {
        const time = new Date(m.timestamp).toISOString().slice(11, 19);
        const speaker = m.speaker.alias ?? m.author;
        const rollSummary =
          m.rolls.length > 0
            ? ` (${m.rolls
                .map((r) => `${String(r['formula'] ?? '')} = ${String(r['total'] ?? '')}`)
                .join(', ')})`
            : '';
        if (format === 'markdown') {
          return `- **${time}** _${speaker}_: ${m.flavor ? `${m.flavor} — ` : ''}${m.content}${rollSummary}`;
        }
        return `[${time}] ${speaker}: ${m.flavor ? `${m.flavor} — ` : ''}${m.content}${rollSummary}`;
      })
      .join('\n');
  }
}
