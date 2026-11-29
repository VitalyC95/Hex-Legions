// Точка входа: связывает движок, рендер и UI.
import { Engine } from './core/engine.js';
import { Renderer, SpriteLoader } from './render/renderer.js';
import { runAITurn, runAIStep, AI_LEVELS } from './core/ai.js';
import { makeRng } from './core/rng.js';

const state = {
  engine: null,
  renderer: null,
  sprites: new SpriteLoader(),
  aiLevel: 'medium',
  aiBusy: false,
  aiSpeedMs: 420,
  unitTypes: null,
  mapConfig: null,
};

// ── Загрузка данных ──
async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`fetch ${url}: ${r.status}`);
  return r.json();
}

async function loadAssets() {
  state.sprites.load('legionary_blue', 'assets/sprites/legionary_blue_sprite.png');
  state.sprites.load('legionary_red', 'assets/sprites/legionary_red_sprite.png');
  state.unitTypes = await fetchJson('data/units.json');
  state.mapConfig = await fetchJson('data/maps/skirmish-small.json');
}

// ── Инициализация игры ──
function startGame(mapConfig) {
  const cfg = mapConfig || state.mapConfig;
  state.engine = new Engine({
    cols: cfg.cols,
    rows: cfg.rows,
    seed: cfg.seed,
    hexSize: 36,
    units: cfg.units,
    unitTypes: state.unitTypes,
  });
  state.aiBusy = false;

  if (!state.renderer) {
    state.renderer = new Renderer(document.getElementById('game-canvas'), state.engine, state.sprites);
  } else {
    state.renderer.setEngine(state.engine);
  }
  state.renderer.selection = null;

  hookEvents();
  updateHUD();
  state.renderer.render();
  hideOverlay();
}

// ── События движка ──
function hookEvents() {
  const e = state.engine;
  e.on('turnChange', ({ faction }) => {
    updateHUD();
    state.renderer.render();
    if (faction === 'red') scheduleAI();
  });
  e.on('gameOver', ({ winner }) => showOverlay(winner));
  e.on('move', ({ unit, from, to, path }) => {
    if (state.renderer) state.renderer.animateMove(unit, from, to, path);
  });
  e.on('playerTurnComplete', () => {
    setTimeout(() => {
      if (!state.engine.gameOver && state.engine.currentFaction === 'blue' && !state.aiBusy) state.engine.endTurn();
    }, 350);
  });
}

// ── Ввод ──
function onCanvasClick(ev) {
  const e = state.engine;
  if (!e || e.gameOver || state.aiBusy) return;
  if (e.currentFaction !== 'blue') return;

  const canvas = state.renderer.canvas;
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const px = (ev.clientX - rect.left) * scaleX / state.renderer.dpr;
  const py = (ev.clientY - rect.top) * scaleY / state.renderer.dpr;

  const { col, row } = e.grid.pixelToHex(px, py);
  if (!e.grid.inBounds(col, row)) return;
  handleHexClick(col, row);
}

function handleHexClick(col, row) {
  const e = state.engine;
  const clicked = e.getUnitAt(col, row);
  const sel = e.selected;

  // Атака
  if (sel && !sel.hasAttacked && clicked && clicked.faction !== sel.faction) {
    const r = e.attackUnit(sel, clicked);
    if (r.ok) { refreshSelection(); updateHUD(); state.renderer.render(); return; }
  }

  // Движение
  if (sel && !sel.hasMoved) {
    const reach = e.reachableFor(sel).find((h) => h.col === col && h.row === row);
    if (reach && !clicked) {
      const r = e.moveUnit(sel, col, row);
      if (r.ok) { refreshSelection(); updateHUD(); state.renderer.render(); return; }
    }
  }

  // Выбор
  if (clicked && clicked.faction === e.currentFaction) {
    if (sel === clicked) { e.deselect(); state.renderer.selection = null; }
    else { state.renderer.selection = e.select(clicked); }
    updateHUD();
    state.renderer.render();
    return;
  }

  // Клик в пустоту
  e.deselect();
  state.renderer.selection = null;
  updateHUD();
  state.renderer.render();
}

function refreshSelection() {
  const e = state.engine;
  if (e.selected) state.renderer.selection = e.select(e.selected);
  else state.renderer.selection = null;
}

// ── ИИ ──
function scheduleAI() {
  if (state.aiBusy) return;
  state.aiBusy = true;
  const token = state.engine.turnToken;
  setTimeout(() => stepAI(token), state.aiSpeedMs);
}

