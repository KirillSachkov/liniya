import { Creature, N, assemble, cutPieces, splice } from './creature.js';
import { Stage, Tube, rgb } from './stage.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';
import { clamp, lerp, length, bounds, centroid, resample, smooth } from './shape.js';
import { LETTERS, SHEETS } from './sheets.js';

const $ = (s) => document.querySelector(s);
const rand = (a, b) => a + Math.random() * (b - a);

class World {
  constructor() {
    this.stage = new Stage($('#stage')); this.cam = this.stage.cam;
    this.audio = new Audio(); this.ui = new UI(this);
    this.creatures = []; this.tubes = new Map(); this.beads = []; this.pens = new Map(); this.timers = []; this.memory = [];
    this.time = 0; this.beat = 0; this.births = 0; this.idle = 0; this.started = false; this.tiltTo = 0;
    this.cursor = { x: 0, z: 2, px: innerWidth / 2, py: innerHeight / 2, on: false, still: 0 };
    this.sheetN = 0; this.setSheet(0); this.intro(); this.bind();
    this.last = performance.now(); this.slow = 0; this.frame = this.frame.bind(this); requestAnimationFrame(this.frame);
  }

  get drawing() { for (const p of this.pens.values()) if (p.type === 'draw') return true; return false; }
  later(s, fn) { this.timers.push({ t: this.time + s, fn }); }
  pan(x, z) { return this.stage.project(x, 0.4, z)[2] * 0.8; }
  ripple(x, z, s) { this.stage.ripple(x, z, s); }
  // Насколько существо радиуса r вылезает за видимый лист (снизу место для подписей).
  edge(x, z, r = 0.6) {
    const st = this.stage, q = st.project(x, 0.5, z), k = (2 * Math.min(r, 2.2)) / st.unitsPerPx(x, z);
    return clamp(Math.max(Math.abs(q[2]) + k / st.w - 0.97, q[3] + k / st.h * 1.5 - 0.95, -q[3] + k / st.h * 0.5 - 0.72) * 3, 0, 1);
  }
  outside(x, z, k) { const q = this.stage.project(x, 0.5, z); return Math.abs(q[2]) > k || Math.abs(q[3]) > k; }

  setSheet(i, at) {
    this.sheet = SHEETS[i % SHEETS.length]; this.stage.sheet(this.sheet, at); this.audio.setSheet(this.sheet); this.ui.sheet(this.sheet, i % SHEETS.length);
  }
  ink() { const s = this.sheet.inks; return rgb(s[[0, 1, 2, 0, 1, 0, 2][this.births++ % 7] % s.length]); }

  // --- Вступление: слова на листе – тоже линии ---
  intro() {
    const st = this.stage, words = ['ПРОВЕДИ', 'ЛИНИЮ'];
    const adv = 1.24, W = Math.max(...words.map((w) => w.length)) * adv, halfW = st.half * st.camera.aspect;
    const k = Math.min((halfW * (halfW < 6 ? 1.8 : 1.62)) / W, (st.half * 1.5) / (words.length * 1.45)), col = rgb(this.sheet.ui);
    words.forEach((word, row) => [...word].forEach((ch, i) => {
      const g = LETTERS[ch], x0 = (i - word.length / 2 + 0.5) * adv - g.w / 2, y0 = ((words.length - 1) / 2 - row) * 1.5 - 0.5;
      const dense = smooth(resample(g.p, 160), g.soft || 9);
      const rows = dense.map(([x, y]) => [x * k, y * k, 0.082 * k, (x + x0) * k, 0.1, -(y + y0) * k, ...col]);
      const a = assemble(rows, g.kind); if (g.loop) a.shape.loop = g.loop;
      const c = this.add(new Creature(this, a.shape, a.pos, col)); c.state = 'ink'; c.letter = true; c.home = i + row * 3; c.ch = ch;
    }));
  }
  startle() { // перо коснулось листа – буквы смотрят
    if (this.startled) return; this.startled = true;
    for (const c of this.creatures) if (c.letter) { c.awake = true; c.age = 0; c.eyeDelay = 0.05 + Math.hypot(c.x - this.cursor.x, c.z - this.cursor.z) * 0.045; }
  }
  begin() {
    if (this.started) return; this.started = true; this.startle(); this.tiltTo = 1; this.ui.begin();
    for (const c of this.creatures) if (c.letter) this.later(0.55 + Math.random() * 0.7, () => {
      if (c.dead) return;
      c.state = 'live'; c.leaving = true; c.age = 1; c.vx = c.vz = 0; c.morph = 0; c.moved = true; c.start = Math.ceil(this.beat + 1); c.a = Math.atan2(c.z * 0.5, c.x); c.kick(0, 2.5, 0, 1); this.audio.poke(c.size, this.pan(c.x, c.z));
    });
  }

