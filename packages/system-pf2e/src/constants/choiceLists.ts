/**
 * Lists of `CONFIG.PF2E` that rules offer as choices, with the names of the official English and the
 * Babele Russian translation. One line is one choice: slug, English, Russian.
 */
export interface ListedChoice {
  readonly value: string;
  readonly en: string;
  readonly ru: string;
}
export type ChoiceList = readonly ListedChoice[];

const list = (text: string): ChoiceList =>
  text
    .trim()
    .split('\n')
    .map((line) => {
      const [value = '', en = '', ru = ''] = line.split('|');
      return { value, en, ru };
    });

/** `deityDomains` */
export const DEITY_DOMAINS: ChoiceList = list(`
abomination|Abomination|Отвращение
air|Air|Воздух
air-apocryphal|Air (apocryphal)|Воздух (апокрифический)
ambition|Ambition|Амбиции
ambition-apocryphal|Ambition (apocryphal)|Амбиции (апокрифический)
change|Change|Изменение
cities|Cities|Города
cold|Cold|Холод
confidence|Confidence|Уверенность
confidence-apocryphal|Confidence (apocryphal)|Уверенность (апокрифический)
creation|Creation|Творение
darkness|Darkness|Тьма
darkness-apocryphal|Darkness (apocryphal)|Тьма (апокрифический)
death|Death|Смерть
death-apocryphal|Death (apocryphal)|Смерть (апокрифический)
decay|Decay|Тление
delirium|Disorientation|Дезориентация
destruction|Destruction|Разрушение
dreams|Dreams|Сны
dust|Dust|Прах
duty|Duty|Долг
earth|Earth|Земля
family|Family|Семья
fate|Fate|Судьба
fate-apocryphal|Fate (apocryphal)|Судьба (апокрифический)
fire|Fire|Огонь
fire-apocryphal|Fire (apocryphal)|Огонь (апокрифический)
freedom|Freedom|Свобода
glyph|Glyph|Глиф
healing|Healing|Лечение
indulgence|Indulgence|Потворство
indulgence-apocryphal|Indulgence (apocryphal)|Потворство (апокрифический)
introspection|Introspection|Самоанализ
knowledge|Knowledge|Знание
knowledge-apocryphal|Knowledge (apocryphal)|Знание (апокрифический)
lightning|Lightning|Молния
luck|Luck|Удача
magic|Magic|Магия
metal|Metal|Металл
might|Might|Мощь
might-apocryphal|Might (apocryphal)|Мощь (апокрифический)
moon|Moon|Луна
naga|Naga|Нага
nature|Nature|Природа
nightmares|Nightmares|Кошмары
pain|Pain|Боль
passion|Passion|Страсть
perfection|Perfection|Совершенство
plague|Plague|Мор
protection|Protection|Защита
repose|Repose|Покой
secrecy|Secrecy|Тайна
secrecy-apocryphal|Secrecy (apocryphal)|Тайна (апокрифический)
sorrow|Sorrow|Печаль
soul|Soul|Душа
star|Star|Звёзды
sun|Sun|Солнце
swarm|Swarm|Стая
time|Time|Время
toil|Toil|Труд
travel|Travel|Путешествия
travel-apocryphal|Travel (apocryphal)|Путешествия (апокрифический)
trickery|Trickery|Лукавство
truth|Truth|Истина
tyranny|Tyranny|Тирания
undeath|Undeath|Нежить
vigil|Vigil|Дозор
void|Nothingness|Пустота
water|Water|Вода
water-apocryphal|Water (apocryphal)|Вода (апокрифический)
wealth|Wealth|Богатство
wood|Wood|Дерево
wyrmkin|Dragon|Дракон
zeal|Zeal|Рвение
`);

