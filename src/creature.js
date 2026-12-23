// Существо = линия из N узлов. Вид задаёт целевую позу в каждый момент такта,
// а узлы тянутся к ней пружинами – отсюда мягкость и живая инерция.
import { classify, resample, smooth, bounds, centroid, pca, rotate, shift, scale, corners, length, clamp, lerp, crossings, rose } from './shape.js';

export const N = 96;
const TAU = Math.PI * 2;
const ease = (t) => t * t * (3 - 2 * t);
const frac = (x) => x - Math.floor(x);
const q4 = (x, d) => Math.round(x * d) / d;

// --- Виды ------------------------------------------------------------------
// cyc – длительность цикла в долях; prep – разбор формы; pose – поза в фазе ph.
export const SPEC = {
  worm: {
    cyc: 2, k: 190,
    prep(c) {
      c.lay(true);
      c.head = N - 1;
      c.events = [[0, 0.95, 1], [0.5, 0.2, 0.45]];
      c.prev = 0;
    },
    pose(c, ph, dt, T) {
      const g = ph < 0.08 ? 0 : ph < 0.5 ? ease((ph - 0.08) / 0.42) : ph < 0.6 ? 1 : 1 - ease((ph - 0.6) / 0.4) ** 1.3;
      const C = c.L * (1 - 0.4 * g);
      c.go(Math.min(Math.abs(g - c.prev) * c.L * 0.2, 0.3));
      c.prev = g;
      const h = (C / Math.PI) * Math.sqrt(4 * Math.max(0, c.L / C - 1));
      for (let i = 0; i < N; i++) {
        const s = i / (N - 1);
        c.put(T, i, (s - 0.5) * C, c.v[i] * 0.7, c.r[i] + h * Math.sin(Math.PI * s) ** 2);
      }
    },
  },
  snake: {
    cyc: 2, k: 170,
    prep(c) {
      c.lay(true);
      c.head = N - 1;
      let runs = 0, last = 0;
      for (let i = 4; i < N; i += 2) {
        const d = c.v[i] - c.v[i - 4], sg = Math.abs(d) < c.H * 0.02 ? last : Math.sign(d);
        if (sg && last && sg !== last) runs++;
        last = sg || last;
      }
      c.waves = clamp((runs + 1) / 2, 1, 6);
      c.C = Math.max(c.W, c.L * 0.45);
      c.A = clamp(c.H / 2, 0.12, 0.9);
      c.events = [[0, 0.8, 0.8], [0.5, 0.3, 0.7]];
    },
    pose(c, ph, dt, T) {
      const lam = c.C / c.waves;
      c.go((lam / (c.cyc * c.beatSec)) * dt * c.gait);
      const up = c.gait < 0.5 ? 0.9 : 0.35;
      for (let i = 0; i < N; i++) {
        const s = i / (N - 1);
        const env = Math.min(1, s * 5 + 0.3) * (1 - 0.45 * s ** 4);
        const y = clamp((s - 0.8) / 0.2, 0, 1) ** 1.5 * up * Math.min(1, c.L * 0.3);
        c.put(T, i, (s - 0.5) * c.C - y * 0.3, c.A * env * Math.sin(TAU * (c.waves * s + ph)), c.r[i] + y);
      }
    },
  },
  walker: {
    cyc: 2, k: 200,
    prep(c) {
      // Концы линии – ступни, середина – голова.
      let p = c.rest;
      const a = p[0], b = p[N - 1];
      p = rotate(shift(p, -a[0], -a[1]), -Math.atan2(b[1] - a[1], b[0] - a[0]));
      let m = 0;
      for (const q of p) m += q[1];
      if (m < 0) p = p.map((q) => [q[0], -q[1], q[2]]);
      const lo = Math.min(p[0][1], ...p.map((q) => q[1]));
      c.u = p.map((q) => q[0]);
      c.v = p.map((q, i) => q[1] - lo * (1 - Math.abs((2 * i) / (N - 1) - 1) ** 6));
      c.span = Math.max(p[N - 1][0], 0.3);
      c.H = Math.max(...c.v);
      c.head = c.v.indexOf(c.H);
      c.events = [[0, 0.1, 1], [0.5, 0.6, 1]];
      c.P = null;
      c.step = -1;
    },
    pose(c, ph, dt, T) {
      const st = ph < 0.5 ? 0 : 1, u = frac(ph * 2);
      const f = c.fwd(), d0 = 0.62 * c.gait;
      const e = ease(clamp(u * 1.15, 0, 1));
      const d = (st ? 1 : -1) * d0 * Math.cos(Math.PI * e);
      const dx = -f[1] * Math.cos(d) + f[0] * Math.sin(d), dz = f[0] * Math.cos(d) + f[1] * Math.sin(d);
      if (!c.P || c.moved) { c.P = [c.x - (dx * c.span) / 2, c.z - (dz * c.span) / 2]; c.step = st; if (st) c.P = [c.x + (dx * c.span) / 2, c.z + (dz * c.span) / 2]; c.moved = false; }
      if (st !== c.step) {
        c.P = st ? [c.P[0] + dx * c.span, c.P[1] + dz * c.span] : [c.P[0] - dx * c.span, c.P[1] - dz * c.span];
        // Дуга с сомкнутыми ступнями всё равно должна куда-то идти.
        c.P[0] += f[0] * 0.25 * c.gait; c.P[1] += f[1] * 0.25 * c.gait;
        c.step = st;
      }
      const ax = st ? c.P[0] - dx * c.span : c.P[0], az = st ? c.P[1] - dz * c.span : c.P[1];
      c.x = ax + (dx * c.span) / 2; c.z = az + (dz * c.span) / 2;
      const arc = Math.sin(Math.PI * e) * c.gait, lam = 0.26 * arc, cs = Math.cos(lam), sn = Math.sin(lam);
      const breathe = 1 + 0.02 * Math.sin(c.w.beat * Math.PI);
      for (let i = 0; i < N; i++) {
        const u0 = c.u[i], v0 = c.v[i] * breathe;
        const a = st ? c.span - u0 : u0;
        let a2 = a * cs - v0 * sn, y = a * sn + v0 * cs;
        const free = st ? 1 - i / (N - 1) : i / (N - 1);
        y += free ** 3 * 0.22 * arc * Math.min(1, c.H);
        const along = st ? c.span - a2 : a2;
        T[i * 3] = ax + dx * along; T[i * 3 + 1] = y + c.r[i]; T[i * 3 + 2] = az + dz * along;
      }
    },
  },
  centipede: {
    cyc: 1, k: 260,
    prep(c) {
      c.lay(false);
      if (c.v[0] + c.v[N - 1] > 0) c.v = c.v.map((x) => -x);
      const lo = Math.min(...c.v);
      c.v = c.v.map((x) => x - lo);
      c.H = Math.max(...c.v, 0.1);
      const feet = [];
      for (let i = 0; i < N; i++) {
        let min = true;
        for (let k = -6; k <= 6; k++) if (c.v[i + k] !== undefined && c.v[i + k] < c.v[i] - 1e-6) min = false;
        if (min && c.v[i] < c.H * 0.55 && (!feet.length || i - feet[feet.length - 1] > 8)) feet.push(i);
      }
      c.feet = feet.length ? feet : [0, N - 1];
      c.sp = c.W / Math.max(1, c.feet.length - 1);
      c.head = c.u[N - 1] > c.u[0] ? N - 1 : 0;
      const top = [...Array(N).keys()].filter((i) => c.v[i] > c.H * 0.6);
      if (top.length) c.head = top.reduce((a, b) => (c.u[b] > c.u[a] ? b : a));
      c.off = (u) => q4(1, 1) * (u / Math.max(c.sp, 0.2)) * 0.25;
      c.events = c.feet.slice(0, 8).map((i, k) => [frac(1 - q4(c.off(c.u[i]), 4)), (k % 5) / 5, 0.75]);
    },
    pose(c, ph, dt, T) {
      const s = clamp(c.sp * 0.32, 0.14, 0.45);
      c.go(((4 * s) / (c.cyc * c.beatSec)) * dt * c.gait);
      for (let i = 0; i < N; i++) {
        const low = 1 - c.v[i] / c.H, fp = frac(ph + c.off(c.u[i]));
        const sw = fp < 0.5 ? 1 - fp * 4 : -1 + (fp - 0.5) * 4;
        const lift = fp > 0.5 ? Math.sin((fp - 0.5) * TAU) : 0;
        c.put(T, i, c.u[i] + sw * s * low * c.gait, 0, c.v[i] + c.r[i] + (lift * 0.42 * low * c.H + 0.06 * c.H * Math.sin(TAU * (fp + 0.2))) * c.gait);
      }
    },
  },
  wheel: {
    cyc: 4, k: 420,
    prep(c) {
      const [cx, cy] = centroid(c.rest);
      const p = shift(c.rest, -cx, -cy);
      c.u = p.map((q) => q[0]); c.v = p.map((q) => q[1]);
      const D = bounds(p).d;
      c.cyc = D < 1.5 ? 2 : D < 3.4 ? 4 : 8;
      // Углы выпуклой оболочки → моменты ударов о пол.
      const hull = convexHull(p);
      const hr = resample(hull, N, true);
      const cs = corners(hr, true, 0.62).sort((a, b) => a.i - b.i).slice(0, 12);
      c.corners = cs.length;
      let land = [];
      if (cs.length >= 2) {
        for (let k = 0; k < cs.length; k++) {
          const a = hr[cs[k].i], b = hr[cs[(k + 1) % cs.length].i];
          land.push(frac((Math.atan2(-(b[0] - a[0]), b[1] - a[1]) + Math.PI / 2) / TAU));
        }
      } else if (cs.length === 1) land = [frac((Math.atan2(hr[cs[0].i][1], hr[cs[0].i][0]) + Math.PI / 2) / TAU)];
      else land = [0];
      land = [...new Set(land)].sort((a, b) => a - b);
      const g = c.cyc * 4, n = land.length, base = land[0];
      const ph = land.map((x) => q4(x - base, g));
      for (let k = 1; k < n; k++) ph[k] = Math.max(ph[k], ph[k - 1] + 1 / g);
      c.land = land.map((x) => (x - base) * TAU);
      c.base = base * TAU;
      c.pk = ph;
      c.events = ph.map((x, k) => [x, frac(0.1 + k * 0.37), k ? 0.75 : 1]);
      if (c.corners < 2) c.events.push([0.5, 0.65, 0.4]);
      c.head = 0;
      c.ang = null;
    },
    pose(c, ph, dt, T) {
      const n = c.pk.length;
      let k = n - 1;
      while (k > 0 && ph < c.pk[k]) k--;
      const p0 = c.pk[k], p1 = k === n - 1 ? 1 : c.pk[k + 1];
      const a0 = c.land[k], a1 = k === n - 1 ? TAU : c.land[k + 1];
      const x = clamp((ph - p0) / (p1 - p0), 0, 1);
      const th = c.base + a0 + (a1 - a0) * (c.corners >= 2 ? 0.25 * x + 0.75 * x ** 2.4 : x);
      let d = c.ang === null ? 0 : th - c.ang;
      if (d < -1) d += TAU;
      c.ang = th;
      const cs = Math.cos(th), sn = Math.sin(th);
      let lo = 1e9, top = -1e9;
      for (let i = 0; i < N; i++) {
        const y = -c.u[i] * sn + c.v[i] * cs;
        if (y - c.r[i] < lo) lo = y - c.r[i];
        if (y > top) { top = y; c.head = i; }
      }
      c.go(clamp(d, 0, 0.5) * -lo);
      for (let i = 0; i < N; i++) {
        const y = -c.u[i] * sn + c.v[i] * cs - lo;
        c.put(T, i, c.u[i] * cs + c.v[i] * sn, -c.lean * y * 0.45, y);
      }
    },
  },
  spring: {
    cyc: 2, k: 300,
    prep(c) {
      let p = c.rest;
      const [cx, cy] = centroid(p);
      const d = (q) => Math.hypot(q[0] - cx, q[1] - cy);
      if (d(p[0]) < d(p[N - 1])) c.flip(), (p = c.rest);
      p = shift(p, -cx, -cy);
      c.u = p.map((q) => q[0]); c.v = p.map((q) => q[1]);
      c.H = clamp(bounds(p).d * 0.62, 0.7, 2.6);
      c.head = N - 1;
      c.events = [[0, 0.15, 1], [0.34, 0.9, 0.5]];
      c.shock = 0.6;
    },
    pose(c, ph, dt, T) {
      const G = c.w.sheet.g;
      let st, y = 0;
      if (ph < 0.12) st = lerp(1, 0.3, ease(ph / 0.12));
      else if (ph < 0.26) st = 0.3;
      else if (ph < 0.36) st = lerp(0.3, 1.35, ease((ph - 0.26) / 0.1));
      else st = lerp(1.35, 1, (ph - 0.36) / 0.64);
      if (ph > 0.33) {
        const t = (ph - 0.33) / 0.67;
        y = 4 * t * (1 - t) * (0.9 + c.H * 0.5) / G * c.gait;
        c.go(((1.1 + c.H * 0.4) / (0.67 * c.cyc * c.beatSec)) * dt * c.gait);
      }
      st = lerp(1 + 0.06 * Math.sin(c.w.beat * 3), st, c.gait);
      for (let i = 0; i < N; i++) {
        const s = i / (N - 1);
        c.put(T, i, c.u[i] + s * 0.12 * c.H, c.v[i], c.r[i] + y + s ** 1.15 * c.H * st);
      }
    },
  },
  fish: {
    cyc: 4, k: 230,
    prep(c) {
      const [a, b] = c.loop || [0.3, 0.9];
      const i0 = Math.round(a * (N - 1)), i1 = Math.max(i0 + 2, Math.round(b * (N - 1)));
      const lc = centroid(c.rest.slice(i0, i1 + 1));
      const tail = [...c.rest.slice(0, i0), ...c.rest.slice(i1 + 1)];
      const tc = tail.length ? centroid(tail) : centroid(c.rest);
      let p = rotate(shift(c.rest, -lc[0], -lc[1]), -Math.atan2(lc[1] - tc[1], lc[0] - tc[0]));
      const bx = bounds(p);
      p = shift(p, -(bx.x0 + bx.x1) / 2, 0);
      c.u = p.map((q) => q[0]); c.v = p.map((q) => q[1]);
      c.W = bx.w; c.H = bx.h;
      c.head = 0;
      let best = -1e9;
      for (let i = i0; i <= i1; i++) { const s = c.u[i] + c.v[i] * 0.7; if (s > best) { best = s; c.head = i; } }
      c.A = clamp(Math.hypot(c.W, c.H) * 0.55 + 0.5, 1, 2.4);
      c.D = Math.max(5, c.A * 3.6);
      c.events = [[0, 0.95, 0.9], [0.5, 0.1, 0.9]];
      c.splash = true;
    },
    pose(c, ph, dt, T) {
      c.go((c.D / (c.cyc * c.beatSec)) * dt * (0.3 + 0.7 * c.gait));
      const A = c.A, k = TAU / c.D;
      for (let i = 0; i < N; i++) {
        const f = TAU * (ph - 0.02) + c.u[i] * k * 0.8;
        const y = A * (Math.sin(f) - 0.12), sl = Math.atan(A * k * Math.cos(f)) * 0.85;
        const back = clamp(0.5 - c.u[i] / c.W, 0, 1);
        c.put(T, i, c.u[i] - Math.sin(sl) * c.v[i], Math.sin(c.w.beat * TAU + c.u[i] * 2) * back * 0.28, y + Math.cos(sl) * c.v[i]);
      }
    },
  },
  butterfly: {
    cyc: 1, k: 300,
    prep(c) {
      const x = crossings(c.rest).filter(([i, j]) => j - i > 10 && j - i < N - 10)[0];
      const o = x ? c.rest[x[0]] : centroid(c.rest);
      let p = shift(c.rest, -o[0], -o[1]);
      p = rotate(p, -pca(p).ang);
      c.u = p.map((q) => q[1]); c.v = p.map((q) => q[0]);
      c.head = x ? x[0] : 0;
      let best = 1e9;
      if (!x) for (let i = 0; i < N; i++) { const d = Math.hypot(c.u[i], c.v[i]); if (d < best) { best = d; c.head = i; } }
      c.events = [[0.5, 0.2, 0.6]];
      c.alt = 2;
      c.seq = 0;
    },
    pose(c, ph, dt, T) {
      const flap = Math.sin(TAU * ph), w = 0.18 + (0.35 + 0.5 * c.gait) * flap;
      c.go(1.9 * dt * (0.15 + 0.85 * c.gait));
      const alt = c.alt + 0.45 * Math.sin(c.w.beat * 0.4 + c.id) - flap * 0.22;
      const cs = Math.cos(w), sn = Math.sin(w);
      for (let i = 0; i < N; i++) {
        const a = Math.abs(c.v[i]);
        c.put(T, i, c.u[i], c.v[i] * cs, alt + a * sn + c.u[i] * 0.25);
      }
    },
  },
  propeller: {
    cyc: 4, k: 420,
    prep(c) {
      const [cx, cy] = centroid(c.rest);
      const p = shift(c.rest, -cx, -cy);
      c.u = p.map((q) => q[0]); c.v = p.map((q) => q[1]);
      const R = p.map((q) => Math.hypot(q[0], q[1])), mx = Math.max(...R);
      let k = 0;
      for (let i = 0; i < N; i++) if (R[i] > mx * 0.7 && R[(i + 1) % N] <= mx * 0.7) k++;
      c.petals = clamp(k, 3, 9);
      c.Rm = mx;
      c.head = 0;
      c.events = Array.from({ length: c.petals }, (_, i) => [i / c.petals, frac(i * 0.29), i ? 0.5 : 0.85]);
      c.hub = true;
      c.spin = 0;
    },
    pose(c, ph, dt, T) {
      c.spin += dt * (2.2 + 1.6 * c.gait);
      c.go(1 * dt * c.gait);
      c.alt = 0.9 + 2 * Math.sin(Math.PI * ph) ** 2 / Math.sqrt(c.w.sheet.g);
      const cs = Math.cos(c.spin), sn = Math.sin(c.spin);
      for (let i = 0; i < N; i++) {
        const a = c.u[i] * cs - c.v[i] * sn, b = c.u[i] * sn + c.v[i] * cs, d = Math.hypot(a, b) / c.Rm;
        c.put(T, i, a, b, c.alt - a * 0.18 + d * d * 0.35 * Math.sin(TAU * ph) + 0.1 * Math.sin(c.spin * c.petals + d * 3));
      }
    },
  },
  coil: {
    cyc: 1, k: 320,
    prep(c) {
      c.lay(false);
      let a = 0;
      c.psi = [0];
      for (let i = 1; i < N; i++) {
        const p = c.rest[Math.max(0, i - 2)], q = c.rest[i - 1], r = c.rest[i];
        const d = Math.atan2(r[1] - q[1], r[0] - q[0]) - Math.atan2(q[1] - p[1], q[0] - p[0]);
        if (i > 2) a += Math.abs(d - TAU * Math.round(d / TAU));
        c.psi.push(a);
      }
      c.psi = smooth(c.psi.map((x) => [x]), 14).map((x) => x[0]);
      c.turns = Math.max(2, a / TAU);
      c.R = clamp(c.H / 2, 0.15, 1.1);
      c.len = Math.max(c.W * 0.9, c.turns * 0.3);
      c.head = N - 1;
      c.events = [[0, 0.3, 0.7], [0.5, 0.8, 0.45]];
    },
    pose(c, ph, dt, T) {
      c.go(((c.len / c.turns / (c.cyc * c.beatSec)) * 0.9 + 0.3) * dt * c.gait);
      for (let i = 0; i < N; i++) {
        const s = i / (N - 1), R = c.R * (1 - 0.55 * s ** 5), a = c.psi[i] - TAU * ph * c.gait;
        c.put(T, i, (s - 0.5) * c.len, Math.cos(a) * R, c.R + Math.sin(a) * R + c.r[i]);
      }
    },
  },
  knot: {
    cyc: 4, k: 200,
    prep(c) {
      const [cx, cy] = centroid(c.rest);
      const p = shift(c.rest, -cx, -cy), d = bounds(p).d / 2;
      c.Rb = clamp(d * 0.62, 0.55, 1.35);
      c.ball = p.map((q, i) => {
        const z = Math.sin(i * 0.31 + 1) * 0.9 + 0.35 * Math.sin(i * 0.67);
        const v = [q[0] / d, q[1] / d, z], l = Math.hypot(...v) || 1, m = 0.72 + 0.28 * Math.sin(i * 0.21) ** 2;
        return v.map((x) => (x / l) * m);
      });
      c.ball = smooth(c.ball, 5);
      c.head = 0;
      c.events = [[0, 0, 0.8], [0.375, 0.4, 0.5], [0.75, 0.2, 0.5]];
      c.roll = 0;
      c.hub = true;
    },
    pose(c, ph, dt, T) {
      const lurch = 0.35 + 1.3 * Math.sin(Math.PI * frac(ph * 2)) ** 2, R = c.Rb * (1 + 0.05 * Math.sin(c.w.beat * TAU));
      const d = 1.25 * lurch * dt * c.gait;
      c.go(d);
      c.roll += d / R;
      for (let i = 0; i < N; i++) {
        const o = c.onBall(c.ball[i], R);
        T[i * 3] = c.x + o[0]; T[i * 3 + 1] = R + 0.12 + o[1]; T[i * 3 + 2] = c.z + o[2];
      }
    },
  },
};