  add(c) { this.creatures.push(c); this.tubes.set(c, new Tube(this.stage)); return c; }

  birth(a, color, opt = {}) {
    const c = this.add(new Creature(this, a.shape, a.pos, color, opt.cols && a.cols)); c.flat = opt.flat ?? 1;
    if (a.petals) c.petals = a.petals;
    if (!opt.quiet) this.audio.cry(c.contour, c.size, this.pan(c.x, c.z));
    c.kick(0, opt.jump ?? 3, 0, 1.2);
    this.ui.found(c.kind, c.rest, c.closed, c);
    this.trim(); return c;
  }
  trim() { const l = this.creatures.filter((c) => c.state === 'live' && !c.leaving); for (let i = 0; i < l.length - 20; i++) l[i].leaving = true; }

  /** Штрих в экранных координатах [x,y,w] → существо. */
  strokeToCreature(pts, flat = 0) {
    pts = smooth(resample(pts, 140), 1); const soft = smooth(pts.map((p) => [p[2]]), 40); pts = pts.map((p, i) => [p[0], p[1], soft[i][0]]);
    const g = pts.map((p) => this.stage.hitPlane(p[0], p[1])), [cx, cy] = centroid(pts), mid = this.stage.hitPlane(cx, cy), k = this.stage.unitsPerPx(...mid);
    const d = bounds(pts).d * k, s = clamp(d, 0.95, 4.2) / d, col = this.ink();
    const rows = pts.map((p, i) => [(p[0] - cx) * k * s, -(p[1] - cy) * k * s, Math.min(p[2], d * s * 0.085), g[i][0], p[2], g[i][1], ...col]);
    const a = assemble(rows);
    this.memory.push(rows.map((r) => r.slice(0, 3))); if (this.memory.length > 14) this.memory.shift();
    return this.birth(a, col, { flat });
  }

