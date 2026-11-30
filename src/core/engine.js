// Игровой движок: состояния, фазы хода, события. Без DOM, чистый JS.
import { Unit } from './unit.js';
import { GameMap } from './map.js';
import { HexGrid } from './hex.js';
import { dijkstra, reconstructPath } from './pathfinding.js';

export const PHASE = { MOVE: 'move', ATTACK: 'attack', DONE: 'done' };

export class Engine {
  constructor({ cols, rows, seed = 'default', hexSize = 36, units: unitConfig = [], unitTypes = {} }) {
    this.grid = new HexGrid(cols, rows, hexSize);
    this.map = new GameMap(cols, rows, seed);
    this.unitTypes = unitTypes;
    this.units = unitConfig.map((u) => {
      const stats = unitTypes[u.type];
      if (!stats) throw new Error(`unknown unit type: ${u.type}`);
      return new Unit({ ...u, stats });
    });

    // Очищаем стартовые клетки
    for (const u of this.units) this.map.clear(u.col, u.row);

    this.currentFaction = 'blue';
    this.turnNumber = 1;
    this.turnToken = 0;
    this.gameOver = false;
    this.winner = null;
    this.selected = null;
    this.listeners = new Map();
  }

  // ─── События ───
  on(event, handler) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(handler);
    return () => this.off(event, handler);
  }

  off(event, handler) {
    const list = this.listeners.get(event);
    if (!list) return;
    const i = list.indexOf(handler);
    if (i !== -1) list.splice(i, 1);
  }

  emit(event, payload) {
    const list = this.listeners.get(event);
    if (list) for (const h of list) h(payload);
  }

  // ─── Клонирование (для ИИ) ───
  clone() {
    const e = new Engine({
      cols: this.grid.cols,
      rows: this.grid.rows,
      seed: this.map.seed,
      hexSize: this.grid.hexSize,
      units: this.units.map((u) => ({ id: u.id, type: u.type, faction: u.faction, col: u.col, row: u.row })),
      unitTypes: this.unitTypes,
    });
    for (let i = 0; i < this.units.length; i++) {
      const src = this.units[i];
      const dst = e.units[i];
      dst.hp = src.hp;
      dst.hasMoved = src.hasMoved;
      dst.hasAttacked = src.hasAttacked;
      if (dst.pilum && src.pilum) dst.pilum.used = src.pilum.used;
    }
    for (let r = 0; r < this.grid.rows; r++) {
      for (let c = 0; c < this.grid.cols; c++) {
        e.map.terrain[r][c] = { ...this.map.terrain[r][c] };
      }
    }
    e.currentFaction = this.currentFaction;
    e.turnNumber = this.turnNumber;
    e.turnToken = this.turnToken;
    e.gameOver = this.gameOver;
    e.winner = this.winner;
    return e;
  }

  // ─── Информация ───
  getUnitAt(col, row) {
    return this.units.find((u) => u.isAlive && u.col === col && u.row === row) || null;
  }

  getFactionUnits(faction) {
    return this.units.filter((u) => u.faction === faction && u.isAlive);
  }

  get blockers() {
    const set = new Set();
    for (const u of this.units) if (u.isAlive) set.add(`${u.col},${u.row}`);
    return set;
  }

  // ─── Действия ───
  select(unit) {
    if (!unit || !unit.isAlive) return null;
    if (unit.faction !== this.currentFaction) return null;
    this.selected = unit;
    return {
      unit,
      reachable: unit.hasMoved ? [] : this.reachableFor(unit),
      attackable: unit.hasAttacked ? [] : this.attackableFor(unit),
    };
  }

  deselect() {
    this.selected = null;
  }

  reachableFor(unit) {
    const dist = dijkstra(this.grid, this.map, unit, this.blockers, unit.moveRange);
    const out = [];
    for (const [k, v] of dist) {
      if (v.col === unit.col && v.row === unit.row) continue;
      if (v.cost > unit.moveRange) continue;
      out.push({ col: v.col, row: v.row, cost: v.cost, path: reconstructPath(dist, v.col, v.row) });
    }
    return out;
  }

  attackableFor(unit) {
    const out = [];
    // После движения атаковать нельзя (баллиста), если ход уже сделан
    if (unit.hasMoved && !unit.canAttackAfterMove) return out;
    const maxRange = unit.effectiveMaxRange();
    for (let r = 0; r < this.grid.rows; r++) {
      for (let c = 0; c < this.grid.cols; c++) {
        const d = this.grid.distance(unit.col, unit.row, c, r);
        if (d >= unit.minRange && d <= maxRange && d > 0) {
          const target = this.getUnitAt(c, r);
          if (target && target.faction !== unit.faction) out.push({ col: c, row: r, distance: d });
        }
      }
    }
    return out;
  }

  moveUnit(unit, col, row) {
    if (this.gameOver) return { ok: false, error: 'game over' };
    if (unit.faction !== this.currentFaction) return { ok: false, error: 'not your turn' };
    if (unit.hasMoved) return { ok: false, error: 'already moved' };
    const target = this.getUnitAt(col, row);
    if (target && target !== unit) return { ok: false, error: 'cell occupied' };

    const reachable = this.reachableFor(unit).find((h) => h.col === col && h.row === row);
    if (!reachable) return { ok: false, error: 'unreachable' };

    const from = { col: unit.col, row: unit.row };
    unit.col = col;
    unit.row = row;
    unit.hasMoved = true;
    this.emit('move', { unit, from, to: { col, row }, path: reachable.path });
    this.afterAction(unit);
    return { ok: true, path: reachable.path };
  }

  attackUnit(attacker, defender, rng = Math.random) {
    if (this.gameOver) return { ok: false, error: 'game over' };
    if (attacker.faction !== this.currentFaction) return { ok: false, error: 'not your turn' };
    if (attacker.hasAttacked) return { ok: false, error: 'already attacked' };
    if (attacker.hasMoved && !attacker.canAttackAfterMove) return { ok: false, error: 'cannot attack after move' };
    const d = this.grid.distance(attacker.col, attacker.row, defender.col, defender.row);
    if (d === 0) return { ok: false, error: 'same cell' };
    if (d < attacker.minRange) return { ok: false, error: 'too close (min range ' + attacker.minRange + ')' };
    if (d > attacker.effectiveMaxRange()) return { ok: false, error: 'out of range' };
    if (!attacker.canReachDistance(d)) return { ok: false, error: 'cannot attack at this distance' };

    const isPilum = attacker.pilum && !attacker.pilum.used && d <= attacker.pilum.range && d > 1;
    const damage = attacker.computeDamage(defender, d, rng);
    const dealt = defender.takeDamage(damage);
    if (isPilum) attacker.pilum.used = true;
    attacker.hasAttacked = true;
    attacker.hasMoved = true;

    this.emit('attack', { attacker, defender, damage: dealt, distance: d, pilum: isPilum });
    if (!defender.isAlive) this.emit('death', { unit: defender });

    this.checkWin();
    this.afterAction(attacker);
    return { ok: true, damage: dealt, killed: !defender.isAlive, distance: d, pilum: isPilum };
  }

  // Юнит больше не может ничего сделать в этом ходу?
  isDone(unit) {
    if (!unit.isAlive) return true;
    if (!unit.hasMoved) return false;
    if (!unit.hasAttacked) {
      // сходил, но атаковать нечем/некого — считаем завершённым
      if (unit.canAttackAfterMove && this.attackableFor(unit).length > 0) return false;
      if (!unit.canAttackAfterMove) return true;
      return true;
    }
    return true;
  }

  // После действия: если все отходили — авто-конец хода игрока
  afterAction(unit) {
    if (this.gameOver) return;
    if (this.currentFaction !== 'blue') return;
    const alive = this.getFactionUnits('blue');
    const allDone = alive.length > 0 && alive.every((u) => this.isDone(u));
    if (allDone) this.emit('playerTurnComplete', {});
  }

  endTurn() {
    if (this.gameOver) return;
    this.turnToken++;
    const next = this.currentFaction === 'blue' ? 'red' : 'blue';
    if (next === 'blue') this.turnNumber++;
    this.currentFaction = next;
    for (const u of this.units) if (u.faction === next) u.resetTurn();
    this.selected = null;
    this.emit('turnChange', { faction: next, turn: this.turnNumber, token: this.turnToken });
  }

  checkWin() {
    const blueAlive = this.getFactionUnits('blue').length > 0;
    const redAlive = this.getFactionUnits('red').length > 0;
    if (!blueAlive || !redAlive) {
      this.gameOver = true;
      this.winner = blueAlive ? 'blue' : 'red';
      this.emit('gameOver', { winner: this.winner });
    }
  }
}