function convexHull(p) {
  const s = p.map((q) => [q[0], q[1], 1]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (l) => { const h = []; for (const q of l) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop(); h.push(q); } h.pop(); return h; };
  return [...half(s), ...half(s.reverse())];
}

let ids = 0;
export class Creature {
  /** pos: N точек [x,y,z] – где линия лежит сейчас; shape: результат classify в мировых единицах. */
  constructor(w, shape, pos, color, cols) {
    this.w = w; this.id = ++ids;
    this.p = new Float32Array(N * 3); this.vel = new Float32Array(N * 3);
    this.T = new Float32Array(N * 3); this.Tp = new Float32Array(N * 3);
    this.r = new Float32Array(N); this.r0 = new Float32Array(N);
    this.col = new Float32Array(N * 3); this.color = color;
    for (let i = 0; i < N; i++) this.col.set(cols ? cols[i] : color, i * 3);
    this.bulges = []; this.fed = 0; this.eyes = 2; this.lid = 0; this.blink = Math.random() * 4;
    this.look = [0, 0, 1]; this.wide = 0; this.pulse = 0; this.pulseAt = 0; this.gait = 0; this.lean = 0;
    this.flat = 0; this.born = w.time; this.age = 0; this.state = 'live'; this.vx = 0; this.vz = 0;
    this.wander = Math.random() * 100; this.patience = 4; this.eyeP = null; this.seedMel = Math.random();
    this.become(shape, pos);
  }

