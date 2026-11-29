// ИИ: жадный с оценкой позиции. Не зацикливается, детерминирован при переданном rng.

export const AI_LEVELS = {
  easy: { name: 'Лёгкий', aggression: 0.3, randomChance: 0.35, preferWounded: 0.3 },
  medium: { name: 'Средний', aggression: 0.7, randomChance: 0.1, preferWounded: 0.7 },
  hard: { name: 'Сложный', aggression: 1.0, randomChance: 0.0, preferWounded: 1.0 },
};

// Может ли юнит атаковать с клетки (col,row) цель на дистанции dist?
function canStrikeFrom(unit, engine, hex, target) {
  const d = engine.grid.distance(hex.col, hex.row, target.col, target.row);
  if (d < unit.minRange) return false;
  if (d > unit.effectiveMaxRange()) return false;
  if (d > 1 && !unit.rangedAttack && !(unit.pilum && !unit.pilum.used)) return false;
  return true;
}

// Выбрать действие для юнита ИИ. {action:'attack', target} | {action:'move', col, row} | {action:'wait'}
export function chooseAction(engine, unit, level = 'medium', rng = Math.random) {
  const cfg = AI_LEVELS[level] || AI_LEVELS.medium;
  const enemies = engine.getFactionUnits('blue');
  if (enemies.length === 0) return { action: 'wait' };

  // 1. Атака: если есть цель в радиусе
  if (!unit.hasAttacked && !(unit.hasMoved && !unit.canAttackAfterMove)) {
    const attackable = engine.attackableFor(unit);
    if (attackable.length > 0) {
      let best = null;
      let bestScore = -Infinity;
      for (const pos of attackable) {
        const target = engine.getUnitAt(pos.col, pos.row);
        if (!target) continue;
        const woundedBonus = (1 - target.hp / target.maxHp) * 100 * cfg.preferWounded;
        const threat = target.attack * 0.5;
        const score = woundedBonus + threat + (rng() * 20 * (1 - cfg.aggression));
        if (score > bestScore) { bestScore = score; best = target; }
      }
      if (best && rng() >= cfg.randomChance) return { action: 'attack', target: best };
    }
  }

  // 2. Движение: ищем клетку, откуда можно ударить, иначе — ближе к врагу
  if (!unit.hasMoved) {
    const reachable = engine.reachableFor(unit);
    if (reachable.length > 0) {
      let best = null;
      let bestScore = Infinity;
      for (const hex of reachable) {
        let minDist = Infinity;
        let canStrike = false;
        for (const e of enemies) {
          const d = engine.grid.distance(hex.col, hex.row, e.col, e.row);
          if (d < minDist) minDist = d;
          if (canStrikeFrom(unit, engine, hex, e)) canStrike = true;
        }
        const score = minDist - (canStrike ? 3 : 0) + rng() * (1 - cfg.aggression) * 2;
        if (score < bestScore) { bestScore = score; best = hex; }
      }
      if (best) return { action: 'move', col: best.col, row: best.row };
    }
  }

  return { action: 'wait' };
}

// Один шаг ИИ: одно действие одного юнита. { done } — больше нечего делать.
export function runAIStep(engine, level = 'medium', rng = Math.random) {
  if (engine.gameOver || engine.currentFaction !== 'red') return { done: true };
  const units = engine.getFactionUnits('red').filter((u) => u.canAct);
  if (units.length === 0) return { done: true };
  const unit = units[0];
  const decision = chooseAction(engine, unit, level, rng);
  let result;
  if (decision.action === 'attack') {
    result = engine.attackUnit(unit, decision.target);
  } else if (decision.action === 'move') {
    result = engine.moveUnit(unit, decision.col, decision.row);
    // После движения попробовать атаковать, если разрешено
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
  return { done: false, unit: unit.id, decision, result };
}

// Полный ход ИИ (для тестов/headless). Возвращает массив действий.
export function runAITurn(engine, level = 'medium', rng = Math.random) {
  const actions = [];
  const token = engine.turnToken;
  let guard = 0;
  const maxActions = engine.units.length * 4 + 20;
  while (engine.currentFaction === 'red' && !engine.gameOver && engine.turnToken === token) {
    if (guard++ > maxActions) break;
    const step = runAIStep(engine, level, rng);
    if (step.done) break;
    actions.push(step);
  }
  return actions;
}
