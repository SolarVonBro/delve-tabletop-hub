import type { DamageCategory, DamageType, DegreeOfSuccess, BilingualLabel } from '../constants/index.js';
import type { RawPredicate } from '../rules/modifiers/index.js';

/**
 * Weapon property runes and what they do to attacks and damage (`item/physical/runes.ts` of
 * `foundryvtt/pf2e`). Texts are links and formulas of the rules, as in the compendium.
 */

export interface RuneDamageDice {
  /** Name of the dice for the rules; that of the rune when absent. */
  readonly slug?: string;
  readonly diceNumber: number;
  readonly dieSize: 'd4' | 'd6' | 'd8' | 'd10' | 'd12';
  readonly damageType: DamageType;
  readonly category?: DamageCategory;
  /** Only on a critical hit, and not doubled. */
  readonly critical?: boolean;
  readonly predicate?: RawPredicate;
}

export interface RuneNote extends BilingualLabel {
  readonly outcomes?: readonly DegreeOfSuccess[];
  readonly predicate?: RawPredicate;
}

export interface WeaponPropertyRuneSpec extends BilingualLabel {
  readonly slug: string;
  readonly level: number;
  readonly traits: readonly string[];
  readonly dice?: readonly RuneDamageDice[];
  /** Resistances the whole damage of the weapon ignores. */
  readonly ignoredResistances?: readonly DamageType[];
  readonly damageNotes?: readonly RuneNote[];
  readonly attackNotes?: readonly RuneNote[];
}

