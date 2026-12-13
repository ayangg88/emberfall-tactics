// Emberfall Tactics — presentation glue: input, screens, turn pacing,
// DOM panels and screenshot staging. Rules live in engine.js, art in
// render.js, enemy brains in ai.js, sound in audio.js.

import { COLS, ROWS, TILE, TERRAIN, TYPES, ABILITIES, MISSIONS, DIFFICULTIES, STATUS_INFO } from './data.js';
import {
  createState, startMission, activeUnit, unitById, typeOf, tileChar, terrainAt,
  unitAt, isCoverAlive, reachableTiles, pathTo, moveUnit, forecast, resolveAttack,
  attackCover, abilityDef, abilityReady, abilityTargets, useAbility,
  advanceTurn, manhattan, key, log, floatText, addStatus, addShield,
} from './engine.js';
import { enemyTurn } from './ai.js';
import { drawBoard, drawPortrait, drawMissionThumb, drainFx } from './render.js';
import { unlockAudio, playSound, setMuted, isMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');
const portraitCtx = $('portrait').getContext('2d');

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const seedParam = parseInt(params.get('seed') || '20261214', 10);

const state = createState();
state.shotMode = !!shot;
let inspectId = null;
let hoverTile = null;
let showCursor = false;
let audioUnlocked = false;
let turnToken = 0;
let resultShown = false;
let bannerOpen = false;
let lastPortraitId = -1;

// Campaign progress persists between visits (best rank per mission).
try {
  const saved = JSON.parse(localStorage.getItem('emberfall-progress') || '{}');
  if (saved && typeof saved === 'object') state.progress = saved;
} catch { /* private mode etc. — progress just won't persist */ }
function saveProgress() {
  try { localStorage.setItem('emberfall-progress', JSON.stringify(state.progress)); } catch { /* ignore */ }
}

// ---------- stage scaling ----------
function fitStage() {
  const scale = Math.min(window.innerWidth / 1280, window.innerHeight / 800);
  $('stage').style.transform = `scale(${scale})`;
}
window.addEventListener('resize', fitStage);
fitStage();

// ---------- helpers ----------
function heroTurn() {
  const u = activeUnit(state);
  return state.screen === 'game' && u && u.side === 'hero' && u.alive &&
    !state.over && !state.busy && !bannerOpen && !state.paused && !state.help;
}
function displayUnit() {
  const hovered = hoverTile ? unitAt(state, hoverTile.x, hoverTile.y) : null;
  return hovered || unitById(state, inspectId) || activeUnit(state) || state.units[0];
}
function enemiesAlive() { return state.units.filter((u) => u.alive && u.side === 'enemy'); }
function bossUnit() { return state.units.find((u) => TYPES[u.type].boss); }

function currentView() {
  const view = { reach: null, abilityTiles: null, aoePreview: null, path: null,
    targetIds: new Set(), hoverUnitId: null, showCursor };
  const active = activeUnit(state);
  if (hoverTile) {
    const hu = unitAt(state, hoverTile.x, hoverTile.y);
    if (hu) view.hoverUnitId = hu.id;
  }
  if (!heroTurn() || !active) return view;
  if (state.mode === 'ability' && state.abilityIdx >= 0) {
    const def = abilityDef(active, state.abilityIdx);
    const targets = abilityTargets(state, active, state.abilityIdx);
    view.abilityTiles = targets;
    view.abilityColor = def && def.target === 'ally'
      ? 'rgba(143,224,107,0.13)' : 'rgba(255,154,61,0.11)';
    for (const t of targets) if (t.unit) view.targetIds.add(t.unit.id);
    if (def && def.aoe && hoverTile &&
        targets.some((t) => t.x === hoverTile.x && t.y === hoverTile.y)) {
      view.aoePreview = { x: hoverTile.x, y: hoverTile.y, r: def.aoe };
    }
  } else {
    if (active.ap > 0) view.reach = reachableTiles(state, active);
    if (active.ap > 0) {
      for (const e of enemiesAlive()) {
        if (manhattan(active, e) <= typeOf(active).range) view.targetIds.add(e.id);
      }
    }
    if (view.reach && hoverTile && view.reach.has(key(hoverTile.x, hoverTile.y))) {
      view.path = pathTo(view.reach, active, hoverTile.x, hoverTile.y);
    }
  }
  return view;
}

// ---------- mission lifecycle ----------
function beginMission(idx) {
  turnToken++;
  resultShown = false;
  inspectId = null;
  hoverTile = null;
  startMission(state, idx, state.difficulty, seedParam + idx * 7919);
  $('menu').classList.add('hidden');
  $('result').classList.add('hidden');
  $('pause').classList.add('hidden');
  state.paused = false;
  // Intro banner.
  const mission = MISSIONS[idx];
  $('banner-kicker').textContent = mission.kicker + ' · ' + DIFFICULTIES[state.difficulty].label.toUpperCase();
  $('banner-title').textContent = mission.name;
  $('banner-text').innerHTML = mission.intro;
  $('banner').classList.remove('hidden');
  bannerOpen = true;
  showTurnBanner(mission.name);
  state.dirty = true;
}

function closeBanner() {
  $('banner').classList.add('hidden');
  bannerOpen = false;
  maybeRunEnemy();
  state.dirty = true;
}

function toMenu() {
  turnToken++;
  state.screen = 'menu';
  state.busy = false;
  bannerOpen = false;
  $('banner').classList.add('hidden');
  $('result').classList.add('hidden');
  $('pause').classList.add('hidden');
  state.paused = false;
  buildMenu();
  $('menu').classList.remove('hidden');
  state.dirty = true;
}

function showTurnBanner(text) {
  const el = $('turn-banner');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(showTurnBanner.timer);
  showTurnBanner.timer = setTimeout(() => el.classList.remove('show'), 2100);
}

// ---------- turn flow ----------
function endCurrentTurn() {
  if (state.over) { maybeShowResult(); return; }
  const next = advanceTurn(state);
  state.undo = null;
  inspectId = null;
  if (!next) { maybeShowResult(); state.dirty = true; return; }
  if (next.side === 'hero') {
    showTurnBanner(next.name + ' — your move');
    inspectId = next.id;
  } else {
    showTurnBanner(next.name + ' acts…');
  }
  state.dirty = true;
  maybeRunEnemy();
}

function maybeRunEnemy() {
  const active = activeUnit(state);
  if (!active || active.side !== 'enemy' || state.over || bannerOpen ||
      state.screen !== 'game' || state.shotMode) return;
  const token = ++turnToken;
  state.busy = true;
  state.dirty = true;
  const gen = enemyTurn(state, active);
  const step = () => {
    if (token !== turnToken) return; // mission restarted / left
    let result;
    try {
      result = gen.next();
    } catch (err) {
      console.error('AI error', err);
      result = { done: true };
    }
    state.dirty = true;
    if (state.over) {
      state.busy = false;
      maybeShowResult();
      return;
    }
    if (result.done) {
      state.busy = false;
      setTimeout(() => { if (token === turnToken) endCurrentTurn(); }, 420);
    } else {
      setTimeout(step, 560);
    }
  };
  setTimeout(step, 520);
}

function maybeShowResult() {
  if (!state.over || resultShown) return;
  resultShown = true;
  saveProgress();
  const { won, text, rank } = state.over;
  const mission = MISSIONS[state.missionIdx];
  $('result-kicker').textContent = mission.kicker + ' · ' + mission.name.toUpperCase() +
    ' · ' + DIFFICULTIES[state.difficulty].label.toUpperCase();
  $('result-rank').textContent = won ? rank : '✕';
  $('result-rank').style.color = won ? '' : '#e5484d';
  $('result-title').textContent = won ? 'Victory' : 'Defeat';
  $('result-text').textContent = text;
  const heroesStanding = state.units.filter((u) => u.alive && u.side === 'hero').length;
  $('result-stats').innerHTML =
    `<span>Rounds <b>${state.round} / par ${mission.par}</b></span>` +
    `<span>Enemies defeated <b>${state.stats.kills}</b></span>` +
    `<span>Damage dealt <b>${state.stats.damageDealt}</b></span>` +
    `<span>Damage taken <b>${state.stats.damageTaken}</b></span>` +
    `<span>Critical hits <b>${state.stats.crits}</b></span>` +
    `<span>Heroes standing <b>${heroesStanding} / 6</b></span>`;
  $('result-next').textContent = !won ? 'Try again'
    : state.missionIdx >= MISSIONS.length - 1 ? 'Finish campaign' : 'Next mission';
  setTimeout(() => $('result').classList.remove('hidden'), state.shotMode ? 0 : 650);
  state.dirty = true;
}

function afterPlayerAction() {
  state.dirty = true;
  if (state.over) maybeShowResult();
}

// ---------- player actions ----------
function playerMove(x, y) {
  const active = activeUnit(state);
  const reach = reachableTiles(state, active);
  if (!reach.has(key(x, y)) || active.ap < 1) return false;
  state.undo = { x: active.x, y: active.y, ap: active.ap };
  active.ap -= 1;
  moveUnit(state, active, x, y);
  inspectId = active.id;
  afterPlayerAction();
  return true;
}

function playerAttack(target) {
  const active = activeUnit(state);
  if (active.ap < 1) return false;
  active.ap -= 1;
  state.undo = null;
  resolveAttack(state, active, target, {});
  afterPlayerAction();
  return true;
}

function playerAttackCover(x, y) {
  const active = activeUnit(state);
  if (active.ap < 1) return false;
  active.ap -= 1;
  state.undo = null;
  attackCover(state, active, x, y);
  afterPlayerAction();
  return true;
}

function armAbility(idx) {
  const active = activeUnit(state);
  if (!heroTurn() || !abilityReady(active, idx)) {
    playSound('error');
    return;
  }
  const def = abilityDef(active, idx);
  if (def.target === 'self' || def.target === 'adjacent-all') {
    state.undo = null;
    useAbility(state, active, idx, { x: active.x, y: active.y, unit: active });
    state.mode = 'idle';
    state.abilityIdx = -1;
    afterPlayerAction();
    return;
  }
  if (state.mode === 'ability' && state.abilityIdx === idx) {
    state.mode = 'idle';
    state.abilityIdx = -1;
  } else {
    state.mode = 'ability';
    state.abilityIdx = idx;
    playSound('select');
  }
  state.dirty = true;
}

function clickTile(x, y) {
  if (!heroTurn()) return;
  const active = activeUnit(state);
  state.cursor = { x, y };
  const clicked = unitAt(state, x, y);

  if (state.mode === 'ability' && state.abilityIdx >= 0) {
    const targets = abilityTargets(state, active, state.abilityIdx);
    const target = targets.find((t) => t.x === x && t.y === y);
    if (target) {
      state.undo = null;
      useAbility(state, active, state.abilityIdx, target);
      state.mode = 'idle';
      state.abilityIdx = -1;
      afterPlayerAction();
    } else {
      state.mode = 'idle';
      state.abilityIdx = -1;
      playSound('error');
      state.dirty = true;
    }
    return;
  }

  if (clicked && clicked.side === 'enemy') {
    if (manhattan(active, clicked) <= typeOf(active).range && active.ap >= 1) {
      playerAttack(clicked);
    } else {
      inspectId = clicked.id;
      playSound('error');
      state.dirty = true;
    }
    return;
  }
  if (clicked && clicked.side === 'hero') {
    inspectId = clicked.id;
    playSound('select');
    state.dirty = true;
    return;
  }
  if (isCoverAlive(state, x, y)) {
    if (manhattan(active, { x, y }) <= typeOf(active).range && active.ap >= 1) {
      playerAttackCover(x, y);
    } else {
      playSound('error');
    }
    state.dirty = true;
    return;
  }
  if (!playerMove(x, y)) {
    playSound('error');
    state.dirty = true;
  }
}

function undoMove() {
  const active = activeUnit(state);
  if (!heroTurn() || !state.undo) return;
  active.x = state.undo.x;
  active.y = state.undo.y;
  active.ap = state.undo.ap;
  state.undo = null;
  log(state, active.name + ' steps back, reconsidering.', 'l-dim');
  playSound('select');
  state.dirty = true;
}

// ---------- DOM panels ----------
function buildMenu() {
  const wrap = $('mission-cards');
  wrap.innerHTML = '';
  MISSIONS.forEach((mission, i) => {
    const card = document.createElement('button');
    card.className = 'mcard';
    const rank = state.progress[i];
    card.innerHTML =
      `<canvas width="312" height="118"></canvas>
       <div class="m-body">
         <div class="m-kicker">${mission.kicker}</div>
         <div class="m-name">${mission.name}</div>
         <div class="m-desc">${mission.objective}</div>
         <div class="m-meta">
           <span>Par <b>${mission.par} rounds</b></span>
           <span>${mission.enemies.length} enemies</span>
           <span class="m-rank">${rank ? 'Best: ' + rank : ''}</span>
         </div>
       </div>`;
    card.addEventListener('click', () => { unlock(); playSound('click'); beginMission(i); });
    wrap.appendChild(card);
    drawMissionThumb(card.querySelector('canvas').getContext('2d'), i);
  });
  const cleared = Object.keys(state.progress).length;
  $('campaign-progress').textContent = cleared === 0
    ? 'Six heroes await your orders, Commander.'
    : `Campaign progress: ${cleared} / ${MISSIONS.length} missions cleared` +
      (cleared === MISSIONS.length ? ' — the archipelago is free!' : '.');
  document.querySelectorAll('.diff-btn').forEach((btn) => {
    btn.classList.toggle('selected', btn.dataset.diff === state.difficulty);
  });
}

function updateHeader() {
  const mission = MISSIONS[state.missionIdx];
  $('mission-name').textContent = state.screen === 'menu'
    ? 'Campaign' : mission.kicker + ' — ' + mission.name;
  let objective = mission.objective;
  if (state.screen === 'game') {
    if (mission.objectiveType === 'hold-shrine') {
      objective += ` <b>Shrine ${state.shrineHold}/3</b>`;
    } else if (mission.objectiveType === 'defeat-boss') {
      const boss = bossUnit();
      if (boss) objective += ` <b>${Math.max(0, boss.hp)}/${boss.maxHp} HP</b> · dodge the telegraphed slam!`;
    } else {
      objective += ` <b>${enemiesAlive().length} enemies left</b>`;
    }
  } else {
    objective = 'Choose a mission to begin.';
  }
  $('objective-line').innerHTML = objective;
  $('round-value').textContent = state.screen === 'game' ? state.round : '–';
  $('par-label').textContent = 'par ' + mission.par;
}

function updateRibbon() {
  const ribbon = $('ribbon');
  ribbon.innerHTML = '';
  state.order.forEach((id, i) => {
    const u = unitById(state, id);
    if (!u) return;
    const t = typeOf(u);
    const chip = document.createElement('div');
    chip.className = 'chip ' + u.side +
      (state.activeId === id && !state.over ? ' active' : '') +
      (!u.alive ? ' dead' : i < state.turnIdx ? ' done' : '');
    chip.title = `${u.name} — ${t.name}, speed ${t.speed}`;
    const shortNames = { imp: 'Imp', cultist: 'Cultist', spitter: 'Spitter', brute: 'Brute',
      wraith: 'Wraith', acolyte: 'Acolyte', colossus: 'Boss' };
    const shortName = u.side === 'hero' ? u.name : (shortNames[u.type] || u.name.split(' ')[0]);
    chip.innerHTML =
      `<div class="face" style="background:${t.cloak}">${t.glyph}</div>
       <div class="chip-meta">
         <div class="chip-name">${shortName}</div>
         <div class="chip-hp"><i style="width:${Math.max(0, (u.hp / u.maxHp) * 100)}%"></i></div>
       </div>
       ${state.activeId === id && u.alive ? `<div class="chip-ap">${'●'.repeat(u.ap)}</div>` : ''}`;
    ribbon.appendChild(chip);
  });
}

function updateUnitCard() {
  const u = displayUnit();
  if (!u) return;
  const t = typeOf(u);
  $('unit-name').textContent = u.name + (u.alive ? '' : ' †');
  $('unit-class').textContent = t.name + (u.side === 'hero' ? ' · Hero' : ' · Enemy') +
    (state.activeId === u.id && !state.over ? ' · Acting' : '');
  const frac = Math.max(0, u.hp / u.maxHp);
  const fill = $('hp-fill');
  fill.style.width = (frac * 100) + '%';
  fill.classList.toggle('low', frac <= 0.32 && u.side === 'hero');
  fill.classList.toggle('enemy', u.side === 'enemy');
  $('shield-fill').style.width = Math.min(100, (u.shield / u.maxHp) * 100) + '%';
  $('hp-text').textContent = `${u.hp}/${u.maxHp}` + (u.shield ? ` +${u.shield}` : '');
  $('unit-stats').innerHTML =
    `Move <b>${t.move}</b> · Range <b>${t.range}</b> · Damage <b>${t.dmg[0]}–${t.dmg[1]}</b><br>` +
    `Accuracy <b>${t.hit}%</b> · Speed <b>${t.speed}</b> · Armour <b>${t.armour}</b>`;
  const pills = Object.keys(u.status)
    .filter((s) => STATUS_INFO[s])
    .map((s) => {
      const info = STATUS_INFO[s];
      const left = s === 'shield' ? u.shield : u.status[s];
      return `<span class="status-pill" style="border-color:${info.color};color:${info.color}" title="${info.desc}">${info.label} ${left}</span>`;
    }).join('');
  $('unit-status').innerHTML = pills || '<span class="status-pill" style="opacity:.55">No status effects</span>';
  const pips = $('ap-pips').children;
  for (let i = 0; i < 2; i++) pips[i].className = i < u.ap && u.alive ? 'on' : '';
  if (u.id !== lastPortraitId) lastPortraitId = u.id;
}

function updateForecast() {
  const box = $('forecast');
  const active = activeUnit(state);
  const hovered = hoverTile ? unitAt(state, hoverTile.x, hoverTile.y) : null;
  let html = null;
  let title = 'Damage forecast';

  if (heroTurn() && state.mode === 'ability' && state.abilityIdx >= 0 && hoverTile) {
    const def = abilityDef(active, state.abilityIdx);
    if (def && def.aoe) {
      const victims = state.units.filter((u) => u.alive &&
        Math.abs(u.x - hoverTile.x) <= def.aoe && Math.abs(u.y - hoverTile.y) <= def.aoe);
      title = def.name + ' — area preview';
      html = victims.length
        ? victims.map((v) => `<div class="row"><span>${v.name}</span><span class="${v.side === 'hero' ? 'neg' : 'pos'}">${v.hp} HP${v.side === 'hero' ? ' · ALLY!' : ''}</span></div>`).join('') +
          `<div>${def.desc}</div>`
        : `<div>No units in the blast area.</div><div>${def.desc}</div>`;
    }
  }
  if (!html && heroTurn() && hovered && hovered.side === 'enemy') {
    const fc = forecast(state, active, hovered, {});
    const inRange = manhattan(active, hovered) <= typeOf(active).range;
    title = `${active.name} → ${hovered.name}`;
    const rows = fc.parts.map((p) =>
      `<div class="row"><span>${p.label}</span><span class="${p.flat ? '' : p.value > 0 ? 'pos' : 'neg'}">${p.flat ? p.value + '%' : (p.value > 0 ? '+' : '') + p.value + '%'}</span></div>`).join('');
    html = rows +
      `<div class="row big"><span>Hit chance</span><span>${fc.hit}%</span></div>` +
      `<div class="row"><span>Damage</span><span>${fc.dmgLo}–${fc.dmgHi} <span class="warn">(crit ${fc.critLo}–${fc.critHi})</span></span></div>` +
      (fc.canKill ? `<div class="kill">${fc.guaranteedKill ? '☠ GUARANTEED KILL' : '☠ KILL POSSIBLE'}</div>` : '') +
      (fc.counter ? `<div class="warn">⚠ ${hovered.name} will counter-attack.</div>` : '') +
      (!inRange ? `<div class="warn">Out of range (${manhattan(active, hovered)} &gt; ${typeOf(active).range}) — move closer.</div>` : '') +
      (active.ap < 1 ? `<div class="warn">No action points left.</div>` : '');
  }
  if (html) {
    $('forecast-title').textContent = title;
    $('forecast-body').innerHTML = html;
    box.classList.remove('hidden');
  } else {
    box.classList.add('hidden');
  }
}

function updateActions() {
  const active = activeUnit(state);
  const row = $('ability-row');
  row.innerHTML = '';
  const mine = heroTurn();
  $('actions-hint').textContent = !active ? ''
    : state.over ? '— battle over'
    : active.side === 'enemy' ? '— enemy acting…'
    : mine ? `— ${active.name}, ${active.ap} AP` : '';
  if (active && active.side === 'hero') {
    // Basic attack reminder button (attacking itself is click-the-enemy).
    const atk = document.createElement('button');
    atk.className = 'abtn';
    const t = typeOf(active);
    atk.innerHTML = `<span class="ab-name">⚔ Attack</span><span class="ab-meta">1 AP · range ${t.range}</span>
      <span class="ab-desc">Click a red-ringed enemy. ${t.dmg[0]}–${t.dmg[1]} dmg, ${t.hit}% accuracy.</span>`;
    atk.disabled = !mine || active.ap < 1;
    atk.addEventListener('click', () => { playSound('select'); updateHint('Click a highlighted enemy to attack — hover first for the forecast.'); });
    row.appendChild(atk);
    t.abilities.forEach((abilityId, idx) => {
      const def = ABILITIES[abilityId];
      const btn = document.createElement('button');
      btn.className = 'abtn' + (state.mode === 'ability' && state.abilityIdx === idx ? ' armed' : '');
      const cd = active.cd[idx];
      btn.innerHTML = `<span class="ab-name">${def.icon} ${def.name}</span>
        <span class="ab-meta">${def.ap} AP${def.range ? ' · rng ' + def.range : ''}${cd > 0 ? ' · CD ' + cd : ''} · key ${idx + 1}</span>
        <span class="ab-desc">${def.desc}</span>`;
      btn.disabled = !mine || !abilityReady(active, idx);
      btn.addEventListener('click', () => { unlock(); armAbility(idx); });
      row.appendChild(btn);
    });
  } else if (active) {
    const t = typeOf(active);
    const names = t.abilities.map((id) => ABILITIES[id].name).join(', ') || 'no special abilities';
    row.innerHTML = `<div style="font-size:12px;color:var(--ink-dim);line-height:1.5">${active.name} (${t.name}) — ${t.blurb}<br>Abilities: ${names}.</div>`;
  }
  $('btn-undo').disabled = !mine || !state.undo;
  $('btn-wait').disabled = !mine;
  $('btn-end').disabled = !mine;
}

function updateTerrain() {
  const body = $('terrain-body');
  if (!hoverTile || state.screen !== 'game') {
    body.textContent = 'Hover a tile to inspect the ground.';
    return;
  }
  const { x, y } = hoverTile;
  const terr = terrainAt(state, x, y);
  let extra = '';
  if (isCoverAlive(state, x, y)) extra = ` (${state.coverHp.get(key(x, y))} HP — click in range to shatter)`;
  const occ = unitAt(state, x, y);
  body.innerHTML = `<b>${terr.name}</b>${extra} — ${terr.blurb}` +
    (occ ? `<br>Occupied by <b>${occ.name}</b> (${occ.hp}/${occ.maxHp} HP).` : '');
}

function updateLog() {
  const el = $('log');
  el.innerHTML = state.log.slice(-40)
    .map((entry) => `<div class="${entry.cls}">${entry.text}</div>`).join('');
  el.scrollTop = el.scrollHeight;
}

function updateHint(override) {
  const el = $('hint-text');
  if (override) { el.textContent = override; return; }
  const active = activeUnit(state);
  if (state.screen === 'menu') el.textContent = 'Choose a mission, Commander. The ash is waiting.';
  else if (state.over) el.textContent = state.over.won ? 'Victory! Review the spoils.' : 'Defeat… but the heroes will rise again.';
  else if (bannerOpen) el.textContent = 'Read the briefing, then begin the battle.';
  else if (state.mode === 'ability' && active) {
    const def = abilityDef(active, state.abilityIdx);
    el.textContent = `${def.name}: click a highlighted ${def.target === 'ally' ? 'ally' : def.target === 'tile' ? 'tile' : 'enemy'} — Esc to cancel.`;
  } else if (heroTurn() && active) {
    if (state.telegraph) el.textContent = '⚠ The Colossus slam is telegraphed — move heroes out of the red tiles!';
    else if (active.ap === 0) el.textContent = `${active.name} is spent. Press Space to end the turn.`;
    else if (state.undo) el.textContent = 'Moved. Attack, use an ability, or press U to undo the move.';
    else el.textContent = `${active.name}'s turn — teal tiles to move, red-ringed enemies to attack, 1–2 for abilities.`;
  } else if (active) el.textContent = `${active.name} is acting… watch the initiative ribbon.`;
}

function refreshPanels() {
  updateHeader();
  updateRibbon();
  updateUnitCard();
  updateForecast();
  updateActions();
  updateTerrain();
  updateLog();
  updateHint();
}

// ---------- input ----------
function unlock() {
  if (!audioUnlocked) {
    audioUnlocked = true;
    unlockAudio();
  }
}
document.addEventListener('pointerdown', unlock);

function tileFromEvent(event) {
  const rect = canvas.getBoundingClientRect();
  const x = Math.floor(((event.clientX - rect.left) / rect.width) * COLS);
  const y = Math.floor(((event.clientY - rect.top) / rect.height) * ROWS);
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
  return { x, y };
}

canvas.addEventListener('mousemove', (event) => {
  const tile = tileFromEvent(event);
  if (tile && (!hoverTile || tile.x !== hoverTile.x || tile.y !== hoverTile.y)) {
    hoverTile = tile;
    state.cursor = { ...tile };
    state.dirty = true;
  }
});
canvas.addEventListener('mouseleave', () => { hoverTile = null; state.dirty = true; });
canvas.addEventListener('click', (event) => {
  unlock();
  const tile = tileFromEvent(event);
  if (tile) clickTile(tile.x, tile.y);
});

$('banner-btn').addEventListener('click', () => { unlock(); playSound('click'); closeBanner(); });
$('btn-undo').addEventListener('click', undoMove);
$('btn-wait').addEventListener('click', () => {
  if (!heroTurn()) return;
  const active = activeUnit(state);
  log(state, active.name + ' waits, watching the ash drift.', 'l-dim');
  active.ap = 0;
  endCurrentTurn();
});
$('btn-end').addEventListener('click', () => { if (heroTurn()) endCurrentTurn(); });
$('btn-help').addEventListener('click', () => toggleHelp(true));
$('menu-help').addEventListener('click', () => toggleHelp(true));
$('help-close').addEventListener('click', () => toggleHelp(false));
$('btn-mute').addEventListener('click', toggleMute);
$('btn-pause').addEventListener('click', () => togglePause(true));
$('pause-resume').addEventListener('click', () => togglePause(false));
$('pause-restart').addEventListener('click', () => { togglePause(false); beginMission(state.missionIdx); });
$('pause-menu').addEventListener('click', toMenu);
$('btn-restart').addEventListener('click', () => { if (state.screen === 'game') beginMission(state.missionIdx); });
$('btn-menu').addEventListener('click', toMenu);
$('result-next').addEventListener('click', () => {
  if (!state.over || !state.over.won) beginMission(state.missionIdx);
  else if (state.missionIdx >= MISSIONS.length - 1) toMenu();
  else beginMission(state.missionIdx + 1);
});
$('result-retry').addEventListener('click', () => beginMission(state.missionIdx));
$('result-menu').addEventListener('click', toMenu);
document.querySelectorAll('.diff-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.difficulty = btn.dataset.diff;
    playSound('click');
    buildMenu();
  });
});

