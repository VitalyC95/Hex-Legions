// Стратегия: оценка баланса сил и выбор общего поведения ИИ на ход.
import { UNIT_VALUE } from './evaluate.js';

export const STANCES = {
  ASSAULT: 'assault',
  CAUTIOUS: 'cautious',
  DEFEND: 'defend',
};

// Боевой потенциал юнита: базовая ценность × HP × бонус дальности × сила атаки × пилум
export function unitPower(u) {
  if (!u.isAlive) return 0;
  const base = UNIT_VALUE[u.type] || 50;
  const hpFactor = u.hp / u.maxHp;
  const rangeBonus = u.attackRange > 1 ? 1.35 : 1.0;
  const atk = u.rangedAttack !== null ? u.rangedAttack : u.attack;
  const attackFactor = atk / 30;
  const pilumBonus = u.pilum && !u.pilum.used ? 1.15 : 1.0;
  return base * hpFactor * rangeBonus * attackFactor * pilumBonus;
}

export function forcePower(engine, faction) {
  return engine.units.filter(u => u.faction === faction).reduce((s, u) => s + unitPower(u), 0);
}

// Соотношение сил: > 1.15 — уверенная атака, 0.85..1.15 — осторожно, < 0.85 — оборона
// Но если совсем безнадёжно (<0.5) — лучше атаковать отчаянно, чем стоять.
export function chooseStance(engine, faction) {
  const my = forcePower(engine, faction);
  const enemy = forcePower(engine, faction === 'red' ? 'blue' : 'red');
  if (enemy === 0) return STANCES.ASSAULT;
  if (my === 0) return STANCES.DEFEND;
  const ratio = my / enemy;
  if (ratio < 0.5) return STANCES.ASSAULT; // отчаянная атака — иначе разобьют по частям
  if (ratio >= 1.15) return STANCES.ASSAULT;
  if (ratio >= 0.85) return STANCES.CAUTIOUS;
  return STANCES.DEFEND;
}

export function stanceLabel(stance) {
  return { assault: 'уверенная атака', cautious: 'осторожная атака', defend: 'оборона' }[stance] || stance;
}
