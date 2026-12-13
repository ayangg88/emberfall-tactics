// Emberfall Tactics — enemy AI.
// Written as a generator: each yield is one visible step, so the caller can
// pace enemy turns with delays and let animations breathe.
// Tactics: focus wounded heroes, seek cover and high ground, keep ranged
// units at range, heal allies, telegraph the boss slam on clustered heroes.

import { TYPES, ABILITIES } from './data.js';
import {
  typeOf, terrainAt, manhattan, reachableTiles, moveUnit, resolveAttack,
  useAbility, abilityReady, forecast, detonateTelegraph, isCoverAlive, key,
} from './engine.js';

function heroes(state) { return state.units.filter((u) => u.alive && u.side === 'hero'); }
function allies(state, unit) { return state.units.filter((u) => u.alive && u.side === unit.side); }

// How attractive is this hero as a target? Wounded and fragile first.
function targetScore(state, attacker, hero) {
  let score = 100 - (hero.hp / hero.maxHp) * 70;
  if (hero.hp <= 10) score += 35; // finish them
  if (hero.type === 'cleric') score += 14;
  if (hero.type === 'pyromancer') score += 10;
  if (hero.status.marked) score += 8;
  score -= manhattan(attacker, hero) * 2.2;
  const fc = forecast(state, attacker, hero, { noCounter: true });
  score += fc.hit * 0.25;
  if (fc.canKill) score += 30;
  return score;
}

function bestTarget(state, unit, inRangeOnly = false) {
  const range = typeOf(unit).range;
  const pool = heroes(state).filter((h) => !inRangeOnly || manhattan(unit, h) <= range);
  if (!pool.length) return null;
  return pool.sort((a, b) => targetScore(state, unit, b) - targetScore(state, unit, a))[0];
}

// Score a destination tile for this unit given its intended prey.
function tileScore(state, unit, x, y, prey) {
  const t = typeOf(unit);
  const terr = terrainAt(state, x, y);
  let score = 0;
  const d = Math.abs(x - prey.x) + Math.abs(y - prey.y);
  if (t.range <= 1) {
    score -= d * 14; // melee wants adjacency
    if (d === 1) score += 60;
  } else {
    // Ranged: ideal distance is just inside max range.
    score -= Math.abs(d - t.range) * 11;
    if (d <= t.range) score += 42;
    if (d === 1) score -= 26; // too close, gets countered
  }
  if (terr.high) score += 16;
  if (terr.vent) score += 7;
  if (terr.pool && unit.hp < unit.maxHp * 0.6) score += 12;
  // Cover: adjacent obsidian protects from hero ranged fire.
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (isCoverAlive(state, x + dx, y + dy)) score += 13;
  }
  // Flanking the prey is valuable.
  const allyAdjacent = allies(state, unit).some((a) => a.id !== unit.id && manhattan(a, prey) === 1);
  if (d === 1 && allyAdjacent) score += 18;
  // Avoid standing in the boss telegraph / next to many heroes when fragile.
  if (state.telegraph && Math.abs(x - state.telegraph.x) <= 1 && Math.abs(y - state.telegraph.y) <= 1) {
    score -= 55;
  }
  if (unit.hp < unit.maxHp * 0.35) {
    const adjacentHeroes = heroes(state).filter((h) => Math.abs(h.x - x) + Math.abs(h.y - y) === 1).length;
    score -= adjacentHeroes * 12;
  }
  // Mission II: contest the shrine.
  if (state.missionIdx === 1) {
    // shrine tile is where terrain says so; nudge toward board centre-left
    score -= (Math.abs(x - 6) + Math.abs(y - 4)) * 1.6;
  }
  score += state.rng() * 4; // a little unpredictability
  return score;
}

function bestMove(state, unit, prey) {
  const reach = reachableTiles(state, unit);
  let best = null;
  let bestScore = tileScore(state, unit, unit.x, unit.y, prey);
  for (const node of reach.values()) {
    const s = tileScore(state, unit, node.x, node.y, prey);
    if (s > bestScore + 3) { // only move if clearly better
      bestScore = s;
      best = node;
    }
  }
  return best;
}

function abilityIndex(unit, id) {
  return typeOf(unit).abilities.indexOf(id);
}

// Densest hero cluster centre for the boss slam (3x3 coverage).
function slamTarget(state, boss) {
  let best = null;
  let bestCount = 0;
  for (const hero of heroes(state)) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = hero.x + dx, cy = hero.y + dy;
        if (Math.abs(cx - boss.x) + Math.abs(cy - boss.y) > 5) continue;
        const count = heroes(state).filter((h) =>
          Math.abs(h.x - cx) <= 1 && Math.abs(h.y - cy) <= 1).length;
        if (count > bestCount) { bestCount = count; best = { x: cx, y: cy }; }
      }
    }
  }
  return bestCount >= 1 ? best : null;
}

