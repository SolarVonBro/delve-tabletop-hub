import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORLD_PERMISSIONS,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  isTokenPlayerOwned,
  settingDocumentId,
  shownIconsOf,
  withShownIcons,
  type ActorViewFilter,
  type TokenDocument,
  type WorldPermissionMatrix,
} from '@delve/shared';
import { createMemoryTransportPair } from '../transport/index.js';
import { ClientStateEngine } from './clientEngine.js';
import { HostStateEngine } from './hostEngine.js';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const HP = { system: { attributes: { hp: { value: 7, max: 28, temp: 3 }, ac: { value: 19 } } } };
const VARIANTS = [
  { id: 'variant_man', name: 'Man', src: 'man.webp' },
  { id: 'variant_wolf', name: 'Wolf', src: 'wolf.webp', width: 2, height: 2 },
];

function setSetting(host: HostStateEngine, key: string, value: unknown, namespace = 'core'): void {
  host.upsertDocument(
    'Setting',
    createDocument('Setting', {
      id: settingDocumentId(namespace, key),
      namespace,
      key,
      scope: 'world',
      value,
    }),
  );
}

function permit(host: HostStateEngine, extra: Partial<WorldPermissionMatrix>): void {
  setSetting(host, 'permissions', { ...DEFAULT_WORLD_PERMISSIONS, ...extra });
}

async function setup(actorView?: ActorViewFilter) {
  const hero = createDocument('Actor', {
    name: 'Hero',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    prototypeToken: { name: 'Hero', disposition: 'friendly', texture: { src: 'hero.webp' } },
  });
  const goblin = createDocument('Actor', {
    name: 'Goblin',
    type: 'npc',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
  });
  const mine = createDocument('Token', {
    name: 'Hero',
    actorId: hero.id,
    disposition: 'friendly',
    variants: VARIANTS,
    delta: { gmNotes: 'cursed', system: { attributes: { hp: { value: 9, max: 9 } } } },
    auras: [
      {
        id: 'aura_gm_only',
        name: 'Curse',
        visibility: 'gm',
        look: { border: null, texture: { src: 'curse.webp' } },
      },
    ],
    flags: { gm: { plan: 'dies first' } },
  });
  const foe = createDocument('Token', {
    name: 'Goblin',
    actorId: goblin.id,
    disposition: 'hostile',
    variants: VARIANTS,
    statusEffects: ['frightened:2'],
    overlayEffect: 'paralyzed',
    delta: HP,
  });
  const mimic = createDocument('Token', {
    name: 'Mimic',
    actorId: goblin.id,
    disposition: 'secret',
    variants: VARIANTS,
    bar2: { attribute: 'attributes.focus' },
    flags: { pf2e: { kind: 'monster' } },
    delta: HP,
  });
  const scene = createDocument('Scene', { name: 'Cave', active: true, tokens: [mine, foe, mimic] });
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'World', system: 'pf2e', activeSceneId: scene.id }),
    gmUser: createDocument('User', { name: 'GM', role: USER_ROLES.GM }),
    batchWindowMs: 0,
    ...(actorView ? { actorView } : {}),
  });
  for (const actor of [hero, goblin]) host.upsertDocument('Actor', actor, { broadcast: false });
  host.upsertDocument('Scene', scene, { broadcast: false });

  const pair = createMemoryTransportPair('player');
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({ auth: { displayName: 'Ann', authMethod: 'guest' } });
  await client.connect(pair.clientLink);
  await tick();

  const seen = (id: string) =>
    client.getDocument('Scene', scene.id)!.tokens.find((t) => t.id === id)!;
  const stored = (id: string) =>
    host.getDocument('Scene', scene.id)!.tokens.find((t) => t.id === id)!;
  const update = (id: string, patch: Partial<TokenDocument> | Record<string, unknown>) =>
    client.updateTokenOptimistic(scene.id, id, patch as Record<string, unknown>);
  return { host, client, scene, hero, goblin, mine, foe, mimic, seen, stored, update };
}

