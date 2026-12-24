/**
 * World settings (namespace `core`) that decide what players learn about tokens they do not own. The
 * host reads them from its Setting documents and strips the data before it leaves the machine; the
 * canvas uses the same settings to decide what to draw.
 */
export type TokenHealthPrivacy = 'numbers' | 'bar' | 'estimate' | 'none';
export type TokenConditionsPrivacy = 'all' | 'owner' | 'gm';

export interface TokenPrivacy {
  enemyHealthMode?: TokenHealthPrivacy;
  enemyConditionsVisibility?: TokenConditionsPrivacy;
  /** Friendly tokens of somebody else; the enemy value applies when it is not given. */
  allyHealthMode?: TokenHealthPrivacy;
  allyConditionsVisibility?: TokenConditionsPrivacy;
  /** Names players cannot see on the canvas are withheld from the combat tracker and the chat too. */
  namesFollowTokens?: boolean;
}

export const TOKEN_PRIVACY_NAMESPACE = 'core';

/** Setting of the game system (its namespace is the system id) that turns `namesFollowTokens` on. */
export const TOKEN_NAMES_SETTING_KEY = 'tokenSetsNameVisibility';

/** Setting keys that change what the host may send about tokens. */
export const TOKEN_PRIVACY_SETTING_KEYS: ReadonlySet<string> = new Set([
  'tokenAllyHealthMode',
  'tokenEnemyHealthMode',
  'tokenAllyConditionsVisibility',
  'tokenEnemyConditionsVisibility',
  'healthStatusData',
]);

function healthMode(raw: unknown, fallback: TokenHealthPrivacy): TokenHealthPrivacy {
  return raw === 'numbers' || raw === 'bar' || raw === 'estimate' || raw === 'none'
    ? raw
    : fallback;
}

function conditionsMode(raw: unknown): TokenConditionsPrivacy {
  return raw === 'owner' || raw === 'gm' ? raw : 'all';
}

/**
 * Reads the privacy rules from the stored settings. A setting nobody changed has no document yet: the
 * defaults here are the defaults of the settings screen.
 */
export function tokenPrivacyFromSettings(
  get: (key: string) => unknown,
  getSystem: (key: string) => unknown = () => undefined,
): Required<TokenPrivacy> {
  const status = get('healthStatusData');
  const statusEnabled = !(
    status !== null &&
    typeof status === 'object' &&
    (status as { enabled?: unknown }).enabled === false
  );
  // With the Health Status labels off, "estimate" shows nothing: nothing is sent either.
  const effective = (mode: TokenHealthPrivacy): TokenHealthPrivacy =>
    mode === 'estimate' && !statusEnabled ? 'none' : mode;
  return {
    allyHealthMode: effective(healthMode(get('tokenAllyHealthMode'), 'numbers')),
    enemyHealthMode: effective(healthMode(get('tokenEnemyHealthMode'), 'estimate')),
    allyConditionsVisibility: conditionsMode(get('tokenAllyConditionsVisibility')),
    enemyConditionsVisibility: conditionsMode(get('tokenEnemyConditionsVisibility')),
    namesFollowTokens: getSystem(TOKEN_NAMES_SETTING_KEY) === true,
  };
}
