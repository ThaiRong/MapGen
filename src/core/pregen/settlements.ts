/**
 * Прегенерация (итерация 25): поселения — детерминированное
 * размещение нейтральных точек с градацией размеров 1..10.
 *
 * Сеттинг-агностично: точка — символ + size, без названий и
 * топонимов (namesEnabled остаётся выключенным). Алгоритм:
 * кандидаты — суша с уклоном не круче порога; детерминированное
 * перемешивание (mulberry32 от seed версии); скоринг с бонусами за
 * близость к воде/рекам (только при включённых флагах); жадный
 * отбор с соблюдением minDistanceKm.
 */

import { createRng, hashSeed } from "../generation/rng";
import type { MapSpec } from "./types";
import type { DemResult } from "./terrain";
import type { HydrologyResult } from "./hydrology";
import type { PinnedSettlement } from "./sketchLabels";

export const SETTLEMENTS_ALGO_VERSION = "25.1";

/** Максимальный уклон для размещения (подъём/пробег, безразмерный). */
export const MAX_SLOPE = 0.35;
/** Радиус поиска воды/реки вокруг кандидата, км. */
export const SEARCH_RADIUS_KM = 8;
/** Вес бонуса близости (0..1 скоринга) за воду и за реку. */
export const PROXIMITY_WEIGHT = 0.4;

export interface SettlementPoint {
  /** Ячейка сетки (float для согласованности с контурами). */
  x: number;
  y: number;
  /** Градация 1..10: 1 — минимальный пункт, 10 — крупнейший. */
  size: number;
  distToWaterKm: number;
  distToRiverKm: number;
  /**
   * Название (итерация 28): заполняет nameSettlements при
   * namesEnabled; без названий — null/отсутствует (поведение
   * итерации 25).
   */
  name?: string | null;
}

export interface SettlementStats {
  algoVersion: string;
  requested: number;
  placed: number;
  rejectedBySlope: number;
  rejectedByDistance: number;
  avgDistToWaterKm: number;
  avgDistToRiverKm: number;
  /** Итерация 28: сколько названий присвоено (null — выключено). */
  namesAssigned: number | null;
  /** Итерация 30: пришпиленные метками поселения. */
  pinnedPlaced: number;
  /** Итерация 30: перенесено с воды на ближайшую сушу. */
  pinnedRelocated: number;
  /** Итерация 30: пропущено (суши рядом не нашлось). */
  pinnedSkipped: number;
}

export class SettlementsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SettlementsError";
  }
}

/**
 * Приближённое расстояние до ближайшей маскированной ячейки
 * (квадратное окно radiusCells; если в окне не найдено —
 * (radiusCells + 1) × cellSizeKm). Детерминировано.
 */
function distToMaskKm(
  mask: Uint8Array | null,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radiusCells: number,
  cellSizeKm: number,
): number {
  if (!mask) return (radiusCells + 1) * cellSizeKm;
  let best = Infinity;
  for (let dy = -radiusCells; dy <= radiusCells; dy += 1) {
    const ny = cy + dy;
    if (ny < 0 || ny >= height) continue;
    for (let dx = -radiusCells; dx <= radiusCells; dx += 1) {
      const nx = cx + dx;
      if (nx < 0 || nx >= width) continue;
      if (mask[ny * width + nx] !== 1) continue;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < best) best = d;
    }
  }
  return (best === Infinity ? radiusCells + 1 : best) * cellSizeKm;
}

