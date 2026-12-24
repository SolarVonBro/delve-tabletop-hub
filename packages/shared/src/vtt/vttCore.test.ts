import { describe, expect, it } from 'vitest';
import { DiceEngine, SeededRandomSource } from '../dice/index.js';
import { OWNERSHIP_LEVELS, USER_ROLES, createDocument } from '../documents/index.js';
import {
  AudioPlaylistController,
  CardsController,
  ChatController,
  CombatTrackerEngine,
  DelveMusicRoomController,
  FolderTreeManager,
  GamePauseController,
  GlobalSearchIndex,
  HotbarManager,
  HotkeyManager,
  JournalController,
  MacroController,
  RollTableController,
  SceneNavController,
  WindowManager,
  buildJournalToc,
  enrichJournalHtml,
  evaluateAmbientSounds,
  type ChatBubbleEvent,
  type SearchableEntry,
} from './index.js';

// Wall-clock budgets hold on a dev machine; shared CI runners are slower and noisy.
const PERF_SLACK = process.env.CI ? 4 : 1;

describe('Phase 6 — Core VTT Tools (Combat, Chat, Journals, Tables, Cards, Macros, Search, Audio, Workspace)', () => {
  it('rolls initiative only for those without it, and takes it back from everybody', () => {
    const tracker = new CombatTrackerEngine();
    const { id } = tracker.createCombat({ activate: true });
    tracker.addCombatant(id, { name: 'Ronan', initiative: 15, isNpc: false });
    tracker.addCombatant(id, { name: 'Mira', isNpc: false });
    tracker.addCombatant(id, { name: 'Ogre', isNpc: true });
    const missing = (target?: 'all' | 'npcs') =>
      tracker.combatantsWithoutInitiative(id, target).map(({ name }) => name).sort();
    expect(missing()).toEqual(['Mira', 'Ogre']);
    expect(missing('npcs')).toEqual(['Ogre']);
    tracker.startCombat(id);
    expect(tracker.getCurrentCombatant(id)?.name).toBe('Ronan');
    tracker.resetInitiative(id);
    expect(missing()).toHaveLength(3);
    expect(tracker.getCurrentCombatant(id)?.name).toBe('Ronan');
  });

  it('runs multi-encounter Combat Tracker with PF2e tie-breakers, Delay/Resume, drag reorder, and all 5 lifecycle hooks', () => {
    const tracker = new CombatTrackerEngine({ tieBreaker: 'npc-first' });
    const events: string[] = [];

    tracker.on('onCombatStart', (e) => events.push(`start:r${e.round}`));
    tracker.on('onRoundStart', (e) => events.push(`round:r${e.round}`));
    tracker.on('onTurnStart', (e) => events.push(`turnStart:${e.combatant?.name}`));
    tracker.on('onTurnEnd', (e) => events.push(`turnEnd:${e.combatant?.name}`));
    tracker.on('onCombatEnd', () => events.push('end'));

    const c1 = tracker.createCombat({ sceneId: 'scene_1', activate: true });
    const c2 = tracker.createCombat({ sceneId: null, activate: false });
    expect(tracker.listCombats()).toHaveLength(2);
    expect(tracker.getActiveCombat()?.id).toBe(c1.id);
    expect(c2.sceneId).toBeNull();

    const pc = tracker.addCombatant(c1.id, { name: 'Элара', initiative: 15, isNpc: false });
    const npc = tracker.addCombatant(c1.id, { name: 'Гоблин-шаман', initiative: 15, isNpc: true });
    const boss = tracker.addCombatant(c1.id, { name: 'Огр', initiative: 10, isNpc: true });

    // Tie at 15 -> NPC wins tie under PF2e npc-first tie-breaker
    const started = tracker.startCombat(c1.id);
    expect(started.combatants.map((x) => x.id)).toEqual([npc.id, pc.id, boss.id]);
    expect(started.round).toBe(1);
    expect(started.turn).toBe(0);

    // NPC delays turn -> moves to PC immediately
    const afterDelay = tracker.delayTurn(c1.id, npc.id);
    expect(afterDelay.combatants[0]?.delayed).toBe(true);
    expect(afterDelay.turn).toBe(1);

    // Mark boss defeated -> nextTurn skips boss and wraps to Round 2
    tracker.toggleDefeated(c1.id, boss.id, true);
    const r2 = tracker.nextTurn(c1.id);
    expect(r2.round).toBe(2);
    expect(r2.turn).toBe(0);

    // Delayed NPC resumes at slot 1 and takes initiative
    const resumed = tracker.resumeDelayedTurn(c1.id, npc.id, 1);
    expect(resumed.combatants.find((x) => x.id === npc.id)?.delayed).toBe(false);

    // Manual drag-and-drop reorder
    const reordered = tracker.reorderCombatant(c1.id, pc.id, 0);
    expect(reordered.combatants[0]?.id).toBe(pc.id);

    tracker.endCombat(c1.id);
    expect(events).toContain('start:r1');
    expect(events).toContain('round:r2');
    expect(events).toContain('turnEnd:Гоблин-шаман');
    expect(events).toContain('end');
  });

  it('handles Chat slash commands, inline rolls, whispers, blind ACL, speech bubbles, card actions, and export', async () => {
    const dice = new DiceEngine(new SeededRandomSource(7));
    const chat = new ChatController({ diceEngine: dice });
    const bubbles: ChatBubbleEvent[] = [];
    chat.onBubble((b) => bubbles.push(b));

    const gm = { id: 'u_gm', name: 'Мастер', role: USER_ROLES.GM };
    const p1 = { id: 'u_p1', name: 'Брана', role: USER_ROLES.PLAYER };
    const p2 = { id: 'u_p2', name: 'Бран', role: USER_ROLES.PLAYER };
    const users = [gm, p1, p2];

    // Public roll + interactive damage button
    const rollRes = chat.postInput('/r 2d6+4 # Удар топором', { author: p1, users });
    expect(rollRes.message?.rolls).toHaveLength(1);
    let appliedDmg = 0;
    chat.registerCardAction('applyDamage', (payload) => {
      appliedDmg = payload.amount ?? 0;
    });
    await chat.triggerCardAction({
      messageId: rollRes.message!.id,
      action: 'applyDamage',
      amount: Number(rollRes.message!.rolls[0]!['total']),
      userId: gm.id,
    });
    expect(appliedDmg).toBeGreaterThanOrEqual(6);

    // Blind roll: GM sees result, p1 sees redacted ack, p2 sees nothing
    chat.postInput('/br 1d20+8 # Вспоминание знаний', { author: p1, users });
    expect(chat.getMessagesForUser(gm)).toHaveLength(2);
    expect(chat.getMessagesForUser(p1)[1]?.blindRedacted).toBe(true);
    expect(chat.getMessagesForUser(p2)).toHaveLength(1);

    // The page of a player goes through the messages once more: the owner keeps the buttons and own notes
    const own = createDocument('Actor', { name: 'Hero', ownership: { default: 0, users: { [p1.id]: 3 } } });
    const rolled = chat.appendMessage(
      createDocument('ChatMessage', {
        author: gm.id,
        speaker: { scene: null, actor: own.id, token: null, alias: 'Hero' },
        rolls: [
          { total: 4, actions: [{ label: 'Recover', actionId: 'x' }], notes: [{ text: 'mine', visibility: 'owner' }] },
        ],
      }),
    );
    const context = { actorsById: new Map([[own.id, own]]) };
    const seenBy = (user: typeof p1) => chat.getMessagesForUser(user, context).at(-1)!.rolls[0]!;
    expect(seenBy(p1)).toMatchObject({ actions: [{ label: 'Recover' }], notes: [{ text: 'mine' }] });
    expect(seenBy(p2)).toMatchObject({ actions: [], notes: [] });
    chat.removeMessages([rolled.id]);

    // Whisper from p1 to Мастер
    chat.postInput('/gm Я ищу ловушки на сундуке', { author: p1, users });
    expect(chat.getMessagesForUser(gm)).toHaveLength(3);
    expect(chat.getMessagesForUser(p2)).toHaveLength(1);
    expect(chat.postInput('/reply Там игла', { author: gm, users }).message?.whisper).toEqual([p1.id]);
    // A mistyped whisper or name is not read out to the table
    expect(chat.postInput('/gmm секрет', { author: p1, users }).error?.code).toBe('unknownCommand');
    expect(chat.postInput('/w Никто секрет', { author: p1, users }).error?.code).toBe('noRecipient');
    expect(chat.postInput('/r 2d6+', { author: p1, users }).error).toEqual({
      code: 'badFormula',
      detail: '2d6+',
    });
    expect(chat.postInput('/em кивает', { author: p1, users }).error?.code).toBe('noSpeaker');
    // Two lines are two rolls of one message
    const twice = chat.postInput('/gmr 1d20 # Дубль\n/r 1d4', { author: p1, users }).message!;
    expect([twice.rolls.length, twice.rollMode, twice.flavor]).toEqual([2, 'gmroll', 'Дубль']);
    expect(chat.removeMessages([twice.id])).toEqual([twice.id]);

    // Words of a creature are in character: an immediate roll is part of the text, `/r` is a button
    const icRes = chat.postInput('Моя клятва крепка! [[1d4+1]]{раз} [[/r 1d4+1]]', {
      author: p1,
      users,
      speaker: { scene: 's_1', token: 'tok_kira', alias: 'Брана' },
    });
    expect(icRes.message?.style).toBe('ic');
    expect(icRes.message?.content).toBe('Моя клятва крепка! [[#0]]{раз} [[/r 1d4+1]]');
    expect(icRes.message?.rolls[0]).toMatchObject({ inline: true, formula: '1d4+1' });
    expect(bubbles).toHaveLength(1);
    expect(bubbles[0]?.tokenId).toBe('tok_kira');

    const md = chat.exportLog('markdown', gm);
    expect(md).toContain('Удар топором');
    expect(JSON.parse(chat.exportLog('json', gm))).toHaveLength(5);
  });

  it('manages Multi-Page Journals, TOC, TipTap/Foundry enrichers, secret isolation, and Show to Players', () => {
    const journals = new JournalController();
    const shownEvents: string[] = [];
    journals.onShowToPlayers((ev) => shownEvents.push(`${ev.entryId}:${ev.pageId}`));

    const entry = journals.createEntry({
      name: 'Тайны цитадели',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    });
    const p1 = entry.pages[0]!;
    journals.updateTextPage(entry.id, p1.id, {
      name: 'Введение',
      content:
        '<p>Герой @Элара находит @UUID[Actor.dragon]{Дракона}. Проверка @Check[type:stealth|dc:22]{Скрытность}, урон @Damage[3d6[fire]], бросок [[/r 1d20+5]].</p><section class="secret">Ловушка срабатывает на 3-й шаг!</section>',
    });
    const p2 = journals.addPage(entry.id, {
      type: 'image',
      name: 'Карта этажа',
      src: '/img/floor.webp',
      level: 2,
    });
    journals.reorderPage(entry.id, p2.id, 0);

    const toc = buildJournalToc(journals.getEntry(entry.id)!);
    expect(toc.map((t) => t.name)).toEqual(['Карта этажа', 'Введение']);

    // Non-GM enrichment strips <section class="secret"> while preserving interactive tokens
    const playerHtml = enrichJournalHtml(
      (journals.getEntry(entry.id)!.pages.find((p) => p.id === p1.id) as { content: string })
        .content,
      { viewer: { id: 'p1', role: USER_ROLES.PLAYER } },
    );
    expect(playerHtml.html).not.toContain('Ловушка срабатывает');
    expect(playerHtml.tokens.map((t) => t.kind)).toEqual(
      expect.arrayContaining(['inlineRoll', 'uuid', 'check', 'damage', 'mention']),
    );

    // GM sees secret block intact
    const gmHtml = enrichJournalHtml(
      (journals.getEntry(entry.id)!.pages.find((p) => p.id === p1.id) as { content: string })
        .content,
      { viewer: { id: 'gm', role: USER_ROLES.GM } },
    );
    expect(gmHtml.html).toContain('Ловушка срабатывает');

    journals.showToPlayers(entry.id, { pageId: p1.id, shownByUserId: 'gm' });
    expect(shownEvents).toEqual([`${entry.id}:${p1.id}`]);
  });

  it('draws weighted RollTables without replacement, resolves nested tables, and outputs loot grants', () => {
    const tables = new RollTableController({
      diceEngine: new DiceEngine(new SeededRandomSource(9)),
    });

    const subTable = tables.createTable({
      name: 'Редкие зелья',
      results: [
        {
          type: 'compendium',
          text: 'Зелье невидимости',
          documentCollection: 'delve.items',
          documentId: 'item_invis',
          weight: 1,
        },
      ],
    });

    const mainTable = tables.createTable({
      name: 'Сундук капитана',
      replacement: false,
      results: [
        { text: '50 золотых монет', weight: 1 },
        {
          type: 'document',
          text: 'Вложенный тайник',
          documentCollection: 'RollTable',
          documentId: subTable.id,
          weight: 1,
        },
      ],
    });

    const draw1 = tables.draw(mainTable.id, { forcedTotal: 2, grantToActorId: 'actor_hero' });
    expect(draw1.exhausted).toBe(false);
    expect(draw1.items[0]?.result.text).toBe('Зелье невидимости');
    expect(draw1.grantedItems).toEqual([
      {
        targetActorId: 'actor_hero',
        documentCollection: 'delve.items',
        documentId: 'item_invis',
        label: 'Зелье невидимости',
      },
    ]);

    // Draw second remaining entry without replacement -> then exhausted -> reset restores all
    const draw2 = tables.draw(mainTable.id);
    expect(draw2.items[0]?.result.text).toBe('50 золотых монет');
    const draw3 = tables.draw(mainTable.id);
    expect(draw3.exhausted).toBe(true);

    tables.resetResults(mainTable.id);
    expect(tables.draw(mainTable.id).exhausted).toBe(false);
  });

  it('runs Cards Decks/Hands/Piles with shuffle, deal, play, flip, recall, and 54-card Harrow preset', () => {
    const cards = new CardsController({ rng: new SeededRandomSource(123) });
    const harrow = cards.createPresetDeck('harrow');
    expect(harrow.cards).toHaveLength(54);

    const heroDeck = cards.createPresetDeck('hero-points');
    const handA = cards.createStack({ name: 'Рука Арии', type: 'hand' });
    const handB = cards.createStack({ name: 'Рука Брана', type: 'hand' });
    const discard = cards.createStack({ name: 'Сброс', type: 'pile' });

    cards.shuffle(heroDeck.id);
    const dealt = cards.deal(heroDeck.id, [handA.id, handB.id], 2, { faceDown: true });
    expect(dealt.get(handA.id)).toHaveLength(2);
    expect(dealt.get(handB.id)).toHaveLength(2);
    expect(dealt.get(handA.id)![0]?.face).toBeNull();

    // Flip face-up and play to discard pile
    const cardId = dealt.get(handA.id)![0]!.id;
    const flipped = cards.flip(handA.id, cardId);
    expect(flipped.face).toBe(0);
    cards.pass(handA.id, discard.id, [cardId]);
    expect(cards.getStack(handA.id)!.cards).toHaveLength(1);
    expect(cards.getStack(discard.id)!.cards).toHaveLength(1);

    // Recall returns all cards cleanly to origin deck
    const recalled = cards.recall(heroDeck.id);
    expect(recalled.cards.every((c) => !c.drawn)).toBe(true);
    expect(cards.getStack(handA.id)!.cards).toHaveLength(0);
    expect(cards.getStack(discard.id)!.cards).toHaveLength(0);
  });

  it('executes chat, visual, and sandboxed script Macros and resolves 5x10 Hotbar hotkeys', async () => {
    const macros = new MacroController();
    const hotbar = new HotbarManager();

    const chatLog: string[] = [];
    const notices: string[] = [];

    const mVisual = macros.createVisualMacro({
      name: 'Комбо атаки',
      steps: [
        { kind: 'chat', text: '/ic В бой!' },
        { kind: 'roll', formula: '1d20+6', flavor: 'Атака' },
        { kind: 'notify', message: 'Готово' },
      ],
    });
    const mScript = macros.createMacro({
      name: 'Скрипт проверки',
      type: 'script',
      command:
        'const hasWindow = typeof window; const r = await api.roll("2d6"); api.notify(`w=${hasWindow},r=${r}`); return r;',
    });
    const mUnsafe = macros.createMacro({
      name: 'Опасный',
      type: 'script',
      command: 'eval("1+1")',
    });

    const api = {
      userId: 'u_1',
      chat: (t: string) => {
        chatLog.push(t);
      },
      roll: () => 14,
      notify: (m: string) => {
        notices.push(m);
      },
    };

    expect((await macros.execute(mVisual.id, api)).ok).toBe(true);
    expect(chatLog).toEqual(['/ic В бой!']);
    expect(notices).toEqual(['Готово']);

    const scriptRes = await macros.execute(mScript.id, api);
    expect(scriptRes.ok).toBe(true);
    expect(scriptRes.output).toBe(14);
    expect(notices[1]).toBe('w=undefined,r=14');

    const unsafeRes = await macros.execute(mUnsafe.id, api);
    expect(unsafeRes.ok).toBe(false);

    // 5x10 Hotbar pages & hotkey '0' -> slot 10 / slot 20 on page 2
    hotbar.bindSlot(10, { kind: 'macro', targetId: mVisual.id, label: 'Слот 10' });
    hotbar.bindSlot(11, { kind: 'macro', targetId: mScript.id, label: 'Слот 11' });
    expect(hotbar.resolveHotkey('0')?.targetId).toBe(mVisual.id);
    hotbar.nextPage();
    expect(hotbar.getPage()).toBe(2);
    expect(hotbar.resolveHotkey('1')?.targetId).toBe(mScript.id);
  });

  it('builds nested Folder trees with cycle prevention and searches 15,000+ RU/EN entries in < 15 ms', () => {
    const folders = new FolderTreeManager();
    const root = folders.createFolder({ name: 'Акт I', type: 'JournalEntry', color: '#c9b07a' });
    const sub = folders.createFolder({ name: 'Таверна', type: 'JournalEntry', parentId: root.id });
    expect(() => folders.reparentFolder(root.id, sub.id)).toThrow(/Circular/);

    const tree = folders.buildTree('JournalEntry', [
      { id: 'j_1', folder: sub.id },
      { id: 'j_2', folder: null },
    ]);
    expect(tree.roots).toHaveLength(1);
    expect(tree.roots[0]!.children[0]!.itemIds).toEqual(['j_1']);
    expect(tree.uncategorizedItemIds).toEqual(['j_2']);

    // MASTER_PLAN.md budget: search across 15,000+ RU+EN compendium entries in < 15 ms!
    const index = new GlobalSearchIndex();
    const batch: SearchableEntry[] = [];
    const prefixes = ['Клинок', 'Щит', 'Зелье', 'Свиток', 'Кольцо', 'Посох', 'Амулет', 'Доспех'];
    const adjectives = ['огненный', 'ледяной', 'теневой', 'латунный', 'древний', 'рунный'];

    for (let i = 0; i < 15_000; i++) {
      const p = prefixes[i % prefixes.length]!;
      const a = adjectives[(i >> 3) % adjectives.length]!;
      batch.push({
        id: `cmp_${i}`,
        documentType: i % 3 === 0 ? 'Actor' : 'Item',
        name: `${p} ${a} #${i}`,
        altName: `Item ${i}`,
        tags: [a, i % 2 === 0 ? 'магия' : 'оружие'],
        source: 'compendium',
        packId: 'pf2e-core',
        level: (i % 20) + 1,
      });
    }
    batch.push({
      id: 'cmp_fireball_target',
      documentType: 'Item',
      name: 'Огнённый шар архимага',
      altName: 'Archmage Fireball',
      tags: ['огонь', 'заклинание'],
      source: 'compendium',
      packId: 'pf2e-spells',
      level: 5,
    });
    index.upsertBatch(batch);
    expect(index.size()).toBe(15_001);

    // Measure RU query (testing ё->е normalization) & EN query
    const t0 = performance.now();
    const ruHits = index.search('огненный шар', { documentTypes: ['Item'], limit: 20 });
    const enHits = index.search('archmage fireball', { source: 'compendium', limit: 20 });
    const elapsedMs = performance.now() - t0;

    expect(ruHits[0]?.entry.id).toBe('cmp_fireball_target');
    expect(enHits[0]?.entry.id).toBe('cmp_fireball_target');
    expect(elapsedMs).toBeLessThan(15 * PERF_SLACK);
  });

  it('evaluates Playlists, Spatial AmbientSound wall/elevation occlusion, Delve Music Rooms, SceneNav, Pause, Windows & Hotkeys', () => {
    // 1. Playlists + Mixer
    const audio = new AudioPlaylistController({ rng: new SeededRandomSource(5) });
    const pl = audio.createPlaylist({
      name: 'Таверна',
      channel: 'music',
      mode: 'sequential',
      sounds: [
        { name: 'Лютня', path: 'lute.ogg', volume: 0.8 },
        { name: 'Флейта', path: 'flute.ogg', volume: 0.6 },
      ],
    });
    audio.playPlaylist(pl.id);
    expect(audio.getPlaylist(pl.id)?.sounds[0]?.playing).toBe(true);
    expect(audio.nextTrack(pl.id)?.name).toBe('Флейта');
    audio.setChannelVolume('music', 0.5);
    audio.setMasterVolume(0.8);
    expect(audio.getEffectiveVolume('music', 0.5)).toBeCloseTo(0.2, 5);

    // 2. Spatial AmbientSound with wall occlusion + darkness + elevation
    const hearthSound = createDocument('AmbientSound', {
      x: 100,
      y: 100,
      elevation: 0,
      radius: 20, // 20 ft
      volume: 1,
      walls: true,
      easing: true,
      darkness: { min: 0, max: 0.8 },
    });
    const clear = evaluateAmbientSounds(
      [hearthSound],
      { x: 200, y: 100, elevation: 0 },
      {
        pixelsPerDistanceUnit: 20, // 5 ft away
        sceneDarkness: 0.3,
        checkWallOcclusion: () => 'none',
      },
    );
    expect(clear[0]?.audible).toBe(true);
    expect(clear[0]?.effectiveVolume).toBeCloseTo(0.5625, 3); // (1 - 5/20)^2

    const blocked = evaluateAmbientSounds(
      [hearthSound],
      { x: 200, y: 100, elevation: 0 },
      {
        pixelsPerDistanceUnit: 20,
        sceneDarkness: 0.3,
        checkWallOcclusion: () => 'blocked',
      },
    );
    expect(blocked[0]?.audible).toBe(false);

    // 3. Delve Music Room synchronized YouTube playback + parallel ambient layers
    const room = new DelveMusicRoomController();
    room.bindRoom('room_1', 'Таверна', [
      { id: 't1', videoId: 'abc123', title: 'Tavern Lute', durationSec: 180 },
      { id: 't2', videoId: 'def456', title: 'Boss Battle', durationSec: 240 },
    ]);
    room.togglePlayPause(10_000);
    expect(room.getSyncedPositionSec(25_000)).toBeCloseTo(15, 2);
    room.toggleAmbientLayer('rain', true);
    room.setAmbientLayerVolume('rain', 0.72);
    expect(room.getState().ambientLayers.find((l) => l.id === 'rain')?.enabled).toBe(true);
    expect(room.skipNext(25_000)?.id).toBe('t2');

    // 4. SceneNav + Pause + WindowManager + HotkeyManager
    const nav = new SceneNavController();
    const s1 = createDocument('Scene', { name: 'Таверна', active: true, navigation: true });
    const s2 = createDocument('Scene', { name: 'Подвал', active: false, navigation: true });
    nav.registerScene(s1);
    nav.registerScene(s2);
    // GM views s2 without pulling players off s1
    nav.viewScene(s2.id);
    expect(nav.getActiveSceneId()).toBe(s1.id);
    expect(nav.getViewedSceneId()).toBe(s2.id);
    nav.activateScene(s2.id);
    expect(nav.getActiveSceneId()).toBe(s2.id);

    const pause = new GamePauseController(false);
    expect(pause.toggle('player_1', false)).toBe(false); // Non-GM cannot pause
    expect(pause.toggle('gm_1', true)).toBe(true);

    const wm = new WindowManager();
    wm.open({ id: 'j_win', title: 'Журнал', kind: 'journal' });
    wm.move('j_win', 220, 140);
    wm.close('j_win');
    const reopened = wm.open({ id: 'j_win', title: 'Журнал', kind: 'journal' });
    expect(reopened.x).toBe(220);
    expect(reopened.y).toBe(140);

    const hotkeys = new HotkeyManager();
    expect(hotkeys.resolveAction({ key: 'k', ctrlKey: true })).toBe('search.quickInsert');
    expect(hotkeys.resolveAction({ key: ' ' })).toBe('game.pause');
    hotkeys.rebind('game.pause', 'Ctrl+P');
    expect(hotkeys.resolveAction({ key: 'p', ctrlKey: true })).toBe('game.pause');
  });
});
