import { describe, expect, it } from 'vitest';
import { OWNERSHIP_LEVELS, USER_ROLES, createDocument } from '../documents/index.js';
import {
  canControlToken,
  canCreateDocument,
  canEdit,
  canObserve,
  canView,
  filterCollectionForUser,
  filterDocumentForUser,
  resolveOwnership,
  stripSecretHtml,
  type AclUser,
} from './index.js';

const GM: AclUser = { id: 'u-gm', role: USER_ROLES.GM };
const ASSISTANT: AclUser = { id: 'u-asst', role: USER_ROLES.ASSISTANT };
const TRUSTED: AclUser = { id: 'u-trusted', role: USER_ROLES.TRUSTED };
const PLAYER_A: AclUser = { id: 'u-alice', role: USER_ROLES.PLAYER };
const PLAYER_B: AclUser = { id: 'u-bob', role: USER_ROLES.PLAYER };
const GUEST: AclUser = { id: 'u-guest', role: USER_ROLES.NONE };

describe('ACL Permissions & Host-Side Secret Filtering', () => {
  it('sends the part of an actor that the game system shows without ownership', () => {
    const actor = createDocument('Actor', {
      name: 'Hero',
      type: 'character',
      system: { secret: 'plan', level: 3 },
      ownership: {
        default: OWNERSHIP_LEVELS.LIMITED,
        users: {
          [PLAYER_A.id]: OWNERSHIP_LEVELS.OWNER,
          [TRUSTED.id]: OWNERSHIP_LEVELS.OBSERVER,
        },
      },
    });
    const calls: string[] = [];
    const context = {
      actorView: (doc: { system: Record<string, unknown> }, access: 'limited' | 'observer') => {
        calls.push(access);
        return { system: { level: doc.system.level }, items: [] };
      },
    };
    const seen = (user: AclUser, ctx = {}) =>
      filterDocumentForUser('Actor', actor, user, ctx)?.system;
    expect(seen(PLAYER_B, context)).toEqual({ level: 3 });
    expect(seen(TRUSTED, context)).toEqual({ level: 3 });
    expect(calls).toEqual(['limited', 'observer']);
    // Owners and the GM get everything; without a system a limited player gets nothing
    expect(seen(PLAYER_A, context)).toEqual(actor.system);
    expect(seen(GM, context)).toEqual(actor.system);
    expect(seen(PLAYER_B)).toEqual({});
  });

  it('resolves role hierarchy and ownership inheritance', () => {
    const parentOwnership = {
      default: OWNERSHIP_LEVELS.OBSERVER,
      users: { [PLAYER_A.id]: OWNERSHIP_LEVELS.OWNER },
    };
    const pageInherit = { default: OWNERSHIP_LEVELS.INHERIT, users: {} };
    const pageRestricted = {
      default: OWNERSHIP_LEVELS.NONE,
      users: { [PLAYER_A.id]: OWNERSHIP_LEVELS.OBSERVER },
    };

    expect(resolveOwnership(pageRestricted, GM, parentOwnership)).toBe(OWNERSHIP_LEVELS.OWNER);
    expect(resolveOwnership(pageRestricted, ASSISTANT, parentOwnership)).toBe(
      OWNERSHIP_LEVELS.OWNER,
    );
    expect(resolveOwnership(pageInherit, PLAYER_A, parentOwnership)).toBe(OWNERSHIP_LEVELS.OWNER);
    expect(resolveOwnership(pageInherit, PLAYER_B, parentOwnership)).toBe(
      OWNERSHIP_LEVELS.OBSERVER,
    );
    expect(resolveOwnership(pageRestricted, PLAYER_A, parentOwnership)).toBe(
      OWNERSHIP_LEVELS.OBSERVER,
    );
    expect(resolveOwnership(pageRestricted, PLAYER_B, parentOwnership)).toBe(OWNERSHIP_LEVELS.NONE);
    expect(resolveOwnership(pageInherit, GUEST, parentOwnership)).toBe(OWNERSHIP_LEVELS.NONE);

    const actor = createDocument('Actor', {
      name: 'Герой Алисы',
      ownership: {
        default: OWNERSHIP_LEVELS.LIMITED,
        users: { [PLAYER_A.id]: OWNERSHIP_LEVELS.OWNER },
      },
    });
    expect(canEdit(actor, PLAYER_A)).toBe(true);
    expect(canEdit(actor, PLAYER_B)).toBe(false);
    expect(canObserve(actor, PLAYER_B)).toBe(false);
    expect(canView(actor, PLAYER_B)).toBe(true);

    const visibleToken = createDocument('Token', { actorId: actor.id, hidden: false });
    const hiddenToken = createDocument('Token', { actorId: actor.id, hidden: true });
    expect(canControlToken(visibleToken, actor, PLAYER_A)).toBe(true);
    expect(canControlToken(visibleToken, actor, PLAYER_B)).toBe(false);
    expect(canControlToken(hiddenToken, actor, PLAYER_A)).toBe(false);
    expect(canControlToken(hiddenToken, actor, GM)).toBe(true);

    expect(canCreateDocument('Scene', GM)).toBe(true);
    expect(canCreateDocument('Scene', PLAYER_A)).toBe(false);
    expect(canCreateDocument('Actor', TRUSTED)).toBe(true);
    expect(canCreateDocument('Actor', PLAYER_A)).toBe(false);
    expect(canCreateDocument('ChatMessage', PLAYER_A)).toBe(true);
    expect(canCreateDocument('ChatMessage', GUEST)).toBe(false);
  });

  it('strips Foundry & Delve secret HTML blocks safely even with nested tags', () => {
    const html = [
      '<p>Публичный текст</p>',
      '<section class="secret"><h2>Тайна</h2><section>Вложенная секция</section></section>',
      '<div data-secret="true"><div class="inner">Секрет Delve</div></div>',
      '<div data-delve-secret>Скрытый абзац</div>',
      '<aside class="box gm-only">Заметка мастера</aside>',
      '<p>Конец статьи</p>',
    ].join('\n');

    const cleaned = stripSecretHtml(html);
    expect(cleaned).toContain('Публичный текст');
    expect(cleaned).toContain('Конец статьи');
    expect(cleaned).not.toContain('Тайна');
    expect(cleaned).not.toContain('Вложенная секция');
    expect(cleaned).not.toContain('Секрет Delve');
    expect(cleaned).not.toContain('Скрытый абзац');
    expect(cleaned).not.toContain('Заметка мастера');
  });

  it('isolates Scene secrets: hidden tokens, closed secret doors, hidden lights/notes, and GM regions', () => {
    const secretJournal = createDocument('JournalEntry', {
      name: 'Секрет мастера',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    const publicJournal = createDocument('JournalEntry', {
      name: 'Объявление',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    });
    const aliceActor = createDocument('Actor', {
      name: 'Алиса',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [PLAYER_A.id]: OWNERSHIP_LEVELS.OWNER },
      },
    });

    const scene = createDocument('Scene', {
      name: 'Подземелье',
      active: true,
      gmNotes: 'Босс появится на 3 раунде',
      flags: { __gm: { trapDc: 25 }, core: { mood: 'dark' } },
      tokens: [
        createDocument('Token', {
          name: 'Алиса',
          actorId: aliceActor.id,
          hidden: false,
          gmNotes: 'Секрет на токене',
          auras: [
            { id: 'a1', name: 'Публичная', visibility: 'all' },
            { id: 'a2', name: 'Только владелец', visibility: 'owner' },
            { id: 'a3', name: 'Только мастер', visibility: 'gm' },
            {
              id: 'a4',
              name: 'Ужас',
              visibility: 'gm',
              traits: ['fear'],
              systemSlug: 'dread',
              color: '#ff0000',
              look: { border: { color: '#ff0000' }, texture: { src: 'dread.webp' } },
            },
          ],
        }),
        createDocument('Token', { name: 'Скрытый ассасин', hidden: true }),
      ],
      walls: [
        createDocument('Wall', { door: 'secret', ds: 'closed', doorSound: 'stone-grind.ogg' }),
        createDocument('Wall', { door: 'secret', ds: 'open' }),
        createDocument('Wall', { door: 'door', ds: 'locked' }),
      ],
      lights: [
        createDocument('AmbientLight', { hidden: false }),
        createDocument('AmbientLight', { hidden: true }),
      ],
      sounds: [
        createDocument('AmbientSound', { hidden: false }),
        createDocument('AmbientSound', { hidden: true }),
      ],
      tiles: [createDocument('Tile', { hidden: false }), createDocument('Tile', { hidden: true })],
      drawings: [
        createDocument('Drawing', { hidden: false }),
        createDocument('Drawing', { hidden: true }),
      ],
      templates: [
        createDocument('MeasuredTemplate', { hidden: false }),
        createDocument('MeasuredTemplate', { hidden: true }),
      ],
      notes: [
        createDocument('Note', { entryId: publicJournal.id, hidden: false }),
        createDocument('Note', { entryId: secretJournal.id, hidden: false }),
        createDocument('Note', { entryId: publicJournal.id, hidden: true }),
      ],
      regions: [
        createDocument('Region', { name: 'Скрытая ловушка', visibility: 'gm' }),
        createDocument('Region', {
          name: 'Болото',
          visibility: 'always',
          behaviors: [
            createDocument('RegionBehavior', { type: 'movementCost', multiplier: 2 }),
            createDocument('RegionBehavior', { type: 'notify', message: 'GM alert', gmOnly: true }),
            createDocument('RegionBehavior', { type: 'executeMacro', script: 'secretApi()' }),
          ],
        }),
      ],
    });

    const ctx = {
      actorsById: new Map([[aliceActor.id, aliceActor]]),
      journalsById: new Map([
        [secretJournal.id, secretJournal],
        [publicJournal.id, publicJournal],
      ]),
    };

    const forAlice = filterDocumentForUser('Scene', scene, PLAYER_A, ctx)!;
    const forBob = filterDocumentForUser('Scene', scene, PLAYER_B, ctx)!;
    const forGm = filterDocumentForUser('Scene', scene, GM, ctx)!;

    // GM sees everything
    expect(forGm.tokens).toHaveLength(2);
    expect(forGm.walls[0]?.door).toBe('secret');
    expect(forGm.regions).toHaveLength(2);
    expect(forGm.gmNotes).toBe('Босс появится на 3 раунде');

    // Hidden token physically absent for players
    expect(forAlice.tokens).toHaveLength(1);
    expect(forAlice.tokens[0]?.name).toBe('Алиса');
    expect(forAlice.tokens[0]?.gmNotes).toBe('');
    expect(forAlice.tokens[0]?.auras.map((a) => a.id)).toEqual(['a1', 'a2', 'aura-picture-3']);
    // Bob is not owner
    expect(forBob.tokens[0]?.auras.map((a) => a.id)).toEqual(['a1', 'aura-picture-3']);
    // Of an aura of the GM the players get the picture, and nothing that tells what it does
    const picture = forBob.tokens[0]!.auras[1]!;
    expect(picture.look).toMatchObject({ border: null, texture: { src: 'dread.webp' } });
    expect(JSON.stringify(picture)).not.toMatch(/Ужас|fear|dread(?!\.webp)|ff0000/);

    // Closed secret door disguised as ordinary wall; open secret door remains visible
    expect(forAlice.walls[0]?.door).toBe('none');
    expect(forAlice.walls[0]?.doorSound).toBeNull();
    expect(forAlice.walls[1]?.door).toBe('secret');
    expect(forAlice.walls[2]?.door).toBe('door');

    // Hidden embedded docs stripped
    expect(forAlice.lights).toHaveLength(1);
    expect(forAlice.sounds).toHaveLength(1);
    expect(forAlice.tiles).toHaveLength(1);
    expect(forAlice.drawings).toHaveLength(1);
    expect(forAlice.templates).toHaveLength(1);
    expect(forAlice.notes).toHaveLength(1); // Only publicJournal non-hidden note
    expect(forAlice.notes[0]?.entryId).toBe(publicJournal.id);

    // GM region removed; visible region strips gmOnly notify & macro script
    expect(forAlice.regions).toHaveLength(1);
    expect(forAlice.regions[0]?.behaviors).toHaveLength(2);
    const macroBehavior = forAlice.regions[0]?.behaviors.find((b) => b.type === 'executeMacro');
    expect(macroBehavior?.type === 'executeMacro' ? macroBehavior.script : 'x').toBe('');

    // GM notes & GM flags stripped, original scene untouched
    expect(forAlice.gmNotes).toBe('');
    expect(forAlice.flags.__gm).toBeUndefined();
    expect(forAlice.flags.core).toEqual({ mood: 'dark' });
    expect(scene.tokens).toHaveLength(2);
    expect(scene.walls[0]?.door).toBe('secret');
  });

  it('strips secret disposition tokens and private enemy delta/statusEffects on host for non-owners', () => {
    const goblin = createDocument('Actor', {
      name: 'Гоблин',
      type: 'npc',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    const scene = createDocument('Scene', {
      active: true,
      tokens: [
        createDocument('Token', {
          name: 'Гоблин-воин',
          actorId: goblin.id,
          disposition: 'hostile',
          statusEffects: ['frightened:2'],
          delta: {
            items: [{ id: 'i1', name: 'Тайный яд' }],
            system: {
              attributes: { hp: { value: 6, max: 12, temp: 2 }, ac: 19 },
              secretNote: 'boss minion',
            },
          },
        }),
        createDocument('Token', {
          name: 'Скрытая ловушка',
          disposition: 'secret',
          statusEffects: ['off-guard'],
          delta: { system: { hp: { value: 50, max: 50 } } },
        }),
      ],
    });

    const filtered = filterDocumentForUser('Scene', scene, PLAYER_A, {
      actorsById: new Map([[goblin.id, goblin]]),
      tokenPrivacy: { enemyHealthMode: 'estimate', enemyConditionsVisibility: 'gm' },
    })!;

    // Enemy token has secret items/AC/conditions stripped and HP quantized to percentage!
    const foe = filtered.tokens[0]!;
    expect(foe.statusEffects).toEqual([]);
    expect((foe.delta as Record<string, unknown>).items).toBeUndefined();
    expect(
      ((foe.delta as Record<string, unknown>).system as Record<string, Record<string, unknown>>)
        ?.attributes?.ac,
    ).toBeUndefined();
    expect(
      ((foe.delta as Record<string, unknown>).system as Record<string, Record<string, unknown>>)
        ?.attributes?.hp,
    ).toEqual({ value: 50, max: 100, temp: 0 });

    // Secret disposition token has name, statuses, delta, bars, and auras completely stripped!
    const sec = filtered.tokens[1]!;
    expect(sec.name).toBe('');
    expect(sec.statusEffects).toEqual([]);
    expect(sec.delta).toEqual({});
  });

  it('shows what a token changed in its actor the way the game system shows the actor', () => {
    const actor = createDocument('Actor', {
      name: 'Troll',
      type: 'npc',
      items: [createDocument('Item', { name: 'Bless', type: 'effect' }, { id: 'bless' })],
      ownership: {
        default: OWNERSHIP_LEVELS.LIMITED,
        users: { [TRUSTED.id]: OWNERSHIP_LEVELS.OBSERVER },
      },
    });
    const curse = createDocument('Item', {
      name: 'Curse',
      type: 'effect',
      gmNotes: 'from the hag',
    });
    const club = createDocument('Item', { name: 'Club', type: 'weapon' });
    const token = createDocument('Token', {
      actorId: actor.id,
      disposition: 'hostile',
      delta: {
        system: { note: 'told', plan: 'secret', attributes: { ac: 30, hp: { value: 4, max: 8 } } },
        items: [curse, club],
        deletedItemIds: ['bless', 'knife'],
      },
    });
    const context = {
      actorsById: new Map([[actor.id, actor]]),
      actorView: (
        { system, items }: Pick<typeof actor, 'system' | 'items'>,
        access: 'limited' | 'observer',
        options?: { hidesConditions?: boolean },
      ) => ({
        system: access === 'limited' ? { note: system.note } : { ...system, plan: undefined },
        items: options?.hidesConditions ? [] : items.filter((it) => it.type === 'effect'),
      }),
    };
    const scene = createDocument('Scene', { active: true, tokens: [token] });
    const seen = (user: AclUser, privacy = {}) =>
      filterDocumentForUser('Scene', scene, user, { ...context, tokenPrivacy: privacy })!.tokens[0]!
        .delta as Record<string, never>;

    const limited = seen(PLAYER_A, { enemyHealthMode: 'estimate' });
    expect(limited).toMatchObject({
      system: { note: 'told', attributes: { hp: { value: 50, max: 100 } } },
      items: [{ name: 'Curse', gmNotes: '' }],
      deletedItemIds: ['bless'],
    });
    expect(JSON.stringify(limited)).not.toMatch(/secret|Club|knife|"ac"|hag/);
    expect(seen(PLAYER_A, { enemyConditionsVisibility: 'gm' })).not.toHaveProperty('items');

    // An observer gets everything but what the system keeps from the others
    const observed = seen(TRUSTED);
    expect(observed).toMatchObject({ system: { note: 'told', attributes: { ac: 30 } } });
    expect(observed).toMatchObject({ items: [{ name: 'Curse', gmNotes: '' }] });
    expect(JSON.stringify(observed)).not.toMatch(/secret|hag|Club/);
    // A system that leaves the whole actor to its observers leaves the changes of a token too
    const whole = filterDocumentForUser('Scene', scene, TRUSTED, {
      ...context,
      actorView: () => null,
    })!.tokens[0]!.delta;
    expect(whole['items']).toHaveLength(2);

    // Without any access nothing but the health is known
    actor.ownership = { default: OWNERSHIP_LEVELS.NONE, users: {} };
    expect(Object.keys(seen(PLAYER_A))).toEqual(['system']);
  });

  it('uses the ally settings for friendly tokens and never rounds a wound away', () => {
    const hp = (value: number) => ({
      system: { attributes: { hp: { value, max: 300, temp: 0 } } },
    });
    const scene = createDocument('Scene', {
      active: true,
      tokens: [
        createDocument('Token', {
          disposition: 'friendly',
          statusEffects: ['prone'],
          delta: hp(7),
        }),
        createDocument('Token', { disposition: 'hostile', delta: hp(299) }),
        createDocument('Token', { disposition: 'hostile', delta: hp(1) }),
        createDocument('Token', { disposition: 'hostile', delta: hp(0) }),
      ],
    });
    const { tokens } = filterDocumentForUser('Scene', scene, PLAYER_A, {
      tokenPrivacy: {
        allyHealthMode: 'numbers',
        allyConditionsVisibility: 'gm',
        enemyHealthMode: 'bar',
        enemyConditionsVisibility: 'all',
      },
    })!;
    const values = tokens.map((t) => (t.delta as ReturnType<typeof hp>).system.attributes.hp.value);
    expect(values).toEqual([7, 99, 1, 0]);
    expect(tokens[0]!.statusEffects).toEqual([]);
  });

  it('gives the item inside of a card only to those who press its buttons', () => {
    const hero = createDocument('Actor', {
      name: 'Hero',
      type: 'character',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: { [PLAYER_A.id]: 3 } },
    });
    const msg = createDocument('ChatMessage', {
      author: GM.id,
      speaker: { scene: null, actor: hero.id, token: null, alias: hero.name },
      flags: { delve: { itemId: 's-spell', item: { id: 's-spell', name: 'Fear' } } },
    });
    const seen = (user: typeof GM) =>
      filterDocumentForUser('ChatMessage', msg, user, { actorsById: new Map([[hero.id, hero]]) })!
        .flags['delve'];
    expect(seen(PLAYER_A)).toHaveProperty('item');
    expect(seen(GM)).toHaveProperty('item');
    expect(seen(PLAYER_B)).toEqual({ itemId: 's-spell' });
    expect(msg.flags['delve']).toHaveProperty('item');
  });

  it('enforces ChatMessage privacy for public, gmroll, blindroll, selfroll, and whispers', () => {
    const blindMsg = createDocument('ChatMessage', {
      author: PLAYER_A.id,
      rollMode: 'blindroll',
      blind: true,
      flavor: 'Проверка Скрытности',
      content: 'Выпало 19!',
      rolls: [{ total: 19 }],
    });

    const blindForGm = filterDocumentForUser('ChatMessage', blindMsg, GM)!;
    expect(blindForGm.rolls).toHaveLength(1);
    expect(blindForGm.blindRedacted).toBe(false);

    const blindForAlice = filterDocumentForUser('ChatMessage', blindMsg, PLAYER_A)!;
    expect(blindForAlice.blindRedacted).toBe(true);
    expect(blindForAlice.rolls).toEqual([]);
    expect(blindForAlice.content).toBe('');
    expect(blindForAlice.flavor).toBe('Проверка Скрытности');

    expect(filterDocumentForUser('ChatMessage', blindMsg, PLAYER_B)).toBeNull();

    const selfMsg = createDocument('ChatMessage', {
      author: PLAYER_A.id,
      rollMode: 'selfroll',
      content: 'Мой личный бросок',
    });
    expect(filterDocumentForUser('ChatMessage', selfMsg, PLAYER_A)).not.toBeNull();
    expect(filterDocumentForUser('ChatMessage', selfMsg, GM)).toBeNull();
    expect(filterDocumentForUser('ChatMessage', selfMsg, PLAYER_B)).toBeNull();

    const gmMsg = createDocument('ChatMessage', {
      author: PLAYER_A.id,
      rollMode: 'gmroll',
      content: 'Мастеру на ушко',
    });
    expect(filterDocumentForUser('ChatMessage', gmMsg, GM)).not.toBeNull();
    expect(filterDocumentForUser('ChatMessage', gmMsg, PLAYER_A)).not.toBeNull();
    expect(filterDocumentForUser('ChatMessage', gmMsg, PLAYER_B)).toBeNull();

    const whisperMsg = createDocument('ChatMessage', {
      author: PLAYER_A.id,
      rollMode: 'public',
      whisper: [PLAYER_B.id],
      content: 'Шёпот Бобу',
    });
    expect(filterDocumentForUser('ChatMessage', whisperMsg, PLAYER_A)).not.toBeNull();
    expect(filterDocumentForUser('ChatMessage', whisperMsg, PLAYER_B)).not.toBeNull();
    expect(filterDocumentForUser('ChatMessage', whisperMsg, TRUSTED)).toBeNull();
    expect(filterDocumentForUser('ChatMessage', whisperMsg, GM)).toBeNull();
    const damageReport = { ...whisperMsg, rolls: [{ cardOnly: true }] };
    expect(filterDocumentForUser('ChatMessage', damageReport, GM)).not.toBeNull();
  });

  it('strips derived damage mechanics of a hidden speaker but keeps public results and authored text', () => {
    const closed = createDocument('Actor', {
      name: 'Closed NPC',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    const observer = createDocument('Actor', {
      name: 'Observed NPC',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [PLAYER_A.id]: OWNERSHIP_LEVELS.OBSERVER },
      },
    });
    const card = (actorId: string, rolls: Record<string, unknown>[]) =>
      createDocument('ChatMessage', {
        author: GM.id,
        rollMode: 'public',
        speaker: { scene: null, actor: actorId, token: null, alias: 'NPC' },
        content: '<p>@Damage[(@actor.level)d6[fire]]</p><p>@Damage[2d6[cold]]</p>',
        flags: {
          delve: { itemId: 'npc-spell', rank: 4, item: { id: 'npc-spell', type: 'spell' } },
        },
        rolls,
      });
    const mechanics = {
      cardOnly: true,
      kind: 'attack',
      formula: '1d20 + 5',
      damageFormula: '{5d6[fire]}',
      damageType: 'fire',
      damageRef: {
        source: 'spell',
        item: 'npc-spell',
        rank: 4,
        link: {
          params: { value: '(@actor.level)d6[fire]' },
          actorId: closed.id,
          itemId: 'npc-spell',
        },
      },
      damageKinds: ['damage'],
      damageBreakdown: ['5d6 Fire'],
    };
    const context = {
      actorsById: new Map([
        [closed.id, closed],
        [observer.id, observer],
      ]),
    };

    const hidden = filterDocumentForUser(
      'ChatMessage',
      card(closed.id, [mechanics]),
      PLAYER_A,
      context,
    )!;
    const hiddenRoll = hidden.rolls[0] as Record<string, unknown>;
    expect(hiddenRoll).not.toHaveProperty('damageFormula');
    expect(hiddenRoll).not.toHaveProperty('damageType');
    expect(hiddenRoll).not.toHaveProperty('damageRef');
    expect(hiddenRoll).not.toHaveProperty('damageKinds');
    expect(hiddenRoll).not.toHaveProperty('damageBreakdown');
    expect(hiddenRoll['formula']).toBe('1d20 + 5');
    expect(hidden.content).toBe('<p>@Damage[(@actor.level)d6[fire]]</p><p>@Damage[2d6[cold]]</p>');
    expect(hidden.flags['delve']).not.toHaveProperty('rank');
    expect(hidden.flags['delve']).not.toHaveProperty('item');

    const seen = filterDocumentForUser(
      'ChatMessage',
      card(observer.id, [mechanics]),
      PLAYER_A,
      context,
    )!;
    expect(seen.rolls[0]).toMatchObject({
      damageFormula: '{5d6[fire]}',
      damageType: 'fire',
      damageKinds: ['damage'],
      damageRef: { source: 'spell', item: 'npc-spell', rank: 4 },
    });
    expect(seen.flags['delve']).toHaveProperty('rank', 4);
    // A performed public damage roll keeps its result and roll formula: only future card mechanics go.
    const rolled = card(closed.id, [
      {
        kind: 'damage',
        formula: '{(5d6)[fire]}',
        total: 17,
        damage: { total: 17, parts: [{ type: 'fire', total: 17, kinds: ['damage'] }] },
      },
    ]);
    const result = filterDocumentForUser('ChatMessage', rolled, PLAYER_A, context)!;
    expect(result.rolls[0]).toMatchObject({
      formula: '{(5d6)[fire]}',
      total: 17,
      damage: { total: 17, parts: [{ type: 'fire', total: 17, kinds: ['damage'] }] },
    });
  });

  it('keeps the breakdown, the result and the notes of a roll from those who must not know them', () => {
    const lich = createDocument('Actor', { name: 'Lich', ownership: { default: 0, users: {} } });
    const hero = createDocument('Actor', {
      name: 'Hero',
      ownership: { default: 0, users: { [PLAYER_A.id]: 3 } },
    });
    const rollOf = (actor: typeof lich, user: typeof GM, more: Record<string, unknown> = {}) => {
      const msg = createDocument('ChatMessage', {
        author: GM.id,
        rollMode: 'public',
        speaker: { scene: null, actor: actor.id, token: null, alias: actor.name },
        rolls: [
          {
            kind: 'attack',
            formula: '2d20kh1 + 31',
            breakdown: '2d20kh1 [4, 9] + 31',
            total: 40,
            terms: [{ total: 9 }],
            modifiers: [{ label: 'Profane', modifier: 31 }],
            edits: { on: ['profane'] },
            breakdownHidden: true,
            dc: 38,
            dcHidden: true,
            dcInfo: { label: 'AC', preadjusted: 40 },
            degreeOfSuccess: 'success',
            outcome: { lines: ['Hit'] },
            notes: [
              { text: 'all' },
              { text: 'mine', visibility: 'owner' },
              { text: 'gm', visibility: 'gm' },
            ],
            source: { notes: [{ text: 'gm' }] },
            spentItems: ['x'],
            ...more,
          },
        ],
      });
      const actorsById = new Map([lich, hero].map((a) => [a.id, a]));
      return filterDocumentForUser('ChatMessage', msg, user, { actorsById })!.rolls[0] as Record<
        string,
        unknown
      >;
    };
    const seen = rollOf(lich, PLAYER_A);
    expect(seen).toMatchObject({
      formula: '2d20kh1 + ??',
      total: 40,
      degreeOfSuccess: 'success',
      notes: [{ text: 'all' }],
    });
    expect(JSON.stringify(seen)).not.toMatch(/31|Profane|preadjusted|breakdown|source|spent/);
    expect(rollOf(lich, PLAYER_A, { kind: 'damage', formula: '4d6 + 31' })['formula']).toBe('???');

    const damage = {
      kind: 'damage',
      formula: '(4d6 + 31)[fire]',
      damageFormula: '4d6',
      damageBreakdown: ['Hidden Rage +31'],
      damage: {
        total: 45,
        parts: [
          {
            type: 'fire',
            formula: '4d6 + 31',
            total: 45,
            undoubled: 45,
            precision: 7,
            kinds: ['damage'],
            dice: [{ faces: 6 }],
          },
          {
            type: 'bleed',
            persistent: true,
            formula: '1d8',
            total: 0,
            kinds: ['damage'],
            dice: [],
          },
        ],
      },
    };
    const hurt = rollOf(lich, PLAYER_A, damage);
    expect(hurt['damage']).toEqual({
      total: 45,
      parts: [
        { type: 'fire', total: 45, kinds: ['damage'] },
        { type: 'bleed', persistent: true, total: 0, kinds: ['damage'], formula: '1d8' },
      ],
    });
    expect(JSON.stringify(hurt)).not.toMatch(/31|4d6|precision|Rage/);
    expect(rollOf(hero, PLAYER_A, damage)).toMatchObject(damage);

    const own = rollOf(hero, PLAYER_A);
    expect(own).toMatchObject({
      formula: '2d20kh1 + 31',
      modifiers: [{ label: 'Profane', modifier: 31 }],
    });
    expect((own['notes'] as { text: string }[]).map((n) => n.text)).toEqual(['all', 'mine']);
    expect(rollOf(lich, GM)).toMatchObject({
      formula: '2d20kh1 + 31',
      dc: 38,
      breakdownHidden: true,
    });

    const buttons = {
      footer: ['Item 2'],
      footerHidden: true,
      actions: [
        { label: 'Save', actionId: 'save', bySelected: true, dc: 30, dcHidden: true },
        { label: 'Attack', actionId: 'attack' },
      ],
    };
    // Somebody else gets the saving throw only, and nobody but the GM the price of an unknown item
    expect(rollOf(lich, PLAYER_A, buttons)['actions']).toEqual([
      { label: 'Save', actionId: 'save', bySelected: true },
    ]);
    expect(rollOf(hero, PLAYER_A, buttons)['actions']).toHaveLength(2);
    expect(rollOf(hero, PLAYER_A, buttons)['footer']).toBeUndefined();
    expect(rollOf(hero, PLAYER_A, { ...buttons, footerHidden: false })['footer']).toEqual([
      'Item 2',
    ]);
    expect(rollOf(lich, GM, buttons)['footer']).toEqual(['Item 2']);

    const secret = rollOf(hero, PLAYER_A, { resultHidden: true });
    expect(Object.keys(secret)).not.toEqual(expect.arrayContaining(['degreeOfSuccess']));
    expect(secret['outcome']).toBeUndefined();
  });

  it('filters Actors, Journals, Cards, Combat, FogExploration, and User credentials', () => {
    const npc = createDocument('Actor', {
      name: 'Лич',
      type: 'npc',
      system: { hp: 300, secretWeakness: 'phylactery' },
      gmNotes: 'Прячет филактерию в склепе',
      ownership: { default: OWNERSHIP_LEVELS.LIMITED, users: {} },
    });
    const limitedNpc = filterDocumentForUser('Actor', npc, PLAYER_A)!;
    expect(limitedNpc.name).toBe('Лич');
    expect(limitedNpc.system).toEqual({});
    expect(limitedNpc.gmNotes).toBe('');

    const journal = createDocument('JournalEntry', {
      name: 'Хроника',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      pages: [
        createDocument('JournalPage', {
          type: 'text',
          name: 'Глава 1',
          content: '<p>Открыто</p><section class="secret">Секрет</section>',
          secretHtml: '<p>Только мастеру</p>',
        }),
        createDocument('JournalPage', {
          type: 'text',
          name: 'Секретная глава',
          ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
          content: '<p>Не должно утечь</p>',
        }),
      ],
    });
    const filteredJournal = filterDocumentForUser('JournalEntry', journal, PLAYER_A)!;
    expect(filteredJournal.pages).toHaveLength(1);
    const page0 = filteredJournal.pages[0]!;
    expect(page0.type === 'text' ? page0.content : '').toBe('<p>Открыто</p>');
    expect(page0.type === 'text' ? page0.secretHtml : 'x').toBe('');

    const hand = createDocument('Cards', {
      name: 'Рука Алисы',
      type: 'hand',
      ownership: {
        default: OWNERSHIP_LEVELS.LIMITED,
        users: { [PLAYER_A.id]: OWNERSHIP_LEVELS.OWNER },
      },
      cards: [createDocument('Card', { name: 'Туз пик', suit: 'spades', value: 14 })],
    });
    expect(filterDocumentForUser('Cards', hand, PLAYER_A)!.cards[0]?.name).toBe('Туз пик');
    expect(filterDocumentForUser('Cards', hand, PLAYER_B)!.cards[0]?.name).toBe('');

    const combat = createDocument('Combat', {
      combatants: [
        createDocument('Combatant', { name: 'Алиса', hidden: false }),
        createDocument('Combatant', { name: 'Невидимый враг', hidden: true }),
      ],
    });
    expect(filterDocumentForUser('Combat', combat, PLAYER_A)!.combatants).toHaveLength(1);
    const [alice, hidden] = combat.combatants;
    const fight = { ...combat, started: true, round: 1, combatants: [hidden!, alice!] };
    const turnFor = (turn: number) =>
      filterDocumentForUser('Combat', { ...fight, turn }, PLAYER_A)!.turn;
    expect(turnFor(0)).toBeNull();
    expect(turnFor(1)).toBe(0);

    const aliceFog = createDocument('FogExploration', {
      sceneId: 's1',
      userId: PLAYER_A.id,
      shared: false,
      explored: 'abc',
    });
    const sharedFog = createDocument('FogExploration', {
      sceneId: 's1',
      userId: null,
      shared: true,
      explored: 'xyz',
    });
    expect(filterCollectionForUser('FogExploration', [aliceFog, sharedFog], PLAYER_B)).toHaveLength(
      1,
    );

    const fullUser = createDocument('User', {
      id: PLAYER_A.id,
      name: 'Алиса',
      email: 'alice@example.com',
      passwordHash: 'argon2-secret',
      sessionToken: 'tok-secret',
    });
    const userSeenBySelf = filterDocumentForUser('User', fullUser, PLAYER_A)!;
    expect(userSeenBySelf.passwordHash).toBeNull();
    expect(userSeenBySelf.sessionToken).toBeNull();
    expect(userSeenBySelf.email).toBe('alice@example.com');

    const userSeenByBob = filterDocumentForUser('User', fullUser, PLAYER_B)!;
    expect(userSeenByBob.email).toBeNull();
    expect(userSeenByBob.passwordHash).toBeNull();
  });

  it('filters Item, CompendiumPack, Setting, RollTable, Macro, Playlist, and inactive Scenes', () => {
    const inactivePrivateScene = createDocument('Scene', {
      name: 'Секретная арена',
      active: false,
      navigation: false,
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    expect(filterDocumentForUser('Scene', inactivePrivateScene, PLAYER_A)).toBeNull();
    expect(filterDocumentForUser('Scene', inactivePrivateScene, GM)).not.toBeNull();

    const item = createDocument('Item', {
      name: 'Клинок тьмы',
      system: { cursed: true },
      gmNotes: 'Проклят',
      ownership: {
        default: OWNERSHIP_LEVELS.LIMITED,
        users: { [PLAYER_A.id]: OWNERSHIP_LEVELS.OBSERVER },
      },
    });
    expect(filterDocumentForUser('Item', item, PLAYER_B)?.system).toEqual({});
    expect(filterDocumentForUser('Item', item, PLAYER_A)?.system).toEqual({ cursed: true });
    expect(filterDocumentForUser('Item', item, PLAYER_A)?.gmNotes).toBe('');

    const privatePack = createDocument('CompendiumPack', {
      label: 'Секреты кампании',
      documentType: 'Actor',
      private: true,
    });
    expect(filterDocumentForUser('CompendiumPack', privatePack, PLAYER_A)).toBeNull();
    expect(filterDocumentForUser('CompendiumPack', privatePack, GM)).not.toBeNull();

    const worldSetting = createDocument('Setting', {
      namespace: 'core',
      key: 'theme',
      scope: 'world',
      value: 'dark',
    });
    const userSetting = createDocument('Setting', {
      namespace: 'core',
      key: 'volume',
      scope: 'user',
      userId: PLAYER_A.id,
      value: 0.7,
    });
    expect(filterDocumentForUser('Setting', worldSetting, PLAYER_B)).not.toBeNull();
    expect(filterDocumentForUser('Setting', userSetting, PLAYER_A)).not.toBeNull();
    expect(filterDocumentForUser('Setting', userSetting, PLAYER_B)).toBeNull();
    expect(filterDocumentForUser('Setting', userSetting, GM)).not.toBeNull();

    const secretTable = createDocument('RollTable', {
      name: 'Тайные находки',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    const publicMacro = createDocument('Macro', {
      name: 'Бросок инициативы',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    });
    const publicPlaylist = createDocument('Playlist', {
      name: 'Бой',
      ownership: { default: OWNERSHIP_LEVELS.LIMITED, users: {} },
    });
    expect(filterDocumentForUser('RollTable', secretTable, PLAYER_A)).toBeNull();
    expect(filterDocumentForUser('Macro', publicMacro, PLAYER_A)).not.toBeNull();
    expect(filterDocumentForUser('Playlist', publicPlaylist, PLAYER_A)).not.toBeNull();
  });
});
