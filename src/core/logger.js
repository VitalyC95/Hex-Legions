// Сборщик событий игры для пост-анализа.
// Хранит массив событий, экспортирует в JSON.

export class GameLogger {
  constructor() {
    this.events = [];
    this.enabled = true;
    this.startTime = Date.now();
  }

  log(type, data = {}) {
    if (!this.enabled) return;
    this.events.push({
      t: Date.now() - this.startTime,
      type,
      ...data,
    });
  }

  // Снимок состояния движка (для контекста)
  snapshot(engine, label = '') {
    const units = engine.units.map(u => ({
      id: u.id, type: u.type, faction: u.faction,
      col: u.col, row: u.row, hp: u.hp, maxHp: u.maxHp,
      moved: u.hasMoved, attacked: u.hasAttacked,
      pilum: u.pilum ? u.pilum.used : null,
    }));
    this.log('snapshot', {
      label,
      turn: engine.turnNumber,
      faction: engine.currentFaction,
      token: engine.turnToken,
      gameOver: engine.gameOver,
      winner: engine.winner,
      units,
    });
  }

  export() {
    return {
      version: 1,
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - this.startTime,
      eventCount: this.events.length,
      events: this.events,
    };
  }

  clear() {
    this.events = [];
    this.startTime = Date.now();
  }
}
