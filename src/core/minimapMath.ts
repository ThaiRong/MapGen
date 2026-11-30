/**
 * Мини-карта (итерация 14.2): преобразование координат мир ↔ мини-карта.
 * Чистые функции — тестируются без DOM. Рендер — в CanvasView.
 */

import type { Rect, Vec2 } from "./types";

export const MINIMAP_W = 180;
export const MINIMAP_H = 140;
export const MINIMAP_MARGIN = 12;

export interface MinimapTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  world: Rect;
}

/** Вписывает мировой прямоугольник в размер мини-карты (с полем). */
export function minimapTransform(world: Rect, miniW = MINIMAP_W, miniH = MINIMAP_H): MinimapTransform {
  const pad = 8;
  const scale = Math.min(
    (miniW - pad * 2) / Math.max(1, world.width),
    (miniH - pad * 2) / Math.max(1, world.height),
  );
  const w = world.width * scale;
  const h = world.height * scale;
  return {
    scale,
    offsetX: (miniW - w) / 2 - world.x * scale,
    offsetY: (miniH - h) / 2 - world.y * scale,
    world,
  };
}

export function worldToMini(t: MinimapTransform, p: Vec2): Vec2 {
  return { x: p.x * t.scale + t.offsetX, y: p.y * t.scale + t.offsetY };
}

export function miniToWorld(t: MinimapTransform, p: Vec2): Vec2 {
  return { x: (p.x - t.offsetX) / t.scale, y: (p.y - t.offsetY) / t.scale };
}

/**
 * Мировой прямоугольник мини-карты: объединение содержимого карты и
 * текущего вида (чтобы вьюпорт всегда был на мини-карте).
 */
export function minimapWorldRect(content: Rect | null, view: Rect | null): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of [content, view]) {
    if (!r) continue;
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  }
  if (!Number.isFinite(minX)) return { x: -400, y: -300, width: 800, height: 600 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
