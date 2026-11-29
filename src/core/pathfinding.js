// Поиск пути и достижимых клеток. Dijkstra по гексам с ценой местности.

// Возвращает Map: key -> {col, row, cost, prev} для всех достижимых клеток в пределах maxCost
// Заблокированные клетки (занятые юнитами) — стены, кроме стартовой.
export function dijkstra(grid, map, unit, blockers, maxCost) {
  const key = (c, r) => `${c},${r}`;
  const start = { col: unit.col, row: unit.row, cost: 0, prev: null };
  const dist = new Map();
  dist.set(key(unit.col, unit.row), start);
  const visited = new Set();
  const queue = [start];

  while (queue.length > 0) {
    // Простая приоритезация: выбираем минимальный cost
    let minIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].cost < queue[minIdx].cost) minIdx = i;
    }
    const current = queue.splice(minIdx, 1)[0];
    const ck = key(current.col, current.row);
    if (visited.has(ck)) continue;
    visited.add(ck);

    for (const n of grid.getNeighbors(current.col, current.row)) {
      const nk = key(n.col, n.row);
      if (visited.has(nk)) continue;
      if (blockers.has(nk)) continue; // занято юнитом
      if (!map.isWalkable(n.col, n.row)) continue;
      const stepCost = map.moveCost(n.col, n.row);
      if (!Number.isFinite(stepCost)) continue;
      const newCost = current.cost + stepCost;
      if (newCost > maxCost) continue;
      const prev = dist.get(nk);
      if (!prev || newCost < prev.cost) {
        dist.set(nk, { col: n.col, row: n.row, cost: newCost, prev: ck });
        queue.push({ col: n.col, row: n.row, cost: newCost, prev: ck });
      }
    }
  }

  return dist;
}

// Восстановить путь из карты dist от стартовой до целевой клетки. Возвращает массив {col,row} без стартовой.
export function reconstructPath(dist, targetCol, targetRow) {
  const key = (c, r) => `${c},${r}`;
  let k = key(targetCol, targetRow);
  if (!dist.has(k)) return null;
  const path = [];
  while (k) {
    const node = dist.get(k);
    path.push({ col: node.col, row: node.row });
    k = node.prev;
    if (node.col === undefined) break;
  }
  // Убираем стартовую клетку, разворачиваем порядок
  path.pop();
  path.reverse();
  return path;
}
