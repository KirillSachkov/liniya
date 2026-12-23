// Геометрия линии: по форме штриха решаем, каким существом он станет.
// Точка штриха – [x, y, w]: координаты (y вверх) и толщина.

const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const wrap = (a) => a - TAU * Math.round(a / TAU);

export function length(p, closed = false) {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += dist(p[i - 1], p[i]);
  if (closed) l += dist(p[p.length - 1], p[0]);
  return l;
}

// Равномерная перевыборка по длине; работает для точек любой размерности.
// metric – сколько первых координат участвует в длине.
export function resample(p, n, closed = false, metric = 2) {
  const src = closed ? [...p, p[0]] : p;
  const acc = [0];
  for (let i = 1; i < src.length; i++) {
    let s = 0;
    for (let k = 0; k < metric; k++) s += (src[i][k] - src[i - 1][k]) ** 2;
    acc.push(acc[i - 1] + Math.sqrt(s));
  }
  const L = acc[acc.length - 1] || 1e-6;
  const out = [];
  let j = 1;
  for (let i = 0; i < n; i++) {
    const t = (L * i) / (closed ? n : n - 1);
    while (j < src.length - 1 && acc[j] < t) j++;
    const seg = acc[j] - acc[j - 1] || 1e-6;
    const f = clamp((t - acc[j - 1]) / seg, 0, 1);
    out.push(src[j].map((v, k) => lerp(src[j - 1][k], v, f)));
  }
  return out;
}

export function smooth(p, times = 1, closed = false) {
  for (let t = 0; t < times; t++) {
    const n = p.length;
    p = p.map((q, i) => {
      if (!closed && (i === 0 || i === n - 1)) return q;
      const a = p[(i - 1 + n) % n];
      const b = p[(i + 1) % n];
      return q.map((v, k) => v * 0.5 + (a[k] + b[k]) * 0.25);
    });
  }
  return p;
}

export function bounds(p) {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const q of p) {
    x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]);
    y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
  }
  return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0, d: Math.hypot(x1 - x0, y1 - y0) };
}

export const centroid = (p) => {
  let x = 0, y = 0;
  for (const q of p) { x += q[0]; y += q[1]; }
  return [x / p.length, y / p.length];
};

export function pca(p) {
  const [cx, cy] = centroid(p);
  let a = 0, b = 0, c = 0;
  for (const q of p) {
    const x = q[0] - cx, y = q[1] - cy;
    a += x * x; b += x * y; c += y * y;
  }
  const ang = 0.5 * Math.atan2(2 * b, a - c);
  const m = (a + c) / 2, d = Math.hypot((a - c) / 2, b);
  return { ang, ratio: Math.sqrt((m + d) / Math.max(m - d, 1e-9)) };
}

export function rotate(p, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return p.map((q) => [q[0] * c - q[1] * s, q[0] * s + q[1] * c, ...q.slice(2)]);
}
export const shift = (p, dx, dy) => p.map((q) => [q[0] + dx, q[1] + dy, ...q.slice(2)]);
export const scale = (p, k) => p.map((q) => [q[0] * k, q[1] * k, ...q.slice(2)]);

function turns(p, closed) {
  const n = p.length, out = new Array(n).fill(0);
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
    const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n];
    out[i] = wrap(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]));
  }
  return out;
}

export function crossings(p) {
  const out = [], n = p.length;
  for (let i = 0; i < n - 1; i++) {
    for (let j = i + 2; j < n - 1; j++) {
      const a = p[i], b = p[i + 1], c = p[j], d = p[j + 1];
      const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
      const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
      if (t >= 0 && t < 1 && u >= 0 && u < 1) out.push([i, j]);
    }
  }
  return out;
}

// Углы – места, где поворот собран на коротком участке.
export function corners(p, closed, minAngle = 0.72) {
  const n = p.length, t = turns(p, closed), win = Math.max(2, Math.round(n * 0.035));
  const sum = t.map((_, i) => {
    let s = 0;
    for (let k = -win; k <= win; k++) {
      const j = i + k;
      if (closed) s += t[(j + n) % n];
      else if (j >= 0 && j < n) s += t[j];
    }
    return s;
  });
  const found = [];
  for (let i = 0; i < n; i++) {
    const v = Math.abs(sum[i]);
    if (v < minAngle) continue;
    let best = true;
    for (let k = -win * 2; k <= win * 2 && best; k++) {
      if (!k) continue;
      const j = closed ? (i + k + n) % n : i + k;
      if (j < 0 || j >= n) continue;
      const o = Math.abs(sum[j]);
      if (o > v + 1e-9 || (Math.abs(o - v) <= 1e-9 && k < 0)) best = false;
    }
    if (best) found.push({ i, a: sum[i] });
  }
  return found;
}