  become(shape, pos) {
    this.kind = shape.kind; this.closed = shape.closed; this.loop = shape.loop; this.rest = shape.pts.map((q) => [...q]);
    this.S = SPEC[this.kind]; this.cyc = this.S.cyc; this.hub = this.splash = false; this.shock = 0; this.alt = 0;
    pos.forEach((q, i) => this.p.set(q, i * 3));
    this.vel.fill(0); this.morph = 0;
    this.measure();
    let x = 0, z = 0;
    for (const q of pos) { x += q[0]; z += q[2]; }
    this.x = x / N; this.z = z / N; this.moved = true;
    const a = pos[0], b = pos[N - 1];
    let dx = b[0] - a[0], dz = (b[2] - a[2]) * 0.45;
    // Направление росчерка – направление движения. Колесо катится туда, куда крутила рука.
    if (this.kind === 'wheel' || this.kind === 'propeller') { dx = -Math.sign(shape.net || 1); dz = 0.15; }
    if (Math.hypot(dx, dz) < 0.05) { dx = Math.random() - 0.5; dz = 0.2; }
    this.a = Math.atan2(dz, dx);
    if (this.kind === 'walker' || this.kind === 'butterfly') this.a = Math.random() < 0.5 ? 0.35 : Math.PI - 0.35;
    this.S.prep(this);
    this.size = bounds(this.rest).d;
    this.rad = this.kind === 'worm' || this.kind === 'snake' ? this.size * 0.33 : this.size * 0.42;
    this.start = Math.ceil(this.w.beat + 1.5) + (this.kind === 'butterfly' ? 0 : 0);
    this.lastPh = -1; this.walking = false;
  }

