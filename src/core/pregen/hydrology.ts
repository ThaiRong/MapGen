/**
 * Прегенерация (итерация 21): гидрография (ТЗ §9).
 *
 * Реки строятся ИЗ СТОКА, а не рисуются декоративными линиями:
 * priority-flood заполнения численных депрессий → направление стока
 * D8 → flow accumulation в км² → реки по порогу площади стока →
 * raster + упрощённые линии. Опционально — прорезание русел
 * (carve_channels) с контролируемой нормализацией.
 *
 * Чистые функции, без DOM/canvas и случайности: тот же DEM и те же
 * параметры дают ту же речную сеть (детерминированные tie-break'и
 * по индексу ячейки).
 *
 * УПРОЩЕНИЕ итерации 21 (задокументировано): плато без понижения
 * (все соседи ≥ ячейки) не имеет стока — ячейка становится sink.
 * Это гарантирует отсутствие циклов по построению; число sink-ячеек
 * честно показывается в диагностике. Полноценная маршрутизация
 * плато (Garbrecht–Martz) — возможное развитие позже.
 */

import type { DemResult } from "./terrain";
import type { WaterSettings } from "./types";

export const HYDROLOGY_ALGO_VERSION = "21.1";

/**
 * Порог площади стока: доля площади территории при riverDensity=0.
 * thresholdKm2 = areaKm2 × RIVER_THRESHOLD_BASE × (1 − density)² + cellArea.
 */
export const RIVER_THRESHOLD_BASE = 0.02;

/** Глубина прорезания русел: доля диапазона высот (ТЗ §9, п.7). */
export const CARVE_DEPTH_RATIO = 0.02;

export interface HydrologyStats {
  algoVersion: string;
  /** Ячеек заполнено priority-flood. */
  filledCells: number;
  /** Sink-ячейки (плато без стока) — упрощение итерации 21. */
  sinksTotal: number;
  riverCells: number;
  riversTotal: number;
  totalLengthKm: number;
  thresholdKm2: number;
  /** Ожидается 0 по построению; диагностика честно считает. */
  cyclesDetected: number;
  /** Ожидается 0 по построению (сток только вниз). */
  uphillFlowDetected: number;
  /** Бессточные окончания рек (sink, не вода/край) — ТЗ §9, п.5. */
  endorheicEnds: number;
  carved: boolean;
}

export interface HydrologyResult {
  /** DEM после carve (или копия исходного, если carve выключен). */
  dem: Float32Array;
  /** DEM после priority-flood (для стока; не меняет экспортируемый DEM). */
  filledDem: Float32Array;
  /** 1 = ячейка реки. */
  riverMask: Uint8Array;
  /** Упрощённые линии рек в координатах сетки (центры ячеек). */
  polylines: { x: number; y: number }[][];
  stats: HydrologyStats;
}

export class HydrologyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HydrologyError";
  }
}

/** 8 соседей: смещения и расстояния (диагональ — √2). */
const NB: { dx: number; dy: number; dist: number }[] = [
  { dx: 1, dy: 0, dist: 1 },
  { dx: 1, dy: 1, dist: Math.SQRT2 },
  { dx: 0, dy: 1, dist: 1 },
  { dx: -1, dy: 1, dist: Math.SQRT2 },
  { dx: -1, dy: 0, dist: 1 },
  { dx: -1, dy: -1, dist: Math.SQRT2 },
  { dx: 0, dy: -1, dist: 1 },
  { dx: 1, dy: -1, dist: Math.SQRT2 },
];

/** Минимальная бинарная куча по высоте (tie-break — индекс). */
class MinHeap {
  private elev: number[] = [];
  private idx: number[] = [];

  get size(): number {
    return this.idx.length;
  }

  push(e: number, i: number): void {
    this.elev.push(e);
    this.idx.push(i);
    let c = this.idx.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (this.less(c, p)) {
        this.swap(c, p);
        c = p;
      } else break;
    }
  }

  pop(): { elev: number; idx: number } {
    const top = { elev: this.elev[0], idx: this.idx[0] };
    const last = this.idx.length - 1;
    this.swap(0, last);
    this.elev.pop();
    this.idx.pop();
    let p = 0;
    for (;;) {
      const l = p * 2 + 1;
      const r = l + 1;
      let m = p;
      if (l < this.idx.length && this.less(l, m)) m = l;
      if (r < this.idx.length && this.less(r, m)) m = r;
      if (m === p) break;
      this.swap(p, m);
      p = m;
    }
    return top;
  }

  private less(a: number, b: number): boolean {
    if (this.elev[a] !== this.elev[b]) return this.elev[a] < this.elev[b];
    return this.idx[a] < this.idx[b];
  }

  private swap(a: number, b: number): void {
    [this.elev[a], this.elev[b]] = [this.elev[b], this.elev[a]];
    [this.idx[a], this.idx[b]] = [this.idx[b], this.idx[a]];
  }
}

