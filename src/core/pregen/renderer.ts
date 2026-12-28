/**
 * Прегенерация (итерация 22): детерминированный картографический
 * рендерер (ТЗ §10–11).
 *
 * Чистые функции RGBA → RGBA без DOM/canvas и случайности: отмывка
 * из градиентов DEM с физическим cell size, гипсометрия, покров
 * (лес/сухие — из масок схемы итерации 19 или fBm-порогом от
 * cover-долей), вода, горизонтали marching squares (сегменты не
 * сшиваются — задокументированное упрощение), встроенный bitmap-
 * шрифт 5×7 для подписей высот и масштабной линейки (без шрифтов ОС).
 *
 * Стиль — константа MODERN_TOPOGRAPHIC_STYLE (аналог YAML-пресета
 * ТЗ): все цвета, свет и ширины здесь, а не разбросаны по коду.
 *
 * Осознанно НЕ реализовано: легенда (текстовая вёрстка — итерация
 * 23+), сшивание сегментов горизонталей в длинные линии.
 */

import { fbm2 } from "../generation/noise";
import { hashSeed } from "../generation/rng";
import type { DemResult } from "./terrain";
import type { HydrologyResult } from "./hydrology";
import type { MapSpec } from "./types";
import type { SketchGridMasks } from "./sketch";
import type { SettlementPoint } from "./settlements";
import type { HintGridMasks } from "./sketchLabels";

export const RENDER_ALGO_VERSION = "22.1";

/** Стилевой пресет (ТЗ §10–11): аналог config/styles/modern_topographic.yaml. */
export const MODERN_TOPOGRAPHIC_STYLE = {
  /** Азимут источника света, градусы (0 = север, по часовой). */
  hillshadeAzimuthDeg: 315,
  /** Высота солнца над горизонтом, градусы. */
  hillshadeAltitudeDeg: 45,
  /** Усиление вертикального масштаба градиентов. */
  zFactor: 1.5,
  /** Итоговая яркость: base × (1 − k) + shade × k. */
  hillshadeIntensity: 0.45,
  background: [250, 247, 240] as [number, number, number],
  frameColor: [60, 55, 50] as [number, number, number],
  frameWidthPx: 2,
  /** Гипсометрия суши: [t 0..1, rgb]. */
  hypsometry: [
    [0, [172, 208, 165]],
    [0.25, [220, 224, 170]],
    [0.5, [222, 199, 150]],
    [0.75, [190, 160, 130]],
    [0.9, [200, 190, 180]],
    [1, [255, 255, 255]],
  ] as [number, [number, number, number]][],
  waterShallow: [170, 210, 230] as [number, number, number],
  waterDeep: [90, 150, 200] as [number, number, number],
  waterShoreDarken: 0.85,
  forestColor: [70, 120, 70] as [number, number, number],
  forestAlpha: 0.55,
  dryColor: [215, 195, 140] as [number, number, number],
  dryAlpha: 0.5,
  contourColor: [150, 110, 70] as [number, number, number],
  contourIndexColor: [110, 75, 45] as [number, number, number],
  riverColor: [60, 140, 220] as [number, number, number],
  labelColor: [90, 60, 35] as [number, number, number],
  scaleBarColor: [40, 40, 40] as [number, number, number],
  /** Нейтральный символ поселения (итерация 25). */
  settlementColor: [50, 45, 60] as [number, number, number],
  settlementBorder: [245, 240, 230] as [number, number, number],
  /** Максимальная полусторона символа поселения (size=10), px. */
  settlementMaxRadiusPx: 8,
} as const;

export type RenderStyle = typeof MODERN_TOPOGRAPHIC_STYLE;

export class RenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RenderError";
  }
}

/* ---------- Утилиты цвета ---------- */

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function mix(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function sampleStops(stops: readonly [number, [number, number, number]][], t: number): [number, number, number] {
  const tt = clamp01(t);
  for (let i = 1; i < stops.length; i += 1) {
    if (tt <= stops[i][0]) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      return mix(c0, c1, t1 > t0 ? clamp01((tt - t0) / (t1 - t0)) : 0);
    }
  }
  return stops[stops.length - 1][1];
}

/** Альфа-оверлей поверх RGBA. */
function overlay(rgba: Uint8ClampedArray, w: number, h: number, mask: Float32Array | Uint8Array, color: [number, number, number], alpha: number): void {
  const n = w * h;
  for (let i = 0; i < n; i += 1) {
    const m = mask[i];
    if (m <= 0) continue;
    const a = alpha * m;
    const o = i * 4;
    rgba[o] = Math.round(rgba[o] * (1 - a) + color[0] * a);
    rgba[o + 1] = Math.round(rgba[o + 1] * (1 - a) + color[1] * a);
    rgba[o + 2] = Math.round(rgba[o + 2] * (1 - a) + color[2] * a);
  }
}

