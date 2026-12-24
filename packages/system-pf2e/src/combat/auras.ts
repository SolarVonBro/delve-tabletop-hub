import { DiceEngine, type RandomSource, type TokenAura } from '@delve/shared';
import type { DegreeOfSuccess, SaveType } from '../constants/index.js';
import type { Pf2eAuraDefinition, Pf2eAuraEffectEntry } from '../rules/elements/index.js';
import { calculateDegreeOfSuccess } from '../rules/modifiers/index.js';
import { computeTokenDistanceFt, type MapTokenGeometry } from './flankingAndCover.js';

/**
 * PF2e Mechanical Aura Automation Engine:
 * - Evaluates all `Aura` Rule Elements on scene tokens with exact PF2e edge-to-edge distance,
 *   3D elevation, optional Line-of-Effect wall blocking, and alliance filters (`allies`/`enemies`/`all`).
 * - Tracks enter/exit transitions on token movement.
 * - Automatically applies/removes aura effects AND rolls saving throws on entry
 *   (e.g. Aura of Fear Will DC 20 -> Failure Frightened 1, Crit Failure Frightened 2,
 *   Success/Crit Success -> 24-hour temporary immunity!).
 */

export interface AuraTokenParticipant extends MapTokenGeometry {
  readonly name: string;
  readonly saves: Readonly<Record<SaveType, number>>;
  readonly auras: readonly Pf2eAuraDefinition[];
  /** Hidden tokens neither emit nor receive auras. */
  readonly hidden?: boolean;
}

export interface AuraEffectAction {
  readonly kind: 'apply' | 'remove' | 'immune' | 'resisted';
  readonly sourceTokenId: string;
  readonly targetTokenId: string;
  readonly auraSlug: string;
  readonly effectSlug: string;
  readonly value?: number;
  readonly saveRoll?: {
    readonly saveType: SaveType;
    readonly dc: number;
    readonly naturalDie: number;
    readonly total: number;
    readonly degree: DegreeOfSuccess;
  };
  readonly immunityGrantedUntil?: number;
}

export interface AuraEvaluationTickResult {
  readonly activeMemberships: ReadonlyMap<string, ReadonlySet<string>>;
  readonly actions: readonly AuraEffectAction[];
}

export interface EvaluateAurasOptions {
  readonly gridSize?: number;
  readonly gridDistance?: number;
  /** Current world time in seconds (for 24-hour immunity expiry). */
  readonly worldTimeSeconds?: number;
  /** Optional wall / line-of-effect check callback (returns true if unobstructed). */
  readonly hasLineOfEffect?: (
    source: AuraTokenParticipant,
    target: AuraTokenParticipant,
  ) => boolean;
  readonly rng?: RandomSource;
  /**
   * Membership test of the canvas (`engine.isTokenInAura`), so the drawn area and the effects never
   * disagree. Without it the engine measures distance and asks `hasLineOfEffect` itself.
   */
  readonly isInside?: (
    sourceTokenId: string,
    targetTokenId: string,
    aura: Pf2eAuraDefinition,
  ) => boolean;
  /** Take the current membership as already processed (first run after a scene is loaded): no actions. */
  readonly primeOnly?: boolean;
  /** A turn that starts or ends now, for effects with the `turn-start` / `turn-end` event. */
  readonly turnEvent?: { readonly type: 'turn-start' | 'turn-end'; readonly tokenId: string };
}

interface AppliedAuraEffect {
  readonly sourceTokenId: string;
  readonly targetTokenId: string;
  readonly auraSlug: string;
  readonly effectSlug: string;
  readonly removeOnExit: boolean;
}

function matchesAlliance(
  affects: Pf2eAuraEffectEntry['affects'],
  sourceDisp: MapTokenGeometry['disposition'],
  targetDisp: MapTokenGeometry['disposition'],
): boolean {
  if (affects === 'all') return true;
  if (affects === 'allies') return sourceDisp === targetDisp;
  // enemies: friendly <-> hostile (neutral doesn't count as enemy unless specified 'all')
  return (
    (sourceDisp === 'friendly' && targetDisp === 'hostile') ||
    (sourceDisp === 'hostile' && targetDisp === 'friendly')
  );
}

/**
 * Converts a PF2e `Aura` Rule Element directly into a core `@delve/shared` `TokenAura`
 * so the PixiJS `AuraLayerRenderer` draws the exact mechanical ring on the canvas.
 */
