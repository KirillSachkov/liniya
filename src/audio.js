// Звук синтезируется целиком в браузере. У каждого вида свой инструмент,
// высота зависит от размера и рельефа линии, лад – от листа.
import { clamp } from './shape.js';
const hz = (m) => 440 * 2 ** ((m - 69) / 12);

export class Audio {
  constructor() { this.on = true; this.crowd = 1; this.root = 45; this.scale = [0, 3, 5, 7, 10]; }

  start() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC({ latencyHint: 'interactive' }));
    this.master = c.createGain();
    this.master.gain.value = this.on ? 1.5 : 0;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.18;
    this.analyser = c.createAnalyser(); this.analyser.fftSize = 1024;
    this.master.connect(comp); comp.connect(this.analyser); this.analyser.connect(c.destination);
    const len = c.sampleRate * 2.4, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = 0; i < len; i++) { const t = i / len, k = 0.75 * (1 - t) + 0.06; lp += (Math.random() * 2 - 1 - lp) * k; d[i] = lp * (1 - t) ** 3.2; }
    }
    this.rev = c.createConvolver(); this.rev.buffer = ir;
    const rg = c.createGain(); rg.gain.value = 0.5; this.rev.connect(rg); rg.connect(this.master);
    const nb = (this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate)), nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    // Тихий бурдон листа: дышит вместе с населением.
    this.dg = c.createGain(); this.dg.gain.value = 0; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320;
    this.drone = [0, 7.03, 12.04].map((s) => { const o = c.createOscillator(); o.type = s ? 'triangle' : 'sawtooth'; o.frequency.value = hz(this.root - 12 + s); o.connect(lp); o.start(); return { o, s }; });
    lp.connect(this.dg); this.dg.connect(this.master); this.dg.connect(this.rev);
    if (c.state !== 'running') c.resume();
  }

  mute(m) { this.on = !m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 1.5, this.ctx.currentTime, 0.05); }

  setSheet(s) {
    this.scale = s.scale; this.root = s.root;
    if (this.ctx) for (const d of this.drone) d.o.frequency.setTargetAtTime(hz(this.root - 12 + d.s), this.ctx.currentTime, 0.4);
  }
  setCrowd(n) { this.crowd = n; if (this.ctx) this.dg.gain.setTargetAtTime(Math.min(0.05, n * 0.008), this.ctx.currentTime, 0.8); }

  // Ближайшая ступень лада к желаемой высоте.
  snap(m) {
    let best = 0, bd = 99;
    for (let o = -2; o < 7; o++) for (const s of this.scale) { const k = this.root + o * 12 + s; if (Math.abs(k - m) < bd) { bd = Math.abs(k - m); best = k; } }
    return best;
  }

  out(pan, send, t, dur) {
    const c = this.ctx, g = c.createGain(), p = c.createStereoPanner(), s = c.createGain();
    p.pan.value = clamp(pan, -0.85, 0.85); s.gain.value = send;
    g.connect(p); p.connect(this.master); p.connect(s); s.connect(this.rev);
    setTimeout(() => { g.disconnect(); p.disconnect(); s.disconnect(); }, (t - c.currentTime + dur + 0.3) * 1000);
    return g;
  }
  osc(type, f, dst, t, dur, vol, a = 0.004, glide) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(20, glide[0]), t + glide[1]);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dst); o.start(t); o.stop(t + dur + 0.02);
    return o;
  }
  hiss(dst, t, dur, vol, f, q = 1, to) {
    const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; b.type = 'bandpass'; b.Q.value = q; b.frequency.setValueAtTime(f, t);
    if (to) b.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(b); b.connect(g); g.connect(dst); s.start(t, Math.random() * 0.5, dur + 0.05);
  }
  get live() { return this.ctx && this.on && this.ctx.state === 'running'; }

  voice(kind, h, size, vel, pan, late = 0, who) {
    if (!this.live) return;
    const t = this.ctx.currentTime + Math.max(0.002, 0.035 - late);
    const vol = (0.34 * vel) / Math.sqrt(Math.max(1, this.crowd * 0.55));
    const base = clamp(79 - Math.log2(size / 0.7) * 13, 45, 84), up = h * 14;
    let m = this.snap(base + up);
    switch (kind) {
      case 'wheel': { // маримба
        const d = this.out(pan, 0.35, t, 1.3), f = hz(m);
        this.osc('sine', f, d, t, 0.9, vol * 1.1); this.osc('sine', f * 3.93, d, t, 0.16, vol * 0.4); this.osc('sine', f * 9.6, d, t, 0.05, vol * 0.18); break;
      }
      case 'walker': { // щипок баса
        m = this.snap(clamp(base + up * 0.6 - 17, 33, 64)); const d = this.out(pan, 0.14, t, 0.9), f = hz(m);
        this.osc('triangle', f, d, t, 0.6, vol * 1.5); this.osc('sine', f * 2, d, t, 0.2, vol * 0.5); this.hiss(d, t, 0.03, vol * 0.5, 1700); break;
      }
      case 'centipede': { // пиццикато
        const d = this.out(pan, 0.25, t, 0.5), f = hz(m), lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.Q.value = 3; lp.frequency.setValueAtTime(f * 7, t); lp.frequency.exponentialRampToValueAtTime(f * 1.2, t + 0.16); lp.connect(d);
        this.osc('sawtooth', f, lp, t, 0.22, vol * 0.6, 0.002); break;
      }
      case 'snake': { // смычок со скольжением
        const d = this.out(pan, 0.5, t, 1.6), f = hz(this.snap(base + up - 7)), lp = this.ctx.createBiquadFilter(), from = (who && who.lastF) || f;
        lp.type = 'lowpass'; lp.frequency.value = f * 4.5; lp.connect(d);
        this.osc('sawtooth', from, lp, t, 1.25, vol * 0.26, 0.14, [f, 0.16]); this.osc('sawtooth', from * 1.006, lp, t, 1.25, vol * 0.26, 0.18, [f * 1.006, 0.16]);
        if (who) who.lastF = f; break;
      }
      case 'worm': { // меха гармоники
        const d = this.out(pan, 0.25, t, 0.8), f = hz(this.snap(base + up - 12)), b = this.ctx.createBiquadFilter();
        b.type = 'bandpass'; b.Q.value = 2.2; b.frequency.setValueAtTime(f * 1.5, t); b.frequency.exponentialRampToValueAtTime(f * 5, t + 0.16); b.frequency.exponentialRampToValueAtTime(f * 1.4, t + 0.45); b.connect(d);
        this.osc('square', f, b, t, 0.5, vol * 0.75, 0.05); this.osc('sawtooth', f * 1.005, b, t, 0.5, vol * 0.4, 0.05); break;
      }
      case 'spring': { // боинг
        const d = this.out(pan, 0.3, t, 0.9), f = hz(this.snap(base + up - 10));
        const o = this.osc('triangle', f * 0.55, d, t, 0.6, vol, 0.004, [f, 0.09]), l = this.ctx.createOscillator(), g = this.ctx.createGain();
        l.frequency.value = 17; g.gain.setValueAtTime(f * 0.09, t); g.gain.exponentialRampToValueAtTime(0.1, t + 0.5); l.connect(g); g.connect(o.frequency); l.start(t); l.stop(t + 0.6); break;
      }
      case 'fish': { // капля вверх – вынырнула, вниз – нырнула
        const d = this.out(pan, 0.7, t, 0.9), f = hz(m), rise = h > 0.5;
        this.osc('sine', f * (rise ? 0.5 : 1.5), d, t, 0.34, vol * 1.2, 0.004, [f * (rise ? 1.5 : 0.5), 0.11]); this.hiss(d, t, 0.22, vol * 0.35, rise ? 1200 : 2600, 1.5, rise ? 3400 : 500); break;
      }
      case 'butterfly': { // стекло
        const d = this.out(pan, 0.8, t, 1.5), f = hz(this.snap(base + up + 12));
        this.osc('sine', f, d, t, 1.1, vol * 0.42); this.osc('sine', f * 2.76, d, t, 0.4, vol * 0.14); this.hiss(d, t, 0.07, vol * 0.16, 3800, 1.4); break;
      }
      case 'propeller': { // язычковый орган-арпеджио
        const d = this.out(pan, 0.55, t, 0.9), f = hz(this.snap(base + up + 5));
        this.osc('triangle', f, d, t, 0.42, vol * 0.7, 0.012); this.osc('sine', f * 2.002, d, t, 0.5, vol * 0.35, 0.02); this.hiss(d, t, 0.12, vol * 0.22, 700, 1.2, 1500); break;
      }
      case 'coil': { // трещотка-сверло
        const d = this.out(pan, 0.2, t, 0.5), f = hz(m);
        for (let i = 0; i < 3; i++) this.osc('square', f * (1 + i * 0.5), d, t + i * 0.045, 0.06, vol * 0.24, 0.002);
        break;
      }
      case 'knot': { // урчание
        const d = this.out(pan, 0.3, t, 0.9), f = hz(this.root - 12 + (h > 0.5 ? 1 : 0)), lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.Q.value = 6; lp.frequency.setValueAtTime(140, t); lp.frequency.exponentialRampToValueAtTime(620, t + 0.12); lp.frequency.exponentialRampToValueAtTime(90, t + 0.6); lp.connect(d);
        this.osc('sawtooth', f, lp, t, 0.65, vol * 1.3, 0.03); this.osc('sawtooth', f * 1.03, lp, t, 0.65, vol * 1.1, 0.03); break;
      }
    }
  }

  // Перо: тон следует за высотой руки, шорох – за скоростью.
  penStart(id) {
    if (!this.live) return null;
    const c = this.ctx, g = c.createGain(), o = c.createOscillator(), o2 = c.createOscillator(), lp = c.createBiquadFilter(), n = c.createBufferSource(), ng = c.createGain(), nf = c.createBiquadFilter();
    o.type = 'triangle'; o2.type = 'sine'; lp.type = 'lowpass'; lp.frequency.value = 1500; g.gain.value = 0; ng.gain.value = 0;
    n.buffer = this.noise; n.loop = true; nf.type = 'bandpass'; nf.frequency.value = 2400; nf.Q.value = 0.8;
    o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(this.master); g.connect(this.rev); n.connect(nf); nf.connect(ng); ng.connect(this.master);
    o.start(); o2.start(); n.start();
    return {
      move: (y, v) => {
        const f = hz(this.snap(50 + y * 30)), t = c.currentTime;
        o.frequency.setTargetAtTime(f, t, 0.018); o2.frequency.setTargetAtTime(f * 2, t, 0.018);
        g.gain.setTargetAtTime(Math.min(0.15, 0.03 + v * 0.09), t, 0.04); ng.gain.setTargetAtTime(Math.min(0.05, v * 0.03), t, 0.03); nf.frequency.setTargetAtTime(1400 + v * 1600, t, 0.05);
      },
      stop: () => { const t = c.currentTime; g.gain.setTargetAtTime(0, t, 0.05); ng.gain.setTargetAtTime(0, t, 0.02); for (const x of [o, o2, n]) x.stop(t + 0.5); setTimeout(() => { g.disconnect(); ng.disconnect(); }, 900); },
    };
  }

  // Новорождённый повторяет мелодию своего росчерка.
  cry(contour, size, pan) {
    if (!this.live) return;
    const t0 = this.ctx.currentTime + 0.25, k = clamp(Math.round(size * 2.2), 3, 7);
    for (let i = 0; i < k; i++) {
      const h = contour[Math.round((i / (k - 1)) * (contour.length - 1))], t = t0 + i * 0.085, f = hz(this.snap(84 - Math.log2(size + 0.4) * 11 + h * 14));
      const d = this.out(pan, 0.5, t, 0.5);
      this.osc('sine', f * 0.94, d, t, 0.2, 0.15, 0.01, [f, 0.03]); this.osc('triangle', f * 2, d, t, 0.09, 0.035);
    }
  }
  poke(size, pan) { if (!this.live) return; const t = this.ctx.currentTime, f = hz(this.snap(84 - Math.log2(size + 0.4) * 10)), d = this.out(pan, 0.4, t, 0.5); this.osc('sine', f, d, t, 0.16, 0.2, 0.004, [f * 1.9, 0.09]); this.osc('sine', f * 1.5, d, t + 0.1, 0.2, 0.14, 0.004, [f * 1.1, 0.12]); }
  snip(pan) { if (!this.live) return; const t = this.ctx.currentTime, d = this.out(pan, 0.5, t, 0.8); this.hiss(d, t, 0.16, 0.5, 6500, 0.8, 1600); this.osc('sine', 1900, d, t, 0.5, 0.12, 0.002, [2300, 0.02]); this.osc('sine', 150, d, t, 0.2, 0.35, 0.002, [55, 0.12]); }
  join(pan) { if (!this.live) return; [0, 7, 12, 19, 24].forEach((s, i) => { const t = this.ctx.currentTime + i * 0.06, d = this.out(pan, 0.7, t, 1); this.osc('triangle', hz(this.snap(this.root + 12 + s)), d, t, 0.7, 0.13); }); }
  drop(pan, v = 1) { if (!this.live) return; const t = this.ctx.currentTime, d = this.out(pan, 0.3, t, 0.3), f = hz(this.snap(86)); this.osc('sine', f, d, t, 0.12, 0.14 * v, 0.002, [f * 0.8, 0.05]); }
  gulp(pan) { if (!this.live) return; const t = this.ctx.currentTime, d = this.out(pan, 0.3, t, 0.4); this.osc('sine', 240, d, t, 0.14, 0.32, 0.005, [620, 0.08]); this.osc('sine', 760, d, t + 0.09, 0.1, 0.16, 0.004, [1200, 0.05]); }
  sweep() { if (!this.live) return; const t = this.ctx.currentTime, d = this.out(0, 0.8, t, 2); this.hiss(d, t, 1.4, 0.4, 300, 0.7, 5200); [0, 7, 12, 15].forEach((s, i) => this.osc('sawtooth', hz(this.root + 24 + s), d, t + i * 0.03, 1.1, 0.03, 0.2, [hz(this.root + 36 + s), 0.9])); }
}
