// Canvas-рендер карты, юнитов, подсветок. Без игровой логики.
import { TERRAIN } from '../core/map.js';

export const GRID_MODES = ['off', 'shadow', 'full'];

export class Renderer {
  constructor(canvas, engine, sprites) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.engine = engine;
    this.sprites = sprites;
    this.gridMode = 'shadow';
    this.selection = null;
    this.hover = null;
    this.animations = []; // [{unit, from, to, path, start, duration}]
    this._rafPending = false;
    this.dpr = window.devicePixelRatio || 1;
    this.resize();
  }

  setEngine(engine) {
    this.engine = engine;
    this.animations = [];
    this.selection = null;
    this.resize();
  }

  resize() {
    const g = this.engine.grid;
    const w = g.pixelWidth;
    const h = g.pixelHeight;
    this.canvas.width = w * this.dpr;
    this.canvas.height = h * this.dpr;
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  cycleGridMode() {
    const i = GRID_MODES.indexOf(this.gridMode);
    this.gridMode = GRID_MODES[(i + 1) % GRID_MODES.length];
    return this.gridMode;
  }

  drawHexPath(cx, cy, size) {
    const ctx = this.ctx;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 180 * (60 * i);
      const px = cx + size * Math.cos(a);
      const py = cy + size * Math.sin(a);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  fillHex(cx, cy, fill, stroke, lw) {
    const ctx = this.ctx;
    this.drawHexPath(cx, cy, this.engine.grid.hexSize);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
  }

  // ─── Анимация ───
  animateMove(unit, from, to, path) {
    const steps = Math.max(1, (path || []).length);
    this.animations = this.animations.filter((a) => a.unit !== unit);
    this.animations.push({
      unit, from, to,
      path: path || [to],
      start: performance.now(),
      duration: 60 + steps * 90,
    });
    this.requestFrame();
  }

  requestFrame() {
    if (this._rafPending) return;
    this._rafPending = true;
    requestAnimationFrame(() => {
      this._rafPending = false;
      this.render();
    });
  }

  // Позиция юнита с учётом анимации (интерполяция по точкам пути)
  unitPixel(u) {
    const g = this.engine.grid;
    const anim = this.animations.find((a) => a.unit === u);
    if (!anim) return g.hexToPixel(u.col, u.row);

    const t = Math.min(1, (performance.now() - anim.start) / anim.duration);
    if (t >= 1) {
      this.animations = this.animations.filter((a) => a !== anim);
      return g.hexToPixel(anim.to.col, anim.to.row);
    }

    const pts = [anim.from, ...anim.path];
    const total = pts.length - 1;
    if (total <= 0) return g.hexToPixel(anim.to.col, anim.to.row);
    const stepF = t * total;
    const idx = Math.min(Math.floor(stepF), total - 1);
    const frac = stepF - idx;
    const p1 = g.hexToPixel(pts[idx].col, pts[idx].row);
    const p2 = g.hexToPixel(pts[idx + 1].col, pts[idx + 1].row);
    return { x: p1.x + (p2.x - p1.x) * frac, y: p1.y + (p2.y - p1.y) * frac };
  }

  render() {
    const ctx = this.ctx;
    const e = this.engine;
    const g = e.grid;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // 1. Тайлы
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        const p = g.hexToPixel(c, r);
        const t = e.map.terrain[r][c];
        this.fillHex(p.x, p.y, TERRAIN[t.type]?.fill || '#4a7c3f', null);
      }
    }

    // 2. Сетка
    if (this.gridMode !== 'off') {
      const stroke = this.gridMode === 'full' ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.18)';
      const lw = this.gridMode === 'full' ? 1.5 : 1;
      for (let r = 0; r < g.rows; r++) {
        for (let c = 0; c < g.cols; c++) {
          const p = g.hexToPixel(c, r);
          this.fillHex(p.x, p.y, null, stroke, lw);
        }
      }
    }

    // 3. Подсветки
    if (this.selection) {
      for (const h of this.selection.reachable) {
        const p = g.hexToPixel(h.col, h.row);
        this.fillHex(p.x, p.y, 'rgba(100,180,255,0.30)', 'rgba(100,180,255,0.65)', 2);
      }
      for (const h of this.selection.attackable) {
        const p = g.hexToPixel(h.col, h.row);
        this.fillHex(p.x, p.y, 'rgba(255,80,80,0.32)', 'rgba(255,80,80,0.85)', 2);
      }
    }

    // 4. Hover
    if (this.hover) {
      const p = g.hexToPixel(this.hover.col, this.hover.row);
      this.fillHex(p.x, p.y, null, 'rgba(255,255,255,0.35)', 1.5);
    }

    // 5. Выбранный юнит
    if (this.selection?.unit) {
      const p = this.unitPixel(this.selection.unit);
      this.fillHex(p.x, p.y, null, '#ffcc00', 3);
    }

    // 6. Юниты
    for (const u of e.units) {
      if (!u.isAlive) continue;
      this.drawUnit(u);
    }

    if (this.animations.length > 0) this.requestFrame();
  }

  drawUnit(u) {
    const ctx = this.ctx;
    const g = this.engine.grid;
    const p = this.unitPixel(u);
    const size = g.hexSize * 1.7;

    ctx.beginPath();
    ctx.ellipse(p.x, p.y + size * 0.20, size * 0.30, size * 0.10, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fill();

    const dim = u.faction === this.engine.currentFaction && u.hasMoved && u.hasAttacked;
    ctx.save();
    if (dim) ctx.globalAlpha = 0.55;

    const r = size * 0.32;
    const cx = p.x, cy = p.y - size * 0.05;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = u.faction === 'blue' ? '#3a6fc4' : '#b83a3a';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const icon = u.icon || '?';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold ' + Math.floor(r * 1.1) + 'px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon, cx, cy + 1);

    if (u.pilum && !u.pilum.used) {
      ctx.beginPath();
      ctx.arc(cx + r * 0.85, cy - r * 0.85, r * 0.32, 0, Math.PI * 2);
      ctx.fillStyle = '#d4a84b';
      ctx.fill();
      ctx.strokeStyle = '#2a2018';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#1a1510';
      ctx.font = 'bold ' + Math.floor(r * 0.5) + 'px Georgia, serif';
      ctx.fillText('P', cx + r * 0.85, cy - r * 0.85 + 1);
    }
    ctx.restore();

    const barW = size * 0.72, barH = 5;
    const bx = p.x - barW / 2, by = p.y + size * 0.30;
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
    const ratio = u.hp / u.maxHp;
    ctx.fillStyle = ratio > 0.5 ? '#44cc44' : (ratio > 0.25 ? '#cccc44' : '#cc4444');
    ctx.fillRect(bx, by, barW * ratio, barH);
  }
}

export class SpriteLoader {
  constructor() { this.images = {}; this.pending = 0; }
  load(name, src) {
    this.pending++;
    const img = new Image();
    img.onload = () => { this.pending--; };
    img.onerror = () => { this.pending--; console.warn('sprite failed:', src); };
    img.src = src;
    this.images[name] = img;
  }
  get(name) {
    const img = this.images[name];
    return img && img.complete && img.naturalWidth > 0 ? img : null;
  }
}