describe('what a player learns about tokens of others', () => {
  it('follows the privacy settings of the world, and changes with them', async () => {
    const { host, seen, foe } = await setup();
    const hp = () => (seen(foe.id).delta as typeof HP).system?.attributes.hp;
    // Defaults: health as an estimate, conditions for everyone; never AC, exact HP or other forms.
    expect(seen(foe.id).delta).toEqual({
      system: { attributes: { hp: { value: 25, max: 100, temp: 0 } } },
    });
    expect(seen(foe.id).statusEffects).toEqual(['frightened:2']);
    expect(seen(foe.id)).toMatchObject({ variants: [], activeVariantId: null });

    setSetting(host, 'tokenEnemyConditionsVisibility', 'gm');
    expect(seen(foe.id)).toMatchObject({ statusEffects: [], overlayEffect: null });
    setSetting(host, 'tokenEnemyHealthMode', 'numbers');
    expect(hp()).toEqual({ value: 7, max: 28, temp: 3 });
    setSetting(host, 'tokenEnemyHealthMode', 'estimate');
    expect(hp()).toEqual({ value: 25, max: 100, temp: 0 });
    setSetting(host, 'healthStatusData', { enabled: false });
    expect(seen(foe.id).delta).toEqual({});

    setSetting(host, 'tokenEnemyConditionsVisibility', 'all');
    expect(seen(foe.id)).toMatchObject({
      statusEffects: ['frightened:2'],
      overlayEffect: 'paralyzed',
    });
  });

  it('takes the conditions off the sheet of a creature when the world hides them', async () => {
    const { host, client, goblin } = await setup((_actor, _access, options) => ({
      system: options?.hidesConditions ? {} : { conditions: { frightened: 1 } },
      items: [],
    }));
    host.upsertDocument('Actor', {
      ...goblin,
      ownership: { default: OWNERSHIP_LEVELS.LIMITED, users: {} },
    });
    const sheet = () => client.getDocument('Actor', goblin.id)!.system;
    expect(sheet()).toEqual({ conditions: { frightened: 1 } });
    setSetting(host, 'tokenEnemyConditionsVisibility', 'gm');
    expect(sheet()).toEqual({});

    // The same for a player who was away while the rule changed
    const back = createMemoryTransportPair('again');
    host.detachPeer('player');
    setSetting(host, 'tokenEnemyConditionsVisibility', 'all');
    expect(sheet()).toEqual({});
    host.attachPeer(back.hostLink);
    await client.connect(back.clientLink);
    await tick();
    expect(client.didResumeLastReconnect()).toBe(true);
    expect(sheet()).toEqual({ conditions: { frightened: 1 } });
  });

  it('shows a creature anew when a setting of the game system changes how it is seen', async () => {
    const { host, client, goblin } = await setup((_actor, _access, options) => ({
      system: options?.systemSetting?.('encumbrance') === true ? { encumbered: true } : {},
      items: [],
    }));
    host.upsertDocument('Actor', {
      ...goblin,
      ownership: { default: OWNERSHIP_LEVELS.LIMITED, users: {} },
    });
    const sheet = () => client.getDocument('Actor', goblin.id)!.system;
    const encumbrance = (value: boolean) => setSetting(host, 'encumbrance', value, 'pf2e');
    expect(sheet()).toEqual({});
    encumbrance(true);
    expect(sheet()).toEqual({ encumbered: true });

    const back = createMemoryTransportPair('again');
    host.detachPeer('player');
    encumbrance(false);
    host.attachPeer(back.hostLink);
    await client.connect(back.clientLink);
    await tick();
    expect(client.didResumeLastReconnect()).toBe(true);
    expect(sheet()).toEqual({});
  });

  it('takes the icons of a token away together with the conditions', async () => {
    const { host, scene, seen, foe } = await setup();
    const icon = { slug: 'encumbered', img: 'encumbered.webp', label: 'Encumbered' };
    host.patchTokensAsHost(scene.id, [
      { id: foe.id, patch: { flags: withShownIcons(foe.flags, [icon]) } },
    ]);
    expect(shownIconsOf(seen(foe.id))).toEqual([icon]);
    setSetting(host, 'tokenEnemyConditionsVisibility', 'gm');
    expect(shownIconsOf(seen(foe.id))).toEqual([]);
    setSetting(host, 'tokenEnemyConditionsVisibility', 'all');
    expect(shownIconsOf(seen(foe.id))).toEqual([icon]);
  });

  it('shows that an enemy with private conditions is dead', async () => {
    const { host, scene, seen, foe } = await setup();
    setSetting(host, 'tokenEnemyConditionsVisibility', 'owner');
    host.patchTokensAsHost(scene.id, [{ id: foe.id, patch: { overlayEffect: 'dead' } }]);
    expect(seen(foe.id).overlayEffect).toBe('dead');
  });

  it('a secret token cannot be told from a plain one without an actor', async () => {
    const { seen, mimic, client } = await setup();
    const token = seen(mimic.id);
    const plain = createDocument(
      'Token',
      { name: '', displayName: 'none', displayBars: 'none' },
      { id: mimic.id },
    );
    expect(token).toEqual(plain);
    expect(JSON.stringify(client.getDocument('Scene', client.peekActiveScene()!.id))).not.toContain(
      'secret',
    );
  });

  it('reveals the token when the GM gives the actor away, and hides it again', async () => {
    const { host, goblin, foe, seen } = await setup();
    host.upsertDocument('Actor', {
      ...goblin,
      ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    });
    expect(seen(foe.id).variants).toHaveLength(2);
    expect(seen(foe.id).delta).toEqual(HP);
    host.upsertDocument('Actor', goblin);
    expect(seen(foe.id).variants).toEqual([]);
    expect(seen(foe.id).delta).not.toEqual(HP);
  });

  it('a player who was offline while the rules changed gets the tokens by the new ones', async () => {
    const { host, client, foe, seen } = await setup();
    const lost = createMemoryTransportPair('again');
    // The old link goes away; the settings change before the player is back.
    host.detachPeer('player');
    setSetting(host, 'tokenEnemyConditionsVisibility', 'gm');
    expect(seen(foe.id).statusEffects).toEqual(['frightened:2']);
    host.attachPeer(lost.hostLink);
    await client.connect(lost.clientLink);
    await tick();
    expect(client.didResumeLastReconnect()).toBe(true);
    expect(seen(foe.id).statusEffects).toEqual([]);
  });
});

