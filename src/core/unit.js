// Юнит и его состояние. Чистая логика, без DOM.

export class Unit {
  constructor({ id, type, faction, col, row, stats }) {
    if (!id) throw new Error('unit: id required');
    if (faction !== 'blue' && faction !== 'red') throw new Error('unit: faction must be blue|red');
    this.id = id;
    this.type = type || 'legionary';
    this.faction = faction;
    this.col = col;
    this.row = row;

    // Базовые характеристики (копируем, чтобы не менять конфиг)
    this.maxHp = stats.hp;
    this.hp = stats.hp;
    this.attack = stats.attack;
    this.defense = stats.defense;
    this.moveRange = stats.moveRange;
    this.attackRange = stats.attackRange;

    // Состояние хода
    this.hasMoved = false;
    this.hasAttacked = false;
  }

  get isAlive() { return this.hp > 0; }

  // Может ещё действовать в этом ходу?
  get canAct() { return this.isAlive && (!this.hasMoved || !this.hasAttacked); }

  resetTurn() {
    this.hasMoved = false;
    this.hasAttacked = false;
  }

  // Урон: атака - защита + разброс [-5..+5], минимум 5. rng — функция [0,1).
  computeDamage(target, rng = Math.random) {
    const base = this.attack - target.defense;
    const spread = Math.floor(rng() * 11) - 5;
    return Math.max(5, base + spread);
  }

  // Применить урон. Возвращает нанесённый урон.
  takeDamage(amount) {
    const before = this.hp;
    this.hp = Math.max(0, this.hp - amount);
    return before - this.hp;
  }
}

export function createUnitsFromConfig(config, factionStats) {
  // config: [{ id, type, faction, col, row }]
  return config.map((u) => {
    const stats = factionStats[u.type];
    if (!stats) throw new Error(`unknown unit type: ${u.type}`);
    return new Unit({ ...u, stats });
  });
}