/* ---------- Отмывка (ТЗ §10) ---------- */

/** Отмывка 0..1 из градиентов DEM (центральные разности, м). */
export function hillshade(
  dem: Float32Array,
  width: number,
  height: number,
  cellSizeKm: number,
  style: RenderStyle = MODERN_TOPOGRAPHIC_STYLE,
): Float32Array {
  const n = width * height;
  if (dem.length !== n) throw new RenderError(`hillshade: ожидается ${n} ячеек`);
  const cellM = cellSizeKm * 1000;
  const zenith = ((90 - style.hillshadeAltitudeDeg) * Math.PI) / 180;
  const azimuth = ((360 - style.hillshadeAzimuthDeg + 90) % 360) * (Math.PI / 180);
  const out = new Float32Array(n);
  const at = (x: number, y: number): number => {
    const cx = Math.min(width - 1, Math.max(0, x));
    const cy = Math.min(height - 1, Math.max(0, y));
    return dem[cy * width + cx];
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dzdx = ((at(x + 1, y) - at(x - 1, y)) / (2 * cellM)) * style.zFactor;
      const dzdy = ((at(x, y + 1) - at(x, y - 1)) / (2 * cellM)) * style.zFactor;
      const slope = Math.atan(Math.sqrt(dzdx * dzdx + dzdy * dzdy));
      const aspect = Math.atan2(dzdy, -dzdx);
      const hs =
        Math.cos(zenith) * Math.cos(slope) + Math.sin(zenith) * Math.sin(slope) * Math.cos(azimuth - aspect);
      out[y * width + x] = clamp01(hs);
    }
  }
  return out;
}

/* ---------- Гипсометрия и вода ---------- */

export function hypsometryRgba(
  dem: Float32Array,
  waterMask: Uint8Array,
  width: number,
  height: number,
  seaLevelM: number,
  maxElevationM: number,
  style: RenderStyle = MODERN_TOPOGRAPHIC_STYLE,
): Uint8ClampedArray {
  const n = width * height;
  const rgba = new Uint8ClampedArray(n * 4);
  const span = Math.max(1, maxElevationM - seaLevelM);
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    if (waterMask[i] === 1) {
      rgba[o] = style.waterShallow[0];
      rgba[o + 1] = style.waterShallow[1];
      rgba[o + 2] = style.waterShallow[2];
    } else {
      const [r, g, b] = sampleStops(style.hypsometry, (dem[i] - seaLevelM) / span);
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
    }
    rgba[o + 3] = 255;
  }
  return rgba;
}

/** Вода: плоский тон с детерминированным затемнением у берега. */
export function waterRgba(
  waterMask: Uint8Array,
  width: number,
  height: number,
  style: RenderStyle = MODERN_TOPOGRAPHIC_STYLE,
): Uint8ClampedArray {
  const n = width * height;
  const rgba = new Uint8ClampedArray(n * 4);
  const nearLand = new Uint8Array(n);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (waterMask[i] === 0) continue;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          if (waterMask[ny * width + nx] === 0) nearLand[i] = 1;
        }
      }
    }
  }
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    const c = waterMask[i] === 1 ? (nearLand[i] === 1 ? style.waterShallow : style.waterDeep) : ([0, 0, 0] as const);
    const k = waterMask[i] === 1 && nearLand[i] === 1 ? style.waterShoreDarken : 1;
    rgba[o] = Math.round(c[0] * k);
    rgba[o + 1] = Math.round(c[1] * k);
    rgba[o + 2] = Math.round(c[2] * k);
    rgba[o + 3] = waterMask[i] === 1 ? 255 : 0;
  }
  return rgba;
}

/* ---------- Покров (лес/сухие) ---------- */

/**
 * Маска покрова: из схемы (итерация 19), иначе fBm-порог от доли
 * покрова по суше (seed версии, детерминировано).
 * Итерация 30: поверх базовой маски применяются ориентиры —
 * форс/подавление покрова в областях меток (вода всегда 0).
 */
