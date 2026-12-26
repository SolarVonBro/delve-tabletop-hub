/**
 * Russian for the short notes of stat blocks: "telepathy 100 feet", "+1 status to all saves vs. magic",
 * "+12 to Swim". The packs have them in English only. What is not known here stays as it was.
 */

const phrases = (text: string): ReadonlyMap<string, string> =>
  new Map(
    text
      .trim()
      .split('\n')
      .map((line) => line.split('|') as [string, string]),
  );

/** Whole notes. */
const NOTES = phrases(`
4 segments|4 сегмента
air walk|хождение по воздуху
all common and uncommon languages|все обычные и необычные языки
all-around vision|круговое зрение
ancient osiriani|древнеосирийский
any one ancient language|один древний язык
any one language spoken in life|один язык, известный при жизни
any two languages they knew while alive|два языка, известных при жизни
arctic passage|арктический проход
bat empathy|понимание летучих мышей
blood scent|чутьё на кровь
can't move|не может перемещаться
can't speak|не может говорить
can't speak any language|не может говорить
can't speak any languages|не может говорить
cannot speak|не может говорить
cannot speak any language|не может говорить
cant speak any language|не может говорить
camouflage|маскировка
can craft magic items|может изготавливать магические предметы
can craft magical items|может изготавливать магические предметы
can disable traps that require master proficiency|может обезвреживать ловушки, требующие мастерского владения
can't jump or swim|не может прыгать и плавать
climb on ice only|лазание только по льду
climb on stone only|лазание только по камню
cloud walk|хождение по облакам
coffin restoration|восстановление в гробу
compression|сжатие
concealed|скрыт
construct armor|броня конструкта
darkvision|ночное зрение
death flame|пламя смерти
detect alignment|обнаружение мировоззрения
detect magic|обнаружение магии
earth glide|скольжение сквозь землю
empathy link|эмпатическая связь
entropy sense|чутьё на энтропию
evasion|уклонение
explosion|взрыв
fed by metal|питается металлом
fiends|исчадиями
float|парение
floating|парение
fly|полёт
fog vision|зрение сквозь туман
forest passage|лесной проход
freedom of movement|свобода движения
from fly spell|от заклинания «Полёт»
fueled by spite|питается злобой
fungi only|только грибы
glide|планирование
good only|только добро
greater darkvision|улучшенное ночное зрение
greater forest passage|улучшенный лесной проход
greater web sense|улучшенное чутьё паутины
greensight|зрение сквозь листву
guardian construct armor|броня конструкта-стража
hidden mind|скрытый разум
hydra regeneration|регенерация гидры
ice burrow only|рытьё только во льду
ice climb only|лазание только по льду
ice stride|шаг по льду
iron mind|железный разум
juggernaut|исполин
jungle passage|проход через джунгли
jungle stride|шаг по джунглям
keen eyes|острый глаз
light blindness|светобоязнь
light step|лёгкий шаг
low-light vision|сумеречное зрение
magma burrow|рытьё в магме
magma swim|плавание в магме
master link|связь с хозяином
mist vision|зрение сквозь дымку
mobility|подвижность
mountain stride|горный шаг
mythic resilience|мифическая стойкость
no face|нет лица
no hearing|нет слуха
or monitors as appropriate|или наблюдателями, смотря по существу
one other language|ещё один язык
one rare language|один редкий язык
one regional language|один региональный язык
one spoken by its creator|язык создателя
painsight|чутьё на боль
perfect orienteering|безупречное ориентирование
pheromones|феромоны
plus one additional language spoken by celestials|и один язык, на котором говорят небожители
plus one regional language|и один региональный язык
plus two others|и ещё два
polyglot|полиглот
powerful jumper|могучий прыгун
quick movements|быстрые движения
rat empathy|понимание крыс
rejuvenation|возрождение
repair mode|режим ремонта
repair only|только починка
resolve|решимость
rigor mortis|трупное окоченение
rust vision|зрение сквозь ржавчину
sanctified sight|освящённый взор
sea legs|морская походка
sea speech|морская речь
sense companion|чутьё на спутника
sense motive|распознать мотивы
sense murderer|чутьё на убийцу
smoke vision|зрение сквозь дым
smooth swimmer|ловкий пловец
snow vision|зрение сквозь снег
spatial sense|чувство пространства
speak with animals|разговор с животными
speak with bats|разговор с летучими мышами
speak with plants|разговор с растениями
speak with snakes|разговор со змеями
speak with stones|разговор с камнями
spider climb|паучье лазание
status sight|видение состояний
steam vision|зрение сквозь пар
stone step|каменный шаг
storm passage|проход сквозь бурю
stormsight|зрение сквозь бурю
succulents only|только суккуленты
suction|присоски
swamp passage|болотный проход
swamp stride|болотный шаг
swarming|роение
swift sneak|быстрое подкрадывание
swift steps|быстрые шаги
swiftness|быстрота
swim in lava only|плавание только в лаве
telepathy|телепатия
tenebral form|сумрачная форма
tiger empathy|понимание тигров
tongues|языки
constant|постоянно
touch|касание
trackless journey|путь без следов
trackless step|шаг без следов
trees only|только деревья
troop defenses|защита отряда
troop movement|перемещение отряда
truescript|истинное письмо
truesight|истинное зрение
truespeech|истинная речь
two other languages|ещё два языка
typically common|обычно всеобщий
underground|под землёй
unfettered movement|беспрепятственное движение
universal language|универсальный язык
unseen sight|взор незримого
unstoppable burrow|неудержимое рытьё
voice of nature|голос природы
void healing|лечение пустотой
walk through plants|проход сквозь растения
water walk|хождение по воде
web sense|чутьё паутины
wolf empathy|понимание волков
woodland passage|проход через чащу
woodland stride|шаг по чаще
woodwalk|проход сквозь дерево
`);

