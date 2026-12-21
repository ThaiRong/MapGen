/**
 * Прегенерация (итерация 20): генератор карты высот (DEM).
 *
 * Детерминированно: один seed + одна MapSpec = побайтово тот же DEM
 * (локальные смещения от hashSeed, никаких Math.random/Date.now).
 * Чистая функция: без DOM, canvas и состояния приложения.
 *
 * Алгоритм (ТЗ §8):
 * 1. Внутренняя сетка — большая сторона output.internalGridMax,
 *    вторая пропорциональна территории; независима от px экспорта.
 * 2. Равнины: fBm (src/core/generation/noise.ts), амплитуда —
 *    relief.plainAmplitudeM.
 * 3. Горы: ridged fBm, амплитуда от (maxElevationM − seaLevelM) ×
 *    relief.strength; горное поле — низкочастотный fBm, сглаженный
 *    и применённый как НЕПРЕРЫВНАЯ амплитуда (не переключатель):
 *    a = clamp((m − (1 − ratio)) / ratio), т.е. mountainsHillsRatio
 *    задаёт долю территории с выраженными горами.
 * 4. Крупномасштабный domain warping — смещение координат
 *    низкочастотным шумом против изотропных «одинаковых холмов».
 * 5. Биомы (УПРОЩЕНИЕ итерации 20): пространственных масок биомов
 *    ещё нет (итерация 19), поэтому взвешенное среднее params
 *    применяется как глобальные модификаторы: reliefStrength
 *    масштабирует горную амплитуду, moisture смещает порог воды.
 * 6. Вода: порог = квантиль поля (landWaterRatio, с поправкой на
 *    moisture биомов), вода = seaLevelM; квантиль — сортировка,
 *    детерминированно.
 * 7. Сглаживание экстремумов 3×3 по суше (1 проход, крупные формы
 *    сохраняются).
 * 8. Финальная нормализация: максимум суши = maxElevationM в пределах
 *    ELEVATION_TOLERANCE; вода не трогается.
 */

import { fbm2, ridgedFbm2 } from "../generation/noise";
import { hashSeed } from "../generation/rng";
import type { MapSpec } from "./types";

export const TERRAIN_ALGO_VERSION = "20.1";
/** Допуск финальной нормализации максимума суши (0.5%). */
export const ELEVATION_TOLERANCE = 0.005;

export interface DemStats {
  algoVersion: string;
  seed: string;
  width: number;
  height: number;
  cellSizeKm: number;
  waterShare: number;
  /** null — суши нет (полностью водная карта). */
  landMin: number | null;
  landMax: number | null;
  landP50: number | null;
  landP95: number | null;
  seaLevelM: number;
  maxElevationM: number;
  /** Фактическое отклонение нормализованного максимума от заданного. */
  elevationError: number | null;
  /** Упрощение итерации 20: биомы применены глобально (без масок). */
  biomesAppliedGlobally: boolean;
}

export interface DemResult {
  dem: Float32Array;
  /** 1 = вода, 0 = суша. */
  waterMask: Uint8Array;
  width: number;
  height: number;
  cellSizeKm: number;
  stats: DemStats;
}

export class DemError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DemError";
  }
}

/** Проверка отсутствия NaN/Inf (ТЗ §18 — проверки каждого этапа). */
export function assertDemFinite(dem: Float32Array): void {
  for (let i = 0; i < dem.length; i += 1) {
    if (!Number.isFinite(dem[i])) throw new DemError(`DEM содержит нечисловое значение по индексу ${i}`);
  }
}

/** Квантиль детерминированной сортировкой (q ∈ [0, 1]). */
function quantile(sorted: Float32Array, q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))));
  return sorted[idx];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Взвешенные модификаторы биомов (упрощение итерации 20). */
function biomeModifiers(spec: MapSpec): { reliefScale: number; moistureShift: number } {
  if (spec.biomes.length === 0) return { reliefScale: 1, moistureShift: 0 };
  let w = 0;
  let relief = 0;
  let moisture = 0;
  for (const b of spec.biomes) {
    w += b.weight;
    relief += b.weight * b.params.reliefStrength;
    moisture += b.weight * b.params.moisture;
  }
  if (w <= 0) return { reliefScale: 1, moistureShift: 0 };
  // Среднее по биомам относительно «нейтрали» 0.5.
  return { reliefScale: 2 * (relief / w), moistureShift: moisture / w - 0.5 };
}

/**
 * Генерирует DEM по спецификации. Полностью водная карта допускается
 * только при water.allowAllWater (отсечено валидацией при ratio=1).
 */