function stepAI(token) {
  const e = state.engine;
  if (!e || e.gameOver || e.currentFaction !== 'red' || e.turnToken !== token) { state.aiBusy = false; return; }

  const units = e.getFactionUnits('red').filter((u) => u.canAct);
  if (units.length === 0) {
    state.aiBusy = false;
    e.endTurn();
    return;
  }

  const unit = units[0];
  const rng = makeRng((token * 1000 + unit.col * 31 + unit.row * 7 + unit.hp) >>> 0);
  const step = runAIStep(e, state.aiLevel, rng);

  updateHUD();
  state.renderer.render();

  if (e.gameOver) { state.aiBusy = false; return; }
  if (step.done) {
    // все красные отходили — конец хода
    state.aiBusy = false;
    e.endTurn();
    return;
  }
  setTimeout(() => stepAI(token), state.aiSpeedMs);
}

// ── HUD ──
function updateHUD() {
  const e = state.engine;
  if (!e) return;
  const ind = document.getElementById('turn-indicator');
  ind.textContent = e.currentFaction === 'blue'
    ? `Ход: Игрок (Синие) — ${e.turnNumber}`
    : `Ход: Противник (Красные) — ${e.turnNumber}`;
  ind.style.color = e.currentFaction === 'blue' ? '#88aaff' : '#ff8888';

  for (const faction of ['blue', 'red']) {
    const container = document.getElementById(`${faction}-units`);
    if (!container) continue;
    container.innerHTML = '';
    const alive = e.units.filter((u) => u.faction === faction);
    for (const u of alive) {
      const div = document.createElement('div');
      div.className = 'unit-card' + (u.isAlive ? '' : ' dead') + (e.selected === u ? ' selected' : '');
      const ratio = Math.max(0, u.hp / u.maxHp);
      div.innerHTML = `
        <div class="unit-name">${u.id.toUpperCase()}</div>
        <div class="unit-hp-bar"><div style="width:${ratio * 100}%"></div></div>
        <div class="unit-hp-text">${u.isAlive ? `${u.hp}/${u.maxHp}` : 'Погиб'}</div>
      `;
      div.onclick = () => {
        if (!u.isAlive || e.currentFaction !== 'blue' || state.aiBusy) return;
        state.renderer.selection = e.select(u);
        updateHUD();
        state.renderer.render();
      };
      container.appendChild(div);
    }
  }
}

// ── Оверлей ──
function showOverlay(winner) {
  const el = document.getElementById('game-over');
  const txt = document.getElementById('game-over-text');
  txt.textContent = winner === 'blue' ? 'Победа!' : 'Поражение';
  txt.style.color = winner === 'blue' ? '#ffcc00' : '#ff4444';
  el.style.display = 'flex';
}
function hideOverlay() {
  const el = document.getElementById('game-over');
  if (el) el.style.display = 'none';
}

// ── Привязка кнопок ──
function bindControls() {
  document.getElementById('game-canvas').addEventListener('click', onCanvasClick);
  document.getElementById('end-turn').addEventListener('click', () => {
    if (!state.engine || state.engine.gameOver) return;
    if (state.engine.currentFaction !== 'blue' || state.aiBusy) return;
    state.engine.endTurn();
  });
  document.getElementById('toggle-grid').addEventListener('click', () => {
    const mode = state.renderer.cycleGridMode();
    const labels = { off: 'Сетка: скрыта', shadow: 'Сетка: тень', full: 'Сетка: чёткая' };
    document.getElementById('toggle-grid').textContent = labels[mode];
    state.renderer.render();
  });
  document.getElementById('restart-btn').addEventListener('click', () => startGame());
  document.getElementById('new-game').addEventListener('click', () => startGame());
  document.getElementById('ai-level').addEventListener('change', (ev) => {
    state.aiLevel = ev.target.value;
  });
}

// ── Boot ──
window.addEventListener('DOMContentLoaded', async () => {
  try {
    await loadAssets();
    bindControls();
    startGame();
    window.__AE__ = state; // для отладки через Playwright: window.__AE__.engine
    // Перерисовка после загрузки спрайтов
    const timer = setInterval(() => {
      if (state.sprites.pending === 0) {
        clearInterval(timer);
        state.renderer.render();
      }
    }, 100);
    // Регистрация Service Worker для PWA
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW:', e.message));
    }
  } catch (e) {
    document.body.innerHTML = `<div class="fatal">Ошибка загрузки: ${e.message}<br>Откройте через http-сервер: <code>python -m http.server 8765</code></div>`;
  }
});