  // --- Правила мира ---
  drop(x, z, y = 4.5) {
    const s = this.sheet.accents, b = { x, z, y, vy: 0, vx: 0, vz: 0, r: 0.19, squash: 1, color: rgb(s[(this.dropN = (this.dropN || 0) + 1) % s.length]), age: 0 };
    this.beads.push(b); if (this.beads.length > 40) this.beads.shift(); return b;
  }
  eat(c, b) { b.taken = true; c.feed(b.color); this.audio.gulp(this.pan(b.x, b.z)); this.ripple(b.x, b.z, 0.5); }
  shock(src, v) {
    for (const o of this.creatures) { if (o === src || o.state !== 'live' || o.alt > 1) continue; const d = Math.hypot(o.x - src.x, o.z - src.z); if (d < 4) o.kick(0, v * 7 * (1 - d / 4), 0, 0.6); }
    for (const b of this.beads) { const d = Math.hypot(b.x - src.x, b.z - src.z); if (d < 4 && b.y < 0.5) b.vy += v * 6 * (1 - d / 4); }
  }
  shatter(c, cuts, why) {
    if (c.dead) return; c.dead = true;
    const parts = cutPieces(c, cuts), k = c.color; let m = c.mid();
    if (c.kind === 'knot') for (const o of this.creatures) if (o.by === c && o.state === 'eaten') this.free(o);
    parts.forEach((p) => {
      let s = 0; for (const r of p.rows) s += r[2];
      if (p.L < 0.55) { const r = p.rows[p.rows.length >> 1], b = this.drop(r[3], r[5], Math.max(0.4, r[4])); b.vy = 3; b.vx = rand(-1, 1); b.vz = rand(-1, 1); return; }
      const [cx, cz] = [p.rows.reduce((a, r) => a + r[3], 0) / p.rows.length, p.rows.reduce((a, r) => a + r[5], 0) / p.rows.length];
      const n = this.birth(assemble(p.rows), k, { cols: true, quiet: true, jump: 3.5 }), dx = cx - m[0], dz = cz - m[2], d = Math.hypot(dx, dz) || 1;
      n.vx = (dx / d) * 2.4; n.vz = (dz / d) * 2.4; n.patience = 0; n.wide = 1;
      this.later(0.1, () => this.audio.poke(n.size, this.pan(n.x, n.z)));
    });
    this.ripple(m[0], m[2], 1.4); this.audio.snip(this.pan(m[0], m[2])); this.ui.act(why);
  }
  split(c) { if (c.dead || c.state !== 'live') return; c.fed = 0; this.shatter(c, c.closed ? [0, N / 2] : [N / 2], 'split'); }
  swallow(k, o) {
    if ((k.belly || 0) >= 4) return;
    o.state = 'eaten'; o.by = k; o.morph = 0; k.belly = (k.belly || 0) + 1; k.Rb = Math.min(k.Rb * 1.07, 1.9); k.wide = 1; this.audio.gulp(this.pan(k.x, k.z)); this.ripple(k.x, k.z, 1.2);
    this.ui.act('eat');
    if (k.belly >= 4) this.later(3, () => this.shatter(k, [24, 48, 72], 'burst'));
  }
  free(o) { o.state = 'live'; o.by = null; o.morph = 0; o.age = 1; o.walking = false; o.start = Math.ceil(this.beat + 1); o.moved = true; o.x += rand(-0.5, 0.5); o.z += rand(-0.5, 0.5); const a = Math.random() * 7; o.vx = Math.cos(a) * 4; o.vz = Math.sin(a) * 4; o.kick(o.vx, 5, o.vz, 2); }
  fuse(a, b) {
    const r = splice(a, b), m = b.mid(); a.dead = b.dead = true;
    for (const q of r.pos) if (q[1] < 0.1) q[1] = 0.1;
    const c = this.birth(r, a.color, { cols: true, quiet: true, jump: 5 }); c.fed = Math.min(3, a.fed + b.fed); c.x = m[0]; c.z = m[2]; c.moved = true; c.wide = 1;
    this.audio.join(this.pan(m[0], m[2])); this.ripple(m[0], m[2], 1.5); this.ui.act('join'); return c;
  }

  newSheet(px, py) {
    this.begin(); this.audio.start(); this.ui.act('sheet'); const at = this.stage.hitPlane(px ?? this.stage.w - 60, py ?? this.stage.h - 60);
    this.setSheet(++this.sheetN, at); this.audio.sweep(); this.memory.length = 0; this.cancelDream();
    for (const c of this.creatures) { // лист встряхнули
      const d = Math.hypot(c.x - at[0], c.z - at[1]);
      this.later(Math.min(1.1, Math.log(1 + d * 0.16) * 0.75), () => {
        if (c.dead) return; c.state = 'toss'; c.tossAt = c.age;
        const vx = rand(-3, 3), vz = rand(2, 9), vy = rand(10, 17), sp = rand(-5, 5), m = c.mid();
        for (let i = 0; i < N; i++) { const o = c.node(i); c.vel[i * 3] = vx - (o[2] - m[2]) * sp; c.vel[i * 3 + 1] = vy + (o[0] - m[0]) * sp * 0.6; c.vel[i * 3 + 2] = vz + (o[0] - m[0]) * sp; }
        this.audio.poke(c.size, this.pan(c.x, c.z));
      });
    }
    this.later(0.5, () => (this.beads.length = 0));
  }