  measure() {
    this.L = length(this.rest, this.closed);
    this.fat = clamp(bounds(this.rest).d * 0.13 + 0.03, 0.08, 0.34); // короткому обрезку – не толще огрызка карандаша
    for (const q of this.rest) q[2] = Math.min(q[2], this.fat);
    for (let i = 0; i < N; i++) this.r[i] = this.r0[i] = this.rest[i][2];
    const y = this.rest.map((q) => q[1]), lo = Math.min(...y), hi = Math.max(...y);
    // Мелодия – рельеф самой линии: выше на листе – выше звук.
    this.contour = y.map((v) => (v - lo) / Math.max(hi - lo, 0.4));
  }

  lay(byEnds) {
    let p = shift(this.rest, ...centroid(this.rest).map((v) => -v));
    const a = p[0], b = p[N - 1];
    let ang = byEnds ? Math.atan2(b[1] - a[1], b[0] - a[0]) : pca(p).ang;
    p = rotate(p, -ang);
    if (p[N - 1][0] < p[0][0]) p = rotate(p, Math.PI);
    const bx = bounds(p);
    p = shift(p, -(bx.x0 + bx.x1) / 2, byEnds ? -(p[0][1] + p[N - 1][1]) / 2 : 0);
    this.u = p.map((q) => q[0]); this.v = p.map((q) => q[1]);
    this.W = bx.w; this.H = Math.max(bx.h, 0.05);
  }