describe('names players cannot see above the token', () => {
  const HIDE = 'tokenSetsNameVisibility';

  async function battle() {
    const ctx = await setup();
    const { host, client, scene, hero, goblin, mine, foe } = ctx;
    const setNames = (value: boolean) =>
      host.upsertDocument(
        'Setting',
        createDocument('Setting', {
          id: settingDocumentId('pf2e', HIDE),
          namespace: 'pf2e',
          key: HIDE,
          scope: 'world',
          value,
        }),
      );
    const show = (displayName: TokenDocument['displayName']) => {
      const doc = host.getDocument('Scene', scene.id)!;
      host.upsertDocument('Scene', {
        ...doc,
        tokens: doc.tokens.map((t) => (t.id === foe.id ? { ...t, displayName } : t)),
      });
    };
    show('owner');
    const combat = createDocument('Combat', {
      sceneId: scene.id,
      combatants: [
        { id: 'c_hero', name: 'Hero', tokenId: mine.id, actorId: hero.id },
        { id: 'c_goblin', name: 'Goblin', tokenId: foe.id, actorId: goblin.id },
      ],
    });
    host.upsertDocument('Combat', combat);
    const gm = host.listDocuments('User').find((u) => u.role === USER_ROLES.GM)!;
    const report = createDocument('ChatMessage', {
      author: gm.id,
      content: 'Goblin takes 5 damage.',
      speaker: { alias: 'Goblin', token: foe.id, actor: goblin.id },
      rolls: [
        {
          targetName: 'Goblin',
          targetTokenId: foe.id,
          damageOptions: ['self:trait:fiend'],
          damageReport: {
            tokenId: foe.id,
            actorId: goblin.id,
            name: 'Goblin',
            text: '{actor} takes 5 damage.',
            details: ['Weakness: fire +5'],
          },
          damageUndo: { hp: 5 },
        },
      ],
    });
    host.upsertDocument('ChatMessage', report);
    const names = () => client.getDocument('Combat', combat.id)!.combatants.map((c) => c.name);
    const message = () => client.getDocument('ChatMessage', report.id)!;
    return { ...ctx, setNames, show, names, message };
  }

  it('stay out of the scene, the tracker and the chat while the setting is on', async () => {
    const { seen, foe, mine, names, message, setNames, show, stored } = await battle();
    expect(names()).toEqual(['Hero', 'Goblin']);
    expect(message().speaker.alias).toBe('Goblin');

    setNames(true);
    expect([seen(foe.id).name, seen(mine.id).name]).toEqual(['', 'Hero']);
    expect(names()).toEqual(['Hero', '']);
    expect(message().speaker.alias).toBe('GM');
    expect(message().content).toBe('');
    expect(message().rolls[0]).toMatchObject({
      damageReport: { name: '', text: '{actor} takes 5 damage.' },
    });
    expect(JSON.stringify(message())).not.toContain('Goblin');
    expect(stored(foe.id).name).toBe('Goblin');

    show('hover');
    expect(seen(foe.id).name).toBe('Goblin');
    expect(names()).toEqual(['Hero', 'Goblin']);
    expect(message().content).toContain('Goblin takes');

    show('none');
    expect(names()).toEqual(['Hero', '']);
    setNames(false);
    expect(names()).toEqual(['Hero', 'Goblin']);
  });

  it('a damage report tells neither weaknesses of others nor how to take it back', async () => {
    const { message, host, goblin } = await battle();
    const card = () => message().rolls[0] as Record<string, unknown>;
    expect(card()['damageReport']).not.toHaveProperty('details');
    for (const key of ['damageUndo', 'damageOptions', 'mayUndo'])
      expect(card()).not.toHaveProperty(key);

    // Whoever runs the creature may undo it, but the host keeps the data
    host.upsertDocument('Actor', {
      ...goblin,
      ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    });
    const stored = host.getDocument('ChatMessage', message().id)!;
    host.upsertDocument('ChatMessage', {
      ...stored,
      rolls: [
        {
          ...(stored.rolls[0] as Record<string, unknown>),
          damageReport: {
            ...(stored.rolls[0] as { damageReport: object }).damageReport,
            detailsForAll: true,
          },
        },
      ],
      updatedAt: stored.updatedAt + 1,
    });
    expect(card()).toMatchObject({
      mayUndo: true,
      damageReport: { details: ['Weakness: fire +5'] },
    });
    expect(card()).not.toHaveProperty('damageUndo');
  });

  it('a player who was away gets the tracker and the chat by the new rules', async () => {
    const { client, host, names, message, setNames } = await battle();
    const again = createMemoryTransportPair('again');
    host.detachPeer('player');
    setNames(true);
    expect(names()).toEqual(['Hero', 'Goblin']);
    host.attachPeer(again.hostLink);
    await client.connect(again.clientLink);
    await tick();
    expect(client.didResumeLastReconnect()).toBe(true);
    expect(names()).toEqual(['Hero', '']);
    expect(message().content).not.toContain('Goblin');
  });
});