export function coverMask(
  kind: "forest" | "dry",
  terrain: DemResult,
  sketch: SketchGridMasks | undefined,
  share: number,
  seed: string,
  hints: HintGridMasks | null = null,
): Float32Array {
  const { width, height, waterMask } = terrain;
  const n = width * height;
  let out: Float32Array;
  if (sketch) {
    const src = kind === "forest" ? sketch.forestMask : sketch.dryMask;
    out = new Float32Array(n);
    for (let i = 0; i < n; i += 1) out[i] = waterMask[i] === 1 ? 0 : src[i];
  } else {
    const s = hashSeed(`${seed}:${kind}`);
    const freq = 6 / Math.max(width, height);
    const values = new Float32Array(n);
    const landIdx: number[] = [];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = y * width + x;
        if (waterMask[i] === 1) continue;
        values[i] = fbm2(x * freq * width, y * freq * height, s, 4);
        landIdx.push(i);
      }
    }
    const sorted = landIdx.map((i) => values[i]).sort((a, b) => a - b);
    const threshold = sorted.length > 0 ? sorted[Math.min(sorted.length - 1, Math.floor((1 - share) * (sorted.length - 1)))] : Infinity;
    out = new Float32Array(n);
    for (const i of landIdx) {
      if (values[i] >= threshold) out[i] = 1;
    }
  }
  if (hints) {
    const force = kind === "forest" ? hints.forestForce : hints.dryForce;
    for (let i = 0; i < n; i += 1) {
      if (waterMask[i] === 1) continue;
      if (kind === "forest" && hints.forestSuppress[i] === 1) {
        out[i] = 0;
      } else if (force[i] === 1) {
        out[i] = 1;
      }
    }
  }
  return out;
}

export function forestRgba(mask: Float32Array, width: number, height: number, style: RenderStyle = MODERN_TOPOGRAPHIC_STYLE): Uint8ClampedArray {
  const n = width * height;
  const rgba = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    rgba[o] = style.forestColor[0];
    rgba[o + 1] = style.forestColor[1];
    rgba[o + 2] = style.forestColor[2];
    rgba[o + 3] = Math.round(mask[i] * 255 * style.forestAlpha);
  }
  return rgba;
}

/* ---------- Горизонтали (marching squares) ---------- */

export interface ContourSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  elevation: number;
  index: boolean;
}

/** Авто-интервал: ряд 1/2/5 × 10^k, 5–30 уровней. */
export function autoContourInterval(rangeM: number): number {
  if (rangeM <= 0) return 100;
  for (let k = -1; k <= 6; k += 1) {
    for (const m of [1, 2, 5]) {
      const interval = m * Math.pow(10, k);
      const levels = rangeM / interval;
      if (levels >= 5 && levels <= 30) return interval;
    }
  }
  return Math.pow(10, Math.ceil(Math.log10(rangeM / 10)));
}

/**
 * Горизонтали marching squares по финальной DEM. Сегменты не
 * сшиваются в длинные линии (упрощение итерации 22). Вода
 * горизонталями не заливается (ТЗ §9).
 */
export function extractContours(
  dem: Float32Array,
  waterMask: Uint8Array,
  width: number,
  height: number,
  intervalM: number,
  indexEvery: number,
): { segments: ContourSegment[]; levels: number[] } {
  const n = width * height;
  if (dem.length !== n || waterMask.length !== n) {
    throw new RenderError(`extractContours: ожидается ${n} ячеек`);
  }
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i += 1) {
    if (waterMask[i] === 1) continue;
    if (dem[i] < min) min = dem[i];
    if (dem[i] > max) max = dem[i];
  }
  if (!(min <= max)) return { segments: [], levels: [] };
  const first = Math.ceil(min / intervalM) * intervalM;
  const levels: number[] = [];
  for (let l = first; l <= max; l += intervalM) levels.push(l);
  const segments: ContourSegment[] = [];
  const at = (x: number, y: number): number => dem[y * width + x];
  const dry = (x: number, y: number): boolean => waterMask[y * width + x] === 0;
  for (let li = 0; li < levels.length; li += 1) {
    const level = levels[li];
    const isIndex = indexEvery > 0 && Math.round(level / intervalM) % indexEvery === 0;
    for (let y = 0; y + 1 < height; y += 1) {
      for (let x = 0; x + 1 < width; x += 1) {
        // Ячейки, касающиеся воды, пропускаем: горизонтали не
        // заливают воду.
        if (!dry(x, y) || !dry(x + 1, y) || !dry(x, y + 1) || !dry(x + 1, y + 1)) continue;
        const z = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)];
        let code = 0;
        for (let c = 0; c < 4; c += 1) if (z[c] >= level) code |= 1 << c;
        if (code === 0 || code === 15) continue;
        // Интерполированные точки на рёбрах (верх, право, низ, лево).
        const lerp = (a: number, b: number): number => (Math.abs(b - a) < 1e-12 ? 0.5 : (level - a) / (b - a));
        const top = { x: x + lerp(z[0], z[1]), y };
        const right = { x: x + 1, y: y + lerp(z[1], z[2]) };
        const bottom = { x: x + lerp(z[3], z[2]), y: y + 1 };
        const left = { x, y: y + lerp(z[0], z[3]) };
        const push = (p1: { x: number; y: number }, p2: { x: number; y: number }): void => {
          segments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, elevation: level, index: isIndex });
        };
        switch (code) {
          case 1: case 14: push(left, top); break;
          case 2: case 13: push(top, right); break;
          case 3: case 12: push(left, right); break;
          case 4: case 11: push(right, bottom); break;
          case 5: push(left, bottom); push(top, right); break;
          case 6: case 9: push(top, bottom); break;
          case 7: case 8: push(left, bottom); break;
          case 10: push(left, top); push(right, bottom); break;
          default: break;
        }
      }
    }
  }
  return { segments, levels };
}