function toggleHelp(open) {
  state.help = open;
  $('help').classList.toggle('hidden', !open);
  state.dirty = true;
}
function togglePause(open) {
  if (state.screen !== 'game') return;
  state.paused = open;
  $('pause').classList.toggle('hidden', !open);
  state.dirty = true;
}
function toggleMute() {
  unlock();
  const nowMuted = setMuted(!isMuted());
  $('btn-mute').textContent = nowMuted ? 'Sound Off' : 'Sound On';
  if (!nowMuted) playSound('click');
}

document.addEventListener('keydown', (event) => {
  const k = event.key.toLowerCase();
  if (k === 'tab') {
    event.preventDefault();
    const heroes = state.units.filter((u) => u.alive && u.side === 'hero');
    if (!heroes.length) return;
    const idx = heroes.findIndex((u) => u.id === inspectId);
    const next = heroes[(idx + 1) % heroes.length];
    inspectId = next.id;
    state.cursor = { x: next.x, y: next.y };
    hoverTile = { x: next.x, y: next.y };
    showCursor = true;
    playSound('select');
    state.dirty = true;
    return;
  }
  if (k === 'h') { toggleHelp(!state.help); return; }
  if (k === 'm') { toggleMute(); return; }
  if (k === 'escape') {
    if (state.help) toggleHelp(false);
    else if (state.mode === 'ability') { state.mode = 'idle'; state.abilityIdx = -1; state.dirty = true; }
    else togglePause(!state.paused);
    return;
  }
  if (bannerOpen && (k === 'enter' || k === ' ')) { event.preventDefault(); closeBanner(); return; }
  if (state.screen !== 'game' || state.paused || state.help) return;
  const dirs = { w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
    arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] };
  if (dirs[k]) {
    event.preventDefault();
    const [dx, dy] = dirs[k];
    state.cursor = {
      x: Math.max(0, Math.min(COLS - 1, state.cursor.x + dx)),
      y: Math.max(0, Math.min(ROWS - 1, state.cursor.y + dy)),
    };
    hoverTile = { ...state.cursor };
    showCursor = true;
    state.dirty = true;
    return;
  }
  if (!heroTurn()) return;
  if (k === 'enter') clickTile(state.cursor.x, state.cursor.y);
  else if (k === ' ') { event.preventDefault(); endCurrentTurn(); }
  else if (k === '1') armAbility(0);
  else if (k === '2') armAbility(1);
  else if (k === 'u') undoMove();
  else if (k === 'q') $('btn-wait').click();
  else if (k === 'r') beginMission(state.missionIdx);
});

