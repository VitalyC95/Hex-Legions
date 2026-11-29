// Гексагональная сетка, odd-q offset (как в HoMM3), flat-top гексы.
// Чистая логика без DOM. Cube-координаты для расстояний и соседей.

export class HexGrid {
  constructor(cols, rows, hexSize) {
    if (cols < 1 || rows < 1) throw new Error('cols/rows must be >= 1');
    if (hexSize <= 0) throw new Error('hexSize must be > 0');
    this.cols = cols;
    this.rows = rows;
    this.hexSize = hexSize;
    // flat-top: ширина = 2*size, высота = sqrt(3)*size
    this.hexWidth = hexSize * 2;
    this.hexHeight = Math.sqrt(3) * hexSize;
    this.horizDist = this.hexWidth * 0.75;
    this.vertDist = this.hexHeight;
  }

  get pixelWidth() {
    return this.cols * this.horizDist + this.hexSize + 2;
  }

  get pixelHeight() {
    return this.rows * this.vertDist + this.hexSize + 2;
  }

  inBounds(col, row) {
    return col >= 0 && col < this.cols && row >= 0 && row < this.rows;
  }

  // offset (odd-q) -> пиксели, центр гекса
  hexToPixel(col, row) {
    const x = col * this.horizDist + this.hexSize;
    const y = row * this.vertDist + (col % 2 === 1 ? this.vertDist / 2 : 0) + this.hexSize;
    return { x, y };
  }

  // пиксели -> offset, поиск ближайшего центра
  pixelToHex(px, py) {
    let col = Math.round((px - this.hexSize) / this.horizDist);
    let rowOffset = (col % 2 === 1) ? this.vertDist / 2 : 0;
    let row = Math.round((py - this.hexSize - rowOffset) / this.vertDist);

    let best = { col, row };
    let bestDist = Infinity;
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        const c = col + dc;
        const r = row + dr;
        if (!this.inBounds(c, r)) continue;
        const center = this.hexToPixel(c, r);
        const dist = Math.hypot(px - center.x, py - center.y);
        if (dist < bestDist) {
          bestDist = dist;
          best = { col: c, row: r };
        }
      }
    }
    return best;
  }

  // offset (odd-q) -> cube
  offsetToCube(col, row) {
    const x = col;
    const z = row - (col - (col & 1)) / 2;
    const y = -x - z;
    return { x, y, z };
  }

  // cube -> offset (odd-q)
  cubeToOffset(x, y, z) {
    const col = x;
    const row = z + (x - (x & 1)) / 2;
    return { col, row };
  }

  distance(c1, r1, c2, r2) {
    const a = this.offsetToCube(c1, r1);
    const b = this.offsetToCube(c2, r2);
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));
  }

  // Соседи (6 шт), odd-q: чётные колонки — одни смещения, нечётные — другие
  getNeighbors(col, row) {
    const parity = col % 2;
    const dirs = parity === 0
      ? [[+1, -1], [+1, 0], [0, +1], [-1, 0], [-1, -1], [0, -1]]
      : [[+1, 0], [+1, +1], [0, +1], [-1, +1], [-1, 0], [0, -1]];
    const out = [];
    for (const [dc, dr] of dirs) {
      const nc = col + dc;
      const nr = row + dr;
      if (this.inBounds(nc, nr)) out.push({ col: nc, row: nr });
    }
    return out;
  }

  // Все клетки в пределах радиуса R (для подсветки атаки и т.п.)
  hexesInRange(col, row, radius) {
    const out = [];
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (this.distance(col, row, c, r) <= radius) out.push({ col: c, row: r });
      }
    }
    return out;
  }
}
