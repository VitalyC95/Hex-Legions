// Оценка позиции для ИИ: материал + threat map + opportunities + positioning.
// Stance-aware: assault / cautious / defend меняют веса.
import { STANCES } from './strategy.js';

export const UNIT_VALUE = {
  legionary: 100,
  archer: 110,
  spearman: 100,
  cavalry: 130,
  ballista: 90,
};

const NEUTRAL = () => 0.5;

// Может ли юнит e угрожать клетке (col,row) в следующем ходу?
function canThreaten(engine, e, col, row) {
  const d = engine.grid.distance(e.col, e.row, col, row);
  if (d === 0) return false;
  const maxR = e.effectiveMaxRange();
  const minR = e.minRange;
  if (d >= minR && d <= maxR) return true;
  if (d <= e.moveRange + maxR) {
    const closest = Math.max(minR, d - e.moveRange);
    const farthest = Math.min(maxR, d + e.moveRange);
    if (closest <= maxR && farthest >= minR) return true;
  }
  return false;
}

export function threatScore(engine, faction, stance) {
  const myUnits = engine.getFactionUnits(faction);
  const enemies = engine.getFactionUnits(faction === 'red' ? 'blue' : 'red');
  if (myUnits.length === 0) return 0;

  // В обороне угроза учитывается сильнее (не подпускать), в атаке — слабее (идём на риск)
  const weight = stance === STANCES.DEFEND ? 0.65 : (stance === STANCES.CAUTIOUS ? 0.5 : 0.35);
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
    const value = UNIT_VALUE[u.type] || 50;
    // дальники — ценнее, штраф за угрозу им выше
    const rangeFactor = u.attackRange > 1 ? 1.4 : 1.0;
    score -= incoming * hpRatio * (value / 100) * rangeFactor * weight;
  }
  return score;
}

export function opportunityScore(engine, faction, stance) {
  const myUnits = engine.getFactionUnits(faction);
  const enemies = engine.getFactionUnits(faction === 'red' ? 'blue' : 'red');
  if (myUnits.length === 0) return 0;

  // В атаке возможности важнее, в обороне — меньше
  const weight = stance === STANCES.ASSAULT ? 0.4 : (stance === STANCES.CAUTIOUS ? 0.3 : 0.2);
  let score = 0;
  for (const u of myUnits) {
    let best = 0;
    for (const e of enemies) {
      const d = engine.grid.distance(u.col, u.row, e.col, e.row);
      const maxR = u.effectiveMaxRange();
      const minR = u.minRange;
      let dmg = 0;
      if (d >= minR && d <= maxR) dmg = u.computeDamage(e, d, NEUTRAL);
      else if (d <= u.moveRange + maxR) dmg = u.computeDamage(e, 1, NEUTRAL) * 0.7;
      const finishBonus = e.hp <= dmg ? 1.6 : 1.0;
      // дальники должны бить, а не стоять
      const rangeBias = u.attackRange > 1 ? 1.15 : 1.0;
      const total = dmg * finishBonus * rangeBias * (UNIT_VALUE[e.type] || 50) / 100;
      if (total > best) best = total;
    }
    score += best * weight;
  }
  return score;
}

// Сплочённость: штраф за изолированных (отрыв от своих > 4 гексов)
export function cohesionScore(engine, faction, stance) {
  const myUnits = engine.getFactionUnits(faction);
  if (myUnits.length < 2) return 0;
  // в атаке строем можно пренебречь, в обороне/осторожной — важно
  const weight = stance === STANCES.ASSAULT ? 0.5 : (stance === STANCES.CAUTIOUS ? 1.5 : 2.0);
  let score = 0;
  for (const u of myUnits) {
    let nearest = Infinity;
    for (const o of myUnits) {
      if (o === u) continue;
      const d = engine.grid.distance(u.col, u.row, o.col, o.row);
      if (d < nearest) nearest = d;
    }
    if (nearest > 4) score -= (nearest - 4) * 6 * weight;
  }
  return score;
}

