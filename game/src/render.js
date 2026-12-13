// Emberfall Tactics — canvas renderer.
// All art is drawn in code: textured volcanic tiles, animated lava,
// cloaked unit figures with distinct silhouettes, particles and juice.

import { COLS, ROWS, TILE, TYPES, MISSIONS, STATUS_INFO } from './data.js';
import { typeOf, key, clamp } from './engine.js';

// Deterministic per-tile hash so texture detail is stable frame to frame.
function hash(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) >>> 0;
  h = (h ^ (h >> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + amt, 0, 255);
  const g = clamp(((n >> 8) & 0xff) + amt, 0, 255);
  const b = clamp((n & 0xff) + amt, 0, 255);
  return `rgb(${r},${g},${b})`;
}

// ---------- particles & projectiles (presentation-only state) ----------
const particles = [];
const projectiles = [];
const ambient = [];
for (let i = 0; i < 26; i++) {
  ambient.push({
    x: Math.random() * COLS * TILE, y: Math.random() * ROWS * TILE,
    r: 0.8 + Math.random() * 2.1, vy: -(7 + Math.random() * 16),
    vx: -4 + Math.random() * 8, phase: Math.random() * Math.PI * 2,
  });
}

export function drainFx(state) {
  for (const fx of state.fx) {
    if (fx.type === 'burst') {
      for (let i = 0; i < fx.n; i++) {
        const ang = Math.random() * Math.PI * 2;
        const sp = (24 + Math.random() * 95) * fx.speed;
        particles.push({
          x: (fx.x + 0.5) * TILE, y: (fx.y + 0.5) * TILE,
          vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 34,
          r: 1.2 + Math.random() * 2.8, life: 0, dur: 0.45 + Math.random() * 0.55,
          color: fx.color,
        });
      }
    } else if (fx.type === 'proj') {
      projectiles.push({ ...fx, t: 0 });
    }
  }
  state.fx.length = 0;
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life += dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vy += 130 * dt; p.vx *= (1 - 1.6 * dt);
    if (p.life >= p.dur) particles.splice(i, 1);
  }
  for (let i = projectiles.length - 1; i >= 0; i--) {
    projectiles[i].t += dt;
    if (projectiles[i].t >= projectiles[i].dur) projectiles.splice(i, 1);
  }
  for (const e of ambient) {
    e.y += e.vy * dt;
    e.x += (e.vx + Math.sin(e.phase + performance.now() / 900) * 9) * dt;
    if (e.y < -6) { e.y = ROWS * TILE + 6; e.x = Math.random() * COLS * TILE; }
    if (e.x < -6) e.x = COLS * TILE + 6;
    if (e.x > COLS * TILE + 6) e.x = -6;
  }
}

