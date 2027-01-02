import { shallowRef, type ShallowRef } from 'vue';
import {
  CORE_PERMISSIONS_SETTING,
  DEFAULT_WORLD_PERMISSIONS,
  OWNERSHIP_LEVELS,
  createDocument,
  hasWorldPermission,
  normalizeWorldPermissions,
  parsePrototypeTokenOverrides,
  settingDocumentId,
  type AclUser,
  type InitiativeTieBreaker,
  type OwnershipLevel,
  type PrototypeTokenOverrides,
  type RollMode,
  type SettingDocument,
  type StorageAdapter,
  type WorldPermissionKey,
  type WorldPermissionMatrix,
} from '@delve/shared';
import type {
  TokenConditionsVisibilityMode,
  TokenDisplayPolicy,
  TokenHealthDisplayMode,
  TokenNameVisibilityMode,
} from '@delve/engine';
import type { ExtensionRegistry, SettingChange, SettingDefinition } from '@delve/sdk';
import { COMBAT_RESOURCE, COMBAT_SOUNDS, COMBAT_TURN_MARKER } from './combatSettings';
import { healthStatusTiers, parseHealthStatus, type HealthStatusData } from './healthStatus';
import { HUD_SETTINGS } from './hudSettings';
import { NOW_PLAYING } from './playlistPlayer';
import { WORLD_CLOCK } from './worldClock';

/**
 * World and client settings (phase 20).
 *
 * Every setting lives in the plugin registry (`@delve/sdk`): the core registers its own under the
 * `core` namespace, systems and modules under their id. This service keeps the registry's values where
 * they belong:
 *
 * - **world** (and **user**) settings: `Setting` documents in the world's storage, kept by the GM. The
 *   host session holds the same documents, so every change reaches players in the snapshot or the next
 *   delta; the host's ACL filter sends a player only world settings and their own user settings, and
 *   players cannot write them.
 * - **client** settings: this computer's `localStorage`.
 */

export const CORE_NAMESPACE = 'core';

export type DefaultOwnershipChoice = 'none' | 'limited' | 'observer';
export type TieBreakerChoice = 'system' | InitiativeTieBreaker;

