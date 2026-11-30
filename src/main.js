// Точка входа: связывает движок, рендер и UI.
import { Engine } from './core/engine.js';
import { Renderer } from './render/renderer.js';
import { runAIStep } from './core/ai.js';
import { makeRng } from './core/rng.js';
import { iconSvg } from './render/icons.js';
import { GameLogger } from './core/logger.js';
import { chooseStance, forcePower } from './core/strategy.js';

const state = {
  engine: null,
  renderer: null,
  aiLevel: 'medium',
  aiBusy: false,
  aiSpeedMs: 420,
  unitTypes: null,
  mapConfig: null,
  logger: new GameLogger(),
};

async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('fetch ' + url + ': ' + r.status);
  return r.json();
}

async function loadAssets() {
  state.unitTypes = await fetchJson('data/units.json');
  state.mapConfig = await fetchJson('data/maps/skirmish-small.json');
}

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
    state.renderer = new Renderer(document.getElementById('game-canvas'), state.engine, null);
  } else {
    state.renderer.setEngine(state.engine);
  }
  state.renderer.selection = null;
  state.logger.clear();
  state.logger.log('game-start', { map: cfg.name || 'skirmish', seed: cfg.seed, aiLevel: state.aiLevel });
  state.logger.snapshot(state.engine, 'start');

  hookEvents();
  updateHUD();
  state.renderer.render();
  hideOverlay();
}

function hookEvents() {
  const e = state.engine;
  e.on('turnChange', ({ faction, turn, token }) => {
    state.logger.log('turn-change', { faction, turn, token });
    if (faction === 'red') {
      state.logger.log('stance', { stance: chooseStance(e, 'red'), myPower: Math.round(forcePower(e, 'red')), enemyPower: Math.round(forcePower(e, 'blue')) });
      state.logger.snapshot(e, 'ai-turn-start');
    }
    updateHUD();
    state.renderer.render();
    if (faction === 'red') scheduleAI();
  });
  e.on('gameOver', ({ winner }) => {
    state.logger.log('game-over', { winner });
    state.logger.snapshot(e, 'game-over');
    showOverlay(winner);
  });
  e.on('move', ({ unit, from, to, path }) => {
    state.logger.log('move', { unit: unit.id, faction: unit.faction, from, to, path });
    if (state.renderer) state.renderer.animateMove(unit, from, to, path);
  });
  e.on('attack', ({ attacker, defender, damage, distance, pilum }) => {
    state.logger.log('attack', { attacker: attacker.id, defender: defender.id, damage, distance, pilum, defenderHp: defender.hp });
  });
  e.on('death', ({ unit }) => {
    state.logger.log('death', { unit: unit.id, faction: unit.faction, type: unit.type });
  });
  e.on('playerTurnComplete', () => {
    setTimeout(() => {
      if (!state.engine.gameOver && state.engine.currentFaction === 'blue' && !state.aiBusy) state.engine.endTurn();
    }, 350);
  });
}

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

  e.deselect();
  state.renderer.selection = null;
  updateHUD();
  state.renderer.render();
}

function refreshSelection() {
  const e = state.engine;
  state.renderer.selection = e.selected ? e.select(e.selected) : null;
}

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
  state.logger.log('ai-step-start', { unit: unit.id, type: unit.type, pos: [unit.col, unit.row] });
  const step = runAIStep(e, state.aiLevel, rng, state.logger);

  updateHUD();
  state.renderer.render();

  if (e.gameOver) { state.aiBusy = false; return; }
  if (step.done) {
    state.aiBusy = false;
    e.endTurn();
    return;
  }
  setTimeout(() => stepAI(token), state.aiSpeedMs);
}

function unitStatsLine(u) {
  const parts = [];
  parts.push('ATK ' + u.attack);
  parts.push('DEF ' + u.defense);
  parts.push('MOV ' + u.moveRange);
  if (u.pilum && !u.pilum.used) parts.push('PILUM ' + u.pilum.damage + '@' + u.pilum.range);
  if (u.rangedAttack !== null && u.meleeAttack !== null) parts.push('RNG ' + u.rangedAttack + ' / MEL ' + u.meleeAttack);
  else if (u.rangedAttack !== null) parts.push('RNG ' + u.rangedAttack);
  const range = u.minRange > 1 ? (u.minRange + '-' + u.attackRange) : String(u.attackRange);
  parts.push('R ' + range);
  if (!u.canAttackAfterMove) parts.push('no atk after move');
  return parts.join(' · ');
}

function updateHUD() {
  const e = state.engine;
  if (!e) return;
  const ind = document.getElementById('turn-indicator');
  ind.textContent = e.currentFaction === 'blue'
    ? ('Ход: Игрок (Синие) — ' + e.turnNumber)
    : ('Ход: Противник (Красные) — ' + e.turnNumber);
  ind.style.color = e.currentFaction === 'blue' ? '#88aaff' : '#ff8888';

  for (const faction of ['blue', 'red']) {
    const container = document.getElementById(faction + '-units');
    if (!container) continue;
    container.innerHTML = '';
    const alive = e.units.filter((u) => u.faction === faction);
    for (const u of alive) {
      const div = document.createElement('div');
      div.className = 'unit-card' + (u.isAlive ? '' : ' dead') + (e.selected === u ? ' selected' : '');
      const ratio = Math.max(0, u.hp / u.maxHp);
      const hpText = u.isAlive ? (u.hp + '/' + u.maxHp) : 'Погиб';
      div.innerHTML =
        '<div class="unit-head"><span class="unit-icon ' + u.faction + '">' + iconSvg(u.icon, 18, '#fff') + '</span>' +
        '<span class="unit-name">' + u.displayName + '</span></div>' +
        '<div class="unit-hp-bar"><div style="width:' + (ratio * 100) + '%"></div></div>' +
        '<div class="unit-hp-text">' + hpText + '</div>' +
        '<div class="unit-stats" title="' + unitStatsLine(u) + '">' + unitStatsLine(u) + '</div>';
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
  document.getElementById('export-log').addEventListener('click', () => {
    const data = state.logger.export();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hex-legions-log-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    a.click();
    URL.revokeObjectURL(url);
    document.getElementById('export-log').textContent = 'Лог сохранён (' + data.eventCount + ' событий)';
  });
  document.getElementById('ai-level').addEventListener('change', (ev) => {
    state.aiLevel = ev.target.value;
  });
}

window.addEventListener('DOMContentLoaded', async () => {
  try {
    await loadAssets();
    bindControls();
    startGame();
    window.__AE__ = state;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW:', e.message));
    }
  } catch (e) {
    document.body.innerHTML = '<div class="fatal">Ошибка загрузки: ' + e.message + '<br>Откройте через http-сервер: <code>python -m http.server 8090</code></div>';
  }
});