/**
 * Priority-flood: заполнение численных депрессий. Seeds — ячейки воды
 * и границы области; каждая сухопутная ячейка поднимается до уровня
 * разливки: filled[n] = max(dem[n], filled[parent]).
 */
export function priorityFillDepressions(
  dem: Float32Array,
  waterMask: Uint8Array,
  width: number,
  height: number,
): { filled: Float32Array; filledCells: number } {
  const n = width * height;
  if (dem.length !== n || waterMask.length !== n) {
    throw new HydrologyError(`priorityFillDepressions: ожидается ${n} ячеек`);
  }
  const filled = new Float32Array(dem);
  const done = new Uint8Array(n);
  const heap = new MinHeap();
  // Seeds: вода и границы.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (waterMask[i] === 1 || x === 0 || y === 0 || x + 1 === width || y + 1 === height) {
        done[i] = 1;
        heap.push(dem[i], i);
      }
    }
  }
  let filledCells = 0;
  while (heap.size > 0) {
    const { idx } = heap.pop();
    const cx = idx % width;
    const cy = (idx - cx) / width;
    for (const nb of NB) {
      const nx = cx + nb.dx;
      const ny = cy + nb.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const j = ny * width + nx;
      if (done[j] === 1) continue;
      done[j] = 1;
      if (dem[j] < filled[idx]) {
        filled[j] = filled[idx];
        filledCells += 1;
      }
      heap.push(filled[j], j);
    }
  }
  return { filled, filledCells };
}

/** Направление стока: индекс downstream-ячейки или −1 (sink/вода). */
export function flowDirectionsD8(filled: Float32Array, width: number, height: number): Int32Array {
  const n = width * height;
  if (filled.length !== n) throw new HydrologyError(`flowDirectionsD8: ожидается ${n} ячеек`);
  const dirs = new Int32Array(n).fill(-1);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      let best = -1;
      let bestSlope = 0;
      for (const nb of NB) {
        const nx = x + nb.dx;
        const ny = y + nb.dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        // Сток только на СТРОГО более низкую ячейку: циклы невозможны
        // по построению; плато без понижения — sink (упрощение ит.21).
        const slope = (filled[i] - filled[j]) / nb.dist;
        if (slope > bestSlope + 1e-12) {
          bestSlope = slope;
          best = j;
        }
      }
      dirs[i] = best;
    }
  }
  return dirs;
}

/** Накопление площади стока (км²) в порядке убывания высоты. */
export function flowAccumulation(
  dirs: Int32Array,
  filled: Float32Array,
  width: number,
  height: number,
  cellSizeKm: number,
): Float64Array {
  const n = width * height;
  if (dirs.length !== n || filled.length !== n) {
    throw new HydrologyError(`flowAccumulation: ожидается ${n} ячеек`);
  }
  const cellArea = cellSizeKm * cellSizeKm;
  const accum = new Float64Array(n).fill(cellArea);
  // Порядок: убывание высоты, tie-break по индексу (детерминизм).
  const order = Array.from({ length: n }, (_, i) => i);
  order.sort((a, b) => (filled[b] !== filled[a] ? filled[b] - filled[a] : a - b));
  for (const i of order) {
    const j = dirs[i];
    if (j >= 0) accum[j] += accum[i];
  }
  return accum;
}

/** Детерминированный порог площади стока от riverDensity (ТЗ §9, п.4). */
export function riverThresholdKm2(water: WaterSettings, territoryAreaKm2: number, cellSizeKm: number): number {
  const density = Math.min(1, Math.max(0, water.riverDensity));
  // density = 0 — честно «без рек»: порог недостижим.
  if (density <= 0) return Number.POSITIVE_INFINITY;
  return territoryAreaKm2 * RIVER_THRESHOLD_BASE * (1 - density) * (1 - density) + cellSizeKm * cellSizeKm;
}

/**
 * Выделение рек: ячейки с accum ≥ threshold (суша, не вода);
 * истоки — речные ячейки без речного притока; трасса вниз до воды/
 * края/sink; упрощение — точки на изломах направления (допуск:
 * первая/последняя ячейка и каждая смена направления).
 */
