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
 *
 * Итерация 19 (priority="mask", sketch.ts): необязательные маски схемы
 * на сетке DEM — вода/суша схемы принудительны (исключены из
 * квантильного пула), горная маска масштабирует амплитуду:
 * amp_final = clamp01(baseAmp × (0.2 + 0.8 × mountainMask)) — схема
 * направляет, поле горности сохраняет вариативность. Лес/сухость на
 * рельеф не влияют (покров — итерация 22), проходят в stats.
 */

import { fbm2, ridgedFbm2 } from "../generation/noise";
import { hashSeed } from "../generation/rng";
import type { MapSpec } from "./types";
import type { SketchGridMasks } from "./sketch";
import type { CoastlineProfile } from "./structure";
import type { HintGridMasks } from "./sketchLabels";

export const TERRAIN_ALGO_VERSION = "20.1";
/** Допуск финальной нормализации максимума суши (0.5%). */
export const ELEVATION_TOLERANCE = 0.005;
/**
 * Итерация 27: максимальное смещение поля детализации — доля от
 * диапазона высот суши (эвристика ~2%): реальные данные калибруют
 * амплитуду и масштаб мелкой фактуры у берега, не географию. Доля
 * мала, чтобы не перекраивать состав суши/воды, заданный спекой.
 */
export const STRUCTURE_MAX_DISPLACEMENT_SHARE = 0.02;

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
  /** Итерация 19: применённые маски схемы (null — схема не использовалась). */
  sketch: {
    waterShare: number;
    mountainShare: number;
    forestShare: number;
    dryShare: number;
    uncertainShare: number;
  } | null;
  /** Итерация 30: применённые ориентиры генерации (null — не было). */
  hints: { label: string; effect: string; cells: number }[] | null;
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

/** Размер внутренней сетки DEM по спецификации (без генерации). */
export function demGridSize(spec: MapSpec): { width: number; height: number } {
  const gridMax = spec.output.internalGridMax;
  const ratio = spec.territory.widthKm / spec.territory.heightKm;
  const width = ratio >= 1 ? gridMax : Math.max(16, Math.round(gridMax * ratio));
  const height = ratio >= 1 ? Math.max(16, Math.round(gridMax / ratio)) : gridMax;
  return { width, height };
}

/**
 * Генерирует DEM по спецификации. Полностью водная карта допускается
 * только при water.allowAllWater (отсечено валидацией при ratio=1).
 * sketch (итерация 19) — маски схемы на сетке DEM; priority="mask".
 * structure (итерация 27) — профиль изрезанности береговых линий из
 * structure-паков: добавляет мелкое детальное поле к raw ДО порога
 * воды. structure = null → побайтово поведение итераций 20–26.
 */