/** `specificLore`: kinds of Lore that rules know by name. */
export const SPECIFIC_LORES: ChoiceList = list(`
abyssal-lore|Abyssal|Бездна
academia-lore|Academia|Академия
accounting-lore|Accounting|Бухгалтерия
acting-lore|Acting|Актёрское искусство
acupuncture-lore|Acupuncture|Иглоукалывание
alchemical-lore|Alchemical|Алхимия
alcohol-lore|Alcohol|Алкоголь
algollthu-lore|Algollthu|Алголлту
anatomy-lore|Anatomy|Анатомия
android-lore|Android|Андроиды
animal-lore|Animal|Животные
architecture-lore|Architecture|Архитектура
art-lore|Art|Искусство
aspis-consortium-lore|Aspis Consortium|Консорциум Аспис
assassin-lore|Assassin|Ассасины
astrology-lore|Astrology|Астрология
astronomy-lore|Astronomy|Астрономия
axis-lore|Axis|Аксис
azlanti-lore|Azlanti|Азланти
banditry-lore|Banditry|Бандитизм
boneyard-lore|Boneyard|Погост
business-lore|Business|Предпринимательство
cartography-lore|Cartography|Картография
cave-lore|Cave|Пещеры
circus-lore|Circus|Цирк
clockwork-lore|Clockwork|Часовые механизмы
clown-lore|Clown|Клоунада
cooking-lore|Cooking|Кулинария
crowd-lore|Crowd|Толпа
cryptography-lore|Cryptography|Криптография
curse-lore|Curse|Проклятия
delve-lore|Delve|Делв
demon-lore|Demon|Демоны
desert-lore|Desert|Пустыня
devil-lore|Devil|Дьяволы
devourer-lore|Devourer|Пожиратель
dragon-lore|Dragon|Драконы
droskar-lore|Droskar|Дроскар
dueling-lore|Dueling|Дуэли
dwarf-lore|Dwarf|Дварфы
elf-lore|Elf|Эльфы
engineering-lore|Engineering|Инженерия
espionage-lore|Espionage|Шпионаж
farming-lore|Farming|Земледелие
fashion-lore|Fashion|Мода
fey-lore|Fey|Феи
fiend-lore|Fiend|Исчадия
firearm-lore|Firearm|Огнестрельное оружие
fireworks-lore|Fireworks|Фейерверки
first-world-lore|First World|Первый Мир
forest-lore|Forest|Лес
fortune-telling-lore|Fortune-Telling|Гадание
funeral-lore|Funeral|Похороны
fungus-lore|Fungus|Грибы
games-lore|Games|Игры
gem-lore|Gem|Самоцветы
genealogy-lore|Genealogy|Генеалогия
genie-lore|Genie|Джинны
gladatorial-lore|Gladatorial|Гладиаторы
goblin-lore|Goblin|Гоблины
government-lore|Government|Управление
green-faith-lore|Green Faith|Зелёная вера
guild-lore|Guild|Гильдии
hag-lore|Hag|Карги
halfling-lore|Halfling|Полурослики
hazard-lore|Hazard|Опасности
hell-lore|Hell|Ад
hellknight-lore|Hellknight|Адские рыцари
heraldry-lore|Heraldry|Геральдика
herbalism-lore|Herbalism|Травничество
herding-lore|Herding|Скотоводство
history-lore|History|История
hunting-lore|Hunting|Охота
insect-lore|Insect|Насекомые
island-lore|Island|Острова
kalistrade-lore|Kalistrade|Калистрад
labor-lore|Labor|Труд
lao-shu-po-lore|Lao Shu Po|Лао Шу По
legal-lore|Legal|Юриспруденция
legendary-beast-lore|Legendary Beast|Легендарные звери
leshy-lore|Leshy|Леши
library-lore|Library|Библиотеки
lissala-lore|Lissala|Лиссала
magical-terrain-lore|Magical Terrain|Магическая местность
magitech-lore|Magitech|Магитех
market-lore|Market|Рынок
media-lore|Media|Средства информации
mercantile-lore|Mercantile|Торговля
mercenary-lore|Mercenary|Наёмники
mining-lore|Mining|Горное дело
music-lore|Music|Музыка
necromancy-lore|Necromancy|Некромантия
netherworld-lore|Netherworld|Нижний мир
ocean-lore|Ocean|Океан
ooze-lore|Ooze|Слизи
orc-lore|Orc|Орки
piloting-lore|Piloting|Пилотирование
piracy-lore|Piracy|Пиратство
plains-lore|Plains|Равнины
planar-rift-lore|Planar Rift|Планарные разломы
plane-of-air-lore|Plane of Air|План Воздуха
plane-of-earth-lore|Plane of Earth|План Земли
plane-of-fire-lore|Plane of Fire|План Огня
plane-of-metal-lore|Plane of Metal|План Металла
plane-of-water-lore|Plane of Water|План Воды
plane-of-wood-lore|Plane of Wood|План Дерева
plant-lore|Plant|Растения
poetry-lore|Poetry|Поэзия
politics-lore|Politics|Политика
portal-lore|Portal|Порталы
revolution-lore|Revolution|Революция
robot-lore|Robot|Роботы
rope-lore|Rope|Верёвки
sailing-lore|Sailing|Мореплавание
salvage-lore|Salvage|Сбор трофеев
scam-lore|Scam|Мошенничество
scouting-lore|Scouting|Разведка
scribing-lore|Scribing|Письмо
sericulture-lore|Sericulture|Шелководство
shadow-plane-lore|Shadow Plane|План Теней
spirit-lore|Spirit|Духи
sports-lore|Sports|Спорт
stabling-lore|Stabling|Конюшенное дело
star-lore|Star|Звёзды
surgery-lore|Surgery|Хирургия
swamp-lore|Swamp|Болота
tanning-lore|Tanning|Дубление кож
tea-lore|Tea|Чай
technology-lore|Technology|Технология
theater-lore|Theater|Театр
travel-lore|Travel|Путешествия
undead-lore|Undead|Нежить
underworld-lore|Underworld|Преступный мир
urgathoa-lore|Urgathoa|Ургатоа
vampire-lore|Vampire|Вампиры
vehicle-lore|Vehicle|Транспорт
warfare-lore|Warfare|Война
weather-lore|Weather|Погода
wilderness-lore|Wilderness|Дикая природа
wisp-lore|Wisp|Огоньки
zombie-lore|Zombie|Зомби
absalom-lore|Absalom|Абсалом
alkenstar-lore|Alkenstar|Алкенстар
ancient-osirion-lore|Ancient Osirion|Древний Осирион
aroden-lore|Aroden|Ароден
athamaru-lore|Athamaru|Атамару
automaton-lore|Automaton|Автоматоны
awakened-animal-lore|Awakened Animal|Пробуждённые животные
azlant-lore|Azlant|Азлант
badlands-lore|Badlands|Пустоши
belkzen-lore|Belkzen|Белькзен
breachill-lore|Breachill|Бричилл
brigh-lore|Brigh|Брай
bugbear-lore|Bugbear|Багбиры
catfolk-lore|Catfolk|Кошачий народ
centaur-lore|Centaur|Кентавры
cheliax-lore|Cheliax|Челиакс
crimson-reclaimers-lore|Crimson Reclaimers|Багровые мстители
dahak-lore|Dahak|Дахак
deskari-lore|Deskari|Дескари
dreamlands-lore|Dreamlands|Страна Снов
dwarven-pantheon-lore|Dwarven Pantheon|Пантеон дварфов
faun-lore|Faun|Фавны
firebrand-lore|Firebrand|Поджигатели
fleshforged-lore|Fleshforged|Плотекованые
fleshwarp-lore|Fleshwarp|Искажённые плотью
goka-lore|Goka|Гока
gorum-lore|Gorum|Горум
gremlin-lore|Gremlin|Гремлины
harrow-lore|Harrow|Хэрроу
hero-god-lore|Hero-God|Герой-бог
highhelm-lore|Highhelm|Хайхельм
hillcross-lore|Hillcross|Хиллкросс
hobgoblin-lore|Hobgoblin|Хобгоблины
isger-lore|Isger|Исгер
jotunborn-lore|Jotunborn|Йотунорождённые
kaiju-lore|Kaiju|Кайдзю
kholo-lore|Kholo|Холо
kintargo-lore|Kintargo|Кинтарго
kobold-lore|Kobold|Кобольды
lizardfolk-lore|Lizardfolk|Ящеролюды
loremaster-lore|Loremaster|Хранители знаний
magaambya-lore|Magaambya|Магаамбия
mana-wastes-lore|Mana Wastes|Пустоши Маны
merfolk-lore|Merfolk|Морской народ
minotaur-lore|Minotaur|Минотавры
mzali-lore|Mzali|Мзали
nantambu-lore|Nantambu|Нантамбу
nymph-lore|Nymph|Нимфы
orc-pantheon-lore|Orc Pantheon|Пантеон орков
otari-lore|Otari|Отари
pathfinder-society-lore|Pathfinder Society|Общество искателей
quah-lore|Quah|Куа
ratfolk-lore|Ratfolk|Крысиный народ
razmir-lore|Razmir|Разимир
roseguard-lore|Roseguard|Розовая стража
samsaran-lore|Samsaran|Самсараны
sandpoint-lore|Sandpoint|Сэндпоинт
sarangay-lore|Sarangay|Сарангаи
sarkorian-history-lore|Sarkorian History|История Саркориса
shelyn-lore|Shelyn|Шелин
shining-sentinels-lore|Shining Sentinels|Сияющие стражи
shory-lore|Shory|Шори
sprite-lore|Sprite|Спрайты
strix-lore|Strix|Стриксы
surki-lore|Surki|Сурки
tanuki-lore|Tanuki|Тануки
tengu-lore|Tengu|Тэнгу
thassilon-lore|Thassilon|Тассилон
thassilonian-history-lore|Thassilonian History|История Тассилона
treerazer-lore|Treerazer|Трирейзер
tripkee-lore|Tripkee|Трипки
wayang-lore|Wayang|Ваянги
westcrown-lore|Westcrown|Весткраун
wild-mimic-lore|Wild Mimic|Дикие мимики
xin-edasseril-lore|Xin-Edasseril|Син-Эдассерил
yaksha-lore|Yaksha|Якша
yaoguai-lore|Yaoguai|Яогуаи
zevgavizeb-lore|Zevgavizeb|Зевгавизеб
`);