export function pf2eAuraToTokenAura(aura: Pf2eAuraDefinition): TokenAura {
  return {
    id: `pf2e-aura-${aura.slug}`,
    name: aura.label,
    radius: aura.radius,
    color: aura.appearance.borderColor,
    opacity: aura.appearance.fillOpacity,
    borderStyle: aura.appearance.borderStyle === 'runic' ? 'runes' : aura.appearance.borderStyle,
    visibility: aura.appearance.visibility,
    wallsBlock: aura.wallsBlock,
    traits: [...aura.traits],
    systemSlug: aura.slug,
  };
}

export class Pf2eAuraAutomationEngine {
  /** Key: `${sourceTokenId}:${auraSlug}` -> Set of targetTokenIds currently inside. */
  private readonly membership = new Map<string, Set<string>>();
  /** Key: `${sourceTokenId}:${auraSlug}:${effectSlug}:${targetTokenId}` -> expiry timestamp (worldTimeSeconds). */
  private readonly immunities = new Map<string, number>();
  /** Effects this engine applied and has not removed yet, by membership key. */
  private readonly applied = new Map<string, AppliedAuraEffect[]>();

  isImmune(
    sourceTokenId: string,
    auraSlug: string,
    effectSlug: string,
    targetTokenId: string,
    worldTimeSeconds: number,
  ): boolean {
    const key = `${sourceTokenId}:${auraSlug}:${effectSlug}:${targetTokenId}`;
    const until = this.immunities.get(key);
    return until !== undefined && worldTimeSeconds < until;
  }

  clearImmunities(): void {
    this.immunities.clear();
  }

  /** Forgets membership and applied effects (another scene is shown). Immunities stay. */
  resetMembership(): void {
    this.membership.clear();
    this.applied.clear();
  }

  private takeApplied(key: string, targetTokenId?: string): AppliedAuraEffect[] {
    const list = this.applied.get(key) ?? [];
    const taken = list.filter(
      (e) => targetTokenId === undefined || e.targetTokenId === targetTokenId,
    );
    const rest = list.filter((e) => !taken.includes(e));
    if (rest.length > 0) this.applied.set(key, rest);
    else this.applied.delete(key);
    return taken;
  }

