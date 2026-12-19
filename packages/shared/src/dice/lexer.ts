import { DiceError, type ComparisonOp, type ModifierSpec } from './types.js';

export type TokenType =
  | 'NUMBER'
  | 'DICE'
  | 'IDENT'
  | 'VAR'
  | 'FLAVOR'
  | 'MODIFIERS'
  | 'LPAREN'
  | 'RPAREN'
  | 'LBRACE'
  | 'RBRACE'
  | 'COMMA'
  | 'QUESTION'
  | 'COLON'
  | 'OP'
  | 'EOF';

export interface DiceTokenPayload {
  count: number | null; // null for implicit count like `d20` or `(@lvl)d6`
  faces: number | 'F';
  modifiers: ModifierSpec[];
  adjacentToPrev: boolean;
}

export interface Token {
  type: TokenType;
  value: string;
  pos: number;
  dice?: DiceTokenPayload;
  modifiers?: ModifierSpec[];
  flavors?: string[];
}

const COMP_OPS: ComparisonOp[] = ['>=', '<=', '!=', '=', '>', '<'];

function parseModifierChain(
  input: string,
  startPos: number,
): { specs: ModifierSpec[]; endPos: number } {
  const specs: ModifierSpec[] = [];
  let i = startPos;

  const readComparison = (): { op?: ComparisonOp; target?: number } => {
    let op: ComparisonOp | undefined;
    if (input.startsWith('==', i)) {
      op = '=';
      i += 2;
    } else {
      for (const candidate of COMP_OPS) {
        if (input.startsWith(candidate, i)) {
          op = candidate;
          i += candidate.length;
          break;
        }
      }
    }
    const numStart = i;
    if (input[i] === '-' && /[0-9]/.test(input[i + 1] ?? '')) {
      i += 1;
    }
    while (i < input.length && /[0-9]/.test(input[i]!)) {
      i += 1;
    }
    if (i > numStart) {
      return { op: op ?? '=', target: Number.parseInt(input.slice(numStart, i), 10) };
    }
    if (op) {
      throw new DiceError(
        'SYNTAX_ERROR',
        `Expected number after comparison operator "${op}" in dice modifier`,
        i,
      );
    }
    return {};
  };

  const readOptionalInt = (): number | undefined => {
    const numStart = i;
    while (i < input.length && /[0-9]/.test(input[i]!)) {
      i += 1;
    }
    if (i > numStart) {
      return Number.parseInt(input.slice(numStart, i), 10);
    }
    return undefined;
  };

  while (i < input.length) {
    const slice = input.slice(i);
    const lower = slice.toLowerCase();
    const modStart = i;

    if (lower.startsWith('even') && !/[a-zа-яё_]/i.test(slice[4] ?? '')) {
      i += 4;
      specs.push({ kind: 'even', raw: input.slice(modStart, i) });
      continue;
    }
    if (lower.startsWith('odd') && !/[a-zа-яё_]/i.test(slice[3] ?? '')) {
      i += 3;
      specs.push({ kind: 'odd', raw: input.slice(modStart, i) });
      continue;
    }
    if (lower.startsWith('min') && /[0-9-]/.test(slice[3] ?? '')) {
      i += 3;
      const sign = input[i] === '-' ? -1 : 1;
      if (sign === -1) i += 1;
      const val = readOptionalInt();
      if (val === undefined) {
        throw new DiceError('SYNTAX_ERROR', 'Modifier "min" requires an integer value', i);
      }
      specs.push({ kind: 'min', target: sign * val, raw: input.slice(modStart, i) });
      continue;
    }
    if (lower.startsWith('max') && /[0-9-]/.test(slice[3] ?? '')) {
      i += 3;
      const sign = input[i] === '-' ? -1 : 1;
      if (sign === -1) i += 1;
      const val = readOptionalInt();
      if (val === undefined) {
        throw new DiceError('SYNTAX_ERROR', 'Modifier "max" requires an integer value', i);
      }
      specs.push({ kind: 'max', target: sign * val, raw: input.slice(modStart, i) });
      continue;
    }
    if (
      lower.startsWith('kh') ||
      lower.startsWith('kl') ||
      lower.startsWith('dh') ||
      lower.startsWith('dl')
    ) {
      const kind = lower.slice(0, 2) as 'kh' | 'kl' | 'dh' | 'dl';
      i += 2;
      const count = readOptionalInt() ?? 1;
      specs.push({ kind, count, raw: input.slice(modStart, i) });
      continue;
    }
    if (lower.startsWith('ro')) {
      i += 2;
      const { op, target } = readComparison();
      specs.push({ kind: 'ro', op, target, raw: input.slice(modStart, i) });
      continue;
    }
    if (lower.startsWith('rr')) {
      i += 2;
      const { op, target } = readComparison();
      specs.push({ kind: 'rr', op, target, raw: input.slice(modStart, i) });
      continue;
    }
    if (lower.startsWith('cs')) {
      i += 2;
      const { op, target } = readComparison();
      specs.push({ kind: 'cs', op, target, raw: input.slice(modStart, i) });
      continue;
    }
    if (lower.startsWith('cf') || lower.startsWith('df')) {
      i += 2;
      const { op, target } = readComparison();
      specs.push({ kind: 'cf', op, target, raw: input.slice(modStart, i) });
      continue;
    }
    if (lower.startsWith('ms')) {
      i += 2;
      const { op, target } = readComparison();
      if (target === undefined) {
        throw new DiceError('SYNTAX_ERROR', 'Modifier "ms" requires a target number', i);
      }
      specs.push({ kind: 'ms', op: op ?? '>=', target, raw: input.slice(modStart, i) });
      continue;
    }
    if (slice.startsWith('!!')) {
      i += 2;
      const { op, target } = readComparison();
      specs.push({ kind: 'compound', op, target, raw: input.slice(modStart, i) });
      continue;
    }
    if (lower.startsWith('!p')) {
      i += 2;
      const { op, target } = readComparison();
      specs.push({ kind: 'penetrate', op, target, raw: input.slice(modStart, i) });
      continue;
    }
    if (slice.startsWith('!') && !slice.startsWith('!=')) {
      i += 1;
      const { op, target } = readComparison();
      specs.push({ kind: 'explode', op, target, raw: input.slice(modStart, i) });
      continue;
    }
    if (lower[0] === 'r') {
      i += 1;
      const { op, target } = readComparison();
      specs.push({ kind: 'r', op, target, raw: input.slice(modStart, i) });
      continue;
    }
    if (lower[0] === 'k') {
      i += 1;
      const count = readOptionalInt() ?? 1;
      specs.push({ kind: 'kh', count, raw: input.slice(modStart, i) });
      continue;
    }
    if (lower[0] === 'd') {
      i += 1;
      const count = readOptionalInt() ?? 1;
      specs.push({ kind: 'dl', count, raw: input.slice(modStart, i) });
      continue;
    }
    break;
  }

  return { specs, endPos: i };
}

