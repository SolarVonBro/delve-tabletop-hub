import { DiceEngine, type RandomSource, type TokenAura } from '@delve/shared';
import type { DegreeOfSuccess, SaveType } from '../constants/index.js';
import type { Pf2eAuraDefinition, Pf2eAuraEffectEntry } from '../rules/elements/index.js';
import { calculateDegreeOfSuccess } from '../rules/modifiers/index.js';
import { computeTokenEdgeDistanceFt, type MapTokenGeometry } from './flankingAndCover.js';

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
    systemSlug: aura.slug,
  };
}

export class Pf2eAuraAutomationEngine {
  /** Key: `${sourceTokenId}:${auraSlug}` -> Set of targetTokenIds currently inside. */
  private readonly membership = new Map<string, Set<string>>();
  /** Key: `${sourceTokenId}:${auraSlug}:${effectSlug}:${targetTokenId}` -> expiry timestamp (worldTimeSeconds). */
  private readonly immunities = new Map<string, number>();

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

    for (const source of tokens) {
      for (const aura of source.auras) {
        const key = `${source.id}:${aura.slug}`;
        seenKeys.add(key);

        const prevMembers = this.membership.get(key) ?? new Set<string>();
        const nextMembers = new Set<string>();

        for (const target of tokens) {
          const isSelf = target.id === source.id;
          // Edge-to-edge distance <= radius - gridDistance?
          // Wait: in PF2e, an emanation of 15 ft covers squares up to 15 ft from the source's edge.
          // Adjacent square has edge-to-edge distance = 0 ft (5 ft away), 2 squares away = 5 ft edge distance (10 ft away),
          // 3 squares away = 10 ft edge distance (15 ft away). So inside radius R <=> edgeDist <= R - gridDistance!
          const edgeDist = isSelf
            ? 0
            : computeTokenEdgeDistanceFt(source, target, gridSize, gridDistance);
          const inRange = isSelf || edgeDist <= Math.max(0, aura.radius - gridDistance);
          if (!inRange) continue;

          if (
            !isSelf &&
            aura.wallsBlock &&
            options.hasLineOfEffect &&
            !options.hasLineOfEffect(source, target)
          ) {
            continue;
          }

          nextMembers.add(target.id);

          // Process ENTER transitions
          if (!prevMembers.has(target.id)) {
            for (const eff of aura.effects) {
              if (isSelf && !eff.includesSelf) continue;
              if (
                !isSelf &&
                !matchesAlliance(eff.affects, source.disposition, target.disposition)
              ) {
                continue;
              }
              if (!eff.events.includes('enter')) continue;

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
                  actions.push({
                    kind: 'apply',
                    sourceTokenId: source.id,
                    targetTokenId: target.id,
                    auraSlug: aura.slug,
                    effectSlug: outcome?.slug ?? eff.slug,
                    value: outcome?.value ?? eff.value,
                    saveRoll,
                  });
                } else {
                  const outcome = eff.save.onFailure;
                  actions.push({
                    kind: 'apply',
                    sourceTokenId: source.id,
                    targetTokenId: target.id,
                    auraSlug: aura.slug,
                    effectSlug: outcome?.slug ?? eff.slug,
                    value: outcome?.value ?? eff.value,
                    saveRoll,
                  });
                }
              } else {
                // Automatic aura effect (no save)
                actions.push({
                  kind: 'apply',
                  sourceTokenId: source.id,
                  targetTokenId: target.id,
                  auraSlug: aura.slug,
                  effectSlug: eff.slug,
                  value: eff.value,
                });
              }
            }
          }
        }

        // Process EXIT transitions
        for (const oldTargetId of prevMembers) {
          if (nextMembers.has(oldTargetId)) continue;
          const oldTarget = tokens.find((t) => t.id === oldTargetId);
          for (const eff of aura.effects) {
            if (!eff.removeOnExit) continue;
            if (oldTargetId === source.id && !eff.includesSelf) continue;
            if (
              oldTarget &&
              oldTargetId !== source.id &&
              !matchesAlliance(eff.affects, source.disposition, oldTarget.disposition)
            ) {
              continue;
            }
            actions.push({
              kind: 'remove',
              sourceTokenId: source.id,
              targetTokenId: oldTargetId,
              auraSlug: aura.slug,
              effectSlug: eff.slug,
            });
          }
        }

        this.membership.set(key, nextMembers);
      }
    }

    // Cleanup disappeared auras
    for (const [key, prevSet] of Array.from(this.membership.entries())) {
      if (!seenKeys.has(key)) {
        const [sourceId, auraSlug] = key.split(':');
        for (const tid of prevSet) {
          actions.push({
            kind: 'remove',
            sourceTokenId: sourceId ?? '',
            targetTokenId: tid,
            auraSlug: auraSlug ?? '',
            effectSlug: auraSlug ?? '',
          });
        }
        this.membership.delete(key);
      }
    }

    return {
      activeMemberships: new Map(this.membership),
      actions,
    };
  }
}
