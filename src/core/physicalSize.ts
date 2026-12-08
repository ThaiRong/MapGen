/**
 * Физический размер карты (фикс F6): привязка мирового охвата карты к
 * физическим единицам («20×20 км») и единый пересчёт масштаба.
 *
 * Устраняет историческую нестыковку семантики масштаба. Официально:
 * - unitsPerWorldUnit — физических единиц на 1 условную единицу холста;
 * - unitsPerCell — физических единиц на 1 клетку сетки (рулетка);
 * - связь: unitsPerCell = unitsPerWorldUnit × grid.size.
 * Все отображения (линейка, координаты, поле боя, подписи) обязаны
 * идти через mapUnitsPerWorld/displayScale, а не читать поля напрямую.
 * Чистые функции — тестируются вне браузера.
 */

import type { GridSettings, MapNode, MapScale, PhysicalMapSize, Rect } from "./types";

/** Толерантная валидация (фикс F6): битые данные отбрасываются. */
export function tryValidatePhysicalSize(raw: unknown): PhysicalMapSize | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 1e12 ? v : null;
  const width = num(r.width);
  const height = num(r.height);
  const worldWidth = num(r.worldWidth);
  const worldHeight = num(r.worldHeight);
  if (width === null || height === null || worldWidth === null || worldHeight === null) {
    return undefined;
  }
  return {
    width,
    height,
    worldWidth,
    worldHeight,
    ...(typeof r.unitLabel === "string" && r.unitLabel.trim()
      ? { unitLabel: r.unitLabel.trim() }
      : null),
  };
}

/** Физических единиц на 1 условную единицу холста по размеру карты. */
export function physicalUnitsPerWorld(ps: PhysicalMapSize): number {
  return ps.width / Math.max(1e-9, ps.worldWidth);
}

/**
 * Пересчёт размера карты в масштаб («Пересчитать масштаб из размера»):
 * единицы на усл. ед. = width / worldWidth; единицы на клетку — через
 * размер текущей сетки, если она включена.
 */
export function scaleFromPhysicalSize(
  ps: PhysicalMapSize,
  grid: GridSettings | undefined,
): MapScale {
  const upw = physicalUnitsPerWorld(ps);
  return {
    enabled: true,
    unitsPerWorldUnit: upw,
    ...(ps.unitLabel ? { unitLabel: ps.unitLabel } : null),
    ...(grid?.enabled && grid.size > 0 ? { unitsPerCell: upw * grid.size } : null),
  };
}

/** Единицы на условную единицу из масштаба (официальная семантика F6). */
export function unitsPerWorldOf(
  scale: MapScale | undefined,
  grid: GridSettings | undefined,
): number | undefined {
  if (!scale?.enabled) return undefined;
  if (typeof scale.unitsPerWorldUnit === "number" && scale.unitsPerWorldUnit > 0) {
    return scale.unitsPerWorldUnit;
  }
  if (
    typeof scale.unitsPerCell === "number" &&
    scale.unitsPerCell > 0 &&
    grid?.enabled &&
    grid.size > 0
  ) {
    return scale.unitsPerCell / grid.size;
  }
  return undefined;
}

/** Эффективный масштаб для отображений: размер карты (F6) важнее поля масштаба. */
export function displayScale(
  map: Pick<MapNode, "scale" | "physicalSize" | "grid">,
): MapScale | undefined {
  if (map.physicalSize) return scaleFromPhysicalSize(map.physicalSize, map.grid);
  return map.scale?.enabled ? map.scale : undefined;
}

/** Физических единиц на условную единицу холста для карты (единая точка). */
export function mapUnitsPerWorld(
  map: Pick<MapNode, "scale" | "physicalSize" | "grid">,
): number | undefined {
  return unitsPerWorldOf(displayScale(map), map.grid);
}

/** Физических единиц на клетку сетки для карты (подпись в секции сетки). */
export function mapUnitsPerCell(
  map: Pick<MapNode, "scale" | "physicalSize" | "grid">,
): number | undefined {
  const ds = displayScale(map);
  if (!ds) return undefined;
  if (typeof ds.unitsPerCell === "number" && ds.unitsPerCell > 0) return ds.unitsPerCell;
  const upw = unitsPerWorldOf(ds, map.grid);
  return upw !== undefined && map.grid?.enabled && map.grid.size > 0
    ? upw * map.grid.size
    : undefined;
}

/** Метка единицы для карты: размер карты, иначе масштаб, иначе «ед». */
export function mapUnitLabel(map: Pick<MapNode, "scale" | "physicalSize">): string {
  return map.physicalSize?.unitLabel?.trim() || map.scale?.unitLabel?.trim() || "ед";
}

/** Округление для подписей: одна десятая, целые без дробной части. */
export function fmtPhysical(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** Физическая длина участка в подпись: из метров ≥1000 — «4 км», иначе «400 м». */
export function formatPhysicalLength(
  worldLength: number,
  unitsPerWorld: number,
  unitLabel: string,
): string {
  const v = worldLength * unitsPerWorld;
  const l = unitLabel.trim() || "ед";
  if (l === "м" && v >= 1000) return `${fmtPhysical(v / 1000)} км`;
  return `${fmtPhysical(v)} ${l}`;
}

/** Физический размер прямоугольника: «18×12 км»; null — масштаб не задан. */
export function physicalRectLabel(
  rect: Pick<Rect, "width" | "height">,
  unitsPerWorld: number | undefined,
  unitLabel: string,
): string | null {
  if (unitsPerWorld === undefined || unitsPerWorld <= 0) return null;
  const l = unitLabel.trim() || "ед";
  const w = rect.width * unitsPerWorld;
  const h = rect.height * unitsPerWorld;
  if (l === "м" && Math.max(w, h) >= 1000) {
    return `${fmtPhysical(w / 1000)}×${fmtPhysical(h / 1000)} км`;
  }
  return `${fmtPhysical(w)}×${fmtPhysical(h)} ${l}`;
}

/**
 * Наследование размера дочерней картой при генерации (F6): физический
 * размер области генерации родителя переносится на дочернюю карту,
 * мировой охват области становится охватом дочерней — масштаб
 * (единиц на усл. ед.) сохраняется пропорционально области генерации.
 */
export function inheritPhysicalSize(parent: PhysicalMapSize, bounds: Rect): PhysicalMapSize {
  return {
    width: parent.width * (bounds.width / Math.max(1e-9, parent.worldWidth)),
    height: parent.height * (bounds.height / Math.max(1e-9, parent.worldHeight)),
    ...(parent.unitLabel ? { unitLabel: parent.unitLabel } : null),
    worldWidth: bounds.width,
    worldHeight: bounds.height,
  };
}

/** Конфликт размера карты и масштаба (расхождение >2%) — повод показать кнопку пересчёта. */
export function physicalSizeConflictsScale(
  map: Pick<MapNode, "scale" | "physicalSize" | "grid">,
): boolean {
  const ps = map.physicalSize;
  if (!ps || !map.scale?.enabled) return false;
  const scaleUpw = unitsPerWorldOf(map.scale, map.grid);
  if (scaleUpw === undefined || scaleUpw <= 0) return false;
  const psUpw = physicalUnitsPerWorld(ps);
  return Math.abs(psUpw - scaleUpw) / Math.max(psUpw, scaleUpw) > 0.02;
}