function isDieLetter(ch: string | undefined): boolean {
  return ch === 'd' || ch === 'D' || ch === 'к' || ch === 'К';
}

function isFateLetter(ch: string | undefined): boolean {
  return ch === 'f' || ch === 'F' || ch === 'ф' || ch === 'Ф';
}

function isIdentStart(ch: string | undefined): boolean {
  return ch !== undefined && /[a-zA-Zа-яА-ЯёЁ_]/.test(ch);
}

function isIdentPart(ch: string | undefined): boolean {
  return ch !== undefined && /[a-zA-Zа-яА-ЯёЁ0-9_]/.test(ch);
}

export function tokenizeFormula(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    const pos = i;
    const prevWasWhitespace = pos > 0 && /\s/.test(input[pos - 1]!);
    const adjacentToPrev = pos > 0 && !prevWasWhitespace;

    // Named flavor tag: [fire] or [slashing, silver] or [огонь]
    if (ch === '[') {
      const closeIdx = input.indexOf(']', i + 1);
      if (closeIdx === -1) {
        throw new DiceError('SYNTAX_ERROR', 'Unclosed flavor tag "["', pos);
      }
      const rawTag = input.slice(i + 1, closeIdx);
      const flavors = rawTag
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      tokens.push({
        type: 'FLAVOR',
        value: input.slice(i, closeIdx + 1),
        pos,
        flavors,
      });
      i = closeIdx + 1;
      continue;
    }

    // Variable reference: @actor.level or @abilities.str.mod
    if (ch === '@') {
      i += 1;
      const start = i;
      while (i < input.length && /[a-zA-Z0-9_.-]/.test(input[i]!)) {
        i += 1;
      }
      if (i === start) {
        throw new DiceError('SYNTAX_ERROR', 'Expected variable path after "@"', pos);
      }
      tokens.push({
        type: 'VAR',
        value: input.slice(start, i),
        pos,
      });
      continue;
    }

    // Number OR NdM / NкM / Nd% / NdF
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(input[i + 1] ?? ''))) {
      let numEnd = i;
      let hasDot = false;
      while (numEnd < input.length) {
        const c = input[numEnd]!;
        if (/[0-9]/.test(c)) {
          numEnd += 1;
        } else if (c === '.' && !hasDot) {
          hasDot = true;
          numEnd += 1;
        } else {
          break;
        }
      }

      // Check if integer followed by d/к + faces (int | % | F/Ф)
      if (!hasDot && isDieLetter(input[numEnd])) {
        const afterD = numEnd + 1;
        let faces: number | 'F' | null = null;
        let facesEnd = afterD;

        if (input[afterD] === '%') {
          faces = 100;
          facesEnd = afterD + 1;
        } else if (isFateLetter(input[afterD]) && !isIdentPart(input[afterD + 1])) {
          faces = 'F';
          facesEnd = afterD + 1;
        } else if (/[0-9]/.test(input[afterD] ?? '')) {
          while (facesEnd < input.length && /[0-9]/.test(input[facesEnd]!)) {
            facesEnd += 1;
          }
          faces = Number.parseInt(input.slice(afterD, facesEnd), 10);
        }

        if (faces !== null) {
          const count = Number.parseInt(input.slice(i, numEnd), 10);
          const { specs, endPos } = parseModifierChain(input, facesEnd);
          tokens.push({
            type: 'DICE',
            value: input.slice(i, endPos),
            pos,
            dice: { count, faces, modifiers: specs, adjacentToPrev },
          });
          i = endPos;
          continue;
        }
      }

      tokens.push({
        type: 'NUMBER',
        value: input.slice(i, numEnd),
        pos,
      });
      i = numEnd;
      continue;
    }

    // Implicit-count die: d20, к20, d%, к%, dF, кФ (or dynamic count `(@lvl)d6kh1`)
    if (isDieLetter(ch)) {
      const afterD = i + 1;
      let faces: number | 'F' | null = null;
      let facesEnd = afterD;

      if (input[afterD] === '%') {
        faces = 100;
        facesEnd = afterD + 1;
      } else if (isFateLetter(input[afterD]) && !isIdentPart(input[afterD + 1])) {
        faces = 'F';
        facesEnd = afterD + 1;
      } else if (/[0-9]/.test(input[afterD] ?? '')) {
        while (facesEnd < input.length && /[0-9]/.test(input[facesEnd]!)) {
          facesEnd += 1;
        }
        faces = Number.parseInt(input.slice(afterD, facesEnd), 10);
      }

      if (faces !== null) {
        const { specs, endPos } = parseModifierChain(input, facesEnd);
        tokens.push({
          type: 'DICE',
          value: input.slice(i, endPos),
          pos,
          dice: { count: null, faces, modifiers: specs, adjacentToPrev },
        });
        i = endPos;
        continue;
      }
    }

    // Pool closing brace + optional pool modifiers: `{4d6kh3, 3d6}kh1`
    if (ch === '}') {
      tokens.push({ type: 'RBRACE', value: '}', pos });
      i += 1;
      if (i < input.length && /[a-zA-Z!]/.test(input[i]!)) {
        const { specs, endPos } = parseModifierChain(input, i);
        if (specs.length > 0) {
          tokens.push({
            type: 'MODIFIERS',
            value: input.slice(i, endPos),
            pos: i,
            modifiers: specs,
          });
          i = endPos;
        }
      }
      continue;
    }

    // Single-char punctuation
    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(', pos });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')', pos });
      i += 1;
      continue;
    }
    if (ch === '{') {
      tokens.push({ type: 'LBRACE', value: '{', pos });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'COMMA', value: ',', pos });
      i += 1;
      continue;
    }
    if (ch === '?') {
      tokens.push({ type: 'QUESTION', value: '?', pos });
      i += 1;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'COLON', value: ':', pos });
      i += 1;
      continue;
    }

    // Multi-char operators
    const two = input.slice(i, i + 2);
    if (
      two === '==' ||
      two === '!=' ||
      two === '>=' ||
      two === '<=' ||
      two === '&&' ||
      two === '||' ||
      two === '**'
    ) {
      tokens.push({ type: 'OP', value: two === '**' ? '^' : two, pos });
      i += 2;
      continue;
    }

    if ('+-*/%^<>!'.includes(ch)) {
      tokens.push({ type: 'OP', value: ch, pos });
      i += 1;
      continue;
    }

    // Identifiers (math function names: floor, ceil, round, min, max, abs, ...)
    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < input.length && isIdentPart(input[end])) {
        end += 1;
      }
      tokens.push({
        type: 'IDENT',
        value: input.slice(i, end),
        pos,
      });
      i = end;
      continue;
    }

    throw new DiceError('SYNTAX_ERROR', `Unexpected character "${ch}" at position ${pos}`, pos);
  }

  tokens.push({ type: 'EOF', value: '', pos: input.length });
  return tokens;
}