describe('token.update', () => {
  it('lets the owner change the state of play and keeps the GM data they never saw', async () => {
    const { mine, seen, stored, update } = await setup();
    expect(JSON.stringify(seen(mine.id))).not.toMatch(/cursed|dies first|Curse/);
    const delta = { system: { attributes: { hp: { value: 2, max: 9 } } } };
    await update(mine.id, { delta, statusEffects: ['prone'], rotation: 45, elevation: 10 });
    expect(stored(mine.id)).toMatchObject({
      delta: { ...delta, gmNotes: 'cursed' },
      statusEffects: ['prone'],
      rotation: 45,
      elevation: 10,
      flags: { gm: { plan: 'dies first' } },
    });
    expect(seen(mine.id).delta).toEqual(delta);
  });

  it('refuses GM fields, tokens of others and bad data, and restores the player view', async () => {
    const { host, mine, foe, mimic, seen, stored, update } = await setup();
    permit(host, { tokenConfigure: [USER_ROLES.PLAYER] });
    for (const patch of [
      { hidden: true },
      { locked: true },
      { disposition: 'hostile' },
      { actorId: foe.actorId },
      { actorLink: true },
      { gmNotes: 'mine' },
    ]) {
      await expect(update(mine.id, patch)).rejects.toThrow(/FORBIDDEN/);
    }
    await expect(update(mine.id, { x: 900 })).rejects.toThrow(/VALIDATION_FAILED/);
    await expect(update(mine.id, { author: 'me' })).rejects.toThrow(/VALIDATION_FAILED/);
    await expect(update(mine.id, { rotation: 'left' })).rejects.toThrow(/VALIDATION_FAILED/);
    await expect(update(foe.id, { statusEffects: [] })).rejects.toThrow(/FORBIDDEN/);
    await expect(update(mimic.id, { rotation: 5 })).rejects.toThrow(/FORBIDDEN/);
    expect(stored(mine.id)).toEqual(mine);
    expect(stored(foe.id)).toEqual(foe);
    expect(seen(mine.id)).toMatchObject({ x: 0, hidden: false, rotation: 0 });
    expect(seen(foe.id).statusEffects).toEqual(['frightened:2']);
  });

  it('checks tokenConfigure for the look, but switching a known variant is play', async () => {
    const { host, mine, seen, stored, update } = await setup();
    await expect(update(mine.id, { name: 'X' })).rejects.toThrow(/FORBIDDEN/);
    await expect(update(mine.id, { activeVariantId: 'variant_none' })).rejects.toThrow(/FORBIDDEN/);
    // The look comes from the stored variant, whatever the peer claims.
    await update(mine.id, {
      activeVariantId: 'variant_wolf',
      width: 9,
      texture: { ...mine.texture, src: 'evil.webp' },
    });
    expect(stored(mine.id)).toMatchObject({ activeVariantId: 'variant_wolf', width: 2 });
    expect(stored(mine.id).texture.src).toBe('wolf.webp');
    expect(seen(mine.id)).toMatchObject({ width: 2, texture: { src: 'wolf.webp' } });
    // Mirroring the image is play as well.
    await update(mine.id, { texture: { ...stored(mine.id).texture, scaleX: -1 } });
    expect(stored(mine.id).texture.scaleX).toBe(-1);

    permit(host, { tokenConfigure: [USER_ROLES.PLAYER] });
    await update(mine.id, { name: 'X', auras: [] });
    expect(stored(mine.id).name).toBe('X');
    expect(stored(mine.id).auras.map((a) => a.id)).toEqual(['aura_gm_only']);
    // The player has only the picture of that aura; sent back, it neither replaces nor doubles it.
    const pictures = seen(mine.id).auras;
    expect(pictures).toMatchObject([{ name: '', look: { texture: { src: 'curse.webp' } } }]);
    await update(mine.id, { auras: pictures });
    expect(stored(mine.id).auras).toMatchObject([{ id: 'aura_gm_only', name: 'Curse' }]);
  });

  it('while paused nobody but the GM moves tokens; locked tokens stay', async () => {
    const { host, client, scene, mine, stored, update } = await setup();
    host.setPausedAsHost(true);
    expect(client.isWorldPaused()).toBe(true);
    await expect(update(mine.id, { elevation: 30 })).rejects.toThrow(/PAUSED/);
    await expect(client.moveTokenOptimistic(scene.id, mine.id, 50, 50)).rejects.toThrow(/PAUSED/);
    await update(mine.id, { statusEffects: ['prone'] });
    expect(stored(mine.id)).toMatchObject({ x: 0, elevation: 0, statusEffects: ['prone'] });

    host.setPausedAsHost(false);
    host.patchTokensAsHost(scene.id, [{ id: mine.id, patch: { locked: true } }]);
    await expect(client.moveTokenOptimistic(scene.id, mine.id, 50, 50)).rejects.toThrow(/locked/);
    await expect(client.moveTokenOptimistic(scene.id, mine.id, Infinity, 0)).rejects.toThrow();
    expect(stored(mine.id).x).toBe(0);
  });
});