export function extractRivers(
  accum: Float64Array,
  dirs: Int32Array,
  waterMask: Uint8Array,
  width: number,
  height: number,
  thresholdKm2: number,
  cellSizeKm: number,
): {
  riverMask: Uint8Array;
  polylines: { x: number; y: number }[][];
  riversTotal: number;
  totalLengthKm: number;
  riverCells: number;
  endorheicEnds: number;
  cyclesDetected: number;
} {
  const n = width * height;
  const riverMask = new Uint8Array(n);
  let riverCells = 0;
  for (let i = 0; i < n; i += 1) {
    if (waterMask[i] === 0 && accum[i] >= thresholdKm2) {
      riverMask[i] = 1;
      riverCells += 1;
    }
  }
  // Притоки (upstream) среди речных ячеек.
  const hasRiverUpstream = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    const j = dirs[i];
    if (j >= 0 && riverMask[i] === 1 && riverMask[j] === 1) hasRiverUpstream[j] = 1;
  }
  const claimed = new Uint8Array(n);
  const polylines: { x: number; y: number }[][] = [];
  let totalLengthKm = 0;
  let endorheicEnds = 0;
  for (let s = 0; s < n; s += 1) {
    if (riverMask[s] === 0 || hasRiverUpstream[s] === 1 || claimed[s] === 1) continue;
    // Трасса от истока вниз.
    const line: { x: number; y: number }[] = [];
    let cur = s;
    let prevDir = -2;
    let cycles = 0;
    for (;;) {
      claimed[cur] = 1;
      const cx = cur % width;
      const cy = (cur - cx) / width;
      const next = dirs[cur];
      const dirCode = next >= 0 ? dirIndex(cur, next, width) : -1;
      if (line.length === 0 || dirCode !== prevDir) {
        line.push({ x: cx, y: cy });
        prevDir = dirCode;
      } else {
        line[line.length - 1] = { x: cx, y: cy };
      }
      if (next < 0) {
        // Окончание: sink (бессточное) или край.
        endorheicEnds += 1;
        break;
      }
      if (waterMask[next] === 1) {
        line.push({ x: next % width, y: Math.floor(next / width) });
        break;
      }
      if (claimed[next] === 1 || riverMask[next] === 0) {
        if (riverMask[next] === 0) {
          // Вышли из речной сети (редкий случай у границы порога).
          endorheicEnds += 1;
        }
        line.push({ x: next % width, y: Math.floor(next / width) });
        break;
      }
      cycles += 1;
      if (cycles > n) break; // страховка; диагностика ниже считает точно
      cur = next;
    }
    if (line.length >= 2) {
      polylines.push(line);
      for (let k = 0; k + 1 < line.length; k += 1) {
        const dx = line[k + 1].x - line[k].x;
        const dy = line[k + 1].y - line[k].y;
        totalLengthKm += Math.sqrt(dx * dx + dy * dy) * cellSizeKm;
      }
    }
  }
  // Точная диагностика циклов: обход с маркировкой.
  let cyclesDetected = 0;
  const mark = new Uint8Array(n); // 0=не посещена, 1=в пути, 2=готово
  for (let s = 0; s < n; s += 1) {
    if (riverMask[s] === 0 || mark[s] !== 0) continue;
    const path: number[] = [];
    let cur = s;
    while (cur >= 0 && riverMask[cur] === 1 && mark[cur] === 0) {
      mark[cur] = 1;
      path.push(cur);
      cur = dirs[cur];
    }
    if (cur >= 0 && riverMask[cur] === 1 && mark[cur] === 1) cyclesDetected += 1;
    for (const p of path) mark[p] = 2;
  }
  return { riverMask, polylines, riversTotal: polylines.length, totalLengthKm, riverCells, endorheicEnds, cyclesDetected };
}

/** Код направления 0..7 от ячейки к соседу (для упрощения линий). */
function dirIndex(from: number, to: number, width: number): number {
  const fx = from % width;
  const fy = (from - fx) / width;
  const tx = to % width;
  const ty = (to - tx) / width;
  const dx = tx - fx;
  const dy = ty - fy;
  for (let k = 0; k < NB.length; k += 1) {
    if (NB[k].dx === dx && NB[k].dy === dy) return k;
  }
  return -1;
}

