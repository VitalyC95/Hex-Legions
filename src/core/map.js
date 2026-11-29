// Карта: генерация местности с сидом, размеры, стоимость хода.
import { makeRng, hashSeed } from './rng.js';

export const TERRAIN = {
  grass: { name: 'Трава', moveCost: 1, fill: '#4a7c3f' },
  forest: { name: 'Лес', moveCost: 2, fill: '#2d5a27' },
  hill: { name: 'Холм', moveCost: 2, fill: '#8b7355' },
  water: { name: 'Вода', moveCost: Infinity, fill: '#2a5a8c' },
  sand: { name: 'Песок', moveCost: 1, fill: '#c9b680' },
};

// Пресеты размеров карты
export const MAP_SIZES = {
  mini: { cols: 8, rows: 6 },
  small: { cols: 12, rows: 8 },
  medium: { cols: 16, rows: 12 },
  large: { cols: 24, rows: 16 },
  huge: { cols: 32, rows: 24 },
};

export class GameMap {
  constructor(cols, rows, seed = 'default') {
    this.cols = cols;
    this.rows = rows;
    this.seed = seed;
    this.terrain = this.generate(seed);
  }

  generate(seed) {
    const rng = makeRng(hashSeed(String(seed)));
    const grid = [];
    for (let r = 0; r < this.rows; r++) {
      grid[r] = [];
      for (let c = 0; c < this.cols; c++) {
        const v = rng();
        let type = 'grass';
        if (v < 0.15) type = 'forest';
        else if (v < 0.22) type = 'hill';
        else if (v < 0.26) type = 'sand';
        grid[r][c] = { type, moveCost: TERRAIN[type].moveCost };
      }
    }
    return grid;
  }

  inBounds(col, row) {
    return col >= 0 && col < this.cols && row >= 0 && row < this.rows;
  }

  get(col, row) {
    return this.inBounds(col, row) ? this.terrain[row][col] : null;
  }

  moveCost(col, row) {
    const t = this.get(col, row);
    return t ? t.moveCost : Infinity;
  }

  isWalkable(col, row) {
    return this.inBounds(col, row) && this.terrain[row][col].moveCost !== Infinity;
  }

  // Очистить клетки (для стартовых позиций юнитов)
  clear(col, row, type = 'grass') {
    if (!this.inBounds(col, row)) return;
    this.terrain[row][col] = { type, moveCost: TERRAIN[type].moveCost };
  }
}
