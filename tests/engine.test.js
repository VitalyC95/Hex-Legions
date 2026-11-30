// Тесты движка на Node. Запуск: node tests/engine.test.js
import { HexGrid } from '../src/core/hex.js';
import { Engine } from '../src/core/engine.js';
import { GameMap } from '../src/core/map.js';
import { chooseAction, runAIStep, runAITurn, AI_LEVELS } from '../src/core/ai.js';
import { makeRng } from '../src/core/rng.js';
import { Unit } from '../src/core/unit.js';
import { readFileSync } from 'fs';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + ' — ' + e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + ' expected ' + b + ', got ' + a); }

const UNIT_TYPES = JSON.parse(readFileSync(new URL('../data/units.json', import.meta.url), 'utf-8'));

// ── HexGrid ──
console.log('HexGrid');
test('odd-q distance соседей = 1', () => {
  const g = new HexGrid(10, 8, 36);
  for (const n of g.getNeighbors(3, 3)) eq(g.distance(3, 3, n.col, n.row), 1, 'neighbor ' + n.col + ',' + n.row);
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
    eq(back.col, c, 'col ' + c + ',' + r); eq(back.row, r, 'row ' + c + ',' + r);
  }
});

// ── Map ──
console.log('GameMap');
test('детерминированность по seed', () => {
  const a = new GameMap(8, 6, 'abc');
  const b = new GameMap(8, 6, 'abc');
  for (let r = 0; r < 6; r++) for (let c = 0; c < 8; c++) eq(a.terrain[r][c].type, b.terrain[r][c].type);
});
test('moveCost: grass=1, forest=2, water=Infinity', () => {
  const m = new GameMap(3, 3, 'x');
  m.terrain[0][0] = { type: 'grass', moveCost: 1 };
  m.terrain[0][1] = { type: 'forest', moveCost: 2 };
  m.terrain[0][2] = { type: 'water', moveCost: Infinity };
  eq(m.moveCost(0, 0), 1); eq(m.moveCost(1, 0), 2); eq(m.moveCost(2, 0), Infinity);
});

// ── Unit ──
console.log('Unit');
test('legionary: effectiveMaxRange = pilum range до использования', () => {
  const u = new Unit({ id: 't', type: 'legionary', faction: 'blue', col: 0, row: 0, stats: UNIT_TYPES.legionary });
  eq(u.effectiveMaxRange(), 2);
  u.pilum.used = true;
  eq(u.effectiveMaxRange(), 1);
});
test('archer: урон 35 на дистанции 2-3, 15 вплотную', () => {
  const a = new Unit({ id: 'a', type: 'archer', faction: 'blue', col: 0, row: 0, stats: UNIT_TYPES.archer });
  const target = new Unit({ id: 't', type: 'legionary', faction: 'red', col: 0, row: 2, stats: UNIT_TYPES.legionary });
  const far = a.computeDamage(target, 2, () => 0.5);
  const near = a.computeDamage(target, 1, () => 0.5);
  assert(far > near, 'ranged должен быть сильнее melee: ' + far + ' vs ' + near);
});
test('ballista: minRange=2, canAttackAfterMove=false', () => {
  const b = new Unit({ id: 'b', type: 'ballista', faction: 'blue', col: 0, row: 0, stats: UNIT_TYPES.ballista });
  eq(b.minRange, 2); eq(b.canAttackAfterMove, false);
  assert(b.canReachDistance(1) === false);
  assert(b.canReachDistance(2) === true);
  assert(b.canReachDistance(5) === true);
  assert(b.canReachDistance(6) === false);
});
test('pilum.used сбрасывается только при resetTurn? нет — он одноразовый за бой', () => {
  const u = new Unit({ id: 't', type: 'legionary', faction: 'blue', col: 0, row: 0, stats: UNIT_TYPES.legionary });
  eq(u.pilum.used, false);
  u.pilum.used = true;
  u.resetTurn();
  eq(u.pilum.used, true, 'пилум не восстанавливается ходом');
});