  /**
   * Evaluates all auras across all tokens on the scene, producing enter/exit effect actions
   * and automatic entry saving throws with 24h temporary immunity tracking.
   */
  evaluate(
    tokens: readonly AuraTokenParticipant[],
    options: EvaluateAurasOptions = {},
  ): AuraEvaluationTickResult {
    const gridSize = options.gridSize ?? 100;
    const gridDistance = options.gridDistance ?? 5;
    const nowSec = options.worldTimeSeconds ?? 0;
    const engine = new DiceEngine(options.rng);

    const actions: AuraEffectAction[] = [];
    const seenKeys = new Set<string>();

    const apply = (key: string, action: AuraEffectAction, removeOnExit: boolean): void => {
      actions.push(action);
      // A turn event gives the same effect again and again: it still comes off once
      const others = (this.applied.get(key) ?? []).filter(
        (e) => e.targetTokenId !== action.targetTokenId || e.effectSlug !== action.effectSlug,
      );
      this.applied.set(key, [
        ...others,
        {
          sourceTokenId: action.sourceTokenId,
          targetTokenId: action.targetTokenId,
          auraSlug: action.auraSlug,
          effectSlug: action.effectSlug,
          removeOnExit,
        },
      ]);
    };
    const remove = (effects: readonly AppliedAuraEffect[]): void => {
      for (const effect of effects) {
        if (!effect.removeOnExit) continue;
        actions.push({
          kind: 'remove',
          sourceTokenId: effect.sourceTokenId,
          targetTokenId: effect.targetTokenId,
          auraSlug: effect.auraSlug,
          effectSlug: effect.effectSlug,
        });
      }
    };

    for (const source of tokens) {
      if (source.hidden) continue;
      for (const aura of source.auras) {
        const key = `${source.id}:${aura.slug}`;
        seenKeys.add(key);

        const prevMembers = this.membership.get(key) ?? new Set<string>();
        const nextMembers = new Set<string>();

        for (const target of tokens) {
          const isSelf = target.id === source.id;
          if (!isSelf) {
            if (target.hidden) continue;
            if (options.isInside) {
              if (!options.isInside(source.id, target.id, aura)) continue;
            } else {
              if (computeTokenDistanceFt(source, target, gridSize, gridDistance) > aura.radius) {
                continue;
              }
              if (
                aura.wallsBlock &&
                options.hasLineOfEffect &&
                !options.hasLineOfEffect(source, target)
              ) {
                continue;
              }
            }
          }

          nextMembers.add(target.id);

          // Process ENTER transitions and turn events
          const events: string[] = [];
          if (!prevMembers.has(target.id) && !options.primeOnly) events.push('enter');
          if (options.turnEvent?.tokenId === target.id) events.push(options.turnEvent.type);
          if (events.length > 0) {
            for (const eff of aura.effects) {
              if (isSelf && !eff.includesSelf) continue;
              if (
                !isSelf &&
                !matchesAlliance(eff.affects, source.disposition, target.disposition)
              ) {
                continue;
              }
              if (!eff.events.some((e) => events.includes(e))) continue;

              const immKey = `${source.id}:${aura.slug}:${eff.slug}:${target.id}`;
              if (this.isImmune(source.id, aura.slug, eff.slug, target.id, nowSec)) {
                actions.push({
                  kind: 'immune',
                  sourceTokenId: source.id,
                  targetTokenId: target.id,
                  auraSlug: aura.slug,
                  effectSlug: eff.slug,
                });
                continue;
              }

              if (eff.save) {
                const nat = engine.roll('1d20').total;
                const mod = target.saves[eff.save.saveType] ?? 0;
                const total = nat + mod;
                const deg = calculateDegreeOfSuccess(total, eff.save.dc, nat);
                const saveRoll = {
                  saveType: eff.save.saveType,
                  dc: eff.save.dc,
                  naturalDie: nat,
                  total,
                  degree: deg.degree,
                };

                if (deg.degree === 'success' || deg.degree === 'criticalSuccess') {
                  let until: number | undefined;
                  if (eff.save.immunityOnSuccess !== false) {
                    until = nowSec + (eff.save.immunityDurationSeconds ?? 86400);
                    this.immunities.set(immKey, until);
                  }
                  actions.push({
                    kind: 'resisted',
                    sourceTokenId: source.id,
                    targetTokenId: target.id,
                    auraSlug: aura.slug,
                    effectSlug: eff.slug,
                    saveRoll,
                    immunityGrantedUntil: until,
                  });
                } else if (deg.degree === 'criticalFailure') {
                  const outcome = eff.save.onCriticalFailure ?? eff.save.onFailure;
                  apply(
                    key,
                    {
                      kind: 'apply',
                      sourceTokenId: source.id,
                      targetTokenId: target.id,
                      auraSlug: aura.slug,
                      effectSlug: outcome?.slug ?? eff.slug,
                      value: outcome?.value ?? eff.value,
                      saveRoll,
                    },
                    eff.removeOnExit,
                  );
                } else {
                  const outcome = eff.save.onFailure;
                  apply(
                    key,
                    {
                      kind: 'apply',
                      sourceTokenId: source.id,
                      targetTokenId: target.id,
                      auraSlug: aura.slug,
                      effectSlug: outcome?.slug ?? eff.slug,
                      value: outcome?.value ?? eff.value,
                      saveRoll,
                    },
                    eff.removeOnExit,
                  );
                }
              } else {
                // Automatic aura effect (no save)
                apply(
                  key,
                  {
                    kind: 'apply',
                    sourceTokenId: source.id,
                    targetTokenId: target.id,
                    auraSlug: aura.slug,
                    effectSlug: eff.slug,
                    value: eff.value,
                  },
                  eff.removeOnExit,
                );
              }
            }
          }
        }

        // Process EXIT transitions: only what was really applied comes off
        for (const oldTargetId of prevMembers) {
          if (!nextMembers.has(oldTargetId)) remove(this.takeApplied(key, oldTargetId));
        }

        this.membership.set(key, nextMembers);
      }
    }

    // Auras that ended (source removed or hidden, effect expired) take their effects with them
    for (const key of Array.from(this.membership.keys())) {
      if (seenKeys.has(key)) continue;
      remove(this.takeApplied(key));
      this.membership.delete(key);
    }

    return {
      activeMemberships: new Map(this.membership),
      actions,
    };
  }
}