/** Things a sense, a condition of regeneration or a save is about, as the case they need. */
const SENSES = phrases(`
aquatic echolocation|водная эхолокация
blindsight|слепое зрение
bloodsense|чутьё на кровь
bonesense|чутьё на кости
breathsense|чутьё на дыхание
corpse scent|чутьё на трупы
darkvision|ночное зрение
echolocation|эхолокация
electrolocation|электролокация
entropy sense|чутьё на энтропию
fearsense|чутьё на страх
greater electrolocation|улучшенная электролокация
hears heartbeats|слышит биение сердец
hungersense|чутьё на голод
ironsense|чутьё на железо
jelly sense|чутьё желе
lifesense|чутьё на жизнь
magic sense|чутьё на магию
pheromones|феромоны
plaguesense|чутьё на болезни
poison sense|чутьё на яд
scent|нюх
sensitive echolocation|чуткая эхолокация
shark commune|общение с акулами
sin scent|чутьё на грех
soulsense|чутьё на души
sporesight|зрение спор
swarmsense|чутьё роя
telepathy|телепатия
fiendish telepathy|телепатия исчадий
thoughtsense|чутьё на мысли
tremorsense|виброчувствительность
voidsense|чутьё на пустоту
wavesense|волночувствительность
whimsysense|чутьё на причуды
`);

const ACUITY: Readonly<Record<string, string>> = {
  precise: 'точный',
  imprecise: 'вспомогательный',
  vague: 'дополнительный',
};

/** "vs. …": what is resisted. */
const AGAINST = phrases(`
arcane|мистических эффектов
arthropods|членистоногих
auditory|слуховых эффектов
cold|холода
curses|проклятий
death effects|эффектов смерти
demons|демонов
disease|болезней
diseases|болезней
divination|прорицания
divine|сакральных эффектов
divine magic|сакральной магии
dream|снов
dreams|снов
emotion|эмоций
emotion effects|эмоций
fear|страха
evil|зла
good|добра
grapple|захвата
illusions|иллюзий
incapacitation|выведения из строя
linguistic effects|языковых эффектов
magic|магии
magical effects|магии
mental|ментальных эффектов
mental effects|ментальных эффектов
non-magical|немагических атак
occult|оккультных эффектов
plants|растений
poison|ядов
poisons|ядов
primal|природных эффектов
primal magic|природной магии
ranged attacks|дистанционных атак
shadow|теней
sleep|сна
spells|заклинаний
traps|ловушек
unholy creatures|нечестивых существ
visual|зрительных эффектов
vitality|жизни
void|пустоты
`);

