/**
 * Экспорт PNG (итерация 14.1): область экспорта и модель содержимого.
 * Чистые функции — тестируются вне браузера. Растровый рендер —
 * в components/exportImage.ts.
 */

import { projectForPlayer, tokenVisibleToPlayer } from "./projection";
import { underlayWorldSize } from "./project";
import type { LegendType, MapNode, Primitive, Rect, Vec2 } from "./types";
import type { TokenEntity, TokenStateDef } from "./tokens";

export const EXPORT_PADDING = 60;
export const MAX_EXPORT_SIDE_PX = 4096;

/** Точки содержимого карты (для bbox и мини-карты). */
export function mapContentPoints(map: MapNode, opts: { includeUnderlay?: boolean } = {}): Vec2[] {
  const pts: Vec2[] = [];
  if (opts.includeUnderlay !== false && map.underlay?.visible) {
    const size = underlayWorldSize(map.underlay);
    pts.push(
      { x: map.underlay.x, y: map.underlay.y },
      { x: map.underlay.x + size.width, y: map.underlay.y + size.height },
    );
  }
  for (const p of map.primitives) {
    if (p.kind === "point" || p.kind === "label") pts.push({ x: p.x, y: p.y });
    else pts.push(...p.points);
  }
  for (const e of map.entities) pts.push({ x: e.x, y: e.y });
  for (const t of map.tokens ?? []) pts.push({ x: t.x, y: t.y });
  return pts;
}

/** Bounding box содержимого карты (null — карта пуста). */
export function contentBBox(map: MapNode, opts: { includeUnderlay?: boolean } = {}): Rect | null {
  const pts = mapContentPoints(map, opts);
  if (pts.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Целевой прямоугольник подложки (фикс F14): bbox содержимого карты
 * БЕЗ самой подложки; на пустой карте — текущий вид холста; без вида —
 * дефолт 1200×900 по центру начала координат. Единая логика для
 * добавления подложки и кнопки «На всю карту» (фикс F5).
 */
export function underlayTargetRect(
  map: MapNode,
  view?: { centerX: number; centerY: number; w: number; h: number; zoom: number } | null,
): Rect {
  const bbox = contentBBox(map, { includeUnderlay: false });
  if (bbox) return bbox;
  if (view && view.zoom > 0) {
    return {
      x: view.centerX - view.w / 2 / view.zoom,
      y: view.centerY - view.h / 2 / view.zoom,
      width: view.w / view.zoom,
      height: view.h / view.zoom,
    };
  }
  return { x: -600, y: -450, width: 1200, height: 900 };
}

export interface ExportAreaInput {
  mode: "content" | "view";
  /** Текущий вид холста (нужен для mode "view"). */
  view?: { centerX: number; centerY: number; zoom: number; w: number; h: number };
}

/** Область экспорта в мировых координатах. */
export function exportBounds(map: MapNode, input: ExportAreaInput): Rect {
  if (input.mode === "view" && input.view) {
    const v = input.view;
    return {
      x: v.centerX - v.w / 2 / v.zoom,
      y: v.centerY - v.h / 2 / v.zoom,
      width: v.w / v.zoom,
      height: v.h / v.zoom,
    };
  }
  const bbox = contentBBox(map);
  if (!bbox) return { x: -400, y: -300, width: 800, height: 600 };
  return {
    x: bbox.x - EXPORT_PADDING,
    y: bbox.y - EXPORT_PADDING,
    width: bbox.width + EXPORT_PADDING * 2,
    height: bbox.height + EXPORT_PADDING * 2,
  };
}

export interface ExportModel {
  mapName: string;
  primitives: Primitive[];
  markers: MapNode["entities"];
  tokens: TokenEntity[];
  legend: LegendType[];
  grid: MapNode["grid"];
  scale: MapNode["scale"];
  underlay: MapNode["underlay"];
  tokenStates: TokenStateDef[];
}

function visiblePrimitives(map: MapNode, legend: LegendType[]): Primitive[] {
  return map.primitives.filter((p) => {
    if (!p.visible) return false;
    const type = legend.find((t) => t.id === p.typeId);
    return !!type && type.visible;
  });
}

/**
 * Модель для экспорта. playerOnly — та же фильтрация, что в окне игрока
 * (туман + флаг «показывать игрокам»); скрытое в модель не попадает.
 */
export function buildExportModel(
  map: MapNode,
  legend: LegendType[],
  tokenStates: TokenStateDef[],
  playerOnly: boolean,
): ExportModel {
  if (playerOnly) {
    const projection = projectForPlayer(map, tokenStates);
    const markerIds = new Set(projection.markers.map((m) => m.id));
    return {
      mapName: map.name,
      primitives: projection.primitives,
      markers: map.entities.filter((e) => markerIds.has(e.id)),
      tokens: (map.tokens ?? []).filter((t) => tokenVisibleToPlayer(map, t)),
      legend,
      grid: map.grid,
      scale: map.scale,
      underlay: undefined, // подложка — только мастер, в экспорт игроку не входит
      tokenStates,
    };
  }
  return {
    mapName: map.name,
    primitives: visiblePrimitives(map, legend),
    markers: map.entities,
    tokens: map.tokens ?? [],
    legend,
    grid: map.grid,
    scale: map.scale,
    underlay: map.underlay?.visible ? map.underlay : undefined,
    tokenStates,
  };
}

/** Предупреждение/кламп разрешения экспорта. */
export function exportResolution(
  bounds: Rect,
  scaleFactor: number,
): { width: number; height: number; warning: string | null } {
  let width = Math.max(1, Math.round(bounds.width * scaleFactor));
  let height = Math.max(1, Math.round(bounds.height * scaleFactor));
  const side = Math.max(width, height);
  if (side > MAX_EXPORT_SIDE_PX) {
    const k = MAX_EXPORT_SIDE_PX / side;
    width = Math.max(1, Math.round(width * k));
    height = Math.max(1, Math.round(height * k));
    return {
      width,
      height,
      warning: `Разрешение ограничено ${MAX_EXPORT_SIDE_PX} px по большей стороне (масштаб уменьшен)`,
    };
  }
  return { width, height, warning: null };
}
