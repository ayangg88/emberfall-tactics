// Emberfall Tactics — deterministic game engine.
// Pure state transitions: rendering, input and AI timing live elsewhere.
// Visual/sound side effects are queued on state (floats, fx, sounds) for
// the presentation layer to drain.

import { COLS, ROWS, TERRAIN, TYPES, ABILITIES, MISSIONS, DIFFICULTIES, HERO_ORDER } from './data.js';

// ---------- seeded RNG (mulberry32) ----------
export function makeRng(seed) {
  let a = seed >>> 0 || 1;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const key = (x, y) => x + ',' + y;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

let nextUnitId = 1;

function makeUnit(state, typeId, side, x, y, name) {
  const t = TYPES[typeId];
  const diff = DIFFICULTIES[state.difficulty];
  const hpScale = side === 'hero' ? diff.heroHp : diff.enemyHp;
  const maxHp = Math.round(t.hp * hpScale);
  return {
    id: nextUnitId++, type: typeId, side, name: name || t.heroName || t.name,
    x, y, px: x, py: y, // px/py are render-interpolated positions
    hp: maxHp, maxHp, ap: 2, alive: true,
    cd: t.abilities.map(() => 0),
    status: {}, shield: 0, countered: false, overwatchReady: false,
    facing: side === 'hero' ? 1 : -1,
    bobSeed: state.rng() * Math.PI * 2,
    lunge: null, flash: 0, deathT: 0, shadowBonus: false,
  };
}

export function createState() {
  return {
    screen: 'menu',
    difficulty: 'normal',
    missionIdx: 0,
    seed: 20261214,
    rng: makeRng(20261214),
    grid: [], coverHp: new Map(), units: [],
    round: 1, order: [], turnIdx: 0, activeId: null,
    mode: 'idle', abilityIdx: -1,
    hover: null, cursor: { x: 1, y: 4 },
    log: [], floats: [], fx: [], sounds: [],
    shake: 0, telegraph: null, shrineHold: 0,
    undo: null, over: null, busy: false,
    banner: null, paused: false, help: false,
    stats: { kills: 0, damageDealt: 0, damageTaken: 0, heroesDown: 0, crits: 0 },
    progress: {}, // missionIdx -> best rank letter
    time: 0, dirty: true, hint: '',
    shotMode: false,
  };
}

export function missionOf(state) { return MISSIONS[state.missionIdx]; }
export function unitById(state, id) { return state.units.find((u) => u.id === id) || null; }
export function activeUnit(state) { return unitById(state, state.activeId); }
export function typeOf(unit) { return TYPES[unit.type]; }

export function tileChar(state, x, y) {
  if (!inBounds(x, y)) return '~';
  return state.grid[y][x];
}
export function terrainAt(state, x, y) { return TERRAIN[tileChar(state, x, y)]; }
export function unitAt(state, x, y) {
  return state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}
export function isCoverAlive(state, x, y) {
  return tileChar(state, x, y) === 'O' && (state.coverHp.get(key(x, y)) ?? 0) > 0;
}
export function passable(state, x, y, ignoreUnitId = -1) {
  if (!inBounds(x, y)) return false;
  const ch = tileChar(state, x, y);
  if (ch === '~') return false;
  if (ch === 'O' && isCoverAlive(state, x, y)) return false;
  const occ = unitAt(state, x, y);
  if (occ && occ.id !== ignoreUnitId) return false;
  return true;
}

export function log(state, text, cls = '') {
  state.log.push({ text, cls });
  if (state.log.length > 90) state.log.splice(0, state.log.length - 90);
  state.dirty = true;
}
export function floatText(state, x, y, text, color = '#ffe9bd', big = false) {
  state.floats.push({ x, y, text, color, big, t: 0, dur: big ? 1.5 : 1.15 });
}
export function burst(state, x, y, color, n = 14, speed = 1) {
  state.fx.push({ type: 'burst', x, y, color, n, speed, t: 0 });
}
export function projectile(state, from, to, color, kind = 'arrow') {
  state.fx.push({ type: 'proj', x1: from.x, y1: from.y, x2: to.x, y2: to.y, color, kind, t: 0, dur: 0.32 });
}
export function sound(state, name) { state.sounds.push(name); }

// ---------- mission setup ----------
export function startMission(state, missionIdx, difficulty, seed) {
  const mission = MISSIONS[missionIdx];
  state.missionIdx = missionIdx;
  state.difficulty = difficulty;
  state.seed = seed;
  state.rng = makeRng(seed);
  state.grid = mission.map.map((row) => row.split(''));
  state.coverHp = new Map();
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (state.grid[y][x] === 'O') state.coverHp.set(key(x, y), TERRAIN['O'].hp);
    }
  }
  state.units = [];
  HERO_ORDER.forEach((typeId, i) => {
    const [x, y] = mission.heroes[i];
    state.units.push(makeUnit(state, typeId, 'hero', x, y));
  });
  const counts = {};
  for (const [typeId, x, y] of mission.enemies) {
    counts[typeId] = (counts[typeId] || 0) + 1;
    const base = TYPES[typeId].name;
    const name = TYPES[typeId].boss ? base : base + ' ' + counts[typeId];
    state.units.push(makeUnit(state, typeId, 'enemy', x, y, name));
  }
  state.round = 1;
  state.telegraph = null;
  state.shrineHold = 0;
  state.over = null;
  state.undo = null;
  state.mode = 'idle';
  state.abilityIdx = -1;
  state.log = [];
  state.floats = [];
  state.fx = [];
  state.stats = { kills: 0, damageDealt: 0, damageTaken: 0, heroesDown: 0, crits: 0 };
  state.screen = 'game';
  computeOrder(state);
  state.turnIdx = 0;
  log(state, mission.kicker + ' — ' + mission.name, 'l-sys');
  log(state, 'Objective: ' + mission.objective, 'l-dim');
  beginTurn(state, activeFromOrder(state), true);
  state.dirty = true;
}

