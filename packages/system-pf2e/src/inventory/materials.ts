import type { BilingualLabel, Rarity } from '../constants/index.js';

/**
 * Precious materials (`item/physical/materials.ts` of `foundryvtt/pf2e`): the level, the price and the
 * rarity they give to an item, and Hardness with Hit Points for shields.
 */

export const MATERIAL_GRADES = ['low', 'standard', 'high'] as const;
export type MaterialGrade = (typeof MATERIAL_GRADES)[number];

export interface PreciousMaterialSpec extends BilingualLabel {
  readonly slug: string;
}

const NAMES = `
abysium|Abysium|Абисий
adamantine|Adamantine|Адамантин
aucturnite|Aucturnite|Актурнит
cold-iron|Cold Iron|Холодное железо
dawnsilver|Dawnsilver|Рассветное серебро
djezet|Djezet|Джезет
dragonhide|Dragonhide|Драконья шкура
dreamweb|Dreamweb|Паутина грёз
duskwood|Duskwood|Сумеречное дерево
grisantian-pelt|Grisantian Pelt|Гризантийская шкура
inubrix|Inubrix|Инубрикс
keep-stone|Keep Stone|Стражкамень
noqual|Noqual|Ноквал
orichalcum|Orichalcum|Орихалк
peachwood|Peachwood|Персиковое дерево
siccatite|Siccatite|Сиккатит
silver|Silver|Серебро
sisterstone|Sisterstone|Сестрин-камень
sisterstone-dusk|Sisterstone (Dusk)|Сестрин-камень (сумеречный)
sisterstone-scarlet|Sisterstone (Scarlet)|Сестрин-камень (алый)
sloughstone|Sloughstone|Сарколит
sovereign-steel|Sovereign Steel|Суверенная сталь
throneglass|Throneglass|Тронное стекло
warpglass|Warpglass|Искажённое стекло
`;

export const PRECIOUS_MATERIAL_SPECS: Readonly<Record<string, PreciousMaterialSpec>> =
  Object.fromEntries(
    NAMES.trim()
      .split('\n')
      .map((line) => {
        const [slug = '', en = '', ru = ''] = line.trim().split('|');
        return [slug, { slug, en, ru }];
      }),
  );

export const PRECIOUS_MATERIALS: readonly string[] = Object.keys(PRECIOUS_MATERIAL_SPECS);

/** `materialDamageEffects`: what damage made with the material counts as. */
export const MATERIAL_DAMAGE_EFFECTS: readonly string[] = PRECIOUS_MATERIALS.filter(
  (slug) =>
    ![
      'aucturnite',
      'dragonhide',
      'dreamweb',
      'grisantian-pelt',
      'sisterstone',
      'sloughstone',
      'throneglass',
    ].includes(slug),
);

const LEGACY_NAMES: Readonly<Record<string, string>> = {
  mithral: 'dawnsilver',
  darkwood: 'duskwood',
};

export function normalizePreciousMaterial(raw: string | null | undefined): string | null {
  const key = (raw ?? '').trim().toLowerCase();
  const slug = LEGACY_NAMES[key] ?? key;
  return slug in PRECIOUS_MATERIAL_SPECS ? slug : null;
}

export function getMaterialSpec(raw: string | null | undefined): PreciousMaterialSpec | null {
  const slug = normalizePreciousMaterial(raw);
  return slug ? PRECIOUS_MATERIAL_SPECS[slug]! : null;
}

export interface MaterialValuation {
  readonly level: number;
  /** In gold pieces. */
  readonly price: number;
  readonly rarity: Rarity;
  /** Shields only. */
  readonly hardness?: number;
  readonly maxHp?: number;
}
export type MaterialUse = 'weapon' | 'armor' | 'object' | 'buckler' | 'shield' | 'tower-shield';
type MaterialTable = Readonly<Record<string, Partial<Record<MaterialGrade, MaterialValuation>>>>;

const RARITY: Readonly<Record<string, Rarity>> = { c: 'common', u: 'uncommon', r: 'rare' };

/** One line is one material: low, standard and high grade as `level/price/rarity/hardness/HP`. */
const table = (text: string): MaterialTable =>
  Object.fromEntries(
    text
      .trim()
      .split('\n')
      .map((line) => {
        const [slug = '', ...cells] = line.trim().split('|');
        const grades: Partial<Record<MaterialGrade, MaterialValuation>> = {};
        MATERIAL_GRADES.forEach((grade, i) => {
          const [level, price, rarity, hardness, maxHp] = (cells[i] ?? '').split('/');
          if (!level) return;
          grades[grade] = {
            level: Number(level),
            price: Number(price),
            rarity: RARITY[rarity ?? ''] ?? 'common',
            ...(hardness ? { hardness: Number(hardness), maxHp: Number(maxHp) } : {}),
          };
        });
        return [slug, grades];
      }),
  );