/** Core world settings shown on the World tab (the permission matrix has its own tab). */
export const CORE_WORLD_SETTINGS: readonly SettingDefinition<unknown>[] = [
  {
    key: CORE_PERMISSIONS_SETTING.key,
    name: 'settings.permissions.title',
    scope: 'world',
    type: 'object',
    default: DEFAULT_WORLD_PERMISSIONS,
    hidden: true,
  },
  {
    key: 'defaultOwnership',
    name: 'settings.world.defaultOwnership',
    hint: 'settings.world.defaultOwnershipHint',
    scope: 'world',
    type: 'select',
    default: 'none',
    choices: {
      none: 'settings.world.ownershipNone',
      limited: 'settings.world.ownershipLimited',
      observer: 'settings.world.ownershipObserver',
    },
  },
  {
    key: 'fogExplorationDefault',
    name: 'settings.world.fogExplorationDefault',
    hint: 'settings.world.fogExplorationDefaultHint',
    scope: 'world',
    type: 'boolean',
    default: true,
  },
  {
    key: 'tokenVisionDefault',
    name: 'settings.world.tokenVisionDefault',
    hint: 'settings.world.tokenVisionDefaultHint',
    scope: 'world',
    type: 'boolean',
    default: true,
  },
  {
    key: 'combatTieBreaker',
    name: 'settings.world.combatTieBreaker',
    hint: 'settings.world.combatTieBreakerHint',
    scope: 'world',
    type: 'select',
    default: 'system',
    choices: {
      system: 'settings.world.tieBreakerSystem',
      'npc-first': 'settings.world.tieBreakerNpcFirst',
      'pc-first': 'settings.world.tieBreakerPcFirst',
    },
    combat: true,
  },
  {
    key: 'combatSkipDefeated',
    name: 'settings.world.combatSkipDefeated',
    hint: 'settings.world.combatSkipDefeatedHint',
    scope: 'world',
    type: 'boolean',
    default: true,
    combat: true,
  },
  // Edited in the settings of the clock
  {
    key: WORLD_CLOCK,
    name: 'game.clock.settingsTitle',
    scope: 'world',
    type: 'object',
    default: null,
    hidden: true,
  },
  {
    key: NOW_PLAYING,
    name: 'docs.playlists.nowPlaying',
    scope: 'world',
    type: 'object',
    default: null,
    hidden: true,
  },
  // Edited in the settings of the combat tracker
  ...[
    { key: COMBAT_RESOURCE, name: 'docs.combat.tracker.resource', type: 'string', default: '' },
    { key: COMBAT_TURN_MARKER, name: 'docs.combat.tracker.marker', type: 'object', default: null },
    { key: COMBAT_SOUNDS, name: 'docs.combat.tracker.sounds', type: 'object', default: null },
  ].map((setting) => ({ ...setting, scope: 'world', hidden: true }) as SettingDefinition<unknown>),
  {
    key: 'playerRollMode',
    name: 'settings.world.playerRollMode',
    hint: 'settings.world.playerRollModeHint',
    scope: 'world',
    type: 'select',
    default: 'public',
    choices: {
      public: 'settings.world.rollPublic',
      gmroll: 'settings.world.rollGm',
      blindroll: 'settings.world.rollBlind',
      selfroll: 'settings.world.rollSelf',
    },
  },
  {
    key: 'chatBubbles',
    name: 'settings.world.chatBubbles',
    hint: 'settings.world.chatBubblesHint',
    scope: 'client',
    type: 'boolean',
    default: true,
  },
  {
    key: 'chatBubblesPan',
    name: 'settings.world.chatBubblesPan',
    hint: 'settings.world.chatBubblesPanHint',
    scope: 'client',
    type: 'boolean',
    default: true,
  },
  {
    key: 'tokenAllyNameMode',
    name: 'settings.world.tokenAllyNameMode',
    hint: 'settings.world.tokenAllyNameModeHint',
    scope: 'world',
    type: 'select',
    default: 'always',
    choices: {
      always: 'settings.world.tokVisAlways',
      hover: 'settings.world.tokVisHover',
      owner: 'settings.world.tokVisOwner',
      none: 'settings.world.tokVisNone',
    },
  },
  {
    key: 'tokenEnemyNameMode',
    name: 'settings.world.tokenEnemyNameMode',
    hint: 'settings.world.tokenEnemyNameModeHint',
    scope: 'world',
    type: 'select',
    default: 'hover',
    choices: {
      always: 'settings.world.tokVisAlways',
      hover: 'settings.world.tokVisHover',
      owner: 'settings.world.tokVisOwner',
      none: 'settings.world.tokVisNone',
    },
  },
  {
    key: 'tokenAllyHealthMode',
    name: 'settings.world.tokenAllyHealthMode',
    hint: 'settings.world.tokenAllyHealthModeHint',
    scope: 'world',
    type: 'select',
    default: 'numbers',
    choices: {
      numbers: 'settings.world.tokHpNumbers',
      bar: 'settings.world.tokHpBar',
      estimate: 'settings.world.tokHpEstimate',
      none: 'settings.world.tokVisNone',
    },
  },
  {
    key: 'tokenEnemyHealthMode',
    name: 'settings.world.tokenEnemyHealthMode',
    hint: 'settings.world.tokenEnemyHealthModeHint',
    scope: 'world',
    type: 'select',
    default: 'estimate',
    choices: {
      numbers: 'settings.world.tokHpNumbers',
      bar: 'settings.world.tokHpBar',
      estimate: 'settings.world.tokHpEstimate',
      none: 'settings.world.tokVisNone',
    },
  },
  {
    key: 'tokenAllyConditionsVisibility',
    name: 'settings.world.tokenAllyConditionsVisibility',
    hint: 'settings.world.tokenAllyConditionsVisibilityHint',
    scope: 'world',
    type: 'select',
    default: 'all',
    choices: {
      all: 'settings.world.tokCondAll',
      owner: 'settings.world.tokCondOwner',
      gm: 'settings.world.tokCondGm',
    },
  },
  {
    key: 'tokenEnemyConditionsVisibility',
    name: 'settings.world.tokenEnemyConditionsVisibility',
    hint: 'settings.world.tokenEnemyConditionsVisibilityHint',
    scope: 'world',
    type: 'select',
    default: 'all',
    choices: {
      all: 'settings.world.tokCondAll',
      owner: 'settings.world.tokCondOwner',
      gm: 'settings.world.tokCondGm',
    },
  },
  {
    key: 'tokenDisplayGlobalOverride',
    name: 'settings.world.tokenDisplayGlobalOverride',
    hint: 'settings.world.tokenDisplayGlobalOverrideHint',
    scope: 'world',
    type: 'boolean',
    default: false,
  },
  {
    // Edited in the Health Statuses window, `null` = localized defaults.
    key: 'healthStatusData',
    name: 'game.healthStatus.title',
    scope: 'world',
    type: 'object',
    default: null,
    hidden: true,
  },
  {
    // Edited in the Default Prototype Tokens window, `null` = nothing is overridden.
    key: 'prototypeTokenOverrides',
    name: 'game.protoOverrides.title',
    scope: 'world',
    type: 'object',
    default: null,
    hidden: true,
  },
];