// ---------- screenshot staging ----------
// ?shot=cover|battle|boss|victory stages a real mid-game state through the
// same engine/render path as play — only positions and history are preset.
function place(unit, x, y, hp) {
  unit.x = x; unit.y = y; unit.px = x; unit.py = y;
  if (hp !== undefined) unit.hp = Math.min(unit.maxHp, hp);
  unit.ap = 2;
  unit.cd = unit.cd.map(() => 0);
}
function byType(type) { return state.units.find((u) => u.type === type); }
function setActive(unit) {
  state.activeId = unit.id;
  state.turnIdx = Math.max(0, state.order.indexOf(unit.id));
  inspectId = unit.id;
}
function stageShot(name) {
  if (name === 'battle') {
    startMission(state, 0, 'normal', seedParam);
    state.round = 3;
    place(byType('knight'), 6, 4, 29);
    place(byType('rogue'), 5, 3, 25);
    place(byType('ranger'), 4, 2, 26);
    place(byType('pyromancer'), 4, 6, 19);
    place(byType('cleric'), 3, 5, 27);
    place(byType('frostwarden'), 5, 7, 24);
    const brute = byType('brute'); place(brute, 6, 3, 31);
    const imps = state.units.filter((u) => u.type === 'imp');
    place(imps[0], 9, 4, 16); place(imps[1], 9, 8, 9);
    const cultists = state.units.filter((u) => u.type === 'cultist');
    place(cultists[0], 9, 2, 20); place(cultists[1], 11, 7, 14);
    place(byType('spitter'), 10, 5, 19);
    place(byType('wraith'), 10, 1, 22);
    addShield(state, byType('knight'), 8);
    addStatus(state, brute, 'burn', 2);
    addStatus(state, cultists[1], 'marked', 2);
    setActive(byType('knight'));
    hoverTile = { x: 6, y: 3 };
    state.cursor = { x: 6, y: 3 };
    state.log = [];
    log(state, '— Round 3 —', 'l-sys');
    log(state, 'Lyra crits Ash Cultist 2 for 13 (flanked).', 'l-hero');
    log(state, 'Ignis uses Cinder Brand! Basalt Brute is burning.', 'l-hero');
    log(state, 'Basalt Brute hits Kael for 6. Shield absorbs the rest.', 'l-enemy');
    log(state, 'Mira mends Ignis for 11.', 'l-hero');
    floatText(state, 6, 3, 'CRIT −13', '#ffd23d', true);
    floatText(state, 4, 6, '+11', '#8fe06b');
    state.floats[0].t = 0.25; state.floats[1].t = 0.4;
    showTurnBanner('Kael — your move');
  } else if (name === 'cover' || name === 'boss') {
    startMission(state, 2, 'normal', seedParam);
    state.round = 4;
    const boss = byType('colossus'); place(boss, 10, 4, 61);
    place(byType('knight'), 8, 4, 27);
    place(byType('rogue'), 9, 5, 21);
    place(byType('ranger'), 6, 3, 26);
    place(byType('pyromancer'), 6, 6, 24);
    place(byType('frostwarden'), 7, 5, 23);
    place(byType('cleric'), 5, 5, 27);
    place(byType('cultist'), 11, 2, 20);
    place(byType('acolyte'), 12, 6, 21);
    place(byType('imp'), 9, 7, 12);
    place(byType('wraith'), 12, 8, 22);
    place(byType('spitter'), 10, 1, 15);
    addShield(state, byType('knight'), 8);
    addStatus(state, boss, 'burn', 2);
    addStatus(state, boss, 'marked', 2);
    addStatus(state, byType('rogue'), 'bless', 2);
    state.log = [];
    log(state, '— Round 4 —', 'l-sys');
    log(state, 'Ignis uses Fireball! The Colossus is burning.', 'l-hero');
    log(state, 'Vex backstabs the Colossus for 16 (flanked).', 'l-hero');
    log(state, 'The Colossus raises both fists — the marked tiles will be crushed next round!', 'l-sys');
    if (name === 'cover') {
      state.telegraph = { x: 7, y: 6, r: 1 };
      setActive(byType('ranger'));
      hoverTile = { x: 10, y: 4 };
      state.cursor = { x: 10, y: 4 };
      floatText(state, 10, 4, 'CRIT −16', '#ffd23d', true);
      floatText(state, 8, 4, '−9', '#ff8a8a');
      floatText(state, 5, 5, '+12', '#8fe06b');
      state.floats.forEach((f, i) => { f.t = 0.18 + i * 0.14; });
      showTurnBanner('Lyra — your move');
    } else {
      setActive(byType('pyromancer'));
      state.mode = 'ability';
      state.abilityIdx = 0;
      hoverTile = { x: 10, y: 4 };
      state.cursor = { x: 10, y: 4 };
      floatText(state, 9, 5, '−8', '#ffb347');
      state.floats[0].t = 0.3;
      showTurnBanner('Ignis — Fireball');
    }
  } else if (name === 'victory') {
    startMission(state, 2, 'normal', seedParam);
    state.round = 7;
    const boss = byType('colossus');
    place(boss, 10, 4, 0);
    boss.alive = false; boss.hp = 0; boss.deathT = 0.35;
    place(byType('knight'), 8, 4, 24);
    place(byType('rogue'), 9, 5, 18);
    place(byType('ranger'), 6, 3, 26);
    place(byType('pyromancer'), 6, 6, 20);
    place(byType('frostwarden'), 7, 5, 23);
    place(byType('cleric'), 5, 5, 27);
    for (const e of state.units.filter((u) => u.side === 'enemy' && u !== boss)) {
      e.alive = false; e.hp = 0; e.deathT = 1;
    }
    state.stats = { kills: 6, damageDealt: 214, damageTaken: 63, heroesDown: 0, crits: 3 };
    state.over = {
      won: true, rank: 'S',
      text: 'The Colossus cracks, sighs, and becomes a hill. The archipelago breathes again.',
    };
    state.progress[2] = 'S';
    setActive(byType('knight'));
    state.log = [];
    log(state, 'Vex backstabs the Colossus for 18 (flanked).', 'l-hero');
    log(state, 'Magma Colossus falls!', 'l-hero');
    log(state, 'Victory! Rank S.', 'l-sys');
    maybeShowResult();
  }
  $('menu').classList.add('hidden');
  $('banner').classList.add('hidden');
  bannerOpen = false;
  state.screen = 'game';
  state.busy = false;
  state.dirty = true;
}