  flip() {
    this.rest.reverse();
    const rev = (arr, k) => { const c = arr.slice(); for (let i = 0; i < N; i++) for (let j = 0; j < k; j++) arr[i * k + j] = c[(N - 1 - i) * k + j]; };
    rev(this.p, 3); rev(this.col, 3); rev(this.r, 1); rev(this.r0, 1);
  }

  get beatSec() { return 60 / this.w.sheet.bpm; }
  fwd() { return [Math.cos(this.a), Math.sin(this.a)]; }
  go(d) { this.x += Math.cos(this.a) * d; this.z += Math.sin(this.a) * d; }
  put(T, i, f, s, y) {
    const c = this.ca, n = this.sa;
    T[i * 3] = this.x + f * c - s * n; T[i * 3 + 1] = y; T[i * 3 + 2] = this.z + f * n + s * c;
  }
  onBall(v, R) {
    const c = Math.cos(this.roll), s = Math.sin(this.roll);
    const f = v[0] * c + v[1] * s, y = -v[0] * s + v[1] * c;
    return [(f * this.ca - v[2] * this.sa) * R, y * R, (f * this.sa + v[2] * this.ca) * R];
  }
  node(i) { return [this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]]; }
  mid() {
    let x = 0, y = 0, z = 0;
    for (let i = 0; i < N; i += 4) { x += this.p[i * 3]; y += this.p[i * 3 + 1]; z += this.p[i * 3 + 2]; }
    return [x / 24, y / 24, z / 24];
  }

  kick(x, y, z, rnd = 0) { // толчок с плавной волной вдоль тела
    const a = Math.random() * 7, b = Math.random() * 7;
    for (let i = 0; i < N; i++) {
      const s = (i / N) * TAU, u = Math.sin(s + a) * rnd * 0.5, v = Math.sin(s * 2 + b) * rnd * 0.5;
      this.vel[i * 3] += x + u; this.vel[i * 3 + 1] += y + v; this.vel[i * 3 + 2] += z + u * 0.6 - v * 0.6;
    }
  }

  feed(color) {
    this.bulges.push({ s: 0, color });
    this.wide = 1;
  }

  /** Главный шаг: решение, поза, физика узлов. */
  update(dt) {
    const w = this.w;
    this.age += dt; this.morph += dt;
    if (this.state === 'ink') return; // ещё просто чернила
    if (this.state === 'toss') {
      for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) this.p[i * 3 + k] += this.vel[i * 3 + k] * dt;
      this.flat = Math.min(1, this.flat + dt * 6); this.wide = 1;
      if (this.age - this.tossAt > 2.2) this.dead = true;
      return;
    }
    this.flat = Math.min(1, this.flat + dt * 2.2);
    if (this.state === 'live') this.think(dt);
    this.ca = Math.cos(this.a); this.sa = Math.sin(this.a);

    const T = this.T, Tp = this.Tp;
    Tp.set(T);
    if (this.state === 'live') {
      // Все циклы привязаны к общему такту: любая компания существ – оркестр.
      const rel = (w.beat - this.start) / this.cyc;
      if (!this.walking && !this.wantRest && w.beat >= this.start && this.morph > 0.6) { this.start = Math.round(w.beat); this.walking = true; this.lastPh = -1e-6; }
      let ph = 0;
      if (this.walking) {
        ph = (w.beat - this.start) / this.cyc;
        if (ph >= 1 && this.wantRest) { this.walking = false; this.start = 0; ph = 0; }
        ph = Math.max(0, ph);
        const prev = this.lastPh, now = this.walking ? ph : 0;
        if (this.walking) for (const e of this.events) {
          // Число переходов через момент события между кадрами.
          const n = Math.floor(now - e[0]) - Math.floor(prev - e[0]);
          if (n > 0) this.hit(e, frac(now - e[0]) * this.cyc * this.beatSec);
        }
        this.lastPh = now;
        ph = frac(ph);
      }
      const g = this.walking ? 1 : 0;
      this.gait += (g - this.gait) * Math.min(1, dt * 5);
      this.S.pose(this, this.walking ? ph : 0, dt, T);
    } else if (this.state === 'held') this.hang(T, dt);
    else if (this.state === 'eaten') this.wrap(T);
    if (this.morph <= dt * 1.5) Tp.set(T);

    // Пружины. После превращения жёсткость нарастает от головы к хвосту – линия «встаёт».
    const K = this.S.k, steps = dt > 0.012 ? 2 : 1, h = dt / steps, floor = !this.splash && this.state !== 'eaten';
    for (let i = 0; i < N; i++) {
      const far = this.kind === 'wheel' || this.closed ? 0.3 : Math.abs(i - this.head) / N;
      const wake = clamp((this.morph - far * 0.55) / 0.9, 0, 1);
      let k = K * (0.02 + 0.98 * wake * wake), z = 0.62;
      if (this.state === 'held') { k = 40 + 260 * Math.exp(-Math.abs(i - this.grab) * 0.05); z = 0.35; }
      if (this.state === 'eaten') { k = 60; z = 0.6; }
      const c = 2 * Math.sqrt(k) * z;
      for (let a = 0; a < 3; a++) {
        const j = i * 3 + a, tv = clamp((T[j] - Tp[j]) / dt, -12, 12) * wake;
        for (let s = 0; s < steps; s++) {
          this.vel[j] += (k * (T[j] - this.p[j]) + c * (tv - this.vel[j])) * h;
          this.p[j] += this.vel[j] * h;
        }
      }
      if (floor && this.p[i * 3 + 1] < this.r[i] * 0.9) { this.p[i * 3 + 1] = this.r[i] * 0.9; if (this.vel[i * 3 + 1] < 0) this.vel[i * 3 + 1] *= -0.25; }
      if (!isFinite(this.p[i * 3])) { this.p[i * 3] = T[i * 3]; this.p[i * 3 + 1] = T[i * 3 + 1]; this.p[i * 3 + 2] = T[i * 3 + 2]; this.vel.fill(0); }
    }

    // Толщина: пульс ноты бежит по телу, съеденная точка видна комком.
    this.pulse = Math.max(0, this.pulse - dt * 2.6); this.pulseAt += dt * 1.9;
    for (const b of this.bulges) {
      b.s += dt / (this.beatSec * 3);
      if (b.s >= 1 && !b.done) { b.done = true; this.stain(b.color); }
    }
    this.bulges = this.bulges.filter((b) => !b.done);
    for (let i = 0; i < N; i++) {
      const s = Math.abs(i - this.head) / N;
      let m = 1 + 0.32 * this.pulse * Math.exp(-(((s - this.pulseAt) * 7) ** 2));
      for (const b of this.bulges) m += 0.95 * Math.exp(-(((s - b.s * 0.45) * 17) ** 2)) * Math.min(1, b.s * 6);
      this.r[i] += (this.r0[i] * m - this.r[i]) * Math.min(1, dt * 30);
    }
    this.face(dt);
  }

  stain(color) {
    this.fed++;
    const c = clamp(this.head < N / 2 ? this.head + N * 0.45 : this.head - N * 0.45, 6, N - 7) + ((this.fed * 13) % 24) - 12;
    for (let i = 0; i < N; i++) {
      if (Math.abs(i - c) < 3.2) this.col.set(color, i * 3);
      this.r0[i] = Math.min(this.r0[i] * 1.09, this.fat);
    }
    if (this.fed >= 4) this.w.later(this.beatSec, () => this.w.split(this));
  }

  hit(e, late) {
    const w = this.w;
    if (this.leaveT > 6) return;
    if (this.kind === 'butterfly') { this.seq++; e = [0, frac(this.seq * 0.23), e[2]]; if (this.seq % 4 === 3) return; }
    const deg = e[1], h = this.contour[clamp(Math.round(deg * (N - 1)), 0, N - 1)];
    this.pulse = e[2]; this.pulseAt = 0; this.wide = Math.max(this.wide, e[2] * 0.45);
    w.audio.voice(this.kind, h, this.size, e[2] * (this.leaving ? 0.5 : 1), w.pan(this.x, this.z), late, this);
    let x = this.x, z = this.z;
    if (this.kind === 'walker' && this.P) { [x, z] = this.P; }
    if (this.splash) { const u = this.W * (e[0] ? 0.4 : 0.5); x += Math.cos(this.a) * u; z += Math.sin(this.a) * u; }
    const air = this.kind === 'butterfly' || this.kind === 'propeller';
    w.ripple(x, z, e[2] * (air ? 0.25 : this.splash ? 1.3 : 0.7) * clamp(this.size / 2.4, 0.45, 1.3));
    if (this.shock || (this.kind === 'wheel' && this.corners >= 2 && this.size > 2.6)) w.shock(this, e[2] * 0.5);
  }

  think(dt) {
    const w = this.w;
    this.x += this.vx * dt; this.z += this.vz * dt;
    if (this.vx || this.vz) { if (this.P) { this.P[0] += this.vx * dt; this.P[1] += this.vz * dt; } const d = Math.exp(-dt * 3.2); this.vx *= d; this.vz *= d; if (Math.hypot(this.vx, this.vz) < 0.05) this.vx = this.vz = 0; }
    let rest = false, target = null;
    const f = this.fwd();
    let sx = f[0], sz = f[1];
    this.wander += dt * 0.35;
    const wn = Math.sin(this.wander * 1.7 + this.id) + Math.sin(this.wander * 0.73 + this.id * 2.1);
    sx += -f[1] * wn * 0.35; sz += f[0] * wn * 0.35 - f[1] * 0.35;

    if (this.slave) {
      const k = Math.min(1, dt * 6);
      this.x += (this.slave[0] - this.x) * k; this.z += (this.slave[1] - this.z) * k; this.moved = true;
      sx = this.slave[2]; sz = this.slave[3];
    } else if (this.leaving) {
      this.leaveT = (this.leaveT || 0) + dt;
      const d = Math.hypot(this.x, this.z) || 1;
      sx = this.x / d + f[0] * 0.3; sz = Math.min((this.z / d) * 0.6, 0) - 0.12;
      if (w.outside(this.x, this.z, 1.35) || this.leaveT > 20) this.dead = true;
      const run = Math.min(3.4, this.leaveT) * dt;
      if (this.leaveT > 1.2) { this.x += (sx * run); this.z += (sz * run); if (this.P) { this.P[0] += sx * run; this.P[1] += sz * run; } }
    } else {
      // Еда, любопытство, свои, чужие, край листа – в этом порядке важности.
      let food = null, fd = 8;
      if (this.kind !== 'knot') for (const b of w.beads) { const d = Math.hypot(b.x - this.x, b.z - this.z); if (d < fd && !b.taken) { fd = d; food = b; } }
      if (this.kind === 'knot') {
        for (const o of w.creatures) {
          if (o === this || o.kind === 'knot' || o.state !== 'live' || o.leaving || o.age < 5 || o.alt > 1) continue;
          const d = Math.hypot(o.x - this.x, o.z - this.z);
          if (d < fd) { fd = d; food = o; }
        }
        if (food && fd < this.Rb + Math.min(food.size * 0.28, 0.7) && this.age > 2.5) w.swallow(this, food);
      }
      if (food) {
        const d = fd || 1;
        sx = (food.x - this.x) / d + f[0] * 0.2; sz = (food.z - this.z) / d + f[1] * 0.2;
        target = [food.x, 0.2, food.z];
        if (this.kind !== 'knot') {
          const h = this.node(this.head);
          if (Math.min(Math.hypot(h[0] - food.x, h[2] - food.z), fd * 1.6) < 0.75 + this.r[this.head]) w.eat(this, food);
        }
      } else {
        const cur = w.cursor;
        if (cur.still > 0.7 && cur.on && this.patience > 0 && !w.drawing) {
          const dx = cur.x - this.x, dz = cur.z - this.z, d = Math.hypot(dx, dz);
          if (d < 5.5) {
            sx = dx / d; sz = dz / d;
            if (d < 1 + this.rad) { rest = true; this.patience -= dt; }
          }
        } else this.patience = Math.min(4, this.patience + dt * 0.25);
        let mate = null, md = 6;
        for (const o of w.creatures) {
          if (o === this || o.state !== 'live') continue;
          const dx = this.x - o.x, dz = this.z - o.z, d = Math.hypot(dx, dz) || 0.01, need = (this.rad + o.rad) * 1.05 + 0.2;
          if (d < need && Math.abs(this.alt - o.alt) < 1.2) { 
            const s = 1 - d / need; sx += (dx / d) * s * 3; sz += (dz / d) * s * 3;
            // Телом тоже отжимаем: тесная компания расступается.
            const m = s * 1.5 * dt; this.x += (dx / d) * m; this.z += (dz / d) * m; if (this.P) { this.P[0] += (dx / d) * m; this.P[1] += (dz / d) * m; }
          }
          if (o.kind === this.kind && d < md && f[0] * -dx + f[1] * -dz > 0) { md = d; mate = o; }
          if (o.kind === 'knot' && d < 4) { sx += (dx / d) * 1.2; sz += (dz / d) * 1.2; target = [o.x, 0.8, o.z]; this.wide = Math.max(this.wide, 0.5); }
        }
        if (mate) { // родня ходит гуськом
          const g = mate.fwd(), tx = mate.x - g[0] * (mate.rad + this.rad), tz = mate.z - g[1] * (mate.rad + this.rad);
          const d = Math.hypot(tx - this.x, tz - this.z) || 1;
          sx += ((tx - this.x) / d) * 0.7; sz += ((tz - this.z) / d) * 0.7;
        }
      }
      const e = w.edge(this.x, this.z, this.rad);
      if (e > 0) {
        const d = Math.hypot(this.x, this.z) || 1, m = e * 1.8 * dt; this.x -= (this.x / d) * m; this.z -= (this.z / d) * m; if (this.P) { this.P[0] -= (this.x / d) * m; this.P[1] -= (this.z / d) * m; }
        sx -= (this.x / d) * e * 4; sz -= (this.z / d) * e * 4; }
    }
    this.wantRest = rest;
    this.target = target;
    let da = Math.atan2(sz, sx) - this.a;
    da -= TAU * Math.round(da / TAU);
    const turn = clamp(da * 1.8, -1, 1) * (this.kind === 'wheel' ? 0.9 : this.kind === 'walker' ? 1.1 : 1.35);
    if (this.morph > 0.8) this.a += turn * dt;
    this.lean += (turn - this.lean) * Math.min(1, dt * 4);
  }

  hang(T, dt) {
    const h = this.hold, cam = this.w.cam;
    // Линия свисает с пальца, сохраняя форму, и раскачивается.
    const g = this.rest[this.grab], c = centroid(this.rest);
    const want = -Math.PI / 2 - Math.atan2(c[1] - g[1], c[0] - g[0]);
    this.sway = this.sway || 0; this.swayV = this.swayV || 0;
    this.swayV += (-this.sway * 26 - this.swayV * 2.6 - clamp(h.vx, -20, 20) * 0.9) * dt;
    this.sway = clamp(this.sway + this.swayV * dt, -1.4, 1.4);
    const near = Math.hypot(c[0] - g[0], c[1] - g[1]) < 0.15 ? 0 : want;
    const cs = Math.cos(near + this.sway), sn = Math.sin(near + this.sway), up = Math.max(1.7, this.size * 0.75);
    for (let i = 0; i < N; i++) {
      const x = this.rest[i][0] - g[0], y = this.rest[i][1] - g[1];
      const a = x * cs - y * sn, b = x * sn + y * cs;
      T[i * 3] = h.x + cam.right.x * a; T[i * 3 + 1] = Math.max(0.15, up + b); T[i * 3 + 2] = h.z + cam.right.z * a;
    }
    const m = this.mid(); this.x = m[0]; this.z = m[2];
    this.wide = Math.max(this.wide, 0.8);
  }

  wrap(T) {
    const k = this.by;
    if (!k || k.dead || k.kind !== 'knot') { this.w.free(this); return; }
    const R = k.Rb + 0.1, turnsN = clamp(this.L / (TAU * R), 0.5, 2.2) * TAU, t = this.id * 1.7;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * turnsN + t, v = [Math.cos(a), Math.sin(a) * Math.cos(t), Math.sin(a) * Math.sin(t) + 0.15 * Math.sin(a * 3)];
      const o = k.onBall(v, R);
      T[i * 3] = k.x + o[0]; T[i * 3 + 1] = k.Rb + 0.12 + o[1]; T[i * 3 + 2] = k.z + o[2];
    }
    this.x = k.x; this.z = k.z; this.wide = 1;
  }

  // Глаза: где сидят, куда смотрят, моргают ли.
  face(dt) {
    const w = this.w, i = this.head;
    let e = this.node(i), r = this.r[i];
    if (this.hub) e = [this.x, 0, this.z];
    if (this.kind === 'propeller' && this.state === 'live') { let y = 0; for (let k = 0; k < N; k += 6) y += this.p[k * 3 + 1]; e[1] = y / 16 + r; }
    else if (this.kind === 'knot') e[1] = this.Rb * 1.05;
    else if (this.hub) e = this.mid();
    if (!this.eyeP) this.eyeP = e;
    const k = this.kind === 'wheel' ? Math.min(1, dt * 14) : Math.min(1, dt * 40);
    for (let a = 0; a < 3; a++) this.eyeP[a] += (e[a] - this.eyeP[a]) * k;
    this.eyeR = r;
    this.wide = Math.max(0, this.wide - dt * 1.3);
    this.blink -= dt;
    if (this.blink < 0) this.blink = 1.5 + Math.random() * 4.5;
    const open = this.blink < 0.14 ? Math.abs(this.blink / 0.07 - 1) : 1;
    const birth = clamp((this.age - (this.eyeDelay ?? 0.12)) * 5, 0, 1);
    this.lid = birth * open;
    let t = this.target;
    const c = w.cursor;
    if (!t && c.on && (this.age < 3.5 || c.still < 1.5 || this.wantRest)) t = [c.x, 0.3, c.z];
    if (this.age < 2.2 && !this.leaving) t = [w.cam.pos.x, w.cam.pos.y, w.cam.pos.z];
    let d = t ? [t[0] - this.eyeP[0], t[1] - this.eyeP[1], t[2] - this.eyeP[2]] : [this.ca * 1 + w.cam.dir.x * 0.4, 0.15, this.sa + 0.5];
    const l = Math.hypot(...d) || 1;
    // Взгляд всегда немного доворачивается к зрителю, чтобы зрачки читались.
    const v = [w.cam.pos.x - this.eyeP[0], w.cam.pos.y - this.eyeP[1], w.cam.pos.z - this.eyeP[2]], vl = Math.hypot(...v);
    d = d.map((x, a) => (x / l) * 0.62 + v[a] / vl); const l2 = Math.hypot(...d) || 1;
    for (let a = 0; a < 3; a++) this.look[a] += (d[a] / l2 - this.look[a]) * Math.min(1, dt * 9);
  }
}