const CLIENT_STORAGE_KEY = 'delve.settings.client.v1';

export interface WorldSettingsServiceOptions {
  registry: ExtensionRegistry;
  storage: StorageAdapter;
  worldId: string;
  /** Game masters change world settings; for players they are read-only copies from the host. */
  canEditWorld: () => boolean;
  /** Sends a changed world setting into the running host session (no-op without one). */
  publish?: (doc: SettingDocument) => void;
  clientStorage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

export class WorldSettingsService {
  /** Bumped on every change: read it in computed values to re-render settings. */
  readonly revision: ShallowRef<number> = shallowRef(0);
  private readonly registry: ExtensionRegistry;
  private readonly clientStorage: Pick<Storage, 'getItem' | 'setItem'> | null;
  private readonly cleanups: Array<() => void> = [];
  private applying = 0;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly options: WorldSettingsServiceOptions) {
    this.registry = options.registry;
    this.clientStorage =
      options.clientStorage === undefined ? safeLocalStorage() : options.clientStorage;
    for (const def of [...CORE_WORLD_SETTINGS, ...HUD_SETTINGS]) {
      this.cleanups.push(this.registry.registerSetting(CORE_NAMESPACE, def));
    }
    this.cleanups.push(this.registry.onSettingChange((change) => this.onChange(change)));
  }

  /**
   * Restores settings: world settings from the world's storage (`world: false` for a player, who gets
   * them from the host instead) and client settings from this computer.
   */
  async load(options: { world?: boolean } = {}): Promise<void> {
    this.registry.resetSettingValues(['world', 'user', 'client']);
    if (options.world !== false) {
      const docs = await this.options.storage.listDocuments(this.options.worldId, 'Setting');
      this.applyDocuments(docs.filter((d) => d.scope !== 'client'));
    }
    const client = this.readClientValues();
    this.silently(() => {
      for (const [fullKey, value] of Object.entries(client)) {
        const dot = fullKey.indexOf('.');
        if (dot <= 0) continue;
        this.registry.setSetting(fullKey.slice(0, dot), fullKey.slice(dot + 1), value);
      }
    });
    this.bump();
  }

  /** Player side: settings the host sent (already filtered for this user). */
  applyRemote(docs: readonly SettingDocument[]): void {
    this.applyDocuments(docs.filter((d) => d.scope === 'world' || d.scope === 'user'));
    this.bump();
  }

  /** World settings as documents, to seed a host session. */
  worldDocuments(): SettingDocument[] {
    return this.registry
      .listSettings()
      .filter((s) => s.scope === 'world')
      .map((s) => this.toDocument(s.pluginId, s.key, 'world', s.value));
  }

  /** Waits for pending writes (tests, saving before leaving the world). */
  flush(): Promise<void> {
    return this.writeChain;
  }

  // --- Typed accessors for core settings -----------------------------------------------------------

  get<T>(key: string): T {
    return this.registry.getSetting<T>(CORE_NAMESPACE, key);
  }

  set(key: string, value: unknown): void {
    this.registry.setSetting(CORE_NAMESPACE, key, value);
  }

  permissions(): WorldPermissionMatrix {
    return normalizeWorldPermissions(this.get<unknown>(CORE_PERMISSIONS_SETTING.key));
  }

  hasPermission(user: AclUser, key: WorldPermissionKey): boolean {
    return hasWorldPermission(user, key, this.permissions());
  }

  defaultOwnershipLevel(): Exclude<OwnershipLevel, typeof OWNERSHIP_LEVELS.INHERIT> {
    const choice = this.get<DefaultOwnershipChoice>('defaultOwnership');
    if (choice === 'observer') return OWNERSHIP_LEVELS.OBSERVER;
    if (choice === 'limited') return OWNERSHIP_LEVELS.LIMITED;
    return OWNERSHIP_LEVELS.NONE;
  }

