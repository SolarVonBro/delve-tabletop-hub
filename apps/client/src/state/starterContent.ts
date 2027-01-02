import {
  OWNERSHIP_LEVELS,
  createDocument,
  generateId,
  type ActorDocument,
  type CombatDocument,
  type FolderDocument,
  type ItemDocument,
  type JournalEntryDocument,
  type PlaylistDocument,
  type SceneDocument,
} from '@delve/shared';

export interface StarterWorldBundle {
  scenes: SceneDocument[];
  actors: ActorDocument[];
  journals: JournalEntryDocument[];
  folders: FolderDocument[];
  combats: CombatDocument[];
  playlists: PlaylistDocument[];
}

export interface StarterContentOptions {
  /** Content hash of the baked procedural map (see `starterMap.ts`); `null` = plain colour. */
  backgroundAssetHash?: string | null;
  /** Ancestry, background, class and feats of the heroes: `loadStarterHeroes`. */
  heroes: StarterHeroes;
}

interface StarterHero {
  skills: Record<string, number>;
  languages: string[];
  /** Free boosts of the 1st level; the others are on the ancestry, the background and the class. */
  freeBoosts: string[];
  items: Record<'ru' | 'en', ItemDocument[]>;
}
export type StarterHeroes = Record<'ronan' | 'mira' | 'ivva', StarterHero>;

/** Made by `scripts/build-starter-heroes.mjs`; read only when a world is made. */
export async function loadStarterHeroes(): Promise<StarterHeroes> {
  const { default: text } = await import('./starterHeroes.json?raw');
  return JSON.parse(text) as StarterHeroes;
}

/** Link of a thing to its entry in the catalogue, as if it was dragged from there: it may become a formula. */
const fromCatalogue = (id: string): ItemDocument['flags'] => ({
  core: { sourceId: `Compendium.pf2e.equipment-srd.Item.${id}` },
});

/** The doors of the tavern: what they look like, how they open and sound. */
const WOODEN_DOOR = {
  door: 'door' as const,
  doorSound: 'woodBasic',
  animation: {
    ...createDocument('Wall').animation,
    type: 'swing' as const,
    texture: 'canvas/doors/wood.svg',
    durationMs: 750,
  },
};

/**
 * Original starter materials for a newly created world (no third-party / Paizo characters):
 * a procedural textured map, three heroes, NPCs, a «How to play» journal and an example fight.
 * Tokens without images get procedural heraldic portraits from the engine.
 */
