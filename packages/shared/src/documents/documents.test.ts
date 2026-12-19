import { describe, expect, it } from 'vitest';
import {
  CORE_DOCUMENT_TYPES,
  CURRENT_SCHEMA_VERSION,
  DOCUMENT_MODELS,
  EMBEDDED_DOCUMENT_TYPES,
  GRID_TYPES,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  isCoreDocumentType,
  isEmbeddedDocumentType,
  validateDocument,
} from './index.js';

describe('Core & Embedded VTT Document Schemas', () => {
  it('registers models for all 16 core documents and all 15 embedded documents', () => {
    for (const type of CORE_DOCUMENT_TYPES) {
      expect(DOCUMENT_MODELS[type]).toBeDefined();
      expect(isCoreDocumentType(type)).toBe(true);
      expect(isEmbeddedDocumentType(type)).toBe(false);
    }
    for (const type of EMBEDDED_DOCUMENT_TYPES) {
      expect(DOCUMENT_MODELS[type]).toBeDefined();
      expect(isEmbeddedDocumentType(type)).toBe(true);
      expect(isCoreDocumentType(type)).toBe(false);
    }
    expect(Object.keys(DOCUMENT_MODELS)).toHaveLength(
      CORE_DOCUMENT_TYPES.length + EMBEDDED_DOCUMENT_TYPES.length,
    );
  });

  it('creates valid defaults for all core documents', () => {
    const world = createDocument('World', { title: 'Дезремон', system: 'pf2e' });
    expect(world.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(world.defaultLocale).toBe('ru');
    expect(world.performanceDefault).toBe('balanced');

    const user = createDocument('User', { name: 'Мастер', role: USER_ROLES.GM });
    expect(user.role).toBe(USER_ROLES.GM);
    expect(user.preferences.performanceProfile).toBe('balanced');

    const actor = createDocument('Actor', {
      name: 'Мерисиэль',
      type: 'character',
      system: { level: 5, class: 'rogue' },
    });
    expect(actor.ownership.default).toBe(OWNERSHIP_LEVELS.NONE);

    const item = createDocument('Item', { name: 'Рапира +1', type: 'weapon' });
    expect(item.type).toBe('weapon');

    const journal = createDocument('JournalEntry', {
      name: 'Заметки о таверне',
      pages: [
        createDocument('JournalPage', {
          type: 'text',
          name: 'Общий зал',
          content: '<p>Тёплый свет очага</p>',
          secretHtml: '<p>Под половицей тайник</p>',
        }),
        createDocument('JournalPage', { type: 'image', name: 'План', src: 'plan.webp' }),
        createDocument('JournalPage', { type: 'pdf', name: 'Карта PDF', src: 'map.pdf' }),
        createDocument('JournalPage', { type: 'video', name: 'Интро', src: 'intro.webm' }),
      ],
    });
    expect(journal.pages).toHaveLength(4);
    expect(journal.pages[0]?.ownership.default).toBe(OWNERSHIP_LEVELS.INHERIT);

    const table = createDocument('RollTable', {
      name: 'Случайные встречи',
      formula: '1d6',
      results: [
        createDocument('TableResult', { text: 'Волки', range: [1, 3] }),
        createDocument('TableResult', { text: 'Торговец', range: [4, 6] }),
      ],
    });
    expect(table.results).toHaveLength(2);

    const deck = createDocument('Cards', {
      name: 'Колода карт героев',
      type: 'deck',
      cards: [createDocument('Card', { name: 'Удача', value: 1 })],
    });
    expect(deck.cards).toHaveLength(1);

    const macro = createDocument('Macro', {
      name: 'Инициатива',
      type: 'chat',
      command: '/r 1d20+8',
    });
    expect(macro.type).toBe('chat');

    const playlist = createDocument('Playlist', {
      name: 'Таверна',
      delveMusicRoomId: 'room-42',
      sounds: [createDocument('PlaylistSound', { name: 'Лютня', path: 'lute.ogg' })],
    });
    expect(playlist.delveMusicRoomId).toBe('room-42');

    const combat = createDocument('Combat', {
      combatants: [createDocument('Combatant', { name: 'Гоблин', initiative: 14 })],
    });
    expect(combat.combatants[0]?.initiative).toBe(14);

    const msg = createDocument('ChatMessage', {
      author: user.id,
      rollMode: 'blindroll',
      blind: true,
      content: 'Скрытая проверка',
    });
    expect(msg.rollMode).toBe('blindroll');

    const folder = createDocument('Folder', { name: 'NPC', type: 'Actor' });
    const pack = createDocument('CompendiumPack', { label: 'Бестиарий', documentType: 'Actor' });
    const fog = createDocument('FogExploration', { sceneId: 'scene-1', userId: user.id });
    const setting = createDocument('Setting', { namespace: 'core', key: 'fpsLimit', value: 60 });

    expect(folder.type).toBe('Actor');
    expect(pack.documentType).toBe('Actor');
    expect(fog.encoding).toBe('rle-base64');
    expect(setting.value).toBe(60);
  });

  it('supports rich Scene with all 6 grid types, levels, tile pyramid, darkness lights, dynamic ring tokens, and all RegionBehaviors', () => {
    for (const gridType of GRID_TYPES) {
      const s = createDocument('Scene', { name: `Scene ${gridType}`, grid: { type: gridType } });
      expect(s.grid.type).toBe(gridType);
    }

    const scene = createDocument('Scene', {
      name: 'Двухэтажная таверна',
      width: 8192,
      height: 8192,
      tilePyramid: {
        tileSize: 512,
        maxLod: 4,
        width: 8192,
        height: 8192,
        format: 'webp',
        baseHash: 'abc123',
      },
      levels: [
        { id: 'lvl-1', name: '1 этаж', bottom: 0, top: 10 },
        { id: 'lvl-2', name: '2 этаж', bottom: 10, top: 20 },
      ],
      walls: [
        createDocument('Wall', {
          c: [0, 0, 500, 0],
          door: 'secret',
          ds: 'closed',
          elevation: { bottom: 0, top: 10 },
        }),
      ],
      lights: [
        createDocument('AmbientLight', {
          x: 200,
          y: 200,
          config: { negative: true, darknessRank: 4, dim: 30, bright: 15 },
        }),
      ],
      sounds: [createDocument('AmbientSound', { x: 100, y: 100, radius: 25 })],
      tiles: [
        createDocument('Tile', {
          overhead: true,
          elevation: 20,
          occlusion: { mode: 'roof', alpha: 0 },
        }),
      ],
      tokens: [
        createDocument('Token', {
          name: 'Дракон',
          width: 3,
          height: 3,
          ring: { enabled: true, ringColor: '#c9b07a', subjectScale: 1.2 },
          detectionModes: [{ id: 'greaterDarkvision', enabled: true, range: 60 }],
          auras: [{ id: 'aura-fear', name: 'Аура страха', radius: 15, visibility: 'all' }],
        }),
      ],
      drawings: [
        createDocument('Drawing', { shape: { type: 'polygon', points: [0, 0, 10, 0, 5, 10] } }),
      ],
      templates: [createDocument('MeasuredTemplate', { t: 'cone', distance: 30, angle: 90 })],
      notes: [createDocument('Note', { x: 50, y: 50, text: 'Вход', delveMarkerId: 'mk-1' })],
      regions: [
        createDocument('Region', {
          name: 'Лестница на 2 этаж',
          elevation: { bottom: 0, top: 20 },
          shapes: [
            { type: 'rectangle', x: 100, y: 100, width: 100, height: 100 },
            { type: 'ellipse', x: 150, y: 150, radiusX: 10, radiusY: 10, hole: true },
          ],
          behaviors: [
            createDocument('RegionBehavior', {
              type: 'elevation',
              targetElevation: 10,
              mode: 'set',
            }),
            createDocument('RegionBehavior', { type: 'movementCost', multiplier: 2 }),
            createDocument('RegionBehavior', {
              type: 'teleport',
              destinationX: 400,
              destinationY: 400,
            }),
            createDocument('RegionBehavior', { type: 'darkness', darknessRank: 3 }),
            createDocument('RegionBehavior', { type: 'suppressWeather' }),
            createDocument('RegionBehavior', { type: 'pauseGame' }),
            createDocument('RegionBehavior', { type: 'notify', message: 'Ловушка!', gmOnly: true }),
            createDocument('RegionBehavior', { type: 'applyEffect', effectUuid: 'Item.123' }),
            createDocument('RegionBehavior', { type: 'executeMacro', script: 'console.log(1)' }),
            createDocument('RegionBehavior', { type: 'custom', handlerId: 'pf2e.hazardTrigger' }),
          ],
        }),
      ],
    });

    expect(scene.levels).toHaveLength(2);
    expect(scene.lights[0]?.config.negative).toBe(true);
    expect(scene.lights[0]?.config.darknessRank).toBe(4);
    expect(scene.regions[0]?.behaviors).toHaveLength(10);
  });

  it('rejects invalid elevation ranges and inverted RollTable ranges', () => {
    const badWall = validateDocument('Wall', {
      id: 'w1',
      elevation: { bottom: 20, top: 10 },
    });
    expect(badWall.success).toBe(false);

    const badResult = validateDocument('TableResult', {
      id: 'r1',
      range: [10, 5],
    });
    expect(badResult.success).toBe(false);
  });
});