/** "deactivated by …": what stops a regeneration. */
const STOPPED_BY = phrases(`
acid|кислотой
cold|холодом
cold iron|холодным железом
earthbane|погибелью земли
bludgeoning|дробящим уроном
electricity|электричеством
evil|злом
fire|огнём
good|добром
holy|святым уроном
piercing|колющим уроном
silver|серебром
slashing|рубящим уроном
sonic|звуком
spirit|духовным уроном
unholy|нечестивым уроном
vitality|жизнью
void|пустотой
`);

/** "to …" of a special case of a skill. */
const TO_DO = phrases(`
avoid being disarmed|не дать себя обезоружить
balance|сохранить равновесие
climb|лазать
command an animal|отдать команду животному
conceal an object|спрятать предмет
craft alchemical items|изготовить алхимические предметы
craft traps|изготовить ловушки
create a diversion|отвлечь внимание
create forgeries|создать подделку
create forgery|создать подделку
demoralize|деморализовать
disable a device|обезвредить устройство
disarm|обезоружить
escape|высвободиться
feint|совершить финт
find concealed objects|найти спрятанные предметы
find traps|найти ловушки
grapple|схватить
hide|спрятаться
hide in dim light|спрятаться при тусклом свете
high jump|прыгнуть в высоту
impersonate|выдать себя за другого
jump|прыгнуть
leap|прыгнуть
long jump|прыгнуть в длину
make traps|изготовить ловушки
maneuver in flight|маневрировать в полёте
manuver in flight|маневрировать в полёте
recall knowledge|вспомнить информацию
sense motive|распознать мотивы
shove|толкнуть
sing|спеть
sneak|красться
squeeze|протиснуться
steal|украсть
subsist|найти пропитание
swim|плавать
track|выслеживать
track a bleeding creature|выслеживать кровоточащее существо
trip|опрокинуть
tumble through|проскочить мимо
weave|ткать
`);

/** Where or how a special case works. */
const CASES = phrases(`
climbing|лазание
jumping|прыжки
singing|пение
traps|ловушки
underwater|под водой
underground|под землёй
woodworking|работа по дереву
blacksmithing|кузнечное дело
weaving|ткачество
shove|толкнуть
grapple|схватить
high jump|прыжок в высоту
long jump|прыжок в длину
when jumping|при прыжке
when dancing|в танце
when singing|при пении
when still|в неподвижности
when tracking|при выслеживании
when using voice imitation|при подражании голосам
when playing the lute|при игре на лютне
while underwater|под водой
while touching metal|при касании металла
while touching fire|при касании огня
while buried in a bog|зарывшись в болото
while inside its jar|внутри своего кувшина
in open air|на открытом воздухе
in animal form|в форме животного
in arctic terrain|в арктической местности
in coral reefs|в коралловых рифах
in deserts|в пустынях
in dim light or darkness|при тусклом свете или в темноте
in forests|в лесах
in forests and snow|в лесах и в снегу
in forests or grasslands|в лесах и на равнинах
in forests or jungles|в лесах и джунглях
in forests or swamps|в лесах и болотах
in grasslands|на равнинах
in ice and snow|во льдах и в снегу
in lair|в логове
in lava|в лаве
in moist environments|во влажной среде
in mountains|в горах
in rocky areas|в скалистой местности
in rocky terrain|в скалистой местности
in ruins|в руинах
in sand|в песке
in sewers|в канализации
in smoke|в дыму
in snow|в снегу
in swamps|в болотах
in tar pits|в смоляных ямах
in thick vegetation|в густых зарослях
in trash|в мусоре
in tundra|в тундре
in undergrowth|в подлеске
in undergrowth or rocky areas|в подлеске и в скалистой местности
in vegetation|в зарослях
in water|в воде
amid decaying plant matter or fungus|среди гниющих растений и грибов
against demons|против демонов
with demons|с демонами
with spirits|с духами
within their bound home|в доме, с которым связан
for blacksmithing|для кузнечного дела
for firearms|для огнестрельного оружия
for oratory|для ораторского искусства
for paintings|для живописи
for stringed instruments|для струнных инструментов
with guard raised|с поднятой защитой
with shield|со щитом
with shield raised|с поднятым щитом
with shields raised|с поднятыми щитами
if shield raised|с поднятым щитом
with mage armor|с «Доспехом мага»
without mage armor|без «Доспеха мага»
when broken|в сломанном виде
`);