describe('placing and deleting tokens', () => {
  const create = (sceneId: string, data: Record<string, unknown>) => ({
    type: 'embedded.create' as const,
    collection: 'Scene' as const,
    parentId: sceneId,
    field: 'tokens',
    data,
  });

  it('needs the permission and the actor; GM fields come from the prototype', async () => {
    const { host, client, scene, hero, goblin, mine } = await setup();
    const data = {
      id: 'token_placed_1',
      name: 'Hero (2)',
      actorId: hero.id,
      x: 300,
      y: 200,
      hidden: true,
      locked: true,
      disposition: 'secret',
      gmNotes: 'x',
      author: 'me',
      width: 12,
      sight: { enabled: true, range: 9999 },
    };
    await expect(client.sendCommand(create(scene.id, data))).rejects.toThrow(/FORBIDDEN/);
    permit(host, { tokenCreate: [USER_ROLES.PLAYER] });
    for (const actorId of [goblin.id, null, 'missing']) {
      await expect(client.sendCommand(create(scene.id, { ...data, actorId }))).rejects.toThrow(
        /FORBIDDEN/,
      );
    }
    await expect(client.sendCommand(create(scene.id, { ...data, id: mine.id }))).rejects.toThrow();
    await expect(client.sendCommand(create(scene.id, { ...data, x: 'far' }))).rejects.toThrow();

    await client.sendCommand(create(scene.id, data));
    const placed = host.getDocument('Scene', scene.id)!.tokens.at(-1)!;
    expect(placed).toMatchObject({
      id: 'token_placed_1',
      name: 'Hero (2)',
      x: 300,
      y: 200,
      hidden: false,
      locked: false,
      disposition: 'friendly',
      gmNotes: '',
      width: 1,
      texture: { src: 'hero.webp' },
    });
    expect(placed.sight).toEqual(hero.prototypeToken.sight);
    expect('author' in placed).toBe(false);
  });

  it('having placed or claiming to have placed a token gives no rights over it', async () => {
    const { host, client, scene, foe } = await setup();
    permit(host, { tokenDelete: [USER_ROLES.PLAYER] });
    const current = host.getDocument('Scene', scene.id)!;
    host.upsertDocument('Scene', {
      ...current,
      tokens: current.tokens.map((t) => ({ ...t, author: client.getUserId() })),
    });
    const target = {
      collection: 'Scene' as const,
      parentId: scene.id,
      field: 'tokens',
      id: foe.id,
    };
    await expect(
      client.sendCommand({ type: 'embedded.update', ...target, patch: { hidden: true } }),
    ).rejects.toThrow(/FORBIDDEN/);
    await expect(client.sendCommand({ type: 'embedded.delete', ...target })).rejects.toThrow(
      /FORBIDDEN/,
    );
    expect(host.getDocument('Scene', scene.id)!.tokens).toHaveLength(3);
  });

  it('deleting needs tokenDelete and the actor', async () => {
    const { host, client, scene, mine } = await setup();
    const command = {
      type: 'embedded.delete' as const,
      collection: 'Scene' as const,
      parentId: scene.id,
      field: 'tokens',
      id: mine.id,
    };
    await expect(client.sendCommand(command)).rejects.toThrow(/FORBIDDEN/);
    permit(host, { tokenDelete: [USER_ROLES.PLAYER] });
    await client.sendCommand(command);
    expect(host.getDocument('Scene', scene.id)!.tokens).toHaveLength(2);
  });
});

