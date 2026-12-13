// Emberfall Tactics — static game data: terrain, classes, abilities, missions.
// Everything here is declarative; engine.js interprets it.

export const COLS = 14;
export const ROWS = 10;
export const TILE = 62;

// Terrain keyed by the character used in mission maps.
// cost: movement points to enter (Infinity = impassable).
export const TERRAIN = {
  '.': { id: 'ash',     name: 'Ashen ground',   cost: 1,        blurb: 'Soft grey ash. No effect.' },
  ':': { id: 'darkash', name: 'Scorched earth', cost: 1,        blurb: 'Blackened, glassy earth. No effect.' },
  '#': { id: 'basalt',  name: 'Basalt rubble',  cost: 2,        blurb: 'Broken columns slow movement (cost 2).' },
  '~': { id: 'lava',    name: 'Lava channel',   cost: Infinity, blurb: 'Molten rock. Impassable — and beautiful.' },
  'O': { id: 'obsidian',name: 'Obsidian spire', cost: Infinity, blurb: 'Cover: −25% to be hit by ranged, −10% melee. Destructible (12 HP).', cover: true, hp: 12 },
  '^': { id: 'mesa',    name: 'Mesa (high ground)', cost: 2,    blurb: 'High ground: +10% hit, +2 damage attacking down. Cost 2 to climb.', high: true },
  'V': { id: 'vent',    name: 'Ember vent',     cost: 1,        blurb: '+2 damage while standing here, but the vent scorches you for 2 at turn start.', vent: true },
  'P': { id: 'pool',    name: 'Tide pool',      cost: 2,        blurb: 'Cool water: heal 3 and douse burning at turn start. Cost 2.', pool: true },
  'S': { id: 'shrine',  name: 'Cinder shrine',  cost: 1,        blurb: 'Sacred ground. Hold it to win Mission II; +10% hit while standing here.', shrine: true },
};

export const STATUS_INFO = {
  burn:     { label: 'Burning',   icon: 'B', color: '#ff7a2f', desc: '3 damage at turn start' },
  poison:   { label: 'Poisoned',  icon: 'P', color: '#9be15d', desc: '2 damage at turn start, ignores armour' },
  freeze:   { label: 'Frozen',    icon: 'F', color: '#8fd8ff', desc: 'Loses 1 AP this turn' },
  slow:     { label: 'Slowed',    icon: 'S', color: '#b8a7ff', desc: 'Movement halved' },
  shield:   { label: 'Shielded',  icon: 'D', color: '#7ec8ff', desc: 'Absorbs damage' },
  bless:    { label: 'Blessed',   icon: '+', color: '#ffe9a8', desc: '+15% hit chance' },
  overwatch:{ label: 'Overwatch', icon: 'O', color: '#37d0c4', desc: 'Shoots the first enemy who moves in range' },
  marked:   { label: 'Marked',    icon: 'M', color: '#ff5c8a', desc: 'Attackers gain +10% hit' },
};