  playerRollMode(): RollMode {
    const mode = this.get<string>('playerRollMode');
    return mode === 'gmroll' || mode === 'blindroll' || mode === 'selfroll' ? mode : 'public';
  }

  healthStatus(locale: 'ru' | 'en'): HealthStatusData {
    return parseHealthStatus(this.get('healthStatusData'), locale);
  }

  prototypeTokenOverrides(): PrototypeTokenOverrides {
    return parsePrototypeTokenOverrides(this.get('prototypeTokenOverrides'));
  }

  tokenDisplayPolicy(locale: 'ru' | 'en'): TokenDisplayPolicy {
    const health = this.healthStatus(locale);
    // With Health Status switched off there is no label to show instead of the numbers.
    const estimate = (mode: TokenHealthDisplayMode): TokenHealthDisplayMode =>
      mode === 'estimate' && !health.enabled ? 'none' : mode;
    const pickName = (v: unknown, fb: TokenNameVisibilityMode): TokenNameVisibilityMode =>
      v === 'always' || v === 'hover' || v === 'owner' || v === 'none' ? v : fb;
    const pickHp = (v: unknown, fb: TokenHealthDisplayMode): TokenHealthDisplayMode =>
      v === 'numbers' || v === 'bar' || v === 'estimate' || v === 'none' ? v : fb;
    const pickCond = (
      v: unknown,
      fb: TokenConditionsVisibilityMode,
    ): TokenConditionsVisibilityMode => (v === 'all' || v === 'owner' || v === 'gm' ? v : fb);
    return {
      allyName: pickName(this.get('tokenAllyNameMode'), 'always'),
      enemyName: pickName(this.get('tokenEnemyNameMode'), 'hover'),
      allyHealth: estimate(pickHp(this.get('tokenAllyHealthMode'), 'numbers')),
      enemyHealth: estimate(pickHp(this.get('tokenEnemyHealthMode'), 'estimate')),
      healthStatuses: healthStatusTiers(health),
      allyConditions: pickCond(this.get('tokenAllyConditionsVisibility'), 'all'),
      enemyConditions: pickCond(this.get('tokenEnemyConditionsVisibility'), 'all'),
      globalOverride: Boolean(this.get('tokenDisplayGlobalOverride')),
      locale,
    };
  }

  dispose(): void {
    for (const fn of this.cleanups.splice(0)) fn();
  }

  // --- Internals ----------------------------------------------------------------------------------

  private onChange(change: SettingChange): void {
    this.bump();
    if (this.applying > 0) return;
    if (change.scope === 'client') {
      const values = this.readClientValues();
      values[`${change.pluginId}.${change.key}`] = change.value;
      try {
        this.clientStorage?.setItem(CLIENT_STORAGE_KEY, JSON.stringify(values));
      } catch {
        // Quota or private mode: the value still applies for this session.
      }
      return;
    }
    if (!this.options.canEditWorld()) return;
    const doc = this.toDocument(change.pluginId, change.key, change.scope, change.value);
    this.writeChain = this.writeChain
      .then(() => this.options.storage.putDocument(this.options.worldId, 'Setting', doc))
      .then(() => undefined)
      .catch((err: unknown) => console.warn('Delve: saving a world setting failed', err));
    this.options.publish?.(doc);
  }

  private applyDocuments(docs: readonly SettingDocument[]): void {
    this.silently(() => {
      for (const doc of docs) this.registry.setSetting(doc.namespace, doc.key, doc.value);
    });
  }

  private silently(fn: () => void): void {
    this.applying += 1;
    try {
      fn();
    } finally {
      this.applying -= 1;
    }
  }

  private toDocument(
    namespace: string,
    key: string,
    scope: SettingDefinition['scope'],
    value: unknown,
  ): SettingDocument {
    return createDocument('Setting', {
      id: settingDocumentId(namespace, key),
      namespace,
      key,
      scope: scope === 'client' ? 'world' : scope,
      value: cloneValue(value),
    });
  }

  private readClientValues(): Record<string, unknown> {
    try {
      const raw = this.clientStorage?.getItem(CLIENT_STORAGE_KEY);
      const data = raw ? (JSON.parse(raw) as unknown) : null;
      return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  private bump(): void {
    this.revision.value += 1;
  }
}

function cloneValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  try {
    return structuredClone(value);
  } catch {
    return JSON.parse(JSON.stringify(value)) as unknown;
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}