describe('what a player drag carries besides the position', () => {
  it('applies the movement action and the place in the stack together with the move', async () => {
    const { client, scene, mine, stored, seen } = await setup();
    await client.moveTokenOptimistic(scene.id, mine.id, 50, 60, undefined, undefined, [], {
      movementAction: 'fly',
      sort: 7,
    });
    const expected = { x: 50, y: 60, movementAction: 'fly', sort: 7 };
    expect(stored(mine.id)).toMatchObject(expected);
    expect(seen(mine.id)).toMatchObject(expected);
  });

  it('refuses wrong values as a whole and restores the token on the player side', async () => {
    const { client, scene, mine, stored, seen } = await setup();
    const before = stored(mine.id);
    for (const fields of [{ movementAction: 'teleport' }, { sort: 'top' }]) {
      await expect(
        client.moveTokenOptimistic(
          scene.id,
          mine.id,
          50,
          60,
          undefined,
          undefined,
          undefined,
          fields as never,
        ),
      ).rejects.toThrow(/VALIDATION_FAILED/);
      expect(stored(mine.id)).toEqual(before);
      const { x, y, movementAction, sort } = before;
      expect(seen(mine.id)).toMatchObject({ x, y, movementAction, sort });
    }
  });

  it('gives no way to other fields or to tokens of others', async () => {
    const { client, scene, mine, foe, stored } = await setup();
    await client.sendCommand({
      type: 'token.move',
      sceneId: scene.id,
      tokenId: mine.id,
      x: 10,
      y: 0,
      movementAction: 'swim',
      hidden: true,
      name: 'Boss',
      disposition: 'hostile',
      locked: true,
    } as never);
    expect(stored(mine.id)).toMatchObject({
      x: 10,
      movementAction: 'swim',
      hidden: false,
      name: 'Hero',
      disposition: 'friendly',
      locked: false,
    });
    await expect(
      client.moveTokenOptimistic(scene.id, foe.id, 10, 0, undefined, undefined, undefined, {
        movementAction: 'fly',
        sort: 99,
      }),
    ).rejects.toThrow(/FORBIDDEN/);
    expect(stored(foe.id)).toMatchObject({ x: 0, movementAction: 'walk', sort: 0 });
  });
});

