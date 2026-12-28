import type { ItemDocument } from '@delve/shared';
import type { DelveDragPayload } from './dragDrop';
import {
  resolveCompendiumWorldKey,
  type CompendiumLinkController,
  type CompendiumLinkDeps,
} from './compendiumLinks';

/**
 * Drop-side handling of `@UUID[...]` compendium links. The full UUID is resolved once when the
 * drop is handled; the result is the same internal `CompendiumEntry` payload that the compendium
 * browser already produces. Target context is captured before any await and re-checked afterwards.
 */

export interface CompendiumResolvedEntry {
  readonly entryId: string;
  readonly documentType: 'Item' | 'Actor';
}

export interface CompendiumUuidDropSource {
  readonly uuid: string;
  readonly name: string;
  readonly conditionValue: number | null;
}

export function sourceOfCompendiumUuidDrag(payload: DelveDragPayload): CompendiumUuidDropSource {
  const conditionValue =
    typeof payload.conditionValue === 'number' &&
    Number.isFinite(payload.conditionValue) &&
    payload.conditionValue > 0
      ? Math.trunc(payload.conditionValue)
      : null;
  return {
    uuid: typeof payload.uuid === 'string' ? payload.uuid : '',
    name: typeof payload.name === 'string' ? payload.name : '',
    conditionValue,
  };
}

/** The payload that existing drop handlers already understand: a resolved compendium entry. */
export function buildResolvedCompendiumDragPayload(
  resolved: CompendiumResolvedEntry,
  source: CompendiumUuidDropSource,
): DelveDragPayload {
  return {
    kind: 'CompendiumEntry',
    id: resolved.entryId,
    name: source.name || resolved.entryId,
    documentType: resolved.documentType,
    fromCompendium: true,
    ...(source.conditionValue !== null ? { conditionValue: source.conditionValue } : {}),
  };
}

/**
 * Applies the numeric value of an existing condition link label (`Frightened 2`) to the resolved
 * condition document. The condition slug still comes from the resolved document, never the label.
 */
export function withCompendiumConditionValue(
  item: ItemDocument,
  conditionValue: number | null | undefined,
): ItemDocument {
  if (
    item.type !== 'condition' ||
    typeof conditionValue !== 'number' ||
    !Number.isFinite(conditionValue) ||
    conditionValue <= 0
  ) {
    return item;
  }
  return {
    ...item,
    system: {
      ...(item.system as Record<string, unknown>),
      value: { isValued: true, value: Math.trunc(conditionValue) },
    },
  };
}

/** Snapshot of a drop target: world, scene, concrete target, existence and rights. */
export interface CompendiumDropTargetSnapshot {
  readonly worldKey: string;
  readonly sceneId?: string | null;
  readonly targetId: string;
  readonly open: boolean;
  readonly exists: boolean;
  readonly canEdit: boolean;
}

/**
 * A drop may only continue when the sheet/scene/target and the viewer's rights are unchanged.
 * A new selection or another actor can never become the target of the pending operation.
 */
export function sameCompendiumDropTarget(
  initial: CompendiumDropTargetSnapshot,
  current: CompendiumDropTargetSnapshot,
): boolean {
  return (
    initial.open &&
    current.open &&
    initial.exists &&
    current.exists &&
    current.canEdit &&
    initial.worldKey === current.worldKey &&
    (initial.sceneId ?? null) === (current.sceneId ?? null) &&
    initial.targetId === current.targetId
  );
}

export interface CompendiumUuidDropOptions<Target> {
  readonly payload: DelveDragPayload;
  readonly target: Target;
  readonly accepts?: (entry: CompendiumResolvedEntry, target: Target) => boolean;
  readonly validate: (target: Target, entry: CompendiumResolvedEntry) => boolean;
  readonly apply: (
    entry: CompendiumResolvedEntry,
    source: CompendiumUuidDropSource,
    target: Target,
  ) => void | Promise<void>;
  readonly onUnsupportedTarget?: () => void;
}

