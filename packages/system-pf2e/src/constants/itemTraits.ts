/**
 * Traits each type of item may have (`validTraits` of the items of `foundryvtt/pf2e`,
 * `scripts/config/traits.ts`). Their names are in the trait dictionary.
 */
const words = (text: string): readonly string[] => text.trim().split(/\s+/);
const join = (...lists: readonly (readonly string[])[]): readonly string[] => [
  ...new Set(lists.flat()),
];

export const CLASS_TRAITS: readonly string[] = words(`
alchemist animist barbarian bard champion cleric commander druid envoy exemplar fighter guardian
gunslinger inventor investigator kineticist magus mechanic monk mystic necromancer operative
oracle psychic ranger rogue runesmith solarian soldier sorcerer summoner swashbuckler technomancer
thaumaturge witch witchwarper wizard
`);

export const SPELL_TRAITS: readonly string[] = words(`
acid air alchemist amp anchoring animist arcane attack auditory aura barbarian bard beast cantrip
champion cleric cold commander composition concentrate consecration contingency curse cursebound
darkness death detection disease divine dream druid earth eidolon electricity emotion envoy
exemplar exploration extradimensional fear fighter fire focus force fortune fungus gravity
guardian gunslinger healing hex holy illusion impossible incapacitation incarnate incorporeal
inhaled inventor investigator junk kineticist light linguistic litany magical magus manipulate
mechanic mental metal misfortune monk morph move mystic mythic necromancer nonlethal occult
olfactory operative oracle plant poison polymorph possession prediction primal psyche psychic
radiation rage ranger revelation rogue runesmith sanctified scrying secret shadow sleep solarian
soldier sonic sorcerer spellshape spirit stance structure subtle summon summoned summoner
swashbuckler technomancer teleportation thaumaturge thrall transfer traversal trial true-name
unholy visual vitality void water witch witchwarper wizard wood
`);

export const FEAT_TRAITS: readonly string[] = join(
  CLASS_TRAITS,
  SPELL_TRAITS,
  words(`
additive additive1 additive2 additive3 aftermath aiuvarin alchemical anadi ancestry android
aphorite apparition archetype ardande area artifact astrazoan athamaru atraxid attuned automatic
automaton awakened-animal azarketi bantrid barathu beastkin binnaquid borai brandish bravado
brenneri bugbear calling catfolk centaur changeling circus class coagulant composite conrasu
contemplative copaxi corpsefolk coshyco cyborg cycle dedication destiny deviant dhampir directive
disharmony downtime dragonblood dragonet dragonkin dromaar duskwalker dwarf elebrian elf
entu-colony esoterica evolution fadrim faun fetchling finisher fleshwarp flourish fonqugon formian
ganzi gap-touched general geniekin gfolian ghoran gnarefuroid gnome goblin goloma gremlin halfling
hardor hobgoblin human hungerseed ijtikri ikeshti ikon impulse infusion injury invocation izalguun
jotunborn kalo kasatha kashrishi khizar kholo kitsune kobold lashunta leshy lfan lineage
living-hologram lizardfolk madrosarai manifestation maraquoi mecenaic merfolk mindshift minotaur
modification moyishuu multiclass naari nagaji nephilim novian nuar nymph oath orc ord oread
orocoran osharu overflow pahtra pervasive-magic phasorq poppet press prismeni ratfolk raxilite
reckless reflection reincarnated ryphorian samsaran sarangay sarcesian shirren shisk shobhad
shoony skeleton skill skittermander social spellshot sprite sro stamina starship strix suli
suppressed surki sylph tactic talisman talos talphi tandem tanuki tech tengu time transcendence
tripkee trox undine unstable urog vanara verthani vesk vigilante virulent vishkanya vlaka
vulkarisu wandering wayang worlanisi xenometric-android yaksha yaoguai zone
`),
);

export const CONSUMABLE_TRAITS: readonly string[] = words(`
acid additive additive1 additive2 additive3 air alchemical alchemist amp anchoring animist arcane
artifact attack auditory aura barbarian bard beast bottled-breath cantrip catalyst champion cleric
clockwork coagulant cold commander composition concentrate consecration consumable contact
contingency curse cursebound cursed darkness death detection disease divine dream drug druid earth
eidolon electricity elixir emotion envoy exemplar expandable exploration extradimensional fear fey
fighter fire focus force fortune fulu fungus gadget gravity guardian gunslinger healing hex holy
illusion impossible incapacitation incarnate incorporeal infused ingested inhaled injury inventor
investigator junk kineticist kobold light linguistic litany lozenge magical magus manipulate
mechanic mechanical mental metal misfortune missive monk morph move mutagen mystic mythic
necromancer nonlethal occult oil olfactory operative oracle plant poison polymorph possession
potion precious prediction primal processed psyche psychic radiation rage ranger revelation rogue
runesmith sanctified scroll scrying secret serum shadow sleep snare solarian soldier sonic
sorcerer spellgun spellshape spirit splash stance structure subtle summon summoned summoner
swashbuckler talisman tea tech technomancer teleportation thaumaturge thrall transfer trap
traversal trial true-name unholy virulent visual vitality void wand water whetstone witch
witchwarper wizard wood
`);