export function generateDem(spec: MapSpec, seed: string): DemResult {
  const gridMax = spec.output.internalGridMax;
  const ratio = spec.territory.widthKm / spec.territory.heightKm;
  const width = ratio >= 1 ? gridMax : Math.max(16, Math.round(gridMax * ratio));
  const height = ratio >= 1 ? Math.max(16, Math.round(gridMax / ratio)) : gridMax;
  const cellSizeKm = spec.territory.widthKm / width;

  const s = hashSeed(seed);
  const { reliefScale, moistureShift } = biomeModifiers(spec);
  const sea = spec.elevation.seaLevelM;
  const maxElev = spec.elevation.maxElevationM;
  const landRange = Math.max(1, maxElev - sea);
  const mountainRatio = spec.relief.mountainsHillsRatio;
  // Частоты: характерный масштаб гор — в ячейках.
  const mountainCells = Math.max(2, spec.relief.mountainScaleKm / cellSizeKm);
  const mountainFreq = 1 / mountainCells;
  const plainFreq = 1 / Math.max(8, mountainCells * 2);
  const warpFreq = 1 / Math.max(16, Math.min(width, height) / 3);
  const warpAmp = Math.min(width, height) * 0.12;
  const octaves = 4 + Math.round(spec.relief.roughness * 3);

  const n = width * height;
  const raw = new Float32Array(n);
  const mountainField = new Float32Array(n);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // Domain warping: смещённые координаты для всех полей.
      const wx = x + (fbm2(x * warpFreq, y * warpFreq, s + 101, 3) - 0.5) * 2 * warpAmp;
      const wy = y + (fbm2(x * warpFreq, y * warpFreq, s + 202, 3) - 0.5) * 2 * warpAmp;
      const i = y * width + x;
      // Горное поле (низкочастотное) — непрерывная амплитуда.
      const m = fbm2(wx * mountainFreq * 0.35, wy * mountainFreq * 0.35, s + 303, 3);
      mountainField[i] = m;
      const amp =
        mountainRatio <= 0
          ? 0
          : clamp01((m - (1 - mountainRatio)) / Math.max(mountainRatio, 1e-6));
      const plain = fbm2(wx * plainFreq, wy * plainFreq, s + 404, octaves);
      const ridged =
        amp > 0
          ? ridgedFbm2(wx * mountainFreq, wy * mountainFreq, s + 505, octaves)
          : 0;
      raw[i] = plain * spec.relief.plainAmplitudeM + amp * reliefScale * spec.relief.strength * ridged * landRange;
    }
  }

  // Порог воды — квантиль поля (с поправкой на влажность биомов).
  const sorted = new Float32Array(raw).sort();
  const waterShareTarget = clamp01(spec.water.landWaterRatio + moistureShift * 0.2);
  const threshold = quantile(sorted, waterShareTarget);

  const dem = new Float32Array(n);
  const waterMask = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    if (raw[i] <= threshold) {
      waterMask[i] = 1;
      dem[i] = sea;
    } else {
      dem[i] = raw[i] - threshold + sea;
    }
  }

  // Сглаживание экстремумов 3×3 по суше (1 проход).
  const smoothed = new Float32Array(dem);
  for (let y = 1; y + 1 < height; y += 1) {
    for (let x = 1; x + 1 < width; x += 1) {
      const i = y * width + x;
      if (waterMask[i]) continue;
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const j = (y + dy) * width + (x + dx);
          if (waterMask[j]) continue;
          sum += dem[j];
          count += 1;
        }
      }
      if (count > 0) smoothed[i] = sum / count;
    }
  }
  dem.set(smoothed);

  // Финальная нормализация: максимум суши → maxElevationM.
  let rawLandMax = -Infinity;
  let hasLand = false;
  for (let i = 0; i < n; i += 1) {
    if (waterMask[i]) continue;
    hasLand = true;
    if (dem[i] > rawLandMax) rawLandMax = dem[i];
  }
  if (hasLand && rawLandMax > sea) {
    const scale = (maxElev - sea) / (rawLandMax - sea);
    for (let i = 0; i < n; i += 1) {
      if (!waterMask[i]) dem[i] = sea + (dem[i] - sea) * scale;
    }
  }
  // Вся суша на уровне моря: нормализовать нечего, честный максимум.

  assertDemFinite(dem);

  // Статистика собирается по финальному DEM (после нормализации).
  const landValues: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (!waterMask[i]) landValues.push(dem[i]);
  }
  landValues.sort((a, b) => a - b);
  const p = (q: number): number | null =>
    landValues.length === 0 ? null : landValues[Math.min(landValues.length - 1, Math.floor(q * (landValues.length - 1)))];
  const landMaxFinal = landValues.length > 0 ? landValues[landValues.length - 1] : null;
  const elevationError =
    landMaxFinal !== null && hasLand && rawLandMax > sea
      ? Math.abs(landMaxFinal - maxElev) / Math.max(1, maxElev - sea)
      : null;

  const stats: DemStats = {
    algoVersion: TERRAIN_ALGO_VERSION,
    seed,
    width,
    height,
    cellSizeKm,
    waterShare: n > 0 ? (n - landValues.length) / n : 0,
    landMin: p(0),
    landMax: landMaxFinal,
    landP50: p(0.5),
    landP95: p(0.95),
    seaLevelM: sea,
    maxElevationM: maxElev,
    elevationError,
    biomesAppliedGlobally: spec.biomes.length > 0,
  };
  return { dem, waterMask, width, height, cellSizeKm, stats };
}