describe('the movement of a turn', () => {
  async function fight(started: boolean) {
    const world = await setup();
    const { host, mine, foe } = world;
    const combatants = [mine, foe].map(({ id }) => ({ id: `c_${id}`, tokenId: id, name: id }));
    host.upsertDocument('Combat', createDocument('Combat', { started, active: true, combatants }));
    await tick();
    return world;
  }
  const path = (token: TokenDocument) => token.movementHistory.map(({ x, y }) => [x, y]);

  it('is written down by the host with the corners of the path', async () => {
    const { client, scene, mine, stored, seen } = await fight(true);
    const move = (x: number, y: number, waypoints?: { x: number; y: number }[]) =>
      client.moveTokenOptimistic(scene.id, mine.id, x, y, undefined, undefined, waypoints);
    await move(100, 100, [{ x: 100, y: 0 }]);
    await move(200, 100);
    const walked = [
      [0, 0],
      [100, 0],
      [100, 100],
      [200, 100],
    ];
    expect(path(stored(mine.id))).toEqual(walked);
    await tick();
    expect(path(seen(mine.id))).toEqual(walked);
    // It is not for the player to say how far they went
    await client.updateTokenOptimistic(scene.id, mine.id, { movementHistory: [] }).catch(() => {});
    expect(path(stored(mine.id))).toEqual(walked);
  });

  it('can be taken back by the player who made it, step by step', async () => {
    const { client, scene, mine, stored, seen } = await fight(true);
    const start = stored(mine.id);
    const fly = { movementAction: 'fly' } as const;
    const first = await client.moveTokenOptimistic(scene.id, mine.id, 100, 0);
    const second = await client.moveTokenOptimistic(
      scene.id,
      mine.id,
      100,
      200,
      10,
      undefined,
      [],
      fly,
    );
    const undo = (moveId: string) => client.sendCommand({ type: 'token.undoMove', moveId });
    // Not over the head of a later move
    await expect(undo(first)).rejects.toThrow(/VALIDATION_FAILED/);
    await undo(second);
    expect(stored(mine.id)).toMatchObject({ x: 100, y: 0, elevation: 0, movementAction: 'walk' });
    await tick();
    expect(path(seen(mine.id))).toEqual([
      [0, 0],
      [100, 0],
    ]);
    // Once is enough
    await expect(undo(second)).rejects.toThrow(/NOT_FOUND/);

    const third = await client.moveTokenOptimistic(scene.id, mine.id, 0, 0);
    await undo(third);
    expect(stored(mine.id)).toMatchObject({ x: 100, y: 0 });
    expect(start.movementHistory).toEqual([]);
  });

  it('stays when it is too late, when the game is paused and when it was made by another', async () => {
    const { host, client, scene, mine, stored } = await fight(true);
    const undo = (moveId: string) => client.sendCommand({ type: 'token.undoMove', moveId });
    const move = (x: number) => client.moveTokenOptimistic(scene.id, mine.id, x, 0);
    const pair = createMemoryTransportPair('second');
    host.attachPeer(pair.hostLink);
    const other = new ClientStateEngine({ auth: { displayName: 'Bob', authMethod: 'guest' } });
    await other.connect(pair.clientLink);
    await tick();

    const walked = await move(100);
    await expect(other.sendCommand({ type: 'token.undoMove', moveId: walked })).rejects.toThrow(
      /NOT_FOUND/,
    );
    host.setPausedAsHost(true);
    await expect(undo(walked)).rejects.toThrow(/PAUSED/);
    host.setPausedAsHost(false);
    // A new turn has begun: what was walked before it is over
    host.patchTokensAsHost(scene.id, [{ id: mine.id, patch: { movementHistory: [] } }]);
    await expect(undo(walked)).rejects.toThrow(/VALIDATION_FAILED/);
    expect(stored(mine.id).x).toBe(100);

    // The GM has put the token somewhere else
    const again = await move(200);
    host.patchTokensAsHost(scene.id, [{ id: mine.id, patch: { x: 700 } }]);
    await expect(undo(again)).rejects.toThrow(/VALIDATION_FAILED/);
    expect(stored(mine.id).x).toBe(700);
  });

  it('is not kept before the encounter has started', async () => {
    const { client, scene, mine, stored } = await fight(false);
    await client.moveTokenOptimistic(scene.id, mine.id, 100, 0);
    expect(stored(mine.id)).toMatchObject({ x: 100, movementHistory: [] });
  });

  it('of others stays with the GM', async () => {
    const { host, scene, foe, stored, seen } = await fight(true);
    const movementHistory = [
      { x: 900, y: 900, elevation: 0, action: 'walk' as const, free: true },
      { x: 300, y: 0, elevation: 0, action: 'walk' as const, free: false },
    ];
    host.patchTokensAsHost(scene.id, [{ id: foe.id, patch: { x: 300, movementHistory } }]);
    await tick();
    expect(stored(foe.id).movementHistory).toHaveLength(2);
    expect(seen(foe.id)).toMatchObject({ x: 300, movementHistory: [] });
  });
});