// One enemy activation. Yields after each action for pacing.
export function* enemyTurn(state, unit) {
  const t = typeOf(unit);

  // Boss: yesterday's telegraph goes off before anything else.
  if (t.boss && state.telegraph) {
    detonateTelegraph(state, unit);
    yield 'slam';
    if (state.over || !unit.alive) return;
  }

  let guard = 0;
  while (unit.alive && unit.ap > 0 && !state.over && guard++ < 4) {
    const prey = bestTarget(state, unit);
    if (!prey) return;

    // Acolyte: patch up the most wounded ally (boss first) before fighting.
    if (unit.type === 'acolyte') {
      const healIdx = abilityIndex(unit, 'acolyteHeal');
      const wounded = allies(state, unit)
        .filter((a) => a.hp < a.maxHp * 0.75 && manhattan(unit, a) <= 4)
        .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))[0];
      if (wounded && abilityReady(unit, healIdx)) {
        useAbility(state, unit, healIdx, { x: wounded.x, y: wounded.y, unit: wounded });
        yield 'heal';
        continue;
      }
    }

    // Boss behaviour: telegraph a slam when heroes cluster, smash if adjacent.
    if (t.boss) {
      const slamIdx = abilityIndex(unit, 'bossSlam');
      const smashIdx = abilityIndex(unit, 'bossSmash');
      const adjacentHeroes = heroes(state).filter((h) => manhattan(unit, h) === 1);
      if (adjacentHeroes.length >= 2 && abilityReady(unit, smashIdx)) {
        useAbility(state, unit, smashIdx, { x: unit.x, y: unit.y });
        yield 'smash';
        continue;
      }
      const slam = slamTarget(state, unit);
      if (slam && abilityReady(unit, slamIdx) && !state.telegraph) {
        useAbility(state, unit, slamIdx, slam);
        yield 'telegraph';
        continue;
      }
      if (adjacentHeroes.length === 1 && unit.ap > 0) {
        unit.ap--;
        resolveAttack(state, unit, adjacentHeroes[0], {});
        yield 'attack';
        continue;
      }
    }

    // Area / debuff abilities when they promise value.
    const cleaveIdx = t.abilities.findIndex((id) => ABILITIES[id].target === 'adjacent-all');
    if (cleaveIdx >= 0 && abilityReady(unit, cleaveIdx)) {
      const adjacent = heroes(state).filter((h) => manhattan(unit, h) === 1);
      if (adjacent.length >= 2 || (adjacent.length === 1 && unit.ap === 1)) {
        useAbility(state, unit, cleaveIdx, { x: unit.x, y: unit.y });
        yield 'cleave';
        continue;
      }
    }
    const debuffId = { cultist: 'culthex', spitter: 'spit', wraith: 'wraithChill' }[unit.type];
    if (debuffId) {
      const idx = abilityIndex(unit, debuffId);
      const def = ABILITIES[debuffId];
      const inRange = heroes(state).filter((h) => manhattan(unit, h) <= def.range);
      const fresh = inRange.find((h) =>
        (debuffId === 'spit' && !h.status.poison) ||
        (debuffId !== 'spit' && !h.status.slow));
      if (fresh && abilityReady(unit, idx) && state.rng() < 0.75) {
        useAbility(state, unit, idx, { x: fresh.x, y: fresh.y, unit: fresh });
        yield 'ability';
        continue;
      }
    }

    // Plain attack if prey is in range and the shot is decent.
    if (manhattan(unit, prey) <= t.range) {
      const fc = forecast(state, unit, prey, {});
      if (fc.hit >= 45 || unit.ap === 1) {
        unit.ap--;
        resolveAttack(state, unit, prey, {});
        yield 'attack';
        continue;
      }
    }

    // Otherwise reposition toward the best tile, then loop to act again.
    if (unit.ap > 0) {
      const dest = bestMove(state, unit, prey);
      if (dest) {
        unit.ap--;
        moveUnit(state, unit, dest.x, dest.y);
        yield 'move';
        continue;
      }
    }
    // Nothing useful: attack whoever is in range, else wait.
    const anyInRange = bestTarget(state, unit, true);
    if (anyInRange && unit.ap > 0) {
      unit.ap--;
      resolveAttack(state, unit, anyInRange, {});
      yield 'attack';
      continue;
    }
    break;
  }
  unit.ap = 0;
}
