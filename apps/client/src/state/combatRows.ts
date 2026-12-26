import type { CombatDocument, CombatantDocument, TokenDocument } from '@delve/shared';

export interface CombatRowEffect {
  readonly key: string;
  readonly name: string;
  readonly value: string | null;
  readonly img: string;
}

/** What is left of a creature; `null` numbers = the viewer sees only how badly it is hurt. */
export interface CombatRowHealth {
  /** Hit points with the temporary ones. */
  readonly value: number | null;
  readonly hp: number;
  readonly max: number;
  readonly temp: number;
  /** From red to green, as `calculateActorHealth` of `pf2e-hud` counts it. */
  readonly hue: number;
  readonly status: string;
  readonly stamina: { readonly value: number; readonly max: number; readonly hue: number } | null;
}

/** A combatant as the tracker and the combat panel show it to this viewer. */
export interface CombatRow {
  readonly id: string;
  readonly tokenId: string | null;
  /** Empty = the viewer may not know it. */
  readonly name: string;
  readonly img: string;
  readonly initiative: number | null;
  readonly hidden: boolean;
  readonly defeated: boolean;
  readonly delayed: boolean;
  /** It is the turn of this one. */
  readonly active: boolean;
  /** Colour of its relation to the party. */
  readonly color: string;
  readonly effects: readonly CombatRowEffect[];
  /** The tracked resource; `null` = none, or not for this viewer. */
  readonly resource: string | null;
  /** `null` = it has no hit points, or not even their degree is for this viewer. */
  readonly health: CombatRowHealth | null;
  /** How large the picture is on the token. */
  readonly scale: { readonly x: number; readonly y: number };
  /** For the GM: whether the players can read the name; `null` = nothing hides it. */
  readonly nameShown: boolean | null;
  /** The viewer runs it. */
  readonly own: boolean;
  /** The viewer may look into its sheet. */
  readonly observed: boolean;
  /** A player runs it. */
  readonly ofPlayer: boolean;
  /** Its token stands on the scene the viewer looks at. */
  readonly onScene: boolean;
  readonly targeted: boolean;
  readonly targetedBy: readonly { readonly name: string; readonly color: string; readonly self: boolean }[];
  /** The pointer is over the token. */
  readonly hovered: boolean;
}

export interface CombatRowWorld {
  readonly isGm: boolean;
  readonly viewerId: string;
  /** The token, when it stands on the scene the viewer looks at. */
  token(tokenId: string): TokenDocument | null;
  /** All tokens represented by this combatant on the viewed scene (multi-segment troops). */
  tokens?(combatant: CombatantDocument): readonly TokenDocument[];
  isHovered(tokenId: string): boolean;
  image(combatant: CombatantDocument): string;
  runs(combatant: CombatantDocument): boolean;
  observes(combatant: CombatantDocument): boolean;
  isOfPlayer(combatant: CombatantDocument): boolean;
  health(combatant: CombatantDocument, observed: boolean): CombatRowHealth | null;
  isDefeated(combatant: CombatantDocument): boolean;
  isParty(combatant: CombatantDocument): boolean;
  effects(tokenId: string): readonly CombatRowEffect[];
  resource(combatant: CombatantDocument): string | null;
  nameShown(combatant: CombatantDocument): boolean | null;
  /** Who aims at the token. */
  targeting(tokenId: string): readonly {
    readonly userId: string;
    readonly name: string;
    readonly color: string;
  }[];
}

/** Colours of the relations, as on the borders of the tokens. */
const COLORS = { party: '#33bc4e', friendly: '#43dfdf', neutral: '#f1d836', hostile: '#e72124' };

const colorOf = (token: TokenDocument | null, isParty: boolean): string => {
  if (token?.disposition === 'hostile') return COLORS.hostile;
  if (isParty) return COLORS.party;
  return token?.disposition === 'friendly' ? COLORS.friendly : COLORS.neutral;
};

