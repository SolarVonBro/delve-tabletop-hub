import { describe, expect, it } from 'vitest';
import {
  CHECK_TAG,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  documentCheckSourceOf,
  journalCheckReferenceId,
  parseLinkParams,
  splitCheckParams,
  type ActorDocument,
  type DocumentCheckSource,
  type ItemDocument,
  type UserDocument,
} from '@delve/shared';
import { ClientStateEngine, HostStateEngine } from './index.js';
import { createMemoryTransportPair } from '../transport/index.js';

function sheetUpdateCommand(
  collection: 'Actor' | 'Item',
  id: string,
  patch: Record<string, unknown>,
) {
  return { type: 'doc.update' as const, collection, id, patch, replace: Object.keys(patch) };
}

const HIDDEN_WILL = '@Check[type:will|dc:27|adjustment:-2|showdc:gm]{Will}';
const PUBLIC_REFLEX = '@Check[type:reflex|dc:15|showdc:all]{Reflex}';
const OWNER_FORT = '@Check[type:fortitude|dc:19|showdc:owner]{Fort}';
const MULTI_LORE = '@Check[type:arcana,religion|dc:20|adjustment:0,-2|showdc:gm]{Lore}';
const DYNAMIC_WILL = '@Check[type:will|dc:resolve(@actor.level + 12)|showdc:gm]{Dynamic}';
const GM_ONLY_HTML =
  '<p data-visibility="gm">@Check[type:will|dc:99|showdc:gm]{Secret}</p><p>Open</p>';

function item(
  id: string,
  type: string,
  description: string,
  extra: Record<string, unknown> = {},
): ItemDocument {
  return createDocument('Item', {
    id,
    type,
    name: `Item ${id}`,
    system: { description, ...extra },
  });
}

function actorWith(
  id: string,
  items: ItemDocument[],
  systemExtra: Record<string, unknown> = {},
): ActorDocument {
  return createDocument('Actor', {
    id,
    name: `Actor ${id}`,
    type: 'npc',
    system: {
      details: {
        publicNotes: `${HIDDEN_WILL} ${PUBLIC_REFLEX} ${OWNER_FORT} ${MULTI_LORE} ${DYNAMIC_WILL} ${GM_ONLY_HTML}`,
      },
      ...systemExtra,
    },
    items,
  });
}

function checksIn(content: string): Record<string, string>[] {
  return [...content.matchAll(new RegExp(CHECK_TAG.source, 'g'))].flatMap((match) =>
    splitCheckParams(parseLinkParams(match[1] ?? '')),
  );
}

function checkOf(content: string, type: string): Record<string, string> {
  const found = checksIn(content).find((params) => params['type'] === type);
  if (!found) throw new Error(`No check ${type} in ${content}`);
  return found;
}

function sourceOfParams(
  params: Record<string, string>,
  origin: Parameters<typeof documentCheckSourceOf>[1],
): DocumentCheckSource {
  const source = documentCheckSourceOf(params, origin);
  if (!source) throw new Error(`No source for ${JSON.stringify(params)}`);
  return source;
}

function itemIn(items: readonly ItemDocument[], id: string): ItemDocument | null {
  for (const it of items) {
    if (it.id === id) return it;
    const subitems = Array.isArray(it.system['subitems'])
      ? (it.system['subitems'] as ItemDocument[])
      : [];
    const found = itemIn(subitems, id);
    if (found) return found;
  }
  return null;
}

async function joinAs(
  host: HostStateEngine,
  peerId: string,
  user: UserDocument,
): Promise<ClientStateEngine> {
  const pair = createMemoryTransportPair(peerId);
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({
    auth: { displayName: user.name, authMethod: 'user', targetUserId: user.id },
    pingIntervalMs: 0,
  });
  await client.connect(pair.clientLink);
  return client;
}