export function computeOrder(state) {
  state.order = state.units
    .filter((u) => u.alive)
    .sort((a, b) => {
      const d = typeOf(b).speed - typeOf(a).speed;
      if (d !== 0) return d;
      if (a.side !== b.side) return a.side === 'hero' ? -1 : 1;
      return a.id - b.id;
    })
    .map((u) => u.id);
}
function activeFromOrder(state) {
  return unitById(state, state.order[state.turnIdx]);
}

// ---------- movement ----------
export function moveAllowance(unit) {
  const base = typeOf(unit).move;
  return unit.status.slow ? Math.max(2, Math.floor(base / 2)) : base;
}

// Dijkstra over terrain costs; returns Map key -> {x, y, cost, prev}
export function reachableTiles(state, unit) {
  const allowance = moveAllowance(unit);
  const dist = new Map();
  const startK = key(unit.x, unit.y);
  dist.set(startK, { x: unit.x, y: unit.y, cost: 0, prev: null });
  const queue = [{ x: unit.x, y: unit.y, cost: 0 }];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    if (cur.cost > (dist.get(key(cur.x, cur.y))?.cost ?? Infinity)) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!passable(state, nx, ny, unit.id)) continue;
      const stepCost = terrainAt(state, nx, ny).cost;
      if (!isFinite(stepCost)) continue;
      const total = cur.cost + stepCost;
      if (total > allowance) continue;
      const k = key(nx, ny);
      if (total < (dist.get(k)?.cost ?? Infinity)) {
        dist.set(k, { x: nx, y: ny, cost: total, prev: key(cur.x, cur.y) });
        queue.push({ x: nx, y: ny, cost: total });
      }
    }
  }
  dist.delete(startK);
  return dist;
}

export function pathTo(reach, unit, x, y) {
  const path = [];
  let k = key(x, y);
  let guard = 0;
  while (k && guard++ < 40) {
    const node = reach.get(k);
    if (!node) break;
    path.unshift({ x: node.x, y: node.y });
    k = node.prev;
  }
  return path;
}

// Move a unit (spends 1 AP). Triggers overwatch reactions.
export function moveUnit(state, unit, x, y, { teleport = false } = {}) {
  const from = { x: unit.x, y: unit.y };
  unit.facing = x >= unit.x ? 1 : -1;
  unit.x = x; unit.y = y;
  if (teleport) {
    unit.px = x; unit.py = y;
    burst(state, from.x, from.y, '#c9a7ff', 18, 1.1);
    burst(state, x, y, '#c9a7ff', 18, 1.1);
    sound(state, 'teleport');
  } else {
    sound(state, 'move');
  }
  log(state, unit.name + (teleport ? ' shadowsteps' : ' moves') + ' to ' + coordName(x, y) + '.',
    unit.side === 'hero' ? 'l-hero' : 'l-enemy');
  // Overwatch: opposing watchers fire once.
  for (const watcher of state.units) {
    if (!watcher.alive || watcher.side === unit.side || !watcher.overwatchReady) continue;
    const range = 5;
    if (manhattan(watcher, unit) <= range) {
      watcher.overwatchReady = false;
      delete watcher.status.overwatch;
      log(state, watcher.name + ' fires on overwatch!', 'l-sys');
      resolveAttack(state, watcher, unit, { hitMod: -10, dmgScale: 0.8, label: 'Overwatch' });
      if (!unit.alive) break;
    }
  }
  state.dirty = true;
  return from;
}

