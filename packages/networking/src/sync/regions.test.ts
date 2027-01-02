import { describe, expect, it } from 'vitest';
import { createDocument, OWNERSHIP_LEVELS, USER_ROLES, type TokenDocument } from '@delve/shared';
import type { RegionNotice, RegionQuestion, TokenTexts } from '../protocol/index.js';
import { createMemoryTransportPair } from '../transport/index.js';
import { ClientStateEngine } from './clientEngine.js';
import { HostStateEngine } from './hostEngine.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** A hall everybody sees, a cave nobody has been to, and two players with a hero each. */
async function table() {
  const script = createDocument('RegionBehavior', { type: 'executeScript', source: 'secret()' });
  const token = (id: string) =>
    createDocument('Token', { id, name: id, actorId: id, actorLink: true });
  const hall = createDocument('Scene', {
    id: 'hall',
    active: true,
    tokens: [token('Ann'), token('Bob')],
    regions: [
      createDocument('Region', { id: 'trap', visibility: 'gm', behaviors: [script] }),
      createDocument('Region', { id: 'rune', visibility: 'always', behaviors: [script] }),
    ],
  });
  const cave = createDocument('Scene', { id: 'cave', active: false, navigation: false });
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Regions', activeSceneId: 'hall' }),
    gmUser: createDocument('User', { name: 'GM', role: USER_ROLES.GM }),
    batchWindowMs: 0,
  });
  for (const scene of [hall, cave]) host.upsertDocument('Scene', scene, { broadcast: false });
  const join = async (name: string) => {
    const pair = createMemoryTransportPair(name);
    host.attachPeer(pair.hostLink);
    const client = new ClientStateEngine({ auth: { displayName: name, authMethod: 'guest' } });
    await client.connect(pair.clientLink);
    const id = client.userId!;
    const ownership = { default: OWNERSHIP_LEVELS.NONE, users: { [id]: OWNERSHIP_LEVELS.OWNER } };
    host.upsertDocument('Actor', createDocument('Actor', { id: name, name, ownership }));
    const heard = {
      questions: [] as RegionQuestion[],
      notices: [] as RegionNotice[],
      texts: [] as TokenTexts[],
    };
    client.onRegionQuestion((question) => heard.questions.push(question));
    client.onRegionNotice((notice) => heard.notices.push(notice));
    client.onTokenTexts((texts) => heard.texts.push(texts));
    return { id, client, heard };
  };
  return { host, ann: await join('Ann'), bob: await join('Bob') };
}

const question: RegionQuestion = {
  id: 'q',
  kind: 'teleport',
  sceneId: 'hall',
  tokenId: 'Ann',
  options: [{ id: 'cave.in', label: '' }],
};
const notice: RegionNotice = { text: 'Холодно', journalEntryId: null, journalPageId: null };

describe('regions at the table', () => {
  it('keep what they do to themselves', async () => {
    const { ann } = await table();
    const { regions } = ann.client.getDocument('Scene', 'hall')!;
    expect(regions.map(({ id }) => id)).toEqual(['rune']);
    expect(JSON.stringify(regions)).not.toContain('secret');
  });

  it('ask the one who moves, and only their answer comes back', async () => {
    const { host, ann, bob } = await table();
    expect(host.askAboutRegion('nobody', question)).toBe(false);
    expect(host.askAboutRegion(ann.id, question)).toBe(true);
    await settle();
    expect(ann.heard.questions).toEqual([question]);
    expect(bob.heard.questions).toEqual([]);
  });

  it('take a player to another scene and bring them back', async () => {
    const { host, ann, bob } = await table();
    host.sendUserToScene(ann.id, 'cave');
    await settle();
    expect(host.sceneOfUser(ann.id)).toBe('cave');
    expect(ann.client.peekActiveScene()?.id).toBe('cave');
    expect(bob.client.peekActiveScene()?.id).toBe('hall');
    expect(bob.client.getDocument('Scene', 'cave') ?? null).toBeNull();

    // What is said there is not heard here
    host.announceRegion('cave', notice);
    host.announceRegion('hall', { ...notice, text: 'Тепло' });
    host.announceRegion('cave', { ...notice, text: 'Тайно' }, true);
    await settle();
    expect(ann.heard.notices.map(({ text }) => text)).toEqual(['Холодно']);
    expect(bob.heard.notices.map(({ text }) => text)).toEqual(['Тепло']);

    host.sendUserToScene(ann.id, null);
    await settle();
    expect(ann.client.peekActiveScene()?.id).toBe('hall');
    expect(ann.client.getDocument('Scene', 'cave') ?? null).toBeNull();
  });

  it('show a text to those it is for', async () => {
    const { host, ann, bob } = await table();
    const say = (text: string): TokenTexts => ({
      sceneId: 'hall',
      tokenId: 'Ann',
      entries: [{ kind: 'text', text }] as unknown as TokenTexts['entries'],
    });
    host.announceTokenTexts(say('Всем'), 'anyone');
    host.announceTokenTexts(say('Своим'), 'observer');
    await settle();
    expect(ann.heard.texts).toHaveLength(2);
    expect(bob.heard.texts).toHaveLength(1);
  });

  it('tell a walk of the GM from a token that was put elsewhere', async () => {
    const { host } = await table();
    const ways: unknown[] = [];
    host.onMutation(({ ways: way }) => ways.push(way?.get('Ann')));
    const move = (patch: Partial<TokenDocument>) => [{ id: 'Ann', patch }];
    host.patchTokensAsHost('hall', move({ x: 100 }));
    const walked = { waypoints: [{ x: 150, y: 0 }], forced: false };
    host.patchTokensAsHost('hall', move({ x: 200 }), new Map([['Ann', walked]]));
    expect(ways).toEqual([undefined, walked]);
  });
});