/** `baseArmorTypes` of the armor in the compendium. */
export const BASE_ARMORS: ChoiceList = list(`
armored-cloak|Armored Cloak|Бронированный плащ
armored-coat|Armored Coat|Бронированное пальто
bastion-plate|Bastion Plate|Латы бастиона
breastplate|Breastplate|Нагрудник
buckle-armor|Buckle Armor|Броня с пряжками
ceramic-plate|Ceramic Plate|Керамические латы
chain-mail|Chain Mail|Кольчуга
chain-shirt|Chain Shirt|Кольчужная рубаха
coral-armor|Coral Armor|Коралловый доспех
explorers-clothing|Explorer's Clothing|Одежда исследователя
fortress-plate|Fortress Plate|Крепостные латы
full-plate|Full Plate|Полный латный доспех
gi|Gi|Ги
half-plate|Half Plate|Кольчужно-латный доспех
hellknight-breastplate|Hellknight Breastplate|Нагрудник Рыцарей Преисподней
hellknight-half-plate|Hellknight Half Plate|Полулаты Рыцарей Преисподней
hellknight-plate|Hellknight Plate|Латы Рыцарей Преисподней
hide-armor|Hide Armor|Сыромятный доспех
kilted-breastplate|Kilted Breastplate|Нагрудник с килтом
lamellar-breastplate|Lamellar Breastplate|Ламеллярный нагрудник
lattice-armor|Lattice Armor|Решётчатый доспех
leaf-weave|Leaf Weave|Лиственная броня
leather-armor|Leather Armor|Кожаный доспех
leather-lamellar|Leather Lamellar|Кожаный ламеллярный доспех
mantis-shell|Mantis Shell|Панцирь богомола
niyahaat|Niyaháat|Нийахаат
o-yoroi|O-Yoroi|О-ёрой
padded-armor|Padded Armor|Стёганый доспех
power-suit|Power Suit|Силовой комплект
quilted-armor|Quilted Armor|Стёганка
rattan-armor|Rattan Armor|Ротанговый доспех
sankeit|Sankeit|Санкейт
scale-mail|Scale Mail|Чешуйчатый доспех
scroll-robes|Scroll Robes|Роба свитков
splint-mail|Splint Mail|Пластинчатый доспех
studded-leather-armor|Studded Leather Armor|Клёпаный кожаный доспех
subterfuge-suit|Subterfuge Suit|Диверсионный комплект
wooden-breastplate|Wooden Breastplate|Деревянный нагрудник
`);

/** `baseShieldTypes` of the shields in the compendium. */
export const BASE_SHIELDS: ChoiceList = list(`
buckler|Buckler|Баклер
casters-targe|Caster's Targe|Тарч заклинателя
dart-shield|Dart Shield|Щит-дротикомет
fiendsbane-shield|Fiendsbane Shield|Щит-погибель извергов
fortress-shield|Fortress Shield|Щит-крепость
gauntlet-buckler|Gauntlet Buckler|Рукавица-баклер
harnessed-shield|Harnessed Shield|Щит с креплением
heavy-rondache|Heavy Rondache|Тяжёлый рондаш
hide-shield|Hide Shield|Щит из шкуры
klar|Klar|Клар
meteor-shield|Meteor Shield|Щит-метеор
razor-disc|Razor Disc|Диск с лезвиями
salvo-shield|Salvo Shield|Залповый щит
steel-shield|Steel Shield|Стальной щит
swordstealer-shield|Swordstealer Shield|Щит-похититель мечей
tower-shield|Tower Shield|Башенный щит
wooden-shield|Wooden Shield|Деревянный щит
`);