export const WEAPON_PROPERTY_RUNES: Readonly<Record<string, WeaponPropertyRuneSpec>> = {
  ancestralEchoing: {
    slug: 'ancestralEchoing',
    ru: 'Эхо предков',
    en: 'Ancestral Echoing',
    level: 15,
    traits: ['dwarf', 'magical', 'saggorak'],
  },
  anchoring: {
    slug: 'anchoring',
    ru: 'Якорная',
    en: 'Anchoring',
    level: 10,
    traits: ['magical'],
    damageNotes: [
      {
        ru: 'Если вы совершаете критическое попадание по цели оружием с якорной руной, оно накладывает на цель @UUID[Compendium.pf2e.spells-srd.Item.ksLCg62cLOojw3gN]{Пространственный якорь} (@Check[will|dc:27|name:Якорная руна], модификатор нейтрализации [[/r 1d20+17 #Нейтрализация]]{+17}).',
        en: 'If you critically hit a target with an anchoring weapon, the weapon casts @UUID[Compendium.pf2e.spells-srd.Item.ksLCg62cLOojw3gN]{Dimensional Anchor} on the target (@Check[will|dc:27|name:Anchoring Rune], counteract modifier [[/r 1d20+17 #Counteract]]{+17}).',
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  ashen: {
    slug: 'ashen',
    ru: 'Пепельная',
    en: 'Ashen',
    level: 9,
    traits: ['magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd4', damageType: 'fire', category: 'persistent' },
    ],
    damageNotes: [
      {
        ru: 'Пепел затуманивает чувства, и существо получает состояние @UUID[Compendium.pf2e.conditionitems.Item.yblD8fOR1J8rDwEQ]{Замешательство} на 1 раунд, если не преуспевает в спасброске @Check[will|dc:25].',
        en: 'This ash clouds the senses, causing the creature to become @UUID[Compendium.pf2e.conditionitems.Item.yblD8fOR1J8rDwEQ]{Confused} for 1 round unless it succeeds at a @Check[will|dc:25] save.',
      },
    ],
  },
  astral: {
    slug: 'astral',
    ru: 'Астральная',
    en: 'Astral',
    level: 8,
    traits: ['magical', 'spirit'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'spirit' },
    ],
  },
  authorized: {
    slug: 'authorized',
    ru: 'Верная руна',
    en: 'Authorized',
    level: 3,
    traits: ['magical'],
  },
  bane: {
    slug: 'bane',
    ru: 'Отповедь',
    en: 'Bane',
    level: 4,
    traits: ['magical'],
  },
  bloodbane: {
    slug: 'bloodbane',
    ru: 'Погибель крови',
    en: 'Bloodbane',
    level: 8,
    traits: ['dwarf', 'magical'],
  },
  bloodthirsty: {
    slug: 'bloodthirsty',
    ru: 'Кровожадная',
    en: 'Bloodthirsty',
    level: 16,
    traits: ['magical'],
    damageNotes: [
      {
        ru: 'Когда вы совершаете критическое попадание по цели, получающей @UUID[Compendium.pf2e.conditionitems.Item.lDVqvLKA6eF3Df60]{продолжительный урон от кровотечения}, цель получает состояние @UUID[Compendium.pf2e.conditionitems.Item.4D2KBtexWXa6oUMR]{Истощение 1}.',
        en: "When you critically hit a target that's taking @UUID[Compendium.pf2e.conditionitems.Item.lDVqvLKA6eF3Df60]{Persistent Bleed Damage}, your target becomes @UUID[Compendium.pf2e.conditionitems.Item.4D2KBtexWXa6oUMR]{Drained 1}.",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  bolkasBlessing: {
    slug: 'bolkasBlessing',
    ru: 'Благословение Болки',
    en: "Bolka's Blessing",
    level: 5,
    traits: ['divine'],
  },
  brilliant: {
    slug: 'brilliant',
    ru: 'Блистательная',
    en: 'Brilliant',
    level: 12,
    traits: ['magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd4', damageType: 'fire' },
      { diceNumber: 1, dieSize: 'd4', damageType: 'spirit', predicate: ['target:trait:fiend'] },
      { diceNumber: 1, dieSize: 'd4', damageType: 'vitality', predicate: ['target:negative-healing'] },
    ],
    damageNotes: [
      {
        ru: 'При критическом ударе цель проходит спасбросок @Check[fortitude|dc:29|name:Блистательная руна] и при провале получает @UUID[Compendium.pf2e.conditionitems.Item.XgEqL1kFApUbl5Z2]{слепоту} на 1 раунд.',
        en: 'On a critical hit, the target must succeed at a @Check[fortitude|dc:29|name:Brilliant Rune] save or be @UUID[Compendium.pf2e.conditionitems.Item.XgEqL1kFApUbl5Z2]{Blinded} for 1 round.',
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  called: {
    slug: 'called',
    ru: 'Противящийся зову',
    en: 'Called',
    level: 7,
    traits: ['magical'],
  },
  coating: {
    slug: 'coating',
    ru: 'Покрывающая руна',
    en: 'Coating',
    level: 9,
    traits: ['extradimensional', 'magical'],
  },
  conducting: {
    slug: 'conducting',
    ru: 'Проводящая',
    en: 'Conducting',
    level: 7,
    traits: ['magical'],
  },
  corrosive: {
    slug: 'corrosive',
    ru: 'Кислотная',
    en: 'Corrosive',
    level: 8,
    traits: ['acid', 'magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'acid' },
    ],
    damageNotes: [
      {
        ru: 'При критическом ударе броня цели (если она есть) получает @Damage[3d6[acid]] урона кислотой (до применения твёрдости); если щит цели поднят, урон вместо этого получает щит.',
        en: "On a critical hit, the target's armor (if any) takes @Damage[3d6[acid]] damage (before applying Hardness); if the target has a shield raised, the shield takes this damage instead.",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  crushing: {
    slug: 'crushing',
    ru: 'Сокрушающая',
    en: 'Crushing',
    level: 3,
    traits: ['magical'],
    damageNotes: [
      {
        ru: 'Когда вы наносите критический удар этим оружием, ваша цель получает состояния @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{неуклюжесть 1} и @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{слабость 1} до конца вашего следующего хода. @UUID[Compendium.pf2e.equipment-effects.Item.zNHvhwHsC8ckhKVp]{Эффект: Сокрушение}',
        en: 'When you critically hit a target with this weapon, your target becomes @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{Clumsy 1} and @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{Enfeebled 1} until the end of your next turn. @UUID[Compendium.pf2e.equipment-effects.Item.zNHvhwHsC8ckhKVp]{Effect: Crushing}',
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  cunning: {
    slug: 'cunning',
    ru: 'Хитрая',
    en: 'Cunning',
    level: 5,
    traits: ['magical'],
  },
  dancing: {
    slug: 'dancing',
    ru: 'Живая',
    en: 'Animated',
    level: 13,
    traits: ['magical'],
  },
  decaying: {
    slug: 'decaying',
    ru: 'Разлагающая',
    en: 'Decaying',
    level: 8,
    traits: ['acid', 'magical', 'void'],
    dice: [
      { slug: 'decaying', diceNumber: 1, dieSize: 'd4', damageType: 'void' },
      { slug: 'decaying-persistent', diceNumber: 2, dieSize: 'd4', damageType: 'void', category: 'persistent', critical: true },
    ],
  },
  deathdrinking: {
    slug: 'deathdrinking',
    ru: 'Испития смерти',
    en: 'Deathdrinking',
    level: 7,
    traits: ['magical'],
    dice: [
      { slug: 'deathdrinking-negative', diceNumber: 1, dieSize: 'd6', damageType: 'void', critical: true, predicate: ['target:mode:living', { not: 'target:negative-healing' }] },
      { slug: 'deathdrinking-positive', diceNumber: 1, dieSize: 'd6', damageType: 'vitality', critical: true, predicate: ['target:negative-healing'] },
    ],
  },
  deflecting: {
    slug: 'deflecting',
    ru: 'Отклоняющая',
    en: 'Deflecting',
    level: 6,
    traits: ['magical'],
  },
  demolishing: {
    slug: 'demolishing',
    ru: 'Разрушающая',
    en: 'Demolishing',
    level: 6,
    traits: ['magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'force', category: 'persistent', predicate: ['target:trait:construct'] },
    ],
  },
  disrupting: {
    slug: 'disrupting',
    ru: 'Животворящая',
    en: 'Vitalizing',
    level: 5,
    traits: ['magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'vitality', category: 'persistent', predicate: ['target:negative-healing'] },
    ],
    damageNotes: [
      {
        ru: 'При критическом ударе нежить также получает @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{слабость 1} до конца вашего следующего хода.',
        en: 'On a critical hit, the undead is also @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{Enfeebled 1} until the end of your next turn.',
        outcomes: ['criticalSuccess'],
        predicate: ['target:negative-healing'],
      },
    ],
  },
  earthbinding: {
    slug: 'earthbinding',
    ru: 'Руна земных уз',
    en: 'Earthbinding',
    level: 5,
    traits: ['magical'],
  },
  energizing: {
    slug: 'energizing',
    ru: 'Энергетическая',
    en: 'Energizing',
    level: 6,
    traits: ['magical'],
  },
  energyVulnerability: {
    slug: 'energyVulnerability',
    ru: 'Руна энергетической уязвимости',
    en: 'Energy Vulnerability',
    level: 4,
    traits: ['magical'],
    damageNotes: [
      {
        ru: 'Критический удар даёт цели слабость 5 к выбранному виду энергии до конца вашего следующего хода. Она не складывается с уже имеющейся слабостью к этой энергии и не действует на существ с иммунитетом или сопротивлением к ней. @UUID[Compendium.pf2e.equipment-effects.Item.HVPeVb3WOGpKAI6A]{Эффект: энергетическая уязвимость}',
        en: "On a critical hit, the target gains weakness 5 to the chosen energy type until the end of your next turn. This weakness isn't cumulative with any weakness to that energy type the target already has and doesn't affect a creature with immunity or resistance to that energy type. @UUID[Compendium.pf2e.equipment-effects.Item.HVPeVb3WOGpKAI6A]{Effect: Energy Vulnerability}",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  extending: {
    slug: 'extending',
    ru: 'Удлиняющаяся',
    en: 'Extending',
    level: 9,
    traits: ['magical'],
  },
  fanged: {
    slug: 'fanged',
    ru: 'Клыкастая',
    en: 'Fanged',
    level: 2,
    traits: ['magical'],
  },
  fearsome: {
    slug: 'fearsome',
    ru: 'Устрашающая',
    en: 'Fearsome',
    level: 5,
    traits: ['emotion', 'fear', 'magical', 'mental'],
    damageNotes: [
      {
        ru: 'При критическом ударе этим оружием цель получает @UUID[Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL]{испуг 1}.',
        en: 'When you critically hit with this weapon, the target becomes @UUID[Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL]{Frightened 1}.',
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  flaming: {
    slug: 'flaming',
    ru: 'Огненная',
    en: 'Flaming',
    level: 8,
    traits: ['fire', 'magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'fire' },
      { diceNumber: 1, dieSize: 'd10', damageType: 'fire', category: 'persistent', critical: true },
    ],
  },
  flickering: {
    slug: 'flickering',
    ru: 'Мерцающая',
    en: 'Flickering',
    level: 6,
    traits: ['illusion', 'magical'],
    damageNotes: [
      {
        ru: 'При критическом попадании оружие вспыхивает яркими разноцветными импульсами прямо в глаза существа, и оно получает состояние @UUID[Compendium.pf2e.conditionitems.Item.TkIyaNPgTZFBCCuh]{Растерянность} на 1 раунд (этот эффект имеет признак «зрение»).',
        en: "On a critical hit, the weapon flashes bright pulses of color into the creature's eyes, @UUID[Compendium.pf2e.conditionitems.Item.TkIyaNPgTZFBCCuh]{Dazzling} the creature for 1 round (this effect has the visual trait).",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  flurrying: {
    slug: 'flurrying',
    ru: 'Шквальная руна',
    en: 'Flurrying',
    level: 7,
    traits: ['magical'],
  },
  frost: {
    slug: 'frost',
    ru: 'Ледяная',
    en: 'Frost',
    level: 8,
    traits: ['cold', 'magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'cold' },
    ],
    damageNotes: [
      {
        ru: 'При критическом ударе цель дополнительно проходит спасбросок @Check[fortitude|dc:24|name:Ледяная руна] и при провале получает @UUID[Compendium.pf2e.conditionitems.Item.xYTAsEpcJE1Ccni3]{замедление 1} до конца вашего следующего хода.',
        en: 'On a critical hit, the target is also @UUID[Compendium.pf2e.conditionitems.Item.xYTAsEpcJE1Ccni3]{Slowed 1} until the end of your next turn unless it succeeds at a @Check[fortitude|dc:24|name:Frost Rune] save.',
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  ghostTouch: {
    slug: 'ghostTouch',
    ru: 'Призрачного касания',
    en: 'Ghost Touch',
    level: 4,
    traits: ['magical'],
  },
  giantKilling: {
    slug: 'giantKilling',
    ru: 'Великанобойная',
    en: 'Giant-Killing',
    level: 8,
    traits: ['magical'],
    dice: [
      { slug: 'giantKilling', diceNumber: 1, dieSize: 'd6', damageType: 'mental', predicate: ['target:trait:giant'] },
    ],
    damageNotes: [
      {
        ru: 'При критическом попадании великан также получает @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{слабость 1} до конца вашего следующего хода.',
        en: 'On a critical hit with this weapon, the giant is also @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{Enfeebled 1} until the end of your next turn.',
        outcomes: ['criticalSuccess'],
        predicate: ['target:trait:giant'],
      },
    ],
  },
  greaterAnchoring: {
    slug: 'greaterAnchoring',
    ru: 'Улучшенная якорная',
    en: 'Greater Anchoring',
    level: 18,
    traits: ['magical'],
    damageNotes: [
      {
        ru: 'Когда вы совершаете критическое попадание по цели оружием с якорной руной, оно накладывает на цель @UUID[Compendium.pf2e.spells-srd.Item.ksLCg62cLOojw3gN]{Пространственный якорь} 8-го ранга (@Check[will|dc:38|name:Улучшенная якорная руна], модификатор нейтрализации [[/r 1d20+28 #Нейтрализация]]{+28}), но если цель получает критический успех в спасброске Воли, вместо отсутствия эффекта <em>пространственный якорь</em> действует 1 раунд.',
        en: 'When you critically hit a target with a weapon with the anchoring rune, the weapon casts 8th-rank @UUID[Compendium.pf2e.spells-srd.Item.ksLCg62cLOojw3gN]{Dimensional Anchor} on the target (@Check[will|dc:38|name:Greater Anchoring Rune], counteract modifier [[/r 1d20+28 #Counteract]]{+28}), except that if the target critically succeeds at its Will save, instead of having no effect, the <em>dimensional anchor</em> lasts for 1 round.',
        outcomes: ['criticalSuccess'],
      },
      {
        ru: 'Когда вы попадаете по цели оружием, но не совершаете критического попадания, на цель на 1 раунд без спасброска действует @UUID[Compendium.pf2e.spells-srd.Item.ksLCg62cLOojw3gN]{Пространственный якорь} 4-го ранга (модификатор нейтрализации [[/r 1d20+28 #Нейтрализация]]{+28}).',
        en: "When you hit a target with the weapon but don't critically hit, the target is affected by 4th-rank @UUID[Compendium.pf2e.spells-srd.Item.ksLCg62cLOojw3gN]{Dimensional Anchor} for 1 round without a save (counteract modifier [[/r 1d20+28 #Counteract]]{+28}).",
        outcomes: ['success'],
      },
    ],
  },
  greaterAshen: {
    slug: 'greaterAshen',
    ru: 'Улучшенная пепельная',
    en: 'Greater Ashen',
    level: 16,
    traits: ['magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd8', damageType: 'fire', category: 'persistent' },
    ],
    damageNotes: [
      {
        ru: 'Пепел затуманивает чувства, и существо получает состояние @UUID[Compendium.pf2e.conditionitems.Item.yblD8fOR1J8rDwEQ]{Замешательство} на 1 раунд, если не преуспевает в спасброске @Check[will|dc:35]. При критическом провале эффект длится 1 минуту.',
        en: 'This ash clouds the senses, causing the creature to become @UUID[Compendium.pf2e.conditionitems.Item.yblD8fOR1J8rDwEQ]{Confused} for 1 round unless it succeeds at a @Check[will|dc:35] save. On a critical failure, the effect lasts for 1 minute.',
      },
    ],
  },
  greaterAstral: {
    slug: 'greaterAstral',
    ru: 'Улучшенная астральная',
    en: 'Greater Astral',
    level: 15,
    traits: ['magical', 'spirit'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'spirit' },
    ],
    ignoredResistances: ['spirit'],
  },
  greaterBloodbane: {
    slug: 'greaterBloodbane',
    ru: 'Улучшенная погибель крови',
    en: 'Greater Bloodbane',
    level: 13,
    traits: ['dwarf', 'magical'],
  },
  greaterBolkasBlessing: {
    slug: 'greaterBolkasBlessing',
    ru: 'Улучшенное благословение Болки',
    en: "Greater Bolka's Blessing",
    level: 11,
    traits: ['divine'],
  },
  greaterBrilliant: {
    slug: 'greaterBrilliant',
    ru: 'Улучшенная блистательная',
    en: 'Greater Brilliant',
    level: 18,
    traits: ['magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd4', damageType: 'fire' },
      { diceNumber: 1, dieSize: 'd4', damageType: 'spirit', predicate: ['target:trait:fiend'] },
      { diceNumber: 1, dieSize: 'd4', damageType: 'vitality', predicate: ['target:negative-healing'] },
    ],
    ignoredResistances: ['fire', 'spirit', 'vitality'],
    damageNotes: [
      {
        ru: 'Наносимый этим оружием урон игнорирует устойчивость цели к духу, жизни и огню. При критическом ударе цель проходит спасбросок @Check[fortitude|dc:41|name:Улучшенная блистательная руна] и при провале получает @UUID[Compendium.pf2e.conditionitems.Item.XgEqL1kFApUbl5Z2]{слепоту} на 1 раунд.',
        en: "Damage dealt by this weapon ignores the target's resistances to fire, spirit, and vitality. On a critical hit, the target must succeed at a @Check[fortitude|dc:41|name:Greater Brilliant Rune] save or be @UUID[Compendium.pf2e.conditionitems.Item.XgEqL1kFApUbl5Z2]{Blinded} for 1 round.",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  greaterCorrosive: {
    slug: 'greaterCorrosive',
    ru: 'Улучшенная кислотная',
    en: 'Greater Corrosive',
    level: 15,
    traits: ['acid', 'magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'acid' },
    ],
    ignoredResistances: ['acid'],
    damageNotes: [
      {
        ru: 'Наносимый этим оружием урон кислотой игнорирует устойчивость цели к кислоте. При критическом ударе броня цели (если она есть) получает @Damage[6d6[acid]] урона кислотой (до применения твёрдости); если щит цели поднят, урон вместо этого получает щит.',
        en: "The acid damage dealt by this weapon ignores the target's acid resistance. On a critical hit, the target's armor (if any) takes @Damage[6d6[acid]] damage (before applying Hardness); if the target has a shield raised, the shield takes this damage instead.",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  greaterCrushing: {
    slug: 'greaterCrushing',
    ru: 'Улучшенная сокрушающая',
    en: 'Greater Crushing',
    level: 9,
    traits: ['magical'],
    damageNotes: [
      {
        ru: 'Когда вы наносите критический удар этим оружием, ваша цель получает состояния @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{неуклюжесть 2} и @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{слабость 2} до конца вашего следующего хода. @UUID[Compendium.pf2e.equipment-effects.Item.zNHvhwHsC8ckhKVp]{Эффект: Сокрушение (улучшенное)}',
        en: 'Your critical hits leave the target @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{Clumsy 2} and @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{Enfeebled 2} until the end of your next turn. @UUID[Compendium.pf2e.equipment-effects.Item.czdEHtLsrUcZxSDx]{Effect: Crushing (Greater)}',
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  greaterDecaying: {
    slug: 'greaterDecaying',
    ru: 'Улучшенная разлагающая',
    en: 'Greater Decaying',
    level: 15,
    traits: ['acid', 'magical', 'void'],
    dice: [
      { slug: 'decaying', diceNumber: 1, dieSize: 'd4', damageType: 'void' },
      { slug: 'decaying-persistent', diceNumber: 4, dieSize: 'd4', damageType: 'void', category: 'persistent', critical: true },
    ],
    ignoredResistances: ['void'],
  },
  greaterDisrupting: {
    slug: 'greaterDisrupting',
    ru: 'Улучшенная животворящая',
    en: 'Greater Vitalizing',
    level: 14,
    traits: ['magical'],
    dice: [
      { diceNumber: 2, dieSize: 'd6', damageType: 'vitality', category: 'persistent', predicate: ['target:negative-healing'] },
    ],
    damageNotes: [
      {
        ru: 'При критическом ударе нежить также получает @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{слабость 1} и @UUID[Compendium.pf2e.conditionitems.Item.e1XGnhKNSQIm5IXg]{ошеломление 1}, пока у неё продолжительный урон от этой руны.',
        en: 'On a critical hit, the undead creature is @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{Enfeebled 1} and @UUID[Compendium.pf2e.conditionitems.Item.e1XGnhKNSQIm5IXg]{Stupefied 1} as long as it has the persistent damage from this rune.',
        outcomes: ['criticalSuccess'],
        predicate: ['target:negative-healing'],
      },
    ],
  },
  greaterEnergyVulnerability: {
    slug: 'greaterEnergyVulnerability',
    ru: 'Улучшенная руна энергетической уязвимости',
    en: 'Greater Energy Vulnerability',
    level: 16,
    traits: ['magical'],
    damageNotes: [
      {
        ru: 'Критический удар даёт цели слабость 10 к выбранному виду энергии до конца вашего следующего хода. Она не складывается с уже имеющейся слабостью к этой энергии и не действует на существ с иммунитетом или сопротивлением к ней. @UUID[Compendium.pf2e.equipment-effects.Item.HVPeVb3WOGpKAI6A]{Эффект: энергетическая уязвимость}',
        en: "On a critical hit, the target gains weakness 10 to the chosen energy type until the end of your next turn. This weakness isn't cumulative with any weakness to that energy type the target already has and doesn't affect a creature with immunity or resistance to that energy type. @UUID[Compendium.pf2e.equipment-effects.Item.HVPeVb3WOGpKAI6A]{Effect: Energy Vulnerability}",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  greaterExtending: {
    slug: 'greaterExtending',
    ru: 'Улучшенная удлиняющаяся',
    en: 'Greater Extending',
    level: 13,
    traits: ['magical'],
  },
  greaterFanged: {
    slug: 'greaterFanged',
    ru: 'Улучшенная клыкастая',
    en: 'Greater Fanged',
    level: 8,
    traits: ['magical'],
  },
  greaterFearsome: {
    slug: 'greaterFearsome',
    ru: 'Улучшенная устрашающая',
    en: 'Greater Fearsome',
    level: 12,
    traits: ['emotion', 'fear', 'magical', 'mental'],
    damageNotes: [
      {
        ru: 'При критическом ударе этим оружием цель получает @UUID[Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL]{испуг 2}.',
        en: 'When you critically hit with this weapon, the target becomes @UUID[Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL]{Frightened 2}.',
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  greaterFlaming: {
    slug: 'greaterFlaming',
    ru: 'Улучшенная огненная',
    en: 'Greater Flaming',
    level: 15,
    traits: ['fire', 'magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'fire' },
      { diceNumber: 2, dieSize: 'd10', damageType: 'fire', category: 'persistent', critical: true },
    ],
    ignoredResistances: ['fire'],
  },
  greaterFrost: {
    slug: 'greaterFrost',
    ru: 'Улучшенная ледяная',
    en: 'Greater Frost',
    level: 15,
    traits: ['cold', 'magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'cold' },
    ],
    ignoredResistances: ['cold'],
    damageNotes: [
      {
        ru: 'Наносимый этим оружием урон холодом игнорирует устойчивость цели к холоду. При критическом ударе цель дополнительно проходит спасбросок @Check[fortitude|dc:34|name:Улучшенная ледяная руна] и при провале получает @UUID[Compendium.pf2e.conditionitems.Item.xYTAsEpcJE1Ccni3]{замедление 1} до конца вашего следующего хода.',
        en: "Cold damage dealt by this weapon ignores the target's cold resistance. On a critical hit, the target is also @UUID[Compendium.pf2e.conditionitems.Item.xYTAsEpcJE1Ccni3]{Slowed 1} until the end of your next turn unless it succeeds at a @Check[fortitude|dc:34|name:Greater Frost Rune] save.",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  greaterGiantKilling: {
    slug: 'greaterGiantKilling',
    ru: 'Улучшенная великанобойная',
    en: 'Greater Giant-Killing',
    level: 15,
    traits: ['magical'],
    dice: [
      { slug: 'greaterGiantKilling', diceNumber: 2, dieSize: 'd6', damageType: 'mental', predicate: ['target:trait:giant'] },
    ],
    ignoredResistances: ['mental'],
    damageNotes: [
      {
        ru: 'При критическом ударе великан должен пройти спасбросок @Check[fortitude|dc:34] со следующими эффектами.<br /><strong>Критический успех</strong> великан получает @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{слабость 1} до конца вашего следующего хода.<br /><strong>Успех</strong> великан получает @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{слабость 2} до конца вашего следующего хода и дополнительно @Damage[1d10[mental]] урона.<br /><strong>Провал</strong> великан получает @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{слабость 2} на 1 минуту и дополнительно @Damage[2d10[mental]] урона.<br/><strong>Критический провал</strong> великан получает @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{слабость 4} на 1 минуту и дополнительно @Damage[4d10[mental]] урона.',
        en: 'On a critical hit with this weapon, the giant must attempt a @Check[fortitude|dc:34] with the following effects.<br /><strong>Critical Success</strong> The giant is @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{Enfeebled 1} until the end of your next turn.<br /><strong>Success</strong> The giant is @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{Enfeebled 2} until the end of your next turn and takes @Damage[1d10[mental]].<br /><strong>Failure</strong> The giant is @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{Enfeebled 2} for the next minute and takes @Damage[2d10[mental]].<br/><strong>Critical Failure</strong> The giant is @UUID[Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7]{Enfeebled 4} for the next minute and takes @Damage[4d10[mental]].',
        outcomes: ['criticalSuccess'],
        predicate: ['target:trait:giant'],
      },
    ],
  },
  greaterHauling: {
    slug: 'greaterHauling',
    ru: 'Улучшенная перемещающая',
    en: 'Greater Hauling',
    level: 11,
    traits: ['magical'],
  },
  greaterImpactful: {
    slug: 'greaterImpactful',
    ru: 'Улучшенная силовая',
    en: 'Greater Impactful',
    level: 17,
    traits: ['force', 'magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'force' },
    ],
    damageNotes: [
      {
        ru: 'При критическом ударе цель проходит спасбросок @Check[fortitude|dc:37|name:Улучшенная силовая руна] и при провале отталкивается на 10 футов.',
        en: 'On a critical hit, you can choose to force the target to succeed at a @Check[fortitude|dc:37|name:Greater Impactful Rune] save or be pushed 10 feet away from you.',
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  greaterKolssOath: {
    slug: 'greaterKolssOath',
    ru: 'Улучшенная клятва Колса',
    en: "Greater Kols's Oath",
    level: 11,
    traits: ['divine'],
  },
  greaterRooting: {
    slug: 'greaterRooting',
    ru: 'Улучшенная укореняющая',
    en: 'Greater Rooting',
    level: 11,
    traits: ['plant', 'magical', 'wood'],
    damageNotes: [
      {
        ru: 'Когда вы совершаете критическое попадание по цели этим оружием, из цели прорастают корни. Она находится в состоянии @UUID[Compendium.pf2e.conditionitems.Item.eIcWbB5o3pP6OIMe]{Неподвижность} 1 раунд ([[/act escape dc=28]]) и в состоянии @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{Неуклюжесть 1}, пока длится неподвижность.',
        en: "When you critically hit a target with this weapon, roots grow from the target. It's @UUID[Compendium.pf2e.conditionitems.Item.eIcWbB5o3pP6OIMe]{immobilized} for 1 round ([[/act escape dc=28]]) and @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{Clumsy 1} for as long as the immobilization lasts.",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  greaterShock: {
    slug: 'greaterShock',
    ru: 'Улучшенная грозовая',
    en: 'Greater Shock',
    level: 15,
    traits: ['electricity', 'magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'electricity' },
    ],
    ignoredResistances: ['electricity'],
    damageNotes: [
      {
        ru: 'Наносимый этим оружием урон электричеством игнорирует устойчивость цели к электричеству (и устойчивость к электричеству прочих целей при критическом ударе). При критическом ударе электрическая дуга дополнительно наносит столько же урона электричеством двум или менее другим существам по вашему выбору в пределах 10 футов от цели.',
        en: "Electricity damage dealt by this weapon ignores the targets electricity resistance (and the other creatures' on a critical hit). On a critical hit, electricity arcs out to deal an equal amount of electricity damage to up to two other creatures of your choice within 10 feet of the target.",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  greaterThundering: {
    slug: 'greaterThundering',
    ru: 'Улучшенная громовая',
    en: 'Greater Thundering',
    level: 15,
    traits: ['magical', 'sonic'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'sonic' },
    ],
    ignoredResistances: ['sonic'],
    damageNotes: [
      {
        ru: 'Наносимый этим оружием урон звуком игнорирует устойчивость цели к звуку. При критическом ударе цель проходит спасбросок @Check[fortitude|dc:34|name:Улучшенная громовая руна] и при провале получает постоянную @UUID[Compendium.pf2e.conditionitems.Item.9PR9y0bi4JPKnHPR]{глухоту}.',
        en: "Sonic damage dealt by this weapon ignores the target's sonic resistance. On a critical hit, the target has to succeed at a @Check[fortitude|dc:34|name:Greater Thundering Rune] save or be @UUID[Compendium.pf2e.conditionitems.Item.9PR9y0bi4JPKnHPR]{Deafened} permanently.",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  greaterTruddsStrength: {
    slug: 'greaterTruddsStrength',
    ru: 'Улучшенная сила Трудда',
    en: "Greater Trudd's Strength",
    level: 11,
    traits: ['divine'],
  },
  grievous: {
    slug: 'grievous',
    ru: 'Увечащая',
    en: 'Grievous',
    level: 9,
    traits: ['magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'bleed', critical: true, predicate: ['critical-specialization', 'item:group:dart'] },
    ],
    damageNotes: [
      {
        ru: 'Вы можете нанести урон третьему существу с теми же ограничениями.',
        en: 'You can damage a third creature, with the same restrictions.',
        outcomes: ['criticalSuccess'],
        predicate: ['item:group:axe'],
      },
      {
        ru: 'Проверка Атлетики, чтобы вытащить стрелу, совершается со КС 20.',
        en: 'The Athletics check to pull the missile free is DC 20.',
        outcomes: ['criticalSuccess'],
        predicate: ['item:group:bow'],
      },
      {
        ru: 'Цель получает ситуативный штраф -4 к своему спасброску.',
        en: 'The target takes a -4 circumstance penalty to its save.',
        outcomes: ['criticalSuccess'],
        predicate: [{ or: ['item:group:brawling', 'item:group:firearm'] }],
      },
      {
        ru: 'Вы можете оттолкнуть цель от себя на расстояние до 15 футов.',
        en: 'You can knock the target up to 15 feet away.',
        outcomes: ['criticalSuccess'],
        predicate: ['item:group:club'],
      },
      {
        ru: 'Если цель критического попадания рядом с поверхностью, снаряд пригвождает её аналогично критическому эффекту лука.',
        en: 'If the target of the critical hit is adjacent to a surface, it gets stuck to that surface by the missile, as the bow critical specialization.',
        outcomes: ['criticalSuccess'],
        predicate: ['item:group:crossbow'],
      },
      {
        ru: 'Вы перемещаете цель на 5 футов. Вы не можете оттолкнуть её от себя, но способны переместить в любом другом направлении.',
        en: "You move the target 5 feet. You can't move it away from you, but you can move it in another direction of your choice.",
        outcomes: ['criticalSuccess'],
        predicate: ['item:group:flail'],
      },
      {
        ru: 'Вы можете дополнительно оттолкнуть от себя цель на 5 футов.',
        en: 'You can also knock the target 5 feet away from you.',
        outcomes: ['criticalSuccess'],
        predicate: ['item:group:hammer'],
      },
      {
        ru: 'Пока у цели @UUID[Compendium.pf2e.conditionitems.Item.lDVqvLKA6eF3Df60]{продолжительный урон от кровотечения}, она получает штраф состояния -5 футов к скорости.',
        en: 'The target takes a -5-foot status penalty to its Speed while it has the @UUID[Compendium.pf2e.conditionitems.Item.lDVqvLKA6eF3Df60]{Persistent Bleed Damage}.',
        outcomes: ['criticalSuccess'],
        predicate: ['item:group:knife'],
      },
      {
        ru: 'Вы можете переместить цель на расстояние до 10 футов.',
        en: 'You can move the target up to 10 feet.',
        outcomes: ['criticalSuccess'],
        predicate: ['item:group:polearm'],
      },
      {
        ru: 'Вы можете оттолкнуть цель на расстояние до 10 футов.',
        en: 'You can knock the target up to 10 feet away.',
        outcomes: ['criticalSuccess'],
        predicate: ['item:group:shield'],
      },
      {
        ru: 'При провале спасброска цель дополнительно получает штраф состояния -10 футов к скорости на 1 раунд.',
        en: 'The target also takes a -10-foot status penalty to its Speed for 1 round if it fails the save.',
        outcomes: ['criticalSuccess'],
        predicate: ['item:group:sling'],
      },
      {
        ru: 'Состояние неуклюжести сохраняется 2 раунда.',
        en: 'The clumsy condition lasts for 2 rounds.',
        outcomes: ['criticalSuccess'],
        predicate: ['item:group:spear'],
      },
      {
        ru: 'Цель застигнута врасплох до конца вашего следующего хода.',
        en: 'The target is off-guard until the end of your next turn.',
        outcomes: ['criticalSuccess'],
        predicate: ['item:group:sword'],
      },
    ],
  },
  hauling: {
    slug: 'hauling',
    ru: 'Перемещающая',
    en: 'Hauling',
    level: 6,
    traits: ['magical'],
  },
  holy: {
    slug: 'holy',
    ru: 'Священная',
    en: 'Holy',
    level: 11,
    traits: ['holy', 'magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd4', damageType: 'spirit', predicate: [{ not: 'target:trait:unholy' }] },
      { diceNumber: 2, dieSize: 'd4', damageType: 'spirit', predicate: ['target:trait:unholy'] },
    ],
  },
  hopeful: {
    slug: 'hopeful',
    ru: 'Руна надежды',
    en: 'Hopeful',
    level: 11,
    traits: ['magical'],
    attackNotes: [
      {
        ru: 'При критическом попадании этим оружием вы вдохновляете товарищей, побуждая их сражаться усерднее и отстаивать общие убеждения. Союзники в пределах 30 футов, разделяющие с вами хотя бы одну составляющую мировоззрения, получают бонус состояния +1 к броскам атаки до конца вашего следующего хода.',
        en: 'On a critical hit with this weapon, you inspire your comrades, pushing them to fight harder and stand for your shared convictions. Allies within 30 feet that share at least one alignment component with you gain a +1 status bonus to attack rolls until the end of your next turn.',
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  hooked: {
    slug: 'hooked',
    ru: 'Шипованная',
    en: 'Hooked',
    level: 5,
    traits: ['magical'],
  },
  impactful: {
    slug: 'impactful',
    ru: 'Силовая',
    en: 'Impactful',
    level: 10,
    traits: ['force', 'magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'force' },
    ],
    damageNotes: [
      {
        ru: 'При критическом ударе цель проходит спасбросок @Check[fortitude|dc:27|name:Силовая руна] и при провале отталкивается на 5 футов.',
        en: 'On a critical hit, you can choose to force the target to succeed at a @Check[fortitude|dc:27|name:Impactful Rune] save or be pushed 5 feet away from you.',
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  impossible: {
    slug: 'impossible',
    ru: 'Невероятная',
    en: 'Impossible',
    level: 20,
    traits: ['magical'],
  },
  keen: {
    slug: 'keen',
    ru: 'Острая',
    en: 'Keen',
    level: 13,
    traits: ['magical'],
  },
  kinWarding: {
    slug: 'kinWarding',
    ru: 'Оберегающая родичей',
    en: 'Kin-Warding',
    level: 3,
    traits: ['dwarf', 'magical'],
  },
  kolssOath: {
    slug: 'kolssOath',
    ru: 'Клятва Колса',
    en: "Kols's Oath",
    level: 5,
    traits: ['divine'],
  },
  majorFanged: {
    slug: 'majorFanged',
    ru: 'Высшая клыкастая',
    en: 'Major Fanged',
    level: 15,
    traits: ['magical'],
  },
  majorRooting: {
    slug: 'majorRooting',
    ru: 'Высшая укореняющая',
    en: 'Major Rooting',
    level: 15,
    traits: ['plant', 'magical', 'wood'],
    damageNotes: [
      {
        ru: 'Когда вы совершаете критическое попадание по цели этим оружием, из цели прорастают корни. Она находится в состоянии @UUID[Compendium.pf2e.conditionitems.Item.eIcWbB5o3pP6OIMe]{Неподвижность} 1 раунд ([[/act escape dc=34]]) и в состоянии @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{Неуклюжесть 1}, пока длится неподвижность.',
        en: "When you critically hit a target with this weapon, roots grow from the target. It's @UUID[Compendium.pf2e.conditionitems.Item.eIcWbB5o3pP6OIMe]{immobilized} for 1 round ([[/act escape dc=34]]) and @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{Clumsy 1} for as long as the immobilization lasts.",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  merciful: {
    slug: 'merciful',
    ru: 'Милосердная руна',
    en: 'Merciful',
    level: 4,
    traits: ['magical', 'mental'],
  },
  nightmare: {
    slug: 'nightmare',
    ru: 'Мара',
    en: 'Nightmare',
    level: 9,
    traits: ['magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'mental' },
    ],
    damageNotes: [
      {
        ru: 'При критическом попадании цель получает состояние @UUID[Compendium.pf2e.conditionitems.Item.e1XGnhKNSQIm5IXg]{Ошеломление 1} от нахлынувших в её разум видений личных кошмаров, не желающих отпускать. Если вы совершаете критическое попадание по уже ошеломлённому существу, оно также получает состояние @UUID[Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL]{Испуг 2}. Эти эффекты критического попадания имеют признаки «эмоция», «страх» и «менталистика».',
        en: "On a critical hit, the target becomes @UUID[Compendium.pf2e.conditionitems.Item.e1XGnhKNSQIm5IXg]{Stupefied 1} by overwhelming visions in their mind of personal horrors that linger. If you critically hit a creature that's already stupefied, it becomes @UUID[Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL]{Frightened 2} as well. These critical hit effects have the emotion, fear, and mental traits.",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  pacifying: {
    slug: 'pacifying',
    ru: 'Умиротворяющая руна',
    en: 'Pacifying',
    level: 5,
    traits: ['magical'],
  },
  returning: {
    slug: 'returning',
    ru: 'Возвращающаяся',
    en: 'Returning',
    level: 3,
    traits: ['magical'],
    attackNotes: [
      {
        ru: 'Когда вы совершаете Удар, метая это оружие, оно по завершении Удара возвращается вам в руку. Если по возвращении оружия ваши руки заняты, оно падает на землю в вашем пространстве.',
        en: 'When you make a thrown Strike with this weapon, it flies back to your hand after the Strike is complete. If your hands are full when the weapon returns, it falls to the ground in your space.',
        predicate: ['item:thrown'],
      },
    ],
  },
  rooting: {
    slug: 'rooting',
    ru: 'Укореняющая',
    en: 'Rooting',
    level: 7,
    traits: ['plant', 'magical', 'wood'],
    damageNotes: [
      {
        ru: 'При критическом попадании этим оружием из цели прорастают корни. Цель становится @UUID[Compendium.pf2e.conditionitems.Item.eIcWbB5o3pP6OIMe]{неподвижной} на 1 раунд ([[/act escape dc=23]]) и получает состояние @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{неуклюжесть 1} на всё время, пока цель остаётся неподвижной.',
        en: "When you critically hit a target with this weapon, roots grow from the target. It's @UUID[Compendium.pf2e.conditionitems.Item.eIcWbB5o3pP6OIMe]{immobilized} for 1 round ([[/act escape dc=23]]) and @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{Clumsy 1} for as long as the immobilization lasts.",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  serrating: {
    slug: 'serrating',
    ru: 'Зазубренная',
    en: 'Serrating',
    level: 10,
    traits: ['magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd4', damageType: 'slashing' },
    ],
  },
  shifting: {
    slug: 'shifting',
    ru: 'Изменчивая',
    en: 'Shifting',
    level: 6,
    traits: ['magical'],
  },
  shock: {
    slug: 'shock',
    ru: 'Грозовая',
    en: 'Shock',
    level: 8,
    traits: ['electricity', 'magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'electricity' },
    ],
    damageNotes: [
      {
        ru: 'При критическом ударе электрическая дуга дополнительно наносит столько же урона электричеством двум или менее другим существам по вашему выбору в пределах 10 футов от цели.',
        en: 'On a critical hit, electricity arcs out to deal an equal amount of electricity damage to up to two other creatures of your choice within 10 feet of the target.',
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  shockwave: {
    slug: 'shockwave',
    ru: 'Ударно-волновая',
    en: 'Shockwave',
    level: 13,
    traits: ['electricity', 'magical'],
    damageNotes: [
      {
        ru: 'Нападающий невосприимчив к урону по площади.',
        en: 'The attacker is immune to the splash damage.',
        outcomes: ['success', 'criticalSuccess'],
        predicate: ['item:melee', 'item:damage:type:bludgeoning'],
      },
    ],
  },
  speed: {
    slug: 'speed',
    ru: 'Стремительная',
    en: 'Quickstrike',
    level: 16,
    traits: ['magical'],
  },
  spellStoring: {
    slug: 'spellStoring',
    ru: 'Хранения заклинаний',
    en: 'Spell Reservoir',
    level: 13,
    traits: ['magical'],
  },
  swarming: {
    slug: 'swarming',
    ru: 'Руна роя',
    en: 'Swarming',
    level: 9,
    traits: ['magical'],
  },
  thundering: {
    slug: 'thundering',
    ru: 'Громовая',
    en: 'Thundering',
    level: 8,
    traits: ['magical', 'sonic'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'sonic' },
    ],
    damageNotes: [
      {
        ru: 'При критическом ударе цель проходит спасбросок @Check[fortitude|dc:24|name:Громовая руна] и при провале получает @UUID[Compendium.pf2e.conditionitems.Item.9PR9y0bi4JPKnHPR]{глухоту} на 1 минуту (или на 1 час при критическом провале).',
        en: 'On a critical hit, the target has to succeed at a @Check[fortitude|dc:24|name:Thundering Rune] save or be @UUID[Compendium.pf2e.conditionitems.Item.9PR9y0bi4JPKnHPR]{Deafened} for 1 minute (or 1 hour on a critical failure).',
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  truddsStrength: {
    slug: 'truddsStrength',
    ru: 'Сила Трудда',
    en: "Trudd's Strength",
    level: 5,
    traits: ['divine'],
  },
  trueRooting: {
    slug: 'trueRooting',
    ru: 'Истинная укореняющая',
    en: 'True Rooting',
    level: 19,
    traits: ['plant', 'magical', 'wood'],
    damageNotes: [
      {
        ru: 'Когда вы совершаете критическое попадание по цели этим оружием, из цели прорастают корни. Она находится в состоянии @UUID[Compendium.pf2e.conditionitems.Item.eIcWbB5o3pP6OIMe]{Неподвижность} 1 раунд ([[/act escape dc=41]]) и в состоянии @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{Неуклюжесть 1}, пока длится неподвижность.',
        en: "When you critically hit a target with this weapon, roots grow from the target. It's @UUID[Compendium.pf2e.conditionitems.Item.eIcWbB5o3pP6OIMe]{immobilized} for 1 round ([[/act escape dc=41]]) and @UUID[Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm]{Clumsy 1} for as long as the immobilization lasts.",
        outcomes: ['criticalSuccess'],
      },
    ],
  },
  underwater: {
    slug: 'underwater',
    ru: 'Подводная',
    en: 'Underwater',
    level: 3,
    traits: ['magical', 'water'],
  },
  unholy: {
    slug: 'unholy',
    ru: 'Нечестивая',
    en: 'Unholy',
    level: 11,
    traits: ['unholy', 'magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd4', damageType: 'spirit', predicate: [{ not: 'target:trait:holy' }] },
      { diceNumber: 2, dieSize: 'd4', damageType: 'spirit', predicate: ['target:trait:holy'] },
    ],
  },
  vorpal: {
    slug: 'vorpal',
    ru: 'Стрижающая',
    en: 'Vorpal',
    level: 17,
    traits: ['magical'],
    attackNotes: [
      {
        ru: 'Стрижающий взмах, реакция (концентрация, смерть, недееспособность).<br /><strong>Условие</strong> при Ударе этим оружием по существу с головой у вас выпала натуральная 20, атака стала критическим успехом и нанесла рубящий урон.<br /><strong>Эффект</strong> цель проходит спасбросок @Check[fortitude|dc:37|traits:death,incapacitation|name:Стрижающая руна] и при провале лишается головы. Существо, которому голова нужна для жизни, умирает; многоголовое обычно погибает, только когда отрублена последняя голова.',
        en: "Snicker-Snack, reaction (concentrate, death, incapacitation).<br /><strong>Trigger</strong> You roll a natural 20 on a Strike with the weapon against a creature that has a head, critically succeed, and deal slashing damage.<br /><strong>Effect</strong> The target must succeed at a @Check[fortitude|dc:37|traits:death,incapacitation|name:Vorpal Rune] save or be decapitated. This kills any creature except ones that don't require a head to live. For creatures with multiple heads, this usually kills the creature only if you sever its last head.",
        outcomes: ['criticalSuccess'],
        predicate: ['check:total:natural:20', 'item:melee', 'item:damage:type:slashing'],
      },
    ],
  },
  wounding: {
    slug: 'wounding',
    ru: 'Ранящая',
    en: 'Wounding',
    level: 7,
    traits: ['magical'],
    dice: [
      { diceNumber: 1, dieSize: 'd6', damageType: 'bleed' },
    ],
  },
};