export const ACTION_TRAITS: readonly string[] = join(
  FEAT_TRAITS,
  CONSUMABLE_TRAITS,
  words(`
agile backswing certain-kill forceful propulsive reach skirmish station sweep thrown volley-20
volley-30 volley-50 volley-60
`),
);

export const KINGMAKER_TRAITS: readonly string[] = join(
  ACTION_TRAITS,
  words(`
army cavalry civic commerce infantry kingdom leadership maneuver morale region siege skirmisher
upkeep
`),
);

export const EFFECT_TRAITS: readonly string[] = words(`
acid air alchemical ancestry anchoring apparition arcane area artifact attuned auditory aura
automatic brandish bravado calling certain-kill cold consecration contact contingency curse
cursebound cursed cycle darkness death destiny detection directive disease disharmony divine
downtime dream drug earth electricity emotion evolution extradimensional fear fey fire force
fortune fungus gravity healing hex holy ikon illusion impossible impulse incapacitation incarnate
incorporeal infusion ingested inhaled injury invocation junk lfan light linguistic magical
manifestation mechanical mental metal mindshift misfortune morph move mythic nonlethal occult
olfactory plant poison polymorph possession prediction primal psyche radiation rage scrying serum
shadow skirmish sleep social sonic spellshape spellshot spirit stamina stance starship station
summon summoned suppressed tactic tech teleportation thrall time transcendence transfer traversal
trial true-name unholy virulent visual vitality void wandering water whetstone wood zone
`);

export const EQUIPMENT_TRAITS: readonly string[] = words(`
acid additive additive0 additive1 adjusted adjustment air aiuvarin alchemical anadi analog android
apex aphorite arcane archaic ardande artifact astrazoan athamaru atraxid auditory aura automaton
awakened-animal azarketi bantrid barathu barding beastkin binnaquid biotech borai brenneri bugbear
catfolk censer centaur ceramic changeling charm clockwork coagulant coda cold compact companion
conrasu consecration contemplative contract copaxi corpsefolk coshyco cursed cyborg darkness death
detection dhampir divine dragonblood dragonet dragonkin dream dromaar duskwalker dwarf earth
eidolon elebrian electricity elf emotion entu-colony expandable exposed extradimensional fadrim
faun fear fetchling figurehead fire fleshwarp focused fonqugon force formian fortune fulu gadget
ganzi gap-touched geniekin gfolian ghoran gnarefuroid gnome goblin goloma graft gremlin grenade
grimoire halfling hardor harrow-court healing hobgoblin holy human hungerseed ijtikri ikeshti
illusion incapacitation incorporeal infused installed intelligent invested izalguun jotunborn kalo
kasatha kashrishi khizar kholo kitsune kobold lashunta leshy light living-hologram lizardfolk
madrosarai magical magitech maraquoi mecenaic mechanical mental merfolk metal minotaur misfortune
missile morph mounted moyishuu mythic naari nagaji nanite necrograft nephilim nonlethal novian
nuar nymph occult orc ord oread orocoran osharu pahtra phasorq plant poison polymer polymorph
poppet portable precious prediction primal prismeni radiation ratfolk raxilite reflection relic
retractable revelation ryphorian saggorak samsaran sarangay sarcesian scrying shadow shirren shisk
shobhad shoony shroud skeleton skittermander sleep sonic spell-server spellgun spellheart spirit
sprite sro staff starship steam strix structure suli surki sylph talos talphi tanuki tattoo tech
teleportation tengu tripkee trox true-name undine unholy urog vanara verthani vesk virtual
vishkanya visual vitality vlaka void vulkarisu wand water wayang wood worlanisi xenometric-android
yaksha yaoguai
`);

export const ARMOR_TRAITS: readonly string[] = words(`
acid adaptive adjusted aeon air alchemical analog apex aquadynamic arcane archaic artifact
auditory aura barding bulwark clockwork cold comfort companion covert cursed divine earth
electricity entrench-melee entrench-ranged exposed extradimensional fire flexible focused force
healing hindering holy illusion implacable inscribed intelligent invested laminar light magical
mental metal mobilizing mythic noisy nonlethal obstructive occult plant ponderous primal radiation
relic resilient-1 resilient-2 resilient-3 safeguard shield-brace sonic spellmail spirit
standardized tech unholy visual vitality void water weaponized wood
`);

export const SHIELD_TRAITS: readonly string[] = words(`
acid air alchemical analog apex arcane artifact aura battlement battlement-1d4-acid-twin
battlement-1d4-p-injection battlement-1d8-p-unwieldy blocking blocking-fire blocking-poison
blocking-sonic cold compact deflecting deflecting-bludgeoning deflecting-melee-tech
deflecting-physical-ranged deflecting-piercing deflecting-ranged-fire deflecting-slashing
deflecting-sonic divine earth electricity extradimensional fire foldaway force fortifying
fortifying-disease fortifying-mental fortifying-radiation harnessed hefty-2 hefty-3 holy inscribed
installed integrated-1d6-b integrated-1d6-p integrated-1d6-s integrated-1d6-s-versatile-p invested
launching-dart light magical mental metal minibot mythic nonlethal occult plant primal radiation
relic retractable shield-throw-20 shield-throw-30 sonic spirit tech unholy vitality void water
wood
`);

