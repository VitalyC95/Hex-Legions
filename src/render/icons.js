// Векторные иконки юнитов (SVG-пути, viewBox 0 0 100 100).
// Крупные контрастные силуэты, читаемые при 16-22px.

export const ICONS = {
  // Меч по диагонали: клинок-треугольник, крестовина, рукоять, навершие
  sword: [
    { d: 'M92 8 L54 54 L46 46 Z', fill: true },
    { d: 'M45 41 L59 55 L55 59 L41 45 Z', fill: true },
    { d: 'M48 48 L40 56 L44 60 L52 52 Z', fill: true },
    { d: 'M38 59 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0', fill: true },
  ],
  // Лук: толстая дуга, тетива, стрела с наконечником и оперением
  bow: [
    { d: 'M22 8 Q88 50 22 92', stroke: true, lw: 7 },
    { d: 'M22 8 L22 92', stroke: true, lw: 2 },
    { d: 'M8 50 L92 50', stroke: true, lw: 4 },
    { d: 'M92 50 L80 42 L80 58 Z', fill: true },
    { d: 'M8 50 L20 46 L20 54 Z', fill: true },
  ],
  // Копьё: широкий лист-наконечник, толстое древко
  spear: [
    { d: 'M50 4 L64 22 L50 40 L36 22 Z', fill: true },
    { d: 'M46 40 L54 40 L54 96 L46 96 Z', fill: true },
  ],
  // Шахматный конь: голова, уши, грива, шея, круп
  horse: [
    { d: 'M28 92 L28 76 L36 60 L38 42 L30 28 L44 18 L46 6 L56 12 L62 4 L66 20 L76 30 L84 44 L84 92 Z', fill: true },
  ],
  // Баллиста: колёса, станина, дуга, опоры, стрела
  ballista: [
    { d: 'M12 90 a7 7 0 1 0 14 0 a7 7 0 1 0 -14 0', stroke: true, lw: 3 },
    { d: 'M74 90 a7 7 0 1 0 14 0 a7 7 0 1 0 -14 0', stroke: true, lw: 3 },
    { d: 'M6 80 L94 80 L94 88 L6 88 Z', fill: true },
    { d: 'M16 42 Q50 8 84 42', stroke: true, lw: 6 },
    { d: 'M16 42 L16 80', stroke: true, lw: 4 },
    { d: 'M84 42 L84 80', stroke: true, lw: 4 },
    { d: 'M50 18 L50 78', stroke: true, lw: 4 },
    { d: 'M50 8 L60 22 L50 30 L40 22 Z', fill: true },
  ],
};

export function drawIcon(ctx, name, cx, cy, size, color) {
  const parts = ICONS[name];
  if (!parts) return;
  const scale = size / 100;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(scale, scale);
  for (const p of parts) {
    const path = new Path2D(p.d);
    if (p.fill) { ctx.fillStyle = color; ctx.fill(path); }
    if (p.stroke) { ctx.strokeStyle = color; ctx.lineWidth = p.lw || 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(path); }
  }
  ctx.restore();
}

export function iconSvg(name, size = 18, color = '#fff') {
  const parts = ICONS[name];
  if (!parts) return '';
  let inner = '';
  for (const p of parts) {
    if (p.fill) inner += '<path d="' + p.d + '" fill="' + color + '"/>';
    if (p.stroke) inner += '<path d="' + p.d + '" fill="none" stroke="' + color + '" stroke-width="' + (p.lw || 2) + '" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="' + size + '" height="' + size + '" style="display:block">' + inner + '</svg>';
}
