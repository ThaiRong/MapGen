/**
 * Векторизация контуров подложки (итерация 11.2). Только локальная
 * обработка пикселей, без CV-библиотек и сети:
 *
 * 1. яркость серого → пороговая бинаризация («тёмное» vs «светлое»);
 * 2. marching squares по бинарной сетке → сегменты границ тёмных зон;
 * 3. сегменты сшиваются в ломаные; короткие (шум) отбрасываются;
 * 4. упрощение Дугласа — Пекера.
 *
 * Результат — пиксельные полилинии; перевод в мировые координаты делает
 * вызывающий код (по размерам подложки). Чистые функции, тестируемо
 * на синтетических изображениях вне браузера.
 */

export interface RasterImage {
  width: number;
  height: number;
  /** RGBA, по 4 байта на пиксель (как ImageData.data). */
  data: Uint8ClampedArray | number[];
}

export interface VectorizeOptions {
  /** Порог яркости 0..255: ниже — «тёмное» (линия). */
  threshold?: number;
  /** Минимальная длина ломаной в пикселях; короче — шум. */
  minLengthPx?: number;
  /** Допуск упрощения Дугласа — Пекера, пиксели. */
  epsilonPx?: number;
  /** Жёсткий лимит числа линий (защита от мусора). */
  maxLines?: number;
}

export interface VectorizeResult {
  /** Полилинии в пикселях: [[x0,y0,x1,y1,...], ...]. */
  polylines: number[][];
  stats: { found: number; kept: number; discarded: number; segments: number };
  warnings: string[];
}

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Бинарная маска тёмных пикселей. */
function binarize(img: RasterImage, threshold: number): Uint8Array {
  const { width, height, data } = img;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    // Прозрачные пиксели считаем светлыми.
    const a = data[i * 4 + 3];
    mask[i] = a > 40 && luminance(r, g, b) < threshold ? 1 : 0;
  }
  return mask;
}

interface Seg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Marching squares 2×2: сегменты границ между тёмными и светлыми
 * областями. Координаты — на границах пикселей.
 */
function marchingSquareSegments(mask: Uint8Array, width: number, height: number): Seg[] {
  const segs: Seg[] = [];
  const at = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height ? mask[y * width + x] : 0;
  for (let cy = 0; cy < height - 1; cy += 1) {
    for (let cx = 0; cx < width - 1; cx += 1) {
      const tl = at(cx, cy);
      const tr = at(cx + 1, cy);
      const br = at(cx + 1, cy + 1);
      const bl = at(cx, cy + 1);
      const code = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
      if (code === 0 || code === 15) continue; // однородная ячейка
      // Точки на рёбрах ячейки (x — вправо, y — вниз).
      const top = { x: cx + 0.5, y: cy };
      const right = { x: cx + 1, y: cy + 0.5 };
      const bottom = { x: cx + 0.5, y: cy + 1 };
      const left = { x: cx, y: cy + 0.5 };
      // Всегда 2 сегмента (седловые случаи 5 и 10 трактуем детерминированно).
      switch (code) {
        case 1:
        case 14:
          segs.push({ x1: left.x, y1: left.y, x2: bottom.x, y2: bottom.y });
          break;
        case 2:
        case 13:
          segs.push({ x1: bottom.x, y1: bottom.y, x2: right.x, y2: right.y });
          break;
        case 3:
        case 12:
          segs.push({ x1: left.x, y1: left.y, x2: right.x, y2: right.y });
          break;
        case 4:
        case 11:
          segs.push({ x1: top.x, y1: top.y, x2: right.x, y2: right.y });
          break;
        case 6:
        case 9:
          segs.push({ x1: top.x, y1: top.y, x2: bottom.x, y2: bottom.y });
          break;
        case 7:
        case 8:
          segs.push({ x1: left.x, y1: left.y, x2: top.x, y2: top.y });
          break;
        case 5:
          // Седло: два сегмента, детерминированный выбор диагонали.
          segs.push({ x1: left.x, y1: left.y, x2: top.x, y2: top.y });
          segs.push({ x1: bottom.x, y1: bottom.y, x2: right.x, y2: right.y });
          break;
        case 10:
          segs.push({ x1: top.x, y1: top.y, x2: right.x, y2: right.y });
          segs.push({ x1: left.x, y1: left.y, x2: bottom.x, y2: bottom.y });
          break;
        default:
          break;
      }
    }
  }
  return segs;
}

