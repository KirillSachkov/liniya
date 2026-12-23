// Проверка классификатора: идеальные формы + дрожь руки, разный масштаб и поворот.
import { classify, rotate, resample, smooth } from '../src/shape.js';

const T = Math.PI * 2;
const par = (f, a, b, n = 140) => Array.from({ length: n }, (_, i) => f(a + ((b - a) * i) / (n - 1)));
const poly = (...v) => {
  const o = [];
  for (let i = 1; i < v.length; i++) for (let k = 0; k < 24; k++) o.push([v[i - 1][0] + ((v[i][0] - v[i - 1][0]) * k) / 24, v[i - 1][1] + ((v[i][1] - v[i - 1][1]) * k) / 24]);
  o.push(v[v.length - 1]);
  return o;
};
const star = (n, k) => poly(...Array.from({ length: n + 1 }, (_, i) => [Math.cos((i * k * T) / n), Math.sin((i * k * T) / n)]));
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

const cases = {
  worm: [poly([0, 0], [3, 0]), poly([0, 0], [2, 2.4]), par((t) => [t, 0.08 * t * t], 0, 2)],
  walker: [par((t) => [Math.cos(t), Math.sin(t)], 0, Math.PI), poly([0, 0], [0.5, 1.2], [1, 0]), poly([0, 0], [0, 1], [1, 1], [1, 0]), par((t) => [Math.cos(t), Math.sin(t)], 0.7, 5.5), poly([0, 1], [0, 0], [0.8, 0])],
  snake: [par((t) => [t / 6, 0.4 * Math.sin(t)], 0, 12.6), par((t) => [t / 5, 0.6 * Math.sin(t)], 0, 19), par((t) => [t, 1.6 * Math.sin(t)], 0, 9.4), par((t) => [t, Math.sin(t)], 0, 12), par((t) => [t, 0.7 * Math.sin(t)], 0, T), par((t) => [Math.sin(2 * t) * 0.5, t * 0.6], 0, Math.PI)],
  centipede: [poly([0, 0], [0.6, 1], [1.2, 0], [1.8, 1], [2.4, 0], [3, 1], [3.6, 0]), poly([0, 0], [0.4, 1], [0.8, 0], [1.2, 1], [1.6, 0], [2, 1], [2.4, 0], [2.8, 1], [3.2, 0]), poly([-1, 0.5], [-0.6, -0.5], [-0.2, 0.5], [0.2, -0.5], [0.6, 0.5], [1, -0.5], [1.4, 0.5]), poly([0, 0], [1, 0.5], [2, 0], [3, 0.5], [4, 0]), poly([0, 0], [0.5, 1], [1, 0], [1.5, 1], [2, 0]), poly([0, 0], [0, 1], [0.8, 0], [0.8, 1]), poly([0, 0], [0.3, 1], [0.6, 0], [0.9, 1], [1.2, 0], [1.5, 1], [1.8, 0], [2.1, 1]), poly([0, 1], [1, 1], [0, 0], [1, 0])],
  wheel: [par((t) => [Math.cos(t), Math.sin(t)], 0, T), par((t) => [Math.cos(t), Math.sin(t)], 0, T * 1.08), par((t) => [Math.cos(t), Math.sin(t)], 0, T * 0.95), poly([0, 0], [1, 0], [1, 1], [0, 1], [0, 0]), poly([0, 0], [1, 0], [0.5, 1], [0, 0]), par((t) => [1.6 * Math.cos(t), 0.8 * Math.sin(t)], 0, T)],
  spring: [par((t) => [t * Math.cos(t), t * Math.sin(t)], 1, T * 2.6), par((t) => [(T * 3 - t) * Math.cos(t), (T * 3 - t) * Math.sin(t)], 0, T * 2.5)],
  fish: [par((t) => [t * t - 1.2, t * (t * t - 1.6)], -1.7, 1.7), [...poly([0, 0], [0, 1]), ...par((t) => [0.0 + 0.5 * Math.sin(t), 0.75 + 0.25 * Math.cos(t)], 0, Math.PI)]],
  butterfly: [par((t) => [Math.sin(t), Math.sin(t) * Math.cos(t)], 0.4, T + 0.4), par((t) => [0.6 * Math.sin(t) * Math.cos(t), Math.cos(t)], 0, T), par((t) => [Math.sin(t), Math.sin(t) * Math.cos(t)], 0.2, T * 1.05)],
  propeller: [star(5, 2), par((t) => [Math.cos(3 * t) * Math.cos(t), Math.cos(3 * t) * Math.sin(t)], 0, Math.PI), par((t) => [(1 + 1.6 * Math.cos(4 * t)) * Math.cos(t), (1 + 1.6 * Math.cos(4 * t)) * Math.sin(t)], 0, T)],
  coil: [par((t) => [t * 0.35 + Math.sin(t), Math.cos(t)], 0, T * 4), par((t) => [t * 0.3 - Math.sin(t), Math.cos(t)], 0, T * 6)],
  knot: [par((t) => [Math.sin(t * 2.3 + 1) + 0.5 * Math.sin(t * 5.1), Math.cos(t * 3.1) + 0.4 * Math.cos(t * 4.3)], 0, 12, 300), par((t) => [Math.sin(t * 3.3), Math.sin(t * 2.1 + 1)], 0, 14, 300)],
};

let bad = 0, total = 0;
for (const [kind, list] of Object.entries(cases)) {
  list.forEach((c, i) => {
    for (const jitter of [0, 0.006, 0.014]) for (const ang of [0, 0.6, 2.2]) {
      const pts = rotate(c.map(([x, y]) => [x + rnd() * jitter, y + rnd() * jitter, 1]), ang);
      const r = classify(smooth(resample(pts, 140), 1)); // как в main.js
      total++;
      if (r.kind !== kind) { bad++; console.log(`${kind}#${i} j=${jitter} a=${ang} → ${r.kind} x=${r.crossings} tidy=${r.tidy.toFixed(2)} net=${r.net.toFixed(1)}`); }
    }
  });
}
console.log(`${total - bad}/${total}`);
process.exit(bad ? 1 : 0);
