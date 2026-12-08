/**
 * Покусочная обрезка примитивов туманом войны (фикс F7).
 *
 * Раньше проекция для игрока фильтровала примитивы целиком: кисть,
 * раскрывшая угол большой области, «открывала» её всю. Теперь геометрия
 * режется маской тумана на стороне мастера: в окно игрока попадают
 * только раскрытые фрагменты, скрытая геометрия процесс не покидает.
 *
 * Механика: по bbox примитива собираются раскрытые тайлы маски,
 * жадно сливаются в прямоугольники (горизонтальные раны + вертикальный
 * стекинг), и примитив обрезается по каждому прямоугольнику:
 *  - area — Sutherland–Hodgman (полигон по 4 граням);
 *  - line — Cohen–Sutherland по сегментам, соседние видимые отрезки
 *    склеиваются в полилинии-фрагменты.
 * Быстрые пути O(1): маска «раскрыто всё» (inverted=false, пустая) —
 * примитив целиком; маска «скрыто всё» (inverted=true, пустая) — скрыт.
 * Точка/подпись/маркер/токен остаются атомарными (по центру) — см.
 * projection.ts.
 *
 * Деградация: если раскрытые тайлы дробятся на слишком много
 * прямоугольников (патологическая «шахматная» кисть), берутся самые
 * крупные MAX_RECTS — показ у игрока может стать неполным, но никогда
 * не показывает скрытое. Чистые функции, без состояния приложения.
 */

import { FOG_TILE_SIZE, maskHidesTile, tileKey } from "./fog";
import type { FogMask, Vec2 } from "./types";

/** Прямоугольник в мировых координатах [x0, y0, x1, y1]. */
export interface ClipRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Лимит прямоугольников обрезки на один примитив (деградация). */
export const FOG_CLIP_MAX_RECTS = 512;

const EPS = 1e-9;

function pointsBBox(points: Vec2[]): ClipRect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1 };
}

/**
 * Раскрытые области маски, пересекающие bbox, слитые в прямоугольники.
 * Возвращает:
 *  - null — весь bbox раскрыт (обрезка не нужна, быстрый путь);
 *  - []   — весь bbox скрыт;
 *  - список прямоугольников — обрезать по каждому.
 */
export function revealedRectsForBBox(mask: FogMask, bbox: ClipRect): ClipRect[] | null {
  // Быстрые пути «скрыть всё» / «раскрыть всё» — O(1).
  if (mask.tiles.length === 0) return mask.inverted ? [] : null;
  const minTx = Math.floor(bbox.x0 / FOG_TILE_SIZE);
  const minTy = Math.floor(bbox.y0 / FOG_TILE_SIZE);
  const maxTx = Math.floor(bbox.x1 / FOG_TILE_SIZE);
  const maxTy = Math.floor(bbox.y1 / FOG_TILE_SIZE);
  // Раны: для каждой строки тайлов — интервалы раскрытых tx [a, b].
  interface Run {
    tx0: number;
    tx1: number;
    ty0: number;
    ty1: number;
  }
  const rects: Run[] = [];
  let anyHidden = false;
  let anyRevealed = false;
  for (let ty = minTy; ty <= maxTy; ty += 1) {
    let runStart = -1;
    for (let tx = minTx; tx <= maxTx; tx += 1) {
      const revealed = !maskHidesTile(mask, tileKey(tx, ty));
      if (revealed) {
        anyRevealed = true;
        if (runStart < 0) runStart = tx;
      } else {
        anyHidden = true;
        if (runStart >= 0) {
          mergeRun(rects, runStart, tx - 1, ty);
          runStart = -1;
        }
      }
    }
    if (runStart >= 0) mergeRun(rects, runStart, maxTx, ty);
  }
  if (!anyHidden) return null; // весь bbox раскрыт
  if (!anyRevealed) return []; // весь bbox скрыт
  // Деградация при патологическом дроблении: самые крупные области.
  const limited =
    rects.length > FOG_CLIP_MAX_RECTS
      ? [...rects]
          .sort((a, b) => (b.tx1 - b.tx0) * (b.ty1 - b.ty0) - (a.tx1 - a.tx0) * (a.ty1 - a.ty0))
          .slice(0, FOG_CLIP_MAX_RECTS)
      : rects;
  return limited.map((r) => ({
    x0: r.tx0 * FOG_TILE_SIZE,
    y0: r.ty0 * FOG_TILE_SIZE,
    x1: (r.tx1 + 1) * FOG_TILE_SIZE,
    y1: (r.ty1 + 1) * FOG_TILE_SIZE,
  }));
}