// Позиционирование: дальники держат дистанцию, ближники — рядом с целью, в обороне — защищают дальников.
export function positioningScore(engine, faction, stance) {
  const myUnits = engine.getFactionUnits(faction);
  const enemies = engine.getFactionUnits(faction === 'red' ? 'blue' : 'red');
  if (myUnits.length === 0 || enemies.length === 0) return 0;

  let score = 0;
  // Дальники
  const ranged = myUnits.filter(u => u.attackRange > 1);
  const melee = myUnits.filter(u => u.attackRange === 1);

  for (const u of ranged) {
    let minDist = Infinity;
    for (const e of enemies) {
      const d = engine.grid.distance(u.col, u.row, e.col, e.row);
      if (d < minDist) minDist = d;
    }
    if (!isFinite(minDist)) continue;
    const hpRatio = u.hp / u.maxHp;
    if (minDist < u.minRange) {
      // вплотную — очень плохо
      score -= 22 * hpRatio;
    } else if (minDist >= u.minRange && minDist <= u.attackRange) {
      score += 10;
      // баллиста любит дальний край (5 из 5), лучник — середину
      if (u.minRange > 1) score += (minDist - u.minRange) * 2.5;
      else score += 2;
    } else {
      score -= Math.min(minDist - u.attackRange, 6) * 1.8;
    }
    // В обороне — дальники должны быть ЗА ближниками
    if (stance === STANCES.DEFEND && melee.length > 0) {
      const nearestEnemyDist = minDist;
      let meleeCloser = 0;
      for (const m of melee) {
        let md = Infinity;
        for (const e of enemies) {
          const d = engine.grid.distance(m.col, m.row, e.col, e.row);
          if (d < md) md = d;
        }
        if (md < nearestEnemyDist) meleeCloser++;
      }
      if (meleeCloser > 0) score += 4 * meleeCloser;
    }
  }

  for (const u of melee) {
    let minDist = Infinity;
    for (const e of enemies) {
      const d = engine.grid.distance(u.col, u.row, e.col, e.row);
      if (d < minDist) minDist = d;
    }
    if (!isFinite(minDist)) continue;
    const hpRatio = u.hp / u.maxHp;

    if (stance === STANCES.ASSAULT) {
      // в атаке лезем вперёд
      if (minDist === 1) score += 7;
      else if (minDist <= u.moveRange) score += 3;
      if (hpRatio < 0.35 && minDist <= 2) score -= 8 * (1 - hpRatio);
    } else if (stance === STANCES.CAUTIOUS) {
      // умеренно: в зоне удара — хорошо, но не лезем вглубь
      if (minDist === 1) score += 5;
      else if (minDist <= u.moveRange) score += 1;
      if (hpRatio < 0.5 && minDist <= 1) score -= 10 * (1 - hpRatio);
    } else {
      // DEFEND: ближники создают стену ПЕРЕД дальниками
      if (ranged.length > 0) {
        let minToRanged = Infinity;
        for (const r of ranged) {
          const d = engine.grid.distance(u.col, u.row, r.col, r.row);
          if (d < minToRanged) minToRanged = d;
        }
        if (minToRanged <= 2 && minToRanged >= 1) score += 9;
        else if (minToRanged > 3) score -= 4 * (minToRanged - 3);
      }
      if (minDist === 1) score += 2;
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

export function evaluate(engine, faction, stance = STANCES.CAUTIOUS) {
  if (engine.gameOver) {
    if (engine.winner === faction) return 100000;
    if (engine.winner) return -100000;
    return 0;
  }
  return materialScore(engine, faction)
    + threatScore(engine, faction, stance)
    + opportunityScore(engine, faction, stance)
    + cohesionScore(engine, faction, stance)
    + positioningScore(engine, faction, stance);
}