describe('Party Vision: tokens of player-owned actors', () => {
  async function party() {
    const world = await setup();
    const { host, scene, goblin } = world;
    const pair = createMemoryTransportPair('second');
    host.attachPeer(pair.hostLink);
    const other = new ClientStateEngine({ auth: { displayName: 'Bob', authMethod: 'guest' } });
    await other.connect(pair.clientLink);
    await tick();
    // A character of Bob alone: Ann has no access to the actor
    const rogue = createDocument('Actor', {
      name: 'Rogue',
      type: 'character',
      gmNotes: 'traitor',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [other.getUserId()!]: OWNERSHIP_LEVELS.OWNER },
      },
    });
    host.upsertDocument('Actor', rogue);
    const token = createDocument('Token', {
      name: 'Rogue',
      actorId: rogue.id,
      sight: { enabled: true, range: 60 },
      delta: HP,
    });
    const current = host.getDocument('Scene', scene.id)!;
    host.upsertDocument('Scene', { ...current, tokens: [...current.tokens, token] });
    return { ...world, other, rogue, token, goblin };
  }

  it('one player learns which tokens belong to another player, and nothing more', async () => {
    const { client, scene, rogue, token, foe, mimic, mine, seen, stored, other } = await party();
    expect(client.getDocument('Actor', rogue.id)).toBeNull();
    expect(isTokenPlayerOwned(seen(token.id))).toBe(true);
    expect(seen(token.id).sight).toMatchObject({ enabled: true, range: 60 });
    expect(isTokenPlayerOwned(seen(mine.id))).toBe(true);
    expect(isTokenPlayerOwned(seen(foe.id))).toBe(false);
    expect(isTokenPlayerOwned(seen(mimic.id))).toBe(false);

    const copy = JSON.stringify(client.getDocument('Scene', scene.id));
    expect(copy).not.toContain(other.getUserId()!);
    expect(copy).not.toContain('traitor');
    expect(seen(token.id).delta).toEqual({
      system: { attributes: { hp: { value: 25, max: 100, temp: 0 } } },
    });
    // The mark is made for the copies; the stored token does not have it
    expect(isTokenPlayerOwned(stored(token.id))).toBe(false);
  });

  it('follows changes of ownership and of roles', async () => {
    const { host, rogue, token, seen, other } = await party();
    host.upsertDocument('Actor', { ...rogue, ownership: { default: 0, users: {} } });
    expect(isTokenPlayerOwned(seen(token.id))).toBe(false);
    host.upsertDocument('Actor', rogue);
    expect(isTokenPlayerOwned(seen(token.id))).toBe(true);
    // The owner becomes an assistant GM: no player owns the character any more
    const bob = host.getDocument('User', other.getUserId()!)!;
    host.upsertDocument('User', { ...bob, role: USER_ROLES.ASSISTANT });
    expect(isTokenPlayerOwned(seen(token.id))).toBe(false);
    host.upsertDocument('User', bob);
    expect(isTokenPlayerOwned(seen(token.id))).toBe(true);
  });

  it('a player who was away gets the marks as they are now', async () => {
    const { host, client, rogue, token, seen } = await party();
    host.detachPeer('player');
    host.upsertDocument('Actor', { ...rogue, ownership: { default: 0, users: {} } });
    const again = createMemoryTransportPair('again');
    host.attachPeer(again.hostLink);
    await client.connect(again.clientLink);
    await tick();
    expect(client.didResumeLastReconnect()).toBe(true);
    expect(isTokenPlayerOwned(seen(token.id))).toBe(false);
  });

  it('a secret token of another player still looks like any plain one', async () => {
    const { host, scene, token, seen } = await party();
    host.patchTokensAsHost(scene.id, [{ id: token.id, patch: { disposition: 'secret' } }]);
    expect(seen(token.id)).toMatchObject({ flags: {}, disposition: 'neutral', actorId: null });
  });

  it('the mark sent back by a player is not stored', async () => {
    const { host, mine, seen, stored, update } = await party();
    permit(host, { tokenConfigure: [USER_ROLES.PLAYER] });
    const { flags } = seen(mine.id);
    await update(mine.id, { flags: { ...flags, pf2e: { note: 'x' } } });
    expect(stored(mine.id).flags).toEqual({ gm: { plan: 'dies first' }, pf2e: { note: 'x' } });
    expect(isTokenPlayerOwned(seen(mine.id))).toBe(true);
  });
});