/** Вертикальный стекинг: ран той же ширины под предыдущим — расширить. */
function mergeRun(rects: { tx0: number; tx1: number; ty0: number; ty1: number }[], tx0: number, tx1: number, ty: number): void {
  const prev = rects.length > 0 ? rects[rects.length - 1] : undefined;
  // Стекуем только с последним прямоугольником (раны идут по порядку строк).
  if (prev && prev.tx0 === tx0 && prev.tx1 === tx1 && prev.ty1 === ty - 1) {
    prev.ty1 = ty;
    return;
  }
  rects.push({ tx0, tx1, ty0: ty, ty1: ty });
}

/* ---------- Обрезка полигона (Sutherland–Hodgman по 4 граням) ---------- */

function clipEdge(points: Vec2[], inside: (p: Vec2) => boolean, intersect: (a: Vec2, b: Vec2) => Vec2): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const inA = inside(a);
    const inB = inside(b);
    if (inA && inB) {
      out.push(b);
    } else if (inA && !inB) {
      out.push(intersect(a, b));
    } else if (!inA && inB) {
      out.push(intersect(a, b), b);
    }
  }
  return out;
}

/** Обрезка замкнутого полигона прямоугольником. Пусто = нет пересечения. */
export function clipPolygonToRect(points: Vec2[], rect: ClipRect): Vec2[] {
  if (points.length < 3) return [];
  let poly = clipEdge(
    points,
    (p) => p.x >= rect.x0 - EPS,
    (a, b) => ({ x: rect.x0, y: a.y + ((b.y - a.y) * (rect.x0 - a.x)) / (b.x - a.x) }),
  );
  if (poly.length < 3) return [];
  poly = clipEdge(
    poly,
    (p) => p.x <= rect.x1 + EPS,
    (a, b) => ({ x: rect.x1, y: a.y + ((b.y - a.y) * (rect.x1 - a.x)) / (b.x - a.x) }),
  );
  if (poly.length < 3) return [];
  poly = clipEdge(
    poly,
    (p) => p.y >= rect.y0 - EPS,
    (a, b) => ({ x: a.x + ((b.x - a.x) * (rect.y0 - a.y)) / (b.y - a.y), y: rect.y0 }),
  );
  if (poly.length < 3) return [];
  poly = clipEdge(
    poly,
    (p) => p.y <= rect.y1 + EPS,
    (a, b) => ({ x: a.x + ((b.x - a.x) * (rect.y1 - a.y)) / (b.y - a.y), y: rect.y1 }),
  );
  return poly.length >= 3 ? poly : [];
}

/* ---------- Обрезка полилинии (Cohen–Sutherland по сегментам) ---------- */

function outCode(p: Vec2, rect: ClipRect): number {
  let code = 0;
  if (p.x < rect.x0) code |= 1;
  else if (p.x > rect.x1) code |= 2;
  if (p.y < rect.y0) code |= 4;
  else if (p.y > rect.y1) code |= 8;
  return code;
}