export function generateDem(
  spec: MapSpec,
  seed: string,
  sketch?: SketchGridMasks,
  structure: CoastlineProfile | null = null,
  hints: HintGridMasks | null = null,
): DemResult {
  const { width, height } = demGridSize(spec);
  const cellSizeKm = spec.territory.widthKm / width;

  if (sketch && (sketch.width !== width || sketch.height !== height)) {
    throw new DemError(
      `Маски схемы ${sketch.width}×${sketch.height} не совпадают с сеткой DEM ${width}×${height}`,
    );
  }
  if (hints && (hints.width !== width || hints.height !== height)) {
    throw new DemError(
      `Маски ориентиров ${hints.width}×${hints.height} не совпадают с сеткой DEM ${width}×${height}`,
    );
  }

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
  // Итерация 27: детальное поле от structure-профиля — частота от
  // доминантного масштаба изрезанности (в ячейках), амплитуда — доля
  // диапазона высот, масштабированная jaggedness. Добавляется к raw
  // ДО порога, поэтому влияет на форму береговой линии; принудительные
  // маски схемы от порога не зависят и приоритет сохраняют.
  const structureDetail = structure
    ? {
        freq: 1 / Math.max(2, structure.dominantScaleKm / cellSizeKm),
        amp: STRUCTURE_MAX_DISPLACEMENT_SHARE * landRange * structure.jaggedness,
      }
    : null;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // Domain warping: смещённые координаты для всех полей.
      const wx = x + (fbm2(x * warpFreq, y * warpFreq, s + 101, 3) - 0.5) * 2 * warpAmp;
      const wy = y + (fbm2(x * warpFreq, y * warpFreq, s + 202, 3) - 0.5) * 2 * warpAmp;
      const i = y * width + x;
      // Горное поле (низкочастотное) — непрерывная амплитуда.
      const m = fbm2(wx * mountainFreq * 0.35, wy * mountainFreq * 0.35, s + 303, 3);
      mountainField[i] = m;
      let amp =
        mountainRatio <= 0
          ? 0
          : clamp01((m - (1 - mountainRatio)) / Math.max(mountainRatio, 1e-6));
      // Итерация 19: горная маска схемы масштабирует амплитуду
      // (схема направляет, поле горности сохраняет вариативность).
      if (sketch && amp > 0) {
        amp = clamp01(amp * (0.2 + 0.8 * sketch.mountainMask[i]));
      }
      // Итерация 30: ориентиры масштабируют амплитуду рельефа области
      // (болото 0.3 / горы 1.5 и т.п.; пересечения перемножены заранее).
      if (hints && amp > 0) {
        amp = clamp01(amp * hints.amplitudeScale[i]);
      }
      const plain = fbm2(wx * plainFreq, wy * plainFreq, s + 404, octaves);
      const ridged =
        amp > 0
          ? ridgedFbm2(wx * mountainFreq, wy * mountainFreq, s + 505, octaves)
          : 0;
      raw[i] = plain * spec.relief.plainAmplitudeM + amp * reliefScale * spec.relief.strength * ridged * landRange;
      if (structureDetail) {
        // Несмещённые координаты: детальное поле не варпим, чтобы его
        // масштаб точно соответствовал измеренному по реальным линиям.
        raw[i] += (fbm2(x * structureDetail.freq, y * structureDetail.freq, s + 707, 3) - 0.5) * 2 * structureDetail.amp;
      }
    }
  }

  // Порог воды — квантиль поля (с поправкой на влажность биомов).
  // Итерация 19: принудительные вода/суша схемы исключены из пула;
  // пустой пул — порог не нужен (вода только принудительная).
  // Итерация 30: сдвиг сырой высоты к воде от ориентиров (>0 — сырее);
  // без ориентиров eff — тот же массив (поведение побайтово прежнее).
  // Фикс F8: пул — Float32Array (без JS Array в куче на больших сетках).
  const eff = hints ? Float32Array.from(raw) : raw;
  if (hints) {
    for (let i = 0; i < n; i += 1) {
      const bias = hints.waterBias[i];
      if (bias !== 0) eff[i] = raw[i] - bias * landRange;
    }
  }
  const waterShareTarget = clamp01(spec.water.landWaterRatio + moistureShift * 0.2);
  let threshold: number;
  if (sketch) {
    const poolBuf = new Float32Array(n);
    let poolLen = 0;
    for (let i = 0; i < n; i += 1) {
      if (sketch.waterMask[i] === 0 && sketch.landMask[i] === 0) {
        poolBuf[poolLen] = eff[i];
        poolLen += 1;
      }
    }
    const pool = poolBuf.subarray(0, poolLen);
    pool.sort();
    threshold = poolLen > 0 ? quantile(pool, waterShareTarget) : -Infinity;
  } else {
    const sorted = new Float32Array(eff).sort();
    threshold = quantile(sorted, waterShareTarget);
  }

  const dem = new Float32Array(n);
  const waterMask = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    const forcedWater = sketch !== undefined && sketch.waterMask[i] === 1;
    const forcedLand = sketch !== undefined && sketch.landMask[i] === 1;
    if (forcedWater || (!forcedLand && eff[i] <= threshold)) {
      waterMask[i] = 1;
      dem[i] = sea;
    } else {
      // Принудительная суша не опускается ниже уровня моря; при пустом
      // пуле (threshold = -Infinity) высоты считаются от нуля поля.
      const base = threshold === -Infinity ? 0 : threshold;
      dem[i] = sea + Math.max(0, eff[i] - base);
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
  // Фикс F8: значения суши — Float32Array (без JS Array на больших сетках).
  const landBuf = new Float32Array(n);
  let landCount = 0;
  for (let i = 0; i < n; i += 1) {
    if (!waterMask[i]) {
      landBuf[landCount] = dem[i];
      landCount += 1;
    }
  }
  const landValues = landBuf.subarray(0, landCount);
  landValues.sort();
  const p = (q: number): number | null =>
    landCount === 0 ? null : landValues[Math.min(landCount - 1, Math.floor(q * (landCount - 1)))];
  const landMaxFinal = landCount > 0 ? landValues[landCount - 1] : null;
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
    waterShare: n > 0 ? (n - landCount) / n : 0,
    landMin: p(0),
    landMax: landMaxFinal,
    landP50: p(0.5),
    landP95: p(0.95),
    seaLevelM: sea,
    maxElevationM: maxElev,
    elevationError,
    biomesAppliedGlobally: spec.biomes.length > 0,
    sketch: sketch
      ? {
          waterShare: sketch.shares.water,
          mountainShare: sketch.shares.mountain,
          forestShare: sketch.shares.forest,
          dryShare: sketch.shares.dry,
          uncertainShare: sketch.uncertainShare,
        }
      : null,
    hints: hints ? hints.appliedHints : null,
  };
  return { dem, waterMask, width, height, cellSizeKm, stats };
}