/* ---------- Bitmap-шрифт 5×7 (цифры, минус, N, k, m; итерация 24 — буквы легенды; итерация 28 — заглавная кириллица и латиница-омографы для подписей поселений) ---------- */

const FONT: Record<string, string[]> = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  "-": ["00000", "00000", "00000", "01110", "00000", "00000", "00000"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  k: ["00000", "10010", "10100", "11000", "10100", "10010", "10001"],
  m: ["00000", "00000", "11010", "10101", "10101", "10101", "10101"],
  // Итерация 24: буквы растровой легенды (WATER, FOREST, RIVERS, CONTOURS).
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  // Итерация 28: заглавная кириллица (подписи поселений) и
  // латиница-омографы (K M H B X). Кириллические А В Е К М Н О Р С Т
  // У Х рисуются омографами.
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  K: ["10010", "10100", "11000", "11000", "10100", "10010", "10001"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Б: ["11111", "10000", "10000", "11110", "10001", "10001", "01110"],
  В: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  Г: ["11111", "10000", "10000", "10000", "10000", "10000", "10000"],
  Д: ["00110", "01010", "01010", "01010", "01010", "11111", "10001"],
  // Омографы: кириллические А Е С Т рисуются глифами A E C T.
  А: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  Е: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  С: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  Т: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  О: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  Ё: ["01010", "01110", "10001", "11111", "10000", "10001", "01110"],
  Ж: ["10101", "10101", "10101", "01110", "10101", "10101", "10101"],
  З: ["01110", "10001", "00001", "00110", "00001", "10001", "01110"],
  И: ["10001", "10001", "10011", "10101", "11001", "10001", "10001"],
  Й: ["01010", "10001", "10011", "10101", "11001", "10001", "10001"],
  К: ["10010", "10100", "11000", "11000", "10100", "10010", "10001"],
  Л: ["00110", "01010", "01010", "01010", "01010", "01010", "10001"],
  М: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  Н: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  П: ["11111", "10001", "10001", "10001", "10001", "10001", "10001"],
  // Кириллическая Р — без «ножки» латинской R.
  Р: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  У: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  Ф: ["00100", "01110", "10101", "10101", "10101", "01110", "00100"],
  Х: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Ц: ["10010", "10010", "10010", "10010", "10010", "11111", "00001"],
  Ч: ["10001", "10001", "10001", "01111", "00001", "00001", "00001"],
  Ш: ["10101", "10101", "10101", "10101", "10101", "10101", "11111"],
  Щ: ["10101", "10101", "10101", "10101", "10101", "11111", "00001"],
  Ъ: ["11000", "01000", "01000", "01110", "01001", "01001", "01110"],
  Ы: ["10001", "10001", "10001", "11101", "10101", "10101", "11101"],
  Ь: ["10000", "10000", "10000", "11110", "10001", "10001", "11110"],
  Э: ["01110", "10001", "00001", "01111", "00001", "10001", "01110"],
  Ю: ["10010", "10101", "10101", "11101", "10101", "10101", "10010"],
  Я: ["01111", "10001", "10001", "01111", "00101", "01001", "10001"],
};

/** Итерация 28: таблица глифов экспортирована для теста покрытия. */
export const RASTER_FONT: Readonly<Record<string, string[]>> = FONT;

/** Рисует текст встроенным шрифтом (детерминированно, без ОС). */
export function drawText(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
  text: string,
  color: [number, number, number],
  scale = 1,
): void {
  let cx = Math.round(x0);
  const cy0 = Math.round(y0);
  for (const ch of text) {
    const glyph = FONT[ch];
    if (glyph) {
      for (let gy = 0; gy < 7; gy += 1) {
        for (let gx = 0; gx < 5; gx += 1) {
          if (glyph[gy][gx] !== "1") continue;
          for (let sy = 0; sy < scale; sy += 1) {
            for (let sx = 0; sx < scale; sx += 1) {
              const px = cx + gx * scale + sx;
              const py = cy0 + gy * scale + sy;
              if (px < 0 || py < 0 || px >= width || py >= height) continue;
              const o = (py * width + px) * 4;
              rgba[o] = color[0];
              rgba[o + 1] = color[1];
              rgba[o + 2] = color[2];
              rgba[o + 3] = 255;
            }
          }
        }
      }
    }
    cx += 6 * scale;
  }
}

/** Подпись числа на карте (обёртка над drawText). */
export function drawLabel(rgba: Uint8ClampedArray, width: number, height: number, x: number, y: number, value: number, color: [number, number, number]): void {
  drawText(rgba, width, height, x, y, String(Math.round(value)), color, 1);
}

/* ---------- Масштабная линейка и стрелка ---------- */

/** «Красивое» значение км из ряда 1/2/5 × 10^k ≈ целевой. */
export function niceScaleBarKm(targetKm: number): number {
  let best = 1;
  let bestDiff = Infinity;
  for (let k = -1; k <= 6; k += 1) {
    for (const m of [1, 2, 5]) {
      const v = m * Math.pow(10, k);
      const d = Math.abs(v - targetKm);
      if (d < bestDiff) {
        bestDiff = d;
        best = v;
      }
    }
  }
  return best;
}

function drawRect(rgba: Uint8ClampedArray, width: number, height: number, x: number, y: number, w: number, h: number, color: [number, number, number]): void {
  for (let py = y; py < y + h; py += 1) {
    for (let px = x; px < x + w; px += 1) {
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const o = (py * width + px) * 4;
      rgba[o] = color[0];
      rgba[o + 1] = color[1];
      rgba[o + 2] = color[2];
      rgba[o + 3] = 255;
    }
  }
}

function drawScaleBar(rgba: Uint8ClampedArray, width: number, height: number, cellSizeKm: number, style: RenderStyle): void {
  const barKm = niceScaleBarKm((width * cellSizeKm) / 5);
  const barPx = Math.max(10, Math.round(barKm / cellSizeKm));
  const x0 = Math.round(width * 0.04);
  const y0 = height - Math.round(height * 0.05) - 10;
  const half = Math.floor(barPx / 2);
  drawRect(rgba, width, height, x0 - 1, y0 - 1, barPx + 2, 6, style.scaleBarColor);
  drawRect(rgba, width, height, x0, y0, half, 4, [255, 255, 255]);
  drawRect(rgba, width, height, x0 + half, y0, barPx - half, 4, style.scaleBarColor);
  drawText(rgba, width, height, x0, y0 - 10, "0", style.scaleBarColor);
  drawText(rgba, width, height, x0 + barPx - 6 * String(barKm).length, y0 - 10, `${barKm}km`, style.scaleBarColor);
}

function drawNorthArrow(rgba: Uint8ClampedArray, width: number, height: number, style: RenderStyle): void {
  const cx = width - Math.round(width * 0.05);
  const top = 12;
  const size = Math.max(8, Math.round(width * 0.015));
  for (let dy = 0; dy < size; dy += 1) {
    const half = Math.round((dy / size) * (size / 2));
    for (let dx = -half; dx <= half; dx += 1) {
      const px = cx + dx;
      const py = top + dy;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const o = (py * width + px) * 4;
      rgba[o] = style.scaleBarColor[0];
      rgba[o + 1] = style.scaleBarColor[1];
      rgba[o + 2] = style.scaleBarColor[2];
      rgba[o + 3] = 255;
    }
  }
  drawText(rgba, width, height, cx - 2, top + size + 2, "N", style.scaleBarColor);
}

function drawFrame(rgba: Uint8ClampedArray, width: number, height: number, style: RenderStyle): void {
  const wpx = style.frameWidthPx;
  drawRect(rgba, width, height, 0, 0, width, wpx, style.frameColor);
  drawRect(rgba, width, height, 0, height - wpx, width, wpx, style.frameColor);
  drawRect(rgba, width, height, 0, 0, wpx, height, style.frameColor);
  drawRect(rgba, width, height, width - wpx, 0, wpx, height, style.frameColor);
}

/**
 * Растровая легенда (итерация 24, ТЗ §20.7): плашка в правом нижнем
 * углу (линейка — слева внизу, не перекрываются). Детерминированная,
 * встроенным шрифтом — никакого AI-текста. Только те слои, что
 * реально нарисованы (лес/реки могут отсутствовать).
 */
export function drawLegend(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  style: RenderStyle,
  contourIntervalM: number,
  hasForest: boolean,
  hasRivers: boolean,
): void {
  const rows: { color: [number, number, number]; text: string }[] = [
    { color: style.waterDeep, text: "WATER" },
  ];
  if (hasForest) rows.push({ color: style.forestColor, text: "FOREST" });
  if (hasRivers) rows.push({ color: style.riverColor, text: "RIVERS" });
  rows.push({ color: style.contourColor, text: `CONTOURS ${Math.round(contourIntervalM)}m` });
  const square = 7;
  const rowH = 10;
  const pad = 4;
  const textW = Math.max(...rows.map((r) => r.text.length)) * 6;
  const panelW = pad * 3 + square + textW;
  const panelH = pad * 2 + rows.length * rowH - 2;
  const margin = style.frameWidthPx + 4;
  const x0 = width - panelW - margin;
  const y0 = height - panelH - margin;
  if (x0 < margin || y0 < margin) return; // крошечная карта — легенда не помещается
  // Плашка: фон + бордюр цвета рамки.
  drawRect(rgba, width, height, x0 - 1, y0 - 1, panelW + 2, panelH + 2, style.frameColor);
  drawRect(rgba, width, height, x0, y0, panelW, panelH, style.background);
  rows.forEach((row, idx) => {
    const ry = y0 + pad + idx * rowH;
    drawRect(rgba, width, height, x0 + pad, ry, square, square, row.color);
    drawText(rgba, width, height, x0 + pad * 2 + square, ry + 1, row.text, style.labelColor, 1);
  });
}

/* ---------- Компоновка (ТЗ §11, порядок слоёв) ---------- */

/**
 * Нейтральные символы поселений (итерация 25): закрашенный квадрат
 * со светлым бордюром; полусторона растёт с size 1..10.
 * Итерация 28: при p.name != null — подпись под символом по центру
 * (uppercase, шрифт 5×7, style.labelColor). Без collision avoidance
 * (как подписи высот — MVP). Возвращает число нарисованных подписей.
 */
export function drawSettlements(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  points: SettlementPoint[],
  style: RenderStyle = MODERN_TOPOGRAPHIC_STYLE,
): number {
  let labels = 0;
  for (const p of points) {
    const half = Math.max(1, Math.round(1 + (p.size / 10) * (style.settlementMaxRadiusPx - 1)));
    const cx = Math.round(p.x);
    const cy = Math.round(p.y);
    drawRect(rgba, width, height, cx - half - 1, cy - half - 1, half * 2 + 2, half * 2 + 2, style.settlementBorder);
    drawRect(rgba, width, height, cx - half, cy - half, half * 2, half * 2, style.settlementColor);
    if (p.name !== undefined && p.name !== null && p.name !== "") {
      const text = p.name.toUpperCase();
      const tx = cx - Math.floor((text.length * 6) / 2);
      drawText(rgba, width, height, tx, cy + half + 3, text, style.labelColor, 1);
      labels += 1;
    }
  }
  return labels;
}

export interface DeterministicOverlaysOptions {
  width: number;
  height: number;
  cellSizeKm: number;
  contours: { segments: ContourSegment[]; levels: number[] };
  /** Речная маска (null — рек нет). */
  riverMask: Uint8Array | null;
  /** Интервал горизонталей — для фильтра подписей index-уровней. */
  contourIntervalM: number;
  indexContourEvery: number;
  showScaleBar: boolean;
  showNorthArrow: boolean;
  /** Итерация 24: растровая легенда (ТЗ §20.7). */
  showLegend: boolean;
  /** В легенде показываются только реально нарисованные слои. */
  hasForest: boolean;
  /** Итерация 25: поселения (null — нет). */
  settlements: SettlementPoint[] | null;
  style: RenderStyle;
}

/**
 * Детерминированные верхние слои (ТЗ §15, п.4): горизонтали, подписи
 * высот, реки, рамка/линейка/стрелка. Вызывается и из renderBaseMap,
 * и из AI-композитинга (итерация 23) — после AI-текстуры картографика
 * наносится повторно поверх неё.
 */
export function drawDeterministicOverlays(
  base: Uint8ClampedArray,
  opts: DeterministicOverlaysOptions,
): { labelsTotal: number } {
  const { width, height, cellSizeKm, contours, riverMask, contourIntervalM, indexContourEvery, style } = opts;
  for (const seg of contours.segments) {
    const color = seg.index ? style.contourIndexColor : style.contourColor;
    const x0 = Math.round(seg.x1);
    const y0 = Math.round(seg.y1);
    const x1 = Math.round(seg.x2);
    const y1 = Math.round(seg.y2);
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let sIdx = 0; sIdx <= steps; sIdx += 1) {
      const px = Math.round(x0 + ((x1 - x0) * sIdx) / steps);
      const py = Math.round(y0 + ((y1 - y0) * sIdx) / steps);
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const o = (py * width + px) * 4;
      base[o] = color[0];
      base[o + 1] = color[1];
      base[o + 2] = color[2];
      base[o + 3] = 255;
      // Index — утолщённая (второй ряд пикселей).
      if (seg.index && py + 1 < height) {
        const o2 = ((py + 1) * width + px) * 4;
        base[o2] = color[0];
        base[o2 + 1] = color[1];
        base[o2 + 2] = color[2];
        base[o2 + 3] = 255;
      }
    }
  }
  // Подписи высот: до 3 на index-уровень (MVP без collision avoidance).
  let labelsTotal = 0;
  const labelLevels = contours.levels.filter(
    (l) => indexContourEvery > 0 && Math.round(l / contourIntervalM) % indexContourEvery === 0,
  );
  for (const level of labelLevels) {
    const cells: number[] = [];
    for (const seg of contours.segments) {
      if (seg.elevation === level) cells.push(Math.round(seg.x1), Math.round(seg.y1));
    }
    const take = Math.min(3, Math.floor(cells.length / 2));
    for (let t = 0; t < take; t += 1) {
      const ci = Math.floor(((t + 0.5) / take) * (cells.length / 2)) * 2;
      drawLabel(base, width, height, cells[ci], cells[ci + 1] - 8, level, style.labelColor);
      labelsTotal += 1;
    }
  }
  // Реки.
  if (riverMask) {
    overlay(base, width, height, riverMask, style.riverColor, 1);
  }
  // Поселения (итерация 25): после рек, перед оформлением.
  // Итерация 28: подписи названий считаются в labelsTotal.
  if (opts.settlements && opts.settlements.length > 0) {
    labelsTotal += drawSettlements(base, width, height, opts.settlements, style);
  }
  // Оформление: масштабная линейка, стрелка, рамка.
  if (opts.showScaleBar) drawScaleBar(base, width, height, cellSizeKm, style);
  if (opts.showNorthArrow) drawNorthArrow(base, width, height, style);
  drawFrame(base, width, height, style);
  // Легенда поверх рамки, но внутри полей (итерация 24).
  if (opts.showLegend) {
    drawLegend(base, width, height, style, contourIntervalM, opts.hasForest, riverMask !== null);
  }
  return { labelsTotal };
}

