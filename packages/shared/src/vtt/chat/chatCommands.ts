import type { ChatMessageDocument, RollMode } from '../../documents/index.js';

export type ChatStyle = ChatMessageDocument['style'];

export interface ParsedChatRoll {
  readonly formula: string;
  readonly flavor?: string;
}

export interface ParsedChatCommand {
  kind: 'message' | 'roll' | 'whisper' | 'macro' | 'clear' | 'help' | 'invalid';
  style: ChatStyle;
  rollMode: RollMode;
  /** First formula of `rolls`. */
  formula?: string;
  content: string;
  flavor?: string;
  /** One entry per line of a multi-line roll. */
  rolls?: readonly ParsedChatRoll[];
  /** `/ic`, `/ooc` or `/em` was typed; otherwise the speaker decides how the words are said. */
  explicitStyle?: boolean;
  /** User or character names; `gm` and `players` stand for the whole group. */
  whisperTargetNames?: string[];
  /** `/reply`: goes to whoever whispered to the author last. */
  reply?: boolean;
  macroName?: string;
  /** What was typed when `kind` is `invalid`. */
  command?: string;
}

/** Why an input was not posted; the text is up to the interface. */
export interface ChatInputError {
  readonly code: 'unknownCommand' | 'badFormula' | 'noRecipient' | 'noSpeaker' | 'empty';
  readonly detail?: string;
}

const ROLL_COMMANDS: Readonly<Record<string, RollMode | 'current'>> = {
  r: 'current',
  roll: 'current',
  pr: 'public',
  publicroll: 'public',
  gmr: 'gmroll',
  gmroll: 'gmroll',
  br: 'blindroll',
  broll: 'blindroll',
  blindroll: 'blindroll',
  sr: 'selfroll',
  selfroll: 'selfroll',
};

const ROLL_LINE = new RegExp(`^/(${Object.keys(ROLL_COMMANDS).join('|')})(?:\\s+([\\s\\S]*))?$`, 'i');

function parseRollLine(line: string): (ParsedChatRoll & { readonly mode: RollMode | 'current' }) | null {
  const match = ROLL_LINE.exec(line.trim());
  if (!match) return null;
  const rest = (match[2] ?? '').trim();
  const hash = rest.indexOf('#');
  const flavor = hash < 0 ? '' : rest.slice(hash + 1).trim();
  return {
    mode: ROLL_COMMANDS[match[1]!.toLowerCase()]!,
    formula: (hash < 0 ? rest : rest.slice(0, hash)).trim(),
    ...(flavor ? { flavor } : {}),
  };
}

function parseWhisper(rest: string): { names: string[]; content: string } {
  // `/w [Ann, Bob] text` or `/w Ann text`
  const group = /^\[([^\]]+)\]\s*([\s\S]*)$/.exec(rest);
  const single = /^(\S+)\s*([\s\S]*)$/.exec(rest);
  if (group) {
    const names = group[1]!.split(',').map((name) => name.trim());
    return { names: names.filter(Boolean), content: group[2]!.trim() };
  }
  return single ? { names: [single[1]!], content: single[2]!.trim() } : { names: [], content: '' };
}

/**
 * Chat commands of Foundry (`ChatLog.MESSAGE_PATTERNS`) and two of our own, `/clear` and `/help`.
 * Several roll lines make one message with several rolls; an unknown `/command` is an error, so that
 * a mistyped whisper is not read out to the whole table.
 */
export function parseChatInput(
  raw: string,
  defaultRollMode: RollMode = 'public',
): ParsedChatCommand {
  const trimmed = raw.trim();
  const say = (
    kind: ParsedChatCommand['kind'],
    content: string,
    more: Partial<ParsedChatCommand> = {},
  ): ParsedChatCommand => ({ kind, style: 'ooc', rollMode: 'public', content, ...more });

  if (!trimmed.startsWith('/')) return say('message', trimmed);

  const lines = trimmed.split('\n').map(parseRollLine);
  const first = lines[0];
  if (first) {
    const rolls = lines.flatMap((line) =>
      line ? [{ formula: line.formula, ...(line.flavor ? { flavor: line.flavor } : {}) }] : [],
    );
    const flavor = rolls.find((roll) => roll.flavor)?.flavor;
    return say('roll', '', {
      style: 'roll',
      rollMode: first.mode === 'current' ? defaultRollMode : first.mode,
      formula: first.formula,
      rolls,
      ...(flavor ? { flavor } : {}),
    });
  }

  const [, typed = '', body = ''] = /^\/(\S*)\s*([\s\S]*)$/.exec(trimmed) ?? [];
  const rest = body.trim();
  switch (typed.toLowerCase()) {
    case 'w':
    case 'whisper': {
      const { names, content } = parseWhisper(rest);
      return say('whisper', content, { whisperTargetNames: names });
    }
    case 'reply':
      return say('whisper', rest, { whisperTargetNames: [], reply: true });
    case 'gm':
      return say('whisper', rest, { whisperTargetNames: ['gm'] });
    case 'players':
      return say('whisper', rest, { whisperTargetNames: ['players'] });
    case 'ic':
      return say('message', rest, { style: 'ic', explicitStyle: true });
    case 'ooc':
      return say('message', rest, { style: 'ooc', explicitStyle: true });
    case 'em':
    case 'emote':
    case 'me':
      return say('message', rest, { style: 'emote', explicitStyle: true });
    case 'm':
    case 'macro':
      return say('macro', rest, { style: 'system', macroName: rest });
    case 'clear':
      return say('clear', '', { style: 'system' });
    case 'help':
      return say('help', '', { style: 'system' });
    default:
      return say('invalid', trimmed, { style: 'system', command: `/${typed}` });
  }
}
