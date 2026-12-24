import type { RollMode } from '../documents/index.js';
import type { RandomSource } from './rng.js';
import type { DamageRoll } from './damage.js';

export type ComparisonOp = '=' | '!=' | '>' | '>=' | '<' | '<=';

export interface ModifierSpec {
  kind:
    | 'kh'
    | 'kl'
    | 'dh'
    | 'dl'
    | 'r'
    | 'ro'
    | 'rr'
    | 'explode'
    | 'compound'
    | 'penetrate'
    | 'cs'
    | 'cf'
    | 'min'
    | 'max'
    | 'ms'
    | 'even'
    | 'odd';
  raw: string;
  count?: number;
  op?: ComparisonOp;
  target?: number;
}

export interface DieRollResult {
  value: number;
  rawValue: number;
  faces: number | 'F';
  active: boolean;
  discarded?: boolean;
  rerolled?: boolean;
  exploded?: boolean;
  compounded?: boolean;
  penetrated?: boolean;
  minClamped?: boolean;
  maxClamped?: boolean;
  success?: boolean;
  failure?: boolean;
  count?: number;
  criticalSuccess?: boolean;
  criticalFailure?: boolean;
}

export interface EvaluatedDieTerm {
  kind: 'die';
  expression: string;
  count: number;
  faces: number | 'F';
  modifiers: string[];
  results: DieRollResult[];
  total: number;
  isCountMode: boolean;
  flavors: string[];
}

export interface EvaluatedPoolEntry {
  expression: string;
  total: number;
  active: boolean;
  discarded?: boolean;
  success?: boolean;
  failure?: boolean;
  count?: number;
  terms: EvaluatedTerm[];
}

export interface EvaluatedPoolTerm {
  kind: 'pool';
  expression: string;
  modifiers: string[];
  entries: EvaluatedPoolEntry[];
  total: number;
  isCountMode: boolean;
  flavors: string[];
}

export interface EvaluatedNumericTerm {
  kind: 'number';
  expression: string;
  value: number;
  flavors: string[];
}

export type EvaluatedTerm = EvaluatedDieTerm | EvaluatedPoolTerm | EvaluatedNumericTerm;

export interface FlavorBreakdown {
  flavor: string;
  total: number;
}

export interface RollEvaluationOptions {
  data?: Record<string, unknown>;
  mode?: RollMode;
  rng?: RandomSource;
  seed?: string | number;
  flavor?: string;
  strictVariables?: boolean;
  /**
   * Rolls the formula as damage: by types, persistent damage apart, 1 at the least. By default the engine
   * decides by the dice and the tags; it needs the vocabulary of a game system either way.
   */
  damage?: boolean;
  /** Persistent damage is dealt by this very roll (the end of a turn). */
  evaluatePersistent?: boolean;
  maxDicePerTerm?: number;
  maxTotalDice?: number;
  maxModifierIterations?: number;
}

export interface RollResult {
  formula: string;
  normalizedFormula: string;
  total: number;
  terms: EvaluatedTerm[];
  flavors: FlavorBreakdown[];
  flavorText: string;
  mode: RollMode;
  isDeterministic: boolean;
  /** The parts of a damage roll; `total` is their sum. */
  damage?: DamageRoll;
  seed?: string | number;
  timestamp: number;
}

export interface ParsedRollCommand {
  mode: RollMode;
  formula: string;
  flavor: string;
  isRollCommand: boolean;
}

export type DiceErrorCode =
  | 'EMPTY_FORMULA'
  | 'SYNTAX_ERROR'
  | 'UNKNOWN_MODIFIER'
  | 'UNKNOWN_FUNCTION'
  | 'UNKNOWN_VARIABLE'
  | 'UNSAFE_VARIABLE'
  | 'DICE_LIMIT_EXCEEDED'
  | 'MODIFIER_LIMIT_EXCEEDED'
  | 'DIVISION_BY_ZERO'
  | 'INVALID_DICE'
  | 'NESTING_LIMIT_EXCEEDED';

export class DiceError extends Error {
  public readonly code: DiceErrorCode;
  public readonly position?: number;

  constructor(code: DiceErrorCode, message: string, position?: number) {
    super(message);
    this.name = 'DiceError';
    this.code = code;
    this.position = position;
  }
}
