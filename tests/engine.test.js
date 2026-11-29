// Тесты движка на Node. Запуск: node tests/engine.test.js
import { HexGrid } from '../src/core/hex.js';
import { Engine, PHASE } from '../src/core/engine.js';
import { GameMap, MAP_SIZES } from '../src/core/map.js';
import { chooseAction, runAITurn, AI_LEVELS } from '../src/core/ai.js';
import { makeRng } from '../src/core/rng.js';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + ' — ' + e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function eq(a, b, msg) { if (a !== b) throw new Error((msg||'') + ` expected ${b}, got ${a}`); }

// ── HexGrid ──
console.log('HexGrid');
test('odd-q distance соседей = 1', () => {
  const g = new HexGrid(10, 8, 36);
  for (const n of g.getNeighbors(3, 3)) {
    eq(g.distance(3, 3, n.col, n.row), 1, `neighbor ${n.col},${n.row}`);
  }
});
test('distance симметрична', () => {
  const g = new HexGrid(10, 8, 36);
  eq(g.distance(1, 2, 5, 6), g.distance(5, 6, 1, 2));
});
test('hexToPixel / pixelToHex roundtrip', () => {
  const g = new HexGrid(12, 8, 36);
  for (let c = 0; c < 12; c++) for (let r = 0; r < 8; r++) {
    const p = g.hexToPixel(c, r);
    const back = g.pixelToHex(p.x, p.y);
    eq(back.col, c, `col ${c},${r}`); eq(back.row, r, `row ${c},${r}`);
  }
});
test('hexesInRange радиус 1 = 7 клеток', () => {
  const g = new HexGrid(10, 8, 36);
  eq(g.hexesInRange(5, 4, 1).length, 7);
});

// ── Map ──
console.log('GameMap');
test('детерминированность по seed', () => {
  const a = new GameMap(8, 6, 'abc');
  const b = new GameMap(8, 6, 'abc');
  for (let r = 0; r < 6; r++) for (let c = 0; c < 8; c++) eq(a.terrain[r][c].type, b.terrain[r][c].type);
});
test('разные seed → разная карта', () => {
  const a = new GameMap(12, 8, 'abc');
  const b = new GameMap(12, 8, 'xyz');
  let diff = 0;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 12; c++) if (a.terrain[r][c].type !== b.terrain[r][c].type) diff++;
  assert(diff > 5, 'maps too similar');
});
test('moveCost: grass=1, forest=2, water=Infinity', () => {
  const m = new GameMap(3, 3, 'x');
  // terrain[row][col]; кладём три типа в row 0, cols 0..2
  m.terrain[0][0] = { type: 'grass', moveCost: 1 };
  m.terrain[0][1] = { type: 'forest', moveCost: 2 };
  m.terrain[0][2] = { type: 'water', moveCost: Infinity };
  eq(m.moveCost(0, 0), 1, 'grass');
  eq(m.moveCost(1, 0), 2, 'forest');
  eq(m.moveCost(2, 0), Infinity, 'water');
});

// ── Engine ──
console.log('Engine');
function makeEngine() {
  return new Engine({
    cols: 8, rows: 6, seed: 'test', hexSize: 36,
    units: [
      { id: 'b1', type: 'legionary', faction: 'blue', col: 1, row: 2 },
      { id: 'r1', type: 'legionary', faction: 'red', col: 6, row: 2 },
    ],
    unitTypes: { legionary: { hp: 100, attack: 30, defense: 10, moveRange: 3, attackRange: 1 } },
  });
}
test('engine создаётся с юнитами', () => {
  const e = makeEngine();
  eq(e.units.length, 2); eq(e.currentFaction, 'blue');
});
test('select своего юнита даёт reachable', () => {
  const e = makeEngine();
  const sel = e.select(e.units[0]);
  assert(sel && sel.reachable.length > 0, 'no reachable');
  assert(sel.attackable.length === 0, 'no attack target');
});
test('select чужого юнита = null', () => {
  const e = makeEngine();
  eq(e.select(e.units[1]), null);
});
test('moveUnit двигает и ставит hasMoved', () => {
  const e = makeEngine();
  const u = e.units[0];
  const reach = e.reachableFor(u);
  assert(reach.length > 0);
  const r = e.moveUnit(u, reach[0].col, reach[0].row);
  assert(r.ok, r.error);
  eq(u.hasMoved, true);
});
test('moveUnit в занятую клетку = ошибка', () => {
  const e = makeEngine();
  const u = e.units[0];
  const r = e.moveUnit(u, 6, 2);
  assert(!r.ok);
});
test('attackUnit бьёт в радиусе 1', () => {
  const e = makeEngine();
  const u = e.units[0];
  const t = e.units[1];
  u.col = 5; u.row = 2;
  const r = e.attackUnit(u, t);
  assert(r.ok, r.error);
  assert(t.hp < 100);
  eq(u.hasAttacked, true);
});
test('attackUnit вне радиуса = ошибка', () => {
  const e = makeEngine();
  const u = e.units[0];
  const t = e.units[1];
  const r = e.attackUnit(u, t);
  assert(!r.ok, 'should fail');
});
test('смерть юнита → gameOver', () => {
  const e = makeEngine();
  const u = e.units[0];
  const t = e.units[1];
  u.col = 5; u.row = 2;
  t.hp = 1;
  e.attackUnit(u, t);
  eq(t.isAlive, false);
  eq(e.gameOver, true);
  eq(e.winner, 'blue');
});
test('endTurn переключает фракцию и токен', () => {
  const e = makeEngine();
  const t0 = e.turnToken;
  e.endTurn();
  eq(e.currentFaction, 'red');
  eq(e.turnToken, t0 + 1);
});

// ── AI ──
console.log('AI');
test('chooseAction: атака если рядом', () => {
  const e = makeEngine();
  const red = e.units[1];
  const blue = e.units[0];
  red.col = 4; red.row = 2;
  blue.col = 5; blue.row = 2;
  e.currentFaction = 'red';
  const d = chooseAction(e, red, 'hard', () => 0.5);
  eq(d.action, 'attack');
});
test('runAITurn не зацикливается и делает ходы', () => {
  const e = makeEngine();
  e.currentFaction = 'red';
  const rng = makeRng(42);
  const actions = runAITurn(e, 'medium', rng);
  assert(actions.length > 0, 'no actions');
  assert(e.currentFaction === 'red' || e.gameOver, 'should not switch faction by itself');
});
test('runAITurn завершается на всех уровнях', () => {
  for (const level of Object.keys(AI_LEVELS)) {
    const e = makeEngine();
    e.currentFaction = 'red';
    runAITurn(e, level, makeRng(1));
    assert(true, level);
  }
});
test('лёгкий ИИ иногда не атакует', () => {
  let noAttack = 0;
  for (let s = 0; s < 20; s++) {
    const e = makeEngine();
    const red = e.units[1]; const blue = e.units[0];
    red.col = 4; red.row = 2; blue.col = 5; blue.row = 2;
    e.currentFaction = 'red';
    const d = chooseAction(e, red, 'easy', makeRng(s));
    if (d.action !== 'attack') noAttack++;
  }
  assert(noAttack >= 3, 'easy AI never skips attack, randomChance not working');
});

// ── Итог ──
console.log('');
console.log(`PASS ${passed}  FAIL ${failed}`);
if (failed > 0) process.exit(1);