export const MATERIAL_TABLES: Readonly<Record<MaterialUse, MaterialTable>> = {
  weapon: table(`
abysium||12/2000/r|18/24000/r
adamantine||11/1400/u|17/13500/u
aucturnite||11/920/r|17/9600/r
cold-iron|2/40/c|10/880/c|16/9000/c
dawnsilver||11/1400/u|17/13500/u
djezet||12/1800/r|18/22000/r
duskwood||11/1400/u|17/13500/u
inubrix||11/1400/r|17/13500/r
keep-stone|||18/22500/r
noqual||12/1600/r|18/24000/r
peachwood||12/2000/u|18/19000/u
orichalcum|||18/22500/r
siccatite||11/1400/r|17/15000/r
silver|2/40/c|10/880/c|16/9000/c
sisterstone-dusk|3/70/r|11/1200/r|19/32000/r
sisterstone-scarlet|3/70/r|11/1200/r|19/32000/r
sloughstone||8/3500/r|16/6000/r
sovereign-steel||12/1600/r|19/32000/r
throneglass|2/20/r|8/350/r|16/6000/r
warpglass|||17/14000/r
`),
  armor: table(`
abysium||12/2000/r|19/40000/r
adamantine||12/1600/u|19/32000/u
cold-iron|5/140/c|11/1200/c|18/20000/c
dawnsilver||12/1600/u|19/32000/u
djezet||12/1800/r|19/35000/r
dragonhide||12/1600/u|19/32000/u
dreamweb||5/150/r|14/3000/r
duskwood||12/1600/u|19/32000/u
grisantian-pelt||12/1800/r|19/33000/r
inubrix||11/1200/r|18/18000/r
keep-stone|||20/56000/r
noqual||12/1600/r|19/32000/r
orichalcum|||20/55000/r
siccatite||12/1600/r|19/32000/r
silver|5/140/c|11/1200/c|18/20000/c
sisterstone-dusk|5/140/r|10/1000/r|18/19500/r
sisterstone-scarlet|5/140/r|10/1000/r|18/19500/r
sovereign-steel||13/2400/r|20/50000/r
`),
  object: table(`
abysium||8/450/r|16/7500/r
adamantine||8/350/u|16/6000/u
cold-iron|2/20/c|7/250/c|15/4500/c
dawnsilver||8/350/u|16/6000/u
djezet||8/400/r|16/7000/r
duskwood||8/350/u|16/6000/u
inubrix||8/400/r|16/1600/r
keep-stone|||17/9000/r
noqual||8/400/r|16/7000/r
orichalcum|||17/10000/r
peachwood||8/500/u|16/7500/u
siccatite||8/350/r|16/6000/r
silver|2/20/c|7/250/c|15/4500/c
sisterstone|3/30/r|8/350/r|16/5500/r
sovereign-steel||9/500/r|17/8000/r
throneglass|2/20/r|8/350/r|16/6000/r
warpglass|||17/8000/r
`),
  buckler: table(`
abysium||8/400/r/4/16|16/8000/r/7/28
adamantine||8/400/u/8/32|16/8000/u/11/44
cold-iron|2/30/c/3/12|7/300/c/5/20|15/5000/c/8/32
dawnsilver||8/400/u/3/12|16/8000/u/6/24
djezet||9/600/r/3/12|16/8000/r/6/24
dragonhide||8/400/u/2/8|16/8000/u/5/20
duskwood||8/400/u/3/12|16/8000/u/5/20
inubrix||7/320/r/2/8|15/5000/r/5/20
noqual|||17/14000/r/7/28
orichalcum|||17/12000/r/14/56
siccatite||8/400/r/4/16|16/8000/r/7/28
silver|2/30/c/1/4|7/300/c/3/12|15/5000/c/6/24
`),
  shield: table(`
abysium||8/440/r/6/24|16/8800/r/10/40
adamantine||8/440/u/10/40|16/8800/u/13/52
cold-iron|2/34/c/5/20|7/340/c/7/28|15/5500/c/10/40
dawnsilver||8/440/u/5/20|16/8800/u/8/32
djezet||9/660/r/5/20|16/8800/r/8/32
dragonhide||8/440/u/4/16|16/8800/u/7/28
duskwood||8/440/u/5/20|16/8800/u/8/32
inubrix||7/352/r/4/16|15/5500/r/7/28
keep-stone|||17/13200/r/11/46
noqual|||17/15400/r/10/40
orichalcum|||17/13200/r/16/64
siccatite||8/440/r/6/24|16/8800/r/10/40
silver|2/34/c/3/12|7/340/c/5/20|15/5500/c/8/32
`),
  'tower-shield': table(`
duskwood||8/560/u/5/20|16/11200/u/8/32
`),
};

const BUCKLERS: ReadonlySet<string> = new Set([
  'buckler',
  'casters-targe',
  'dart-shield',
  'gauntlet-buckler',
  'heavy-rondache',
  'klar',
]);
const TOWER_SHIELDS: ReadonlySet<string> = new Set(['fortress-shield', 'tower-shield']);

/** Which table an item is made by, or `null` when its material does not matter. */
export function materialUseOf(type: string, baseItem?: string | null): MaterialUse | null {
  if (type === 'weapon' || type === 'armor') return type;
  if (type !== 'shield') return null;
  if (BUCKLERS.has(baseItem ?? '')) return 'buckler';
  return TOWER_SHIELDS.has(baseItem ?? '') ? 'tower-shield' : 'shield';
}

export function materialValuation(
  type: string,
  baseItem: string | null | undefined,
  material: string | null | undefined,
  grade: string | null | undefined,
): MaterialValuation | null {
  const use = materialUseOf(type, baseItem);
  const slug = normalizePreciousMaterial(material);
  if (!use || !slug || !grade) return null;
  return MATERIAL_TABLES[use][slug]?.[grade as MaterialGrade] ?? null;
}