// ---------- boot ----------
startMission(state, 0, 'normal', seedParam);
state.screen = 'menu';
buildMenu();
if (shot && shot !== 'menu') {
  stageShot(shot);
} else {
  $('menu').classList.remove('hidden');
}
refreshPanels();

// ---------- main loop ----------
let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  if (!state.paused) {
    state.time += dt;
    // Smooth unit movement toward logical tiles.
    for (const u of state.units) {
      const k = Math.min(1, dt * 7);
      u.px += (u.x - u.px) * k;
      u.py += (u.y - u.py) * k;
      if (Math.abs(u.x - u.px) < 0.01) u.px = u.x;
      if (Math.abs(u.y - u.py) < 0.01) u.py = u.y;
      u.flash = Math.max(0, u.flash - dt * 3.2);
      if (u.lunge) {
        u.lunge.t += dt;
        if (u.lunge.t > 0.34) u.lunge = null;
      }
      if (!u.alive && u.deathT > 0 && u.deathT < 1) {
        u.deathT = Math.min(1, u.deathT + dt * 1.1);
      }
    }
    for (let i = state.floats.length - 1; i >= 0; i--) {
      state.floats[i].t += dt;
      if (state.floats[i].t >= state.floats[i].dur) state.floats.splice(i, 1);
    }
    state.shake = Math.max(0, state.shake - dt * 26);
    drainFx(state);
    if (audioUnlocked) {
      for (const name of state.sounds) playSound(name);
    }
    state.sounds.length = 0;
  }
  if (state.grid.length) {
    drawBoard(ctx, state, currentView(), state.paused ? 0 : dt);
    const u = displayUnit();
    if (u) drawPortrait(portraitCtx, u, state.time);
  }
  if (state.dirty) {
    state.dirty = false;
    refreshPanels();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
