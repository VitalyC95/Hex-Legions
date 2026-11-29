// Ancient Empires MVP - Game Logic
// Гексагональная карта, пошаговая тактика

class HexGrid {
    constructor(cols, rows, hexSize) {
        this.cols = cols;
        this.rows = rows;
        this.hexSize = hexSize;
        this.hexWidth = hexSize * 2;
        this.hexHeight = Math.sqrt(3) * hexSize;
        this.horizDist = this.hexWidth * 0.75;
        this.vertDist = this.hexHeight;
    }

    // Offset координаты (odd-r) -> пиксели (центр гекса)
    hexToPixel(col, row) {
        const x = col * this.horizDist + this.hexSize;
        const y = row * this.vertDist + (col % 2 === 1 ? this.vertDist / 2 : 0) + this.hexSize;
        return { x, y };
    }

    // Пиксели -> offset координаты
    pixelToHex(px, py) {
        // Приближённый расчёт
        let col = Math.round((px - this.hexSize) / this.horizDist);
        let rowOffset = (col % 2 === 1) ? this.vertDist / 2 : 0;
        let row = Math.round((py - this.hexSize - rowOffset) / this.vertDist);
        
        // Уточнение - проверяем ближайший центр
        let best = { col, row };
        let bestDist = Infinity;
        for (let dc = -1; dc <= 1; dc++) {
            for (let dr = -1; dr <= 1; dr++) {
                let c = col + dc;
                let r = row + dr;
                if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) continue;
                let center = this.hexToPixel(c, r);
                let dist = Math.hypot(px - center.x, py - center.y);
                if (dist < bestDist) {
                    bestDist = dist;
                    best = { col: c, row: r };
                }
            }
        }
        return best;
    }

    // Соседи (odd-r offset)
    getNeighbors(col, row) {
        const parity = col % 2;
        const directions = parity === 0
            ? [[+1, -1], [+1, 0], [0, +1], [-1, 0], [-1, -1], [0, -1]]
            : [[+1, 0], [+1, +1], [0, +1], [-1, +1], [-1, 0], [0, -1]];
        
        const neighbors = [];
        for (const [dc, dr] of directions) {
            const nc = col + dc;
            const nr = row + dr;
            if (nc >= 0 && nc < this.cols && nr >= 0 && nr < this.rows) {
                neighbors.push({ col: nc, row: nr });
            }
        }
        return neighbors;
    }

    // Расстояние в гексах (через cube coords)
    distance(c1, r1, c2, r2) {
        const a = this.offsetToCube(c1, r1);
        const b = this.offsetToCube(c2, r2);
        return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));
    }

    offsetToCube(col, row) {
        const x = col;
        const z = row - (col - (col & 1)) / 2;
        const y = -x - z;
        return { x, y, z };
    }

    // Рисование гекса
    drawHex(ctx, cx, cy, fillStyle, strokeStyle, lineWidth = 1) {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const angle = Math.PI / 180 * (60 * i);
            const px = cx + this.hexSize * Math.cos(angle);
            const py = cy + this.hexSize * Math.sin(angle);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        if (fillStyle) {
            ctx.fillStyle = fillStyle;
            ctx.fill();
        }
        if (strokeStyle) {
            ctx.strokeStyle = strokeStyle;
            ctx.lineWidth = lineWidth;
            ctx.stroke();
        }
    }
}

class Unit {
    constructor(id, type, faction, col, row, stats) {
        this.id = id;
        this.type = type; // 'legionary'
        this.faction = faction; // 'blue' | 'red'
        this.col = col;
        this.row = row;
        this.maxHp = stats.hp;
        this.hp = stats.hp;
        this.attack = stats.attack;
        this.defense = stats.defense;
        this.moveRange = stats.moveRange;
        this.attackRange = stats.attackRange;
        this.hasMoved = false;
        this.hasAttacked = false;
    }