export function buildCombatRows(combat: CombatDocument | null, world: CombatRowWorld): CombatRow[] {
  return (combat?.combatants ?? []).flatMap((combatant, index) => {
    if (combatant.hidden && !world.isGm) return [];
    const { id, tokenId, name, initiative, hidden, delayed } = combatant;
    const groupTokens = world.tokens?.(combatant);
    const token = (tokenId ? world.token(tokenId) : null) ?? groupTokens?.[0] ?? null;
    const allTokens = groupTokens && groupTokens.length > 0 ? groupTokens : token ? [token] : [];
    const aimingMap = new Map<string, { readonly userId: string; readonly name: string; readonly color: string }>();
    for (const tok of allTokens) {
      for (const user of world.targeting(tok.id)) {
        if (!aimingMap.has(user.userId)) aimingMap.set(user.userId, user);
      }
    }
    const aiming = [...aimingMap.values()];
    const observed = world.observes(combatant);
    return {
      id,
      tokenId: token?.id ?? tokenId,
      name,
      img: world.image(combatant),
      initiative,
      hidden,
      delayed,
      defeated: world.isDefeated(combatant),
      active: combat!.started && combat!.turn === index,
      color: colorOf(token, world.isParty(combatant)),
      // Troop effects are per segment (`EncounterTracker#_prepareTurnContext`).
      effects: combatant.tokenGroupId ? [] : token ? world.effects(token.id) : [],
      resource: world.resource(combatant),
      health: world.health(combatant, observed),
      scale: { x: token?.texture.scaleX ?? 1, y: token?.texture.scaleY ?? 1 },
      nameShown: world.isGm ? world.nameShown(combatant) : null,
      own: world.runs(combatant),
      observed,
      ofPlayer: world.isOfPlayer(combatant),
      onScene: allTokens.length > 0,
      targeted: aiming.some((user) => user.userId === world.viewerId),
      targetedBy: aiming.map(({ userId, name: user, color }) => ({
        name: user,
        color,
        self: userId === world.viewerId,
      })),
      hovered: allTokens.some((tok) => world.isHovered(tok.id)),
    };
  });
}

/** Colour of what is left: three quarters of the way down it is already red. */
export function healthHue(value: number, max: number): number {
  const ratio = Math.max(0, Math.min(value / max, 1));
  return Math.round(ratio * ratio * 122 + 3);
}

/**
 * Whether the combat panel is there. A player gets it before the start to roll initiative, and after
 * it when the encounter has somebody whose sheet is open to them.
 */
export function panelShown(
  combat: CombatDocument | null,
  rows: readonly CombatRow[],
  { isGm, onlyStarted }: { readonly isGm: boolean; readonly onlyStarted: boolean },
): boolean {
  if (!combat || rows.length === 0) return false;
  if (isGm) return true;
  if (!combat.started) return !onlyStarted && rows.some((row) => row.own);
  return rows.some((row) => row.observed);
}

/** A folded panel: whose turn it is and who comes next; for a player who has yet to roll, that. */
export function panelRows(
  rows: readonly CombatRow[],
  collapsed: boolean,
  isGm: boolean,
): readonly CombatRow[] {
  if (!collapsed) return rows;
  const toRoll = (row: CombatRow): boolean => !isGm && row.own && row.initiative === null;
  const active = rows.findIndex((row) => row.active);
  if (rows.some(toRoll)) return rows.filter((row, index) => index === active || toRoll(row));
  if (active < 0) return [];
  const next = rows[(active + 1) % rows.length]!;
  return next === rows[active] ? [next] : [rows[active]!, next];
}

/** What the GM typed for an initiative: `12` or `=12`, `+2` and `-2` change the one there is. */
export function typedInitiative(text: string, current: number | null): number | null {
  const [, sign = '', digits] = /^\s*([+\-=]?)\s*(\d+(?:[.,]\d+)?)\s*$/.exec(text) ?? [];
  if (digits === undefined) return null;
  const value = Number(digits.replace(',', '.'));
  if (sign === '+') return (current ?? 0) + value;
  if (sign === '-') return (current ?? 0) - value;
  return value;
}