async function setup() {
  const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
  const owner = createDocument('User', { name: 'Owner', role: USER_ROLES.PLAYER });
  const observer = createDocument('User', { name: 'Observer', role: USER_ROLES.PLAYER });
  const outsider = createDocument('User', { name: 'Outsider', role: USER_ROLES.PLAYER });
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Document Checks' }),
    gmUser: gm,
    batchWindowMs: 0,
  });
  for (const user of [owner, observer, outsider]) {
    host.upsertDocument('User', user, { broadcast: false });
  }
  const sub = item('sub-1', 'action', `${HIDDEN_WILL} ${PUBLIC_REFLEX}`, { name: 'Nested' });
  const holder = item('holder-1', 'equipment', 'Holder description', {
    subitems: [sub],
  });
  const spellInScroll = item('scroll-1', 'consumable', 'Scroll description', {
    spell: {
      type: 'spell',
      name: 'Scroll Spell',
      img: '',
      system: { description: `Scroll spell ${HIDDEN_WILL} ${PUBLIC_REFLEX}` },
    },
  });
  const variantSpell = item('variant-spell', 'spell', `${HIDDEN_WILL} ${OWNER_FORT}`, {
    variants: [{ id: 'v1', name: 'Variant One', sort: 1, system: {} }],
  });
  const action = item('action-1', 'action', `Action text ${HIDDEN_WILL} ${PUBLIC_REFLEX}`, {
    name: 'Attack Action',
  });
  const actor = createDocument('Actor', {
    ...actorWith('npc-1', [action, holder, spellInScroll, variantSpell]),
    ownership: {
      default: OWNERSHIP_LEVELS.NONE,
      users: { [owner.id]: OWNERSHIP_LEVELS.OWNER, [observer.id]: OWNERSHIP_LEVELS.OBSERVER },
    },
  });
  const worldItem = createDocument('Item', {
    id: 'world-item-1',
    name: 'World Item',
    type: 'equipment',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [owner.id]: OWNERSHIP_LEVELS.OWNER } },
    system: { description: `World item ${HIDDEN_WILL} ${PUBLIC_REFLEX}` },
  });
  const tokenDeltaItem = item('token-item-1', 'action', `Token item ${HIDDEN_WILL}`, {
    name: 'Token Delta Action',
  });
  const tokenA = createDocument('Token', {
    id: 'token-a',
    actorId: actor.id,
    actorLink: false,
    name: 'NPC A',
    delta: {
      system: { details: { publicNotes: `Token A ${HIDDEN_WILL}` } },
      items: [tokenDeltaItem],
    },
  });
  const tokenB = createDocument('Token', {
    id: 'token-b',
    actorId: actor.id,
    actorLink: false,
    name: 'NPC B',
    delta: {
      system: { details: { publicNotes: '@Check[type:will|dc:41|showdc:gm]{Token B}' } },
      items: [item('token-item-b', 'action', '@Check[type:reflex|dc:44|showdc:gm]{Token B item}')],
    },
  });
  const linkedToken = createDocument('Token', {
    id: 'token-linked',
    actorId: actor.id,
    actorLink: true,
    name: 'NPC Linked',
  });
  const scene = createDocument('Scene', {
    id: 'scene-1',
    name: 'Scene',
    active: true,
    navigation: true,
    ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    tokens: [tokenA, tokenB, linkedToken],
  });
  host.upsertDocument('Actor', actor, { broadcast: false });
  host.upsertDocument('Item', worldItem, { broadcast: false });
  host.upsertDocument('Scene', scene, { broadcast: false });
  const ownerClient = await joinAs(host, 'peer-owner', owner);
  const observerClient = await joinAs(host, 'peer-observer', observer);
  const outsiderClient = await joinAs(host, 'peer-outsider', outsider);
  return {
    gm,
    owner,
    observer,
    outsider,
    host,
    actor,
    worldItem,
    scene,
    tokenA,
    tokenB,
    ownerClient,
    observerClient,
    outsiderClient,
  };
}

