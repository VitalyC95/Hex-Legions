// Оценка позиции для ИИ: материал + threat map + opportunities + предпочтения по дальности.
// Чистые функции, без DOM.

export const UNIT_VALUE = {
  legionary: 100,
  archer: 110,
  spearman: 100,
  cavalry: 130,
  ballista: 90,
};

const NEUTRAL = () => 0.5;

// Может ли юнит e атаковать клетку (col,row) в следующем ходу (с учётом движения)?
function canThreaten(engine, e, col, row) {
  const d = engine.grid.distance(e.col, e.row, col, row);
  if (d === 0) return false;
  const maxR = e.effectiveMaxRange();
  const minR = e.minRange;
  // уже в радиусе
  if (d >= minR && d <= maxR) return true;
  // может подойти и ударить
  if (d <= e.moveRange + maxR) {
    // после движения можно встать на расстояние minR..maxR
    const closestAfterMove = Math.max(minR, d - e.moveRange);
    const farthestAfterMove = Math.min(maxR, d + e.moveRange);
    if (closestAfterMove <= maxR && farthestAfterMove >= minR) return true;
  }
  return false;
}

// Threat map: для каждого юнита faction — сколько урона он получит в след ходу от всех достижимых врагов.
export function threatScore(engine, faction) {
  const myUnits = engine.getFactionUnits(faction);
  const enemies = engine.getFactionUnits(faction === 'red' ? 'blue' : 'red');
  if (myUnits.length === 0) return 0;

  let score = 0;
  for (const u of myUnits) {
    let incoming = 0;
    for (const e of enemies) {
      if (!canThreaten(engine, e, u.col, u.row)) continue;
      const d = engine.grid.distance(e.col, e.row, u.col, u.row);
      const eff = Math.min(d, e.effectiveMaxRange());
      incoming += e.computeDamage(u, eff, NEUTRAL);
    }
    const hpRatio = u.hp / u.maxHp;
    // штраф: чем больше могут снять и чем ценнее юнит, тем больнее
    const value = UNIT_VALUE[u.type] || 50;
    score -= incoming * hpRatio * (value / 100) * 0.45;
  }
  return score;
}

// Opportunities: для каждого юнита — сколько урона он может нанести в след ходу.
export function opportunityScore(engine, faction) {
  const myUnits = engine.getFactionUnits(faction);
  const enemies = engine.getFactionUnits(faction === 'red' ? 'blue' : 'red');
  if (myUnits.length === 0) return 0;

  let score = 0;
  for (const u of myUnits) {
    let best = 0;
    for (const e of enemies) {
      const d = engine.grid.distance(u.col, u.row, e.col, e.row);
      const maxR = u.effectiveMaxRange();
      const minR = u.minRange;
      let dmg = 0;
      if (d >= minR && d <= maxR) {
        dmg = u.computeDamage(e, d, NEUTRAL);
      } else if (d <= u.moveRange + maxR) {
        // подойти и ударить
        dmg = u.computeDamage(e, 1, NEUTRAL) * 0.7;
      }
      // приоритет раненым целям
      const finishBonus = e.hp <= dmg ? 1.5 : 1.0;
      const total = dmg * finishBonus * (UNIT_VALUE[e.type] || 50) / 100;
      if (total > best) best = total;
    }
    score += best * 0.3;
  }
  return score;
}

// Предпочтения по дальности: дальники держатся вне мили, ближники — рядом с целью.
export function positioningScore(engine, faction) {
  const myUnits = engine.getFactionUnits(faction);
  const enemies = engine.getFactionUnits(faction === 'red' ? 'blue' : 'red');
  if (myUnits.length === 0 || enemies.length === 0) return 0;

  let score = 0;
  for (const u of myUnits) {
    let minDist = Infinity;
    for (const e of enemies) {
      const d = engine.grid.distance(u.col, u.row, e.col, e.row);
      if (d < minDist) minDist = d;
    }
    if (!isFinite(minDist)) continue;
    const hpRatio = u.hp / u.maxHp;

    if (u.attackRange > 1) {
      // Дальник: чем ближе к minRange, тем безопаснее; вплотную — плохо
      if (minDist < u.minRange) {
        score -= 18 * hpRatio;
      } else if (minDist >= u.minRange && minDist <= u.attackRange) {
        score += 8;
        // баллиста любит дальний край диапазона
        if (u.minRange > 1) score += (minDist - u.minRange) * 1.5;
      } else {
        // слишком далеко — не достаёт, но не смертельно
        score -= Math.min(minDist - u.attackRange, 5) * 1.5;
      }
    } else {
      // Ближник: бонус за нахождение в радиусе удара, штраф за раненых в близком контакте
      if (minDist === 1) score += 6;
      else if (minDist <= u.moveRange) score += 2;
      // раненый ближник хочет отойти
      if (hpRatio < 0.35 && minDist <= 2) score -= 10 * (1 - hpRatio);
    }
  }
  return score;
}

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

export function evaluate(engine, faction) {
  if (engine.gameOver) {
    if (engine.winner === faction) return 100000;
    if (engine.winner) return -100000;
    return 0;
  }
  return materialScore(engine, faction)
    + threatScore(engine, faction)
    + opportunityScore(engine, faction)
    + positioningScore(engine, faction);
}
