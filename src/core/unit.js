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

    this.displayName = stats.name || this.type;
    this.icon = stats.icon || '?';

    this.maxHp = stats.hp;
    this.hp = stats.hp;
    this.attack = stats.attack;
    this.defense = stats.defense;
    this.moveRange = stats.moveRange;
    this.attackRange = stats.attackRange;
    this.minRange = stats.minRange ?? 1;
    this.canAttackAfterMove = stats.canAttackAfterMove !== false;
    this.rangedAttack = stats.rangedAttack ?? null;
    this.meleeAttack = stats.meleeAttack ?? null;
    this.pilum = stats.pilum ? { range: stats.pilum.range, damage: stats.pilum.damage, used: false } : null;

    this.hasMoved = false;
    this.hasAttacked = false;
  }

  get isAlive() { return this.hp > 0; }

  get canAct() { return this.isAlive && (!this.hasMoved || !this.hasAttacked); }

  resetTurn() {
    this.hasMoved = false;
    this.hasAttacked = false;
  }

  // Максимальная дистанция атаки с учётом одноразового пилума
  effectiveMaxRange() {
    if (this.pilum && !this.pilum.used) return Math.max(this.attackRange, this.pilum.range);
    return this.attackRange;
  }

  // Может ли атаковать цель на этой дистанции (без учёта хода, только геометрия и ресурсы)
  canReachDistance(dist) {
    if (dist < this.minRange) return false;
    if (dist > this.effectiveMaxRange()) return false;
    if (dist > 1 && !this.rangedAttack && !(this.pilum && !this.pilum.used)) return false;
    return true;
  }

  // Урон по цели на дистанции dist. rng — функция [0,1).
  computeDamage(target, dist, rng = Math.random) {
    let atk;
    if (dist === 1) {
      atk = this.meleeAttack !== null ? this.meleeAttack : this.attack;
    } else if (this.pilum && !this.pilum.used && dist <= this.pilum.range) {
      atk = this.pilum.damage;
    } else if (this.rangedAttack !== null) {
      atk = this.rangedAttack;
    } else {
      atk = this.attack;
    }
    const base = atk - target.defense;
    const spread = Math.floor(rng() * 11) - 5;
    return Math.max(5, base + spread);
  }

  takeDamage(amount) {
    const before = this.hp;
    this.hp = Math.max(0, this.hp - amount);
    return before - this.hp;
  }
}

export function createUnitsFromConfig(config, unitTypes) {
  return config.map((u) => {
    const stats = unitTypes[u.type];
    if (!stats) throw new Error(`unknown unit type: ${u.type}`);
    return new Unit({ ...u, stats });
  });
}