export function coordName(x, y) {
  return String.fromCharCode(65 + x) + (y + 1);
}

// ---------- combat maths ----------
export function isFlanking(state, attacker, defender) {
  // Another ally of the attacker stands adjacent to the defender.
  return state.units.some((u) =>
    u.alive && u.id !== attacker.id && u.side === attacker.side &&
    manhattan(u, defender) === 1);
}
export function hasCover(state, defender, attacker) {
  // Defender adjacent to a living obsidian spire (and attacker not adjacent).
  if (manhattan(attacker, defender) === 1) return 'melee';
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (isCoverAlive(state, defender.x + dx, defender.y + dy)) return 'ranged';
  }
  return null;
}

// Full forecast breakdown used by both the UI and the resolver.
export function forecast(state, attacker, defender, opts = {}) {
  const at = typeOf(attacker);
  const dt = typeOf(defender);
  const parts = [];
  let hit = opts.baseHit ?? at.hit;
  parts.push({ label: 'Base accuracy', value: hit, flat: true });
  const add = (label, value) => { if (value) { parts.push({ label, value }); hit += value; } };
  if (attacker.side === 'enemy') add('Difficulty', DIFFICULTIES[state.difficulty].enemyHit);
  if (isFlanking(state, attacker, defender)) add('Flanking', 15);
  const attHigh = terrainAt(state, attacker.x, attacker.y).high;
  const defHigh = terrainAt(state, defender.x, defender.y).high;
  if (attHigh && !defHigh) add('High ground', 10);
  if (defHigh && !attHigh) add('Target on mesa', -10);
  if (terrainAt(state, attacker.x, attacker.y).shrine) add('Shrine blessing', 10);
  if (attacker.status.bless) add('Blessed', 15);
  if (attacker.shadowBonus) add('From the shadows', 20);
  if (defender.status.marked) add('Target marked', 10);
  if (defender.status.freeze) add('Target frozen', 10);
  const cover = opts.ignoreCover ? null : hasCover(state, defender, attacker);
  if (cover === 'ranged') add('Obsidian cover', -25);
  if (cover === 'melee') add('Obsidian cover', -10);
  if (opts.hitMod) add(opts.label || 'Modifier', opts.hitMod);
  hit = clamp(hit, 5, 98);

  let [dMin, dMax] = opts.dmg || at.dmg;
  let bonus = 0;
  if (attHigh && !defHigh) bonus += 2;
  if (terrainAt(state, attacker.x, attacker.y).vent) bonus += 2;
  if (opts.dmgBonus) bonus += opts.dmgBonus;
  const armour = opts.ignoreArmour ? 0 : dt.armour;
  const scale = (opts.dmgScale ?? 1) *
    (attacker.side === 'enemy' ? DIFFICULTIES[state.difficulty].enemyDmg : 1);
  const lo = Math.max(1, Math.round((dMin + bonus) * scale) - armour);
  const hi = Math.max(1, Math.round((dMax + bonus) * scale) - armour);
  const critLo = Math.max(1, Math.round((dMin + bonus) * scale * 1.6) - armour);
  const critHi = Math.max(1, Math.round((dMax + bonus) * scale * 1.6) - armour);
  const effHp = defender.hp + defender.shield;
  return {
    hit, parts, dmgLo: lo, dmgHi: hi, critLo, critHi,
    canKill: hi >= effHp, guaranteedKill: lo >= effHp,
    counter: !opts.noCounter && defender.alive && !defender.countered &&
      manhattan(attacker, defender) <= dt.range,
    cover, flanking: isFlanking(state, attacker, defender),
  };
}

export function applyDamage(state, source, target, rawAmount, opts = {}) {
  if (!target.alive) return 0;
  let amount = Math.max(0, Math.round(rawAmount));
  let absorbed = 0;
  if (target.shield > 0 && !opts.ignoreShield) {
    absorbed = Math.min(target.shield, amount);
    target.shield -= absorbed;
    amount -= absorbed;
    if (absorbed > 0) floatText(state, target.x, target.y - 0.4, '−' + absorbed + ' shield', '#7ec8ff');
    if (target.shield <= 0) delete target.status.shield;
  }
  target.hp -= amount;
  target.flash = 1;
  if (source && source.side === 'hero' && target.side === 'enemy') state.stats.damageDealt += amount + absorbed;
  if (target.side === 'hero') state.stats.damageTaken += amount + absorbed;
  if (target.hp <= 0) {
    target.hp = 0;
    target.alive = false;
    target.deathT = 0.0001;
    target.overwatchReady = false;
    burst(state, target.x, target.y, target.side === 'hero' ? '#37d0c4' : '#ff7a2f', 26, 1.5);
    sound(state, 'death');
    log(state, target.name + ' falls!', target.side === 'hero' ? 'l-enemy' : 'l-hero');
    if (target.side === 'enemy') state.stats.kills++;
    else state.stats.heroesDown++;
    if (typeOf(target).boss) state.shake = Math.max(state.shake, 14);
  }
  state.dirty = true;
  return amount + absorbed;
}

