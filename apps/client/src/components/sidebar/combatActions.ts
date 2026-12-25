import type { CombatantAct } from '@delve/networking';
import type { TurnMove } from '@delve/shared';

/** What can be done in the combat tracker and in the combat panel. */
export type SidebarCombatAction =
  | { type: 'create' }
  | { type: 'select'; id: string }
  | { type: 'settings' }
  | { type: 'reset' }
  /** Forget where everybody has been this turn. */
  | { type: 'clear-movement' }
  /** Linked to the scene that is on the screen, or to none. */
  | { type: 'link'; linked: boolean }
  | { type: 'end' }
  | { type: 'turn'; move: TurnMove }
  /** Everybody without initiative, the NPCs among them, or one combatant. */
  | { type: 'roll'; target: 'all' | 'npcs' | { id: string }; secret: boolean }
  /** Asks which statistic to roll with. */
  | { type: 'roll-with'; id: string }
  | { type: 'act'; id: string; act: CombatantAct }
  | { type: 'drop'; id: string; toIndex: number }
  | { type: 'initiative'; id: string; text: string }
  | { type: 'clear-initiative'; id: string }
  | { type: 'toggle'; id: string; what: 'hidden' | 'defeated' | 'name' }
  | { type: 'target'; id: string; add: boolean }
  /** Selects the token and shows it; `pan` only shows it. */
  | { type: 'token' | 'pan' | 'ping' | 'sheet' | 'configure'; id: string }
  | { type: 'hover'; id: string | null };
