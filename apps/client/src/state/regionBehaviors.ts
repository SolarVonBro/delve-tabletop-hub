import type {
  BilingualText,
  RegionBehaviorField,
  RegionBehaviorHandler,
  SceneFeatureField,
} from '@delve/sdk';
import {
  createDocument,
  type JournalEntryDocument,
  type MacroDocument,
  type RegionBehaviorDocument,
  type RegionBehaviorType,
  type SceneDocument,
} from '@delve/shared';

/** What the windows of the regions need from the game around them. */
export interface RegionTools {
  /** With the regions of all of them: a teleport leads to other scenes. */
  scenes(): readonly SceneDocument[];
  macros(): readonly MacroDocument[];
  journals(): readonly JournalEntryDocument[];
  /** An item named by a region: `Item.<id>` or `Compendium.<pack>.Item.<id>`. */
  item(reference: string): Promise<{ name: string; img: string | null } | null>;
  /** The reference of an item that was dropped here. */
  dropped(event: DragEvent): string | null;
  /** Behaviors of the game system and of modules. */
  handlers(): readonly RegionBehaviorHandler[];
  sceneFields(): { scope: string; fields: readonly SceneFeatureField[] } | null;
  /** Whether this person may let scripts run. */
  mayAllowScripts(): boolean;
  openRegion(id: string): void;
}

/** As the list offers them. */
export const BUILTIN_BEHAVIORS = [
  'teleport',
  'changeLevel',
  'elevation',
  'movementCost',
  'darkness',
  'suppressWeather',
  'pauseGame',
  'scrollingText',
  'notify',
  'applyEffect',
  'toggleBehavior',
  'executeMacro',
  'executeScript',
] as const satisfies readonly Exclude<RegionBehaviorType, 'custom'>[];
type Builtin = (typeof BUILTIN_BEHAVIORS)[number];

const ICONS: Record<Builtin, string> = {
  teleport: 'door-open',
  changeLevel: 'layers',
  elevation: 'arrow-up-down',
  movementCost: 'footprints',
  darkness: 'sun-moon',
  suppressWeather: 'wind',
  pauseGame: 'pause',
  scrollingText: 'scroll-text',
  notify: 'message-square',
  applyEffect: 'sparkles',
  toggleBehavior: 'zap',
  executeMacro: 'terminal',
  executeScript: 'code',
};

export const textOf = (text: string | BilingualText, locale: string): string =>
  typeof text === 'string' ? text : locale === 'en' ? text.en : text.ru;

const CUSTOM = 'custom:';
/** The kind of a behavior as the lists name it: those of a system are told apart by their handler. */
export const kindOf = (behavior: RegionBehaviorDocument): string =>
  behavior.type === 'custom' ? `${CUSTOM}${behavior.handlerId}` : behavior.type;

export interface BehaviorKind {
  readonly kind: string;
  readonly label: string;
  readonly icon: string;
}

export function behaviorKinds(
  handlers: readonly RegionBehaviorHandler[],
  t: (key: string) => string,
  locale: string,
): BehaviorKind[] {
  return [
    ...BUILTIN_BEHAVIORS.map((kind) => ({
      kind,
      label: t(`game.regions.types.${kind}`),
      icon: ICONS[kind],
    })),
    ...handlers.map(({ type, label, icon }) => ({
      kind: `${CUSTOM}${type}`,
      label: textOf(label, locale),
      icon: icon ?? 'shapes',
    })),
  ];
}

const handlerOf = (
  kind: string,
  handlers: readonly RegionBehaviorHandler[],
): RegionBehaviorHandler | undefined => handlers.find(({ type }) => `${CUSTOM}${type}` === kind);

/** A new behavior; a script of one who may allow scripts is theirs, so it may run. */
export function newBehavior(
  kind: string,
  handlers: readonly RegionBehaviorHandler[],
  mayAllowScripts: boolean,
): RegionBehaviorDocument {
  const handler = handlerOf(kind, handlers);
  if (handler) {
    const config = (handler.fields ?? []).reduce<Record<string, unknown>>(
      (all, field) => withValue(all, field.key, structuredClone(field.default)),
      {},
    );
    return createDocument('RegionBehavior', {
      type: 'custom',
      handlerId: handler.type,
      isPublic: handler.isPublic ?? false,
      config,
    });
  }
  return createDocument('RegionBehavior', {
    type: kind as Builtin,
    ...(kind === 'executeScript' ? { trusted: mayAllowScripts } : {}),
  } as Partial<RegionBehaviorDocument>);
}

/** The value under a key like `terrain.difficult`. */
export const valueAt = (values: Readonly<Record<string, unknown>>, field: RegionBehaviorField) =>
  field.key
    .split('.')
    .reduce<unknown>(
      (at, key) =>
        at && typeof at === 'object' ? (at as Record<string, unknown>)[key] : undefined,
      values,
    ) ?? field.default;

export function withValue(
  values: Readonly<Record<string, unknown>>,
  path: string,
  value: unknown,
): Record<string, unknown> {
  const [key = '', ...rest] = path.split('.');
  if (rest.length === 0) return { ...values, [key]: value };
  const inner = values[key];
  const before = inner && typeof inner === 'object' ? (inner as Record<string, unknown>) : {};
  return { ...values, [key]: withValue(before, rest.join('.'), value) };
}

/** `0–10`, with `∞` where there is no limit. */
export const heightRange = ({
  bottom,
  top,
}: {
  bottom: number | null;
  top: number | null;
}): string => `${bottom ?? '−∞'} – ${top ?? '∞'}`;