export function healUnit(state, source, target, amount) {
  if (!target.alive) return 0;
  const healed = Math.min(target.maxHp - target.hp, amount);
  target.hp += healed;
  floatText(state, target.x, target.y, '+' + healed, '#8fe06b', healed >= 10);
  burst(state, target.x, target.y, '#8fe06b', 12, 0.7);
  sound(state, 'heal');
  log(state, (source ? source.name : 'The shrine') + ' mends ' + target.name + ' for ' + healed + '.',
    target.side === 'hero' ? 'l-hero' : 'l-enemy');
  state.dirty = true;
  return healed;
}

export function addStatus(state, target, status, turns) {
  if (!target.alive) return;
  target.status[status] = Math.max(target.status[status] || 0, turns);
  if (status === 'overwatch') target.overwatchReady = true;
  state.dirty = true;
}
export function addShield(state, target, amount) {
  if (!target.alive) return;
  target.shield = Math.min(16, target.shield + amount);
  target.status.shield = 99;
  floatText(state, target.x, target.y - 0.4, '+' + amount + ' shield', '#7ec8ff');
  state.dirty = true;
}

// Resolve one attack roll. Returns {hit, crit, damage}.
export function resolveAttack(state, attacker, defender, opts = {}) {
  const at = typeOf(attacker);
  const fc = forecast(state, attacker, defender, opts);
  attacker.facing = defender.x >= attacker.x ? 1 : -1;
  attacker.lunge = { dx: Math.sign(defender.x - attacker.x), dy: Math.sign(defender.y - attacker.y), t: 0 };
  const ranged = manhattan(attacker, defender) > 1;
  if (ranged) {
    projectile(state, attacker, defender, opts.projColor || (attacker.side === 'hero' ? '#ffe9a8' : '#ff9a7a'),
      opts.projKind || (at.weapon === 'bow' ? 'arrow' : 'bolt'));
    sound(state, 'shoot');
  } else {
    sound(state, 'swing');
  }
  const roll = state.rng() * 100;
  const didHit = roll < fc.hit;
  const label = opts.label ? opts.label + ': ' : '';
  if (!didHit) {
    floatText(state, defender.x, defender.y, 'MISS', '#c9b896');
    sound(state, 'miss');
    log(state, label + attacker.name + ' misses ' + defender.name + ' (' + fc.hit + '%).', 'l-dim');
    attacker.shadowBonus = false;
    state.dirty = true;
    return { hit: false, crit: false, damage: 0 };
  }
  const crit = state.rng() < 0.12;
  const [dMin, dMax] = opts.dmg || at.dmg;
  let raw = dMin + state.rng() * (dMax - dMin);
  // Re-derive bonuses the same way forecast does, then apply armour once.
  const attHigh = terrainAt(state, attacker.x, attacker.y).high;
  const defHigh = terrainAt(state, defender.x, defender.y).high;
  if (attHigh && !defHigh) raw += 2;
  if (terrainAt(state, attacker.x, attacker.y).vent) raw += 2;
  if (opts.dmgBonus) raw += opts.dmgBonus;
  raw *= (opts.dmgScale ?? 1) * (attacker.side === 'enemy' ? DIFFICULTIES[state.difficulty].enemyDmg : 1);
  if (crit) raw *= 1.6;
  const armour = opts.ignoreArmour ? 0 : typeOf(defender).armour;
  const damage = Math.max(1, Math.round(raw) - armour);
  if (crit) {
    state.stats.crits++;
    state.shake = Math.max(state.shake, 7);
    sound(state, 'crit');
  } else {
    sound(state, 'hit');
  }
  burst(state, defender.x, defender.y, crit ? '#ffd23d' : '#ffb347', crit ? 22 : 13, crit ? 1.4 : 1);
  floatText(state, defender.x, defender.y, (crit ? 'CRIT ' : '') + '−' + damage,
    crit ? '#ffd23d' : (defender.side === 'hero' ? '#ff8a8a' : '#ffe9bd'), crit);
  log(state, label + attacker.name + (crit ? ' crits ' : ' hits ') + defender.name +
    ' for ' + damage + (fc.flanking ? ' (flanked)' : '') + '.',
    attacker.side === 'hero' ? 'l-hero' : 'l-enemy');
  applyDamage(state, attacker, defender, damage);
  attacker.shadowBonus = false;
  // Counter-attack: defender strikes back once per round at half damage.
  if (!opts.noCounter && defender.alive && !defender.countered &&
      manhattan(attacker, defender) <= typeOf(defender).range) {
    defender.countered = true;
    log(state, defender.name + ' counter-attacks!', 'l-sys');
    resolveAttack(state, defender, attacker, { dmgScale: 0.5, noCounter: true, label: 'Counter' });
  }
  checkEnd(state);
  state.dirty = true;
  return { hit: true, crit, damage };
}

