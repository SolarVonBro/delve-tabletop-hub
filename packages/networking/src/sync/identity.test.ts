import { describe, expect, it } from 'vitest';
import {
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  deriveUserPasswordVerifier,
  type UserDocument,
} from '@delve/shared';
import {
  PROTOCOL_VERSION,
  decodeStateMessage,
  encodeStateMessage,
  type StateWireMessage,
} from '../protocol/index.js';
import { createMemoryTransportPair } from '../transport/index.js';
import {
  ClientStateEngine,
  HostStateEngine,
  probeHostWorldInfo,
  type DelveIdentityVerifier,
} from './index.js';

/** A seated table: GM + Alice from the Delve game roster, with a letter only Alice may read. */
function seatedHost(verifier?: DelveIdentityVerifier) {
  const world = createDocument('World', { title: 'Пепел Абсалома' });
  const gm = createDocument('User', { name: 'Мастер', role: USER_ROLES.GM, delveUid: 'delve-gm' });
  const host = new HostStateEngine({
    world,
    gmUser: gm,
    batchWindowMs: 0,
    delveIdentity: verifier,
  });
  const alice: UserDocument = createDocument('User', {
    name: 'Алиса',
    role: USER_ROLES.PLAYER,
    delveUid: 'delve-alice',
  });
  host.upsertDocument('User', alice, { broadcast: false });
  const letter = createDocument('JournalEntry', {
    name: 'Письмо Алисе',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [alice.id]: OWNERSHIP_LEVELS.OBSERVER } },
  });
  host.upsertDocument('JournalEntry', letter, { broadcast: false });
  return { host, gm, alice, letter };
}

async function join(
  host: HostStateEngine,
  peerId: string,
  auth: ConstructorParameters<typeof ClientStateEngine>[0]['auth'],
) {
  const pair = createMemoryTransportPair(peerId);
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({ auth, pingIntervalMs: 0 });
  const welcome = await client.connect(pair.clientLink);
  return { client, welcome };
}

/** A hand-crafted (malicious) join: whatever the attacker wants to claim. */
async function rawJoin(
  host: HostStateEngine,
  peerId: string,
  claim: Partial<Extract<StateWireMessage, { type: 'auth.join' }>>,
) {
  const pair = createMemoryTransportPair(peerId);
  host.attachPeer(pair.hostLink);
  const welcome = new Promise<Extract<StateWireMessage, { type: 'auth.welcome' }>>((resolve) => {
    pair.clientLink.onFrame((channel, bytes) => {
      if (channel !== 'state') return;
      const msg = decodeStateMessage(bytes);
      if (msg.type === 'auth.delveChallenge')
        pair.clientLink.send('state', encodeStateMessage({ type: 'auth.delveProof', ok: true }));
      if (msg.type === 'auth.welcome') resolve(msg);
    });
  });
  pair.clientLink.send(
    'state',
    encodeStateMessage({
      type: 'auth.join',
      protocolVersion: PROTOCOL_VERSION,
      displayName: 'Злоумышленник',
      authMethod: 'guest',
      ...claim,
    } as Extract<StateWireMessage, { type: 'auth.join' }>),
  );
  return welcome;
}

