// Векторные иконки юнитов (SVG-пути, viewBox 0 0 100 100).
// Рисуются в canvas через Path2D, в HUD — как инлайн-SVG.

export const ICONS = {
  sword: [
    { d: 'M50 8 L58 18 L58 62 L50 72 L42 62 L42 18 Z', fill: true },
    { d: 'M32 72 L68 72 L68 78 L32 78 Z', fill: true },
    { d: 'M46 78 L54 78 L54 90 L46 90 Z', fill: true },
    { d: 'M42 90 L58 90 L58 96 L42 96 Z', fill: true },
  ],
  bow: [
    { d: 'M28 12 Q76 50 28 88', stroke: true, lw: 5 },
    { d: 'M28 12 L28 88', stroke: true, lw: 2 },
    { d: 'M22 50 L86 50', stroke: true, lw: 3 },
    { d: 'M86 50 L76 43 L76 57 Z', fill: true },
  ],
  spear: [
    { d: 'M50 16 L50 92', stroke: true, lw: 5 },
    { d: 'M50 4 L60 22 L50 32 L40 22 Z', fill: true },
    { d: 'M43 88 L57 88 L57 96 L43 96 Z', fill: true },
  ],
  horse: [
    { d: 'M26 92 L26 66 Q26 54 38 46 L44 34 L42 22 L52 28 L60 22 L62 32 L70 38 Q80 48 80 64 L70 76 L66 92 Z', fill: true },
  ],
  ballista: [
    { d: 'M12 82 L88 82 L82 94 L18 94 Z', fill: true },
    { d: 'M30 82 L30 40', stroke: true, lw: 4 },
    { d: 'M70 82 L70 40', stroke: true, lw: 4 },
    { d: 'M30 40 Q50 58 70 40', stroke: true, lw: 2.5 },
    { d: 'M50 32 L50 76', stroke: true, lw: 3 },
    { d: 'M50 26 L55 36 L50 42 L45 36 Z', fill: true },
  ],
};

// Рисование иконки в canvas. cx,cy — центр, size — ширина/высота квадрата.
export function drawIcon(ctx, name, cx, cy, size, color) {
  const parts = ICONS[name];
  if (!parts) return;
  const scale = size / 100;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(scale, scale);
  for (const p of parts) {
    const path = new Path2D(p.d);
    if (p.fill) {
      ctx.fillStyle = color;
      ctx.fill(path);
    }
    if (p.stroke) {
      ctx.strokeStyle = color;
      ctx.lineWidth = p.lw || 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(path);
    }
  }
  ctx.restore();
}

// Инлайн-SVG для HUD.
export function iconSvg(name, size = 20, color = '#fff') {
  const parts = ICONS[name];
  if (!parts) return '';
  let inner = '';
  for (const p of parts) {
    if (p.fill) inner += '<path d="' + p.d + '" fill="' + color + '"/>';
    if (p.stroke) inner += '<path d="' + p.d + '" fill="none" stroke="' + color + '" stroke-width="' + (p.lw || 2) + '" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="' + size + '" height="' + size + '" style="display:block">' + inner + '</svg>';
}
