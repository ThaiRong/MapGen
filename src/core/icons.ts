/**
 * Библиотека иконок (итерация 10.1). Набор построен комбинаторно:
 * нейтральные геометрические глифы × оправы (рамки). 16 глифов и 13 оправ
 * дают 208 уникальных иконок без ручной отрисовки каждой и без внешних
 * ассетов. Иконки назначаются типам легенды и маркерам.
 *
 * id иконки: "g<глиф>.m<оправа>", например "g3.m1". Рендер — чистый
 * Canvas 2D локально, никаких сетевых ресурсов.
 */

export const GLYPH_COUNT = 16;
export const MOUNT_COUNT = 13;

export const GLYPH_NAMES = [
  "точка", "кольцо", "квадрат контур", "квадрат", "ромб", "треугольник",
  "крест", "диагональный крест", "четырёхлучник", "пятилучник", "стрелка",
  "шеврон", "две полосы", "три полосы", "волна", "астериск",
];

export const MOUNT_NAMES = [
  "без оправы", "круг", "квадрат", "скруглённый квадрат", "ромб",
  "треугольник", "шестиугольник", "восьмиугольник", "эллипс", "капсула",
  "двойной круг", "квадрат в ромбе", "метка",
];

export interface IconRef {
  id: string;
  glyph: number;
  mount: number;
}

/** Каталог всех иконок библиотеки. */
export function catalogIcons(): IconRef[] {
  const out: IconRef[] = [];
  for (let glyph = 0; glyph < GLYPH_COUNT; glyph += 1) {
    for (let mount = 0; mount < MOUNT_COUNT; mount += 1) {
      out.push({ id: `g${glyph}.m${mount}`, glyph, mount });
    }
  }
  return out;
}

export function isIconId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = /^g(\d+)\.m(\d+)$/.exec(value);
  if (!m) return false;
  const glyph = Number(m[1]);
  const mount = Number(m[2]);
  return glyph >= 0 && glyph < GLYPH_COUNT && mount >= 0 && mount < MOUNT_COUNT;
}

export function parseIconId(id: string): { glyph: number; mount: number } | null {
  if (!isIconId(id)) return null;
  const m = /^g(\d+)\.m(\d+)$/.exec(id)!;
  return { glyph: Number(m[1]), mount: Number(m[2]) };
}

/** Толерантно: битая ссылка → undefined (объект остаётся без иконки). */
export function tryValidateIconId(raw: unknown): string | undefined {
  return isIconId(raw) ? raw : undefined;
}