/** `baseWeaponTypes` of the weapons in the compendium. */
export const BASE_WEAPONS: ChoiceList = list(`
adze|Adze|Тесло
air-repeater|Air Repeater|Пневматический многозарядный пистолет
aklys|Aklys|Аклис
alchemical-bomb|Alchemical Bomb|Алхимическая бомба
alchemical-crossbow|Alchemical Crossbow|Алхимический арбалет
aldori-dueling-sword|Aldori Dueling Sword|Дуэльный меч Алдори
arbalest|Arbalest|Осадный арбалет
arquebus|Arquebus|Аркебуза
asp-coil|Asp Coil|Спираль аспида
atlatl|Atlatl|Атлатль
axe-musket|Axe Musket|Мушкет-топор
backpack-ballista|Backpack Ballista|Рюкзак-баллиста
backpack-catapult|Backpack Catapult|Рюкзак-катапульта
barricade-buster|Barricade Buster|Cокрушитель баррикад
bastard-sword|Bastard Sword|Меч-бастард
battle-axe|Battle Axe|Боевой топор
battle-lute|Battle Lute|Боевая лютня
battle-saddle|Battle Saddle|Боевое седло
bec-de-corbin|Bec de Corbin|Бек де корбен
big-boom-gun|Big Boom Gun|Пушка большого бума
black-powder-knuckle-dusters|Black Powder Knuckle Dusters|Пороховые кастеты
bladed-diabolo|Bladed Diabolo|Клинковое диаболо
bladed-gauntlet|Bladed Gauntlet|Перчатка с клинком
bladed-hoop|Bladed Hoop|Клинковый обруч
bladed-scarf|Bladed Scarf|Шарф с лезвиями
bladesweeper|Bladesweeper|Размашистый клинок
blowgun|Blowgun|Духовая трубка
blunderbuss|Blunderbuss|Мушкетон
bo-staff|Bo Staff|Бо
boarding-axe|Boarding Axe|Абордажный топор
boarding-pike|Boarding Pike|Абордажная пика
bola|Bola|Болас
boomerang|Boomerang|Бумеранг
bow-staff|Bow Staff|Посох-лук
breaching-pike|Breaching Pike|Пробивная пика
broadspear|Broadspear|Широкое копьё
butchering-axe|Butchering Axe|Мясницкий топор
butterfly-sword|Butterfly Sword|Меч-бабочка
buugeng|Buugeng|Бугенг
cane-pistol|Cane Pistol|Трость-пистолет
capturing-spetum|Capturing Spetum|Ловчий спетум
chain-sword|Chain Sword|Цепной меч
chakram|Chakram|Чакра
chakri|Chakri|Чакри
clan-dagger|Clan Dagger|Клановый кинжал
clan-pistol|Clan Pistol|Клановый пистоль
claw-blade|Claw Blade|Клинок-коготь
club|Club|Дубинка
coat-pistol|Coat Pistol|Карманный пистолет
combat-fishing-pole|Combat Fishing Pole|Боевая удочка
combat-grapnel|Combat Grapnel|Боевой абордажный крюк
combat-lure|Combat Lure|Боевая приманка
composite-longbow|Composite Longbow|Композитный длинный лук
composite-shortbow|Composite Shortbow|Композитный короткий лук
corset-knife|Corset Knife|Корсетный нож
crescent-cross|Crescent Cross|Арбалет-полумесяц
crossbow|Crossbow|Арбалет
dagger|Dagger|Кинжал
dagger-pistol|Dagger Pistol|Кинжал-пистолет
daikyu|Daikyu|Дайкю
dancers-spear|Dancer's Spear|Копьё танцора
dandpatta|Dandpatta|Пата
dart|Dart|Дротик
dogslicer|Dogslicer|Собачий тесак
donchak|Donchak|Дончак
double-barreled-musket|Double-Barreled Musket|Двуствольный мушкет
double-barreled-pistol|Double-Barreled Pistol|Двуствольный пистоль
dragon-mouth-pistol|Dragon Mouth Pistol|Пистоль "пасть дракона"
dueling-pistol|Dueling Pistol|Дуэльный пистоль
dueling-spear|Dueling Spear|Дуэльное копьё
dwarven-dorn-dergar|Dwarven Dorn-Dergar|Дварфийский дорн-дергар
dwarven-scattergun|Dwarven Scattergun|Дварфийский дробовик
dwarven-war-axe|Dwarven War Axe|Дварфийская секира
earthbreaker|Earthbreaker|Землелом
elven-branched-spear|Elven Branched Spear|Эльфийское разветвлённое копьё
elven-curve-blade|Elven Curve Blade|Эльфийская сабля
explosive-dogslicer|Explosive Dogslicer|Взрывной собачий тесак
exquisite-sword-cane|Exquisite Sword Cane|Изысканная трость-меч
exquisite-sword-cane-sheath|Exquisite Sword Cane Sheath|Ножны изысканной трости-меча
falcata|Falcata|Фальката
falchion|Falchion|Фальшион
fangwire|Fangwire|Нить-клык
fauchard|Fauchard|Фальшарда
feng-huo-lun|Feng Huo Lun|Фэн хо лун
fighting-fan|Fighting Fan|Боевой веер
fighting-oar|Fighting Oar|Боевое весло
fighting-stick|Fighting Stick|Боевая палка
filchers-fork|Filcher's Fork|Плутовская вилка
fire-lance|Fire Lance|Огненное копье
fire-poi|Fire Poi|Огненные пои
flail|Flail|Цеп
flingflenser|Flingflenser|Лезвиемёт
flintlock-musket|Flintlock Musket|Кремневый мушкет
flintlock-pistol|Flintlock Pistol|Кремневый пистоль
flying-talon|Flying Talon|Летучий коготь
flyssa|Flyssa|Флисса
forked-bipod|Forked Bipod|Раздвоенная сошка
frying-pan|Frying Pan|Сковорода
gada|Gada|Гада
gaff|Gaff|Багор
gakgung|Gakgung|Гакгун
gauntlet|Gauntlet|Латная рукавица
gauntlet-bow|Gauntlet Bow|Перчатка-арбалет
gill-hook|Gill Hook|Жаберный крюк
gladius|Gladius|Гладиус
glaive|Glaive|Глефа
gnome-amalgam-musket|Gnome Amalgam Musket|Гномий амальгамный мушкет
gnome-flickmace|Gnome Flickmace|Гномий кистень
gnome-hooked-hammer|Gnome Hooked Hammer|Гномий чекан
greataxe|Greataxe|Двуручный топор
greatclub|Greatclub|Двуручная дубина
greatpick|Greatpick|Двуручный клевец
greatsword|Greatsword|Двуручный меч
griffon-cane|Griffon Cane|Трость грифона
guisarme|Guisarme|Гвизарма
gun-sword|Gun Sword|Ружьё-меч
halberd|Halberd|Алебарда
halfling-sling-staff|Halfling Sling Staff|Полуросличий посох-праща
hammer-gun|Hammer Gun|Ружье-молот
hand-adze|Hand Adze|Малое тесло
hand-cannon|Hand Cannon|Ручная пушка
hand-crossbow|Hand Crossbow|Ручной арбалет
harmona-gun|Harmona Gun|Гармонное ружьё
harpoon|Harpoon|Гарпун
hatchet|Hatchet|Топорик
heavy-crossbow|Heavy Crossbow|Тяжёлый арбалет
hongali-hornbow|Hongali Hornbow|Хунгальский роговой лук
hook-sword|Hook Sword|Шуангоу
horsechopper|Horsechopper|Лошадиный тесак
injection-spear|Injection Spear|Инъекционное копьё
javelin|Javelin|Пилум
jezail|Jezail|Джезайль
jiu-huan-dao|Jiu Huan Dao|Цзю Хуан дао
juggling-club|Juggling Club|Жонглёрская булава
kalis|Kalis|Калис
kama|Kama|Кама
karambit|Karambit|Керамбит
katana|Katana|Катана
katar|Katar|Катар
kestros|Kestros|Кестрос
khakkhara|Khakkhara|Хакхара
khopesh|Khopesh|Хопеш
knuckle-duster|Knuckle Duster|Кастет
kris|Kris|Крис
kukri|Kukri|Кукри
kusarigama|Kusarigama|Кусаригама
lance|Lance|Кавалерийская пика
lancer|Lancer|Лансер
leiomano|Leiomano|Лейомано
light-hammer|Light Hammer|Лёгкий молот
light-mace|Light Mace|Лёгкая булава
light-pick|Light Pick|Лёгкий клевец
lion-scythe|Lion Scythe|Львиная коса
liuyedao|Liuyedao|Лиуендао
long-air-repeater|Long Air Repeater|Пневматическая многозарядная винтовка
long-hammer|Long Hammer|Длинный молот
longbow|Longbow|Длинный лук
longspear|Longspear|Длинное копьё
longsword|Longsword|Длинный меч
mace|Mace|Булава
mace-multipistol|Mace Multipistol|Мультипистоль-булава
machete|Machete|Мачете
macuahuitl|Macuahuitl|Макуауитль
main-gauche|Main-Gauche|Дага
mambele|Mambele|Мамбеле
maul|Maul|Двуручный молот
maul-spade|Maul-Spade|Кувалда-лопата
meteor-hammer|Meteor Hammer|Молот-метеор
mikazuki|Mikazuki|Микадзуки
mithral-tree|Dawnsilver Tree|Древо из рассветного серебра
monkeys-fist|Monkey's Fist|Обезьяний кулак
morningstar|Morningstar|Моргенштерн
naginata|Naginata|Нагината
nightstick|Nightstick|Полицейская дубинка
nodachi|Nodachi|Нодати
nunchaku|Nunchaku|Нунчаки
ogre-hook|Ogre Hook|Огрский крюк
orc-knuckle-dagger|Orc Knuckle Dagger|Орочий кинжал-кастет
orc-necksplitter|Orc Necksplitter|Орочий шееруб
orc-skewermaul|Orc Skewermaul|Орочий копьемолот
palstave|Palstave|Пальстаб
panabas|Panabas|Панабас
pepperbox|Pepperbox|Перечница
phalanx-piercer|Phalanx Piercer|Крушитель фаланги
pick|Pick|Клевец
piercing-wind|Piercing Wind|Пронзающий ветер
piranha-kiss|Piranha Kiss|Поцелуй пираньи
poi|Poi|Пои
polytool|Polytool|Мультитул
probing-cane|Probing Cane|Трость-щуп
ranseur|Ranseur|Рунка
rapier|Rapier|Рапира
rapier-pistol|Rapier Pistol|Пистолет-рапира
reinforced-stock|Reinforced Stock|Усиленный приклад
reinforced-wheels|Reinforced Wheels|Усиленные колёса
repeating-crossbow|Repeating Crossbow|Многозарядный арбалет
repeating-hand-crossbow|Repeating Hand Crossbow|Многозарядный ручной арбалет
repeating-heavy-crossbow|Repeating Heavy Crossbow|Многозарядный тяжелый арбалет
rhoka-sword|Rhoka Sword|Меч рхока
rope-dart|Rope Dart|Дротик на верёвке
rotary-bow|Rotary Bow|Роторный арбалет
rungu|Cruuk|Круук
sai|Sai|Сай
sansetsukon|Sansetsukon|Сансэцукон
sap|Sap|Мягкая дубинка
sawtooth-saber|Sawtooth Saber|Зазубренная сабля
scimitar|Scimitar|Скимитар
scizore|Scizore|Скиссор
scorpion-whip|Scorpion Whip|Скорпионий кнут
scourge|Scourge|Плеть
scythe|Scythe|Коса
shears|Shears|Ножницы
shield-boss|Shield Boss|Умбон
shield-bow|Shield Bow|Лук-щит
shield-pistol|Shield Pistol|Щит-пистолет
shield-spikes|Shield Spikes|Шипы для щита
shobhad-longrifle|Shobhad Longrifle|Длинная винтовка шобхад
shortbow|Shortbow|Короткий лук
shortsword|Shortsword|Короткий меч
shuan-ji|Shuan Ji|Шуань-цзи
shuriken|Shuriken|Сюрикен
sickle|Sickle|Серп
sickle-saber|Sickle-saber|Серп-сабля
slide-pistol|Slide Pistol|Пистоль со скользящим магазином
sling|Sling|Праща
spear|Spear|Копьё
spiked-chain|Spiked Chain|Шипастая цепь
spiked-gauntlet|Spiked Gauntlet|Шипованная латная рукавица
spiral-rapier|Spiral Rapier|Спиральная рапира
spirit-thresher|Spirit Thresher|Духотряс
spoon-gun|Spoon Gun|Ложкострел
spraysling|Spraysling|Распыляющая праща
staff|Staff|Посох
starknife|Starknife|Нож-звезда
stiletto-pen|Stiletto Pen|Ручка-стилет
sukgung|Sukgung|Сукгун
sun-sling|Sun Sling|Солнечная праща
switchscythe|Switchscythe|Складная коса
sword-cane|Sword Cane|Меч-трость
talwar|Talwar|Талвар
tamchal-chakram|Tamchal Chakram|Тамчальский чакрам
taw-launcher|Taw Launcher|Ядромёт
tekko-kagi|Tekko-Kagi|Тэкко-Каги
temple-sword|Temple Sword|Храмовый меч
tengu-gale-blade|Tengu Gale Blade|Меч-крыло тэнгу
tetsubo|Tetsubo|Тэцубо
thorn-whip|Thorn whip|Шипастый кнут
three-peaked-tree|Three Peaked Tree|Трехглавое древо
three-section-naginata|Three-Section Naginata|Трёхсекционная нагината
throwing-knife|Throwing Knife|Метательный нож
thunder-sling|Thunder Sling|Гром-праща
thundermace|Thundermace|Громовая булава
tonfa|Tonfa|Тонфа
tri-bladed-katar|Tri-bladed Katar|Трехклинковый катар
tricky-pick|Tricky Pick|Мудрёный клевец
trident|Trident|Трезубец
triggerbrand|Triggerbrand|Клинок со спуском
urumi|Urumi|Уруми
visap|Visap|Визап
wakizashi|Wakizashi|Вакидзаси
war-flail|War Flail|Боевой цеп
war-gavel|War Gavel|Боевой молоток
war-javelin|War Javelin|Боевой пилум
war-lance|War Lance|Боевое копьё
war-razor|War Razor|Боевая бритва
warhammer|Warhammer|Боевой молот
wheel-blades|Wheel Blades|Колёсные клинки
wheel-spikes|Wheel Spikes|Колёсные шипы
whip|Whip|Кнут
whip-claw|Whip Claw|Хлыст-коготь
whip-staff|Whip Staff|Плеть-посох
wish-blade|Wish Blade|Клинок желаний
wish-knife|Wish Knife|Нож желаний
wrecker|Wrecker|Крушитель
wrist-launcher|Wrist Launcher|Наручный метатель
zhuazhi-bang|Zhuazhi Bang|Чжуачжи-бан
zulfikar|Zulfikar|Зульфикар
`);

