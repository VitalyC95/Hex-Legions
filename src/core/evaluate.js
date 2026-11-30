// Оценка позиции для ИИ. Чистая функция, без DOM.

// Базовая ценность юнита
export const UNIT_VALUE = {
  legionary: 100,
  archer: 110,
  spearman: 100,
  cavalry: 130,
  ballista: 90,
};

// Материал: сумма (ценность типа × доля HP) со знаком фракции.
export function materialScore(engine, faction) {
  let score = 0;
  for (const u of engine.units) {
    if (!u.isAlive) continue;
    const base = UNIT_VALUE[u.type] || 50;
    const hpFactor = u.hp / u.maxHp;
    const sign = u.faction === faction ? 1 : -1;
    score += sign * base * hpFactor;
  }
  return score;
}

// Позиционный бонус: ближники приближаются, дальники держат дистанцию, раненые отходят.
export function positionScore(engine, faction) {
  let score = 0;
  const enemies = engine.units.filter((u) => u.isAlive && u.faction !== faction);
  if (enemies.length === 0) return 0;

  for (const u of engine.units) {
    if (!u.isAlive || u.faction !== faction) continue;

    let minDist = Infinity;
    for (const e of enemies) {
      const d = engine.grid.distance(u.col, u.row, e.col, e.row);
      if (d < minDist) minDist = d;
    }
    if (!isFinite(minDist)) continue;

    const hpRatio = u.hp / u.maxHp;
    const wounded = hpRatio < 0.4;

    if (u.attackRange > 1) {
      // Дальник: идеал — в диапазоне [minRange, attackRange], не вплотную
      const ideal = (u.minRange + u.attackRange) / 2;
      const diff = Math.abs(minDist - ideal);
      score -= diff * 3;
      if (wounded) score += Math.min(minDist, 4) * 1.5; // раненый держится дальше
    } else {
      // Ближник: чем ближе, тем лучше, но раненый отходит
      score -= minDist * 2;
      if (wounded) score += Math.min(minDist, 3) * 2;
    }
  }
  return score;
}

// Общая оценка позиции с точки зрения faction.
export function evaluate(engine, faction) {
  if (engine.gameOver) {
    if (engine.winner === faction) return 100000;
    if (engine.winner) return -100000;
    return 0;
  }
  return materialScore(engine, faction) + positionScore(engine, faction);
}
