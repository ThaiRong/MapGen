/**
 * Прегенерация (итерация 19): семантическая схема-набросок.
 *
 * Чистые функции классификации RGBA-буфера в семантические классы
 * (ТЗ §7.1–7.2): ближайший цвет по евклидову RGB с настраиваемым
 * допуском; пиксель вне допуска — uncertain (не молча в ближайший
 * класс); прозрачный фон (альфа < 128) — обычная суша.
 * Приведение категориальных масок к внутренней сетке — ТОЛЬКО
 * nearest-neighbor (смешивание классов недопустимо).
 *
 * Ядро не парсит dataUrl/PNG: декодирование инъектируется из UI-слоя
 * (canvas), как encodePng в итерации 20. Детерминизм: выход зависит
 * только от входного буфера и допуска.
 */

/** Семантические классы схемы (ТЗ §7.1). */
export const SKETCH_CLASS = {
  land: 0,
  water: 1,
  mountain: 2,
  forest: 3,
  dry: 4,
  uncertain: 255,
} as const;

export type SketchClassId = 0 | 1 | 2 | 3 | 4;

/** Палитра семантических цветов MVP (ТЗ §7.1). */
export const SKETCH_PALETTE: { id: SketchClassId; label: string; rgb: [number, number, number] }[] = [
  { id: SKETCH_CLASS.land, label: "Суша", rgb: [0xff, 0xff, 0xff] },
  { id: SKETCH_CLASS.water, label: "Вода", rgb: [0x2f, 0x80, 0xed] },
  { id: SKETCH_CLASS.mountain, label: "Горы", rgb: [0x8d, 0x6e, 0x63] },
  { id: SKETCH_CLASS.forest, label: "Лес", rgb: [0x27, 0xae, 0x60] },
  { id: SKETCH_CLASS.dry, label: "Сухая местность", rgb: [0xf2, 0xc9, 0x4c] },
];

/** Цвет диагностики неоднозначных пикселей. */
export const UNCERTAIN_RGB: [number, number, number] = [0xff, 0x00, 0xff];

/** Порог альфа: ниже — прозрачный пиксель (обычная суша по ТЗ). */
export const ALPHA_LAND_THRESHOLD = 128;

/** Допуск ближайшего цвета по умолчанию (евклидово RGB, 0–~441). */
export const DEFAULT_COLOR_TOLERANCE = 96;

/** Порог доли неоднозначных пикселей для предупреждения (5%). */
export const UNCERTAIN_WARN_THRESHOLD = 0.05;

export interface SketchClassification {
  /** Класс каждого пикселя в разрешении источника (SKETCH_CLASS.*). */
  classIndex: Uint8Array;
  width: number;
  height: number;
  /** Доли классов (land/water/mountain/forest/dry/uncertain), сумма = 1. */
  shares: Record<"land" | "water" | "mountain" | "forest" | "dry" | "uncertain", number>;
}

/**
 * Класс одного пикселя (фикс F13 — пипетка редактора схемы):
 * ближайший цвет палитры по евклидову RGB; дальше tolerance —
 * uncertain; прозрачный (альфа < 128) — суша. Та же логика, что
 * в classifyRgba, — единый источник истины.
 */
export function classifyPixel(
  r: number,
  g: number,
  b: number,
  a: number,
  tolerance: number = DEFAULT_COLOR_TOLERANCE,
): number {
  if (a < ALPHA_LAND_THRESHOLD) return SKETCH_CLASS.land;
  const tol2 = tolerance * tolerance;
  let best = -1;
  let bestD2 = Infinity;
  for (const c of SKETCH_PALETTE) {
    const dr = r - c.rgb[0];
    const dg = g - c.rgb[1];
    const db = b - c.rgb[2];
    const d2 = dr * dr + dg * dg + db * db;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = c.id;
    }
  }
  return bestD2 > tol2 ? SKETCH_CLASS.uncertain : best;
}

/**
 * Классифицирует RGBA-буфер (width*height*4) по ближайшему
 * семантическому цвету. Пиксель дальше tolerance — uncertain;
 * прозрачный (альфа < 128) — суша. Детерминировано.
 */
export function classifyRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance: number = DEFAULT_COLOR_TOLERANCE,
): SketchClassification {
  const n = width * height;
  if (rgba.length !== n * 4) {
    throw new Error(`classifyRgba: ожидается ${n * 4} байт RGBA, получено ${rgba.length}`);
  }
  const classIndex = new Uint8Array(n);
  const counts = [0, 0, 0, 0, 0, 0]; // land, water, mountain, forest, dry, uncertain
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    const cls = classifyPixel(rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3], tolerance);
    classIndex[i] = cls;
    counts[cls === SKETCH_CLASS.uncertain ? 5 : cls] += 1;
  }
  const shares = {
    land: counts[0] / n,
    water: counts[1] / n,
    mountain: counts[2] / n,
    forest: counts[3] / n,
    dry: counts[4] / n,
    uncertain: counts[5] / n,
  };
  return { classIndex, width, height, shares };
}