// Ability shape: { id, name, icon, desc, ap, cd, range, target, ... }
// target: 'enemy' | 'ally' | 'self' | 'tile' (AoE centre) | 'adjacent-all'
export const ABILITIES = {
  shieldwall: {
    id: 'shieldwall', name: 'Shieldwall', icon: '⛨', ap: 1, cd: 2, range: 0, target: 'self',
    desc: 'Kael and adjacent allies gain an 8-point shield.',
  },
  cleave: {
    id: 'cleave', name: 'Ember Cleave', icon: '⚔', ap: 1, cd: 2, range: 1, target: 'adjacent-all',
    desc: 'Sweep every adjacent enemy for 6–9 damage.',
  },
  piercing: {
    id: 'piercing', name: 'Piercing Shot', icon: '➶', ap: 1, cd: 2, range: 6, target: 'enemy',
    desc: 'Ignores cover/armour, 8–12 damage, marks target.',
  },
  overwatch: {
    id: 'overwatch', name: 'Overwatch', icon: '◎', ap: 1, cd: 2, range: 0, target: 'self',
    desc: 'Shoot the first enemy who moves within range 5 (−10% hit).',
  },
  fireball: {
    id: 'fireball', name: 'Fireball', icon: '✹', ap: 1, cd: 2, range: 5, target: 'tile', aoe: 1,
    desc: 'Hurl a fireball: 7–11 damage to a 3×3 area and set it burning.',
  },
  ignite: {
    id: 'ignite', name: 'Cinder Brand', icon: '♨', ap: 1, cd: 1, range: 4, target: 'enemy',
    desc: 'Brand one enemy: 4–6 damage, burning for 2 rounds, −10% hit.',
  },
  freezelance: {
    id: 'freezelance', name: 'Freeze Lance', icon: '❄', ap: 1, cd: 2, range: 4, target: 'enemy',
    desc: '5–8 damage and freeze the target (loses 1 AP).',
  },
  rimefield: {
    id: 'rimefield', name: 'Rime Field', icon: '✳', ap: 1, cd: 3, range: 4, target: 'tile', aoe: 1,
    desc: 'Frost a 3×3 area: 3–5 damage, slow enemies, douse burning.',
  },
  mend: {
    id: 'mend', name: 'Mend', icon: '✚', ap: 1, cd: 1, range: 4, target: 'ally',
    desc: 'Restore 10–14 HP to an ally and cleanse poison and burning.',
  },
  blessing: {
    id: 'blessing', name: 'Dawn Blessing', icon: '☀', ap: 1, cd: 2, range: 4, target: 'ally',
    desc: 'Bless an ally: +15% hit for 2 rounds and a 6-point shield.',
  },
  backstab: {
    id: 'backstab', name: 'Backstab', icon: '†', ap: 1, cd: 2, range: 1, target: 'enemy',
    desc: 'Adjacent strike: 9–13 damage, doubled bonus when flanking, applies poison.',
  },
  shadowstep: {
    id: 'shadowstep', name: 'Shadowstep', icon: '☾', ap: 1, cd: 2, range: 4, target: 'tile', aoe: 0, teleport: true,
    desc: 'Vanish and reappear up to 4 tiles away. Next attack +20% hit.',
  },
  // --- enemy abilities ---
  spit: {
    id: 'spit', name: 'Venom Spit', icon: '☣', ap: 1, cd: 2, range: 4, target: 'enemy',
    desc: '4–7 damage and poison.',
  },
  culthex: {
    id: 'culthex', name: 'Ash Hex', icon: '☠', ap: 1, cd: 2, range: 4, target: 'enemy',
    desc: '4–6 damage and slow the target.',
  },
  bruteCleave: {
    id: 'bruteCleave', name: 'Crushing Sweep', icon: '⚒', ap: 1, cd: 2, range: 1, target: 'adjacent-all',
    desc: 'Hit every adjacent hero for 5–8 damage.',
  },
  acolyteHeal: {
    id: 'acolyteHeal', name: 'Ember Mending', icon: '✚', ap: 1, cd: 1, range: 4, target: 'ally',
    desc: 'Restore 8–11 HP to an ally.',
  },
  wraithChill: {
    id: 'wraithChill', name: 'Grave Chill', icon: '❄', ap: 1, cd: 2, range: 3, target: 'enemy',
    desc: '5–8 damage and slow the target.',
  },
  bossSlam: {
    id: 'bossSlam', name: 'Magma Slam', icon: '✹', ap: 1, cd: 1, range: 5, target: 'tile', aoe: 1,
    desc: 'Telegraphs a 3×3 slam that detonates next round for 12 damage.',
  },
  bossSmash: {
    id: 'bossSmash', name: 'Obsidian Smash', icon: '⚒', ap: 1, cd: 2, range: 1, target: 'adjacent-all',
    desc: 'Smash every adjacent hero for 8–12 damage.',
  },
};