// Attack a destructible obsidian spire.
export function attackCover(state, attacker, x, y) {
  const at = typeOf(attacker);
  attacker.lunge = { dx: Math.sign(x - attacker.x), dy: Math.sign(y - attacker.y), t: 0 };
  if (manhattan(attacker, { x, y }) > 1) projectile(state, attacker, { x, y }, '#d8c8ff', 'bolt');
  const dmg = Math.round((at.dmg[0] + at.dmg[1]) / 2) + 2;
  const hp = (state.coverHp.get(key(x, y)) ?? 0) - dmg;
  state.coverHp.set(key(x, y), Math.max(0, hp));
  burst(state, x, y, '#9a86c8', 16, 1.1);
  floatText(state, x, y, '−' + dmg, '#d8c8ff');
  if (hp <= 0) {
    sound(state, 'shatter');
    state.shake = Math.max(state.shake, 5);
    log(state, attacker.name + ' shatters the obsidian spire!', 'l-sys');
    floatText(state, x, y - 0.5, 'SHATTERED', '#d8c8ff', true);
  } else {
    sound(state, 'hit');
    log(state, attacker.name + ' cracks the obsidian spire (' + hp + ' HP left).', 'l-dim');
  }
  state.dirty = true;
}

// ---------- abilities ----------
export function abilityDef(unit, idx) {
  const id = typeOf(unit).abilities[idx];
  return id ? ABILITIES[id] : null;
}
export function abilityReady(unit, idx) {
  const def = abilityDef(unit, idx);
  return !!def && unit.ap >= def.ap && unit.cd[idx] <= 0;
}

// Tiles/units a targeting ability can legally pick.
export function abilityTargets(state, unit, idx) {
  const def = abilityDef(unit, idx);
  if (!def) return [];
  const out = [];
  if (def.target === 'self' || def.target === 'adjacent-all') return [{ x: unit.x, y: unit.y, self: true }];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (Math.abs(x - unit.x) + Math.abs(y - unit.y) > def.range) continue;
      const occ = unitAt(state, x, y);
      if (def.target === 'enemy' && occ && occ.side !== unit.side) out.push({ x, y, unit: occ });
      else if (def.target === 'ally' && occ && occ.side === unit.side) out.push({ x, y, unit: occ });
      else if (def.target === 'tile') {
        if (def.teleport) {
          if (passable(state, x, y, unit.id) && !(x === unit.x && y === unit.y)) out.push({ x, y });
        } else if (tileChar(state, x, y) !== '~') out.push({ x, y });
      }
    }
  }
  return out;
}

function aoeUnits(state, cx, cy, radius, sideFilter = null) {
  return state.units.filter((u) => u.alive &&
    Math.abs(u.x - cx) <= radius && Math.abs(u.y - cy) <= radius &&
    (!sideFilter || u.side === sideFilter));
}

