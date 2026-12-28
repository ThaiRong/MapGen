/**
 * Растровые примитивы редактора схемы-наброска (фикс F13).
 *
 * Чистые функции над RGBA-буфером ImageData — НЕ через canvas API:
 * антиалиасинг fill/ellipse/lineTo дал бы полупрозрачные края, и
 * classifyRgba отнёс бы их к uncertain (ТЗ §7.1: только точные
 * цвета палитры или прозрачное). Здесь каждый пиксель пишется
 * целиком — классификация не страдает. Детерминировано.
 */

export type Rgba = [number, number, number, number];

/** Записать пиксель, если он внутри растра. */
function put(data: Uint8ClampedArray, w: number, h: number, x: number, y: number, rgba: Rgba): void {
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const o = (y * w + x) * 4;
  data[o] = rgba[0];
  data[o + 1] = rgba[1];
  data[o + 2] = rgba[2];
  data[o + 3] = rgba[3];
}

/**
 * Офсеты штампа кисти size×size: квадрат или вписанный круг.
 * При чётном size центр — между четырьмя центральными пикселями
 * (как у квадратной кисти редактора: half = floor(size/2)).
 */
export function brushStampOffsets(size: number, round: boolean): { dx: number; dy: number }[] {
  const s = Math.max(1, Math.floor(size));
  const half = Math.floor(s / 2);
  const radius = s / 2;
  const shift = s % 2 === 0 ? 0.5 : 0;
  const out: { dx: number; dy: number }[] = [];
  for (let dy = -half; dy < s - half; dy += 1) {
    for (let dx = -half; dx < s - half; dx += 1) {
      if (round) {
        const cx = dx + shift;
        const cy = dy + shift;
        if (cx * cx + cy * cy > radius * radius) continue;
      }
      out.push({ dx, dy });
    }
  }
  return out;
}

/** Печать штампа кисти с клэмпом к краям растра. */
export function stampBrush(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  size: number,
  round: boolean,
  rgba: Rgba,
): void {
  for (const { dx, dy } of brushStampOffsets(size, round)) {
    put(data, w, h, cx + dx, cy + dy, rgba);
  }
}

/** Точки отрезка (Bresenham), оба конца включены, шаг ≤ 1 по осям. */
export function linePoints(x0: number, y0: number, x1: number, y1: number): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    points.push({ x, y });
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  return points;
}

/** Линия со штампом кисти (толщина = размер кисти). */
export function plotLine(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  size: number,
  round: boolean,
  rgba: Rgba,
): void {
  for (const p of linePoints(x0, y0, x1, y1)) {
    stampBrush(data, w, h, p.x, p.y, size, round, rgba);
  }
}

/** Заполненный прямоугольник; порядок углов любой, клэмп к растру. */
export function plotRect(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: Rgba,
): void {
  const xa = Math.max(0, Math.min(x0, x1));
  const xb = Math.min(w - 1, Math.max(x0, x1));
  const ya = Math.max(0, Math.min(y0, y1));
  const yb = Math.min(h - 1, Math.max(y0, y1));
  for (let y = ya; y <= yb; y += 1) {
    for (let x = xa; x <= xb; x += 1) {
      put(data, w, h, x, y, rgba);
    }
  }
}

/**
 * Заполненный эллипс по bounding box (порядок углов любой, клэмп).
 * Вырожденные полуоси: толщина 1 по обеим осям — точка, по одной —
 * вертикальная/горизонтальная линия.
 */
export function plotEllipse(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: Rgba,
): void {
  const xa = Math.min(x0, x1);
  const xb = Math.max(x0, x1);
  const ya = Math.min(y0, y1);
  const yb = Math.max(y0, y1);
  const cx = (xa + xb) / 2;
  const cy = (ya + yb) / 2;
  const rx = (xb - xa) / 2;
  const ry = (yb - ya) / 2;
  if (rx < 1 || ry < 1) {
    // Вырождение: линия или точка толщиной 1.
    plotRect(data, w, h, xa, ya, xb, yb, rgba);
    return;
  }
  for (let y = ya; y <= yb; y += 1) {
    const ny = (y - cy) / ry;
    const row = 1 - ny * ny;
    if (row < 0) continue;
    const half = rx * Math.sqrt(row);
    const from = Math.max(xa, Math.ceil(cx - half));
    const to = Math.min(xb, Math.floor(cx + half));
    for (let x = from; x <= to; x += 1) {
      put(data, w, h, x, y, rgba);
    }
  }
}
