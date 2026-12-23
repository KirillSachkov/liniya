// Поля листа: гербарий находок, короткие подписи, звук и новый лист.
import { assemble, N } from './creature.js';
import { bounds } from './shape.js';
import { rgb } from './stage.js';

const KINDS = {
  bead: ['Точка – это еда', 'А если просто поставить точку?'],
  worm: ['Прямая ползёт', 'А если совсем прямо?'],
  walker: ['Дуга шагает', 'А если дугой, концами вниз?'],
  snake: ['Волна скользит', 'А если волной?'],
  centipede: ['У зигзага каждый угол – нога', 'А если зигзагом?'],
  wheel: ['Кольцо катится, углы бьют ритм', 'А если замкнуть линию?'],
  spring: ['Спираль прыгает', 'А если закрутить?'],
  fish: ['Петля с хвостом ныряет', 'А если одна петля и хвост?'],
  butterfly: ['Две петли – это крылья', 'А если восьмёркой?'],
  coil: ['Кудри ввинчиваются', 'А если петлями в ряд, как провод?'],
  propeller: ['Лепестки раскручиваются', 'А если цветком, не отрывая руки?'],
  knot: ['Каракули голодны', 'А если просто начеркать?'],
};
const ACTS = {
  cut: ['Разрезал линию – изменил характер', 'Чиркни прямо сквозь кого-нибудь', 'M4 16 20 8M9 6a2.5 2.5 0 1 0 .1 0M15 18a2.5 2.5 0 1 0 .1 0'],
  join: ['Две линии стали одной', 'Возьми одну линию и отпусти на другую', 'M10 12a4 4 0 1 1-.1-.5M14 12a4 4 0 1 0 .1-.5M10 12h4'],
  split: ['Сытая линия делится', 'Покорми одну и ту же четыре раза', 'M12 4v5M12 15v5M5 12h4M15 12h4'],
  self: ['Без тебя они рисуют сами', 'Попробуй ничего не делать', 'M5 17c3-9 5 3 8-4M13 13l5-7 1 1-6 6z'],
};

export class UI {
  constructor(w) {
    this.w = w; this.q = document.querySelector.bind(document); this.cap = this.q('#caption'); this.seen = new Map(); this.done = new Set(); this.quietT = 0; this.capT = 0; this.queue = [];
    const row = this.q('#finds');
    for (const k of [...Object.keys(KINDS), ...Object.keys(ACTS)]) {
      const b = document.createElement(KINDS[k] ? 'button' : 'span'); b.className = KINDS[k] ? 'find' : 'find act'; b.dataset.k = k; b.innerHTML = '<i></i>';
      if (KINDS[k]) { b.disabled = true; b.setAttribute('aria-label', 'Ещё не открыто'); b.onclick = () => this.again(k); } row.append(b);
    }
    this.q('#sound').onclick = () => this.toggleSound();
    this.q('#sheet').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); w.newSheet(r.left + r.width / 2, r.top + r.height / 2); e.currentTarget.blur(); };
  }
  begin() { document.body.classList.add('on'); }
  quiet(on) { document.body.classList.toggle('drawing', on); }
  sheet(s, i) { document.documentElement.style.setProperty('--ink', s.ui); document.documentElement.style.setProperty('--paper', s.floor); document.querySelector('meta[name=theme-color]').content = s.floor; if (s.law && i) this.say(s.law, 4.5); }
  say(t, d = 3.6) { this.cap.textContent = t; this.cap.classList.add('show'); this.capT = d; }
  slot(k) { return this.q(`.find[data-k=${k}]`); }
  found(k, rest, closed, c) {
    if (c?.letter || this.seen.has(k)) return; this.seen.set(k, rest ? rest.map((q) => [...q]) : true); this.quietT = 0;
    const b = this.slot(k); b.disabled = false; b.classList.add('got'); b.setAttribute('aria-label', KINDS[k][0]); b.title = KINDS[k][0];
    if (rest) { const bx = bounds(rest), s = 19 / Math.max(bx.w, bx.h, 0.01), cx = (bx.x0 + bx.x1) / 2, cy = (bx.y0 + bx.y1) / 2; b.innerHTML = `<svg viewBox="0 0 24 24"><path d="M${rest.map((q) => `${(12 + (q[0] - cx) * s).toFixed(1)} ${(12 - (q[1] - cy) * s).toFixed(1)}`).join('L')}${closed ? 'Z' : ''}"/></svg>`; }
    else b.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5"/></svg>';
    this.w.later(k === 'bead' ? 0.2 : 1.1, () => this.say(KINDS[k][0]));
  }
  act(k) {
    if (k === 'eat' || k === 'burst') { if (!this.done.has(k)) { this.done.add(k); this.say(k === 'eat' ? 'Разрежь клубок – отпустит' : 'Клубок лопнул от жадности'); } return; }
    if (!ACTS[k] || this.done.has(k)) return; this.done.add(k); this.quietT = 0; const b = this.slot(k); b.classList.add('got'); b.title = ACTS[k][0]; b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ACTS[k][2]}"/></svg>`; this.w.later(0.3, () => this.say(ACTS[k][0]));
  }
  // Найденную линию можно позвать снова: она падает сверху.
  again(k) {
    const w = this.w; w.audio.start(); w.idle = 0; const x = (Math.random() - 0.5) * 7, z = (Math.random() - 0.5) * 4;
    if (k === 'bead') { w.drop(x, z, 7); return; }
    const col = w.ink(), a = assemble(this.seen.get(k).map((q) => [...q, x + q[0], 7 + q[1], z, ...col]), k); w.birth(a, col, { jump: 0 });
  }
  toggleSound() { const m = this.w.audio.on; this.w.audio.start(); this.w.audio.mute(m); this.q('#sound').setAttribute('aria-pressed', String(!m)); this.q('#sound').textContent = m ? 'звук выключен' : 'звук'; }
  full() { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); }
  tick(dt) {
    if (this.capT > 0 && (this.capT -= dt) <= 0) this.cap.classList.remove('show');
    if (!this.w.started || this.w.drawing) return; this.quietT += dt;
    if (this.quietT > (this.seen.size < 2 ? 9 : 17) && this.capT <= 0) {
      this.quietT = 0; const live = this.w.creatures.filter((c) => c.state === 'live' && !c.leaving).length;
      let l = Object.keys(KINDS).filter((k) => !this.seen.has(k)).slice(0, 4).map((k) => KINDS[k][1]); if (live && this.seen.size > 2) l = [...Object.keys(ACTS).filter((k) => !this.done.has(k)).map((k) => ACTS[k][1]), ...l];
      if (l.length) this.say(l[(Math.random() * l.length) | 0], 5);
    }
  }
}