// Execute an ability. target = {x, y, unit?}. Spends AP, sets cooldown.
export function useAbility(state, unit, idx, target) {
  const def = abilityDef(unit, idx);
  if (!def || !abilityReady(unit, idx)) return false;
  unit.ap -= def.ap;
  unit.cd[idx] = def.cd + 1; // ticks down at own turn start
  const tgt = target.unit || unitAt(state, target.x, target.y);
  log(state, unit.name + ' uses ' + def.name + '!', unit.side === 'hero' ? 'l-hero' : 'l-enemy');
  floatText(state, unit.x, unit.y - 0.6, def.name, '#ffe9a8', false);

  switch (def.id) {
    case 'shieldwall': {
      addShield(state, unit, 8);
      for (const ally of state.units) {
        if (ally.alive && ally.side === unit.side && ally.id !== unit.id && manhattan(ally, unit) === 1) {
          addShield(state, ally, 8);
          burst(state, ally.x, ally.y, '#7ec8ff', 8, 0.6);
        }
      }
      burst(state, unit.x, unit.y, '#7ec8ff', 16, 0.8);
      sound(state, 'shield');
      break;
    }
    case 'cleave':
    case 'bruteCleave':
    case 'bossSmash': {
      const dmg = def.id === 'bossSmash' ? [8, 12] : def.id === 'cleave' ? [6, 9] : [5, 8];
      state.shake = Math.max(state.shake, def.id === 'bossSmash' ? 9 : 5);
      sound(state, 'swing');
      for (const enemy of aoeUnits(state, unit.x, unit.y, 1, unit.side === 'hero' ? 'enemy' : 'hero')) {
        if (manhattan(enemy, unit) === 1) {
          resolveAttack(state, unit, enemy, { dmg, baseHit: 90, noCounter: true, label: def.name });
        }
      }
      break;
    }
    case 'piercing': {
      resolveAttack(state, unit, tgt, {
        dmg: [8, 12], ignoreCover: true, ignoreArmour: true, label: def.name, projColor: '#a8f0e8',
      });
      if (tgt.alive) addStatus(state, tgt, 'marked', 2);
      break;
    }
    case 'overwatch': {
      addStatus(state, unit, 'overwatch', 1);
      floatText(state, unit.x, unit.y - 0.4, 'OVERWATCH', '#37d0c4');
      sound(state, 'select');
      break;
    }
    case 'fireball': {
      projectile(state, unit, target, '#ff7a2f', 'fire');
      burst(state, target.x, target.y, '#ff7a2f', 34, 1.7);
      burst(state, target.x, target.y, '#ffd23d', 18, 1.2);
      state.shake = Math.max(state.shake, 8);
      sound(state, 'fire');
      for (const victim of aoeUnits(state, target.x, target.y, def.aoe)) {
        if (victim.id === unit.id) continue;
        const friendly = victim.side === unit.side;
        const dmg = Math.round(7 + state.rng() * 4);
        floatText(state, victim.x, victim.y, '−' + dmg, '#ffb347', true);
        applyDamage(state, unit, victim, dmg);
        if (victim.alive && !friendly) addStatus(state, victim, 'burn', 2);
      }
      // Fire cracks obsidian too.
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = target.x + dx, y = target.y + dy;
        if (isCoverAlive(state, x, y)) {
          state.coverHp.set(key(x, y), Math.max(0, state.coverHp.get(key(x, y)) - 6));
        }
      }
      break;
    }
    case 'ignite': {
      const res = resolveAttack(state, unit, tgt, { dmg: [4, 6], label: def.name, projColor: '#ff7a2f', projKind: 'fire' });
      if (res.hit && tgt.alive) addStatus(state, tgt, 'burn', 2);
      sound(state, 'fire');
      break;
    }
    case 'freezelance': {
      const res = resolveAttack(state, unit, tgt, { dmg: [5, 8], label: def.name, projColor: '#8fd8ff', projKind: 'frost' });
      if (res.hit && tgt.alive) {
        addStatus(state, tgt, 'freeze', 1);
        floatText(state, tgt.x, tgt.y - 0.5, 'FROZEN', '#8fd8ff', true);
      }
      sound(state, 'freeze');
      break;
    }
    case 'rimefield': {
      burst(state, target.x, target.y, '#8fd8ff', 30, 1.3);
      sound(state, 'freeze');
      for (const victim of aoeUnits(state, target.x, target.y, def.aoe)) {
        if (victim.side === unit.side) {
          delete victim.status.burn;
          continue;
        }
        const dmg = Math.round(3 + state.rng() * 2);
        floatText(state, victim.x, victim.y, '−' + dmg, '#bfe9ff');
        applyDamage(state, unit, victim, dmg);
        if (victim.alive) addStatus(state, victim, 'slow', 2);
      }
      break;
    }
    case 'mend':
    case 'acolyteHeal': {
      const amount = Math.round((def.id === 'mend' ? 10 : 8) + state.rng() * 4);
      delete tgt.status.burn;
      delete tgt.status.poison;
      healUnit(state, unit, tgt, amount);
      break;
    }
    case 'blessing': {
      addStatus(state, tgt, 'bless', 2);
      addShield(state, tgt, 6);
      burst(state, tgt.x, tgt.y, '#ffe9a8', 16, 0.8);
      floatText(state, tgt.x, tgt.y - 0.5, 'BLESSED', '#ffe9a8');
      sound(state, 'shield');
      break;
    }
    case 'backstab': {
      const flank = isFlanking(state, unit, tgt);
      const res = resolveAttack(state, unit, tgt, {
        dmg: flank ? [13, 18] : [9, 13], hitMod: 5, label: flank ? 'Backstab (flanked)' : 'Backstab',
      });
      if (res.hit && tgt.alive) addStatus(state, tgt, 'poison', 3);
      break;
    }
    case 'shadowstep': {
      moveUnit(state, unit, target.x, target.y, { teleport: true });
      unit.shadowBonus = true;
      floatText(state, unit.x, unit.y - 0.5, 'FROM SHADOW', '#c9a7ff');
      break;
    }
    case 'spit': {
      const res = resolveAttack(state, unit, tgt, { dmg: [4, 7], label: def.name, projColor: '#9be15d' });
      if (res.hit && tgt.alive) addStatus(state, tgt, 'poison', 3);
      sound(state, 'poison');
      break;
    }
    case 'culthex': {
      const res = resolveAttack(state, unit, tgt, { dmg: [4, 6], label: def.name, projColor: '#e5484d' });
      if (res.hit && tgt.alive) addStatus(state, tgt, 'slow', 2);
      break;
    }
    case 'wraithChill': {
      const res = resolveAttack(state, unit, tgt, { dmg: [5, 8], label: def.name, projColor: '#8fd8ff', projKind: 'frost' });
      if (res.hit && tgt.alive) addStatus(state, tgt, 'slow', 2);
      sound(state, 'freeze');
      break;
    }
    case 'bossSlam': {
      state.telegraph = { x: target.x, y: target.y, r: 1 };
      floatText(state, target.x, target.y - 0.6, 'SLAM INCOMING', '#ff5a1f', true);
      log(state, 'The Colossus raises both fists — the marked tiles will be crushed next round!', 'l-sys');
      sound(state, 'telegraph');
      state.shake = Math.max(state.shake, 6);
      break;
    }
    default:
      break;
  }
  checkEnd(state);
  state.dirty = true;
  return true;
}