  // Предоставленные себе, линии рисуют сами – по памяти, с ошибками.
  dream() {
    const live = this.creatures.filter((c) => c.state === 'live' && !c.leaving && c.alt < 0.5 && !['knot', 'fish'].includes(c.kind) && c.age > 6);
    if (!live.length || !this.memory.length || this.creatures.length > 13) return;
    const artist = live[(Math.random() * live.length) | 0], src = this.memory[(Math.random() * this.memory.length) | 0], a1 = rand(0, 6), a2 = rand(0, 6), amp = rand(0.03, 0.16) * bounds(src).d;
    const k = rand(0.55, 0.95), ang = rand(-0.4, 0.4), cs = Math.cos(ang) * k, sn = Math.sin(ang) * k;
    const pts = src.map((p, i) => { const s = (i / src.length) * 6.283, x = p[0] + Math.sin(s * 2 + a1) * amp, y = p[1] + Math.sin(s * 3 + a2) * amp; return [x * cs - y * sn, x * sn + y * cs, p[2]]; });
    let best = [0, 0], bd = -1;
    for (let i = 0; i < 14; i++) { const x = rand(-6, 6), z = rand(-3.5, 3.5); if (this.edge(x, z) > 0) continue; const d = Math.min(...this.creatures.map((c) => Math.hypot(c.x - x, c.z - z) - c.rad)); if (d > bd) { bd = d; best = [x, z]; } }
    const col = this.ink();
    this.dreaming = { artist, col, t: -1.2, dur: clamp(length(pts) * 0.55, 2, 6), tube: new Tube(this.stage), pts: resample(pts.map((p) => [p[0], p[1], p[2], best[0] + p[0], p[2], best[1] - p[1] / Math.sin(this.stage.el), ...col]), N) };
  }
  cancelDream() { const d = this.dreaming; if (!d) return; d.artist.slave = null; d.tube.dispose(); this.dreaming = null; this.idle = 0; }
  dreamStep(dt) {
    const d = this.dreaming; if (!d) return;
    if (d.artist.dead || d.artist.state !== 'live') return this.cancelDream();
    d.t += dt; const u = clamp(d.t / d.dur, 0, 1), n = Math.max(2, Math.ceil(u * N)), q = d.pts[n - 1], q0 = d.pts[Math.max(0, n - 4)], h = Math.hypot(q[3] - q0[3], q[5] - q0[5]) || 1, back = d.artist.rad * 0.8;
    d.artist.slave = [q[3] - ((q[3] - q0[3]) / h) * back * 0.3, q[5] - 0.3 - ((q[5] - q0[5]) / h) * back * 0.3, (q[3] - q0[3]) / h, (q[5] - q0[5]) / h]; d.artist.target = [q[3], 0, q[5]];
    if (u > 0) this.inkLine(d.tube, d.pts.slice(0, n).map((p) => [p[3], p[5], p[2]]), d.col);
    if (u >= 1) { this.cancelDream(); this.idle = 6; this.birth(assemble(d.pts), d.col, { flat: 0 }); this.ui.act('self'); }
  }
  inkLine(tube, pts, col, thin = 1) {
    const r = resample(pts.length > 1 ? pts : [pts[0], [pts[0][0] + 0.01, pts[0][1], pts[0][2]]], N), p = (this._p = this._p || new Float32Array(N * 3)), w = (this._w = this._w || new Float32Array(N)), c = (this._c = this._c || new Float32Array(N * 3));
    r.forEach((q, i) => { p[i * 3] = q[0]; p[i * 3 + 1] = 0.1; p[i * 3 + 2] = q[1]; w[i] = q[2] * thin; c.set(col, i * 3); });
    tube.update(p, w, c, false, 0.02);
  }