describe('join identity — resume secrets and Delve account proofs', () => {
  it('never hands over another user (or the GM) to a peer that only knows the user id', async () => {
    const { host, gm, alice } = seatedHost();
    const asGm = await rawJoin(host, 'peer_x1', { resumeUserId: gm.id });
    expect(asGm.userId).not.toBe(gm.id);
    expect(asGm.role).toBe(USER_ROLES.PLAYER);
    const asAlice = await rawJoin(host, 'peer_x2', {
      resumeUserId: alice.id,
      resumeToken: 'guess',
    });
    expect(asAlice.userId).not.toBe(alice.id);
    // Even the GM's own user with a token is never resumable over the network.
    const gmToken = await rawJoin(host, 'peer_x3', { resumeUserId: gm.id, resumeToken: 'x' });
    expect(gmToken.role).toBe(USER_ROLES.PLAYER);
  });

  it('lets a peer reconnect as itself with the secret from its welcome', async () => {
    const { host } = seatedHost();
    const { welcome } = await join(host, 'peer_k1', { displayName: 'Брана', authMethod: 'guest' });
    expect(welcome.resumeToken).toMatch(/^[0-9a-f]{48}$/);
    const again = await rawJoin(host, 'peer_k2', {
      displayName: 'Брана',
      resumeUserId: welcome.userId,
      resumeToken: welcome.resumeToken,
    });
    expect(again.userId).toBe(welcome.userId);
    // The stored secret is a hash and never leaves the host.
    expect(host.getDocument('User', welcome.userId)!.sessionToken).not.toBe(welcome.resumeToken);
  });

  it('ignores Delve account claims when the host cannot verify them', async () => {
    const { host, alice } = seatedHost();
    const w = await rawJoin(host, 'peer_d0', { authMethod: 'delve', delveUid: 'delve-alice' });
    expect(w.userId).not.toBe(alice.id);
    expect(w.verifiedDelveUid).toBeNull();
    expect(host.getDocument('User', w.userId)!.delveUid).toBeNull();
  });

  it('seats a player on their roster user only after the Delve proof checks out', async () => {
    const answered = new Map<string, string>(); // what each Delve account wrote into its member record
    const verifier: DelveIdentityVerifier = {
      delveWorldId: 'w1',
      verify: async (uid, nonce) => answered.get(uid) === nonce,
    };
    const { host, alice, letter } = seatedHost(verifier);

    // An impostor claims Alice's account; the host's challenge cannot be written into Alice's record.
    const fake = await rawJoin(host, 'peer_imp', { authMethod: 'delve', delveUid: 'delve-alice' });
    expect(fake.userId).not.toBe(alice.id);
    expect(fake.verifiedDelveUid).toBeNull();

    // The real Alice answers the challenge with her own account.
    const seen: string[] = [];
    const { client, welcome } = await join(host, 'peer_alice', {
      displayName: 'Алиса (ноутбук)',
      authMethod: 'delve',
      delveUid: 'delve-alice',
      proveDelveIdentity: async (worldId, nonce) => {
        seen.push(worldId);
        answered.set('delve-alice', nonce);
      },
    });
    expect(seen).toEqual(['w1']);
    expect(welcome.userId).toBe(alice.id);
    expect(welcome.verifiedDelveUid).toBe('delve-alice');
    expect(client.getVerifiedDelveUid()).toBe('delve-alice');
    await new Promise((r) => setTimeout(r, 5));
    expect(client.getDocument('JournalEntry', letter.id)?.name).toBe('Письмо Алисе');

    // A failed or refused proof → guest, never an error.
    const refused = await join(host, 'peer_r', {
      displayName: 'Без доступа',
      authMethod: 'delve',
      delveUid: 'delve-bob',
      proveDelveIdentity: async () => {
        throw new Error('нет доступа к миру');
      },
    });
    expect(refused.welcome.verifiedDelveUid).toBeNull();
    expect(refused.client.getDocument('JournalEntry', letter.id)).toBeNull();
  });

  it('probes world lobby info without leaking credentials or GM seats', async () => {
    const world = createDocument('World', {
      title: 'Тени Грейдир',
      description: 'Кампания по PF2e',
      system: 'pf2e',
      allowGuests: false,
      cover: 'preset:brass',
    });
    const gm = createDocument('User', {
      name: 'Мастер',
      role: USER_ROLES.GM,
      passwordHash: await deriveUserPasswordVerifier('gm-secret', world.id, 'u-gm'),
    });
    const host = new HostStateEngine({ world, gmUser: gm, batchWindowMs: 0, password: 'room' });
    const hero = createDocument('Actor', { name: 'Бран', type: 'character' });
    host.upsertDocument('Actor', hero, { broadcast: false });
    const playerId = 'user-bran';
    const player = createDocument('User', {
      id: playerId,
      name: 'Илья',
      role: USER_ROLES.PLAYER,
      characterId: hero.id,
      passwordHash: await deriveUserPasswordVerifier('sword123', world.id, playerId),
    });
    host.upsertDocument('User', player, { broadcast: false });

    const pair = createMemoryTransportPair('probe-1');
    host.attachPeer(pair.hostLink);
    const info = await probeHostWorldInfo(pair.clientLink);
    expect(info.worldTitle).toBe('Тени Грейдир');
    expect(info.systemId).toBe('pf2e');
    expect(info.allowGuests).toBe(false);
    expect(info.hasRoomPassword).toBe(true);
    expect(info.worldCover).toBe('preset:brass');
    expect(info.users).toHaveLength(1);
    expect(info.users[0]).toMatchObject({
      userId: playerId,
      name: 'Илья',
      hasPassword: true,
      online: false,
      characterName: 'Бран',
    });
    // Ensure password verifier is not anywhere in serialized lobby info
    expect(JSON.stringify(info)).not.toContain(player.passwordHash);
  });

  it('authenticates world users via PBKDF2/HMAC challenge and enforces allowGuests', async () => {
    const world = createDocument('World', { title: 'Закрытый стол', allowGuests: false });
    const gm = createDocument('User', { name: 'Мастер', role: USER_ROLES.GM });
    const host = new HostStateEngine({ world, gmUser: gm, batchWindowMs: 0 });
    const lockedId = 'u-locked';
    const lockedUser = createDocument('User', {
      id: lockedId,
      name: 'Таня',
      role: USER_ROLES.PLAYER,
      passwordHash: await deriveUserPasswordVerifier('тайна-42', world.id, lockedId),
    });
    const openUser = createDocument('User', {
      id: 'u-open',
      name: 'Олег',
      role: USER_ROLES.PLAYER,
    });
    host.upsertDocument('User', lockedUser, { broadcast: false });
    host.upsertDocument('User', openUser, { broadcast: false });

    const secretNote = createDocument('JournalEntry', {
      name: 'Секрет Тани',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [lockedId]: OWNERSHIP_LEVELS.OBSERVER },
      },
    });
    host.upsertDocument('JournalEntry', secretNote, { broadcast: false });

    // Guests rejected when allowGuests === false
    await expect(
      join(host, 'peer_g', { displayName: 'Случайный гость', authMethod: 'guest' }),
    ).rejects.toThrow(/GUESTS_DISABLED/);

    // GM user cannot be claimed through authMethod: 'user'
    await expect(
      join(host, 'peer_gm', { displayName: 'Мастер', authMethod: 'user', targetUserId: gm.id }),
    ).rejects.toThrow(/USER_NOT_FOUND/);

    // Wrong password rejected
    await expect(
      join(host, 'peer_bad', {
        displayName: 'Таня',
        authMethod: 'user',
        targetUserId: lockedId,
        userPassword: 'wrong',
      }),
    ).rejects.toThrow(/BAD_PASSWORD/);

    // Correct password succeeds via challenge-response and grants private docs
    const ok = await join(host, 'peer_tanya', {
      displayName: 'Таня',
      authMethod: 'user',
      targetUserId: lockedId,
      userPassword: 'тайна-42',
    });
    expect(ok.welcome.userId).toBe(lockedId);
    await new Promise((r) => setTimeout(r, 5));
    expect(ok.client.getDocument('JournalEntry', secretNote.id)?.name).toBe('Секрет Тани');

    // Second peer cannot hijack an already online user
    await expect(
      join(host, 'peer_tanya2', {
        displayName: 'Таня',
        authMethod: 'user',
        targetUserId: lockedId,
        userPassword: 'тайна-42',
      }),
    ).rejects.toThrow(/USER_IN_USE/);

    // Open user without password joins directly
    const open = await join(host, 'peer_oleg', {
      displayName: 'Олег',
      authMethod: 'user',
      targetUserId: openUser.id,
    });
    expect(open.welcome.userId).toBe(openUser.id);
  });
});