// Detonate the boss telegraph at the start of the boss's next turn.
export function detonateTelegraph(state, boss) {
  if (!state.telegraph) return;
  const { x, y, r } = state.telegraph;
  state.telegraph = null;
  burst(state, x, y, '#ff5a1f', 44, 2);
  burst(state, x, y, '#ffd23d', 24, 1.5);
  state.shake = Math.max(state.shake, 15);
  sound(state, 'slam');
  log(state, 'MAGMA SLAM! The ground erupts.', 'l-sys');
  for (const victim of aoeUnits(state, x, y, r)) {
    if (victim.id === boss.id) continue;
    floatText(state, victim.x, victim.y, '−12', '#ff8a5c', true);
    applyDamage(state, boss, victim, 12);
    if (victim.alive && victim.side === 'hero') addStatus(state, victim, 'burn', 1);
  }
  checkEnd(state);
  state.dirty = true;
}

// ---------- turn flow ----------
export function beginTurn(state, unit, first = false) {
  if (!unit) return;
  state.activeId = unit.id;
  state.mode = 'idle';
  state.abilityIdx = -1;
  state.undo = null;
  unit.ap = 2;
  unit.cd = unit.cd.map((c) => Math.max(0, c - 1));
  // Status ticks.
  if (unit.status.burn) {
    floatText(state, unit.x, unit.y, '−3 burn', '#ff7a2f');
    burst(state, unit.x, unit.y, '#ff7a2f', 10, 0.8);
    log(state, unit.name + ' burns for 3.', 'l-dim');
    applyDamage(state, null, unit, 3, { ignoreShield: true });
  }
  if (unit.alive && unit.status.poison) {
    floatText(state, unit.x, unit.y, '−2 poison', '#9be15d');
    log(state, unit.name + ' suffers 2 poison damage.', 'l-dim');
    applyDamage(state, null, unit, 2, { ignoreShield: true });
  }
  if (unit.alive) {
    const terr = terrainAt(state, unit.x, unit.y);
    if (terr.vent) {
      floatText(state, unit.x, unit.y, '−2 vent', '#ffb347');
      applyDamage(state, null, unit, 2, { ignoreShield: true });
    }
    if (terr.pool) {
      delete unit.status.burn;
      if (unit.hp < unit.maxHp) healUnit(state, null, unit, 3);
    }
    if (unit.status.freeze) {
      unit.ap = Math.max(0, unit.ap - 1);
      floatText(state, unit.x, unit.y - 0.5, 'FROZEN −1 AP', '#8fd8ff');
      log(state, unit.name + ' is frozen and loses an action point.', 'l-dim');
    }
  }
  // Tick down durations at the start of the owner's turn.
  for (const s of Object.keys(unit.status)) {
    if (s === 'shield') continue;
    unit.status[s] -= 1;
    if (unit.status[s] <= 0) {
      delete unit.status[s];
      if (s === 'overwatch') unit.overwatchReady = false;
    }
  }
  if (!first) sound(state, 'turn');
  state.dirty = true;
}