    isAlive() { return this.hp > 0; }
    canAct() { return this.isAlive() && (!this.hasMoved || !this.hasAttacked); }
    resetTurn() { this.hasMoved = false; this.hasAttacked = false; }
}

class Game {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.grid = new HexGrid(12, 8, 36);
        
        // Размер canvas
        this.canvas.width = this.grid.cols * this.grid.horizDist + this.grid.hexSize + 20;
        this.canvas.height = this.grid.rows * this.grid.vertDist + this.grid.hexSize + 40;
        
        this.units = [];
        this.selectedUnit = null;
        this.reachableHexes = []; // {col, row, path}
        this.attackableHexes = []; // {col, row}
        this.currentTurn = 'blue'; // 'blue' | 'red'
        this.turnToken = 0;
        this.gameOver = false;
        this.winner = null;
        this.showGrid = true;
        this.animating = false;

        this.terrain = this.generateTerrain();
        this.initUnits();
        this.setupInput();
        this.render();
    }

    generateTerrain() {
        // Простая карта: трава, леса, холмы
        const terrain = [];
        for (let r = 0; r < this.grid.rows; r++) {
            terrain[r] = [];
            for (let c = 0; c < this.grid.cols; c++) {
                let type = 'grass';
                const rand = Math.random();
                if (rand < 0.15) type = 'forest';
                else if (rand < 0.22) type = 'hill';
                terrain[r][c] = { type, moveCost: type === 'forest' ? 2 : (type === 'hill' ? 2 : 1) };
            }
        }
        // Очистить стартовые позиции
        const clear = [[1,3],[2,3],[1,4],[9,3],[10,3],[10,4]];
        for (const [c,r] of clear) {
            if (terrain[r] && terrain[r][c]) terrain[r][c] = { type: 'grass', moveCost: 1 };
        }
        return terrain;
    }

    initUnits() {
        this.units = [
            new Unit('b1', 'legionary', 'blue', 1, 3, { hp: 100, attack: 30, defense: 10, moveRange: 3, attackRange: 1 }),
            new Unit('b2', 'legionary', 'blue', 2, 4, { hp: 100, attack: 30, defense: 10, moveRange: 3, attackRange: 1 }),
            new Unit('r1', 'legionary', 'red', 10, 3, { hp: 100, attack: 30, defense: 10, moveRange: 3, attackRange: 1 }),
            new Unit('r2', 'legionary', 'red', 9, 4, { hp: 100, attack: 30, defense: 10, moveRange: 3, attackRange: 1 }),
        ];
    }

    getUnitAt(col, row) {
        return this.units.find(u => u.isAlive() && u.col === col && u.row === row);
    }

    setupInput() {
        this.canvas.addEventListener('click', (e) => this.handleClick(e));
        this.canvas.addEventListener('touchstart', (e) => {
            e.preventDefault();
            const touch = e.touches[0];
            this.handleClick(touch);
        }, { passive: false });

        document.getElementById('toggle-grid').addEventListener('click', () => {
            this.showGrid = !this.showGrid;
            document.getElementById('toggle-grid').classList.toggle('active', this.showGrid);
            document.getElementById('toggle-grid').textContent = this.showGrid ? 'Скрыть сетку' : 'Показать сетку';
            this.render();
        });
        document.getElementById('end-turn').addEventListener('click', () => {
            if (this.currentTurn !== 'blue' || this.gameOver) return;
            this.endTurn();
        });
        document.getElementById('reset-game').addEventListener('click', () => this.reset());
        document.getElementById('restart-btn').addEventListener('click', () => this.reset());
    }

    handleClick(e) {
        if (this.gameOver || this.animating || this.currentTurn !== 'blue') return;

        const rect = this.canvas.getBoundingClientRect();
        const scaleX = this.canvas.width / rect.width;
        const scaleY = this.canvas.height / rect.height;
        const px = (e.clientX - rect.left) * scaleX;
        const py = (e.clientY - rect.top) * scaleY;
        
        const { col, row } = this.grid.pixelToHex(px, py);
        if (col < 0 || col >= this.grid.cols || row < 0 || row >= this.grid.rows) return;

        this.onHexClick(col, row);
    }

    onHexClick(col, row) {
        const clickedUnit = this.getUnitAt(col, row);

        // Клик по атакуемому врагу
        if (this.selectedUnit && !this.selectedUnit.hasAttacked) {
            const attackTarget = this.attackableHexes.find(h => h.col === col && h.row === row);
            if (attackTarget && clickedUnit && clickedUnit.faction !== this.selectedUnit.faction) {
                this.attack(this.selectedUnit, clickedUnit);
                return;
            }
        }

        // Клик по достижимому гексу для движения
        if (this.selectedUnit && !this.selectedUnit.hasMoved) {
            const moveTarget = this.reachableHexes.find(h => h.col === col && h.row === row);
            if (moveTarget && !clickedUnit) {
                this.moveUnit(this.selectedUnit, col, row);
                return;
            }
        }

        // Выбор своего юнита
        if (clickedUnit && clickedUnit.faction === this.currentTurn) {
            if (this.selectedUnit === clickedUnit) {
                this.deselect();
            } else {
                this.selectUnit(clickedUnit);
            }
            return;
        }

        // Клик в пустоту - снять выделение
        this.deselect();
    }

    selectUnit(unit) {
        this.selectedUnit = unit;
        this.reachableHexes = [];
        this.attackableHexes = [];

        if (!unit.hasMoved) {
            this.reachableHexes = this.calculateReachable(unit);
        }
        if (!unit.hasAttacked) {
            this.attackableHexes = this.calculateAttackable(unit);
        }
        this.updateUI();
        this.render();
    }

    deselect() {
        this.selectedUnit = null;
        this.reachableHexes = [];
        this.attackableHexes = [];
        this.updateUI();
        this.render();
    }

    calculateReachable(unit) {
        // BFS/Dijkstra с учётом стоимости местности
        const visited = new Map();
        const queue = [{ col: unit.col, row: unit.row, cost: 0 }];
        const key = (c, r) => `${c},${r}`;
        visited.set(key(unit.col, unit.row), 0);
        const result = [];

        while (queue.length > 0) {
            queue.sort((a, b) => a.cost - b.cost);
            const current = queue.shift();
            
            for (const n of this.grid.getNeighbors(current.col, current.row)) {
                const k = key(n.col, n.row);
                const terrain = this.terrain[n.row][n.col];
                const newCost = current.cost + terrain.moveCost;
                const occupant = this.getUnitAt(n.col, n.row);
                
                if (occupant) continue; // нельзя пройти через юнита
                if (newCost > unit.moveRange) continue;
                if (visited.has(k) && visited.get(k) <= newCost) continue;
                
                visited.set(k, newCost);
                queue.push({ col: n.col, row: n.row, cost: newCost });
                if (!result.find(r => r.col === n.col && r.row === n.row)) {
                    result.push({ col: n.col, row: n.row, cost: newCost });
                }
            }
        }
        return result;
    }

    calculateAttackable(unit) {
        // Можно атаковать из текущей позиции или из достижимых позиций (если не двигался)
        const origins = [{ col: unit.col, row: unit.row }];
        // Простая версия: атака только из текущей позиции или после хода
        // Для MVP - атака из текущей позиции
        const result = [];
        const seen = new Set();
        
        for (const origin of origins) {
            for (let r = 0; r < this.grid.rows; r++) {
                for (let c = 0; c < this.grid.cols; c++) {
                    const dist = this.grid.distance(origin.col, origin.row, c, r);
                    if (dist > 0 && dist <= unit.attackRange) {
                        const target = this.getUnitAt(c, r);
                        if (target && target.faction !== unit.faction) {
                            const k = `${c},${r}`;
                            if (!seen.has(k)) { seen.add(k); result.push({ col: c, row: r }); }
                        }
                    }
                }
            }
        }
        return result;
    }

    moveUnit(unit, col, row) {
        unit.col = col;
        unit.row = row;
        unit.hasMoved = true;
        // После движения пересчитать атаку
        this.attackableHexes = unit.hasAttacked ? [] : this.calculateAttackable(unit);
        this.reachableHexes = [];
        
        // Если не может атаковать - снять выделение
        if (this.attackableHexes.length === 0) {
            unit.hasAttacked = true; // фактически ход завершён для действий
        }
        this.updateUI();
        this.render();
        this.checkEndOfActions();
    }

    attack(attacker, defender) {
        const damage = Math.max(5, attacker.attack - defender.defense + Math.floor(Math.random() * 10) - 5);
        defender.hp -= damage;
        attacker.hasAttacked = true;
        attacker.hasMoved = true; // атака завершает ход юнита
        
        if (defender.hp <= 0) {
            defender.hp = 0;
        }
        
        this.deselect();
        this.checkWinCondition();
        this.checkEndOfActions();
    }

    checkEndOfActions() {
        // Автозавершение хода только для игрока. Ход ИИ завершается в aiTurn().
        if (this.gameOver || this.currentTurn !== 'blue') return;
        const token = this.turnToken;
        const currentUnits = this.units.filter(u => u.faction === 'blue' && u.isAlive());
        const allDone = currentUnits.length > 0 && currentUnits.every(u => u.hasMoved && u.hasAttacked);
        if (allDone) {
            setTimeout(() => {
                if (this.gameOver || this.turnToken !== token || this.currentTurn !== 'blue') return;
                this.endTurn();
            }, 350);
        }
    }

    endTurn() {
        if (this.gameOver) return;
        this.deselect();
        this.turnToken++;
        this.currentTurn = this.currentTurn === 'blue' ? 'red' : 'blue';
        for (const u of this.units) {
            if (u.faction === this.currentTurn) u.resetTurn();
        }
        this.updateUI();
        this.render();
        
        if (this.currentTurn === 'red') {
            const token = this.turnToken;
            setTimeout(() => {
                if (this.gameOver || this.turnToken !== token || this.currentTurn !== 'red') return;
                this.aiTurn(token);
            }, 500);
        }
    }

    aiTurn(token = this.turnToken) {
        if (this.gameOver || this.currentTurn !== 'red') return;
        if (token !== this.turnToken) return;
        const aiUnits = this.units.filter(u => u.faction === 'red' && u.isAlive() && u.canAct());

        if (aiUnits.length === 0) {
            this.endTurn();
            return;
        }

        const unit = aiUnits[0];
        this.aiActUnit(unit, () => {
            setTimeout(() => {
                if (this.gameOver) return;
                if (token !== this.turnToken) return;
                if (this.currentTurn !== 'red') return;
                this.aiTurn(token);
            }, 350);
        });
    }

    aiActUnit(unit, done) {
        // Простой ИИ: атаковать если можно, иначе приблизиться к ближайшему врагу
        const enemies = this.units.filter(u => u.faction === 'blue' && u.isAlive());
        if (enemies.length === 0) { done(); return; }

        // Попробовать атаковать из текущей позиции
        const attackable = this.calculateAttackableForUnit(unit);
        if (attackable.length > 0) {
            let bestTarget = null;
            let bestScore = -Infinity;
            for (const pos of attackable) {
                const target = this.getUnitAt(pos.col, pos.row);
                if (target) {
                    const score = target.maxHp - target.hp + 50; // приоритет раненым
                    if (score > bestScore) { bestScore = score; bestTarget = target; }
                }
            }
            if (bestTarget) {
                this.attack(unit, bestTarget);
                this.render();
                done();
                return;
            }
        }

        // Двигаться к ближайшему врагу
        if (!unit.hasMoved) {
            const reachable = this.calculateReachable(unit);
            let bestMove = null;
            let bestDist = Infinity;
            
            for (const hex of reachable) {
                for (const enemy of enemies) {
                    const d = this.grid.distance(hex.col, hex.row, enemy.col, enemy.row);
                    if (d < bestDist) {
                        bestDist = d;
                        bestMove = hex;
                    }
                }
            }
            
            if (bestMove) {
                unit.col = bestMove.col;
                unit.row = bestMove.row;
                unit.hasMoved = true;
                this.render();
                
                // Попробовать атаковать после движения
                const afterMoveAttackable = this.calculateAttackableForUnit(unit);
                if (afterMoveAttackable.length > 0) {
                    const target = this.getUnitAt(afterMoveAttackable[0].col, afterMoveAttackable[0].row);
                    if (target) {
                        setTimeout(() => {
                            this.attack(unit, target);
                            this.render();
                            done();
                        }, 300);
                        return;
                    }
                }
                unit.hasAttacked = true;
                done();
                return;
            }
        }

        unit.hasMoved = true;
        unit.hasAttacked = true;
        done();
    }

    calculateAttackableForUnit(unit) {
        const result = [];
        for (let r = 0; r < this.grid.rows; r++) {
            for (let c = 0; c < this.grid.cols; c++) {
                const dist = this.grid.distance(unit.col, unit.row, c, r);
                if (dist > 0 && dist <= unit.attackRange) {
                    const target = this.getUnitAt(c, r);
                    if (target && target.faction !== unit.faction) {
                        result.push({ col: c, row: r });
                    }
                }
            }
        }
        return result;
    }

    checkWinCondition() {
        const blueAlive = this.units.some(u => u.faction === 'blue' && u.isAlive());
        const redAlive = this.units.some(u => u.faction === 'red' && u.isAlive());
        if (!blueAlive || !redAlive) {
            this.gameOver = true;
            this.winner = blueAlive ? 'blue' : 'red';
            const goEl = document.getElementById('game-over');
            const goText = document.getElementById('game-over-text');
            goText.textContent = this.winner === 'blue' ? 'Победа!' : 'Поражение!';
            goText.style.color = this.winner === 'blue' ? '#ffcc00' : '#ff4444';
            goEl.style.display = 'flex';
        }
    }

    reset() {
        this.gameOver = false;
        this.winner = null;
        this.turnToken = 0;
        this.currentTurn = 'blue';
        this.selectedUnit = null;
        this.reachableHexes = [];
        this.attackableHexes = [];
        document.getElementById('game-over').style.display = 'none';
        this.initUnits();
        this.updateUI();
        this.render();
    }

    updateUI() {
        const turnEl = document.getElementById('turn-indicator');
        turnEl.textContent = `Ход: ${this.currentTurn === 'blue' ? 'Игрок (Синие)' : 'Противник (Красные)'}`;
        turnEl.style.color = this.currentTurn === 'blue' ? '#88aaff' : '#ff8888';

        for (const u of this.units) {
            const el = document.getElementById(u.faction === 'blue' ? 'blue-unit' : 'red-unit');
            if (!el) continue;
            const statsEl = el.querySelector('.unit-stats');
            statsEl.textContent = u.isAlive() ? `HP: ${u.hp}/${u.maxHp}` : 'Погиб';
            el.classList.toggle('selected', this.selectedUnit === u);
        }
    }

    render() {
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

        // Рисуем гексы
        for (let r = 0; r < this.grid.rows; r++) {
            for (let c = 0; c < this.grid.cols; c++) {
                const { x, y } = this.grid.hexToPixel(c, r);
                const terrain = this.terrain[r][c];
                let fill = '#4a7c3f'; // grass
                if (terrain.type === 'forest') fill = '#2d5a27';
                if (terrain.type === 'hill') fill = '#8b7355';

                this.grid.drawHex(ctx, x, y, fill, this.showGrid ? 'rgba(0,0,0,0.25)' : null, 1);
            }
        }

        // Подсветка достижимых гексов
        for (const h of this.reachableHexes) {
            const { x, y } = this.grid.hexToPixel(h.col, h.row);
            this.grid.drawHex(ctx, x, y, 'rgba(100, 180, 255, 0.35)', 'rgba(100, 180, 255, 0.7)', 2);
        }

        // Подсветка атакуемых гексов
        for (const h of this.attackableHexes) {
            const { x, y } = this.grid.hexToPixel(h.col, h.row);
            this.grid.drawHex(ctx, x, y, 'rgba(255, 80, 80, 0.35)', 'rgba(255, 80, 80, 0.8)', 2);
        }

        // Подсветка выбранного юнита
        if (this.selectedUnit && this.selectedUnit.isAlive()) {
            const { x, y } = this.grid.hexToPixel(this.selectedUnit.col, this.selectedUnit.row);
            this.grid.drawHex(ctx, x, y, null, '#ffcc00', 3);
        }

        // Рисуем юнитов
        for (const unit of this.units) {
            if (!unit.isAlive()) continue;
            this.drawUnit(ctx, unit);
        }
    }

    drawUnit(ctx, unit) {
        const { x, y } = this.grid.hexToPixel(unit.col, unit.row);
        const size = this.grid.hexSize * 1.6;

        // Тень под юнитом
        ctx.beginPath();
        ctx.ellipse(x, y + size * 0.34, size * 0.34, size * 0.12, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fill();

        const img = sprites.get(`legionary_${unit.faction}`);

        if (img) {
            // Настоящий спрайт
            const drawW = size;
            const drawH = size * (img.naturalHeight / img.naturalWidth);
            const drawX = x - drawW / 2;
            const drawY = y + size * 0.34 - drawH;

            // Если юнит уже отходил — затемняем
            ctx.save();
            if (unit.faction === this.currentTurn && unit.hasMoved && unit.hasAttacked) {
                ctx.globalAlpha = 0.55;
            }
            ctx.drawImage(img, drawX, drawY, drawW, drawH);
            ctx.restore();
        } else {
            // Заглушка на время загрузки (не финальная графика)
            ctx.beginPath();
            ctx.arc(x, y - 4, size * 0.3, 0, Math.PI * 2);
            ctx.fillStyle = unit.faction === 'blue' ? '#4488ff' : '#ff4444';
            ctx.fill();
            ctx.strokeStyle = '#222';
            ctx.lineWidth = 2;
            ctx.stroke();
        }

        // HP бар
        const barW = size * 0.8;
        const barH = 5;
        const barX = x - barW / 2;
        const barY = y + size * 0.40;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
        const hpRatio = unit.hp / unit.maxHp;
        ctx.fillStyle = hpRatio > 0.5 ? '#44cc44' : (hpRatio > 0.25 ? '#cccc44' : '#cc4444');
        ctx.fillRect(barX, barY, barW * hpRatio, barH);
    }
}

// Загрузчик спрайтов
class SpriteLoader {
    constructor() {
        this.images = {};
        this.ready = false;
        this.pending = 0;
    }

    load(name, src) {
        this.pending++;
        const img = new Image();
        img.onload = () => {
            this.pending--;
            if (this.pending === 0) this.ready = true;
        };
        img.onerror = () => {
            this.pending--;
            console.warn('Sprite load failed:', src);
            if (this.pending === 0) this.ready = true;
        };
        img.src = src;
        this.images[name] = img;
    }

    get(name) {
        const img = this.images[name];
        return img && img.complete && img.naturalWidth > 0 ? img : null;
    }
}

const sprites = new SpriteLoader();
sprites.load('legionary_blue', 'assets/sprites/legionary_blue_sprite.png');
sprites.load('legionary_red', 'assets/sprites/legionary_red_sprite.png');

// Запуск
window.addEventListener('DOMContentLoaded', () => {
    const canvas = document.getElementById('game-canvas');
    const game = new Game(canvas);
    window.game = game; // для отладки

    // Перерисовка после загрузки спрайтов
    const checkReady = setInterval(() => {
        if (sprites.pending === 0) {
            clearInterval(checkReady);
            game.render();
        }
    }, 100);
});