  // --- Руки зрителя ---
  bind() {
    const el = $('#stage');
    el.addEventListener('pointerdown', (e) => { if (e.button) return; try { el.setPointerCapture(e.pointerId); } catch { /* палец уже поднят */ } this.down(e.pointerId, e.clientX, e.clientY); });
    addEventListener('pointermove', (e) => { for (const q of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) this.move(e.pointerId, q.clientX, q.clientY, q.timeStamp); });
    addEventListener('pointerup', (e) => this.up(e.pointerId)); addEventListener('pointercancel', (e) => this.up(e.pointerId, true));
    document.addEventListener('pointerleave', () => (this.cursor.on = false)); el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('resize', () => this.stage.resize()); addEventListener('blur', () => { for (const id of [...this.pens.keys()]) this.up(id, true); });
    addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); this.newSheet(this.stage.w / 2, this.stage.h / 2); }
      if (e.code === 'KeyM') this.ui.toggleSound(); if (e.code === 'KeyF') this.ui.full();
    });
    document.addEventListener('visibilitychange', () => { if (!this.audio.ctx) return; document.hidden ? this.audio.ctx.suspend() : this.audio.ctx.resume(); });
  }
  aim(px, py) { const g = this.stage.hitPlane(px, py), c = this.cursor; if (Math.hypot(px - c.px, py - c.py) > 2) c.still = 0; Object.assign(c, { x: g[0], z: g[1], px, py, on: true }); this.idle = 0; }

  pick(px, py, except, reach = 13) {
    let best = null, bd = 1e9;
    for (const c of this.creatures) {
      if (c === except || c.state !== 'live' || c.leaving) continue;
      const k = 1 / this.stage.unitsPerPx(c.x, c.z);
      for (let i = 0; i < N; i += 2) { const y = c.p[i * 3 + 1]; if (y < -0.1) continue; const q = this.stage.project(c.p[i * 3], y, c.p[i * 3 + 2]), d = Math.hypot(q[0] - px, q[1] - py) - c.r[i] * k; if (d < reach && d < bd) { bd = d; best = { c, i }; } }
    }
    return best;
  }

  down(id, px, py) {
    this.audio.start(); this.aim(px, py); this.cancelDream(); const hit = this.started && this.pick(px, py);
    this.startle();
    if (hit) { this.pens.set(id, { type: 'press', ...hit, px, py, t: this.time }); return; }
    const pen = { type: 'draw', pts: [[px, py, 0.17]], v: 0, len: 0, t: this.time, stamp: performance.now(), tube: new Tube(this.stage), twin: this.sheet.mirror ? new Tube(this.stage) : null, col: rgb(this.sheet.inks[[0, 1, 2, 0, 1, 0, 2][this.births % 7] % this.sheet.inks.length]), snd: this.audio.penStart() };
    this.pens.set(id, pen); this.ui.quiet(true);
  }
  move(id, px, py, stamp = performance.now()) {
    if (!this.pens.size || this.pens.has(id)) this.aim(px, py);
    const pen = this.pens.get(id); if (!pen) return;
    if (pen.type === 'press' && Math.hypot(px - pen.px, py - pen.py) > 6) {
      const c = pen.c; if (c.dead || c.state !== 'live') { this.pens.delete(id); return; }
      pen.type = 'grab'; c.state = 'held'; c.grab = pen.i; c.sway = c.swayV = 0; c.hold = { x: c.x, z: c.z, vx: 0, vz: 0 }; this.audio.poke(c.size, this.pan(c.x, c.z));
    }
    if (pen.type === 'grab') { pen.px = px; pen.py = py; return; }
    if (pen.type !== 'draw') return;
    const l = pen.pts[pen.pts.length - 1], d = Math.hypot(px - l[0], py - l[1]); if (d < 2.5) return;
    const dt = Math.max(4, stamp - pen.stamp); pen.stamp = stamp; pen.len += d;
    // Быстрая рука рисует тонко, медленная – тяжело.
    const v = (d / dt / Math.min(this.stage.w, this.stage.h)) * 1000; pen.v += (v - pen.v) * 0.18;
    pen.pts.push([px, py, lerp(0.25, 0.115, clamp(pen.v / 2.8, 0, 1))]); if (pen.pts.length > 3000) pen.pts.splice(1, 1);
    pen.snd?.move(1 - py / this.stage.h, clamp(pen.v, 0, 2)); pen.knife = null;
  }
  up(id, cancel) {
    const pen = this.pens.get(id); if (!pen) return; this.pens.delete(id);
    if (pen.type === 'press') { const c = pen.c; if (c.dead) return; c.kick(0, 6, 0, 3); c.wide = 1; c.pulse = 1; c.pulseAt = 0; this.audio.cry(c.contour, c.size, this.pan(c.x, c.z)); this.ripple(c.x, c.z, 0.9); return; }
    if (pen.type === 'grab') {
      const c = pen.c; if (c.dead || c.state !== 'held') return; const o = pen.over && pen.overT > 0.22 && !pen.over.dead && pen.over.state === 'live' ? pen.over : null;
      if (o) return void this.fuse(c, o);
      c.state = 'live'; c.morph = 0.25; c.walking = false; c.start = Math.ceil(this.beat + 0.5); c.moved = true; c.vx = clamp(c.hold.vx, -14, 14) * 0.9; c.vz = clamp(c.hold.vz, -14, 14) * 0.9; c.patience = 0;
      if (Math.hypot(c.vx, c.vz) > 2) c.a = Math.atan2(c.vz, c.vx); return;
    }
    pen.tube.dispose(); pen.twin?.dispose(); pen.snd?.stop(); this.ui.quiet(false); if (cancel) return;
    const twin = !!this.sheet.mirror, flip = (p) => p.map((q) => [this.stage.w - q[0], q[1], q[2]]), box = bounds(pen.pts);
    if (pen.len < 16 || box.d < 12) {
      const q = pen.pts[0], g = this.stage.hitPlane(q[0], q[1]); this.begin(); this.drop(g[0], g[1]); if (twin) this.drop(-g[0], g[1]); this.audio.drop(this.pan(...g)); this.ui.found('bead'); return;
    }
    const cuts = this.started ? this.slashes(pen.pts) : [];
    if (cuts.length) { for (const { c, ix } of cuts) this.shatter(c, ix, 'cut'); if (twin) for (const { c, ix } of this.slashes(flip(pen.pts))) this.shatter(c, ix, 'cut'); return; }
    this.strokeToCreature(pen.pts); if (twin) this.strokeToCreature(flip(pen.pts)); this.begin();
  }

  // Прямой росчерк, прошедший сквозь существо насквозь, – это нож.
  slashes(pts) {
    const a = pts[0], b = pts[pts.length - 1], L = length(pts); if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.94 * L || L < 40) return [];
    const out = [];
    for (const c of this.creatures) {
      if (c.state !== 'live' || c.leaving || c.age < 0.8) continue;
      const q = []; for (let i = 0; i < N; i++) q.push(c.p[i * 3 + 1] < -0.15 ? null : this.stage.project(c.p[i * 3], c.p[i * 3 + 1], c.p[i * 3 + 2]));
      const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]), along = (p) => ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
      let ix = [];
      for (let i = 0; i < (c.closed ? N : N - 1); i++) { const p = q[i], r = q[(i + 1) % N]; if (!p || !r || side(p) > 0 === side(r) > 0) continue; const t = along(p); if (t > 0 && t < 1) ix.push(i); }
      ix = ix.filter((v, i) => !i || v - ix[i - 1] > 4); if (!c.closed) ix = ix.filter((v) => v > 5 && v < N - 6);
      if (ix.length > 5) ix = ix.filter((_, i) => i % Math.ceil(ix.length / 5) === 0);
      if (ix.length) out.push({ c, ix });
    }
    return out;
  }

  // --- Кадр ---
  frame(now) {
    requestAnimationFrame(this.frame); const raw = (now - this.last) / 1000; this.last = now; const dt = clamp(raw, 0.001, 0.05);
    if (raw > 0.024 && raw < 0.2) { if (++this.slow > 90 && this.stage.dpr > 1) { this.stage.dpr = Math.max(1, this.stage.dpr - 0.5); this.stage.resize(); this.slow = 0; } } else this.slow = Math.max(0, this.slow - 0.5);
    this.step(dt); this.draw(dt);
  }
  step(dt) {
    this.time += dt; this.beat += (dt * this.sheet.bpm) / 60; this.idle += dt; this.cursor.still += dt; const st = this.stage;
    const due = this.timers.filter((t) => t.t <= this.time); if (due.length) { this.timers = this.timers.filter((t) => t.t > this.time); for (const t of due) t.fn(); }
    if (!this.drawing) { st.tilt += (this.tiltTo - st.tilt) * Math.min(1, dt * 1.7); if (this.tiltTo && st.tilt > 0.999) st.tilt = 1; const m = this.sheet.mirror ? 0 : (this.cursor.px / st.w) * 2 - 1; st.par[0] += (m - st.par[0]) * Math.min(1, dt * 1.5); }
    st.place();
    for (const pen of this.pens.values()) if (pen.type === 'grab') {
      const c = pen.c, g = st.hitPlane(pen.px, pen.py, Math.max(1.7, c.size * 0.75)), h = c.hold; h.vx += ((g[0] - h.x) / dt - h.vx) * 0.25; h.vz += ((g[1] - h.z) / dt - h.vz) * 0.25; h.x = g[0]; h.z = g[1];
      const hit = this.pick(pen.px, pen.py, c, 26) || this.touching(c); const was = pen.over; pen.over = hit ? hit.c : null; pen.overT = pen.over && pen.over === was ? (pen.overT || 0) + dt : 0; if (pen.over) { pen.over.wide = Math.max(pen.over.wide, 0.9); if (Math.random() < dt * 7) { pen.over.pulse = 0.8; pen.over.pulseAt = 0; c.pulse = 0.8; c.pulseAt = 0; } }
    }
    for (const c of [...this.creatures]) { if (c.state === 'ink') this.inkLetter(c, dt); else c.update(dt); }
    for (const c of this.creatures) if (c.dead) { this.tubes.get(c).dispose(); this.tubes.delete(c); }
    this.creatures = this.creatures.filter((c) => !c.dead);
    const G = 20 * this.sheet.g;
    for (const b of this.beads) {
      b.age += dt; b.vy -= G * dt; b.y += b.vy * dt; b.x += b.vx * dt; b.z += b.vz * dt; b.squash += (1 - b.squash) * Math.min(1, dt * 12);
      if (b.y < b.r) { b.y = b.r; if (b.vy < -1.5) { this.audio.drop(this.pan(b.x, b.z), clamp(-b.vy / 9, 0.1, 0.8)); if (b.vy < -5) this.ripple(b.x, b.z, 0.35); b.squash = 0.65; } b.vy = b.vy < -1 ? -b.vy * 0.55 : 0; b.vx *= 0.7; b.vz *= 0.7; }
    }
    this.beads = this.beads.filter((b) => !b.taken);
    if (this.started && this.idle > 15 && !this.dreaming && !this.pens.size) { this.idle = 7; this.dream(); } this.dreamStep(dt);
    if ((this.cn = (this.cn || 0) + dt) > 0.4) { this.cn = 0; this.audio.setCrowd(this.creatures.filter((c) => c.state === 'live').length); }
    this.ui.tick(dt);
  }
  touching(c) { for (let i = 0; i < N; i += 16) { const q = this.stage.project(c.p[i * 3], c.p[i * 3 + 1], c.p[i * 3 + 2]), h = this.pick(q[0], q[1], c, 2); if (h) return h; } return null; }
  inkLetter(c, dt) {
    c.age += dt;
    if (!c.awake) { // пока никто не трогает, одна буква иногда подглядывает
      c.lid = 0; if (this.time > 2.6) { const n = Math.floor((this.time - 2.6) / 3.4), t = (this.time - 2.6) % 3.4, l = this.creatures.filter((o) => o.letter); if (l[(n * 5 + 2) % l.length] === c) { c.eyeP = c.node(c.head); c.eyeR = c.r[0]; c.lid = clamp(Math.min(t * 6, (1.5 - t) * 6), 0, 1) * 0.85; const h = Math.hypot(this.cursor.x - c.x, 3, this.cursor.z - c.z); c.look = [(this.cursor.x - c.x) / h, 3 / h, (this.cursor.z - c.z) / h]; } } return;
    }
    // Чернильные буквы расступаются перед пером.
    const mx = c.x - this.cursor.x, mz = c.z - this.cursor.z, md = Math.hypot(mx, mz) || 1, push = this.drawing ? clamp(2 - md, 0, 2) * 20 : 0;
    c.ox = c.ox ?? c.x; c.oz = c.oz ?? c.z; c.vx += ((mx / md) * push + (c.ox - c.x) * 6 - c.vx * 5) * dt; c.vz += ((mz / md) * push + (c.oz - c.z) * 6 - c.vz * 5) * dt;
    const sx = c.vx * dt, sz = c.vz * dt; c.x += sx; c.z += sz; for (let i = 0; i < N; i++) { c.p[i * 3] += sx; c.p[i * 3 + 2] += sz; }
    c.face(dt); const dx = this.cursor.x - c.eyeP[0], dz = this.cursor.z - c.eyeP[2], h = Math.hypot(dx, 2.2, dz); c.look = [dx / h, 2.2 / h, dz / h];
  }
  draw(dt) {
    const st = this.stage;
    for (const c of this.creatures) {
      const t = this.tubes.get(c); t.update(c.p, c.r, c.col, c.closed, c.state === 'ink' ? 0 : c.flat); st.creatureEyes(c);
      if (c.state !== 'ink' && c.state !== 'toss') for (let i = 0; i < N; i += 3) { const y = c.p[i * 3 + 1] - c.r[i]; if (y < 0.7 && y > -0.35) st.contact(c.p[i * 3], c.p[i * 3 + 2], c.r[i], y, c.flat); }
      if (c.state === 'live' && c.flat >= 1) for (let i = (this.fn = ((this.fn || 0) + 1) % 3); i < N; i += 3) { const y = c.p[i * 3 + 1] - c.r[i]; if (y < 0.05 && y > -0.3) st.stamp(c.p[i * 3], c.p[i * 3 + 2], c.r[i] * 0.55); }
    }
    for (const pen of this.pens.values()) if (pen.type === 'draw') {
      if (pen.knife === null || pen.knife === undefined) pen.knife = this.started && pen.pts.length > 3 && this.slashes(pen.pts).length > 0;
      const g = pen.pts.map((p) => [...st.hitPlane(p[0], p[1]), p[2]]), col = pen.knife ? [1, 1, 1] : pen.col; this.inkLine(pen.tube, g, col, pen.knife ? 0.28 : 1); if (pen.twin) this.inkLine(pen.twin, g.map((q) => [-q[0], q[1], q[2]]), col, pen.knife ? 0.28 : 1);
    }
    st.setBeads(this.beads); st.render(dt, this.cursor);
  }
}

try { window.__world = new World(); } catch (e) { console.error(e); $('#fail').hidden = false; }