/** Многоугольник равноугольный: cx, cy, радиус, число сторон, поворот (рад). */
function regularPoly(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  sides: number,
  rot: number,
) {
  ctx.beginPath();
  for (let i = 0; i < sides; i += 1) {
    const a = rot + (Math.PI * 2 * i) / sides;
    const x = cx + r * Math.cos(a);
    const y = cy + r * Math.sin(a);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawMount(
  ctx: CanvasRenderingContext2D,
  mount: number,
  cx: number,
  cy: number,
  r: number,
) {
  ctx.lineWidth = Math.max(1, r * 0.14);
  switch (mount) {
    case 1:
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 2:
      ctx.strokeRect(cx - r * 0.85, cy - r * 0.85, r * 1.7, r * 1.7);
      break;
    case 3: {
      const k = r * 0.32;
      ctx.beginPath();
      ctx.roundRect(cx - r * 0.85, cy - r * 0.85, r * 1.7, r * 1.7, k);
      ctx.stroke();
      break;
    }
    case 4:
      regularPoly(ctx, cx, cy, r, 4, -Math.PI / 2);
      ctx.stroke();
      break;
    case 5:
      regularPoly(ctx, cx, cy, r, 3, -Math.PI / 2);
      ctx.stroke();
      break;
    case 6:
      regularPoly(ctx, cx, cy, r, 6, 0);
      ctx.stroke();
      break;
    case 7:
      regularPoly(ctx, cx, cy, r, 8, Math.PI / 8);
      ctx.stroke();
      break;
    case 8:
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 1.15, r * 0.8, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 9: {
      ctx.beginPath();
      ctx.roundRect(cx - r * 0.62, cy - r * 0.95, r * 1.24, r * 1.9, r * 0.55);
      ctx.stroke();
      break;
    }
    case 10:
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 11:
      ctx.strokeRect(cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6);
      regularPoly(ctx, cx, cy, r, 4, -Math.PI / 2);
      ctx.stroke();
      break;
    case 12: {
      // Пятисторонняя «метка» со скошенным углом, указывающим вправо.
      const s = r * 0.85;
      ctx.beginPath();
      ctx.moveTo(cx - s, cy - s);
      ctx.lineTo(cx + s * 0.4, cy - s);
      ctx.lineTo(cx + s, cy);
      ctx.lineTo(cx + s * 0.4, cy + s);
      ctx.lineTo(cx - s, cy + s);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    default:
      break; // 0 — без оправы
  }
}

function drawGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: number,
  cx: number,
  cy: number,
  r: number,
) {
  const g = r * 0.42; // радиус глифа
  ctx.lineWidth = Math.max(1, r * 0.16);
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.beginPath();
    ctx.moveTo(cx + x1 * g, cy + y1 * g);
    ctx.lineTo(cx + x2 * g, cy + y2 * g);
    ctx.stroke();
  };
  switch (glyph) {
    case 0:
      ctx.beginPath();
      ctx.arc(cx, cy, g * 0.45, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 1:
      ctx.beginPath();
      ctx.arc(cx, cy, g * 0.8, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 2:
      ctx.strokeRect(cx - g * 0.7, cy - g * 0.7, g * 1.4, g * 1.4);
      break;
    case 3:
      ctx.fillRect(cx - g * 0.7, cy - g * 0.7, g * 1.4, g * 1.4);
      break;
    case 4:
      regularPoly(ctx, cx, cy, g * 0.9, 4, -Math.PI / 2);
      ctx.stroke();
      break;
    case 5:
      regularPoly(ctx, cx, cy, g * 0.95, 3, -Math.PI / 2);
      ctx.stroke();
      break;
    case 6:
      line(-0.8, 0, 0.8, 0);
      line(0, -0.8, 0, 0.8);
      break;
    case 7:
      line(-0.7, -0.7, 0.7, 0.7);
      line(-0.7, 0.7, 0.7, -0.7);
      break;
    case 8:
      regularPoly(ctx, cx, cy, g * 0.95, 4, 0);
      ctx.stroke();
      break;
    case 9:
      regularPoly(ctx, cx, cy, g * 0.95, 5, -Math.PI / 2);
      ctx.stroke();
      break;
    case 10: {
      // Стрелка вверх.
      ctx.beginPath();
      ctx.moveTo(cx, cy - g);
      ctx.lineTo(cx + g * 0.65, cy + g * 0.25);
      ctx.lineTo(cx + g * 0.22, cy + g * 0.25);
      ctx.lineTo(cx + g * 0.22, cy + g);
      ctx.lineTo(cx - g * 0.22, cy + g);
      ctx.lineTo(cx - g * 0.22, cy + g * 0.25);
      ctx.lineTo(cx - g * 0.65, cy + g * 0.25);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 11:
      ctx.beginPath();
      ctx.moveTo(cx - g * 0.8, cy + g * 0.5);
      ctx.lineTo(cx, cy - g * 0.5);
      ctx.lineTo(cx + g * 0.8, cy + g * 0.5);
      ctx.stroke();
      break;
    case 12:
      line(-0.8, -0.4, 0.8, -0.4);
      line(-0.8, 0.4, 0.8, 0.4);
      break;
    case 13:
      line(-0.7, -0.7, -0.7, 0.7);
      line(0, -0.7, 0, 0.7);
      line(0.7, -0.7, 0.7, 0.7);
      break;
    case 14: {
      // Волна: две полуволны.
      ctx.beginPath();
      ctx.moveTo(cx - g, cy);
      ctx.quadraticCurveTo(cx - g * 0.5, cy - g * 0.8, cx, cy);
      ctx.quadraticCurveTo(cx + g * 0.5, cy + g * 0.8, cx + g, cy);
      ctx.stroke();
      break;
    }
    case 15:
      for (let i = 0; i < 3; i += 1) {
        const a = (Math.PI / 3) * i;
        line(-Math.cos(a) * 0.85, -Math.sin(a) * 0.85, Math.cos(a) * 0.85, Math.sin(a) * 0.85);
      }
      break;
    default:
      break;
  }
}

/**
 * Рисует иконку в точке (cx, cy) с внешним радиусом r (включая оправу).
 * Цвет — единый (глиф залит/обведён, оправа обведена).
 */
export function drawIcon(
  ctx: CanvasRenderingContext2D,
  iconId: string,
  cx: number,
  cy: number,
  r: number,
  color: string,
) {
  const parsed = parseIconId(iconId);
  if (!parsed || r <= 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  drawMount(ctx, parsed.mount, cx, cy, r);
  drawGlyph(ctx, parsed.glyph, cx, cy, r);
  ctx.restore();
}