/** Возвращает { kind, closed, pts, ... }; pts – очищенный штрих из n точек. */
export function classify(raw, n = 72) {
  let p = smooth(resample(raw, 96), 2);
  const L = length(p);
  const box = bounds(p);
  const chord = dist(p[0], p[95]);
  let xs = crossings(p).filter(([i, j]) => j - i > 6);
  let closed = chord < 0.13 * L && chord < 0.42 * box.d;

  // Небольшой перехлёст в месте замыкания – это всё ещё замкнутая линия.
  const over = xs.find(([i, j]) => i < 14 && j > 81);
  let trim = null;
  if (over) {
    closed = true; trim = over;
    p = p.slice(over[0], over[1] + 1);
    p = resample(p, 96);
    xs = crossings(p).filter(([i, j]) => j - i > 6 && !(i < 6 && j > 88));
  }
  const t = turns(p, false);
  const net = t.reduce((a, b) => a + b, 0);
  const abs = t.reduce((a, b) => a + Math.abs(b), 0);
  const tidy = Math.abs(net) / Math.max(abs, 1e-6);
  const shape = pca(p);
  const [cx, cy] = centroid(p);
  const rad = p.map((q) => Math.hypot(q[0] - cx, q[1] - cy));
  const mr = rad.reduce((a, b) => a + b, 0) / rad.length;
  const cv = Math.sqrt(rad.reduce((a, b) => a + (b - mr) ** 2, 0) / rad.length) / mr;

  let kind, x = xs[0];
  // Конец, упёршийся в собственное тело (Р, 6, 9), тоже образует петлю.
  let touch = null;
  if (!closed && !xs.length) {
    for (const e of [0, 95]) {
      for (let j = 0; j < 96; j++) {
        if (Math.abs(j - e) < 26) continue;
        if (dist(p[e], p[j]) < 0.045 * L && (!touch || dist(p[e], p[j]) < touch.d)) {
          touch = { d: dist(p[e], p[j]), x: e ? [j, 95] : [0, j] };
        }
      }
    }
  }

  if (tidy > 0.8 && cv < 0.2 && Math.abs(net) > 5 && (closed || xs.length)) kind = 'wheel';
  else if (xs.length === 0) {
    if (closed) kind = 'wheel';
    else if (tidy > 0.75 && Math.abs(net) > TAU * 1.3) kind = 'spring';
    else if (touch) { kind = 'fish'; x = touch.x; }
    else {
      const runs = [];
      for (const a of smoothTurns(t)) {
        if (Math.abs(a) < 0.004) continue;
        if (runs.length && Math.sign(runs[runs.length - 1]) === Math.sign(a)) runs[runs.length - 1] += a;
        else runs.push(a);
      }
      // Дрожь руки не считается: оставляем только настоящие повороты.
      const big = [];
      for (const r of runs) {
        if (Math.abs(r) < 0.5) continue;
        if (big.length && Math.sign(big[big.length - 1]) === Math.sign(r)) big[big.length - 1] += r;
        else big.push(r);
      }
      if (big.length === 0) kind = chord / L > 0.9 ? 'worm' : 'walker';
      else if (big.length === 1) kind = Math.abs(big[0]) > 0.75 && chord / L < 0.95 ? 'walker' : 'worm';
      else kind = bow(p, t) < 0.04 ? 'centipede' : 'snake';
    }
  } else if (xs.length === 1) {
    const tail = L * (1 - (x[1] - x[0]) / 95);
    kind = closed || (chord < 0.2 * L && tail > 0.3 * L) ? 'butterfly' : 'fish';
  } else if (xs.length <= 26 && Math.max(tidy, fineTidy(raw)) > 0.75) {
    if (shape.ratio > 2.1) kind = 'coil';
    else if (xs.length === 2 && !closed) kind = 'butterfly';
    else kind = 'propeller';
  } else if (xs.length === 2) kind = 'butterfly';
  else kind = 'knot';

  if (!['wheel', 'butterfly', 'propeller'].includes(kind)) closed = false;
  if (kind === 'wheel') closed = true;
  return { kind, closed, trim: closed ? trim : null, pts: resample(p, n, closed), net, tidy, crossings: xs.length, loop: x ? [x[0] / 95, x[1] / 95] : null };
}

// Мелкие петельки цветка видны только на частой сетке.
function fineTidy(raw) {
  const t = smoothTurns(turns(smooth(resample(raw, 240), 1), false));
  return Math.abs(t.reduce((a, b) => a + b, 0)) / Math.max(t.reduce((a, b) => a + Math.abs(b), 0), 1e-6);
}

// Насколько выгнуты участки между изгибами: у зигзага они прямые, у волны – нет.
function bow(p, t) {
  const st = smoothTurns(t), peaks = [0];
  let w = 0, m = 0, sg = 0;
  const flush = () => { if (Math.abs(w) > 0.45) peaks.push(Math.round(m / w)); w = m = 0; };
  st.forEach((a, i) => { if (Math.abs(a) < 0.004) return; if (Math.sign(a) !== sg) { flush(); sg = Math.sign(a); } w += a; m += a * i; });
  flush(); peaks.push(p.length - 1);
  let sum = 0, len = 0;
  for (let k = 1; k < peaks.length; k++) {
    const a = p[peaks[k - 1]], b = p[peaks[k]], l = dist(a, b);
    if (l < 1e-6 || peaks[k] - peaks[k - 1] < 5) continue;
    let mx = 0;
    for (let i = peaks[k - 1]; i <= peaks[k]; i++) mx = Math.max(mx, Math.abs((b[0] - a[0]) * (p[i][1] - a[1]) - (b[1] - a[1]) * (p[i][0] - a[0])) / l);
    sum += mx; len += l;
  }
  return sum / Math.max(len, 1e-6);
}

function smoothTurns(t) {
  return t.map((_, i) => {
    let s = 0, c = 0;
    for (let k = -3; k <= 3; k++) if (t[i + k] !== undefined) { s += t[i + k]; c++; }
    return s / c;
  });
}

// Цветок из k лепестков – результат сращивания нескольких колец.
export function rose(k, R, w) {
  const out = [];
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * TAU;
    const petal = (a / TAU) * k, m = Math.floor(petal), f = petal - m;
    const dir = (m / k) * TAU, th = (f - 0.5) * (TAU / k) * 0.92;
    const r = R * Math.sin(f * Math.PI) ** 0.75;
    out.push([Math.cos(dir + th) * r, Math.sin(dir + th) * r, w]);
  }
  return out;
}