/** `creatureTraits`; their names are in the trait dictionary. */
export const CREATURE_TRAITS: readonly string[] = `
aberration acid aeon aesir agathion air aiuvarin alchemical amphibious anadi android angel
animal anugobu aphorite aquatic arcane archon ardande astral astrazoan asura athamaru atraxid
automaton awakened-animal azarketi azata bantrid barathu beast beastkin binnaquid biotech blight
boggard borai brenneri bugbear caligni catfolk celestial centaur changeling charau-ka clockwork
cold conrasu construct contemplative copaxi corpsefolk coshyco cosmic couatl cyborg daemon
darvakka demon dero devil dhampir dinosaur div divine dragon dragonblood dragonet dragonkin
dream drift dromaar drow duergar duskwalker dwarf earth eidolon elebrian electricity elemental
elf entu-colony ethereal experiment fadrim faun fetchling fey fiend fire fleshwarp fonqugon
force formian fungus ganzi gap-touched genie geniekin gfolian ghoran ghost ghoul ghul giant
gigas girtablilu gnarefuroid gnome goblin golem goloma graveknight gremlin grioth hag halfling
hantu hardor herald hobgoblin holy hryngar human humanoid hungerseed ijtikri ikeshti illusion
incorporeal inevitable izalguun jinsul jotunborn kaiju kalo kami kasatha kashrishi khizar kholo
kitsune kobold kothama kovintus kucharn lashunta leshy light lilu living-hologram lizardfolk
locathah madrosarai maftet maraquoi mecenaic mental merfolk metal mindless minion minotaur
monitor morlock mortic moyishuu mummy munavri mutant mythic naari nagaji nephilim nindoru novian
nuar nymph occult oni ooze orc ord oread orocoran osharu paaridar pahtra palinthanos
persona-flirt persona-guardian persona-leader persona-scholar persona-scoundrel persona-underdog
persona-warrior persona-wildcard petitioner phantom phasorq plant poison poppet primal prismeni
protean psychopomp qlippoth rakshasa ratfolk raxilite reflection robot ryphorian sahkil samsaran
sarangay sarcesian sea-devil sedacthy serpentfolk seugathi shabti shade shadow shirren shisk
shobhad shoony siktempora skeleton skelm skittermander skulk sonic soulbound spectra spirit
sporeborn spriggan sprite sro starship stheno strix suli summoned surki swarm sylph talos talphi
tane tanggal tanuki tech tengu time titan tripkee troll troop trox undead undine unholy urdefhan
urog vampire vanara velstrac verthani vesk vishkanya vitality vlaka void vulkarisu water wayang
werecreature wight wild-hunt wood worlanisi wraith wraithvine wyrwood xenometric-android xulgath
yaksha yaoguai zombie
`
  .trim()
  .split(/\s+/);