// Advance to the next living unit; returns it (or null when battle over).
export function advanceTurn(state) {
  if (state.over) return null;
  let guard = 0;
  while (guard++ < 80) {
    state.turnIdx++;
    if (state.turnIdx >= state.order.length) {
      endRound(state);
      if (state.over) return null;
      state.round++;
      computeOrder(state);
      state.turnIdx = 0;
      log(state, '— Round ' + state.round + ' —', 'l-sys');
      for (const u of state.units) u.countered = false;
    }
    const unit = activeFromOrder(state);
    if (!unit || !unit.alive) continue;
    beginTurn(state, unit);
    if (!unit.alive) { // died to burn/poison at turn start
      checkEnd(state);
      if (state.over) return null;
      continue;
    }
    return unit;
  }
  return null;
}

function endRound(state) {
  const mission = missionOf(state);
  if (mission.objectiveType === 'hold-shrine') {
    const holder = state.units.find((u) => u.alive && u.side === 'hero' &&
      terrainAt(state, u.x, u.y).shrine);
    if (holder) {
      state.shrineHold++;
      // The shrine's dawn-fire knits the holder's wounds a little.
      if (holder.hp < holder.maxHp) healUnit(state, null, holder, 2);
      log(state, holder.name + ' holds the shrine! Consecration ' + state.shrineHold + '/3.', 'l-sys');
      floatText(state, holder.x, holder.y - 0.7, 'SHRINE ' + state.shrineHold + '/3', '#ffe9a8', true);
      sound(state, 'shield');
      if (state.shrineHold >= 3) finishBattle(state, true, 'The shrine blazes with dawn-fire. The cult breaks and runs.');
    } else if (state.shrineHold > 0) {
      log(state, 'No hero holds the shrine — consecration stalls at ' + state.shrineHold + '/3.', 'l-dim');
    }
  }
  checkEnd(state);
}

export function checkEnd(state) {
  if (state.over || state.screen !== 'game') return;
  const mission = missionOf(state);
  const heroesAlive = state.units.some((u) => u.alive && u.side === 'hero');
  const enemiesAlive = state.units.some((u) => u.alive && u.side === 'enemy');
  const bossAlive = state.units.some((u) => u.alive && typeOf(u).boss);
  if (!heroesAlive) {
    finishBattle(state, false, 'The last hero falls into the ash. The mountain keeps its fire — this time.');
    return;
  }
  if (mission.objectiveType === 'defeat-all' && !enemiesAlive) {
    finishBattle(state, true, 'The shore is yours. Gulls return; the pyres gutter out.');
  } else if (mission.objectiveType === 'defeat-boss' && !bossAlive) {
    finishBattle(state, true, 'The Colossus cracks, sighs, and becomes a hill. The archipelago breathes again.');
  } else if (mission.objectiveType === 'hold-shrine' && !enemiesAlive) {
    finishBattle(state, true, 'No cultist remains to contest the shrine. Dawn-fire takes the flame.');
  }
}

export function rankFor(state) {
  const mission = missionOf(state);
  let score = 100;
  score -= Math.max(0, state.round - mission.par) * 9;
  score -= state.stats.heroesDown * 22;
  score += Math.min(10, state.stats.crits * 2);
  if (state.difficulty === 'brutal') score += 8;
  if (state.difficulty === 'story') score -= 6;
  if (score >= 92) return 'S';
  if (score >= 76) return 'A';
  if (score >= 58) return 'B';
  return 'C';
}

function finishBattle(state, won, text) {
  if (state.over) return;
  const rank = won ? rankFor(state) : null;
  state.over = { won, text, rank };
  state.telegraph = null;
  sound(state, won ? 'victory' : 'defeat');
  log(state, won ? 'Victory! Rank ' + rank + '.' : 'Defeat.', 'l-sys');
  if (won) {
    const prev = state.progress[state.missionIdx];
    const order = { S: 4, A: 3, B: 2, C: 1 };
    if (!prev || order[rank] > order[prev]) state.progress[state.missionIdx] = rank;
  }
  state.dirty = true;
}