const BONUS: Readonly<Record<string, string>> = {
  status: ' состояния',
  circumstance: ' обстоятельства',
  item: ' предмета',
};
const SAVES: Readonly<Record<string, string>> = {
  all: 'всем спасброскам',
  fortitude: 'спасброскам Стойкости',
  reflex: 'спасброскам Реакции',
  will: 'спасброскам Воли',
};

/** "disease and poison" with every part known, or nothing. */
function listed(text: string, words: ReadonlyMap<string, string>): string | null {
  const whole = words.get(text);
  if (whole) return whole;
  const parts = text.split(/ (and|or) /);
  if (parts.length < 3) return null;
  const out = parts.map((part, i) =>
    i % 2 ? (part === 'and' ? 'и' : 'или') : words.get(part.replace(/^to /, '')),
  );
  return out.every(Boolean) ? out.join(' ') : null;
}

type Pattern = readonly [RegExp, (m: RegExpExecArray) => string | null];
const PATTERNS: readonly Pattern[] = [
  [
    /^([+\-–−]?\d+)(?: (status|circumstance|item))?(?: bonus| penalty)?(?: (?:to|on) (?:(all|fortitude|reflex|will)(?: saves)?|saves))? (?:vs\.?|versus|against) (.+)$/,
    (m) => {
      const what = listed(m[4]!, AGAINST);
      if (!what) return null;
      const to = /( to | on )/.test(m[0]) ? ` ко ${SAVES[m[3] ?? 'all']}` : '';
      const value = /^\d/.test(m[1]!) && (m[2] || to) ? `+${m[1]}` : m[1]!;
      return `${value}${m[2] ? BONUS[m[2]] : ''}${to.replace('ко спас', 'к спас')} против ${what}`;
    },
  ],
  [/^vs\.? (.+)$/, (m) => prefixed('против', listed(m[1]!, AGAINST))],
  [/^([+\-–−]\d+) to (.+)$/, (m) => prefixed(m[1]!, prefixed('чтобы', listed(m[2]!, TO_DO)))],
  [/^(?:or )?to (.+)$/, (m) => prefixed('чтобы', listed(m[1]!, TO_DO))],
  [/^or (.+)$/, (m) => prefixed('или', listed(m[1]!, TO_DO))],
  [/^([+\-–−]\d+) (?:to )?initiative$/, (m) => `${m[1]} к инициативе`],
  [/^(?:or )?(\d+) vs\.? (.+)$/, (m) => prefixed(`${m[1]} против`, listed(m[2]!, AGAINST))],
  [/^(?:or )?(\d+) (.+)$/, (m) => prefixed(m[1]!, CASES.get(m[2]!) ?? null)],
  [/^fast healing (\d+)$/, (m) => `быстрое лечение ${m[1]}`],
  [/^planar fast healing (\d+)$/, (m) => `планарное быстрое лечение ${m[1]}`],
  [/^regeneration (\d+)$/, (m) => `регенерация ${m[1]}`],
  [
    /^deactivated by (.+)$/,
    (m) => {
      const parts = m[1]!.split(/, (?:or )?| or /).map((part) => STOPPED_BY.get(part));
      return parts.every(Boolean) ? `прекращается ${parts.join(' или ')}` : null;
    },
  ],
  [
    /^(\d+) segments\)?$/,
    (m) => `${m[1]} ${Number(m[1]) < 5 ? 'сегмента' : 'сегментов'}${m[0].endsWith(')') ? ')' : ''}`,
  ],
  [/^(\d+) squares$/, (m) => `${m[1]} клеток`],
  [/^thresholds (\d+)$/, (m) => `пороги ${m[1]}`],
  [/^(\d+)$/, (m) => m[1]!],
  [/^(\d+) feet$/, (m) => `${m[1]} фт`],
  [
    /^(?:plus |and |up to )?(two|three|four|five|six|seven|\d+) additional languages$/,
    (m) => `дополнительных языков: ${NUMBERS[m[1]!] ?? m[1]}`,
  ],
  [
    /^([a-z ]+?)(?: \((precise|imprecise|vague)\))?(?: (\d+) (feet|mile))?$/,
    (m) => {
      const sense = m[2] || m[3] ? SENSES.get(m[1]!) : undefined;
      if (!sense) return null;
      const far = m[3] ? ` ${m[3]} ${m[4] === 'mile' ? 'миля' : 'фт'}` : '';
      return `${sense}${m[2] ? ` (${ACUITY[m[2]]})` : ''}${far}`;
    },
  ],
];
const NUMBERS: Readonly<Record<string, number>> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
};