export function buildStarterContent(
  locale: string,
  worldTitle: string,
  options: StarterContentOptions,
): StarterWorldBundle {
  const isRu = locale.startsWith('ru');
  const { ronan, mira, ivva } = options.heroes;
  const buildOf = (hero: StarterHero): ItemDocument[] => hero.items[isRu ? 'ru' : 'en'];
  const backgroundHash = options.backgroundAssetHash ?? null;

  const hero1 = createDocument('Actor', {
    name: isRu ? 'Ронан из Серого Брода' : 'Ronan of Greyford',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    prototypeToken: {
      name: isRu ? 'Ронан' : 'Ronan',
      displayName: 'hover',
      actorLink: true,
      width: 1,
      height: 1,
      disposition: 'friendly',
      texture: { src: '', assetHash: null, scaleX: 1, scaleY: 1, tint: null },
      ring: {
        enabled: true,
        subjectSrc: null,
        subjectScale: 1,
        ringColor: '#c9b07a',
        backgroundColor: '#1f2a33',
        effects: 1,
      },
      bars: [
        {
          attribute: 'attributes.hp',
          color: '#7fbf8e',
          visibility: 'always',
          showValues: 'all',
        },
      ],
      sight: {
        enabled: true,
        range: 0,
        angle: 360,
        visionMode: 'basic',
        color: null,
        attenuation: 0.1,
        brightness: 0,
        saturation: 0,
        contrast: 0,
      },
      detectionModes: [],
      light: {
        negative: false,
        darknessRank: 0,
        priority: 0,
        alpha: 0.5,
        angle: 360,
        bright: 20,
        dim: 40,
        color: '#f5b864',
        attenuation: 0.5,
        luminosity: 0.5,
        saturation: 0,
        contrast: 0,
        shadows: 0,
        animation: { type: 'flame', speed: 5, intensity: 4, reverse: false },
        darkness: { min: 0, max: 1 },
      },
      auras: [],
    },
    items: [
      createDocument('Item', {
        name: isRu ? 'Длинный меч' : 'Longsword',
        img: 'systems/pf2e/icons/equipment/weapons/longsword.webp',
        type: 'weapon',
        flags: fromCatalogue('LJdbVTOZog39EEbi'),
        system: {
          slug: 'longsword',
          baseItem: 'longsword',
          bulk: 1,
          price: { value: { gp: 1 }, per: 1 },
          category: 'martial',
          group: 'sword',
          carryType: 'held',
          damage: { dice: 1, die: 'd8', damageType: 'slashing' },
          traits: { value: ['versatile-p'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Кольчужная рубаха' : 'Chain Shirt',
        type: 'armor',
        flags: fromCatalogue('MPcM4Wt6KmWE2kGL'),
        system: {
          slug: 'chain-shirt',
          baseItem: 'chain-shirt',
          group: 'chain',
          strength: 1,
          checkPenalty: -1,
          bulk: 1,
          price: { value: { gp: 5 }, per: 1 },
          category: 'light',
          carryType: 'worn',
          equipped: true,
          acBonus: 2,
          dexCap: 3,
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Стальной щит' : 'Steel Shield',
        img: 'systems/pf2e/icons/equipment/shields/steel-shield.webp',
        type: 'shield',
        flags: fromCatalogue('Yr9yCuJiAlFh3QEB'),
        system: {
          slug: 'steel-shield',
          baseItem: 'steel-shield',
          price: { value: { gp: 2 }, per: 1 },
          carryType: 'held',
          bulk: 1,
          hardness: 5,
          hp: { value: 20, max: 20 },
          acBonus: 2,
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Зелье исцеления (Слабое)' : 'Healing Potion (Minor)',
        type: 'consumable',
        flags: fromCatalogue('2RuepCemJhrpKKao'),
        system: {
          slug: 'healing-potion-minor',
          level: 1,
          quantity: 2,
          bulk: 'L',
          price: { value: { gp: 4 }, per: 1 },
          category: 'potion',
          uses: { value: 1, max: 1, autoDestroy: true },
          damage: { formula: '1d8', type: 'vitality', kind: 'healing' },
          traits: {
            value: ['consumable', 'healing', 'magical', 'potion', 'vitality'],
            rarity: 'common',
          },
        },
      }),
      ...buildOf(ronan),
    ],
    system: {
      summary: isRu ? 'Воин-следопыт · Уровень 1' : 'Wayfarer Fighter · Level 1',
      hp: { value: 20, max: 20 },
      details: {
        level: 1,
        keyAttribute: 'str',
        languages: ronan.languages,
        age: isRu ? '34' : '34',
        height: isRu ? '185 см' : '6 ft 1 in',
        biography: {
          appearance: isRu
            ? '<p>Широкие плечи, обветренное лицо и старый шрам через левую бровь.</p>'
            : '<p>Broad shoulders, a weathered face and an old scar across the left brow.</p>',
          backstory: isRu
            ? '<p>Десять лет стражи у Серого Брода. После того как мост сгорел, Ронан ищет тех, кто его поджёг.</p>'
            : '<p>Ten years in the watch of Greyford. Since the bridge burned down, Ronan has been looking for those who set the fire.</p>',
          birthPlace: isRu ? 'Серый Брод' : 'Greyford',
          beliefs: isRu ? 'Слово крепче стали.' : 'A promise is stronger than steel.',
          edicts: isRu ? ['Защищать тех, кто слабее'] : ['Protect those who are weaker'],
          anathema: isRu ? ['Бросить товарища в беде'] : ['Leave a companion in trouble'],
          visibility: { appearance: true, backstory: true },
        },
      },
      attributes: {
        hp: { value: 20, temp: 0, flatBonus: 0 },
        heroPoints: { value: 1, max: 3 },
      },
      build: { attributes: { boosts: { 1: ronan.freeBoosts } } },
      proficiencies: { skills: ronan.skills },
      coins: { pp: 0, gp: 15, sp: 0, cp: 0 },
    },
  });

  const arcaneId = generateId();
  const forceBarrage = createDocument('Item', {
    name: isRu ? 'Силовая стрела' : 'Force Barrage',
    type: 'spell',
    system: {
      slug: 'force-barrage',
      entryId: arcaneId,
      rank: 1,
      traditions: ['arcane', 'occult'],
      time: '1 to 3',
      range: '120 ft',
      target: isRu ? '1 существо' : '1 creature',
      damage: { 0: { formula: '1d4+1', type: 'force' } },
      traits: { value: ['concentrate', 'force', 'manipulate'], rarity: 'common' },
      description: isRu
        ? 'Выпускает безошибочный снаряд чистой силы.'
        : 'Fires an unerring shard of force.',
    },
  });
  const breatheFire = createDocument('Item', {
    name: isRu ? 'Дыхание огнём' : 'Breathe Fire',
    type: 'spell',
    system: {
      slug: 'breathe-fire',
      entryId: arcaneId,
      rank: 1,
      traditions: ['arcane', 'primal'],
      time: '2',
      area: { type: 'cone', value: 15 },
      defenseSave: 'reflex',
      basicSave: true,
      damage: { 0: { formula: '2d6', type: 'fire' } },
      heightening: { type: 'interval', interval: 1, damage: { 0: '2d6' } },
      traits: { value: ['concentrate', 'fire', 'manipulate'], rarity: 'common' },
      description: isRu
        ? 'Пламя вырывается изо рта и обжигает всех в конусе (базовый спасбросок Реакции).'
        : 'Flame gushes from your mouth and burns everyone in the cone (basic Reflex save).',
    },
  });
  const electricArc = createDocument('Item', {
    name: isRu ? 'Электрическая дуга' : 'Electric Arc',
    type: 'spell',
    system: {
      slug: 'electric-arc',
      entryId: arcaneId,
      rank: 1,
      isCantrip: true,
      traditions: ['arcane', 'primal'],
      time: '2',
      range: '30 ft',
      target: isRu ? '1 или 2 существа' : '1 or 2 creatures',
      defenseSave: 'reflex',
      basicSave: true,
      damage: { 0: { formula: '2d4', type: 'electricity' } },
      heightening: { type: 'interval', interval: 1, damage: { 0: '1d4' } },
      traits: {
        value: ['cantrip', 'concentrate', 'electricity', 'manipulate'],
        rarity: 'common',
      },
      description: isRu
        ? 'Молния бьёт до двух существ в пределах 30 футов (базовый спасбросок Реакции).'
        : 'An arc of lightning leaps between up to two targets within 30 feet (basic Reflex save).',
    },
  });
  const ignition = createDocument('Item', {
    name: isRu ? 'Возгорание' : 'Ignition',
    type: 'spell',
    system: {
      slug: 'ignition',
      entryId: arcaneId,
      rank: 1,
      isCantrip: true,
      traditions: ['arcane', 'primal'],
      time: '2',
      range: '30 ft',
      target: isRu ? '1 существо' : '1 creature',
      damage: { 0: { formula: '2d4', type: 'fire' } },
      heightening: { type: 'interval', interval: 1, damage: { 0: '1d4' } },
      variants: [
        { id: 'ranged', name: '', sort: 1, system: {} },
        {
          id: 'melee',
          name: isRu ? 'Возгорание (ближний бой)' : 'Ignition (Melee)',
          sort: 2,
          system: {
            range: isRu ? 'касание' : 'touch',
            damage: { 0: { formula: '2d6' } },
            heightening: { type: 'interval', damage: { 0: '1d6' } },
          },
        },
      ],
      traits: {
        value: ['attack', 'cantrip', 'concentrate', 'fire', 'manipulate'],
        rarity: 'common',
      },
      description: isRu
        ? 'Бросок атаки заклинанием против КБ цели: при попадании 2d4 урона огнём, а вплотную 2d6.'
        : 'Make a spell attack roll against the target’s AC: 2d4 fire damage on a hit, or 2d6 up close.',
    },
  });
  // The scroll holds the spell: it is not in the spellbook
  const dispelMagic = {
    name: isRu ? 'Рассеять магию' : 'Dispel Magic',
    type: 'spell',
    system: {
      slug: 'dispel-magic',
      rank: 2,
      traditions: ['arcane', 'divine', 'occult', 'primal'],
      time: '2',
      range: '120 ft',
      target: isRu ? '1 эффект заклинания или магический предмет' : '1 spell effect or magic item',
      counteraction: true,
      traits: { value: ['concentrate', 'manipulate'], rarity: 'common' },
      description: isRu
        ? 'Вы распутываете чужие чары: проверка нейтрализации решает, развеется ли эффект.'
        : 'You unravel the magic behind an effect: a counteract check decides whether it ends.',
    },
  };

  const hero2 = createDocument('Actor', {
    name: isRu ? 'Мира Вечерняя' : 'Mira Duskward',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    prototypeToken: {
      name: isRu ? 'Мира' : 'Mira',
      displayName: 'hover',
      actorLink: true,
      width: 1,
      height: 1,
      disposition: 'friendly',
      texture: { src: '', assetHash: null, scaleX: 1, scaleY: 1, tint: null },
      ring: {
        enabled: true,
        subjectSrc: null,
        subjectScale: 1,
        ringColor: '#82aee0',
        backgroundColor: '#242236',
        effects: 1,
      },
      bars: [
        {
          attribute: 'attributes.hp',
          color: '#7fbf8e',
          visibility: 'always',
          showValues: 'all',
        },
      ],
      sight: {
        enabled: true,
        range: 0,
        angle: 360,
        visionMode: 'lightAmplification',
        color: null,
        attenuation: 0.1,
        brightness: 0,
        saturation: 0,
        contrast: 0,
      },
      detectionModes: [],
      light: {
        negative: false,
        darknessRank: 0,
        priority: 0,
        alpha: 0.5,
        angle: 360,
        bright: 0,
        dim: 0,
        color: null,
        attenuation: 0.5,
        luminosity: 0.5,
        saturation: 0,
        contrast: 0,
        shadows: 0,
        animation: { type: 'none', speed: 5, intensity: 5, reverse: false },
        darkness: { min: 0, max: 1 },
      },
      auras: [],
    },
    items: [
      createDocument('Item', {
        id: arcaneId,
        name: isRu ? 'Арканная магия' : 'Arcane Spellcasting',
        type: 'spellcastingEntry',
        system: {
          tradition: 'arcane',
          preparedType: 'prepared',
          slots: {
            '0': { value: 5, max: 5, preparedIds: [electricArc.id, ignition.id, '', '', ''] },
            '1': { value: 2, max: 2, preparedIds: [breatheFire.id, forceBarrage.id] },
          },
        },
      }),
      electricArc,
      ignition,
      breatheFire,
      forceBarrage,
      createDocument('Item', {
        name: isRu ? 'Свиток: Рассеять магию' : 'Scroll of Dispel Magic',
        type: 'consumable',
        flags: fromCatalogue('Y7UD64foDbDMV9sx'),
        system: {
          slug: 'scroll-of-2nd-rank-spell',
          level: 3,
          quantity: 1,
          bulk: 'L',
          carryType: 'held',
          price: { value: { gp: 12 }, per: 1 },
          category: 'scroll',
          uses: { value: 1, max: 1, autoDestroy: true },
          spell: dispelMagic,
          traits: { value: ['consumable', 'magical', 'scroll'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Посох' : 'Staff',
        img: 'systems/pf2e/icons/equipment/weapons/staff.webp',
        type: 'weapon',
        flags: fromCatalogue('FVjTuBCIefAgloUU'),
        system: {
          slug: 'staff',
          baseItem: 'staff',
          group: 'club',
          bulk: 1,
          category: 'simple',
          carryType: 'held',
          damage: { dice: 1, die: 'd4', damageType: 'bludgeoning' },
          traits: { value: ['two-hand-d8'], rarity: 'common' },
        },
      }),
      ...buildOf(mira),
    ],
    system: {
      summary: isRu ? 'Чародейка · Уровень 1' : 'Arcanist · Level 1',
      hp: { value: 16, max: 16 },
      details: {
        level: 1,
        keyAttribute: 'int',
        languages: mira.languages,
        age: isRu ? '27' : '27',
        biography: {
          appearance: isRu
            ? '<p>Чернила на пальцах, тёмный плащ и сумка, набитая свитками.</p>'
            : '<p>Ink on the fingers, a dark cloak and a bag full of scrolls.</p>',
          backstory: isRu
            ? '<p>Изгнание из академии за чтение запрещённой книги. Последняя её страница так и не нашлась.</p>'
            : '<p>Expelled from the academy for reading a forbidden book. Its last page has never been found.</p>',
          likes: isRu ? 'Старые библиотеки и крепкий чай.' : 'Old libraries and strong tea.',
          visibility: { appearance: true },
        },
      },
      attributes: {
        hp: { value: 16, temp: 0, flatBonus: 0 },
        heroPoints: { value: 1, max: 3 },
      },
      build: { attributes: { boosts: { 1: mira.freeBoosts } } },
      proficiencies: { skills: mira.skills },
      coins: { pp: 0, gp: 15, sp: 0, cp: 0 },
    },
  });

  const npcCaptain = createDocument('Actor', {
    name: isRu ? 'Капитан Корвин' : 'Captain Corvin',
    type: 'npc',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    items: [
      createDocument('Item', {
        name: isRu ? 'Алебарда' : 'Halberd',
        type: 'melee',
        system: {
          bonus: 10,
          damageRolls: [{ damage: '1d10+4', damageType: 'piercing' }],
          traits: { value: ['reach'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Ответный удар' : 'Reactive Strike',
        type: 'action',
        system: {
          actionType: 'reaction',
          actions: null,
          description: isRu
            ? 'Когда враг в пределах досягаемости совершает действие с признаком манипуляции или движения, капитан совершает Удар алебардой.'
            : 'When a creature within reach uses a manipulate or move action, make a melee Strike against it.',
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Приказ страже' : 'Guard Command',
        type: 'action',
        system: {
          actionType: 'action',
          actions: 1,
          description: isRu
            ? 'Союзники в пределах 30 фт получают бонус состояния +1 к броскам атаки до начала следующего хода капитана.'
            : 'Allies within 30 feet gain a +1 status bonus to attack rolls until the start of the captain’s next turn.',
        },
      }),
    ],
    system: {
      summary: isRu ? 'Страж переправы · Уровень 2' : 'Bridge Warden · Level 2',
      hp: { value: 30, max: 30 },
      details: {
        level: 2,
        blurb: isRu ? 'Опытный страж Старого моста.' : 'Veteran warden of the Old Bridge.',
        languages: ['common'],
      },
      abilities: { str: 4, dex: 2, con: 3, int: 0, wis: 2, cha: 2 },
      traits: { value: ['human', 'humanoid'], rarity: 'common' },
      attributes: {
        ac: 18,
        hp: { value: 30, max: 30, temp: 0, details: '' },
        perception: 8,
        speed: { land: 25 },
        saves: { fortitude: 9, reflex: 7, will: 6, details: '' },
      },
      skills: { athletics: { base: 9 }, intimidation: { base: 7 } },
    },
  });

  const npcScout = createDocument('Actor', {
    name: isRu ? 'Ночной разведчик' : 'Night Scout',
    type: 'npc',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    items: [
      createDocument('Item', {
        name: isRu ? 'Короткий меч' : 'Shortsword',
        type: 'melee',
        system: {
          bonus: 8,
          damageRolls: [{ damage: '1d6+2', damageType: 'piercing' }],
          traits: { value: ['agile', 'finesse'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Скрытная атака' : 'Sneak Attack',
        type: 'action',
        system: {
          actionType: 'passive',
          actions: null,
          description: isRu
            ? 'Наносит дополнительные 1d6 точного урона застигнутым врасплох целям.'
            : 'Deals an extra 1d6 precision damage to off-guard creatures.',
          rules: [
            {
              key: 'DamageDice',
              selector: 'strike-damage',
              category: 'precision',
              diceNumber: 1,
              dieSize: 'd6',
              predicate: ['target:condition:off-guard'],
            },
          ],
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Быстрый шаг в тень' : 'Shadow Step',
        type: 'action',
        system: {
          actionType: 'action',
          actions: 1,
          description: isRu
            ? 'Делает Шаг и пытается Спрятаться в тусклом свете или за укрытием.'
            : 'Steps and attempts to Hide in dim light or behind cover.',
        },
      }),
    ],
    system: {
      summary: isRu ? 'Скрытый наблюдатель · Уровень 1' : 'Shadowy Scout · Level 1',
      hp: { value: 16, max: 16 },
      details: {
        level: 1,
        blurb: isRu ? 'Таится в тенях за северной дверью.' : 'Lurks behind the north door.',
        languages: ['common'],
      },
      abilities: { str: 1, dex: 4, con: 1, int: 1, wis: 2, cha: 0 },
      traits: { value: ['human', 'humanoid'], rarity: 'common' },
      attributes: {
        ac: 17,
        hp: { value: 16, max: 16, temp: 0, details: '' },
        perception: 7,
        speed: { land: 30 },
        saves: { fortitude: 5, reflex: 9, will: 6, details: '' },
      },
      skills: { stealth: { base: 9 }, acrobatics: { base: 8 } },
      senses: [{ type: 'low-light-vision' }],
    },
  });

  const hero3 = createDocument('Actor', {
    name: isRu ? 'Ивва Тростник' : 'Ivva Reedwhistle',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    prototypeToken: {
      name: isRu ? 'Ивва' : 'Ivva',
      displayName: 'hover',
      actorLink: true,
      width: 1,
      height: 1,
      disposition: 'friendly',
      texture: { src: '', assetHash: null, scaleX: 1, scaleY: 1, tint: null },
      ring: {
        enabled: true,
        subjectSrc: null,
        subjectScale: 1,
        ringColor: '#8fb7a0',
        backgroundColor: '#1d2a24',
        effects: 1,
      },
      bars: [
        {
          attribute: 'attributes.hp',
          color: '#7fbf8e',
          visibility: 'always',
          showValues: 'all',
        },
      ],
      sight: { enabled: true, range: 0, angle: 360, visionMode: 'basic' },
    },
    items: [
      createDocument('Item', {
        name: isRu ? 'Рапира' : 'Rapier',
        img: 'systems/pf2e/icons/equipment/weapons/rapier.webp',
        type: 'weapon',
        flags: fromCatalogue('tH5GirEy7YB3ZgCk'),
        system: {
          slug: 'rapier',
          baseItem: 'rapier',
          bulk: 1,
          price: { value: { gp: 2 }, per: 1 },
          category: 'martial',
          group: 'sword',
          carryType: 'held',
          damage: { dice: 1, die: 'd6', damageType: 'piercing' },
          traits: { value: ['deadly-d8', 'disarm', 'finesse'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Короткий лук' : 'Shortbow',
        img: 'systems/pf2e/icons/equipment/weapons/shortbow.webp',
        type: 'weapon',
        flags: fromCatalogue('hIgqLgH3YcLZBeoT'),
        system: {
          slug: 'shortbow',
          baseItem: 'shortbow',
          hands: '1+',
          ammo: { baseType: 'arrows', builtIn: false, capacity: null },
          bulk: 1,
          price: { value: { gp: 3 }, per: 1 },
          category: 'martial',
          group: 'bow',
          carryType: 'worn',
          range: 60,
          reload: '0',
          damage: { dice: 1, die: 'd6', damageType: 'piercing' },
          traits: { value: ['deadly-d10'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Стрелы' : 'Arrows',
        img: 'systems/pf2e/icons/equipment/weapons/arrows.webp',
        type: 'ammo',
        flags: fromCatalogue('w2ENw2VMPcsbif8g'),
        system: {
          slug: 'arrows',
          price: { value: { sp: 1 }, per: 10 },
          baseItem: 'arrows',
          level: 0,
          quantity: 20,
          bulk: 'L',
          uses: { value: 1, max: 1, autoDestroy: true },
          traits: { value: ['consumable'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Алхимический огонь (Малый)' : "Alchemist's Fire (Lesser)",
        img: 'systems/pf2e/icons/equipment/alchemical-items/alchemical-bombs/alchemists-fire.webp',
        type: 'weapon',
        flags: fromCatalogue('yd3kEK21YknZLlcT'),
        system: {
          slug: 'alchemists-fire-lesser',
          price: { value: { gp: 3 }, per: 1 },
          level: 1,
          quantity: 3,
          bulk: 'L',
          category: 'martial',
          group: 'bomb',
          baseItem: 'alchemical-bomb',
          carryType: 'worn',
          range: 20,
          reload: '-',
          expend: 1,
          damage: {
            dice: 1,
            die: 'd8',
            damageType: 'fire',
            persistent: { number: 1, faces: null, type: 'fire' },
          },
          splashDamage: { value: 1 },
          traits: {
            value: ['alchemical', 'bomb', 'consumable', 'fire', 'splash'],
            rarity: 'common',
          },
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Кожаная броня' : 'Leather Armor',
        type: 'armor',
        flags: fromCatalogue('4tIVTg9wj56RrveA'),
        system: {
          slug: 'leather-armor',
          baseItem: 'leather-armor',
          group: 'leather',
          strength: 0,
          checkPenalty: -1,
          bulk: 1,
          price: { value: { gp: 2 }, per: 1 },
          category: 'light',
          carryType: 'worn',
          equipped: true,
          acBonus: 1,
          dexCap: 4,
        },
      }),
      ...buildOf(ivva),
    ],
    system: {
      summary: isRu ? 'Плут-разведчица · Уровень 1' : 'Scout Rogue · Level 1',
      hp: { value: 15, max: 15 },
      details: {
        level: 1,
        keyAttribute: 'dex',
        languages: ivva.languages,
        age: isRu ? '22' : '22',
        biography: {
          appearance: isRu
            ? '<p>Невысокий рост, быстрый взгляд и тростниковая свистулька на шнурке.</p>'
            : '<p>Short, quick-eyed, with a reed whistle on a string.</p>',
          backstory: isRu
            ? '<p>Детство на речных баржах и знание каждой тропы у болот.</p>'
            : '<p>A childhood on river barges and every path of the marshes known by heart.</p>',
          catchphrases: isRu
            ? '«Тише воды — ниже травы».'
            : '“Quieter than water, lower than grass.”',
          visibility: { appearance: true, personality: true },
        },
      },
      attributes: {
        hp: { value: 15, temp: 0, flatBonus: 0 },
        heroPoints: { value: 1, max: 3 },
      },
      build: { attributes: { boosts: { 1: ivva.freeBoosts } } },
      proficiencies: { skills: ivva.skills },
      coins: { pp: 0, gp: 12, sp: 5, cp: 0 },
    },
  });

  // The bow shoots the arrows of the pack
  const [, shortbow, arrows] = hero3.items;
  shortbow!.system = { ...shortbow!.system, selectedAmmoId: arrows!.id };

  // Something to try weaknesses, resistances and immunities on
  const npcSentry = createDocument('Actor', {
    name: isRu ? 'Костяной страж' : 'Bone Sentry',
    type: 'npc',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    items: [
      createDocument('Item', {
        name: isRu ? 'Ржавый меч' : 'Rusty Sword',
        type: 'melee',
        system: {
          bonus: 8,
          damageRolls: [{ damage: '1d8+2', damageType: 'slashing' }],
          traits: { value: ['versatile-p'], rarity: 'common' },
        },
      }),
    ],
    system: {
      summary: isRu ? 'Нежить из-под моста · Уровень 1' : 'Undead from under the Bridge · Level 1',
      hp: { value: 20, max: 20 },
      details: {
        level: 1,
        blurb: isRu
          ? 'Клинки скользят по костям, а огонь и дробящие удары берут их хорошо.'
          : 'Blades glance off its bones, but fire and heavy blows do not.',
        languages: ['common'],
      },
      abilities: { str: 3, dex: 2, con: 2, int: -5, wis: 1, cha: 0 },
      traits: { value: ['undead', 'skeleton', 'mindless'], rarity: 'common' },
      attributes: {
        ac: 16,
        hp: { value: 20, max: 20, temp: 0, details: '' },
        perception: 5,
        speed: { land: 25 },
        saves: { fortitude: 6, reflex: 7, will: 4, details: '' },
        iwr: {
          immunities: [
            'bleed',
            'death-effects',
            'disease',
            'paralyzed',
            'poison',
            'unconscious',
          ].map((type) => ({ type })),
          weaknesses: [{ type: 'fire', value: 3 }],
          resistances: [{ type: 'physical', value: 3, exceptions: ['bludgeoning'] }],
        },
      },
      skills: { athletics: { base: 6 } },
      senses: [{ type: 'darkvision' }],
    },
  });

  const npcCutthroat = createDocument('Actor', {
    name: isRu ? 'Речной головорез' : 'River Cutthroat',
    type: 'npc',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    items: [
      createDocument('Item', {
        name: isRu ? 'Тесак' : 'Cleaver',
        type: 'melee',
        system: {
          bonus: 7,
          damageRolls: [{ damage: '1d6+2', damageType: 'slashing' }],
          traits: { value: ['sweep'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Праща' : 'Sling',
        type: 'melee',
        system: {
          bonus: 6,
          damageRolls: [{ damage: '1d6', damageType: 'bludgeoning' }],
          traits: { value: ['range-increment-50'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Разбойничий наскок' : 'Bandit Rush',
        type: 'action',
        system: {
          actionType: 'action',
          actions: 2,
          description: isRu
            ? 'Перемещается на полную скорость и наносит Удар тесаком с бонусом обстоятельства +1.'
            : 'Strides up to its Speed and makes a Cleaver Strike with a +1 circumstance bonus.',
        },
      }),
    ],
    system: {
      summary: isRu ? 'Разбойник с переправы · Уровень 0' : 'Ford Bandit · Level 0',
      hp: { value: 15, max: 15 },
      details: {
        level: 0,
        blurb: isRu
          ? 'Требует «мостовую пошлину» с каждого путника.'
          : 'Demands a "bridge toll" from every traveller.',
        languages: ['common'],
      },
      abilities: { str: 3, dex: 2, con: 2, int: 0, wis: 0, cha: 0 },
      traits: { value: ['human', 'humanoid'], rarity: 'common' },
      attributes: {
        ac: 15,
        hp: { value: 15, max: 15, temp: 0, details: '' },
        perception: 5,
        speed: { land: 25 },
        saves: { fortitude: 6, reflex: 7, will: 3, details: '' },
      },
      skills: { athletics: { base: 6 }, intimidation: { base: 4 } },
    },
  });

  const loreFolder = createDocument('Folder', {
    name: isRu ? 'Материалы старта' : 'Starter Materials',
    type: 'JournalEntry',
    color: '#c9b07a',
  });

  const guideJournal = createDocument('JournalEntry', {
    name: isRu ? `Добро пожаловать в «${worldTitle}»` : `Welcome to "${worldTitle}"`,
    folder: loreFolder.id,
    ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    pages: [
      createDocument('JournalPage', {
        type: 'text',
        name: isRu ? 'Как начать игру' : 'How to start playing',
        content: isRu
          ? '<p>Этот мир создан со стартовой сценой <strong>«Постоялый двор у Старого моста»</strong>. Вы можете перетаскивать токены, открывать двери щелчком и бросать кубы в чате командой <code>/r 1d20+5</code>.</p><p>Нажмите на логотип слева сверху (или клавишу <strong>Esc</strong>), чтобы открыть игровое меню, пригласить игроков по LAN или вернуться к списку миров.</p><section class="secret"><strong>Заметка мастера:</strong> За северной дверью постоялого двора притаился ночной разведчик — игроки его не видят, пока вы не раскроете токен.</section>'
          : '<p>This world includes the starter scene <strong>"Old Bridge Wayhouse"</strong>. Drag tokens across the grid, click doors to open them, and roll dice in chat with <code>/r 1d20+5</code>.</p><p>Click the top-left logo (or press <strong>Esc</strong>) to open the game menu, invite players over LAN, or return to the worlds screen.</p><section class="secret"><strong>GM Note:</strong> A hidden Night Scout waits behind the north door — players cannot see hidden tokens until you reveal them.</section>',
      }),
      createDocument('JournalPage', {
        type: 'text',
        name: isRu ? 'Зацепка для сцены' : 'Scene hook',
        title: { show: true, level: 2 },
        content: isRu
          ? '<p>Капитан Корвин просит героев проверить, кто гасит сигнальный фонарь на старом мосту после полуночи. Проверка @Check[type:perception|dc:15]{Внимание КС 15} заметит свежие следы у северного крыльца.</p>'
          : '<p>Captain Corvin asks the party to investigate who keeps extinguishing the lantern on the old bridge after midnight. A @Check[type:perception|dc:15]{Perception DC 15} check spots fresh tracks by the north porch.</p>',
      }),
    ],
  });

  let pageSort = 0;
  const page = (name: string, content: string) =>
    createDocument('JournalPage', {
      type: 'text',
      name,
      title: { show: true, level: 1 },
      content,
      sort: (pageSort += 10),
    });

  const howToJournal = createDocument('JournalEntry', {
    name: isRu ? 'Как играть в Delve Tabletop Hub' : 'How to play Delve Tabletop Hub',
    folder: loreFolder.id,
    ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    pages: isRu
      ? [
          page(
            'Первые шаги',
            '<p>Слева — <strong>слои сцены</strong> (токены, стены, свет, звуки, заметки, плитки, рисунки, регионы) и их инструменты. Справа — <strong>боковая панель</strong>: чат, бой, сцены, персонажи, предметы, журнал, компендиумы и настройки.</p><p>Колесо мыши масштабирует карту, перетаскивание правой кнопкой двигает её. Клавиша <strong>Esc</strong> открывает игровое меню, в нём есть <strong>Справка</strong> со статьями и повтором обучения.</p>',
          ),
          page(
            'Сцена и токены',
            '<p>Перетащите токен героя мышью: путь измеряется по правилу 5-10-5, стены и закрытые двери останавливают движение и зрение. Щелчок по двери открывает её. Двойной щелчок по токену открывает лист персонажа.</p><p>Каждый герой видит только то, что в поле его зрения; исследованное остаётся под туманом. Токены без картинки получают геральдический портрет — свою картинку можно выбрать в <strong>Библиотеке файлов</strong>.</p>',
          ),
          page(
            'Броски и чат',
            '<p>Бросайте кубы командой <code>/r 1d20+5</code> или прямо с листа: щелчок по навыку, спасброску или удару. В карточке броска в чате есть кнопки урона и лечения, они применяют результат к выбранным токенам.</p><p>Бросок, видимый только мастеру: <code>/gmroll 1d20</code>. Кнопки <strong>Урон</strong>, <strong>½</strong>, <strong>×2</strong> и <strong>Лечение</strong> учитывают иммунитеты, слабости и сопротивления.</p>',
          ),
          page(
            'Пример боя: засада у моста',
            '<p>На дороге к югу от постоялого двора стоят двое <strong>речных головорезов</strong>. Чтобы провести тестовый бой:</p><ol><li>Откройте вкладку <strong>Бой</strong> на правой панели — бой уже подготовлен.</li><li>Нажмите <strong>Инициатива: все</strong>, чтобы перебросить инициативу, или оставьте подготовленные значения.</li><li>Нажмите <strong>Начать бой</strong>. Активный участник подсвечен золотым кольцом.</li><li>В свой ход у героя три действия: шаг (перетащите токен до 25 фт), Удар с листа персонажа, ещё один Удар со штрафом за множественные атаки.</li><li>Примените урон из карточки броска в чате, затем нажмите <strong>След. ход</strong>.</li><li>Когда у головорезов кончатся ОЗ, нажмите <strong>Завершить бой</strong>.</li></ol>',
          ),
          page(
            'Мастеру',
            '<p>Скрытые токены, заметки мастера и тайные броски не передаются игрокам по сети. Пригласите игроков из игрового меню: пункт <strong>Пригласить игроков</strong> покажет, как подключиться.</p><p>Новая сцена из своей карты: кнопка <strong>Сцена из изображения</strong> на верхней панели, затем выровняйте сетку по клеткам карты. Картинки, музыка и видео хранятся в <strong>Библиотеке файлов</strong>. Компендиум PF2e открывается на вкладке <strong>Компендиумы</strong>; существ и предметы можно перетаскивать на сцену и на листы.</p>',
          ),
        ]
      : [
          page(
            'First steps',
            '<p>On the left are the <strong>scene layers</strong> (tokens, walls, lights, sounds, notes, tiles, drawings, regions) and their tools. On the right is the <strong>sidebar</strong>: chat, combat, scenes, actors, items, journal, compendiums and settings.</p><p>The mouse wheel zooms the map; drag with the right button to pan. <strong>Esc</strong> opens the game menu, which has <strong>Help</strong> with articles and the tour replay.</p>',
          ),
          page(
            'Scene and tokens',
            '<p>Drag a hero token with the mouse: distance follows the 5-10-5 rule, and walls and closed doors stop movement and sight. Click a door to open it. Double-click a token to open its sheet.</p><p>Each hero sees only what is in their line of sight; explored areas stay under fog. Tokens without an image get a heraldic portrait; pick your own image in the <strong>File library</strong>.</p>',
          ),
          page(
            'Rolls and chat',
            '<p>Roll dice with <code>/r 1d20+5</code> or straight from a sheet: click a skill, save or Strike. The roll card in chat has damage and healing buttons that apply the result to the selected tokens.</p><p>A roll only the GM sees: <code>/gmroll 1d20</code>. The <strong>Damage</strong>, <strong>½</strong>, <strong>×2</strong> and <strong>Heal</strong> buttons respect immunities, weaknesses and resistances.</p>',
          ),
          page(
            'Example fight: ambush at the bridge',
            "<p>Two <strong>River Cutthroats</strong> wait on the road south of the wayhouse. To run a test fight:</p><ol><li>Open the <strong>Combat</strong> tab in the right sidebar: the encounter is ready.</li><li>Press <strong>Roll All</strong> to reroll initiative, or keep the prepared values.</li><li>Press <strong>Start Combat</strong>. The active combatant glows with a golden ring.</li><li>On a hero's turn you have three actions: Stride (drag the token up to 25 ft), Strike from the sheet, and another Strike with the multiple attack penalty.</li><li>Apply damage from the roll card in chat, then press <strong>Next Turn</strong>.</li><li>When the cutthroats drop to 0 HP, press <strong>End Combat</strong>.</li></ol>",
          ),
          page(
            'For the GM',
            '<p>Hidden tokens, GM notes and secret rolls never reach players over the network. Invite players from the game menu: <strong>Invite players</strong> shows how to connect.</p><p>A new scene from your own map: the <strong>Scene from image</strong> button in the top bar, then align the grid to the map squares. Images, music and video live in the <strong>File library</strong>. The PF2e compendium lives in the <strong>Compendiums</strong> tab; drag creatures and items onto the scene and onto sheets.</p>',
          ),
        ],
  });

  const tokenHero1 = createDocument('Token', {
    name: hero1.prototypeToken.name,
    actorId: hero1.id,
    actorLink: true,
    x: 600,
    y: 700,
    disposition: 'friendly',
    ring: hero1.prototypeToken.ring,
    bars: hero1.prototypeToken.bars,
    sight: hero1.prototypeToken.sight,
    light: hero1.prototypeToken.light,
  });
  const tokenHero2 = createDocument('Token', {
    name: hero2.prototypeToken.name,
    actorId: hero2.id,
    actorLink: true,
    x: 700,
    y: 700,
    disposition: 'friendly',
    ring: hero2.prototypeToken.ring,
    bars: hero2.prototypeToken.bars,
    sight: hero2.prototypeToken.sight,
  });
  const tokenHero3 = createDocument('Token', {
    name: hero3.prototypeToken.name,
    actorId: hero3.id,
    actorLink: true,
    x: 700,
    y: 800,
    disposition: 'friendly',
    ring: hero3.prototypeToken.ring,
    bars: hero3.prototypeToken.bars,
    sight: hero3.prototypeToken.sight,
  });
  const cutthroatRing = {
    enabled: true,
    subjectSrc: null,
    subjectScale: 1,
    ringColor: '#e06f6f',
    backgroundColor: '#2e1d1d',
    effects: 1,
  };
  const cutthroatBars = [
    {
      attribute: 'attributes.hp',
      color: '#e06f6f',
      visibility: 'owner' as const,
      showValues: 'owner' as const,
    },
  ];
  const tokenCutthroat1 = createDocument('Token', {
    name: isRu ? 'Головорез 1' : 'Cutthroat 1',
    actorId: npcCutthroat.id,
    actorLink: false,
    x: 1100,
    y: 1100,
    disposition: 'hostile',
    ring: cutthroatRing,
    bars: cutthroatBars,
  });
  const tokenCutthroat2 = createDocument('Token', {
    name: isRu ? 'Головорез 2' : 'Cutthroat 2',
    actorId: npcCutthroat.id,
    actorLink: false,
    x: 1300,
    y: 1100,
    disposition: 'hostile',
    ring: cutthroatRing,
    bars: cutthroatBars,
  });

  const playlist = createDocument('Playlist', {
    name: isRu ? 'Музыка таверны' : 'Wayhouse Music',
    channel: 'music',
    mode: 'sequential',
    sounds: [
      createDocument('PlaylistSound', {
        name: isRu ? 'Лютня у очага' : 'Lute by the Hearth',
        path: 'sounds/music/wayhouse-lute.wav',
        volume: 0.5,
        repeat: true,
      }),
    ],
  });

  const scene = createDocument('Scene', {
    name: isRu ? 'Постоялый двор у Старого моста' : 'Old Bridge Wayhouse',
    active: true,
    navigation: true,
    navOrder: 1,
    ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    playlistId: playlist.id,
    journalId: howToJournal.id,
    width: 1800,
    height: 1200,
    padding: 0.15,
    background: {
      src: backgroundHash ? `asset:${backgroundHash}` : '',
      assetHash: backgroundHash,
      color: '#2f3a28',
      offsetX: 0,
      offsetY: 0,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
    },
    darkness: 0.25,
    globalLight: { enabled: true, darknessMin: 0, darknessMax: 0.749 },
    fogExploration: true,
    sharedFog: true,
    grid: {
      type: 'square',
      size: 100,
      distance: 5,
      units: isRu ? 'фт' : 'ft',
      style: 'solidLines',
      diagonals: '5-10-5',
      color: '#c9b07a',
      alpha: 0.16,
      thickness: 1,
      offsetX: 0,
      offsetY: 0,
    },
    walls: [
      // Outer stone hall perimeter (400,200) -> (1400,1000)
      createDocument('Wall', { c: [400, 200, 900, 200] }),
      createDocument('Wall', { c: [900, 200, 1000, 200], ds: 'closed', ...WOODEN_DOOR }),
      createDocument('Wall', { c: [1000, 200, 1400, 200] }),
      createDocument('Wall', { c: [1400, 200, 1400, 1000] }),
      createDocument('Wall', { c: [1400, 1000, 900, 1000] }),
      createDocument('Wall', { c: [900, 1000, 800, 1000], ds: 'open', ...WOODEN_DOOR }),
      createDocument('Wall', { c: [800, 1000, 400, 1000] }),
      createDocument('Wall', { c: [400, 1000, 400, 200] }),
      // Inner partition separating the hearth room and storage room
      createDocument('Wall', { c: [900, 200, 900, 500] }),
      createDocument('Wall', { c: [900, 500, 900, 600], ds: 'closed', ...WOODEN_DOOR }),
      createDocument('Wall', { c: [900, 600, 900, 1000] }),
    ],
    sounds: [
      createDocument('AmbientSound', {
        x: 447,
        y: 600,
        radius: 45,
        path: 'sounds/ambient/hearth.wav',
        volume: 0.6,
        // Behind the walls of the common room the fire is still heard, but dully
        walls: false,
        effects: {
          base: { type: 'none', intensity: 5 },
          muffled: { type: 'lowpass', intensity: 7 },
        },
      }),
    ],
    lights: [
      createDocument('AmbientLight', {
        x: 447,
        y: 600,
        config: {
          bright: 25,
          dim: 45,
          color: '#f5b864',
          alpha: 0.45,
          animation: { type: 'flame', speed: 4, intensity: 4, reverse: false },
        },
      }),
      createDocument('AmbientLight', {
        x: 1150,
        y: 550,
        config: {
          bright: 20,
          dim: 35,
          color: '#d9c28f',
          alpha: 0.35,
          animation: { type: 'none', speed: 5, intensity: 5, reverse: false },
        },
      }),
      createDocument('AmbientLight', {
        x: 1480,
        y: 545,
        config: {
          bright: 5,
          dim: 15,
          color: '#f2c879',
          alpha: 0.4,
          animation: { type: 'flame', speed: 3, intensity: 3, reverse: false },
        },
      }),
    ],
    tokens: [
      tokenHero1,
      tokenHero2,
      tokenHero3,
      tokenCutthroat1,
      tokenCutthroat2,
      createDocument('Token', {
        name: npcSentry.name,
        actorId: npcSentry.id,
        actorLink: false,
        x: 1500,
        y: 1100,
        disposition: 'hostile',
        ring: { ...cutthroatRing, ringColor: '#b9b4a6', backgroundColor: '#22241f' },
        bars: cutthroatBars,
      }),
      createDocument('Token', {
        name: npcCaptain.name,
        actorId: npcCaptain.id,
        x: 600,
        y: 400,
        disposition: 'neutral',
        ring: {
          enabled: true,
          subjectSrc: null,
          subjectScale: 1,
          ringColor: '#d9c26f',
          backgroundColor: '#29261d',
          effects: 1,
        },
        bars: [
          {
            attribute: 'attributes.hp',
            color: '#d9c26f',
            visibility: 'owner',
            showValues: 'owner',
          },
        ],
      }),
      createDocument('Token', {
        name: npcScout.name,
        actorId: npcScout.id,
        x: 1100,
        y: 300,
        disposition: 'hostile',
        hidden: true,
        ring: {
          enabled: true,
          subjectSrc: null,
          subjectScale: 1,
          ringColor: '#e06f6f',
          backgroundColor: '#2e1d1d',
          effects: 1,
        },
        bars: [
          {
            attribute: 'attributes.hp',
            color: '#e06f6f',
            visibility: 'none',
            showValues: 'none',
          },
        ],
      }),
    ],
    notes: [
      createDocument('Note', {
        entryId: guideJournal.id,
        x: 650,
        y: 600,
        text: isRu ? 'Заметки о постоялом дворе' : 'Wayhouse notes',
      }),
    ],
    regions: [
      createDocument('Region', {
        name: isRu ? 'Кладовая: скрипучий пол' : 'Storage room: creaking floor',
        color: '#c9b07a',
        visibility: 'gm',
        shapes: [{ type: 'rectangle', x: 900, y: 500, width: 200, height: 100 }],
        behaviors: [
          createDocument('RegionBehavior', {
            type: 'scrollingText',
            name: isRu ? 'Половицы скрипят' : 'The boards creak',
            text: isRu ? 'Скрип!' : 'Creak!',
            color: '#f5d58a',
            once: true,
            events: ['tokenMoveIn'],
          }),
        ],
      }),
      createDocument('Region', {
        name: isRu ? 'Заросли у дороги' : 'Thicket by the road',
        color: '#79b882',
        visibility: 'layer',
        shapes: [{ type: 'rectangle', x: 1500, y: 800, width: 200, height: 200 }],
        behaviors: [
          createDocument('RegionBehavior', {
            type: 'movementCost',
            name: isRu ? 'Труднопроходимая местность' : 'Difficult terrain',
            difficulties: { walk: 2, crawl: 2 },
          }),
        ],
      }),
    ],
  });

  const combatant = (
    token: { id: string; name: string; actorId: string | null },
    initiative: number,
    isNpc: boolean,
  ) =>
    createDocument('Combatant', {
      actorId: token.actorId,
      tokenId: token.id,
      sceneId: scene.id,
      name: token.name,
      initiative,
      isNpc,
    });

  // Example fight «Ambush at the bridge»: prepared, not started (see the «How to play» journal).
  const combat = createDocument('Combat', {
    active: true,
    started: false,
    round: 0,
    turn: null,
    combatants: [
      combatant(tokenHero3, 21, false),
      combatant(tokenHero1, 18, false),
      combatant(tokenCutthroat1, 16, true),
      combatant(tokenHero2, 15, false),
      combatant(tokenCutthroat2, 12, true),
    ],
  });

  const starterParty = createDocument('Actor', {
    name: isRu ? 'Отряд искателей' : 'The Party',
    type: 'party',
    ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    prototypeToken: {
      name: isRu ? 'Отряд' : 'Party',
      actorLink: true,
      displayName: 'hover',
      disposition: 'friendly',
      bar1: { attribute: null },
      bar2: { attribute: null },
      bars: [],
      sight: { enabled: true, range: 0 },
    },
    system: {
      details: {
        description: '',
        campaignName: worldTitle,
        memberIds: [hero1.id, hero2.id, hero3.id],
        active: true,
      },
      coins: { pp: 0, gp: 15, sp: 40, cp: 0 },
    },
  });

  return {
    scenes: [scene],
    actors: [starterParty, hero1, hero2, hero3, npcCaptain, npcScout, npcCutthroat, npcSentry],
    journals: [howToJournal, guideJournal],
    folders: [loreFolder],
    combats: [combat],
    playlists: [playlist],
  };
}