// --- Превращения -----------------------------------------------------------

/** Разрезать существо по списку индексов узлов → массив заготовок. */
export function cutPieces(c, cuts) {
  cuts = [...new Set(cuts)].sort((a, b) => a - b);
  const ix = [...Array(N).keys()], parts = [];
  if (c.closed) {
    const k = cuts.length;
    for (let j = 0; j < k; j++) {
      const a = cuts[j], b = cuts[(j + 1) % k] + (j + 1 >= k ? N : 0);
      parts.push(Array.from({ length: b - a + 1 }, (_, m) => (a + m) % N));
    }
  } else {
    let a = 0;
    for (const b of cuts) { parts.push(ix.slice(a, b + 1)); a = b + 1; }
    parts.push(ix.slice(a));
  }
  return parts.filter((p) => p.length > 3).map((p) => {
    const rows = p.map((i) => [c.rest[i][0], c.rest[i][1], c.r0[i], ...c.node(i), c.col[i * 3], c.col[i * 3 + 1], c.col[i * 3 + 2]]);
    return { rows, L: length(rows) };
  });
}

/** Из заготовки (u,v,w,x,y,z,r,g,b) собрать данные для Creature. */
export function assemble(rows, force) {
  const s = classify(rows.map((q) => [q[0], q[1], q[2]]), N);
  const kind = force || s.kind, closed = force ? ['wheel', 'butterfly', 'propeller'].includes(force) : s.closed;
  if (s.trim) { const m = resample(rows, 96); rows = m.slice(s.trim[0], s.trim[1] + 1); }
  const all = resample(rows, N, closed);
  const [cx, cy] = centroid(all);
  return {
    shape: { ...s, kind, closed, pts: all.map((q) => [q[0] - cx, q[1] - cy, q[2]]) },
    pos: all.map((q) => [q[3], q[4], q[5]]), cols: all.map((q) => [q[6], q[7], q[8]]),
  };
}