export interface RenderResult {
  baseRgba: Uint8ClampedArray;
  hillshadeRgba: Uint8ClampedArray;
  hypsometryLayer: Uint8ClampedArray;
  forestLayer: Uint8ClampedArray;
  waterLayer: Uint8ClampedArray;
  contoursGeoJson: string;
  /** Сырые горизонтали — нужны AI-композитингу (итерация 23). */
  contours: { segments: ContourSegment[]; levels: number[] };
  stats: {
    algoVersion: string;
    contourIntervalM: number;
    autoInterval: boolean;
    levelsTotal: number;
    segmentsTotal: number;
    labelsTotal: number;
    scaleBarKm: number;
    layers: { hillshade: boolean; hypsometry: boolean; forest: boolean; scaleBar: boolean; northArrow: boolean };
  };
}

/** Полный рендер базовой карты по результатам terrain+hydrology. */
export function renderBaseMap(
  spec: MapSpec,
  terrain: DemResult,
  hydrology: HydrologyResult | null,
  sketch: SketchGridMasks | undefined,
  settlements: SettlementPoint[] | null = null,
  style: RenderStyle = MODERN_TOPOGRAPHIC_STYLE,
  hints: HintGridMasks | null = null,
): RenderResult {
  const { width, height, cellSizeKm, waterMask } = terrain;
  const n = width * height;
  const sea = terrain.stats.seaLevelM;
  const maxElev = terrain.stats.maxElevationM;
  const dem = hydrology?.dem ?? terrain.dem;
  const st = spec.style;

  // 1. Фон.
  const base = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    base[o] = style.background[0];
    base[o + 1] = style.background[1];
    base[o + 2] = style.background[2];
    base[o + 3] = 255;
  }
  // 2. Гипсометрия.
  const hypo = hypsometryRgba(dem, waterMask, width, height, sea, maxElev, style);
  if (st.showHypsometry) base.set(hypo);
  // 3. Отмывка.
  const shade = hillshade(dem, width, height, cellSizeKm, style);
  const shadeLayer = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i += 1) {
    const v = Math.round(shade[i] * 255);
    const o = i * 4;
    shadeLayer[o] = v;
    shadeLayer[o + 1] = v;
    shadeLayer[o + 2] = v;
    shadeLayer[o + 3] = 255;
  }
  if (st.showHillshade) {
    const k = style.hillshadeIntensity;
    for (let i = 0; i < n; i += 1) {
      if (waterMask[i] === 1) continue;
      // Яркость: 0.55 (тень) … 1.0 (свет) от интенсивности стиля.
      const f = Math.min(1.25, Math.max(0.45, 0.55 + shade[i] * k));
      const o = i * 4;
      base[o] = Math.min(255, Math.round(base[o] * f));
      base[o + 1] = Math.min(255, Math.round(base[o + 1] * f));
      base[o + 2] = Math.min(255, Math.round(base[o + 2] * f));
    }
  }
  // 4. Сухие территории.
  const dry = coverMask("dry", terrain, sketch, spec.cover.dryShare, terrain.stats.seed, hints);
  overlay(base, width, height, dry, style.dryColor, style.dryAlpha);
  // 5. Лес.
  const forest = coverMask("forest", terrain, sketch, spec.cover.forestShare, terrain.stats.seed, hints);
  const forestLayer = forestRgba(forest, width, height, style);
  if (st.showForest) overlay(base, width, height, forest, style.forestColor, style.forestAlpha);
  // 6. Вода (поверх покрова).
  const waterLayer = waterRgba(waterMask, width, height, style);
  for (let i = 0; i < n; i += 1) {
    if (waterMask[i] === 1) {
      const o = i * 4;
      base[o] = waterLayer[o];
      base[o + 1] = waterLayer[o + 1];
      base[o + 2] = waterLayer[o + 2];
    }
  }
  // 7. Горизонтали.
  const intervalAuto = st.contourIntervalM === "auto";
  const interval = intervalAuto
    ? autoContourInterval(Math.max(1, maxElev - sea))
    : (st.contourIntervalM as number);
  const contours = extractContours(dem, waterMask, width, height, Math.max(1, interval), st.indexContourEvery);
  // 7–11. Детерминированные верхние слои (итерация 23: та же функция
  // повторно наносит их поверх AI-текстуры при композитинге).
  const scaleBarKm = niceScaleBarKm((width * cellSizeKm) / 5);
  let hasForest = st.showForest;
  if (hasForest) {
    hasForest = false;
    for (let i = 0; i < n; i += 1) {
      if (forest[i] > 0) {
        hasForest = true;
        break;
      }
    }
  }
  const { labelsTotal } = drawDeterministicOverlays(base, {
    width,
    height,
    cellSizeKm,
    contours,
    riverMask: hydrology ? hydrology.riverMask : null,
    contourIntervalM: Math.max(1, interval),
    indexContourEvery: st.indexContourEvery,
    showScaleBar: st.showScaleBar,
    showNorthArrow: st.showNorthArrow,
    showLegend: st.showLegend,
    hasForest,
    settlements,
    style,
  });

  const features = contours.segments.map((s, i) => ({
    type: "Feature",
    properties: { id: i + 1, elevation: s.elevation, index: s.index },
    geometry: {
      type: "LineString",
      coordinates: [
        [Number((s.x1 * cellSizeKm).toFixed(4)), Number((s.y1 * cellSizeKm).toFixed(4))],
        [Number((s.x2 * cellSizeKm).toFixed(4)), Number((s.y2 * cellSizeKm).toFixed(4))],
      ],
    },
  }));

  return {
    baseRgba: base,
    hillshadeRgba: shadeLayer,
    hypsometryLayer: hypo,
    forestLayer,
    waterLayer,
    contoursGeoJson: JSON.stringify({ type: "FeatureCollection", features }, null, 2),
    contours,
    stats: {
      algoVersion: RENDER_ALGO_VERSION,
      contourIntervalM: Math.max(1, interval),
      autoInterval: intervalAuto,
      levelsTotal: contours.levels.length,
      segmentsTotal: contours.segments.length,
      labelsTotal,
      scaleBarKm,
      layers: {
        hillshade: st.showHillshade,
        hypsometry: st.showHypsometry,
        forest: st.showForest,
        scaleBar: st.showScaleBar,
        northArrow: st.showNorthArrow,
      },
    },
  };
}
