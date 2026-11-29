// ИИ: жадный с оценкой позиции. Не зацикливается, детерминирован при переданном rng.

export const AI_LEVELS = {
  easy: { name: 'Лёгкий', aggression: 0.3, randomChance: 0.35, preferWounded: 0.3 },
  medium: { name: 'Средний', aggression: 0.7, randomChance: 0.1, preferWounded: 0.7 },
  hard: { name: 'Сложный', aggression: 1.0, randomChance: 0.0, preferWounded: 1.0 },
};

// Выбрать действие для юнита ИИ. Возвращает {action:'attack', target} | {action:'move', col, row} | {action:'wait'}
export function chooseAction(engine, unit, level = 'medium', rng = Math.random) {
  const cfg = AI_LEVELS[level] || AI_LEVELS.medium;
  const enemies = engine.getFactionUnits('blue');
  if (enemies.length === 0) return { action: 'wait' };

  // 1. Атака: если есть цель в радиусе
  if (!unit.hasAttacked) {
    const attackable = engine.attackableFor(unit);
    if (attackable.length > 0) {
      let best = null;
      let bestScore = -Infinity;
      for (const pos of attackable) {
        const target = engine.getUnitAt(pos.col, pos.row);
        if (!target) continue;
        // Оценка цели: приоритет раненым, но с элементом случайности для лёгкого
        const woundedBonus = (1 - target.hp / target.maxHp) * 100 * cfg.preferWounded;
        const threat = target.attack * 0.5;
        const score = woundedBonus + threat + (rng() * 20 * (1 - cfg.aggression));
        if (score > bestScore) { bestScore = score; best = target; }
      }
      if (best && rng() >= cfg.randomChance) return { action: 'attack', target: best };
    }
  }

  // 2. Движение к ближайшему врагу
  if (!unit.hasMoved) {
    const reachable = engine.reachableFor(unit);
    if (reachable.length > 0) {
      let best = null;
      let bestDist = Infinity;
      for (const hex of reachable) {
        let minDist = Infinity;
        for (const e of enemies) {
          const d = engine.grid.distance(hex.col, hex.row, e.col, e.row);
          if (d < minDist) minDist = d;
        }
        // Предпочитаем клетки, откуда можно атаковать
        const canAttackFrom = enemies.some((e) => engine.grid.distance(hex.col, hex.row, e.col, e.row) <= unit.attackRange);
        const score = minDist - (canAttackFrom ? 2 : 0) + rng() * (1 - cfg.aggression) * 2;
        if (score < bestDist) { bestDist = score; best = hex; }
      }
      if (best) return { action: 'move', col: best.col, row: best.row };
    }
  }

  return { action: 'wait' };
}

// Сделать ход ИИ полностью (все юниты). Использует переданные колбэки для анимации.
// Возвращает массив выполненных действий.
export function runAITurn(engine, level = 'medium', rng = Math.random) {
  const actions = [];
  const token = engine.turnToken;
  let guard = 0;
  const maxActions = engine.units.length * 3 + 10;

  while (engine.currentFaction === 'red' && !engine.gameOver && engine.turnToken === token) {
    if (guard++ > maxActions) break; // защита от зацикливания
    const units = engine.getFactionUnits('red').filter((u) => u.canAct);
    if (units.length === 0) break;
    const unit = units[0];
    const decision = chooseAction(engine, unit, level, rng);

    if (decision.action === 'attack') {
      const r = engine.attackUnit(unit, decision.target);
      actions.push({ unit: unit.id, ...decision, result: r });
    } else if (decision.action === 'move') {
      const r = engine.moveUnit(unit, decision.col, decision.row);
      actions.push({ unit: unit.id, ...decision, result: r });
      // После движения попробовать атаковать
      if (unit.canAct && !unit.hasAttacked) {
        const atk = engine.attackableFor(unit);
        if (atk.length > 0) {
          const target = engine.getUnitAt(atk[0].col, atk[0].row);
          if (target) {
            const r2 = engine.attackUnit(unit, target);
            actions.push({ unit: unit.id, action: 'attack', target, result: r2 });
          }
        }
      }
    } else {
      // Нет действий — пометить юнита как отходившего, чтобы не зациклиться
      unit.hasMoved = true;
      unit.hasAttacked = true;
      actions.push({ unit: unit.id, action: 'wait' });
    }
  }

  return actions;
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
    if (result.ok && unit.canAct && !unit.hasAttacked) {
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

