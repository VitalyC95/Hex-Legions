import { evaluate } from './evaluate.js';
import { chooseStance, STANCES } from './strategy.js';

export const AI_LEVELS = {
  easy:   { name: 'Лёгкий',  depth: 0, randomChance: 0.4 },
  medium: { name: 'Средний', depth: 1, randomChance: 0.05 },
  hard:   { name: 'Сложный', depth: 2, randomChance: 0.0 },
};

const NODE_LIMIT = 4000;
let nodes = 0;

function acts(engine, unit, limit) {
  const out = [];
  if (!unit.hasAttacked && !(unit.hasMoved && !unit.canAttackAfterMove)) {
    for (const p of engine.attackableFor(unit)) {
      const t = engine.getUnitAt(p.col, p.row);
      if (t) out.push({ kind: 'attack', target: t });
    }
  }
  if (!unit.hasMoved) {
    const r = engine.reachableFor(unit);
    const en = engine.getFactionUnits(unit.faction === 'red' ? 'blue' : 'red');
    if (en.length > 0) {
      r.sort((a, b) => {
        const da = Math.min(...en.map(e => engine.grid.distance(a.col, a.row, e.col, e.row)));
        const db = Math.min(...en.map(e => engine.grid.distance(b.col, b.row, e.col, e.row)));
        return da - db;
      });
      for (const h of r.slice(0, limit)) out.push({ kind: 'move', col: h.col, row: h.row });
    }
  }
  return out;
}

const NEUTRAL_RNG = () => 0.5; // средний урон, детерминированный поиск

function apply(clone, unitId, a) {
  const u = clone.units.find(x => x.id === unitId);
  if (!u) return;
  if (a.kind === 'attack') {
    const t = clone.units.find(x => x.id === a.target.id);
    if (t) clone.attackUnit(u, t, NEUTRAL_RNG);
  } else if (a.kind === 'move') {
    clone.moveUnit(u, a.col, a.row);
  }
}

function postMoveAttack(c, unitId) {
  const u = c.units.find(x => x.id === unitId);
  if (!u || !u.canAct || u.hasAttacked || !u.canAttackAfterMove) return;
  const atks = c.attackableFor(u);
  if (atks.length === 0) return;
  const t = c.getUnitAt(atks[0].col, atks[0].row);
  if (t) c.attackUnit(u, t, NEUTRAL_RNG);
}

function mm(engine, depth, alpha, beta, me, stance) {
  nodes++;
  if (nodes > NODE_LIMIT) return evaluate(engine, me, stance);
  if (depth <= 0 || engine.gameOver) return evaluate(engine, me, stance);
  const units = engine.getFactionUnits(engine.currentFaction).filter(u => u.canAct);
  if (units.length === 0) {
    const c = engine.clone();
    c.endTurn();
    return mm(c, depth - 1, alpha, beta, me, stance);
  }
  const u = units[0];
  const list = acts(engine, u, 6);
  if (list.length === 0) {
    const c = engine.clone();
    const u2 = c.units.find(x => x.id === u.id);
    if (u2) { u2.hasMoved = true; u2.hasAttacked = true; }
    return mm(c, depth, alpha, beta, me, stance);
  }
  const maxing = engine.currentFaction === me;
  let best = maxing ? -Infinity : Infinity;
  for (const a of list) {
    const c = engine.clone();
    apply(c, u.id, a);
    if (a.kind === 'move') postMoveAttack(c, u.id);
    const v = mm(c, depth - 1, alpha, beta, me, stance);
    if (maxing) {
      if (v > best) best = v;
      if (best > alpha) alpha = best;
    } else {
      if (v < best) best = v;
      if (best < beta) beta = best;
    }
    if (beta <= alpha) break;
  }
  return best;
}

function choose(engine, unit, depth, rng, randChance, logger) {
  const list = acts(engine, unit, 20);
  if (list.length === 0) return { action: 'wait' };
  if (rng() < randChance) {
    const r = list[Math.floor(rng() * list.length)];
    const res = r.kind === 'attack' ? { action: 'attack', target: r.target } : { action: 'move', col: r.col, row: r.row };
    if (logger) logger.log('ai-random', { unit: unit.id, action: res });
    return res;
  }
  const stance = chooseStance(engine, 'red');
  const candidates = [];
  let best = list[0];
  let bestV = -Infinity;
  for (const a of list) {
    nodes = 0;
    const c = engine.clone();
    apply(c, unit.id, a);
    if (a.kind === 'move') postMoveAttack(c, unit.id);
    const v = mm(c, depth, -Infinity, Infinity, 'red', stance);
    candidates.push({ action: a.kind, target: a.target?.id, col: a.col, row: a.row, score: Math.round(v * 10) / 10 });
    if (v > bestV) { bestV = v; best = a; }
  }
  candidates.sort((x, y) => y.score - x.score);
  if (logger) logger.log('ai-choice', {
    unit: unit.id, unitType: unit.type, stance, depth,
    candidates: candidates.slice(0, 8),
    chosen: best.kind === 'attack' ? { kind: 'attack', target: best.target.id } : { kind: 'move', col: best.col, row: best.row },
  });
  if (best.kind === 'attack') return { action: 'attack', target: best.target };
  return { action: 'move', col: best.col, row: best.row };
}

export function chooseAction(engine, unit, level = 'medium', rng = Math.random, logger = null) {
  const cfg = AI_LEVELS[level] || AI_LEVELS.medium;
  return choose(engine, unit, cfg.depth, rng, cfg.randomChance, logger);
}

export function runAIStep(engine, level = 'medium', rng = Math.random, logger = null) {
  if (engine.gameOver || engine.currentFaction !== 'red') return { done: true };
  const units = engine.getFactionUnits('red').filter(u => !engine.isDone(u));
  if (units.length === 0) return { done: true };
  const unit = units[0];
  const d = chooseAction(engine, unit, level, rng, logger);
  let result;
  if (d.action === 'attack') {
    result = engine.attackUnit(unit, d.target);
  } else if (d.action === 'move') {
    result = engine.moveUnit(unit, d.col, d.row);
    if (result.ok && unit.canAct && !unit.hasAttacked && unit.canAttackAfterMove) {
      const atk = engine.attackableFor(unit);
      if (atk.length > 0) {
        const t = engine.getUnitAt(atk[0].col, atk[0].row);
        if (t) result = engine.attackUnit(unit, t);
      }
    }
  } else {
    unit.hasMoved = true;
    unit.hasAttacked = true;
    result = { ok: true, waited: true };
  }
  return { done: false, unit: unit.id, decision: d, result };
}

export function runAITurn(engine, level = 'medium', rng = Math.random, logger = null) {
  const actions = [];
  const token = engine.turnToken;
  let guard = 0;
  const max = engine.units.length * 5 + 30;
  while (engine.currentFaction === 'red' && !engine.gameOver && engine.turnToken === token) {
    if (guard++ > max) break;
    const s = runAIStep(engine, level, rng, logger);
    if (s.done) break;
    actions.push(s);
  }
  return actions;
}
