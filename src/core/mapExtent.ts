/**
 * Охват «всей карты» и зумы вписывания (фикс F16).
 *
 * Если у карты известен охват (подложка результата генерации, иначе
 * физический размер по центру координат), холст перестаёт быть
 * бесконечным: минимальный зум колёсика — «вся карта видна целиком»,
 * максимальное приближение не ограничивается (детали смотрятся зумом).
 * Карт без охвата (ручные, пустые) это не касается — прежняя свобода.
 *
 * Чистые функции — тестируются вне браузера.
 */

import type { MapNode, Rect } from "./types";

/** Абсолютный пол зума даже при известном охвате (защита от вырожденных данных). */
export const EXTENT_ABS_MIN_ZOOM = 0.005;

/**
 * Отступ вписывания: «вся карта» — это охват × 1.1 (небольшие поля).
 * Общая константа для fit-действий и минимального зума, чтобы Ctrl+0 и
 * предел колёсика не спорили друг с другом.
 */
export const EXTENT_FIT_PADDING = 1.1;

/**
 * Охват карты в мировых координатах:
 * 1. прямоугольник подложки (она и есть «вся карта» после F16);
 * 2. иначе физический размер, отцентрованный в начале координат;
 * 3. иначе null — охват неизвестен, холст не ограничен.
 */
export function mapWorldExtent(map: MapNode): Rect | null {
  const u = map.underlay;
  if (u && Number.isFinite(u.worldWidth) && u.worldWidth > 0) {
    const height =
      typeof u.worldHeight === "number" && Number.isFinite(u.worldHeight) && u.worldHeight > 0
        ? u.worldHeight
        : (u.worldWidth * u.naturalHeight) / Math.max(1, u.naturalWidth);
    return { x: u.x, y: u.y, width: u.worldWidth, height };
  }
  const ps = map.physicalSize;
  if (ps && ps.worldWidth > 0 && ps.worldHeight > 0) {
    return { x: -ps.worldWidth / 2, y: -ps.worldHeight / 2, width: ps.worldWidth, height: ps.worldHeight };
  }
  return null;
}

/** Зум, при котором охват целиком помещается во вьюпорт (с отступом). */
export function fitZoomFor(
  viewW: number,
  viewH: number,
  extent: Rect,
  padding: number = EXTENT_FIT_PADDING,
): number {
  if (viewW <= 0 || viewH <= 0 || extent.width <= 0 || extent.height <= 0 || padding <= 0) return 1;
  return Math.min(viewW / (extent.width * padding), viewH / (extent.height * padding));
}

/**
 * Минимальный зум колёсика. Охват известен — «вся карта» (с тем же
 * отступом, что и fit-действия), ограниченный сверху maxZoom и снизу
 * абсолютным полом. Охват неизвестен — прежний глобальный минимум.
 */
export function minZoomFor(
  viewW: number,
  viewH: number,
  extent: Rect | null,
  fallbackMin: number,
  maxZoom: number,
): number {
  if (!extent) return fallbackMin;
  const fit = fitZoomFor(viewW, viewH, extent);
  return Math.max(EXTENT_ABS_MIN_ZOOM, Math.min(fit, maxZoom));
}

/**
 * Кламп центра вида в пределах охвата (фикс F17): карту нельзя утащить
 * за край. Если вьюпорт шире/выше охвата по оси (зум «вся карта»),
 * центр по этой оси пришпилен к центру охвата. Охвата нет — центр
 * возвращается без изменений (ручные карты не ограничиваются).
 */
export function clampViewCenter(
  center: { x: number; y: number },
  extent: Rect | null,
  viewW: number,
  viewH: number,
  zoom: number,
): { x: number; y: number } {
  if (!extent || zoom <= 0) return center;
  const axis = (c: number, start: number, size: number, viewSize: number): number => {
    if (viewSize >= size) return start + size / 2;
    const min = start + viewSize / 2;
    const max = start + size - viewSize / 2;
    return Math.min(max, Math.max(min, c));
  };
  return {
    x: axis(center.x, extent.x, extent.width, viewW / zoom),
    y: axis(center.y, extent.y, extent.height, viewH / zoom),
  };
}