/** Сшивка сегментов в ломаные: жадное связывание по совпадению концов. */
function linkSegments(segs: Seg[]): number[][] {
  // Индексы по ключам концов для быстрого поиска соседей.
  const key = (x: number, y: number) => `${x},${y}`;
  const byPoint = new Map<string, number[]>();
  segs.forEach((s, i) => {
    for (const [x, y] of [
      [s.x1, s.y1],
      [s.x2, s.y2],
    ] as const) {
      const k = key(x, y);
      const list = byPoint.get(k);
      if (list) list.push(i);
      else byPoint.set(k, [i]);
    }
  });
  const used = new Uint8Array(segs.length);
  const lines: number[][] = [];
  for (let i = 0; i < segs.length; i += 1) {
    if (used[i]) continue;
    used[i] = 1;
    let pts: number[] = [segs[i].x1, segs[i].y1, segs[i].x2, segs[i].y2];
    // Расширяем в обе стороны, пока есть продолжение.
    let guard = 0;
    for (const dir of [1, -1] as const) {
      for (;;) {
        if (guard++ > segs.length * 2) break; // страховка от зацикливания
        const ex = dir === 1 ? pts[pts.length - 2] : pts[0];
        const ey = dir === 1 ? pts[pts.length - 1] : pts[1];
        const candidates = byPoint.get(key(ex, ey)) ?? [];
        let next = -1;
        for (const ci of candidates) {
          if (!used[ci]) {
            next = ci;
            break;
          }
        }
        if (next < 0) break;
        used[next] = 1;
        const s = segs[next];
        if (s.x1 === ex && s.y1 === ey) {
          if (dir === 1) pts.push(s.x2, s.y2);
          else pts.unshift(s.x2, s.y2, s.x1, s.y1);
        } else {
          if (dir === 1) pts.push(s.x1, s.y1);
          else pts.unshift(s.x1, s.y1, s.x2, s.y2);
        }
      }
    }
    lines.push(pts);
  }
  return lines;
}

/** Длина ломаной в пикселях. */
function polylineLength(pts: number[]): number {
  let len = 0;
  for (let i = 2; i < pts.length; i += 2) {
    len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  }
  return len;
}

/** Перпендикулярное расстояние точки до отрезка. */
function pointSegDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Упрощение Дугласа — Пекера (итеративно, без рекурсии). */
export function simplifyPolyline(pts: number[], epsilon: number): number[] {
  if (pts.length <= 4 || epsilon <= 0) return pts.slice();
  const n = pts.length / 2;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    let maxDist = 0;
    let maxIdx = -1;
    for (let i = a + 1; i < b; i += 1) {
      const d = pointSegDist(
        pts[i * 2],
        pts[i * 2 + 1],
        pts[a * 2],
        pts[a * 2 + 1],
        pts[b * 2],
        pts[b * 2 + 1],
      );
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > epsilon && maxIdx > 0) {
      keep[maxIdx] = 1;
      stack.push([a, maxIdx], [maxIdx, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (keep[i]) out.push(pts[i * 2], pts[i * 2 + 1]);
  }
  return out;
}

const MAX_RASTER_PIXELS = 4_000_000;

/**
 * Главная функция: тёмные контуры растра → упрощённые пиксельные ломаные.
 */
export function vectorizeContours(img: RasterImage, opts: VectorizeOptions = {}): VectorizeResult {
  const warnings: string[] = [];
  const { width, height } = img;
  if (width < 2 || height < 2 || img.data.length < width * height * 4) {
    return { polylines: [], stats: { found: 0, kept: 0, discarded: 0, segments: 0 }, warnings: ["Изображение слишком мало или повреждено"] };
  }
  if (width * height > MAX_RASTER_PIXELS) {
    warnings.push(`Изображение крупное (${width}×${height}), векторизация может занять время`);
  }
  const threshold = opts.threshold ?? 128;
  const minLength = opts.minLengthPx ?? 8;
  const epsilon = opts.epsilonPx ?? 1.2;
  const maxLines = opts.maxLines ?? 500;

  const mask = binarize(img, threshold);
  const segs = marchingSquareSegments(mask, width, height);
  const raw = linkSegments(segs);
  const polylines: number[][] = [];
  let discarded = 0;
  for (const line of raw) {
    if (polylineLength(line) < minLength) {
      discarded += 1;
      continue;
    }
    const simplified = simplifyPolyline(line, epsilon);
    if (simplified.length >= 4) polylines.push(simplified);
    else discarded += 1;
  }
  // Ограничение числа линий: оставляем самые длинные.
  polylines.sort((a, b) => polylineLength(b) - polylineLength(a));
  let kept = polylines.length;
  if (polylines.length > maxLines) {
    polylines.length = maxLines;
    kept = maxLines;
    warnings.push(`Лимит ${maxLines} линий: самые короткие отброшены`);
  }
  return {
    polylines,
    stats: { found: raw.length, kept, discarded, segments: segs.length },
    warnings,
  };
}

/** Перевод пиксельной полилинии в мировые координаты подложки. */
export function pixelsToWorld(
  poly: number[],
  underlay: {
    x: number;
    y: number;
    worldWidth: number;
    /** Явная высота (фикс F5); без неё — высота из пропорций картинки. */
    worldHeight?: number;
    naturalWidth: number;
    naturalHeight: number;
  },
): { x: number; y: number }[] {
  // Разные масштабы по осям, когда подложка растянута непропорционально (F5).
  const scaleX = underlay.worldWidth / Math.max(1, underlay.naturalWidth);
  const worldH =
    underlay.worldHeight !== undefined
      ? underlay.worldHeight
      : (underlay.worldWidth * underlay.naturalHeight) / Math.max(1, underlay.naturalWidth);
  const scaleY = worldH / Math.max(1, underlay.naturalHeight);
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i + 1 < poly.length; i += 2) {
    out.push({
      x: Math.round((underlay.x + poly[i] * scaleX) * 10) / 10,
      y: Math.round((underlay.y + poly[i + 1] * scaleY) * 10) / 10,
    });
  }
  return out;
}