/** Срастить две линии в одну. */
export function splice(a, b) {
  const row = (c, i) => [c.rest[i][0], c.rest[i][1], c.r0[i], ...c.node(i), c.col[i * 3], c.col[i * 3 + 1], c.col[i * 3 + 2]];
  const rows = (c) => [...Array(N).keys()].map((i) => row(c, i));
  let A = rows(a), B = rows(b), force = null;
  const loops = (c) => (c.kind === 'wheel' ? 1 : c.kind === 'butterfly' ? 2 : c.kind === 'propeller' ? c.petals : 0);
  const n = loops(a) + loops(b);
  if (loops(a) && loops(b)) {
    if (n === 2) { // кольцо + кольцо = восьмёрка
      const turnTo = (r, right) => {
        const [cx, cy] = centroid(r);
        r = r.map((q) => [q[0] - cx, q[1] - cy, ...q.slice(2)]);
        let m = 0;
        r.forEach((q, i) => { if ((right ? 1 : -1) * q[0] > (right ? 1 : -1) * r[m][0]) m = i; });
        r = [...r.slice(m), ...r.slice(0, m), r[m]];
        const o = r[0];
        return r.map((q) => [q[0] - o[0], q[1] - o[1], ...q.slice(2)]);
      };
      const area = (r) => r.reduce((s, q, i) => { const p = r[(i + 1) % r.length]; return s + q[0] * p[1] - p[0] * q[1]; }, 0);
      A = turnTo(A, true); B = turnTo(B, false);
      if (area(A) < 0) A.reverse();
      if (area(B) > 0) B.reverse();
      force = 'butterfly';
      return fit([...A, ...B], force);
    }
    const k = Math.min(n, 9), R = clamp((a.size + b.size) * 0.42, 0.9, 2.2);
    const all = resample([...A, ...B].map((q) => [q[3], q[4], q[5], ...q]), N, false, 3).map((q) => q.slice(3));
    const f = rose(k, R, 0.14);
    const out = f.map((q, i) => [q[0], q[1], all[i][2], ...all[i].slice(3)]);
    return { ...assemble(out, 'propeller'), petals: k };
  }
  if (a.closed && !b.closed) { [A, B] = [B, A]; [a, b] = [b, a]; }
  const end = A[N - 1], tan = Math.atan2(end[1] - A[N - 5][1], end[0] - A[N - 5][0]);
  let bend;
  if (b.closed) { force = 'fish'; bend = Math.PI / 2; }
  else if (a.kind === 'snake' || b.kind === 'snake') bend = 0;
  else {
    let t = 0;
    for (let i = 8; i < N; i += 8) t += Math.sign((A[i][0] - A[i - 8][0]) * ((A[i + 6] || A[N - 1])[1] - A[i][1]) - (A[i][1] - A[i - 8][1]) * ((A[i + 6] || A[N - 1])[0] - A[i][0]));
    bend = (t > 0 ? -1 : 1) * 2;
  }
  const bt = Math.atan2(B[4][1] - B[0][1], B[4][0] - B[0][0]), o = B[0], ang = tan + bend - bt, cs = Math.cos(ang), sn = Math.sin(ang);
  B = B.map((q) => { const x = q[0] - o[0], y = q[1] - o[1]; return [end[0] + x * cs - y * sn, end[1] + x * sn + y * cs, ...q.slice(2)]; });
  const LA = length(A), LB = length(B);
  const res = fit([...A, ...B.slice(1)], force);
  if (force === 'fish') res.shape.loop = [LA / (LA + LB), 1];
  return res;
}

function fit(rows, force) {
  const d = bounds(rows).d, k = Math.min(1, 4.4 / d);
  return assemble(rows.map((q) => [q[0] * k, q[1] * k, ...q.slice(2)]), force);
}