// ── Engine ──
console.log('Engine');
function makeEngine(overrides) {
  const units = overrides || [
    { id: 'b1', type: 'legionary', faction: 'blue', col: 1, row: 2 },
    { id: 'r1', type: 'legionary', faction: 'red', col: 6, row: 2 },
  ];
  return new Engine({ cols: 8, rows: 6, seed: 'test', hexSize: 36, units, unitTypes: UNIT_TYPES });
}
test('engine создаётся с юнитами всех типов', () => {
  const e = makeEngine([
    { id: 'b1', type: 'legionary', faction: 'blue', col: 0, row: 0 },
    { id: 'b2', type: 'archer', faction: 'blue', col: 1, row: 0 },
    { id: 'b3', type: 'spearman', faction: 'blue', col: 2, row: 0 },
    { id: 'b4', type: 'cavalry', faction: 'blue', col: 3, row: 0 },
    { id: 'b5', type: 'ballista', faction: 'blue', col: 4, row: 0 },
    { id: 'r1', type: 'legionary', faction: 'red', col: 7, row: 5 },
  ]);
  eq(e.units.length, 6);
  eq(e.units[0].icon, 'sword');
  eq(e.units[1].icon, 'bow');
  eq(e.units[4].icon, 'ballista');
});
test('attackableFor: пилум даёт дист 2 у легионера', () => {
  const e = makeEngine([
    { id: 'b1', type: 'legionary', faction: 'blue', col: 1, row: 2 },
    { id: 'r1', type: 'legionary', faction: 'red', col: 3, row: 2 },
  ]);
  const u = e.units[0];
  // дист 2 — только через пилум
  const atk = e.attackableFor(u);
  assert(atk.length > 0, 'пилум должен доставать на дист 2');
});
test('attackUnit с пилумом: расход пилума', () => {
  const e = makeEngine([
    { id: 'b1', type: 'legionary', faction: 'blue', col: 1, row: 2 },
    { id: 'r1', type: 'legionary', faction: 'red', col: 3, row: 2 },
  ]);
  const u = e.units[0], t = e.units[1];
  eq(e.grid.distance(u.col, u.row, t.col, t.row), 2);
  const r = e.attackUnit(u, t);
  assert(r.ok, r.error);
  eq(r.pilum, true);
  eq(u.pilum.used, true);
  const r2 = e.attackUnit(u, t);
  assert(!r2.ok, 'после пилума дист 2 недоступна');
});
test('баллиста: не бьёт вплотную (minRange 2)', () => {
  const e = makeEngine([
    { id: 'b1', type: 'ballista', faction: 'blue', col: 1, row: 2 },
    { id: 'r1', type: 'legionary', faction: 'red', col: 2, row: 2 },
  ]);
  const r = e.attackUnit(e.units[0], e.units[1]);
  assert(!r.ok, 'баллиста не должна бить вплотную');
});
test('баллиста: бьёт на дист 5', () => {
  const e = makeEngine([
    { id: 'b1', type: 'ballista', faction: 'blue', col: 0, row: 0 },
    { id: 'r1', type: 'legionary', faction: 'red', col: 5, row: 0 },
  ]);
  const r = e.attackUnit(e.units[0], e.units[1]);
  assert(r.ok, r.error);
});
test('баллиста: после движения атаковать нельзя', () => {
  const e = makeEngine([
    { id: 'b1', type: 'ballista', faction: 'blue', col: 0, row: 0 },
    { id: 'r1', type: 'legionary', faction: 'red', col: 4, row: 0 },
  ]);
  const u = e.units[0];
  const reach = e.reachableFor(u);
  assert(reach.length > 0);
  e.moveUnit(u, reach[0].col, reach[0].row);
  const r = e.attackUnit(u, e.units[1]);
  assert(!r.ok, 'после хода баллиста не бьёт');
});
test('лучник: бьёт на дист 3', () => {
  const e = makeEngine([
    { id: 'b1', type: 'archer', faction: 'blue', col: 0, row: 0 },
    { id: 'r1', type: 'legionary', faction: 'red', col: 3, row: 0 },
  ]);
  const r = e.attackUnit(e.units[0], e.units[1]);
  assert(r.ok, r.error);
  eq(r.distance, 3);
});
test('лучник: не бьёт на дист 4', () => {
  const e = makeEngine([
    { id: 'b1', type: 'archer', faction: 'blue', col: 0, row: 0 },
    { id: 'r1', type: 'legionary', faction: 'red', col: 4, row: 0 },
  ]);
  const r = e.attackUnit(e.units[0], e.units[1]);
  assert(!r.ok);
});
test('moveUnit + hasMoved', () => {
  const e = makeEngine();
  const u = e.units[0];
  const reach = e.reachableFor(u);
  const r = e.moveUnit(u, reach[0].col, reach[0].row);
  assert(r.ok, r.error);
  eq(u.hasMoved, true);
});
test('смерть → gameOver', () => {
  const e = makeEngine();
  const u = e.units[0], t = e.units[1];
  u.col = 5; u.row = 2; t.hp = 1;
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
  const red = e.units[1], blue = e.units[0];
  red.col = 4; red.row = 2; blue.col = 5; blue.row = 2;
  e.currentFaction = 'red';
  const d = chooseAction(e, red, 'hard', () => 0.5);
  eq(d.action, 'attack');
});
test('runAIStep не зацикливается, делает ход', () => {
  const e = makeEngine();
  e.currentFaction = 'red';
  const s = runAIStep(e, 'medium', makeRng(42));
  assert(!s.done, 'должен быть ход');
});
test('runAITurn завершается на всех уровнях для всех типов', () => {
  for (const level of Object.keys(AI_LEVELS)) {
    const e = makeEngine([
      { id: 'b1', type: 'legionary', faction: 'blue', col: 0, row: 0 },
      { id: 'b2', type: 'archer', faction: 'blue', col: 1, row: 0 },
      { id: 'r1', type: 'legionary', faction: 'red', col: 6, row: 2 },
      { id: 'r2', type: 'archer', faction: 'red', col: 5, row: 2 },
      { id: 'r3', type: 'ballista', faction: 'red', col: 7, row: 5 },
    ]);
    e.currentFaction = 'red';
    const actions = runAITurn(e, level, makeRng(1));
    assert(actions.length > 0, level + ': no actions');
  }
});
test('лёгкий ИИ иногда не атакует', () => {
  let noAttack = 0;
  for (let s = 0; s < 20; s++) {
    const e = makeEngine();
    const red = e.units[1], blue = e.units[0];
    red.col = 4; red.row = 2; blue.col = 5; blue.row = 2;
    e.currentFaction = 'red';
    const d = chooseAction(e, red, 'easy', makeRng(s));
    if (d.action !== 'attack') noAttack++;
  }
  assert(noAttack >= 3, 'easy AI never skips attack');
});

console.log('');
console.log('PASS ' + passed + '  FAIL ' + failed);
if (failed > 0) process.exit(1);