/** Обрезка одного отрезка прямоугольником; null — отрезок снаружи. */
function clipSegment(a: Vec2, b: Vec2, rect: ClipRect): [Vec2, Vec2] | null {
  let { x: x0, y: y0 } = a;
  let { x: x1, y: y1 } = b;
  let c0 = outCode({ x: x0, y: y0 }, rect);
  let c1 = outCode({ x: x1, y: y1 }, rect);
  // Битовые грани: 1=L, 2=R, 4=T, 8=B
  for (;;) {
    if ((c0 | c1) === 0) return [{ x: x0, y: y0 }, { x: x1, y: y1 }];
    if (c0 & c1) return null; // обе точки за одной гранью
    const c = c0 !== 0 ? c0 : c1;
    let x = 0;
    let y = 0;
    if (c & 8) {
      x = x0 + ((x1 - x0) * (rect.y1 - y0)) / (y1 - y0);
      y = rect.y1;
    } else if (c & 4) {
      x = x0 + ((x1 - x0) * (rect.y0 - y0)) / (y1 - y0);
      y = rect.y0;
    } else if (c & 2) {
      y = y0 + ((y1 - y0) * (rect.x1 - x0)) / (x1 - x0);
      x = rect.x1;
    } else {
      y = y0 + ((y1 - y0) * (rect.x0 - x0)) / (x1 - x0);
      x = rect.x0;
    }
    if (c === c0) {
      x0 = x;
      y0 = y;
      c0 = outCode({ x: x0, y: y0 }, rect);
    } else {
      x1 = x;
      y1 = y;
      c1 = outCode({ x: x1, y: y1 }, rect);
    }
  }
}

/**
 * Обрезка полилинии прямоугольником с разрывом на фрагменты.
 * Соседние видимые отрезки склеиваются; выход за грань закрывает
 * фрагмент. Фрагменты короче 2 точек и вырожденные отрезки нулевой
 * длины (линия лишь касается края тайла) отбрасываются.
 */
export function clipPolylineToRect(points: Vec2[], rect: ClipRect): Vec2[][] {
  const fragments: Vec2[][] = [];
  let current: Vec2[] = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const seg = clipSegment(points[i], points[i + 1], rect);
    if (!seg) {
      if (current.length >= 2) fragments.push(current);
      current = [];
      continue;
    }
    const [s, e] = seg;
    // Вырожденный отрезок (касание края): не даёт видимой геометрии.
    if (Math.abs(s.x - e.x) < EPS && Math.abs(s.y - e.y) < EPS) {
      if (current.length >= 2) fragments.push(current);
      current = [];
      continue;
    }
    const last = current[current.length - 1];
    if (last && Math.abs(last.x - s.x) < EPS && Math.abs(last.y - s.y) < EPS) {
      current.push(e);
    } else {
      if (current.length >= 2) fragments.push(current);
      current = [s, e];
    }
  }
  if (current.length >= 2) fragments.push(current);
  return fragments;
}

/* ---------- Обрезка примитива маской тумана ---------- */

/** Площадь полигона (шнуровка); вырожденные отсекаются вызывающим кодом. */
function polygonArea(points: Vec2[]): number {
  let a = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    a += points[j].x * points[i].y - points[i].x * points[j].y;
  }
  return Math.abs(a / 2);
}

export type FogClipResult =
  | { kind: "whole" } // обрезка не нужна — примитив виден целиком
  | { kind: "hidden" } // полностью скрыт
  | { kind: "fragments"; fragments: Vec2[][] }; // части для проекции

/**
 * Обрезка геометрии line/area маской тумана. Точки и подписи сюда не
 * попадают — они атомарны (projection.ts).
 */
export function clipByFogMask(kind: "line" | "area", points: Vec2[], mask: FogMask | undefined): FogClipResult {
  if (!mask || points.length === 0) return { kind: "whole" };
  const rects = revealedRectsForBBox(mask, pointsBBox(points));
  if (rects === null) return { kind: "whole" };
  if (rects.length === 0) return { kind: "hidden" };
  const fragments: Vec2[][] = [];
  for (const rect of rects) {
    if (kind === "area") {
      const poly = clipPolygonToRect(points, rect);
      // Вырожденный полигон (касание края тайла) не даёт видимой области.
      if (poly.length >= 3 && polygonArea(poly) > EPS) fragments.push(poly);
    } else {
      for (const frag of clipPolylineToRect(points, rect)) {
        fragments.push(frag);
      }
    }
  }
  if (fragments.length === 0) return { kind: "hidden" };
  return { kind: "fragments", fragments };
}
