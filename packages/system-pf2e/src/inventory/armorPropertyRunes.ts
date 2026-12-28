import type { BilingualLabel, Rarity } from '../constants/index.js';
import type { Pf2eModifierInput } from '../rules/modifiers/index.js';

/** Armor property runes (`item/physical/runes.ts` of `foundryvtt/pf2e`). */
export interface ArmorPropertyRuneSpec extends BilingualLabel {
  readonly slug: string;
  readonly level: number;
  /** In gold pieces. */
  readonly price: number;
  readonly rarity: Rarity;
  readonly traits: readonly string[];
  readonly modifiers?: readonly Pf2eModifierInput[];
}

/** Item bonuses that the runes themselves give to the wearer. */
const BONUSES: Readonly<
  Record<string, Pick<Pf2eModifierInput, 'selector' | 'modifier' | 'predicate'>>
> = {
  shadow: { selector: 'stealth', modifier: 1 },
  greaterShadow: { selector: 'stealth', modifier: 2 },
  majorShadow: { selector: 'stealth', modifier: 3 },
  slick: {
    selector: 'acrobatics',
    modifier: 1,
    predicate: [{ or: ['action:escape', 'action:squeeze'] }],
  },
  greaterSlick: {
    selector: 'acrobatics',
    modifier: 2,
    predicate: [{ or: ['action:escape', 'action:squeeze'] }],
  },
  majorSlick: {
    selector: 'acrobatics',
    modifier: 3,
    predicate: [{ or: ['action:escape', 'action:squeeze'] }],
  },
};

const RARITY: Readonly<Record<string, Rarity>> = { c: 'common', u: 'uncommon', r: 'rare' };