/**
 * Приведение категориальной маски к целевой сетке ТОЛЬКО
 * nearest-neighbor (ТЗ §7.1: смешивание классов недопустимо).
 */
export function resizeMaskNearest(
  src: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number,
): Uint8Array {
  if (src.length !== srcWidth * srcHeight) {
    throw new Error(`resizeMaskNearest: ожидается ${srcWidth * srcHeight} ячеек, получено ${src.length}`);
  }
  const dst = new Uint8Array(dstWidth * dstHeight);
  for (let y = 0; y < dstHeight; y += 1) {
    const sy = Math.min(srcHeight - 1, Math.floor((y * srcHeight) / dstHeight));
    for (let x = 0; x < dstWidth; x += 1) {
      const sx = Math.min(srcWidth - 1, Math.floor((x * srcWidth) / dstWidth));
      dst[y * dstWidth + x] = src[sy * srcWidth + sx];
    }
  }
  return dst;
}

/** Маски схемы на внутренней сетке DEM (ТЗ §7.2). */
export interface SketchGridMasks {
  width: number;
  height: number;
  /** 1 = принудительная вода схемы. */
  waterMask: Uint8Array;
  /** 1 = принудительная суша схемы (класс land). */
  landMask: Uint8Array;
  /** 0..1 — горность схемы (пока бинарная 0/1, тип — float32 по ТЗ). */
  mountainMask: Float32Array;
  /** 0..1 — лес (покров, рендер — итерация 22). */
  forestMask: Float32Array;
  /** 0..1 — сухая/открытая местность (покров). */
  dryMask: Float32Array;
  /** Доля uncertain в источнике (диагностика). */
  uncertainShare: number;
  /** Доли классов источника (диагностика). */
  shares: SketchClassification["shares"];
}

/** Строит маски из классифицированной сетки (ТЗ §7.2). */
export function buildSketchMasks(
  classIndex: Uint8Array,
  width: number,
  height: number,
  uncertainShare: number,
  shares: SketchClassification["shares"],
): SketchGridMasks {
  const n = width * height;
  if (classIndex.length !== n) {
    throw new Error(`buildSketchMasks: ожидается ${n} ячеек, получено ${classIndex.length}`);
  }
  const waterMask = new Uint8Array(n);
  const landMask = new Uint8Array(n);
  const mountainMask = new Float32Array(n);
  const forestMask = new Float32Array(n);
  const dryMask = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const c = classIndex[i];
    if (c === SKETCH_CLASS.water) waterMask[i] = 1;
    else if (c === SKETCH_CLASS.land) landMask[i] = 1;
    else if (c === SKETCH_CLASS.mountain) mountainMask[i] = 1;
    else if (c === SKETCH_CLASS.forest) forestMask[i] = 1;
    else if (c === SKETCH_CLASS.dry) dryMask[i] = 1;
    // uncertain — участник квантильного пула (не жёсткий класс).
  }
  return { width, height, waterMask, landMask, mountainMask, forestMask, dryMask, uncertainShare, shares };
}

/** Предупреждения диагностики схемы (ТЗ §7.1). */
export function sketchWarnings(
  shares: SketchClassification["shares"],
  uncertainThreshold: number = UNCERTAIN_WARN_THRESHOLD,
): string[] {
  const warnings: string[] = [];
  if (shares.uncertain > uncertainThreshold) {
    warnings.push(
      `Схема: ${(shares.uncertain * 100).toFixed(1)}% пикселей не распознаны (порог ${(uncertainThreshold * 100).toFixed(0)}%) — проверьте допуск цвета и качество наброска`,
    );
  }
  if (shares.water === 0) {
    warnings.push("Схема: вода не нарисована — гидрография по ползункам (информационно)");
  }
  return warnings;
}

/**
 * RGBA диагностики классов: семантическая палитра, uncertain —
 * маджента. Чистая функция (кодирование в PNG — UI-слой).
 */
export function sketchClassesToRgba(classIndex: Uint8Array, width: number, height: number): Uint8ClampedArray {
  const n = width * height;
  if (classIndex.length !== n) {
    throw new Error(`sketchClassesToRgba: ожидается ${n} ячеек, получено ${classIndex.length}`);
  }
  const rgba = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i += 1) {
    const c = classIndex[i];
    const rgb =
      c === SKETCH_CLASS.uncertain
        ? UNCERTAIN_RGB
        : (SKETCH_PALETTE.find((p) => p.id === c)?.rgb ?? UNCERTAIN_RGB);
    const o = i * 4;
    rgba[o] = rgb[0];
    rgba[o + 1] = rgb[1];
    rgba[o + 2] = rgb[2];
    rgba[o + 3] = 255;
  }
  return rgba;
}