describe('authoritative document checks', () => {
  it('filters actor, world item and token text without leaking hidden DCs and resolves originals on the host', async () => {
    const ctx = await setup();
    const {
      host,
      owner,
      observer,
      outsider,
      actor,
      worldItem,
      ownerClient,
      observerClient,
      outsiderClient,
    } = ctx;

    const ownerActor = ownerClient.getDocument('Actor', actor.id)!;
    const ownerNotes = ownerActor.system['details'] as { publicNotes: string };
    expect(ownerNotes.publicNotes).not.toContain('dc:27');
    expect(ownerNotes.publicNotes).toContain('dc:19');
    expect(ownerNotes.publicNotes).not.toContain('dc:99');
    expect(ownerNotes.publicNotes).toContain('dc:15');
    expect(ownerNotes.publicNotes).not.toContain('Secret');

    const hidden = checkOf(ownerNotes.publicNotes, 'will');
    expect(hidden['dc']).toMatch(/^#j:/);
    const hiddenSource = sourceOfParams(hidden, { actorId: actor.id });
    expect(hiddenSource.kind).toBe('actor');
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, hiddenSource),
    ).toEqual({
      ok: true,
      params: expect.objectContaining({
        type: 'will',
        dc: '27',
        adjustment: '-2',
        showdc: 'gm',
      }),
    });

    const publicCheck = checkOf(ownerNotes.publicNotes, 'reflex');
    expect(publicCheck['dc']).toBe('15');
    const publicSource = sourceOfParams(publicCheck, { actorId: actor.id });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, publicSource),
    ).toEqual({ ok: true, params: expect.objectContaining({ type: 'reflex', dc: '15' }) });

    const ownerCheck = checkOf(ownerNotes.publicNotes, 'fortitude');
    expect(ownerCheck['dc']).toBe('19');
    const ownerSource = sourceOfParams(ownerCheck, { actorId: actor.id });
    const observerNotes = (
      observerClient.getDocument('Actor', actor.id)!.system['details'] as { publicNotes: string }
    ).publicNotes;
    const observerFort = checkOf(observerNotes, 'fortitude');
    expect(observerFort['dc']).toMatch(/^#j:/);
    expect(observerNotes).not.toContain('dc:27');
    expect(observerNotes).not.toContain('dc:19');
    expect(
      host.resolveDocumentCheckSource({ id: observer.id, role: observer.role }, ownerSource),
    ).toEqual({ ok: false, reason: 'forbidden' });

    const multi = checksIn(ownerNotes.publicNotes).filter(
      (params) => params['type'] === 'arcana' || params['type'] === 'religion',
    );
    expect(multi).toHaveLength(2);
    for (const variant of multi) {
      const source = sourceOfParams(variant, { actorId: actor.id });
      const resolved = host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, source);
      expect(resolved.ok).toBe(true);
      if (resolved.ok) {
        expect(resolved.params['type']).toBe(variant['type']);
        expect(resolved.params['dc']).toBe('20');
        if (variant['type'] === 'religion') expect(resolved.params['adjustment']).toBe('-2');
      }
    }

    const dynamic = checksIn(ownerNotes.publicNotes).filter(
      (params) => params['type'] === 'will' && String(params['dc']).startsWith('#j:'),
    );
    expect(dynamic.length).toBeGreaterThanOrEqual(2);
    const dynamicSource = sourceOfParams(dynamic[1]!, { actorId: actor.id });
    const dynamicResolved = host.resolveDocumentCheckSource(
      { id: owner.id, role: owner.role },
      dynamicSource,
    );
    expect(dynamicResolved).toEqual({
      ok: true,
      params: expect.objectContaining({ dc: 'resolve(@actor.level + 12)' }),
    });

    // The owner's original document is untouched.
    expect(
      (host.getDocument('Actor', actor.id)!.system['details'] as { publicNotes: string })
        .publicNotes,
    ).toContain('dc:27');
    expect(host.getDocument('Actor', actor.id)!.system['details']).toBeDefined();
    expect(JSON.stringify(ownerActor)).not.toContain('dc:27');

    // Embedded action.
    const ownerAction = itemIn(ownerActor.items, 'action-1')!;
    const actionDesc = String(ownerAction.system['description']);
    const actionHidden = checkOf(actionDesc, 'will');
    const actionSource = sourceOfParams(actionHidden, { actorId: actor.id, itemId: 'action-1' });
    expect(actionSource.kind).toBe('embedded-item');
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, actionSource),
    ).toEqual({
      ok: true,
      params: expect.objectContaining({ type: 'will', dc: '27' }),
    });
    const observerAction = itemIn(
      observerClient.getDocument('Actor', actor.id)!.items,
      'action-1',
    )!;
    const observerActionHidden = checkOf(String(observerAction.system['description']), 'will');
    expect(
      host.resolveDocumentCheckSource(
        { id: observer.id, role: observer.role },
        sourceOfParams(observerActionHidden, { actorId: actor.id, itemId: 'action-1' }),
      ),
    ).toEqual({ ok: true, params: expect.objectContaining({ type: 'will', dc: '27' }) });

    // Nested item under a holder.
    const holder = itemIn(ownerActor.items, 'holder-1')!;
    const nested = itemIn(
      Array.isArray(holder.system['subitems']) ? (holder.system['subitems'] as ItemDocument[]) : [],
      'sub-1',
    )!;
    const nestedHidden = checkOf(String(nested.system['description']), 'will');
    const nestedSource = sourceOfParams(nestedHidden, { actorId: actor.id, itemId: 'sub-1' });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, nestedSource),
    ).toEqual({ ok: true, params: expect.objectContaining({ type: 'will', dc: '27' }) });

    // Embedded spell of a scroll.
    const scroll = itemIn(ownerActor.items, 'scroll-1')!;
    const scrollSpell = scroll.system['spell'] as { system: { description: string } };
    const spellHidden = checkOf(scrollSpell.system.description, 'will');
    const spellSource = sourceOfParams(spellHidden, {
      actorId: actor.id,
      itemId: 'scroll-1-spell',
    });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, spellSource),
    ).toEqual({ ok: true, params: expect.objectContaining({ type: 'will', dc: '27' }) });

    // Spell variant sheet shows the parent spell's text and resolves through its variant id.
    const variant = itemIn(ownerActor.items, 'variant-spell')!;
    const variantHidden = checkOf(String(variant.system['description']), 'will');
    const variantSource = sourceOfParams(variantHidden, {
      actorId: actor.id,
      itemId: 'variant-spell~v1',
    });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, variantSource),
    ).toEqual({ ok: true, params: expect.objectContaining({ type: 'will', dc: '27' }) });

    // World item.
    const ownerWorldItem = ownerClient.getDocument('Item', worldItem.id)!;
    const worldDesc = String(ownerWorldItem.system['description']);
    expect(worldDesc).not.toContain('dc:27');
    const worldHidden = checkOf(worldDesc, 'will');
    const worldSource = sourceOfParams(worldHidden, { itemId: worldItem.id });
    expect(worldSource.kind).toBe('item');
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, worldSource),
    ).toEqual({ ok: true, params: expect.objectContaining({ type: 'will', dc: '27' }) });
    expect(ownerClient.getDocument('Actor', actor.id)!.name).toContain('Actor');

    // Outsider sees neither the actor nor the item, and cannot resolve a borrowed source.
    expect(outsiderClient.getDocument('Actor', actor.id)).toBeNull();
    expect(outsiderClient.getDocument('Item', worldItem.id)).toBeNull();
    expect(
      host.resolveDocumentCheckSource({ id: outsider.id, role: outsider.role }, hiddenSource),
    ).toEqual({ ok: false, reason: 'forbidden' });

    // Tampering with ids is invalid; unknown reference is unavailable.
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, {
        ...hiddenSource,
        actorId: 'npc-other',
      } as DocumentCheckSource),
    ).toEqual({ ok: false, reason: 'invalid' });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, {
        ...hiddenSource,
        referenceId: 'ac:UNKNOWN.0.0',
      } as DocumentCheckSource),
    ).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('resolves unlinked token text and token items with each token using its own delta', async () => {
    const ctx = await setup();
    const { host, owner, observer, ownerClient, actor, scene } = ctx;
    const ownerScene = ownerClient.getDocument('Scene', scene.id)!;
    const tokenA = ownerScene.tokens.find((token) => token.id === 'token-a')!;
    const tokenB = ownerScene.tokens.find((token) => token.id === 'token-b')!;
    const noteA = (tokenA.delta['system'] as { details: { publicNotes: string } }).details
      .publicNotes;
    const noteB = (tokenB.delta['system'] as { details: { publicNotes: string } }).details
      .publicNotes;
    expect(noteA).not.toContain('dc:27');
    expect(noteB).not.toContain('dc:41');
    const hiddenA = checkOf(noteA, 'will');
    const hiddenB = checkOf(noteB, 'will');
    const sourceA = sourceOfParams(hiddenA, { sceneId: scene.id, tokenId: 'token-a' });
    const sourceB = sourceOfParams(hiddenB, { sceneId: scene.id, tokenId: 'token-b' });
    expect(sourceA.kind).toBe('token');
    expect(sourceB.kind).toBe('token');
    // Hidden token is unavailable even while the actor reference exists.
    host.upsertDocument('Scene', {
      ...host.getDocument('Scene', scene.id)!,
      tokens: host
        .getDocument('Scene', scene.id)!
        .tokens.map((token) => (token.id === 'token-a' ? { ...token, hidden: true } : token)),
    });
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, sourceA)).toEqual({
      ok: false,
      reason: 'forbidden',
    });
    host.upsertDocument('Scene', scene);
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, sourceA)).toEqual({
      ok: true,
      params: expect.objectContaining({ dc: '27' }),
    });
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, sourceB)).toEqual({
      ok: true,
      params: expect.objectContaining({ dc: '41' }),
    });
    // A reference of token A cannot be used as token B.
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, {
        ...sourceA,
        tokenId: 'token-b',
      } as DocumentCheckSource),
    ).toEqual({ ok: false, reason: 'invalid' });

    // Token-local item.
    const deltaItems = (tokenA.delta['items'] as ItemDocument[] | undefined) ?? [];
    const tokItem = deltaItems.find((it) => it.id === 'token-item-1')!;
    const tokItemHidden = checkOf(String(tokItem.system['description']), 'will');
    const tokItemSource = sourceOfParams(tokItemHidden, {
      sceneId: scene.id,
      tokenId: 'token-a',
      itemId: 'token-item-1',
    });
    expect(tokItemSource.kind).toBe('token-item');
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, tokItemSource),
    ).toEqual({ ok: true, params: expect.objectContaining({ dc: '27' }) });

    // Observer sees the NPC public notes on the unlinked token and can resolve the visible check.
    const observerScene = ctx.observerClient.getDocument('Scene', scene.id)!;
    const observerTokenA = observerScene.tokens.find((token) => token.id === 'token-a')!;
    const observerNotes = (observerTokenA.delta['system'] as { details: { publicNotes: string } })
      .details.publicNotes;
    const observerSource = sourceOfParams(checkOf(observerNotes, 'will'), {
      sceneId: scene.id,
      tokenId: 'token-a',
    });
    expect(
      host.resolveDocumentCheckSource({ id: observer.id, role: observer.role }, observerSource),
    ).toEqual({ ok: true, params: expect.objectContaining({ dc: '27' }) });

    // Base actor item is still resolved through the actor source, not the token.
    const ownerActor = ownerClient.getDocument('Actor', actor.id)!;
    const action = itemIn(ownerActor.items, 'action-1')!;
    const actionSource = sourceOfParams(checkOf(String(action.system['description']), 'will'), {
      actorId: actor.id,
      itemId: 'action-1',
    });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, actionSource),
    ).toEqual({ ok: true, params: expect.objectContaining({ dc: '27' }) });

    // Deleting the token stales its references.
    host.upsertDocument('Scene', {
      ...host.getDocument('Scene', scene.id)!,
      tokens: host.getDocument('Scene', scene.id)!.tokens.filter((token) => token.id !== 'token-a'),
    });
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, sourceA)).toEqual({
      ok: false,
      reason: 'stale',
    });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, tokItemSource),
    ).toEqual({ ok: false, reason: 'stale' });
  });

  it('filters body remains items for a looter without granting actor ownership', async () => {
    const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
    const owner = createDocument('User', { name: 'Owner', role: USER_ROLES.PLAYER });
    const looter = createDocument('User', { name: 'Looter', role: USER_ROLES.PLAYER });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Remains' }),
      gmUser: gm,
      batchWindowMs: 0,
      tokenRemains: (token, actor) => ({
        type: actor.type,
        img: actor.img,
        system: {},
        items: actor.items.filter((it) => it.type === 'equipment'),
      }),
    });
    for (const user of [owner, looter]) host.upsertDocument('User', user, { broadcast: false });
    const sword = item('loot-sword', 'equipment', `Sword ${HIDDEN_WILL}`);
    const actor = createDocument('Actor', {
      id: 'dead-npc',
      name: 'Dead NPC',
      type: 'npc',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [owner.id]: OWNERSHIP_LEVELS.OWNER } },
      system: { details: { publicNotes: '' } },
      items: [sword],
    });
    const token = createDocument('Token', {
      id: 'dead-token',
      actorId: actor.id,
      actorLink: false,
      name: 'Dead body',
      delta: {},
    });
    const scene = createDocument('Scene', {
      id: 'loot-scene',
      name: 'Scene',
      active: true,
      navigation: true,
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      tokens: [token],
    });
    host.upsertDocument('Actor', actor, { broadcast: false });
    host.upsertDocument('Scene', scene, { broadcast: false });
    const client = await joinAs(host, 'peer-looter', looter);
    expect(client.getDocument('Actor', actor.id)).toBeNull();
    // Read-only looting grants sight of the remains items, not OWNER rights on the actor.
    expect(client.getTokenRights(token)).toMatchObject({ control: false });
    const seenScene = client.getDocument('Scene', scene.id)!;
    const seenToken = seenScene.tokens.find((entry) => entry.id === 'dead-token')!;
    const remains = (seenToken.flags['core'] as { remains?: { items: ItemDocument[] } }).remains!;
    expect(remains.items).toHaveLength(1);
    const description = String(remains.items[0]!.system['description']);
    expect(description).not.toContain('dc:27');
    expect(description).toContain('#j:');
    const source = sourceOfParams(checkOf(description, 'will'), {
      sceneId: scene.id,
      tokenId: 'dead-token',
      itemId: 'loot-sword',
    });
    expect(source.kind).toBe('token-item');
    expect(host.resolveDocumentCheckSource({ id: looter.id, role: looter.role }, source)).toEqual({
      ok: true,
      params: expect.objectContaining({ type: 'will', dc: '27' }),
    });
    // The looter still cannot use an actor-owned source on the same creature.
    expect(
      host.resolveDocumentCheckSource(
        { id: looter.id, role: looter.role },
        { kind: 'actor', actorId: actor.id, referenceId: source.referenceId },
      ).ok,
    ).toBe(false);
  });

  it('keeps references alive across unrelated HP/move changes and stales them on text edits, deletion or rights loss', async () => {
    const ctx = await setup();
    const { host, owner, ownerClient, actor, scene, tokenA } = ctx;
    const ownerActor = ownerClient.getDocument('Actor', actor.id)!;
    const hidden = checkOf(
      (ownerActor.system['details'] as { publicNotes: string }).publicNotes,
      'will',
    );
    const source = sourceOfParams(hidden, { actorId: actor.id });
    const resolve = () =>
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, source);
    expect(resolve()).toMatchObject({ ok: true });

    // HP change keeps the same text revision and old reference.
    const hpActor = host.getDocument('Actor', actor.id)!;
    host.upsertDocument('Actor', {
      ...hpActor,
      system: {
        ...hpActor.system,
        attributes: { hp: { value: 3, max: 20, temp: 0, details: '' } },
      },
    });
    expect(resolve()).toMatchObject({ ok: true });

    // Token move also leaves the reference valid.
    const ownerToken = ownerClient
      .getDocument('Scene', scene.id)!
      .tokens.find((t) => t.id === tokenA.id)!;
    const tokenNotes = (ownerToken.delta['system'] as { details: { publicNotes: string } }).details
      .publicNotes;
    const tokenSource = sourceOfParams(checkOf(tokenNotes, 'will'), {
      sceneId: scene.id,
      tokenId: tokenA.id,
    });
    host.patchTokensAsHost(scene.id, [{ id: tokenA.id, patch: { x: 250, y: 300 } }]);
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, tokenSource),
    ).toMatchObject({ ok: true });

    // Changing the text gives a new reference; the old one is stale.
    const editedActor = host.getDocument('Actor', actor.id)!;
    host.upsertDocument('Actor', {
      ...editedActor,
      system: {
        ...editedActor.system,
        details: {
          ...(editedActor.system['details'] as Record<string, unknown>),
          publicNotes: '@Check[type:will|dc:31|showdc:gm]{Will}',
        },
      },
    });
    expect(resolve()).toEqual({ ok: false, reason: 'stale' });
    const editedClientActor = ownerClient.getDocument('Actor', actor.id)!;
    const newCheck = checkOf(
      (editedClientActor.system['details'] as { publicNotes: string }).publicNotes,
      'will',
    );
    const newSource = sourceOfParams(newCheck, { actorId: actor.id });
    expect(newSource.referenceId).not.toBe(source.referenceId);
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, newSource)).toEqual({
      ok: true,
      params: expect.objectContaining({ dc: '31' }),
    });

    // Rights revocation forbids; restoring rights reuses the fresh grant.
    host.upsertDocument('Actor', {
      ...host.getDocument('Actor', actor.id)!,
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, newSource)).toEqual({
      ok: false,
      reason: 'forbidden',
    });
    expect(ownerClient.getDocument('Actor', actor.id)).toBeNull();

    host.upsertDocument('Actor', {
      ...host.getDocument('Actor', actor.id)!,
      ownership: {
        default: OWNERSHIP_LEVELS.OBSERVER,
        users: { [owner.id]: OWNERSHIP_LEVELS.OWNER },
      },
    });
    const restoredActor = ownerClient.getDocument('Actor', actor.id)!;
    const restoredCheck = checkOf(
      (restoredActor.system['details'] as { publicNotes: string }).publicNotes,
      'will',
    );
    expect(
      host.resolveDocumentCheckSource(
        { id: owner.id, role: owner.role },
        sourceOfParams(restoredCheck, { actorId: actor.id }),
      ),
    ).toMatchObject({ ok: true });

    // Deleting the actor stales the reference.
    host.deleteDocument('Actor', actor.id);
    expect(resolve()).toEqual({ ok: false, reason: 'stale' });
  });

  it('preserves host originals when a player edits other fields or rich text with markers', async () => {
    const ctx = await setup();
    const { host, ownerClient, actor, worldItem } = ctx;
    const ownerActor = ownerClient.getDocument('Actor', actor.id)!;
    const ownerAction = itemIn(ownerActor.items, 'action-1')!;
    const ownerWorldItem = ownerClient.getDocument('Item', worldItem.id)!;

    // Player affects only HP and name, sending the whole filtered system/items back.
    const editedItems = ownerActor.items.map((it) =>
      it.id === 'action-1'
        ? { ...it, name: 'Renamed Action', system: { ...it.system, quantity: 9 } }
        : it,
    );
    await ownerClient.sendCommand(
      sheetUpdateCommand('Actor', actor.id, {
        name: 'Renamed NPC',
        system: {
          ...ownerActor.system,
          attributes: { hp: { value: 4, max: 20, temp: 0, details: '' } },
        },
        items: editedItems,
      }),
    );
    const storedActor = host.getDocument('Actor', actor.id)!;
    expect(storedActor.name).toBe('Renamed NPC');
    expect((storedActor.system['details'] as { publicNotes: string }).publicNotes).toContain(
      'dc:27',
    );
    expect((storedActor.system['details'] as { publicNotes: string }).publicNotes).not.toContain(
      '#j:',
    );
    expect(JSON.stringify(storedActor)).not.toContain('jref');
    const storedAction = itemIn(storedActor.items, 'action-1')!;
    const originalAction = itemIn(actor.items, 'action-1')!;
    expect(storedAction.name).toBe('Renamed Action');
    expect(storedAction.system['quantity']).toBe(9);
    expect(String(storedAction.system['description'])).toBe(
      String(originalAction.system['description']),
    );
    expect(String(storedAction.system['description'])).toContain('dc:27');
    expect(String(storedAction.system['description'])).not.toContain('#j:');

    // Attempt to edit protected rich text: field stays original and the host reports it.
    const editResult = await ownerClient.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Actor', actor.id, {
        system: {
          ...ownerActor.system,
          details: {
            ...(ownerActor.system['details'] as Record<string, unknown>),
            publicNotes: '@Check[type:will|dc:666|showdc:gm]{Edited}',
          },
        },
      }),
    );
    expect(editResult?.protectedFields).toContain('system.details.publicNotes');
    expect(
      (host.getDocument('Actor', actor.id)!.system['details'] as { publicNotes: string })
        .publicNotes,
    ).toContain('dc:27');
    expect(JSON.stringify(host.getDocument('Actor', actor.id))).not.toContain('666');

    // A partially hidden world item keeps its original text; the name still changes.
    const worldEditResult = await ownerClient.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Item', worldItem.id, {
        name: 'Renamed World Item',
        system: {
          ...ownerWorldItem.system,
          description: `${String(ownerWorldItem.system['description'])} edited`,
        },
      }),
    );
    expect(worldEditResult?.protectedFields).toContain('system.description');
    const storedWorldItem = host.getDocument('Item', worldItem.id)!;
    expect(storedWorldItem.name).toBe('Renamed World Item');
    expect(String(storedWorldItem.system['description'])).toContain('dc:27');
    expect(JSON.stringify(storedWorldItem)).not.toContain('jref');
    expect(JSON.stringify(storedWorldItem)).not.toContain('#j:');
    expect(String(storedWorldItem.system['description'])).not.toContain('edited');

    // A duplicated item sent with filtered markers gets the host's original check restored.
    const duplicate = { ...ownerAction, id: 'action-copy', name: 'Copy' };
    await ownerClient.sendCommand(
      sheetUpdateCommand('Actor', actor.id, {
        items: [...host.getDocument('Actor', actor.id)!.items, duplicate],
      }),
    );
    const copied = itemIn(host.getDocument('Actor', actor.id)!.items, 'action-copy')!;
    expect(String(copied.system['description'])).toContain('dc:27');
    expect(String(copied.system['description'])).not.toContain('#j:');
    expect(JSON.stringify(copied)).not.toContain('jref');
  });

  it('does not let a token update materialize hidden check markers into the token delta', async () => {
    const ctx = await setup();
    const { host, ownerClient, scene, tokenA } = ctx;
    const ownerScene = ownerClient.getDocument('Scene', scene.id)!;
    const clientToken = ownerScene.tokens.find((token) => token.id === tokenA.id)!;
    const delta = clientToken.delta as Record<string, unknown>;
    const system = delta['system'] as Record<string, unknown>;
    const nextSystem = {
      ...system,
      attributes: { hp: { value: 7, max: 20, temp: 0, details: '' } },
    };
    const nextDelta = {
      ...delta,
      system: nextSystem,
      items: delta['items'] ?? [],
    };
    await ownerClient.sendCommand({
      type: 'token.update',
      sceneId: scene.id,
      tokenId: tokenA.id,
      patch: { delta: nextDelta },
    });
    const storedScene = host.getDocument('Scene', scene.id)!;
    const storedToken = storedScene.tokens.find((token) => token.id === tokenA.id)!;
    expect(JSON.stringify(storedToken.delta)).not.toContain('#j:');
    expect(JSON.stringify(storedToken.delta)).not.toContain('jref');
    expect(JSON.stringify(storedToken.delta)).toContain('dc:27');
    expect(
      (storedToken.delta['system'] as { attributes: { hp: { value: number } } }).attributes.hp
        .value,
    ).toBe(7);
    // The base actor's hidden check is intact.
    expect(
      (
        host.getDocument('Actor', host.getDocument('Scene', scene.id)!.tokens[0]!.actorId!)!.system[
          'details'
        ] as { publicNotes: string }
      ).publicNotes,
    ).toContain('dc:27');
  });

  it('binds references to the current session and user across disconnect and reconnect', async () => {
    const ctx = await setup();
    const { host, owner, ownerClient, actor } = ctx;
    const ownerActor = ownerClient.getDocument('Actor', actor.id)!;
    const source = sourceOfParams(
      checkOf((ownerActor.system['details'] as { publicNotes: string }).publicNotes, 'will'),
      { actorId: actor.id },
    );
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, source),
    ).toMatchObject({ ok: true });
    host.detachPeer('peer-owner');
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, source)).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    const nextClient = await joinAs(host, 'peer-owner-2', owner);
    const nextActor = nextClient.getDocument('Actor', actor.id)!;
    const nextSource = sourceOfParams(
      checkOf((nextActor.system['details'] as { publicNotes: string }).publicNotes, 'will'),
      { actorId: actor.id },
    );
    expect(nextSource.referenceId).not.toBe(source.referenceId);
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, nextSource),
    ).toMatchObject({ ok: true });
    // A reference of one host session never resolves in another session.
    const otherGm = createDocument('User', { name: 'GM2', role: USER_ROLES.GM });
    const otherHost = new HostStateEngine({
      world: createDocument('World', { title: 'other' }),
      gmUser: otherGm,
      batchWindowMs: 0,
    });
    otherHost.upsertDocument('User', owner, { broadcast: false });
    otherHost.upsertDocument('Actor', host.getDocument('Actor', actor.id)!, { broadcast: false });
    expect(
      otherHost.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, nextSource),
    ).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('stales world item references on edit/deletion and checks ownership on embedded items', async () => {
    const ctx = await setup();
    const { host, owner, observer, worldItem, actor, ownerClient } = ctx;
    const worldSource = sourceOfParams(
      checkOf(String(ownerClient.getDocument('Item', worldItem.id)!.system['description']), 'will'),
      { itemId: worldItem.id },
    );
    host.upsertDocument('Item', {
      ...host.getDocument('Item', worldItem.id)!,
      system: {
        ...host.getDocument('Item', worldItem.id)!.system,
        description: '@Check[type:will|dc:35|showdc:gm]{Will}',
      },
    });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, worldSource),
    ).toEqual({ ok: false, reason: 'stale' });
    const newWorld = ownerClient.getDocument('Item', worldItem.id)!;
    const newWorldSource = sourceOfParams(checkOf(String(newWorld.system['description']), 'will'), {
      itemId: worldItem.id,
    });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, newWorldSource),
    ).toEqual({ ok: true, params: expect.objectContaining({ dc: '35' }) });
    host.upsertDocument('Item', {
      ...host.getDocument('Item', worldItem.id)!,
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, newWorldSource),
    ).toEqual({ ok: false, reason: 'forbidden' });
    host.deleteDocument('Item', worldItem.id);
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, newWorldSource),
    ).toEqual({ ok: false, reason: 'stale' });

    const observerActor = ctx.observerClient.getDocument('Actor', actor.id)!;
    const actorSource = sourceOfParams(
      checkOf(
        String(observerActor.items.find((it) => it.id === 'action-1')!.system['description']),
        'will',
      ),
      { actorId: actor.id, itemId: 'action-1' },
    );
    expect(
      host.resolveDocumentCheckSource({ id: observer.id, role: observer.role }, actorSource),
    ).toMatchObject({ ok: true });
    host.upsertDocument('Actor', {
      ...host.getDocument('Actor', actor.id)!,
      items: host.getDocument('Actor', actor.id)!.items.filter((it) => it.id !== 'action-1'),
    });
    expect(
      host.resolveDocumentCheckSource({ id: observer.id, role: observer.role }, actorSource),
    ).toEqual({ ok: false, reason: 'stale' });
  });

  it('refreshes one filtered actor/token after eviction without a snapshot and drops on revoked rights', async () => {
    const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
    const owner = createDocument('User', { name: 'Owner', role: USER_ROLES.PLAYER });
    let nextRef = 0;
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Refresh Docs' }),
      gmUser: gm,
      batchWindowMs: 0,
      journalChecks: {
        maxEntries: 2,
        maxPerUser: 1,
        maxStale: 2,
        newReferenceId: () => `DREF${++nextRef}`,
      },
    });
    host.upsertDocument('User', owner, { broadcast: false });
    const actor = createDocument('Actor', {
      id: 'refresh-actor',
      name: 'Refresh Actor',
      type: 'npc',
      ownership: {
        default: OWNERSHIP_LEVELS.OBSERVER,
        users: { [owner.id]: OWNERSHIP_LEVELS.OWNER },
      },
      system: { details: { publicNotes: HIDDEN_WILL } },
    });
    const worldItem = createDocument('Item', {
      id: 'refresh-item',
      name: 'Refresh Item',
      type: 'equipment',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      system: { description: HIDDEN_WILL },
    });
    host.upsertDocument('Actor', actor, { broadcast: false });
    host.upsertDocument('Item', worldItem, { broadcast: false });
    const client = await joinAs(host, 'peer-refresh', owner);
    const actorContent = (
      client.getDocument('Actor', actor.id)!.system['details'] as { publicNotes: string }
    ).publicNotes;
    const oldSource = sourceOfParams(checkOf(actorContent, 'will'), { actorId: actor.id });
    // The item grant evicts the actor grant (maxPerUser = 1).
    const itemContent = String(client.getDocument('Item', worldItem.id)!.system['description']);
    const itemSource = sourceOfParams(checkOf(itemContent, 'will'), { itemId: worldItem.id });
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, oldSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    let snapshots = 0;
    client.onSnapshot(() => {
      snapshots += 1;
    });
    const refreshed = await client.refreshDocumentSource({ kind: 'actor', actorId: actor.id });
    expect(refreshed.status).toBe('updated');
    expect(snapshots).toBe(0);
    const newContent = (
      client.getDocument('Actor', actor.id)!.system['details'] as { publicNotes: string }
    ).publicNotes;
    expect(newContent).not.toContain('dc:27');
    const newSource = sourceOfParams(checkOf(newContent, 'will'), { actorId: actor.id });
    expect(newSource.referenceId).not.toBe(oldSource.referenceId);
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, newSource),
    ).toMatchObject({ ok: true });
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, oldSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    // Item refresh also stays filtered.
    const itemRefreshed = await client.refreshDocumentSource({
      kind: 'item',
      itemId: worldItem.id,
    });
    expect(itemRefreshed.status).toBe('updated');
    expect(String(client.getDocument('Item', worldItem.id)!.system['description'])).not.toContain(
      'dc:27',
    );
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, itemSource)).toEqual(
      { ok: false, reason: 'unavailable' },
    );

    // Revoking rights removes the local document on refresh.
    host.upsertDocument('Actor', {
      ...host.getDocument('Actor', actor.id)!,
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    const denied = await client.refreshDocumentSource({
      kind: 'actor',
      actorId: actor.id,
    });
    expect(denied.status).toBe('forbidden');
    expect(client.getDocument('Actor', actor.id)).toBeNull();
  });

  it('removes markers added to new fields while a public check in a rich-text field stays editable', async () => {
    const ctx = await setup();
    const { host, owner, ownerClient, actor, tokenA, scene } = ctx;
    const ownerActor = ownerClient.getDocument('Actor', actor.id)!;
    const hiddenParams = checkOf(
      (ownerActor.system['details'] as { publicNotes: string }).publicNotes,
      'will',
    );
    const hiddenRef = journalCheckReferenceId(hiddenParams)!;
    await ownerClient.sendCommand(
      sheetUpdateCommand('Actor', actor.id, {
        system: {
          ...ownerActor.system,
          description: `Added @Check[type:will|dc:#j:${hiddenRef}|showdc:gm]{Will}`,
        },
      }),
    );
    const addedDescription = String(host.getDocument('Actor', actor.id)!.system['description']);
    expect(addedDescription).not.toContain('#j:');
    expect(addedDescription).not.toContain('jref');
    expect(addedDescription).not.toContain('dc:27');

    const publicItem = createDocument('Item', {
      id: 'public-item-1',
      name: 'Public Item',
      type: 'equipment',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [owner.id]: OWNERSHIP_LEVELS.OWNER } },
      system: { description: '@Check[type:reflex|dc:15|showdc:all]{Reflex}' },
    });
    host.upsertDocument('Item', publicItem);
    const seen = ownerClient.getDocument('Item', publicItem.id)!;
    const seenText = String(seen.system['description']);
    expect(seenText).toContain('jref:');
    expect(seenText).toContain('dc:15');
    const edited = await ownerClient.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Item', publicItem.id, {
        system: { ...seen.system, description: `Edited ${seenText}` },
      }),
    );
    expect(edited?.protectedFields).toBeUndefined();
    const storedText = String(host.getDocument('Item', publicItem.id)!.system['description']);
    expect(storedText).toContain('Edited ');
    expect(storedText).not.toContain('jref');
    expect(checkOf(storedText, 'reflex')['dc']).toBe('15');

    // A token delta rich-text path cannot be deleted to bypass protection.
    const token = ownerClient
      .getDocument('Scene', scene.id)!
      .tokens.find((entry) => entry.id === tokenA.id)!;
    const delta = token.delta as Record<string, unknown>;
    const system = delta['system'] as Record<string, unknown>;
    await ownerClient.sendCommand({
      type: 'token.update',
      sceneId: scene.id,
      tokenId: tokenA.id,
      patch: { delta: { ...delta, system: { ...system, details: {} } } },
    });
    const storedToken = host
      .getDocument('Scene', scene.id)!
      .tokens.find((entry) => entry.id === tokenA.id)!;
    const deltaSystem = storedToken.delta['system'] as {
      details?: { publicNotes?: string };
    };
    expect(deltaSystem.details?.publicNotes).toContain('dc:27');
    expect(JSON.stringify(storedToken.delta)).not.toContain('#j:');
  });

  it('restores a rich-text field hidden only by GM HTML when a player edits it', async () => {
    const ctx = await setup();
    const { host, owner, ownerClient } = ctx;
    const hiddenActor = createDocument('Actor', {
      id: 'html-npc',
      name: 'HTML NPC',
      type: 'npc',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [owner.id]: OWNERSHIP_LEVELS.OWNER },
      },
      system: {
        description: '<p data-visibility="gm">GM secret</p><p>Open paragraph</p>',
      },
    });
    host.upsertDocument('Actor', hiddenActor);
    const seen = ownerClient.getDocument('Actor', hiddenActor.id)!;
    const seenText = String(seen.system['description']);
    expect(seenText).not.toContain('GM secret');
    expect(seenText).toContain('Open paragraph');
    const result = await ownerClient.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Actor', hiddenActor.id, {
        name: 'HTML NPC renamed',
        system: { ...seen.system, description: `${seenText} changed` },
      }),
    );
    expect(result?.protectedFields).toContain('system.description');
    const stored = host.getDocument('Actor', hiddenActor.id)!;
    expect(stored.name).toBe('HTML NPC renamed');
    expect(String(stored.system['description'])).toContain('GM secret');
    expect(String(stored.system['description'])).not.toContain('changed');
  });
});
