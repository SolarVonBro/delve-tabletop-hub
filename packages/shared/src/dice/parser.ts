import { tokenizeFormula, type Token } from './lexer.js';
import { DiceError, type ModifierSpec } from './types.js';

export type AstNode =
  | { type: 'Number'; value: number; flavors: string[] }
  | { type: 'Variable'; path: string; flavors: string[] }
  | {
      type: 'Dice';
      count: AstNode;
      faces: number | 'F';
      modifiers: ModifierSpec[];
      flavors: string[];
      raw: string;
    }
  | {
      type: 'Pool';
      items: AstNode[];
      modifiers: ModifierSpec[];
      flavors: string[];
    }
  | { type: 'Call'; name: string; args: AstNode[]; flavors: string[] }
  | { type: 'Unary'; op: '+' | '-' | '!'; arg: AstNode; flavors: string[] }
  | { type: 'Binary'; op: string; left: AstNode; right: AstNode; flavors: string[] }
  | {
      type: 'Ternary';
      condition: AstNode;
      consequent: AstNode;
      alternate: AstNode;
      flavors: string[];
    }
  | { type: 'Group'; expr: AstNode; flavors: string[] };

const MAX_AST_DEPTH = 64;

class FormulaParser {
  private index = 0;
  private depth = 0;

  constructor(private readonly tokens: readonly Token[]) {}

  private peek(offset = 0): Token {
    return this.tokens[this.index + offset] ?? this.tokens[this.tokens.length - 1]!;
  }

  private consume(): Token {
    const tok = this.peek();
    if (tok.type !== 'EOF') {
      this.index += 1;
    }
    return tok;
  }

  private expect(type: Token['type'], message?: string): Token {
    const tok = this.peek();
    if (tok.type !== type) {
      throw new DiceError(
        'SYNTAX_ERROR',
        message ?? `Expected ${type}, got ${tok.type} ("${tok.value}")`,
        tok.pos,
      );
    }
    return this.consume();
  }

  private enter(): void {
    this.depth += 1;
    if (this.depth > MAX_AST_DEPTH) {
      throw new DiceError(
        'NESTING_LIMIT_EXCEEDED',
        `Formula nesting exceeds maximum depth of ${MAX_AST_DEPTH}`,
      );
    }
  }

  private leave(): void {
    this.depth -= 1;
  }

  parse(): AstNode {
    if (this.peek().type === 'EOF') {
      throw new DiceError('EMPTY_FORMULA', 'Roll formula cannot be empty', 0);
    }
    const expr = this.parseTernary();
    if (this.peek().type !== 'EOF') {
      const tok = this.peek();
      throw new DiceError(
        'SYNTAX_ERROR',
        `Unexpected token "${tok.value}" at position ${tok.pos}`,
        tok.pos,
      );
    }
    return expr;
  }

  private parseTernary(): AstNode {
    const condition = this.parseLogicalOr();
    if (this.peek().type === 'QUESTION') {
      this.consume();
      const consequent = this.parseTernary();
      this.expect('COLON', 'Expected ":" in ternary expression');
      const alternate = this.parseTernary();
      return {
        type: 'Ternary',
        condition,
        consequent,
        alternate,
        flavors: this.readTrailingFlavors(),
      };
    }
    return condition;
  }

  private parseLogicalOr(): AstNode {
    let left = this.parseLogicalAnd();
    while (this.peek().type === 'OP' && this.peek().value === '||') {
      const op = this.consume().value;
      const right = this.parseLogicalAnd();
      left = { type: 'Binary', op, left, right, flavors: [] };
    }
    return left;
  }

  private parseLogicalAnd(): AstNode {
    let left = this.parseEquality();
    while (this.peek().type === 'OP' && this.peek().value === '&&') {
      const op = this.consume().value;
      const right = this.parseEquality();
      left = { type: 'Binary', op, left, right, flavors: [] };
    }
    return left;
  }