// ---------- tiles ----------
function drawTile(ctx, state, x, y, time) {
  const px = x * TILE, py = y * TILE;
  const ch = state.grid[y][x];
  const h1 = hash(x, y, 1), h2 = hash(x, y, 2), h3 = hash(x, y, 3);

  // Base ground by terrain family — sunlit sand, cream and soft sage.
  let top, bottom;
  switch (ch) {
    case '~': top = '#f7e3c2'; bottom = '#eecfa3'; break;
    case '^': top = '#f6c48d'; bottom = '#eaa96e'; break;
    case 'P': top = '#a5e3f5'; bottom = '#6fc7e8'; break;
    case 'S': top = '#fdeec0'; bottom = '#f7dc94'; break;
    case ':': top = '#dfe6c8'; bottom = '#c9d6ab'; break;
    case '#': top = '#e8ddc9'; bottom = '#d5c6a8'; break;
    case 'O': top = '#ece4fb'; bottom = '#d9ccf5'; break;
    case 'V': top = '#f3dfc0'; bottom = '#e8c99a'; break;
    default: top = '#f6e7c8'; bottom = '#ecd9b4';
  }
  // Gentle checker so the grid reads at a glance without heavy lines.
  const check = (x + y) % 2 === 1 && ch !== '~' && ch !== 'P' ? -10 : 0;
  const grad = ctx.createLinearGradient(px, py, px + TILE * 0.3, py + TILE);
  grad.addColorStop(0, shade(top, check + Math.round((h1 - 0.5) * 12)));
  grad.addColorStop(1, shade(bottom, check + Math.round((h2 - 0.5) * 10)));
  ctx.fillStyle = grad;
  ctx.fillRect(px, py, TILE, TILE);
  if (ch !== '~' && ch !== 'P') {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(px, py, TILE, 2);
  }

  // A few soft pebbles only — keep the board clean.
  if (ch === '.' || ch === ':' || ch === '#') {
    for (let i = 0; i < 4; i++) {
      const sx = px + 8 + hash(x, y, 10 + i) * (TILE - 16);
      const sy = py + 8 + hash(x, y, 30 + i) * (TILE - 16);
      ctx.fillStyle = hash(x, y, 50 + i) > 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(150,120,80,0.18)';
      ctx.beginPath();
      ctx.arc(sx, sy, 1 + hash(x, y, 70 + i) * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (ch === '~') drawLava(ctx, x, y, px, py, time);
  else if (ch === 'P') drawPool(ctx, x, y, px, py, time);
  else if (ch === '^') drawMesa(ctx, x, y, px, py);
  else if (ch === '#') drawRubble(ctx, x, y, px, py);
  else if (ch === 'V') drawVent(ctx, x, y, px, py, time);
  else if (ch === 'S') drawShrine(ctx, px, py, time);
  else if (ch === 'O') drawObsidian(ctx, state, x, y, px, py);

  // Grid line, soft warm brown.
  ctx.strokeStyle = 'rgba(150,115,70,0.30)';
  ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
}

function drawLava(ctx, x, y, px, py, time) {
  const pulse = 0.8 + 0.2 * Math.sin(time * 1.7 + hash(x, y, 5) * 6.28);
  const cx = px + TILE / 2, cy = py + TILE / 2;
  // Vivid molten pool inset into the pale sand, with a bright rim.
  ctx.fillStyle = 'rgba(255,150,60,0.35)';
  ctx.beginPath();
  ctx.roundRect(px + 2, py + 2, TILE - 4, TILE - 4, 12);
  ctx.fill();
  const g = ctx.createRadialGradient(cx, cy, 3, cx, cy, TILE * 0.55);
  g.addColorStop(0, `rgba(255,226,110,${pulse})`);
  g.addColorStop(0.45, `rgba(255,122,31,${0.97 * pulse})`);
  g.addColorStop(0.85, 'rgba(234,72,16,0.97)');
  g.addColorStop(1, 'rgba(194,52,10,0.97)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(px + 5, py + 5, TILE - 10, TILE - 10, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,200,0.85)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // Thin dark crust seams drifting on the surface (no blobs).
  for (let i = 0; i < 3; i++) {
    const drift = Math.sin(time * 0.35 + hash(x, y, 20 + i) * 6.28) * 3;
    const sx = px + 10 + hash(x, y, 21 + i) * (TILE - 20) + drift;
    const sy = py + 10 + hash(x, y, 41 + i) * (TILE - 20);
    ctx.strokeStyle = 'rgba(146,52,12,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx - 8, sy);
    ctx.quadraticCurveTo(sx, sy + (hash(x, y, 61 + i) - 0.5) * 9, sx + 9, sy + (hash(x, y, 71 + i) - 0.5) * 6);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,220,140,0.65)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(sx - 8, sy - 1.6);
    ctx.quadraticCurveTo(sx, sy - 1.6 + (hash(x, y, 61 + i) - 0.5) * 9, sx + 9, sy - 1.6 + (hash(x, y, 71 + i) - 0.5) * 6);
    ctx.stroke();
  }
  // Bright cracks.
  ctx.strokeStyle = `rgba(255,236,160,${0.55 * pulse})`;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(px + hash(x, y, 7) * TILE, py + 4);
  ctx.lineTo(px + TILE * 0.5, py + TILE * 0.52);
  ctx.lineTo(px + hash(x, y, 8) * TILE, py + TILE - 4);
  ctx.stroke();
}

function drawPool(ctx, x, y, px, py, time) {
  const g = ctx.createRadialGradient(px + 24, py + 20, 4, px + 31, py + 31, 44);
  g.addColorStop(0, '#baeafd');
  g.addColorStop(0.6, '#38bdf8');
  g.addColorStop(1, '#0284c7');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(px + 3, py + 3, TILE - 6, TILE - 6, 11);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 3; i++) {
    const r = 7 + ((time * 9 + i * 11 + hash(x, y, i) * 9) % 26);
    ctx.globalAlpha = clamp(1 - r / 34, 0, 0.55);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(px + 31, py + 33, r, r * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(px + 20, py + 16, 9, 3.4, -0.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawMesa(ctx, x, y, px, py) {
  // Raised plateau: terracotta cliff face, pale sunlit top.
  ctx.fillStyle = '#c96f3f';
  ctx.beginPath();
  ctx.roundRect(px + 3, py + TILE - 16, TILE - 6, 13, 4);
  ctx.fill();
  ctx.fillStyle = 'rgba(146,64,24,0.35)';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(px + 8 + i * 14 + hash(x, y, i) * 5, py + TILE - 15, 2.4, 11);
  }
  const g = ctx.createLinearGradient(px, py, px, py + TILE - 12);
  g.addColorStop(0, '#fbd9a8');
  g.addColorStop(1, '#f2b978');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(px + 3, py + 3, TILE - 6, TILE - 15, 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(px + 24, py + 16, 15, 6, -0.4, 0, Math.PI * 2);
  ctx.fill();
  // A couple of tufts of ember-grass.
  ctx.strokeStyle = '#65a30d';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 3; i++) {
    const gx = px + 12 + hash(x, y, 15 + i) * 38;
    const gy = py + 14 + hash(x, y, 25 + i) * 26;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.quadraticCurveTo(gx + 2, gy - 6, gx + 5, gy - 9);
    ctx.moveTo(gx + 3, gy);
    ctx.quadraticCurveTo(gx + 3, gy - 7, gx + 1, gy - 10);
    ctx.stroke();
  }
}

function drawRubble(ctx, x, y, px, py) {
  for (let i = 0; i < 5; i++) {
    const rx = px + 7 + hash(x, y, 12 + i) * 40;
    const ry = py + 12 + hash(x, y, 32 + i) * 38;
    const w = 9 + hash(x, y, 52 + i) * 13;
    const hgt = 6 + hash(x, y, 62 + i) * 9;
    ctx.fillStyle = shade('#c9b896', Math.round((hash(x, y, 72 + i) - 0.5) * 26));
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + w * 0.4, ry - hgt);
    ctx.lineTo(rx + w, ry - hgt * 0.3);
    ctx.lineTo(rx + w * 0.8, ry + 3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,95,60,0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.moveTo(rx + w * 0.4, ry - hgt);
    ctx.lineTo(rx + w, ry - hgt * 0.3);
    ctx.lineTo(rx + w * 0.55, ry - hgt * 0.15);
    ctx.closePath();
    ctx.fill();
  }
}

function drawVent(ctx, x, y, px, py, time) {
  const cx = px + TILE / 2, cy = py + TILE / 2 + 4;
  const pulse = 0.7 + 0.3 * Math.sin(time * 2.6 + hash(x, y, 4) * 6.28);
  const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 30);
  g.addColorStop(0, `rgba(255,240,176,${pulse})`);
  g.addColorStop(0.4, `rgba(255,122,47,${0.75 * pulse})`);
  g.addColorStop(1, 'rgba(255,90,31,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 30, 0, Math.PI * 2);
  ctx.fill();
  // Rocky vent mouth.
  ctx.fillStyle = '#a9805c';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 15, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(255,190,80,${pulse})`;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 9, 4.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c4a077';
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + hash(x, y, i);
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(ang) * 17, cy + Math.sin(ang) * 9, 5.5, 3.6, ang, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawShrine(ctx, px, py, time) {
  const cx = px + TILE / 2, cy = py + TILE / 2;
  const pulse = 0.75 + 0.25 * Math.sin(time * 2);
  const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 34);
  g.addColorStop(0, `rgba(255,233,168,${0.85 * pulse})`);
  g.addColorStop(0.55, 'rgba(242,193,78,0.4)');
  g.addColorStop(1, 'rgba(242,193,78,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.fill();
  // Rune ring.
  ctx.strokeStyle = `rgba(217,154,22,${0.9 * pulse})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 8, 21, 10, 0, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + time * 0.25;
    const rx = cx + Math.cos(ang) * 21, ry = cy + 8 + Math.sin(ang) * 10;
    ctx.fillStyle = '#d97706';
    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(ang);
    ctx.fillRect(-1.2, -3, 2.4, 6);
    ctx.restore();
  }
  // Standing stones + flame.
  ctx.fillStyle = '#e7dcc4';
  for (const dx of [-19, 19]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx - 5, cy + 14);
    ctx.lineTo(cx + dx - 3, cy - 12);
    ctx.lineTo(cx + dx + 4, cy - 15);
    ctx.lineTo(cx + dx + 5, cy + 14);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(180,140,80,0.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  const flick = Math.sin(time * 9) * 2;
  const flame = ctx.createRadialGradient(cx, cy - 4, 1, cx, cy - 4, 15);
  flame.addColorStop(0, 'rgba(255,248,210,0.98)');
  flame.addColorStop(0.5, 'rgba(255,170,60,0.9)');
  flame.addColorStop(1, 'rgba(255,90,31,0)');
  ctx.fillStyle = flame;
  ctx.beginPath();
  ctx.moveTo(cx - 7, cy + 8);
  ctx.quadraticCurveTo(cx - 6, cy - 8, cx + flick, cy - 20);
  ctx.quadraticCurveTo(cx + 7, cy - 7, cx + 7, cy + 8);
  ctx.quadraticCurveTo(cx, cy + 12, cx - 7, cy + 8);
  ctx.fill();
}

function drawObsidian(ctx, state, x, y, px, py) {
  const hp = state.coverHp.get(key(x, y)) ?? 0;
  const cx = px + TILE / 2, base = py + TILE - 7;
  if (hp <= 0) {
    // Shattered remains.
    ctx.fillStyle = '#a78bfa';
    for (let i = 0; i < 6; i++) {
      const sx = px + 9 + hash(x, y, 14 + i) * 42;
      const sy = py + 34 + hash(x, y, 34 + i) * 18;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + 4, sy - 7 - hash(x, y, 54 + i) * 6);
      ctx.lineTo(sx + 8, sy);
      ctx.closePath();
      ctx.fill();
    }
    return;
  }
  // Cluster of three glassy spires.
  const spires = [
    { dx: -13, h: 30, w: 11 }, { dx: 0, h: 46, w: 14 }, { dx: 13, h: 34, w: 11 },
  ];
  ctx.fillStyle = 'rgba(109,70,180,0.25)';
  ctx.beginPath();
  ctx.ellipse(cx, base + 2, 24, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const s of spires) {
    const sx = cx + s.dx;
    const grad = ctx.createLinearGradient(sx - s.w / 2, base, sx + s.w / 2, base - s.h);
    grad.addColorStop(0, '#7c3aed');
    grad.addColorStop(0.55, '#a78bfa');
    grad.addColorStop(1, '#e9d5ff');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(sx - s.w / 2, base);
    ctx.lineTo(sx - s.w * 0.18, base - s.h * 0.72);
    ctx.lineTo(sx + 1.5, base - s.h);
    ctx.lineTo(sx + s.w * 0.3, base - s.h * 0.6);
    ctx.lineTo(sx + s.w / 2, base);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sx + 1.5, base - s.h);
    ctx.lineTo(sx - s.w * 0.1, base - 4);
    ctx.stroke();
    // Crystal facet: bright left face.
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.moveTo(sx - s.w / 2, base);
    ctx.lineTo(sx - s.w * 0.18, base - s.h * 0.72);
    ctx.lineTo(sx + 1.5, base - s.h);
    ctx.lineTo(sx - s.w * 0.1, base - 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(245,238,255,0.95)';
    ctx.shadowColor = '#b79aff';
    ctx.shadowBlur = 7;
    ctx.beginPath();
    ctx.arc(sx + 1, base - s.h + 3, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  // Damage cracks as HP falls.
  if (hp <= 8) {
    ctx.strokeStyle = 'rgba(255,220,180,0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 3, base - 34);
    ctx.lineTo(cx + 3, base - 24);
    ctx.lineTo(cx - 2, base - 14);
    if (hp <= 4) { ctx.lineTo(cx + 6, base - 6); }
    ctx.stroke();
  }
  // Cover HP pips.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(cx - 15, py + 4, 30, 5);
  ctx.fillStyle = '#7c3aed';
  ctx.fillRect(cx - 14, py + 5, 28 * (hp / 12), 3);
}

// ---------- unit figures ----------
export function drawFigure(ctx, unit, cx, cy, scale, time, opts = {}) {
  const t = typeOf(unit);
  const boss = !!t.boss;
  const s = scale * (boss ? 1.62 : unit.type === 'brute' ? 1.18 : unit.type === 'imp' ? 0.82 : 1);
  const bob = Math.sin(time * 2.4 + unit.bobSeed) * 1.6 * s;
  const facing = unit.facing || 1;
  let lungeX = 0, lungeY = 0;
  if (unit.lunge) {
    const k = Math.sin(Math.min(1, unit.lunge.t / 0.3) * Math.PI);
    lungeX = unit.lunge.dx * 13 * k * s;
    lungeY = unit.lunge.dy * 9 * k * s;
  }
  const x = cx + lungeX;
  const groundY = cy + 20 * s;
  const bodyY = cy + bob + lungeY;

  ctx.save();
  if (unit.type === 'wraith') ctx.globalAlpha *= 0.88;

  // Soft shadow.
  ctx.fillStyle = 'rgba(90,65,35,0.30)';
  ctx.beginPath();
  ctx.ellipse(cx, groundY + 3 * s, 18 * s, 6 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cloak body: tapered, curved sides, hem trim.
  const cloakGrad = ctx.createLinearGradient(x, bodyY - 16 * s, x, groundY);
  cloakGrad.addColorStop(0, shade(t.cloak, 52));
  cloakGrad.addColorStop(0.55, shade(t.cloak, 14));
  cloakGrad.addColorStop(1, shade(t.cloak, -22));
  ctx.fillStyle = cloakGrad;
  ctx.beginPath();
  ctx.moveTo(x - 7 * s, bodyY - 15 * s);
  ctx.quadraticCurveTo(x - 16 * s, bodyY + 2 * s, x - 14.5 * s, groundY);
  if (unit.type === 'wraith') {
    // Wispy torn hem.
    for (let i = 0; i < 5; i++) {
      const hx = x - 14.5 * s + i * 7.2 * s;
      ctx.lineTo(hx + 3.6 * s, groundY - (i % 2 ? 6 : 1) * s);
      ctx.lineTo(hx + 7.2 * s, groundY);
    }
  } else {
    ctx.quadraticCurveTo(x, groundY + 3.5 * s, x + 14.5 * s, groundY);
  }
  ctx.quadraticCurveTo(x + 16 * s, bodyY + 2 * s, x + 7 * s, bodyY - 15 * s);
  ctx.quadraticCurveTo(x, bodyY - 20 * s, x - 7 * s, bodyY - 15 * s);
  ctx.closePath();
  ctx.fill();
  // Thick white sticker outline so the silhouette pops on pale tiles.
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 3.4 * s;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.strokeStyle = 'rgba(60,45,30,0.35)';
  ctx.lineWidth = 1 * s;
  ctx.stroke();
  // Hem trim + centre fold.
  ctx.strokeStyle = t.trim;
  ctx.globalAlpha *= 0.85;
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.moveTo(x - 13.5 * s, groundY - 2.5 * s);
  ctx.quadraticCurveTo(x, groundY + 1 * s, x + 13.5 * s, groundY - 2.5 * s);
  ctx.stroke();
  ctx.globalAlpha /= 0.85;
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath();
  ctx.moveTo(x, bodyY - 12 * s);
  ctx.quadraticCurveTo(x + facing * 2 * s, bodyY + 4 * s, x, groundY - 3 * s);
  ctx.stroke();
  // Belt + chest emblem.
  ctx.fillStyle = 'rgba(30,18,10,0.85)';
  ctx.fillRect(x - 10.5 * s, bodyY + 3 * s, 21 * s, 3.6 * s);
  ctx.fillStyle = t.trim;
  ctx.beginPath();
  ctx.arc(x, bodyY + 4.8 * s, 2.6 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(x, bodyY - 7 * s);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = t.trim;
  ctx.fillRect(-3 * s, -3 * s, 6 * s, 6 * s);
  ctx.restore();

  // Boss magma cracks glow through the cloak.
  if (boss) {
    const glow = 0.65 + 0.35 * Math.sin(time * 3.2);
    ctx.strokeStyle = `rgba(255,${Math.round(110 + 60 * glow)},40,${glow})`;
    ctx.lineWidth = 2.2 * s;
    ctx.shadowColor = '#ff5a1f';
    ctx.shadowBlur = 9 * s;
    ctx.beginPath();
    ctx.moveTo(x - 6 * s, bodyY - 10 * s);
    ctx.lineTo(x - 1 * s, bodyY + 1 * s);
    ctx.lineTo(x - 7 * s, groundY - 5 * s);
    ctx.moveTo(x + 7 * s, bodyY - 8 * s);
    ctx.lineTo(x + 2 * s, bodyY + 5 * s);
    ctx.lineTo(x + 8 * s, groundY - 4 * s);
    ctx.stroke();
    // Glowing magma core in the chest.
    const core = ctx.createRadialGradient(x, bodyY - 2 * s, 1, x, bodyY - 2 * s, 9 * s);
    core.addColorStop(0, '#fff7d6');
    core.addColorStop(0.45, '#ffb020');
    core.addColorStop(1, 'rgba(255,90,31,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(x, bodyY - 2 * s, 9 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath();
    ctx.arc(x, bodyY - 2 * s, 3.4 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  drawWeapon(ctx, unit, x, bodyY, s, facing, time);
  drawHead(ctx, unit, x, bodyY, s, facing, time);

  // Hit flash.
  if (unit.flash > 0) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(255,240,220,${unit.flash * 0.55})`;
    ctx.beginPath();
    ctx.ellipse(x, bodyY, 19 * s, 26 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();
}

function drawHead(ctx, unit, x, bodyY, s, facing, time) {
  const t = typeOf(unit);
  const hy = bodyY - 21 * s;
  // Hood.
  const hoodGrad = ctx.createRadialGradient(x - 3 * s, hy - 5 * s, 2, x, hy, 13 * s);
  hoodGrad.addColorStop(0, shade(t.cloak, 72));
  hoodGrad.addColorStop(1, shade(t.cloak, -8));
  ctx.fillStyle = hoodGrad;
  ctx.beginPath();
  ctx.arc(x, hy, 10.5 * s, Math.PI * 0.95, Math.PI * 2.05);
  ctx.quadraticCurveTo(x + 11 * s, hy + 9 * s, x + 6 * s, hy + 11 * s);
  ctx.lineTo(x - 6 * s, hy + 11 * s);
  ctx.quadraticCurveTo(x - 11 * s, hy + 9 * s, x - 10.5 * s, hy);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 2.6 * s;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // Face with glowing eyes.
  ctx.fillStyle = shade(t.skin, -18);
  ctx.beginPath();
  ctx.ellipse(x + facing * 1.2 * s, hy + 2.5 * s, 6.4 * s, 7 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = t.skin;
  ctx.beginPath();
  ctx.ellipse(x + facing * 1.2 * s, hy + 6 * s, 4.2 * s, 3.2 * s, 0, 0, Math.PI);
  ctx.fill();
  const eyeColor = unit.side === 'hero' ? '#a8f0e8' : '#ff6a4d';
  ctx.fillStyle = eyeColor;
  ctx.shadowColor = eyeColor;
  ctx.shadowBlur = 5 * s;
  for (const dx of [-2.6, 2.6]) {
    ctx.beginPath();
    ctx.arc(x + facing * 1.2 * s + dx * s, hy + 1.6 * s, 1.35 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
  // Class headgear accents.
  ctx.fillStyle = t.trim;
  if (unit.type === 'knight') {
    ctx.fillRect(x - 1.6 * s, hy - 15 * s, 3.2 * s, 7 * s); // plume crest
    ctx.beginPath();
    ctx.ellipse(x, hy - 15 * s, 2.2 * s, 4.5 * s, 0.35, 0, Math.PI * 2);
    ctx.fill();
  } else if (unit.type === 'pyromancer' || unit.type === 'cultist' || unit.type === 'acolyte') {
    ctx.beginPath(); // pointed hat tip
    ctx.moveTo(x - 6 * s, hy - 7 * s);
    ctx.quadraticCurveTo(x + facing * 3 * s, hy - 20 * s, x + facing * 10 * s, hy - 17 * s);
    ctx.quadraticCurveTo(x + 5 * s, hy - 11 * s, x + 6 * s, hy - 7 * s);
    ctx.closePath();
    ctx.fillStyle = shade(t.cloak, 18);
    ctx.fill();
    ctx.fillStyle = t.trim;
    ctx.beginPath();
    ctx.arc(x + facing * 10 * s, hy - 17 * s, 2 * s, 0, Math.PI * 2);
    ctx.fill();
  } else if (unit.type === 'imp' || t.boss) {
    // Horns.
    ctx.fillStyle = t.boss ? '#2c1c10' : '#e8d8b8';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + dir * 7 * s, hy - 6 * s);
      ctx.quadraticCurveTo(x + dir * 15 * s, hy - 13 * s, x + dir * 13 * s, hy - 20 * s);
      ctx.quadraticCurveTo(x + dir * 9 * s, hy - 12 * s, x + dir * 4 * s, hy - 8 * s);
      ctx.closePath();
      ctx.fill();
    }
  } else if (unit.type === 'cleric') {
    ctx.strokeStyle = t.trim;
    ctx.lineWidth = 1.8 * s;
    ctx.beginPath();
    ctx.ellipse(x, hy - 12.5 * s, 7.5 * s, 2.6 * s, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (unit.type === 'ranger') {
    ctx.strokeStyle = t.trim;
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.arc(x, hy - 2 * s, 10 * s, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  } else if (unit.type === 'frostwarden') {
    ctx.fillStyle = '#dff4ff';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(x + i * 5 * s - 2 * s, hy - 8 * s);
      ctx.lineTo(x + i * 5 * s, hy - 15 * s - (i === 0 ? 3 * s : 0));
      ctx.lineTo(x + i * 5 * s + 2 * s, hy - 8 * s);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawWeapon(ctx, unit, x, bodyY, s, facing, time) {
  const t = typeOf(unit);
  const handX = x + facing * 13 * s;
  const handY = bodyY + 2 * s;
  // Arm to weapon hand.
  ctx.strokeStyle = shade(t.cloak, -18);
  ctx.lineWidth = 5 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + facing * 6 * s, bodyY - 9 * s);
  ctx.quadraticCurveTo(x + facing * 12 * s, bodyY - 4 * s, handX, handY);
  ctx.stroke();
  ctx.fillStyle = t.skin;
  ctx.beginPath();
  ctx.arc(handX, handY, 3 * s, 0, Math.PI * 2);
  ctx.fill();
  // Off-hand arm.
  ctx.strokeStyle = shade(t.cloak, -30);
  ctx.beginPath();
  ctx.moveTo(x - facing * 6 * s, bodyY - 9 * s);
  ctx.quadraticCurveTo(x - facing * 12 * s, bodyY - 2 * s, x - facing * 11 * s, bodyY + 7 * s);
  ctx.stroke();

  ctx.save();
  ctx.translate(handX, handY);
  ctx.scale(facing, 1);
  const sway = Math.sin(time * 2.4 + unit.bobSeed) * 0.05;
  ctx.rotate(sway);
  switch (t.weapon) {
    case 'sword': {
      ctx.fillStyle = '#3a2a18';
      ctx.fillRect(-1.6 * s, -2 * s, 3.2 * s, 7 * s);
      ctx.fillStyle = t.trim;
      ctx.fillRect(-5 * s, -4.5 * s, 10 * s, 2.6 * s);
      const blade = ctx.createLinearGradient(0, -30 * s, 0, 0);
      blade.addColorStop(0, '#f4f8ff');
      blade.addColorStop(1, '#9fb4cc');
      ctx.fillStyle = blade;
      ctx.beginPath();
      ctx.moveTo(-2.4 * s, -4 * s);
      ctx.lineTo(0, -31 * s);
      ctx.lineTo(2.4 * s, -4 * s);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(90,110,140,0.7)';
      ctx.lineWidth = 0.8 * s;
      ctx.beginPath();
      ctx.moveTo(0, -28 * s);
      ctx.lineTo(0, -5 * s);
      ctx.stroke();
      if (unit.type === 'knight') {
        // Kite shield on the off arm.
        ctx.save();
        ctx.translate(-24 * s, 2 * s);
        const sg = ctx.createLinearGradient(0, -14 * s, 0, 16 * s);
        sg.addColorStop(0, '#7fb6cc');
        sg.addColorStop(1, '#2e6f8e');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(-8 * s, -13 * s);
        ctx.lineTo(8 * s, -13 * s);
        ctx.quadraticCurveTo(8 * s, 6 * s, 0, 16 * s);
        ctx.quadraticCurveTo(-8 * s, 6 * s, -8 * s, -13 * s);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = t.trim;
        ctx.lineWidth = 1.8 * s;
        ctx.stroke();
        ctx.fillStyle = t.trim;
        ctx.beginPath();
        ctx.arc(0, -3 * s, 3.4 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case 'bow': {
      ctx.strokeStyle = '#6e4525';
      ctx.lineWidth = 2.6 * s;
      ctx.beginPath();
      ctx.arc(2 * s, -6 * s, 17 * s, -Math.PI * 0.62, Math.PI * 0.62);
      ctx.stroke();
      const topX = 2 * s + Math.cos(-Math.PI * 0.62) * 17 * s;
      const topY = -6 * s + Math.sin(-Math.PI * 0.62) * 17 * s;
      const botY = -6 * s + Math.sin(Math.PI * 0.62) * 17 * s;
      ctx.strokeStyle = 'rgba(255,244,214,0.85)';
      ctx.lineWidth = 1 * s;
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.lineTo(-3 * s, -6 * s);
      ctx.lineTo(topX, botY);
      ctx.stroke();
      ctx.strokeStyle = '#d8c8a8';
      ctx.lineWidth = 1.6 * s;
      ctx.beginPath();
      ctx.moveTo(-3 * s, -6 * s);
      ctx.lineTo(17 * s, -6 * s);
      ctx.stroke();
      ctx.fillStyle = '#f4f8ff';
      ctx.beginPath();
      ctx.moveTo(17 * s, -8.4 * s);
      ctx.lineTo(22 * s, -6 * s);
      ctx.lineTo(17 * s, -3.6 * s);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'staff': {
      ctx.strokeStyle = '#5a3d20';
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.moveTo(0, 14 * s);
      ctx.lineTo(3 * s, -26 * s);
      ctx.stroke();
      const orbColor = unit.type === 'pyromancer' ? '#ff7a2f'
        : unit.type === 'cleric' ? '#ffe9a8'
        : unit.side === 'hero' ? '#8fd8ff' : '#e5484d';
      const pulse = 0.8 + 0.2 * Math.sin(time * 4 + unit.bobSeed);
      const og = ctx.createRadialGradient(3 * s, -29 * s, 1, 3 * s, -29 * s, 11 * s);
      og.addColorStop(0, '#ffffff');
      og.addColorStop(0.4, orbColor);
      og.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = og;
      ctx.globalAlpha *= pulse;
      ctx.beginPath();
      ctx.arc(3 * s, -29 * s, 11 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha /= pulse;
      ctx.fillStyle = orbColor;
      ctx.beginPath();
      ctx.arc(3 * s, -29 * s, 4.4 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'spear': {
      ctx.strokeStyle = '#6e5136';
      ctx.lineWidth = 2.8 * s;
      ctx.beginPath();
      ctx.moveTo(-3 * s, 15 * s);
      ctx.lineTo(5 * s, -30 * s);
      ctx.stroke();
      const tip = ctx.createLinearGradient(0, -42 * s, 0, -28 * s);
      tip.addColorStop(0, '#ffffff');
      tip.addColorStop(1, unit.type === 'frostwarden' ? '#8fd8ff' : '#aab8cc');
      ctx.fillStyle = tip;
      ctx.beginPath();
      ctx.moveTo(1.5 * s, -29 * s);
      ctx.lineTo(6.5 * s, -43 * s);
      ctx.lineTo(9 * s, -28 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = t.trim;
      ctx.beginPath();
      ctx.moveTo(3 * s, -27 * s);
      ctx.lineTo(10 * s, -20 * s);
      ctx.lineTo(4 * s, -19 * s);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'daggers': {
      for (const [dx, dy, rot] of [[0, 0, -0.5], [-24, 5, 0.7]]) {
        ctx.save();
        ctx.translate(dx * s, dy * s);
        ctx.rotate(rot);
        ctx.fillStyle = '#2c1c10';
        ctx.fillRect(-1.4 * s, 0, 2.8 * s, 5 * s);
        const dg = ctx.createLinearGradient(0, -15 * s, 0, 0);
        dg.addColorStop(0, '#f4f8ff');
        dg.addColorStop(1, '#8a9ab2');
        ctx.fillStyle = dg;
        ctx.beginPath();
        ctx.moveTo(-2 * s, 0);
        ctx.lineTo(0.6 * s, -15 * s);
        ctx.lineTo(2.2 * s, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case 'fists': {
      // Massive magma fists.
      for (const dx of [2, -27]) {
        const fg = ctx.createRadialGradient(dx * s, -2 * s, 2, dx * s, 2 * s, 12 * s);
        fg.addColorStop(0, '#8a5c38');
        fg.addColorStop(1, '#3a2415');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(dx * s, 2 * s, 10.5 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,122,47,0.85)';
        ctx.lineWidth = 1.6 * s;
        ctx.beginPath();
        ctx.moveTo((dx - 6) * s, -3 * s);
        ctx.lineTo(dx * s, 3 * s);
        ctx.lineTo((dx + 6) * s, -2 * s);
        ctx.stroke();
      }
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

// HP bar, status icons, team ring, selection — drawn above the figure.
function drawUnitChrome(ctx, state, unit, cx, cy, time, view) {
  const t = typeOf(unit);
  const boss = !!t.boss;
  const ringColor = unit.side === 'hero' ? '#0d9488' : '#dc2626';
  const isActive = state.activeId === unit.id && !state.over;
  const isHovered = view.hoverUnitId === unit.id;

  // Team ring on the ground — white underlay, then saturated colour.
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = isActive ? 6 : 5;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 25, boss ? 33 : 21, boss ? 11 : 8, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = ringColor;
  ctx.globalAlpha = isActive ? 1 : 0.9;
  ctx.lineWidth = isActive ? 3.6 : 3;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 25, boss ? 33 : 21, boss ? 11 : 8, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (isActive) {
    const pulse = 1 + Math.sin(time * 4.5) * 0.07;
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 25, 26 * pulse, 10 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Bouncing marker arrow.
    const ay = cy - (boss ? 112 : 80) + Math.sin(time * 4.5) * 3;
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(cx - 7, ay);
    ctx.lineTo(cx + 7, ay);
    ctx.lineTo(cx, ay + 9);
    ctx.closePath();
    ctx.fill();
  }
  if (isHovered && !isActive) {
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.ellipse(cx, cy + 25, boss ? 36 : 24, boss ? 12 : 9.4, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (view.targetIds && view.targetIds.has(unit.id)) {
    const pulse = 1 + Math.sin(time * 6) * 0.08;
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 25, 23 * pulse, 9 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // HP bar — big, white-bordered.
  const bw = boss ? 84 : 52;
  const bh = boss ? 10 : 8.5;
  const bx = cx - bw / 2;
  const by = cy - (boss ? 100 : 68);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.roundRect(bx - 2, by - 2, bw + 4, bh + 4, 5);
  ctx.fill();
  ctx.fillStyle = 'rgba(38,49,58,0.28)';
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 4);
  ctx.fill();
  const frac = clamp(unit.hp / unit.maxHp, 0, 1);
  const hpGrad = ctx.createLinearGradient(bx, by, bx + bw, by);
  if (unit.side === 'hero') { hpGrad.addColorStop(0, '#16a34a'); hpGrad.addColorStop(1, '#65d62e'); }
  else { hpGrad.addColorStop(0, '#dc2626'); hpGrad.addColorStop(1, '#ff7a3c'); }
  ctx.fillStyle = hpGrad;
  if (frac > 0) {
    ctx.beginPath();
    ctx.roundRect(bx, by, Math.max(3, bw * frac), bh, 3);
    ctx.fill();
  }
  if (unit.shield > 0) {
    const sw = Math.min(bw * (unit.shield / unit.maxHp), bw);
    ctx.fillStyle = 'rgba(140,220,255,0.9)';
    ctx.fillRect(bx + bw - sw, by, sw, bh);
  }
  // Segment ticks every 10 HP.
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  const segs = Math.floor(unit.maxHp / 10);
  for (let i = 1; i <= segs; i++) {
    ctx.fillRect(bx + (bw * (i * 10)) / unit.maxHp, by, 1, bh);
  }
  if (boss) {
    ctx.font = '800 12px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7c2d12';
    ctx.shadowColor = 'rgba(255,255,255,0.95)';
    ctx.shadowBlur = 5;
    ctx.fillText('MAGMA COLOSSUS  ' + unit.hp + '/' + unit.maxHp, cx, by - 6);
    ctx.shadowBlur = 0;
  }

  // Status icons row.
  const statuses = Object.keys(unit.status).filter((s) => STATUS_INFO[s]);
  statuses.forEach((s, i) => {
    const info = STATUS_INFO[s];
    const ix = cx + (i - (statuses.length - 1) / 2) * 16;
    const iy = by + bh + 10;
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.arc(ix, iy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = info.color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#26313a';
    ctx.font = '800 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(info.icon, ix, iy + 0.5);
    ctx.textBaseline = 'alphabetic';
  });

  // AP pips for the active hero.
  if (isActive && unit.side === 'hero') {
    for (let i = 0; i < 2; i++) {
      const px2 = cx + (i - 0.5) * 15;
      const py2 = cy + 36;
      ctx.beginPath();
      ctx.arc(px2, py2, 5, 0, Math.PI * 2);
      if (i < unit.ap) {
        ctx.fillStyle = '#f59e0b';
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 7;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(38,49,58,0.4)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }
}

// ---------- highlights ----------
function drawHighlights(ctx, state, view, time) {
  // Boss telegraph zone.
  if (state.telegraph) {
    const { x, y, r } = state.telegraph;
    const pulse = 0.5 + 0.3 * Math.sin(time * 6);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = x + dx, ty = y + dy;
        if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) continue;
        ctx.fillStyle = `rgba(220,38,38,${0.28 * pulse + 0.16})`;
        ctx.fillRect(tx * TILE + 1, ty * TILE + 1, TILE - 2, TILE - 2);
        ctx.strokeStyle = `rgba(220,38,38,${pulse + 0.3})`;
        ctx.lineWidth = 2.6;
        ctx.strokeRect(tx * TILE + 2, ty * TILE + 2, TILE - 4, TILE - 4);
      }
    }
    ctx.font = '800 13px Georgia, serif';
    ctx.textAlign = 'center';
    const labelW = 80;
    ctx.fillStyle = 'rgba(255,250,235,0.97)';
    ctx.beginPath();
    ctx.roundRect((x + 0.5) * TILE - labelW / 2, (y - r) * TILE - 20, labelW, 18, 9);
    ctx.fill();
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#b91c1c';
    ctx.fillText('⚠ SLAM', (x + 0.5) * TILE, (y - r) * TILE - 6);
  }

  // Movement range.
  if (view.reach) {
    for (const node of view.reach.values()) {
      const px = node.x * TILE, py = node.y * TILE;
      ctx.fillStyle = 'rgba(20,184,166,0.30)';
      ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      ctx.strokeStyle = 'rgba(13,148,136,0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 1.5, py + 1.5, TILE - 3, TILE - 3);
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.arc(px + TILE / 2, py + TILE / 2, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0d9488';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
  // Ability target tiles.
  if (view.abilityTiles) {
    for (const t of view.abilityTiles) {
      const px = t.x * TILE, py = t.y * TILE;
      ctx.fillStyle = view.abilityColor || 'rgba(245,158,11,0.32)';
      ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      ctx.strokeStyle = 'rgba(217,119,6,0.9)';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(px + 2, py + 2, TILE - 4, TILE - 4);
    }
  }
  // AoE preview around hover.
  if (view.aoePreview) {
    const { x, y, r } = view.aoePreview;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = x + dx, ty = y + dy;
        if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) continue;
        ctx.fillStyle = 'rgba(245,158,11,0.40)';
        ctx.fillRect(tx * TILE + 1, ty * TILE + 1, TILE - 2, TILE - 2);
        ctx.strokeStyle = 'rgba(217,119,6,0.95)';
        ctx.lineWidth = 2.6;
        ctx.strokeRect(tx * TILE + 2, ty * TILE + 2, TILE - 4, TILE - 4);
      }
    }
  }
  // Path preview.
  if (view.path && view.path.length) {
    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 3.6;
    ctx.setLineDash([7, 6]);
    ctx.lineDashOffset = -time * 26;
    ctx.beginPath();
    const active = state.units.find((u) => u.id === state.activeId);
    if (active) ctx.moveTo((active.x + 0.5) * TILE, (active.y + 0.5) * TILE);
    for (const step of view.path) ctx.lineTo((step.x + 0.5) * TILE, (step.y + 0.5) * TILE);
    ctx.stroke();
    ctx.setLineDash([]);
    const last = view.path[view.path.length - 1];
    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse((last.x + 0.5) * TILE, (last.y + 0.5) * TILE + 18, 17, 6.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Keyboard cursor.
  if (view.showCursor && state.cursor) {
    const px = state.cursor.x * TILE, py = state.cursor.y * TILE;
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 3.2;
    const c = 13;
    for (const [cx2, cy2, dx, dy] of [
      [px + 3, py + 3, 1, 1], [px + TILE - 3, py + 3, -1, 1],
      [px + 3, py + TILE - 3, 1, -1], [px + TILE - 3, py + TILE - 3, -1, -1],
    ]) {
      ctx.beginPath();
      ctx.moveTo(cx2 + dx * c, cy2);
      ctx.lineTo(cx2, cy2);
      ctx.lineTo(cx2, cy2 + dy * c);
      ctx.stroke();
    }
  }
}

// ---------- main board draw ----------
export function drawBoard(ctx, state, view, dt) {
  const time = state.time;
  updateParticles(dt);
  ctx.save();
  if (state.shake > 0.2) {
    ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
  }
  // Sunlit gradient backdrop beyond tiles (visible at shake edges).
  const bg = ctx.createLinearGradient(0, 0, 0, ROWS * TILE);
  bg.addColorStop(0, '#f6e7c8');
  bg.addColorStop(1, '#ecd9b4');
  ctx.fillStyle = bg;
  ctx.fillRect(-20, -20, COLS * TILE + 40, ROWS * TILE + 40);

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) drawTile(ctx, state, x, y, time);
  }
  drawHighlights(ctx, state, view, time);

  // Units sorted by row for overlap sanity; corpses dissolve.
  const sorted = [...state.units].sort((a, b) => (a.py - b.py) || (a.id - b.id));
  for (const unit of sorted) {
    const cx = (unit.px + 0.5) * TILE;
    const cy = (unit.py + 0.5) * TILE;
    if (!unit.alive) {
      if (unit.deathT > 0 && unit.deathT < 1) {
        ctx.save();
        ctx.globalAlpha = 1 - unit.deathT;
        ctx.translate(cx, cy + unit.deathT * 14);
        ctx.scale(1, 1 - unit.deathT * 0.45);
        ctx.translate(-cx, -cy);
        drawFigure(ctx, unit, cx, cy, 1.45, time);
        ctx.restore();
      }
      continue;
    }
    // Team-colour halo behind the figure for instant side readability.
    const halo = ctx.createRadialGradient(cx, cy - 8, 4, cx, cy - 8, 36);
    halo.addColorStop(0, unit.side === 'hero' ? 'rgba(20,184,166,0.26)' : 'rgba(220,38,38,0.20)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy - 8, 36, 0, Math.PI * 2);
    ctx.fill();
    drawFigure(ctx, unit, cx, cy, 1.45, time);
    drawUnitChrome(ctx, state, unit, cx, cy, time, view);
  }

  // Projectiles.
  for (const p of projectiles) {
    const k = clamp(p.t / p.dur, 0, 1);
    const sx = (p.x1 + 0.5) * TILE, sy = (p.y1 + 0.5) * TILE - 16;
    const ex = (p.x2 + 0.5) * TILE, ey = (p.y2 + 0.5) * TILE - 12;
    const mx = sx + (ex - sx) * k;
    const my = sy + (ey - sy) * k - Math.sin(k * Math.PI) * 34;
    const ang = Math.atan2(ey - sy, ex - sx);
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(ang);
    if (p.kind === 'arrow') {
      ctx.strokeStyle = '#f0e0bc';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-11, 0);
      ctx.lineTo(9, 0);
      ctx.stroke();
      ctx.fillStyle = '#f4f8ff';
      ctx.beginPath();
      ctx.moveTo(9, -3);
      ctx.lineTo(15, 0);
      ctx.lineTo(9, 3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e5484d';
      ctx.beginPath();
      ctx.moveTo(-11, 0);
      ctx.lineTo(-16, -4);
      ctx.lineTo(-14, 0);
      ctx.lineTo(-16, 4);
      ctx.closePath();
      ctx.fill();
    } else {
      const r = p.kind === 'fire' ? 9 : 6.5;
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 2.1);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.4, p.color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r * 2.1, 0, Math.PI * 2);
      ctx.fill();
      // Trail.
      ctx.fillStyle = p.color;
      ctx.globalAlpha = 0.4;
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.arc(-i * 9, 0, r * (1 - i * 0.24), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // Burst particles.
  for (const p of particles) {
    const k = 1 - p.life / p.dur;
    ctx.globalAlpha = clamp(k, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * (0.5 + k * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Ambient drifting embers.
  for (const e of ambient) {
    const tw = 0.18 + 0.22 * Math.abs(Math.sin(time * 1.8 + e.phase));
    ctx.fillStyle = `rgba(240,140,50,${tw})`;
    ctx.shadowColor = '#ff7a2f';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;

  // Floating combat text.
  ctx.textAlign = 'center';
  for (const f of state.floats) {
    const k = f.t / f.dur;
    const alpha = k < 0.12 ? k / 0.12 : clamp(1 - (k - 0.55) / 0.45, 0, 1);
    const fx = (f.x + 0.5) * TILE;
    const fy = (f.y + 0.5) * TILE - 34 - k * 40;
    ctx.globalAlpha = alpha;
    ctx.font = (f.big ? '800 23px' : '800 16px') + ' Georgia, serif';
    ctx.strokeStyle = 'rgba(60,40,20,0.92)';
    ctx.lineWidth = 5;
    ctx.strokeText(f.text, fx, fy);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, fx, fy);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ---------- portraits & menu thumbnails ----------
export function drawPortrait(ctx, unit, time) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w / 2, h * 0.32, 6, w / 2, h / 2, w * 0.75);
  g.addColorStop(0, unit.side === 'hero' ? '#ccfbf1' : '#ffe4d6');
  g.addColorStop(1, '#fdf0d8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Backdrop embers.
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = 'rgba(240,140,50,0.45)';
    ctx.beginPath();
    ctx.arc(hash(i, 3) * w, hash(i, 7) * h, 1 + hash(i, 11) * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  const fake = { ...unit, px: unit.x, py: unit.y, flash: 0, lunge: null };
  const scale = TYPES[unit.type].boss ? 0.8 : unit.type === 'brute' ? 1.08 : 1.28;
  drawFigure(ctx, fake, w / 2, h * 0.54, scale, time);
}

export function drawMissionThumb(ctx, missionIdx) {
  const mission = MISSIONS[missionIdx];
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const tw = w / COLS, th = h / ROWS;
  const colors = {
    '.': '#f0dcb6', ':': '#d3dfb4', '#': '#dcc9a6', '~': '#f06414',
    'O': '#b79aff', '^': '#f0b27a', 'V': '#f59e6b', 'P': '#38bdf8', 'S': '#f7dc94',
  };
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const ch = mission.map[y][x];
      ctx.fillStyle = colors[ch] || '#f0dcb6';
      ctx.fillRect(x * tw, y * th, tw + 0.5, th + 0.5);
      if (ch === '~') {
        ctx.fillStyle = 'rgba(255,214,80,0.75)';
        ctx.fillRect(x * tw + 3, y * th + th * 0.35, tw - 6, 2.4);
      }
    }
  }
  // Sunlit wash + unit dots.
  const wash = ctx.createLinearGradient(0, 0, 0, h);
  wash.addColorStop(0, 'rgba(255,200,110,0.16)');
  wash.addColorStop(1, 'rgba(13,148,136,0.12)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, w, h);
  for (const [x, y] of mission.heroes) {
    ctx.fillStyle = '#37d0c4';
    ctx.beginPath();
    ctx.arc((x + 0.5) * tw, (y + 0.5) * th, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#eafffb';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  for (const [typeId, x, y] of mission.enemies) {
    const boss = TYPES[typeId].boss;
    ctx.fillStyle = boss ? '#ff5a1f' : '#e5484d';
    ctx.beginPath();
    ctx.arc((x + 0.5) * tw, (y + 0.5) * th, boss ? 7 : 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffe9bd';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}