/** Weapons and the attacks of creatures. */
export const ATTACK_TRAITS: readonly string[] = words(`
abysium acid adamantine adjusted aeon agile air aiuvarin alchemical anadi analog android apex
aphorite arc arcane archaic ardande area area-burst-10 area-burst-15 area-burst-20 area-burst-25
area-burst-30 area-burst-5 area-cone area-line artifact astrazoan athamaru atraxid attached
attached-to-crossbow-or-firearm attached-to-shield attuned aucturnite auditory automatic automaton
awakened-animal azarketi backstabber backswing bantrid barathu beastkin binnaquid biotech bomb
boost-1d10 boost-1d12 boost-1d4 boost-1d6 boost-1d8 boost-2d10 borai brace breakdown brenneri
brutal bugbear capacity-2 capacity-3 capacity-4 capacity-5 caster catfolk centaur changeling
climbing clockwork cobbled cold cold-iron combination concealable concentrate concussive conrasu
consumable contemplative copaxi corpsefolk coshyco critical-brawling critical-corrosive
critical-cryo critical-flame critical-fusion critical-knife critical-mental critical-plasma
critical-shock critical-sonic curse cursed cyborg dawnsilver deadly-2d10 deadly-2d12 deadly-2d4
deadly-2d6 deadly-2d8 deadly-3d10 deadly-3d12 deadly-3d4 deadly-3d6 deadly-3d8 deadly-4d10
deadly-4d12 deadly-4d4 deadly-4d6 deadly-4d8 deadly-d10 deadly-d12 deadly-d4 deadly-d6 deadly-d8
death delayed dhampir disarm disease divine djezet double-barrel dragonblood dragonet dragonhide
dragonkin dreamweb dromaar duskwalker duskwood dwarf earth elebrian electricity elf emotion
entu-colony expend-1 expend-10 expend-2 expend-5 extradimensional fadrim fatal-aim-d10
fatal-aim-d12 fatal-d10 fatal-d12 fatal-d8 faun fear fetchling finesse fire fleshwarp fonqugon
force forceful formian fortune free-hand fungus ganzi gap-touched geniekin gfolian ghoran
gnarefuroid gnome goblin goloma grapple gremlin grenade grisantian-pelt halfling hampering hardor
healing hobgoblin holy human hungerseed ijtikri ikeshti illusion impulse incorporeal infused
inhaled injection installed installed-two-handed-melee-weapon installed-two-handed-weapon
intelligent inubrix invested izalguun jotunborn jousting-d10 jousting-d4 jousting-d6 jousting-d8
kalo kasatha kashrishi keep-stone khizar kholo kickback kitsune kobold lashunta leshy light
linguistic living-hologram lizardfolk madrosarai magical maraquoi mecenaic mental merfolk metal
minotaur modular monk moyishuu mythic naari nagaji nephilim nonlethal noqual novian nuar nymph
occult olfactory orc ord oread orichalcum orocoran osharu pahtra parry peachwood phasorq plant
poison poppet powered press primal prismeni professional-computers professional-crafting
professional-deception professional-intimidation professional-performance propulsive radiation
ranged-injection ranged-shove ranged-trip ratfolk raxilite razing reach reach-0 reach-10 reach-100
reach-1000 reach-120 reach-15 reach-20 reach-200 reach-25 reach-30 reach-40 reach-50 reach-60
recovery reflection relic reload-0 reload-1 reload-1-min reload-2 repeating resonant ryphorian
saggorak samsaran sanctified sarangay sarcesian scatter-10 scatter-15 scatter-20 scatter-5 scrying
shadow shirren shisk shobhad shoony shove siccatite silver sisterstone sisterstone-dusk
sisterstone-scarlet skeleton skittermander sloughstone solarian sonic sovereign-steel spirit
splash sprite sro staff strix suli surki sweep sylph talos talphi tanuki tearing tech
teleportation tengu tethered thought throneglass thrown thrown-10 thrown-100 thrown-15 thrown-20
thrown-200 thrown-30 thrown-40 thrown-50 thrown-60 thrown-80 time tracking-1 tracking-2 tracking-3
training trip tripkee trox twin two-hand-d10 two-hand-d12 two-hand-d6 two-hand-d8 unarmed undine
unholy unwieldy upgrade urog vanara vehicular venomous versatile-acid versatile-b versatile-cold
versatile-electricity versatile-fire versatile-force versatile-mental versatile-p versatile-poison
versatile-s versatile-sonic versatile-spirit versatile-vitality versatile-void verthani vesk
vishkanya visual vitality vlaka void volley-20 volley-30 volley-50 volley-60 vulkarisu wand
warpglass water wayang wood worlanisi xenometric-android yaksha yaoguai
`);
