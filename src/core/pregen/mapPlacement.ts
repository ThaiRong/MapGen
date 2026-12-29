/**
 * Размещение результата прегенерации на карте проекта (фикс F16).
 *
 * Логика «размер холста = размер карты»: территория генерации (км) задаёт
 * охват карты в условных единицах холста из расчёта 1 усл. ед. = 1 км.
 * Подложка результата покрывает весь охват (центр в начале координат),
 * физический размер и масштаб карты выставляются из спеки — линейка,
 * рулетка и сетка сразу показывают честные километры.
 *
 * Чистые функции — тестируются вне браузера.
 */

import type { PhysicalMapSize, Rect } from "../types";
import type { MapSpec } from "./types";

/** Минимальный охват в усл. ед. — ниже подложку не даёт валидация. */
export const PREGEN_MIN_WORLD = 10;
/** Максимальный охват в усл. ед. — верх валидации подложки. */
export const PREGEN_MAX_WORLD = 100000;

/**
 * Охват карты в мировых координатах для результата прегенерации.
 * 1 усл. ед. = 1 км территории; пропорции — точно по территории спеки
 * (не по пикселям выходного изображения), центр — начало координат.
 */
export function pregenWorldExtent(spec: MapSpec): Rect {
  const widthKm = Math.max(0.1, spec.territory.widthKm);
  const heightKm = Math.max(0.1, spec.territory.heightKm);
  const worldWidth = Math.min(PREGEN_MAX_WORLD, Math.max(PREGEN_MIN_WORLD, widthKm));
  const worldHeight = worldWidth * (heightKm / widthKm);
  return {
    x: -worldWidth / 2,
    y: -worldHeight / 2,
    width: worldWidth,
    height: worldHeight,
  };
}

/** Физический размер карты из спеки прегенерации (единицы — километры). */
export function pregenPhysicalSize(spec: MapSpec): PhysicalMapSize {
  const extent = pregenWorldExtent(spec);
  return {
    width: spec.territory.widthKm,
    height: spec.territory.heightKm,
    worldWidth: extent.width,
    worldHeight: extent.height,
    unitLabel: "км",
  };
}