const prefixed = (word: string, text: string | null): string | null =>
  text ? `${word} ${text}` : null;

function translatePart(part: string): string | null {
  const text = part
    .trim()
    .toLowerCase()
    .replace(/\u2019/g, "'");
  if (!text) return '';
  const known = NOTES.get(text) ?? CASES.get(text) ?? TO_DO.get(text);
  if (known) return known;
  for (const [re, format] of PATTERNS) {
    const match = re.exec(text);
    const out = match && format(match);
    if (out) return out;
  }
  // "regeneration 15 (deactivated by cold iron)": both parts must be known
  const [, head = '', inner = '', tail = ''] = /^([^()]*)\(([^()]*)\)([^()]*)$/.exec(text) ?? [];
  if (!inner) return null;
  const parts = [translatePart(head), statBlockTextRu(inner, true), translatePart(tail)];
  if (parts.some((it) => it === null)) return null;
  return `${parts[0]} (${parts[1]})${parts[2] ? ` ${parts[2]}` : ''}`.trim();
}

/** The note in Russian; unknown parts stay English, with `whole` they spoil all of it. */
export function statBlockTextRu(text: string, whole: true): string | null;
export function statBlockTextRu(text: string): string;
export function statBlockTextRu(text: string, whole = false): string | null {
  // Separators outside brackets
  const parts = text.split(/([,;]\s*)(?![^()]*\))/);
  const out = parts.map((part, i) => (i % 2 ? part : translatePart(part)));
  if (whole && out.includes(null)) return null;
  return out.map((part, i) => part ?? parts[i]).join('');
}

/** Notes in the names of the spells of creatures: "Charm (At Will, Animals Only)". */
const SPELL_NOTES = phrases(`
at will|по желанию
at-will|по желанию
constant|постоянно
self only|только на себя
self-only|только на себя
self and rider only|только на себя и всадника
self and mount only|только на себя и скакуна
willing targets only|только согласные цели
auditory only|только слух
visual only|только зрение
coven|ковен
blood magic|магия крови
heartstone|сердечный камень
from heartstone|от сердечного камня
amped|усиленное
focus|фокусное
ritual|ритуал
wand|жезл
cantrip|заговор
attuned element|своя стихия
once per hour|раз в час
once per week|раз в неделю
once per year|раз в год
already cast|уже сотворено
doesn't require secondary casters|без помощников
doesn't require a secondary caster|без помощников
no secondary caster required|без помощников
deals cold damage|урон холодом
range touch|дистанция: касание
remove frightened only|только снять испуг
only when in bright light|только на ярком свету
forest terrain only|только в лесу
animal|животные
fungi|грибы
and plants only|только растения
to astral plane|только на Астральный план
to ethereal plane|только на Эфирный план
to the universe|только во Вселенную
to the boneyard only|только на Погост
to hell only|только в Ад
to netherworld only|только в Нижний мир
to the netherworld or the universe only|только в Нижний мир или Вселенную
to the universe or netherworld only|только во Вселенную или Нижний мир
to or from the netherworld only|только в Нижний мир и обратно
to or from the ethereal plane only|только на Эфирный план и обратно
elemental planes|Стихийные планы
void|Пустоту
or the universe only|или Вселенную
or universe only|или Вселенную
or material plane only|или Материальный план
or netherworld only|или Нижний мир
`);
/** "Animals only". */
const SPELL_TARGETS = phrases(`
animals|животные
aquatic animals|водные животные
arthropods|членистоногие
spiders|пауки
insects|насекомые
scorpions|скорпионы
reptiles|рептилии
dinosaurs|динозавры
ravens|вороны
sea life|морские обитатели
swarm creatures|стаи
undead|нежить
zombie|зомби
skeleton|скелеты
shadows|тени
daemons|даймоны
demons|демоны
devils|дьяволы
fungi|грибы
plants|растения
plants and fungi|растения и грибы
plant creatures|существа-растения
trees|деревья
flowering trees|цветущие деревья
cherry trees|вишнёвые деревья
weeds|сорняки
gourds|тыквы
gems|самоцветы
asteroids|астероиды
sweets|сладости
wood|дерево
acid|кислота
fire|огонь
water|вода
earth|земля
air or water|воздух или вода
nature|природа
curse|проклятие
divine magic|сакральная магия
water elementals|водные элементали
evil|злые
good|добрые
lawful|законопослушные
chaotic|хаотичные
`);

