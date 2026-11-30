/**
 * Масштабная линейка (итерация 14.3): подбор «круглого» значения длины,
 * которое занимает заданное число экранных пикселей при текущем зуме.
 * Чистая функция — тестируется без DOM.
 */

import type { Vec2 } from "./types";

export interface ScaleBarValue {
  /** Длина отрезка в мировых единицах. */
  worldLength: number;
  /** Подпись: единицы масштаба (км/м/…), если заданы, иначе усл. ед. */
  label: string;
}

const NICE_STEPS = [1, 2, 5];

function niceCeil(value: number): number {
  if (value <= 0 || !Number.isFinite(value)) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = 10 ** exp;
  for (const step of NICE_STEPS) {
    if (step * base >= value) return step * base;
  }
  return 10 * base;
}

/**
 * Подбирает длину линейки: не короче targetScreenPx на экране и «круглая»
 * в единицах масштаба (unitsPerCell > 0) или в мировых единицах.
 */
export function scaleBarValue(
  targetScreenPx: number,
  zoom: number,
  unitsPerCell: number | undefined,
  unitLabel?: string,
): ScaleBarValue {
  const worldPerPx = 1 / Math.max(0.0001, zoom);
  const rawWorld = targetScreenPx * worldPerPx;
  if (unitsPerCell && unitsPerCell > 0) {
    const rawUnits = rawWorld * unitsPerCell;
    const nice = niceCeil(rawUnits);
    const label = unitLabel?.trim() || "ед";
    return { worldLength: nice / unitsPerCell, label: `${nice} ${label}` };
  }
  const nice = niceCeil(rawWorld);
  return { worldLength: nice, label: `${nice} ед` };
}

/** Координаты курсора для StatusBar: мир, клетки, единицы масштаба. */
export function formatCoords(
  p: Vec2,
  grid: { enabled: boolean; size: number } | undefined,
  unitsPerCell: number | undefined,
  unitLabel?: string,
): string {
  const parts: string[] = [`x ${Math.round(p.x)} · y ${Math.round(p.y)}`];
  if (grid?.enabled && grid.size > 0) {
    parts.push(`${Math.round(p.x / grid.size)},${Math.round(p.y / grid.size)} кл`);
  }
  if (unitsPerCell && unitsPerCell > 0) {
    const label = unitLabel?.trim() || "ед";
    parts.push(
      `${Math.round(p.x * unitsPerCell * 10) / 10} · ${Math.round(p.y * unitsPerCell * 10) / 10} ${label}`,
    );
  }
  return parts.join("  ");
}