// Unit types. dmg is [min, max]; hit is base %; armour flat-reduces each hit.
export const TYPES = {
  knight: {
    name: 'Knight', heroName: 'Kael', weapon: 'sword', glyph: 'K',
    hp: 36, move: 4, range: 1, dmg: [7, 11], hit: 85, speed: 6, armour: 2,
    cloak: '#1f86b8', trim: '#f2c14e', skin: '#e8b98a', abilities: ['shieldwall', 'cleave'],
    blurb: 'Oathbound shield of the shore watch.',
  },
  ranger: {
    name: 'Ranger', heroName: 'Lyra', weapon: 'bow', glyph: 'L',
    hp: 26, move: 5, range: 5, dmg: [6, 10], hit: 82, speed: 9, armour: 0,
    cloak: '#17a068', trim: '#d8f3c5', skin: '#f0c8a0', abilities: ['piercing', 'overwatch'],
    blurb: 'Reads the ash-wind like a letter.',
  },
  pyromancer: {
    name: 'Pyromancer', heroName: 'Ignis', weapon: 'staff', glyph: 'I',
    hp: 24, move: 4, range: 4, dmg: [7, 11], hit: 80, speed: 7, armour: 0,
    cloak: '#d94f1e', trim: '#ffb347', skin: '#d99a6c', abilities: ['fireball', 'ignite'],
    blurb: 'Bargained with the mountain. It answered.',
  },
  frostwarden: {
    name: 'Frostwarden', heroName: 'Sigrun', weapon: 'spear', glyph: 'S',
    hp: 29, move: 4, range: 2, dmg: [6, 10], hit: 84, speed: 7, armour: 1,
    cloak: '#3a6fd8', trim: '#bfe9ff', skin: '#f2d4b8', abilities: ['freezelance', 'rimefield'],
    blurb: 'Last warden of the northern ice shrines.',
  },
  cleric: {
    name: 'Cleric', heroName: 'Mira', weapon: 'staff', glyph: 'M',
    hp: 27, move: 4, range: 3, dmg: [5, 8], hit: 82, speed: 8, armour: 1,
    cloak: '#e8b41e', trim: '#fff3c4', skin: '#eec39a', abilities: ['mend', 'blessing'],
    blurb: 'Carries dawn in a lantern, literally.',
  },
  rogue: {
    name: 'Rogue', heroName: 'Vex', weapon: 'daggers', glyph: 'V',
    hp: 25, move: 6, range: 1, dmg: [7, 11], hit: 88, speed: 11, armour: 0,
    cloak: '#6a45b8', trim: '#c9a7ff', skin: '#c98d64', abilities: ['backstab', 'shadowstep'],
    blurb: 'Was never here. Check your pockets.',
  },
  imp: {
    name: 'Ash Imp', weapon: 'daggers', glyph: 'i',
    hp: 16, move: 6, range: 1, dmg: [4, 7], hit: 80, speed: 10, armour: 0,
    cloak: '#b03a1a', trim: '#ff9a3d', skin: '#b85c38', abilities: [],
    blurb: 'Quick, spiteful, flammable.',
  },
  cultist: {
    name: 'Ash Cultist', weapon: 'staff', glyph: 'c',
    hp: 20, move: 4, range: 4, dmg: [5, 8], hit: 78, speed: 7, armour: 0,
    cloak: '#8e2a3c', trim: '#e5484d', skin: '#c9a184', abilities: ['culthex'],
    blurb: 'Prays to the thing under the mountain.',
  },
  spitter: {
    name: 'Cinder Spitter', weapon: 'bow', glyph: 's',
    hp: 19, move: 4, range: 4, dmg: [5, 8], hit: 80, speed: 8, armour: 0,
    cloak: '#7d9430', trim: '#cfe08a', skin: '#9aa860', abilities: ['spit'],
    blurb: 'Its venom smells of burnt honey.',
  },
  brute: {
    name: 'Basalt Brute', weapon: 'sword', glyph: 'b',
    hp: 40, move: 3, range: 1, dmg: [8, 12], hit: 76, speed: 4, armour: 2,
    cloak: '#6e5844', trim: '#ff7a2f', skin: '#8a7a68', abilities: ['bruteCleave'],
    blurb: 'Mostly rock. Entirely grumpy.',
  },
  wraith: {
    name: 'Ember Wraith', weapon: 'spear', glyph: 'w',
    hp: 22, move: 6, range: 2, dmg: [6, 9], hit: 84, speed: 10, armour: 0,
    cloak: '#44447a', trim: '#8fd8ff', skin: '#b8c4d8', abilities: ['wraithChill'],
    blurb: 'A sailor the ash refused to bury.',
  },
  acolyte: {
    name: 'Cult Acolyte', weapon: 'staff', glyph: 'a',
    hp: 21, move: 4, range: 3, dmg: [4, 7], hit: 78, speed: 8, armour: 0,
    cloak: '#a04a82', trim: '#ffb3d9', skin: '#e0b498', abilities: ['acolyteHeal'],
    blurb: 'Keeps the faithful standing.',
  },
  colossus: {
    name: 'Magma Colossus', weapon: 'fists', glyph: 'Ω', boss: true,
    hp: 84, move: 3, range: 1, dmg: [9, 14], hit: 80, speed: 5, armour: 2,
    cloak: '#3a2418', trim: '#ff5a1f', skin: '#6e4a30', abilities: ['bossSlam', 'bossSmash'],
    blurb: 'The mountain, standing up.',
  },
};