export type CompendiumUuidDropResult = 'not-uuid' | 'applied' | 'cancelled' | 'failed';

export async function runCompendiumUuidDrop<Target>(
  controller: CompendiumLinkController,
  deps: CompendiumLinkDeps,
  options: CompendiumUuidDropOptions<Target>,
): Promise<CompendiumUuidDropResult> {
  if (options.payload.kind !== 'CompendiumUuid') return 'not-uuid';
  const source = sourceOfCompendiumUuidDrag(options.payload);
  const worldKey = resolveCompendiumWorldKey(deps.worldKey);
  const resolution = await controller.resolveForDrop(source.uuid, source.name, deps);
  if (resolution.status === 'cancelled') return 'cancelled';
  if (resolution.status !== 'ok') return 'failed';
  if (controller.isDisposed || resolveCompendiumWorldKey(deps.worldKey) !== worldKey) {
    return 'cancelled';
  }
  const entry: CompendiumResolvedEntry = {
    entryId: resolution.entryId,
    documentType: resolution.documentType,
  };
  if (options.accepts && !options.accepts(entry, options.target)) {
    try {
      options.onUnsupportedTarget?.();
    } catch {
      // A failed notice must not apply the drop or leave a rejected promise behind.
    }
    return 'failed';
  }
  if (!options.validate(options.target, entry)) return 'cancelled';
  try {
    await options.apply(entry, source, options.target);
    return 'applied';
  } catch {
    return 'failed';
  }
}

/** Captures the independent world point of a canvas drop before any asynchronous choice. */
export function captureCanvasDropPoint(
  engine: {
    readonly camera: {
      screenToWorld(x: number, y: number): { readonly x: number; readonly y: number };
    };
  },
  localX: number,
  localY: number,
): { readonly x: number; readonly y: number } {
  const point = engine.camera.screenToWorld(localX, localY);
  return { x: point.x, y: point.y };
}

export interface CompendiumUuidItemDropOptions {
  readonly payload: DelveDragPayload;
  /** Rechecked before and after waiting for the entry document. */
  readonly validate: () => boolean;
  readonly instantiate: (entryId: string) => Promise<ItemDocument | null>;
  readonly onUnsupportedTarget?: () => void;
}

/** Keeps the exact UUID that was dragged in the created item's source id. */
export function withCompendiumSourceUuid(item: ItemDocument, uuid: string): ItemDocument {
  const raw = uuid.trim();
  if (!raw) return item;
  const flags = (item.flags ?? {}) as Record<string, unknown>;
  const core = (flags.core ?? {}) as Record<string, unknown>;
  return {
    ...item,
    flags: { ...flags, core: { ...core, sourceId: raw } },
  } as ItemDocument;
}

/**
 * Resolves a `CompendiumUuid` drag into a transient ItemDocument for item sheets. The document is
 * never imported into the world; the target guard must still hold after the entry is instantiated.
 */
export async function resolveCompendiumUuidItemDrop(
  controller: CompendiumLinkController,
  deps: CompendiumLinkDeps,
  options: CompendiumUuidItemDropOptions,
): Promise<ItemDocument | null> {
  let resolved: ItemDocument | null = null;
  const result = await runCompendiumUuidDrop(controller, deps, {
    payload: options.payload,
    target: null,
    accepts: (entry) => entry.documentType === 'Item',
    validate: () => options.validate(),
    apply: async (entry, source) => {
      if (!options.validate()) return;
      const item = await options.instantiate(entry.entryId);
      if (!item || !options.validate()) return;
      resolved = withCompendiumConditionValue(
        withCompendiumSourceUuid(item, source.uuid),
        source.conditionValue,
      );
    },
    onUnsupportedTarget: options.onUnsupportedTarget,
  });
  return result === 'applied' ? resolved : null;
}
