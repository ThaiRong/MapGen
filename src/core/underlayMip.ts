/**
 * Mip-уровни и кроп-отрисовка подложки (фикс F18).
 *
 * Проблема: drawImage полного изображения 4096×2731 с непрерывно
 * меняющимся масштабом заставляет WebView2/Skia на каждый масштаб
 * строить передискретизацию, а растрируется вся картинка, даже когда
 * виден её процент. Решение классическое: заранее уменьшенные уровни
 * (1/2, 1/4, …) + отрисовка только видимой части (source crop).
 * Память ограничена: пирамида ≈ +33% к битмапу, кэш уровней — LRU.
 *
 * Чистые функции — тестируются вне браузера.
 */

import type { Rect } from "./types";

/** Максимальный mip-уровень (1/2^level). 4 → минимум 1/16 исходника. */
export const MAX_MIP_LEVEL = 4;

/**
 * Наименьший mip-уровень, чья ширина всё ещё ≥ needPx (без апскейла
 * сверх исходника). needPx ≥ imgW → 0 (рисуем исходник).
 */
export function chooseMipLevel(imgW: number, needPx: number, maxLevel: number = MAX_MIP_LEVEL): number {
  if (imgW <= 0 || needPx <= 0) return 0;
  if (needPx >= imgW) return 0;
  const level = Math.floor(Math.log2(imgW / needPx));
  return Math.max(0, Math.min(maxLevel, level));
}

export interface UnderlayCrop {
  /** Прямоугольник в пикселях ИСХОДНОГО изображения (уровень 0). */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Видимая часть подложки в мировых координатах. */
  wx: number;
  wy: number;
  ww: number;
  wh: number;
}

/**
 * Пересечение вьюпорта с прямоугольником подложки: что именно рисовать.
 * null — подложка полностью за пределами вида. Координаты источника
 * клампятся в пределы картинки (защита от полупиксельных выходов).
 */
export function underlayVisiblePart(
  view: Rect,
  under: Rect,
  imgW: number,
  imgH: number,
): UnderlayCrop | null {
  if (under.width <= 0 || under.height <= 0 || imgW <= 0 || imgH <= 0) return null;
  const x0 = Math.max(view.x, under.x);
  const y0 = Math.max(view.y, under.y);
  const x1 = Math.min(view.x + view.width, under.x + under.width);
  const y1 = Math.min(view.y + view.height, under.y + under.height);
  if (x1 <= x0 || y1 <= y0) return null;
  const kx = imgW / under.width;
  const ky = imgH / under.height;
  const sx = Math.max(0, Math.min(imgW, (x0 - under.x) * kx));
  const sy = Math.max(0, Math.min(imgH, (y0 - under.y) * ky));
  const sw = Math.max(0, Math.min(imgW - sx, (x1 - x0) * kx));
  const sh = Math.max(0, Math.min(imgH - sy, (y1 - y0) * ky));
  if (sw <= 0 || sh <= 0) return null;
  return { sx, sy, sw, sh, wx: x0, wy: y0, ww: x1 - x0, wh: y1 - y0 };
}

/**
 * Ключ кэша растра окна игрока (фикс F18): растр зависит от подложки и
 * тумана (оба меняют updatedAt карты), но НЕ от камеры — движение вида
 * не инвалидирует кэш.
 */
export function playerUnderlayCacheKey(mapId: string, underlayUpdatedAt: string, mapUpdatedAt: string): string {
  return `${mapId}|${underlayUpdatedAt}|${mapUpdatedAt}`;
}
