import type { BilingualLabel } from '../constants/index.js';

/**
 * Critical specialization effects of the weapon groups that only have a text. Those of crossbows, darts,
 * knives and picks change the damage itself (`rule-element/crit-spec.ts` of `foundryvtt/pf2e`).
 */
export const CRITICAL_SPECIALIZATION_NOTES: Readonly<Record<string, BilingualLabel>> = {
  axe: {
    ru: 'Выберите одно существо в вашей зоне досягаемости рядом с первоначальной целью. Если его КБ ниже результата проверки атаки для критического удара, вы наносите существу урон, равный результату броска костей урона оружия (включая дополнительные кости за <em>разящую руну</em>, если есть). Этот результат не удваивается, и к нему не добавляются другие бонусы и дополнительные кости.',
    en: "Choose one creature adjacent to the initial target and within reach. If its AC is lower than your attack roll result for the critical hit, you deal damage to that creature equal to the result of the weapon damage die you rolled (including extra dice for its <em>striking rune</em>, if any). This amount isn't doubled, and no bonuses or other additional dice apply to this damage.",
  },
  bomb: {
    ru: 'Увеличьте радиус урона по площади (если он есть) до 10 футов.',
    en: "Increase the radius of the bomb's splash damage (if any) to 10 feet.",
  },
  bow: {
    ru: 'Если цель критического удара рядом с поверхностью, стрела пригвождает её. Цель получает @UUID[Compendium.pf2e.conditionitems.Item.eIcWbB5o3pP6OIMe]{неподвижность} и должна потратить действие Взаимодействие, чтобы совершить проверку @Check[athletics|dc:10|name:Вытащить стрелу|showDC:all] и вытащить стрелу. Цель не может переместиться из занимаемого пространства, пока проверка не будет успешна. Эффект не действует на бестелесных, жидких и иных способных без труда освободиться (например, слишком больших) существ.',
    en: "If the target of the critical hit is adjacent to a surface, it gets stuck to that surface by the missile. The target is @UUID[Compendium.pf2e.conditionitems.Item.eIcWbB5o3pP6OIMe]{Immobilized} and must spend an Interact action to attempt a @Check[athletics|dc:10|name:Pull the Missile Free|showDC:all] check to pull the missile free; it can't move from its space until it succeeds. The creature doesn't become stuck if it is incorporeal, is liquid, or could otherwise escape without effort (such as by being large enough that the missile would not be an impediment.)",
  },
  brawling: {
    ru: 'Цель должна пройти спасбросок @Check[fortitude|against:class|name:Критический эффект кулачного оружия] против вашего КС класса и при провале получает @UUID[Compendium.pf2e.conditionitems.Item.xYTAsEpcJE1Ccni3]{замедление 1} до конца вашего следующего хода.',
    en: 'The target must succeed at a @Check[fortitude|against:class|name:Brawling Critical Specialization] save against your class DC or be @UUID[Compendium.pf2e.conditionitems.Item.xYTAsEpcJE1Ccni3]{Slowed 1} until the end of your next turn.',
  },
  club: {
    ru: 'Вы отталкиваете цель от себя по прямой на расстояние до 10 футов в выбранном вами направлении. Это принудительное перемещение.',
    en: 'You knock the target up to 10 feet in a straight line away from you, in a direction of your choice. This is forced movement.',
  },
  firearm: {
    ru: 'Цель должна пройти спасбросок @Check[fortitude|against:class|name:Критический эффект огнестрельного оружия] против вашего КС класса и при провале получает @UUID[Compendium.pf2e.conditionitems.Item.dfCMdR4wnpbYNTix]{шок 1}.',
    en: 'The target must succeed at a @Check[fortitude|against:class|name:Firearm Critical Specialization] save against your class DC or be @UUID[Compendium.pf2e.conditionitems.Item.dfCMdR4wnpbYNTix]{Stunned 1}.',
  },
  flail: {
    ru: 'Цель должна пройти спасбросок @Check[reflex|against:class|name:Критический эффект цепного оружия] против вашего КС класса и при провале @UUID[Compendium.pf2e.conditionitems.Item.j91X7x0XSomq8d60]{распластывается}.',
    en: 'The target is knocked @UUID[Compendium.pf2e.conditionitems.Item.j91X7x0XSomq8d60]{Prone} unless they succeed at a @Check[reflex|against:class|name:Flail Critical Specialization] save against your class DC.',
  },
  hammer: {
    ru: 'Цель должна пройти спасбросок @Check[fortitude|against:class|name:Критический эффект молота] против вашего КС класса и при провале @UUID[Compendium.pf2e.conditionitems.Item.j91X7x0XSomq8d60]{распластывается}.',
    en: 'The target is knocked @UUID[Compendium.pf2e.conditionitems.Item.j91X7x0XSomq8d60]{Prone} unless they succeed at a @Check[fortitude|against:class|name:Hammer Critical Specialization] save against your class DC.',
  },
  polearm: {
    ru: 'Цель перемещается на 5 футов в выбранном вами направлении. Это принудительное перемещение.',
    en: 'The target is moved 5 feet in a direction of your choice. This is forced movement.',
  },
  shield: {
    ru: 'Вы отталкиваете цель от себя на 5 футов. Это принудительное перемещение.',
    en: 'You knock the target back from you 5 feet. This is forced movement.',
  },
  sling: {
    ru: 'Цель должна пройти спасбросок @Check[fortitude|against:class|name:Критический эффект пращного оружия] против вашего КС класса и при провале получает @UUID[Compendium.pf2e.conditionitems.Item.dfCMdR4wnpbYNTix]{шок 1}.',
    en: 'The target must succeed at a @Check[fortitude|against:class|name:Sling Critical Specialization] save against your class DC or be @UUID[Compendium.pf2e.conditionitems.Item.dfCMdR4wnpbYNTix]{Stunned 1}.',
  },
  spear: {
    ru: 'Копьё пронзает цель, ослабляя её атаки. До начала вашего следующего хода цель получает @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{неуклюжесть 1}.',
    en: 'Weapons of this type pierce the target, weakening its attacks. The target is @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{Clumsy 1} until the start of your next turn.',
  },
  sword: {
    ru: 'Ваша атака заставляет цель потерять равновесие. До начала вашего следующего хода цель @UUID[Compendium.pf2e.conditionitems.Item.AJh5ex99aV6VTggg]{застигнута врасплох}.',
    en: 'The target is made off-balance by your attack, becoming @UUID[Compendium.pf2e.conditionitems.Item.AJh5ex99aV6VTggg]{Off-Guard} until the start of your next turn.',
  },
};