/** One line is one rune: slug, level, price, rarity, traits, English, Russian. */
const RUNES = `
acidResistant|8|420|c|magical|Acid-Resistant|Кислотоустойчивая
advancing|9|625|c|magical|Advancing|Наступающая
aimAiding|6|225|c|magical|Aim-Aiding|Направляющая
antimagic|15|6500|u|magical|Antimagic|Антимагическая
assisting|5|125|c|magical|Assisting|Вспомогательная
bitter|9|135|u|magical poison|Bitter|Горькая
coldResistant|8|420|c|magical|Cold-Resistant|Холодоустойчивая
convincing|5|45|c|magical|Convincing|Убедительности
deathless|7|330|u|healing magical|Deathless|Бессмертная
electricityResistant|8|420|c|magical|Electricity-Resistant|Электроустойчивая
energyAdaptive|13|2600|c|magical|Energy Adaptive|Энергоадаптивная
ethereal|17|13500|c|magical|Ethereal|Эфирная
fireResistant|8|420|c|magical|Fire-Resistant|Огнеустойчивая
fortification|12|2000|c|magical|Fortification|Защитная
glamered|5|140|c|illusion magical|Glamered|Обманчивая
gliding|8|450|c|magical|Gliding|Планирующая
greaterAcidResistant|12|1650|c|magical|Greater Acid-Resistant|Улучшенная кислотоустойчивая
greaterAdvancing|16|8000|c|magical|Greater Advancing|Улучшенная наступающая
greaterColdResistant|12|1650|c|magical|Greater Cold-Resistant|Улучшенная холодоустойчивая
greaterConvincing|8|450|c|magical|Greater Convincing|Убедительности (улучшенная)
greaterDread|18|21000|u|emotion fear magical mental visual|Greater Dread|Улучшенная ужасающая
greaterElectricityResistant|12|1650|c|magical|Greater Electricity-Resistant|Улучшенная электроустойчивая
greaterFireResistant|12|1650|c|magical|Greater Fire-Resistant|Улучшенная огнеустойчивая
greaterFortification|19|24000|c|magical|Greater Fortification|Улучшенная защитная
greaterInvisibility|10|1000|c|illusion magical|Greater Invisibility|Улучшенная невидимости
greaterMoonweave|13|3000|c|magical|Greater Moonweave|Улучшенная руна лунного плетения
greaterQuenching|10|1000|c|magical|Greater Quenching|Улучшенная гашения
greaterReady|11|1200|c|magical|Greater Ready|Улучшенная готовности
greaterShadow|9|650|c|magical|Greater Shadow|Улучшенная теневая
greaterSlick|8|450|c|magical|Greater Slick|Улучшенная скользкая
greaterStanching|9|600|u|magical|Greater Stanching|Улучшенная свёртывающая
greaterSunweave|11|1200|c|magical|Greater Sunweave|Улучшенное солнечное плетение
greaterSwallowSpike|12|1750|c|magical|Greater Swallow-Spike|Улучшенная шипастая
greaterWinged|19|35000|c|magical|Greater Winged|Улучшенная крылатая
immovable|12|1800|u|magical|Immovable|Недвижная
implacable|11|1200|u|magical|Implacable|Неудержимая
invisibility|8|500|c|illusion magical|Invisibility|Невидимости
lesserDread|6|225|u|emotion fear magical mental visual|Lesser Dread|Малая ужасающая
magnetizing|10|900|c|magical|Magnetizing|Магнетическая
majorConvincing|16|9000|c|magical|Major Convincing|Убедительности (высшая)
majorMoonweave|17|14000|c|magical|Major Moonweave|Высшая руна лунного плетения
majorQuenching|14|4500|c|magical|Major Quenching|Высшая гашения
majorShadow|17|14000|c|magical|Major Shadow|Высшая теневая
majorSlick|16|9000|c|magical|Major Slick|Высшая скользкая
majorStanching|13|2500|u|magical|Major Stanching|Высшая свёртывающая
majorSunweave|18|24000|c|magical|Major Sunweave|Высшее солнечное плетение
majorSwallowSpike|16|19250|c|magical|Major Swallow-Spike|Высшая шипастая
malleable|9|650|c|magical metal|Malleable|Податливая
misleading|16|8000|c|illusion magical|Misleading|Кажущаяся
mobile|5|60|c|magical|Mobile|Подвижности
moderateDread|12|1800|u|emotion fear magical mental visual|Moderate Dread|Средняя ужасающая
moonweave|5|140|c|magical|Moonweave|Лунного плетения
portable|9|660|c|magical|Portable|Складная
quenching|6|250|c|magical|Quenching|Гашения
raiment|5|140|c|illusion magical|Raiment|Обманчивая
ready|6|200|c|magical|Ready|Готовности
rockBraced|13|3000|r|dwarf magical saggorak|Rock-Braced|Каменностойкая
safeguarding|13|2600|c|magical|Safeguarding|Оберегающая
selfSealing|7|320|c|magical|Self-Sealing|Самозапечатывания
shadow|5|55|c|magical|Shadow|Теневая
sidestepping|13|3000|u|magical|Sidestepping|Смещения
sinisterKnight|8|500|u|illusion magical|Sinister Knight|Зловещего рыцаря
sizeChanging|7|350|c|magical|Size-Changing|Изменения размера
slick|5|45|c|magical|Slick|Скользкая
soaring|14|3750|c|magical|Soaring|Парящая
spellwatch|13|3000|c|magical|Spellwatch|Сопротивления заклинаниям
stanching|5|130|u|magical|Stanching|Свёртывающая
sunweave|6|350|c|magical|Sunweave|Солнечного плетения
swallowSpike|6|200|c|magical|Swallow-Spike|Колючая
trueQuenching|18|24000|c|magical|True Quenching|Истинная гашения
trueStanching|17|12500|u|magical|True Stanching|Истинная свёртывающая
unnerving|7|350|c|magical|Unnerving|Наводящая ужас
winged|13|2500|c|magical|Winged|Крылатая
`;

export const ARMOR_PROPERTY_RUNES: Readonly<Record<string, ArmorPropertyRuneSpec>> =
  Object.fromEntries(
    RUNES.trim()
      .split('\n')
      .map((line) => {
        const [slug = '', level, price, rarity, traits = '', en = '', ru = ''] = line
          .trim()
          .split('|');
        const bonus = BONUSES[slug];
        const spec: ArmorPropertyRuneSpec = {
          slug,
          en,
          ru,
          level: Number(level),
          price: Number(price),
          rarity: RARITY[rarity ?? ''] ?? 'common',
          traits: traits.split(' '),
          ...(bonus
            ? {
                modifiers: [
                  {
                    ...bonus,
                    slug: `rune-${slug.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`,
                    label: ru,
                    labelRu: ru,
                    labelEn: en,
                    type: 'item',
                  },
                ],
              }
            : {}),
        };
        return [slug, spec];
      }),
  );