function spellNoteRu(note: string): string {
  const key = note.toLowerCase().replace(/\u2019/g, "'");
  const known = SPELL_NOTES.get(key);
  if (known) return known;
  const target = SPELL_TARGETS.get(/^(.+) only$/.exec(key)?.[1] ?? '');
  if (target) return `только ${target}`;
  const [, dc] = /^dc (\d+)$/.exec(key) ?? [];
  if (dc) return `КС ${dc}`;
  const [, constant, rank] = /^(constant )?(\d+)(?:st|nd|rd|th)$/.exec(key) ?? [];
  if (rank) return `${constant ? 'постоянно, ' : ''}${rank} круг`;
  return note;
}

const STAT_BLOCK = /<(?:b|strong)>\s*(?:КБ|ПЗ|Внимание)(?![а-яё])/;

/**
 * The Russian source has the whole stat block of many creatures in place of the description. That is for
 * the GM: public notes are read by players with limited access.
 */
export function creatureNotes(
  descRu: string,
  descEn: string,
): { readonly publicNotes: string; readonly gmNotes: string } {
  return STAT_BLOCK.test(descRu)
    ? { publicNotes: descEn, gmNotes: descRu }
    : { publicNotes: descRu || descEn, gmNotes: '' };
}

/** Name of a spell in Russian with the note of the stat block, which the translations leave out. */
export function spellNameRu(nameRu: string, nameEn: string): string {
  const notes = [...nameEn.matchAll(/\(([^)]+)\)/g)].map(([, note]) =>
    note!
      .split(/[,;]\s*/)
      .map(spellNoteRu)
      .join(', '),
  );
  return notes.length === 0 || nameRu.includes('(')
    ? nameRu
    : `${nameRu} ${notes.map((note) => `(${note})`).join(' ')}`;
}

/** Puts the notes of a creature from the compendium into Russian. */
export function translateStatBlock(system: Record<string, unknown>): void {
  const change = (at: unknown, field: string): Record<string, unknown> => {
    const own = (at ?? {}) as Record<string, unknown>;
    const text = own[field];
    return typeof text === 'string' && text ? { ...own, [field]: statBlockTextRu(text) } : own;
  };
  system.details = change(system.details, 'languageDetails');
  // A copy even when nothing changes in it: the entry of the compendium stays as it is
  const attributes = {
    ...change(change(system.attributes, 'acDetails'), 'perceptionDetails'),
  };
  for (const [key, field] of [
    ['hp', 'details'],
    ['saves', 'details'],
    ['speed', 'notes'],
  ] as const) {
    if (attributes[key]) attributes[key] = change(attributes[key], field);
  }
  system.attributes = attributes;
  const skills = (system.skills ?? {}) as Record<string, Record<string, unknown>>;
  system.skills = Object.fromEntries(
    Object.entries(skills).map(([slug, skill]) => [
      slug,
      {
        ...change(skill, 'note'),
        ...(Array.isArray(skill.special)
          ? { special: skill.special.map((it) => change(it, 'label')) }
          : {}),
      },
    ]),
  );
}
