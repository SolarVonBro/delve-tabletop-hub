import type { BilingualLabel } from '../constants/index.js';

/** `CONFIG.PF2E.ammoTypes`: kinds of ammunition, general ones and those made for one weapon. */
export interface AmmoType extends BilingualLabel {
  readonly slug: string;
  /** The general type this one is a variant of. */
  readonly parent: string | null;
  /** Shots of a full magazine; `0` for loose ammunition. */
  readonly magazine: number;
  readonly stackGroup: string | null;
  /** The base weapon it is made for. */
  readonly weapon: string | null;
}

/** Slug, English, Russian, parent, shots of a magazine, stack group, weapon. */
const TYPES = `
arrows|Arrows|Стрелы|||arrows|
blowgun-darts|Blowgun Darts|Стрелки|||blowgunDarts|
bolts|Bolts|Болты|||bolts|
rounds|Rounds|Патроны|||rounds10|
sling-bullets|Sling Bullets|Пращное ядро|||slingBullets|
spray-pellets|Spray Pellets|Дробь||||
wooden-taws|Wooden Taws|Деревянные шарики|||woodenTaws|
projectile-ammo|Projectile Ammo|Снаряды||||
magazine|Magazine|Магазин||5||
8-round-magazine|8-Round Magazine|Магазин на 8 патронов|magazine|8||barricade-buster
backpack-ballista-bolts|Backpack Ballista Bolts|Болты для рюкзака-баллисты||||backpack-ballista
backpack-catapult-stones|Backpack Catapult Stones|Камни для рюкзака-катапульты||||backpack-catapult
cutlery|Cutlery|Столовые приборы|rounds||rounds10|spoon-gun
magazine-with-6-pellets|Magazine with 6 Pellets|Магазин с 6 дробинами|magazine|6||air-repeater
magazine-with-8-pellets|Magazine with 8 Pellets|Магазин с 8 дробинами|magazine|8||long-air-repeater
repeating-crossbow-magazine|Repeating Crossbow Magazine|Магазин с пятью болтами|magazine|5||repeating-crossbow
repeating-hand-crossbow-magazine|Repeating Hand Crossbow Magazine|Многозарядный ручной арбалет (обойма)|magazine|5||repeating-hand-crossbow
repeating-heavy-crossbow-magazine|Repeating Heavy Crossbow Magazine|Магазин для тяжёлого многозарядного арбалета|magazine|5||repeating-heavy-crossbow
rounds-alicorn-trigger|Rounds (Alicorn Trigger)|Патроны (Курок аликорна)|rounds||rounds10|alicorn-trigger
rounds-arquebus|Rounds (Arquebus)|Патроны (Аркебуза)|rounds||rounds10|arquebus
rounds-axe-musket|Rounds (Axe Musket)|Патроны (Мушкет-топор)|rounds||rounds10|axe-musket
rounds-black-powder-knuckle-dusters|Rounds (Black Powder Knuckle Dusters)|Патроны (Пороховые кастеты)|rounds||rounds10|black-powder-knuckle-dusters
rounds-blunderbuss|Rounds (Blunderbuss)|Патроны (Мушкетон)|rounds||rounds10|blunderbuss
rounds-breath-blaster|Rounds (Breath Blaster)|Патроны (Дыхательный бластер)|rounds||rounds10|breath-blaster
rounds-cane-pistol|Rounds (Cane Pistol)|Патроны (Трость-пистолет)|rounds||rounds10|cane-pistol
rounds-clan-pistol|Rounds (Clan Pistol)|Патроны (Клановый пистоль)|rounds||rounds10|clan-pistol
rounds-coat-pistol|Rounds (Coat Pistol)|Патроны (Карманный пистолет)|rounds||rounds10|coat-pistol
rounds-dagger-pistol|Rounds (Dagger Pistol)|Патроны (Кинжал-пистолет)|rounds||rounds10|dagger-pistol
rounds-double-barreled-musket|Rounds (Double-Barreled Musket)|Патроны (Двуствольный мушкет)|rounds||rounds10|double-barreled-musket
rounds-double-barreled-pistol|Rounds (Double-Barreled Pistol)|Патроны (Двуствольный пистоль)|rounds||rounds10|double-barreled-pistol
rounds-dragon-mouth-pistol|Rounds (Dragon Mouth Pistol)|Патроны (Пистоль «пасть дракона»)|rounds||rounds10|dragon-mouth-pistol
rounds-drake-rifle|Rounds (Drake Rifle)|Патроны (Дрейковое ружьё)|rounds||rounds10|drake-rifle
rounds-dueling-pistol|Rounds (Dueling Pistol)|Патроны (Дуэльный пистоль)|rounds||rounds10|dueling-pistol
rounds-dwarven-scattergun|Rounds (Dwarven Scattergun)|Патроны (Дварфийский дробовик)|rounds||rounds5|dwarven-scattergun
rounds-explosive-dogslicer|Rounds (Explosive Dogslicer)|Патроны (Взрывной собачий тесак)|rounds||rounds5|explosive-dogslicer
rounds-fire-lance|Rounds (Fire Lance)|Патроны (Огненное копьё)|rounds||rounds10|fire-lance
rounds-flingflenser|Rounds (Flingflenser)|Патроны (Лезвиемёт)|rounds||rounds5|flingflenser
rounds-flintlock-musket|Rounds (Flintlock Musket)|Патроны (Кремневый мушкет)|rounds||rounds10|flintlock-musket
rounds-flintlock-pistol|Rounds (Flintlock Pistol)|Патроны (Кремневый пистоль)|rounds||rounds10|flintlock-pistol
rounds-fulmination-fang|Rounds (Fulmination Fang)|Патроны (Клык грома)|rounds||rounds10|fulmination-fang
rounds-gnome-amalgam-musket|Rounds (Gnome Amalgam Musket)|Патроны (Гномий амальгамный мушкет)|rounds||rounds10|gnome-amalgam-musket
rounds-gun-sword|Rounds (Gun Sword)|Патроны (Ружьё-меч)|rounds||rounds10|gun-sword
rounds-hammer-gun|Rounds (Hammer Gun)|Патроны (Ружьё-молот)|rounds||rounds10|hammer-gun
rounds-hand-cannon|Rounds (Hand Cannon)|Патроны (Ручная пушка)|rounds||rounds10|hand-cannon
rounds-harmona-gun|Rounds (Harmona Gun)|Патроны (Гармонное ружьё)|rounds||rounds5|harmona-gun
rounds-howler-pistol|Rounds (Howler Pistol)|Патроны (Ревущий пистолет)|rounds||rounds10|howler-pistol
rounds-jezail|Rounds (Jezail)|Патроны (Джезайль)|rounds||rounds10|jezail
rounds-leydroth-spellbreaker|Rounds (Leydroth Spellbreaker)|Патроны (Лейдротовый разрушитель заклинаний)|rounds||rounds10|leydroth-spellbreaker
rounds-mace-multipistol|Rounds (Mace Multipistol)|Патроны (Мультипистоль-булава)|rounds||rounds10|mace-multipistol
rounds-mithral-tree|Rounds (Dawnsilver Tree)|Патроны (Древо из рассветного серебра)|rounds||rounds10|mithral-tree
rounds-nightmares-lament|Rounds (Nightmare's Lament)|Патроны (Плач мары)|rounds||rounds10|nightmares-lament
rounds-pepperbox|Rounds (Pepperbox)|Патроны (Перечница)|rounds||rounds10|pepperbox
rounds-petrification-cannon|Rounds (Petrification Cannon)|Патроны (Окаменяющая пушка)|rounds||rounds10|petrification-cannon
rounds-piercing-wind|Rounds (Piercing Wind)|Патроны (Пронзающий ветер)|rounds||rounds10|piercing-wind
rounds-rapier-pistol|Rounds (Rapier Pistol)|Патроны (Пистолет-рапира)|rounds||rounds10|rapier-pistol
rounds-screech-shooter|Rounds (Screech Shooter)|Патроны (Визжащее стреляло)|rounds||rounds10|screech-shooter
rounds-shield-pistol|Rounds (Shield Pistol)|Патроны (Щит-пистоль)|rounds||rounds10|shield-pistol
rounds-shobhad-longrifle|Rounds (Shobhad Longrifle)|Патроны (Шобадская длинная винтовка)|rounds||rounds10|shobhad-longrifle
rounds-slide-pistol|Rounds (Slide Pistol)|Патроны (Пистоль со скользящим магазином)|rounds||rounds10|slide-pistol
rounds-spider-gun|Rounds (Spider Gun)|Патроны (Паучье ружьё)|rounds||rounds10|spider-gun
rounds-spike-launcher|Rounds (Spike Launcher)|Патроны (Шипомёт)|rounds||rounds10|spike-launcher
rounds-tentacle-cannon|Rounds (Tentacle Cannon)|Патроны (Щупальцевая пушка)|rounds||rounds10|tentacle-cannon
rounds-three-peaked-tree|Rounds (Three Peaked Tree)|Патроны (Трёхглавое древо)|rounds||rounds10|three-peaked-tree
rounds-triggerbrand|Rounds (Triggerbrand)|Патроны (Клинок со спуском)|rounds||rounds10|triggerbrand
`;

export const AMMO_TYPES: Readonly<Record<string, AmmoType>> = Object.fromEntries(
  TYPES.trim()
    .split('\n')
    .map((line) => {
      const [slug = '', en = '', ru = '', parent, magazine, stackGroup, weapon] = line
        .trim()
        .split('|');
      return [
        slug,
        {
          slug,
          en,
          ru,
          parent: parent || null,
          magazine: Number(magazine) || 0,
          stackGroup: stackGroup || null,
          weapon: weapon || null,
        },
      ];
    }),
);

/** `STACK_DEFINITIONS`: how many pieces of a group weigh as one. */
export const AMMO_STACKS: Readonly<Record<string, number>> = {
  arrows: 10,
  bolts: 10,
  slingBullets: 10,
  blowgunDarts: 10,
  woodenTaws: 10,
  rounds5: 5,
  rounds10: 10,
};

/** The packs spell the magazines of repeating weapons both ways. */
export function normalizeAmmoType(slug: string): string {
  if (slug === 'magazine-air-repeater') return 'magazine-with-6-pellets';
  const own = /^magazine-(?!with-)(.+)$/.exec(slug)?.[1];
  return own ? `${own}-magazine` : slug;
}