/** `usages`, without the upgrades of Starfinder: how an item is worn, held or put on another one. */
export const ITEM_USAGES: ChoiceList = list(`
affixed-or-held-in-one-hand|Affixed or Held in 1 Hand|Закрепляемое или удерживаемое, 1 рука
affixed-to-a-creature|Affixed to a Creature|Закрепляемое на существе
affixed-to-a-magical-staff|Affixed to a Magical Staff|Закрепляемое на магическом посохе
affixed-to-a-metal-weapon|Affixed to a Metal Weapon|Закрепляемое на металлическом оружии
affixed-to-a-one-handed-firearm-or-hand-crossbow|Affixed to a One-Handed Firearm or Hand Crossbow|Закрепляемое на одноручном огнестрельном оружии или ручном арбалете
affixed-to-a-ranged-weapon|Affixed to a Ranged Weapon|Закрепляемое на дистанционном оружии
affixed-to-a-shield|Affixed to a Shield|Закрепляемое на щите
affixed-to-a-shield-or-weapon|Affixed to a Shield or Weapon|Закрепляемое на щите или оружии
affixed-to-a-slashing-weapon|Affixed to a Slashing Weapon|Закрепляемое на режущем оружии
affixed-to-a-thrown-weapon|Affixed to a Thrown Weapon|Закрепляемое на метательном оружии
affixed-to-a-two-handed-firearm-or-crossbow|Affixed to a Two-Handed Firearm or Crossbow|Закрепляемое на двуручном огнестрельном оружии или арбалете
affixed-to-an-innovation|Affixed to an Innovation|Закрепляемое на инновации
affixed-to-an-object-or-structure|Affixed to an Object or Structure|Закрепляемое на объекте или строении
affixed-to-armor|Affixed to Armor|Закрепляемое на броне
affixed-to-armor-or-a-weapon|Affixed to Armor or a Weapon|Закрепляемое на броне или оружии
affixed-to-armor-or-travelers-clothing|Affixed to Armor or Travelers Clothing|Закрепляемое на броне или походной одежде
affixed-to-armor-shield-or-weapon|Affixed to Armor, Shield, or Weapon|Закрепляемое на броне, щите или оружии
affixed-to-crossbow-or-firearm|Affixed to Crossbow or Firearm|Закрепляемое на арбалете или огнестрельном оружии
affixed-to-firearm|Affixed to Firearm|Закрепляемое на огнестрельном оружии
affixed-to-firearm-with-a-reload-of-1|Affixed to a Firearm With a Reload of 1|Закрепляемое на огнестрельном оружии с Перезарядкой 1
affixed-to-firearm-with-the-kickback-trait|Affixed to a Firearm With the Kickback Trait|Закрепляемое на огнестрельном оружии с дескриптором «отдача»
affixed-to-ground-in-10-foot-radius|Affixed to the Ground in Four Spaces Along a Circle with a 10-foot Radius|Закрепляемое на земле в четырёх местах по кругу с радиусом в 10 фт
affixed-to-ground-in-20-foot-radius|Affixed to the Ground in Four Spaces Along a Circle with a 20-foot Radius|Закрепляемое на земле в четырёх местах по кругу с радиусом в 20 фт
affixed-to-harness|Affixed to Harness|Закрепляемое на сбруе
affixed-to-headgear|Affixed to Headgear|Закрепляемое на головном уборе
affixed-to-instrument|Affixed to Instrument|Закрепляемое на инструменте
affixed-to-load-bearing-wall-or-pillar|Affixed to a Load-Bearing Wall or Pillar|Закрепляемое на несущей стене или колонне
affixed-to-medium-heavy-armor|Affixed to Medium or Heavy Armor|Закрепляемое на средней или тяжёлой броне
affixed-to-medium-heavy-metal-armor|Affixed to Medium or Heavy Metal Armor|Закрепляемое на металлической средней либо тяжёлой броне
affixed-to-melee-weapon|Affixed to a Melee Weapon|Закрепляемое на оружии ближнего боя
affixed-to-metal-armor-or-a-weapon|Affixed to Metal Armor or a Weapon|Закрепляемое на металлической броне или оружии
affixed-to-metal-weapon|Affixed to a Metal Weapon|Закрепляемое на металлическом оружии
affixed-to-non-metal-armor-or-a-weapon|Affixed to Non-Metal Armor or a Weapon|Закрепляемое на неметаллической броне или оружии
affixed-to-object-structure-or-creature|Affixed to Structure, Object, or Creature|Закрепляемое на строении, объекте или существе
affixed-to-the-ground|Affixed to the Ground|Закрепляемое на земле
affixed-to-unarmored-defense-item|Affixed to Unarmored Defense Item|Закрепляемое на предмете защиты без брони
affixed-to-wall|Affixed to Wall|Закрепляемое на стене
affixed-to-weapon|Affixed to a Weapon|Закрепляемое на оружии
applied-to-a-basket-bag-or-other-container|Applied to a Basket, Bag, or Other Container|Применяемое к корзине, сумке или другому контейнеру
applied-to-a-non-injection-melee-weapon-piercing-damage|Applied to a non-injection melee weapon that deals piercing damage|Применяемое к не-инъекционному оружию ближнего боя, наносящему колющий урон
applied-to-a-tech-item-of5-bulk-or-less|Applied to a tech item of Bulk 5 or less|Наносимое на технический предмет весом 5 или меньше
applied-to-a-weapon|Applied to a weapon|Применяемое к оружию
applied-to-a-wind-powered-vehicle|Applied to a wind-powered vehicle|Применяемое к транспортному средству передвигаемому ветром
applied-to-any-item-of-light-or-negligible-bulk|Applied to any item of light or negligible Bulk|Применяемое к предмету лёгкого или незначительного веса
applied-to-any-visible-article-of-clothing|Applied to any visible article of clothing|Применяемое к видимой части одежды
applied-to-armor|Applied to armor|Применяемое к броне
applied-to-armor-or-unarmored-defense-clothing|Applied to armor or unarmored defense clothing|Применяемое к броне или предмету защиты без брони
applied-to-belt-cape-cloak-or-scarf|Applied to belt, cape, cloak, or scarf|Применяемое к поясу, накидке, плащу или шарфу
applied-to-boots-cape-cloak-or-umbrella|Applied to boots, cape, cloak, or umbrella|Применяемое к ботинкам, накидке, плащу или зонту
applied-to-buckler-shield|Applied to a buckler or a shield|Применяемое к баклеру или щиту
applied-to-dueling-cape-or-shield|Applied to dueling cape or shield|Применяемое к дуэльной накидке или щиту
applied-to-footwear|Applied to Footwear|Применяемое к обуви
applied-to-medium-heavy-armor|Applied to Medium or Heavy Armor|Применяемое к средней или тяжелой броне
applied-to-shield|Applied to shield|Применяемое к щиту
attached-to-a-thrown-weapon|Attached to a Thrown Weapon|Прикрепляемое к метательному оружию
attached-to-crossbow-or-firearm|Attached to Crossbow or Firearm|Прикрепляемое к арбалету или огнестрельному оружию
attached-to-crossbow-or-firearm-firing-mechanism|Attached to Crossbow or Firearm (Firing Mechanism)|Прикрепляемое к арбалету или огнестрельному оружию (спусковой механизм)
attached-to-crossbow-or-firearm-scope|Attached to Crossbow or Firearm (Scope)|Прикрепляемое к арбалету или огнестрельному оружию (прицел)
attached-to-firearm|Attached To Firearm|Прикрепляемое к огнестрельному оружию
attached-to-firearm-scope|Attached To Firearm (Scope)|Прикрепляемое к огнестрельному оружию (прицел)
attached-to-melee-weapon|Attached to a Melee Weapon|Прикрепляемое к оружию ближнего боя
attached-to-ships-bow|Attached to a Ship's Bow|Прикрепляемое к носу корабля
bonded|Bonded|Узы
carried|Carried|Носимый
each-rune-applied-to-a-separate-item-that-has-pockets|Each rune applied to a separate item that has pockets|Каждая руна наносится на отдельный предмет с карманами.
etched-onto-a-weapon|Etched onto a Weapon|Выгравировано на оружии
etched-onto-a-shield|Etched onto a Shield|Выгравировано на щите
etched-onto-armor|Etched onto Armor|Выгравировано на броне
etched-onto-heavy-armor|Etched onto Heavy Armor|Выгравировано на тяжёлой броне
etched-onto-light-armor|Etched onto Light Armor|Выгравировано на лёгкой броне
etched-onto-metal-armor|Etched onto Metal Armor|Выгравировано на металлической броне
etched-onto-clan-dagger|Etched on Clan Dagger|Выгравировано на клановом кинжале
etched-onto-lm-nonmetal-armor|Etched on L/M Nonmetal Armor|Выгравировано на лёгкой или средней неметаллической броне
etched-onto-med-heavy-armor|Etched onto Medium or Heavy Armor|Выгравировано на средней или тяжёлой броне
etched-onto-medium-heavy-metal-armor|Etched onto Medium or Heavy Metal Armor|Выгравировано на средней или тяжёлой металлической броне
etched-onto-bludgeoning-weapon|Etched on Bludgeoning Weapon|Выгравировано на дробящем оружии
etched-onto-melee-weapon|Etched on Melee Weapon|Выгравировано на оружии ближнего боя
etched-onto-slashing-melee-weapon|Etched on Slashing Melee Weapon|Выгравировано на режущем оружии ближнего боя
etched-onto-piercing-or-slashing-melee-weapon|Etched on Piercing/Slashing Melee Weapon|Выгравировано на колющем или режущем оружии ближнего боя
etched-onto-piercing-or-slashing-weapon|Etched on Piercing/Slashing Weapon|Выгравировано на колющем или режущем оружии
etched-onto-weapon-wo-anarchic-rune|Etched on Weapon w/o Axiomatic Rune|Выгравировано на оружии без праведной руны
etched-onto-weapon-wo-axiomatic-rune|Etched on Weapon w/o Anarchic Rune|Выгравировано на оружии без бунтарской руны
etched-onto-weapon-wo-unholy-rune|Etched on Weapon that isn't Holy|Выгравировано на не священном оружии
etched-onto-weapon-wo-holy-rune|Etched on Weapon that isn't Unholy|Выгравировано на не нечестивом оружии
etched-onto-melee-weapon-monk|Etched onto a melee weapon with the monk trait|Выгравировано на оружии ближнего боя с дескриптором «монах»
etched-onto-thrown-weapon|Etched on Thrown Weapon|Выгравировано на метательном оружии
held-in-one-hand|Held in 1 hand|Удерживаемое, 1 рука
held-in-one-hand-or-free-standing|Held in 1 hand or free-standing|Удерживаемое, 1 рука или без рук
held-in-1-hand-hung-on-a-cord-or-attached-to-clothing|Held in 1 hand, hung on a cord, or attached to clothing|Держится в 1 руке, подвешено на шнуре или прикреплено к одежде
held-in-one-or-two-hands|Held in 1 or 2 hands|Удерживаемое, 1 или 2 руки
held-in-two-hands|Held in 2 hands|Удерживаемое, 2 руки
implanted|Implanted|Вживлённое
mounted-on-a-tripod-or-bracket|Mounted on a tripod or bracket|Установлено на треногу или кронштейн
other|Other|Другое
sewn-into-clothing|Sewn Into Clothing|Вшито в одежду
tattooed-on-the-body|Tattooed on the Body|Вытатуировано на теле
touched|Touched|Тронутый
worn|Worn|Носимое
wornamulet|Worn Amulet|Амулет
wornanklets|Worn Anklets|Ножные браслеты
wornarmbands|Worn Armbands|Наплечные браслеты
wornbackpack|Worn Backpack|Рюкзак
wornbarding|Worn Barding|Броня для животных
wornbelt|Worn Belt|Пояс
wornbeltpouch|Worn Belt Pouch|Поясной кошель
wornboots|Worn Boots|Сапоги
wornbracelet|Worn Bracelet|Браслет
wornbracers|Worn Bracers|Наручи
worncap|Worn Cap|Кепка
worncape|Worn Cape|Накидка
worncirclet|Worn Circlet|Венец
worncloak|Worn Cloak|Плащ
wornclothing|Worn Clothing|Одежда
worncollar|Worn Collar|Воротник
worncrown|Worn Crown|Корона
wornepaulet|Worn Epaulets|Эполеты
worneyeglasses|Worn Eyeglasses|Очки
worneyepiece|Worn Eyepiece|Окуляр
wornfootwear|Worn Footwear|Обувь
worngarment|Worn Garment|Одежда
worngloves|Worn Gloves|Перчатки
wornheadwear|Worn Headwear|Головной убор
wornhorseshoes|Worn Horseshoes|Подковы
wornmask|Worn Mask|Маска
wornnecklace|Worn Necklace|Ожерелье
wornonbelt|Worn on Belt|На поясе
wornoronehand|Worn or Held in One Hand|Носимое или удерживаемое в одной руке
wornring|Worn Ring|Кольцо
wornsaddle|Worn Saddle|Седло
wornsandles|Worn Sandles|Сандалии
wornshoes|Worn Shoes|Обувь
wornwhilesleeping|Worn while sleeping|Носимое во время сна
wornwrist|Worn on Wrists|На запястьях
worn-and-attached-to-two-weapons|Worn and Attached to Two Weapons|Прикреплённое к двум оружиям
worn-under-armor|Worn Under Light Armor or Clothes|Носимое под лёгкой бронёй или одеждой
`);