/** Размещение поселений (жадно по скорингу, детерминированно). */
export function placeSettlements(
  spec: MapSpec,
  terrain: DemResult,
  hydrology: HydrologyResult | null,
  seed: string,
  pinned: PinnedSettlement[] = [],
): { points: SettlementPoint[]; stats: SettlementStats } {
  const { width, height, dem, waterMask, cellSizeKm } = terrain;
  const n = width * height;
  if (dem.length !== n || waterMask.length !== n) {
    throw new SettlementsError(`placeSettlements: ожидается ${n} ячеек`);
  }
  const requested = spec.settlements.count;
  const stats: SettlementStats = {
    algoVersion: SETTLEMENTS_ALGO_VERSION,
    requested,
    placed: 0,
    rejectedBySlope: 0,
    rejectedByDistance: 0,
    avgDistToWaterKm: 0,
    avgDistToRiverKm: 0,
    namesAssigned: null,
    pinnedPlaced: 0,
    pinnedRelocated: 0,
    pinnedSkipped: 0,
  };
  if (requested === 0 && pinned.length === 0) {
    return { points: [], stats };
  }

  const cellM = cellSizeKm * 1000;
  const radiusCells = Math.max(1, Math.round(SEARCH_RADIUS_KM / cellSizeKm));
  const riverMask = hydrology ? hydrology.riverMask : null;
  const at = (x: number, y: number): number => {
    const cx = Math.min(width - 1, Math.max(0, x));
    const cy = Math.min(height - 1, Math.max(0, y));
    return dem[cy * width + cx];
  };

  const points: SettlementPoint[] = [];

  // Итерация 30: пришпиленные метками-названиями поселения ставятся
  // ПЕРВЫМИ (автодобор ниже учитывает их в minDistance). Пин в воде
  // переносится кольцевым поиском на ближайшую сушу; суши нет —
  // пропуск. Размер — середина градации, имя сохраняется (пайплайн
  // НЕ перезаписывает его генератором названий).
  if (pinned.length > 0) {
    const pinnedSize = Math.max(
      spec.settlements.minSize,
      Math.min(spec.settlements.maxSize, Math.round((spec.settlements.minSize + spec.settlements.maxSize) / 2)),
    );
    const maxRing = Math.max(width, height);
    for (const pin of pinned) {
      const px = Math.min(width - 1, Math.max(0, Math.round(pin.x)));
      const py = Math.min(height - 1, Math.max(0, Math.round(pin.y)));
      let fx = px;
      let fy = py;
      if (waterMask[py * width + px] === 1) {
        // Кольцевой поиск: max(|dx|, |dy|) === r, порядок dy,dx; r ↑.
        let found = false;
        for (let r = 1; r <= maxRing && !found; r += 1) {
          for (let dy = -r; dy <= r && !found; dy += 1) {
            for (let dx = -r; dx <= r && !found; dx += 1) {
              if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
              const nx = px + dx;
              const ny = py + dy;
              if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
              if (waterMask[ny * width + nx] === 0) {
                fx = nx;
                fy = ny;
                found = true;
              }
            }
          }
        }
        if (!found) {
          stats.pinnedSkipped += 1;
          continue;
        }
        stats.pinnedRelocated += 1;
      }
      points.push({
        x: fx,
        y: fy,
        size: pinnedSize,
        distToWaterKm: distToMaskKm(waterMask, width, height, fx, fy, radiusCells, cellSizeKm),
        distToRiverKm: distToMaskKm(riverMask, width, height, fx, fy, radiusCells, cellSizeKm),
        name: pin.name,
      });
      stats.pinnedPlaced += 1;
    }
  }

  // a. Кандидаты: суша с уклоном не круче порога.
  interface Candidate {
    x: number;
    y: number;
    score: number;
    distToWaterKm: number;
    distToRiverKm: number;
  }
  const candidates: Candidate[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (waterMask[i] === 1) continue;
      const dzdx = (at(x + 1, y) - at(x - 1, y)) / (2 * cellM);
      const dzdy = (at(x, y + 1) - at(x, y - 1)) / (2 * cellM);
      const slope = Math.sqrt(dzdx * dzdx + dzdy * dzdy);
      if (slope > MAX_SLOPE) {
        stats.rejectedBySlope += 1;
        continue;
      }
      const distToWaterKm = distToMaskKm(waterMask, width, height, x, y, radiusCells, cellSizeKm);
      const distToRiverKm = distToMaskKm(riverMask, width, height, x, y, radiusCells, cellSizeKm);
      candidates.push({ x, y, score: 0, distToWaterKm, distToRiverKm });
    }
  }

  // b. Детерминированное перемешивание (tie-break перед скорингом).
  const rng = createRng(`${seed}:settlements`);
  for (let i = candidates.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = candidates[i];
    candidates[i] = candidates[j];
    candidates[j] = tmp;
  }

  // c. Скоринг: бонусы близости только при включённых флагах.
  for (const c of candidates) {
    let score = 0;
    if (spec.settlements.placement.nearWater) {
      score += PROXIMITY_WEIGHT * Math.max(0, (SEARCH_RADIUS_KM - c.distToWaterKm) / SEARCH_RADIUS_KM);
    }
    if (spec.settlements.placement.nearRivers && riverMask) {
      score += PROXIMITY_WEIGHT * Math.max(0, (SEARCH_RADIUS_KM - c.distToRiverKm) / SEARCH_RADIUS_KM);
    }
    // Слабый штраф уклона — равнина предпочтительнее (все факторы детерминированы).
    c.score = score;
  }
  candidates.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);

  // d. Жадный отбор с minDistanceKm (пришпиленные точки уже в points
  // и входят в лимит requested; сверх лимита — размещаются все пины).
  const minDistKm = spec.settlements.placement.minDistanceKm;
  const minDistCells = minDistKm / cellSizeKm;
  for (const c of candidates) {
    if (points.length >= requested) break;
    let ok = true;
    for (const p of points) {
      const dx = (p.x - c.x) * 1;
      const dy = (p.y - c.y) * 1;
      if (Math.sqrt(dx * dx + dy * dy) < minDistCells) {
        ok = false;
        break;
      }
    }
    if (!ok) {
      stats.rejectedByDistance += 1;
      continue;
    }
    // e. Градация размеров: крупные реже (t^1.5 смещает к мелким).
    const h = hashSeed(`${seed}:settlement:${c.x}:${c.y}`);
    const t = (h % 1000) / 999;
    const span = spec.settlements.maxSize - spec.settlements.minSize;
    const size =
      spec.settlements.minSize +
      Math.min(span, Math.floor(Math.pow(t, 1.5) * (span + 0.999)));
    points.push({ x: c.x, y: c.y, size, distToWaterKm: c.distToWaterKm, distToRiverKm: c.distToRiverKm });
  }
  stats.placed = points.length;
  if (points.length > 0) {
    stats.avgDistToWaterKm =
      Math.round((points.reduce((acc, p) => acc + p.distToWaterKm, 0) / points.length) * 100) / 100;
    stats.avgDistToRiverKm =
      Math.round((points.reduce((acc, p) => acc + p.distToRiverKm, 0) / points.length) * 100) / 100;
  }
  return { points, stats };
}

/** GeoJSON поселений: Point в км от края территории; name — итерация 28. */
export function settlementsToGeoJson(points: SettlementPoint[], cellSizeKm: number): string {
  const features = points.map((p, i) => ({
    type: "Feature",
    properties: { id: i + 1, size: p.size, name: p.name ?? null },
    geometry: {
      type: "Point",
      coordinates: [
        Number((p.x * cellSizeKm).toFixed(4)),
        Number((p.y * cellSizeKm).toFixed(4)),
      ],
    },
  }));
  return JSON.stringify({ type: "FeatureCollection", features }, null, 2);
}