export const HERO_ORDER = ['knight', 'ranger', 'pyromancer', 'frostwarden', 'cleric', 'rogue'];

export const DIFFICULTIES = {
  story:  { label: 'Story',  heroHp: 1.2,  enemyHp: 0.9,  enemyDmg: 0.7,  enemyHit: -6 },
  normal: { label: 'Normal', heroHp: 1.0,  enemyHp: 1.0,  enemyDmg: 1.0,  enemyHit: 0 },
  brutal: { label: 'Brutal', heroHp: 0.95, enemyHp: 1.15, enemyDmg: 1.3,  enemyHit: 6 },
};

// Maps are 14 wide × 10 tall. Heroes deploy left, enemies right.
export const MISSIONS = [
  {
    id: 'ashen-shore',
    kicker: 'MISSION I',
    name: 'The Ashen Shore',
    objectiveType: 'defeat-all',
    objective: 'Defeat every cultist on the shore.',
    par: 6,
    intro: 'Cultists have seized the landing beach and lit their pyres. ' +
      'Break their line before the tide turns — use the <b>mesas</b> for high ' +
      'ground and shatter their <b>obsidian cover</b>.',
    map: [
      '....O....^....',
      '..P....~~...O.',
      '....^^.~~.....',
      '.#.....~~..O..',
      '.....O.~~.....',
      '..V....~~..#..',
      '....#..~~.....',
      '.O.....~~.^^..',
      '.....P....O...',
      '....O....^....',
    ],
    heroes: [[1, 2], [1, 4], [0, 6], [2, 7], [1, 8], [2, 3]],
    enemies: [
      ['imp', 11, 1], ['cultist', 12, 3], ['spitter', 10, 5], ['brute', 11, 6],
      ['imp', 9, 8], ['cultist', 12, 8], ['wraith', 10, 2],
    ],
  },
  {
    id: 'shrine-of-cinders',
    kicker: 'MISSION II',
    name: 'Shrine of Cinders',
    objectiveType: 'hold-shrine',
    objective: 'Hold the cinder shrine for 3 rounds.',
    par: 8,
    intro: 'The shrine must burn with dawn-fire, not cult-fire. Stand a hero on the ' +
      '<b>shrine</b> at the end of <b>3 rounds</b> to consecrate it. Expect the cult ' +
      'to throw everything at whoever holds the flame.',
    map: [
      '...O....O.....',
      '.^^...~~....#.',
      '......~~..O...',
      '..#...~~......',
      '....V.S....V..',
      '......~~......',
      '..O...~~...^^.',
      '......~~......',
      '.P....~~...O..',
      '....#......#..',
    ],
    heroes: [[1, 2], [1, 5], [0, 7], [2, 8], [1, 3], [2, 6]],
    enemies: [
      ['cultist', 12, 1], ['imp', 10, 3], ['brute', 11, 5], ['spitter', 12, 7],
      ['wraith', 9, 8], ['acolyte', 13, 4], ['imp', 11, 8], ['cultist', 10, 1],
    ],
  },
  {
    id: 'heart-of-the-mountain',
    kicker: 'MISSION III',
    name: 'Heart of the Mountain',
    objectiveType: 'defeat-boss',
    objective: 'Destroy the Magma Colossus!',
    par: 9,
    intro: 'The thing under the mountain has stood up. The <b>Magma Colossus</b> ' +
      'telegraphs its slam a round in advance — never end a turn in the marked tiles. ' +
      'Burn it, freeze it, flank it. Bring the mountain down.',
    map: [
      '..O....~~...O.',
      '....^^.~~.....',
      '.#.....~~..V..',
      '.....O......#.',
      '..V....::..O..',
      '.......::.....',
      '.O..#......^^.',
      '.....~~.......',
      '..P..~~...O...',
      '....O....#....',
    ],
    heroes: [[1, 2], [1, 4], [0, 6], [2, 7], [1, 8], [2, 3]],
    enemies: [
      ['colossus', 11, 4], ['cultist', 12, 1], ['acolyte', 13, 6],
      ['imp', 10, 7], ['wraith', 12, 8], ['spitter', 10, 1],
    ],
  },
];

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
