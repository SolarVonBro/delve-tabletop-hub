export {
  CryptoRandomSource,
  SeededRandomSource,
  SequenceRandomSource,
  defaultCryptoRng,
  type RandomSource,
} from './rng.js';

export {
  DiceError,
  type ComparisonOp,
  type DiceErrorCode,
  type DieRollResult,
  type EvaluatedDieTerm,
  type EvaluatedNumericTerm,
  type EvaluatedPoolEntry,
  type EvaluatedPoolTerm,
  type EvaluatedTerm,
  type FlavorBreakdown,
  type ModifierSpec,
  type ParsedRollCommand,
  type RollEvaluationOptions,
  type RollResult,
} from './types.js';

export { tokenizeFormula, type DiceTokenPayload, type Token, type TokenType } from './lexer.js';
export { parseFormula, type AstNode } from './parser.js';
export {
  applyDieModifiers,
  applyPoolModifiers,
  matchesComparison,
  rollSingleDie,
  type AppliedDieModifiersResult,
  type AppliedPoolModifiersResult,
} from './modifiers.js';
export {
  DiceEngine,
  defaultDiceEngine,
  parseRollCommand,
  rollDice,
  setSystemDamageVocabulary,
} from './evaluator.js';
export {
  UNTYPED_DAMAGE,
  alterDamage,
  damageFormulaParts,
  looksLikeDamage,
  plainFormula,
  type DamageComponent,
  type DamageDie,
  type DamageFormulaPart,
  type DamagePart,
  type DamageRoll,
  type DamageVocabulary,
} from './damage.js';