/** Прорезание русел (ТЗ §9, п.7). Вода не трогается. */
export function carveChannels(
  dem: Float32Array,
  waterMask: Uint8Array,
  riverMask: Uint8Array,
  width: number,
  height: number,
  seaLevelM: number,
  maxElevationM: number,
): { dem: Float32Array; renormalized: boolean } {
  const n = width * height;
  if (dem.length !== n || waterMask.length !== n || riverMask.length !== n) {
    throw new HydrologyError(`carveChannels: ожидается ${n} ячеек`);
  }
  const depth = Math.max(1, (maxElevationM - seaLevelM) * CARVE_DEPTH_RATIO);
  const out = new Float32Array(dem);
  let maxBefore = -Infinity;
  for (let i = 0; i < n; i += 1) {
    if (waterMask[i] === 0 && dem[i] > maxBefore) maxBefore = dem[i];
  }
  for (let i = 0; i < n; i += 1) {
    if (riverMask[i] === 1 && waterMask[i] === 0) {
      // Не глубже, чем до (sea + 1 м): вода не создаётся карвингом.
      out[i] = Math.max(seaLevelM + 1, dem[i] - depth);
    }
  }
  let maxAfter = -Infinity;
  for (let i = 0; i < n; i += 1) {
    if (waterMask[i] === 0 && out[i] > maxAfter) maxAfter = out[i];
  }
  // Контролируемая нормализация: максимум суши возвращается к
  // maxElevationM (ТЗ §8: без нарушения воды и стока).
  let renormalized = false;
  if (maxAfter > seaLevelM && Math.abs(maxAfter - maxBefore) > 1e-9) {
    const scale = (maxElevationM - seaLevelM) / (maxAfter - seaLevelM);
    for (let i = 0; i < n; i += 1) {
      if (waterMask[i] === 0) out[i] = seaLevelM + (out[i] - seaLevelM) * scale;
    }
    renormalized = true;
  }
  return { dem: out, renormalized };
}

/** Полный прогон гидрографии по результату этапа terrain. */
export function runHydrology(
  terrain: DemResult,
  water: WaterSettings,
  seaLevelM: number,
  maxElevationM: number,
): HydrologyResult {
  const { width, height, cellSizeKm } = terrain;
  const { filled, filledCells } = priorityFillDepressions(terrain.dem, terrain.waterMask, width, height);
  const dirs = flowDirectionsD8(filled, width, height);
  const accum = flowAccumulation(dirs, filled, width, height, cellSizeKm);
  // Территория = сетка × размер ячейки.
  const territoryAreaKm2 = width * cellSizeKm * (height * cellSizeKm);
  const thresholdKm2 = riverThresholdKm2(water, territoryAreaKm2, cellSizeKm);
  const rivers = extractRivers(accum, dirs, terrain.waterMask, width, height, thresholdKm2, cellSizeKm);
  // Диагностика стока вверх по высоте (ожидается 0 по построению).
  let uphillFlowDetected = 0;
  let sinksTotal = 0;
  for (let i = 0; i < width * height; i += 1) {
    const j = dirs[i];
    if (j < 0) {
      if (terrain.waterMask[i] === 0) sinksTotal += 1;
    } else if (filled[j] >= filled[i]) {
      uphillFlowDetected += 1;
    }
  }
  let dem: Float32Array = new Float32Array(terrain.dem);
  let carved = false;
  if (water.carveChannels && rivers.riverCells > 0) {
    const carvedRes = carveChannels(dem, terrain.waterMask, rivers.riverMask, width, height, seaLevelM, maxElevationM);
    dem = carvedRes.dem;
    carved = true;
  }
  return {
    dem,
    filledDem: filled,
    riverMask: rivers.riverMask,
    polylines: rivers.polylines,
    stats: {
      algoVersion: HYDROLOGY_ALGO_VERSION,
      filledCells,
      sinksTotal,
      riverCells: rivers.riverCells,
      riversTotal: rivers.riversTotal,
      totalLengthKm: rivers.totalLengthKm,
      thresholdKm2,
      cyclesDetected: rivers.cyclesDetected,
      uphillFlowDetected,
      endorheicEnds: rivers.endorheicEnds,
      carved,
    },
  };
}

/** Оверлей рек поверх RGBA предпросмотра (ярко-синий). Чистая функция. */
export function riversOverlayRgba(
  baseRgba: Uint8ClampedArray,
  riverMask: Uint8Array,
  width: number,
  height: number,
): Uint8ClampedArray {
  const n = width * height;
  if (baseRgba.length !== n * 4 || riverMask.length !== n) {
    throw new HydrologyError(`riversOverlayRgba: ожидается ${n} ячеек`);
  }
  const out = new Uint8ClampedArray(baseRgba);
  for (let i = 0; i < n; i += 1) {
    if (riverMask[i] === 1) {
      const o = i * 4;
      out[o] = 0;
      out[o + 1] = 200;
      out[o + 2] = 255;
      out[o + 3] = 255;
    }
  }
  return out;
}

/** GeoJSON рек: координаты в километрах от левого верхнего края. */
export function riversToGeoJson(
  polylines: { x: number; y: number }[][],
  cellSizeKm: number,
): string {
  const features = polylines.map((line, idx) => ({
    type: "Feature",
    properties: { id: idx + 1 },
    geometry: {
      type: "LineString",
      coordinates: line.map((p) => [
        Number(((p.x + 0.5) * cellSizeKm).toFixed(4)),
        Number(((p.y + 0.5) * cellSizeKm).toFixed(4)),
      ]),
    },
  }));
  return JSON.stringify({ type: "FeatureCollection", features }, null, 2);
}