  private parseEquality(): AstNode {
    let left = this.parseComparison();
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '==' || this.peek().value === '!=')
    ) {
      const op = this.consume().value;
      const right = this.parseComparison();
      left = { type: 'Binary', op, left, right, flavors: [] };
    }
    return left;
  }

  private parseComparison(): AstNode {
    let left = this.parseAdditive();
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '<' ||
        this.peek().value === '<=' ||
        this.peek().value === '>' ||
        this.peek().value === '>=')
    ) {
      const op = this.consume().value;
      const right = this.parseAdditive();
      left = { type: 'Binary', op, left, right, flavors: [] };
    }
    return left;
  }

  private parseAdditive(): AstNode {
    let left = this.parseMultiplicative();
    while (this.peek().type === 'OP' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume().value;
      const right = this.parseMultiplicative();
      left = { type: 'Binary', op, left, right, flavors: [] };
    }
    return left;
  }

  private parseMultiplicative(): AstNode {
    let left = this.parseUnary();
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '*' || this.peek().value === '/' || this.peek().value === '%')
    ) {
      const op = this.consume().value;
      const right = this.parseUnary();
      left = { type: 'Binary', op, left, right, flavors: [] };
    }
    return left;
  }

  private parseUnary(): AstNode {
    const tok = this.peek();
    if (tok.type === 'OP' && (tok.value === '+' || tok.value === '-' || tok.value === '!')) {
      this.consume();
      this.enter();
      const arg = this.parseUnary();
      this.leave();
      return {
        type: 'Unary',
        op: tok.value as '+' | '-' | '!',
        arg,
        flavors: this.readTrailingFlavors(),
      };
    }
    return this.parsePower();
  }

  private parsePower(): AstNode {
    const base = this.parsePostfix();
    if (this.peek().type === 'OP' && this.peek().value === '^') {
      this.consume();
      const exponent = this.parseUnary();
      return { type: 'Binary', op: '^', left: base, right: exponent, flavors: [] };
    }
    return base;
  }

  private parsePostfix(): AstNode {
    let node = this.parsePrimary();

    // Dynamic count dice: `(@level)d6kh1` or `@dice d6` (when adjacent without space)
    const next = this.peek();
    if (next.type === 'DICE' && next.dice && next.dice.count === null && next.dice.adjacentToPrev) {
      const diceTok = this.consume();
      const payload = diceTok.dice!;
      node = {
        type: 'Dice',
        count: node,
        faces: payload.faces,
        modifiers: payload.modifiers,
        flavors: this.readTrailingFlavors(),
        raw: diceTok.value,
      };
    }

    return node;
  }

  private readTrailingFlavors(): string[] {
    const flavors: string[] = [];
    while (this.peek().type === 'FLAVOR') {
      const tok = this.consume();
      if (tok.flavors) {
        flavors.push(...tok.flavors);
      }
    }
    return flavors;
  }

  private parsePrimary(): AstNode {
    this.enter();
    try {
      const tok = this.peek();

      if (tok.type === 'NUMBER') {
        this.consume();
        return {
          type: 'Number',
          value: Number.parseFloat(tok.value),
          flavors: this.readTrailingFlavors(),
        };
      }

      if (tok.type === 'DICE' && tok.dice) {
        this.consume();
        const payload = tok.dice;
        return {
          type: 'Dice',
          count: { type: 'Number', value: payload.count ?? 1, flavors: [] },
          faces: payload.faces,
          modifiers: payload.modifiers,
          flavors: this.readTrailingFlavors(),
          raw: tok.value,
        };
      }

      if (tok.type === 'VAR') {
        this.consume();
        return {
          type: 'Variable',
          path: tok.value,
          flavors: this.readTrailingFlavors(),
        };
      }

      if (tok.type === 'IDENT') {
        const name = this.consume().value.toLowerCase();
        this.expect('LPAREN', `Expected "(" after function name "${name}"`);
        const args: AstNode[] = [];
        if (this.peek().type !== 'RPAREN') {
          args.push(this.parseTernary());
          while (this.peek().type === 'COMMA') {
            this.consume();
            args.push(this.parseTernary());
          }
        }
        this.expect('RPAREN', `Expected ")" after arguments to "${name}"`);
        return {
          type: 'Call',
          name,
          args,
          flavors: this.readTrailingFlavors(),
        };
      }

      if (tok.type === 'LPAREN') {
        this.consume();
        const inner = this.parseTernary();
        this.expect('RPAREN', 'Expected closing ")"');
        return {
          type: 'Group',
          expr: inner,
          flavors: this.readTrailingFlavors(),
        };
      }

      if (tok.type === 'LBRACE') {
        this.consume();
        const items: AstNode[] = [];
        if (this.peek().type === 'RBRACE') {
          throw new DiceError('SYNTAX_ERROR', 'Dice pool "{}" cannot be empty', tok.pos);
        }
        items.push(this.parseTernary());
        while (this.peek().type === 'COMMA') {
          this.consume();
          items.push(this.parseTernary());
        }
        this.expect('RBRACE', 'Expected closing "}" for dice pool');
        let modifiers: ModifierSpec[] = [];
        if (this.peek().type === 'MODIFIERS') {
          modifiers = this.consume().modifiers ?? [];
        }
        return {
          type: 'Pool',
          items,
          modifiers,
          flavors: this.readTrailingFlavors(),
        };
      }

      throw new DiceError(
        'SYNTAX_ERROR',
        `Unexpected token "${tok.value || tok.type}" at position ${tok.pos}`,
        tok.pos,
      );
    } finally {
      this.leave();
    }
  }
}

export function parseFormula(formula: string): AstNode {
  const trimmed = formula.trim();
  if (!trimmed) {
    throw new DiceError('EMPTY_FORMULA', 'Roll formula cannot be empty', 0);
  }
  const tokens = tokenizeFormula(trimmed);
  return new FormulaParser(tokens).parse();
}
