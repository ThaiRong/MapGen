/**
 * Генеративное поле боя (итерация 12) — «виртуальное увеличение»
 * участка родительской карты.
 *
 * Чистая функция: участок (центр + размер в мировых единицах родителя)
 * переводится в фиксированный мир дочерней баттл-карты; примитивы
 * родителя масштабируются и детализируются (контурный шум областей,
 * меандрирование линий), маркеры родителя переносятся со сдвигом,
 * пустое пространство заполняется существующим ядром итерации 3.
 *
 * Сеттинг-агностично: только геометрия, нейтральные счётные имена и типы
 * легенды, выбранные пользователем. Детерминизм: один seed + одна спека
 * = идентичный результат (никаких Math.random).
 */

import { createRng, hashSeed } from "./rng";
import { fbm2 } from "./noise";
import { douglasPeucker } from "./contours";
import { generate } from "./generate";
import type {
  BattleFieldSpec,
  LocationLinkEntity,
  MapNode,
  Primitive,
  Vec2,
} from "../types";

/** Ширина мира дочерней баттл-карты в условных единицах. */
export const BATTLE_WORLD_WIDTH = 1000;
/** Базовый размер поля боя в единицах масштаба (по умолчанию ≈ 2×2 км). */
export const BASE_BATTLE_UNITS = 2000;
/** Жёсткий лимит примитивов поля боя (защита производительности). */
export const MAX_BATTLE_PRIMITIVES = 800;
/** Лимит вершин на один детализированный примитив. */
export const MAX_BATTLE_VERTICES = 120;

export interface BattleFieldStats {
  parentAreas: number;
  parentLines: number;
  parentPoints: number;
  markers: number;
  fillAreas: number;
  fillLines: number;
  fillPoints: number;
}

export interface BattleFieldResult {
  /** Мир дочерней карты: 0..worldWidth × 0..worldHeight. */
  worldWidth: number;
  worldHeight: number;
  primitives: Primitive[];
  markers: LocationLinkEntity[];
  stats: BattleFieldStats;
  warnings: string[];
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function bboxOf(points: Vec2[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function centerOf(points: Vec2[]): Vec2 {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

function primitivePoints(p: Primitive): Vec2[] {
  return p.kind === "point" || p.kind === "label" ? [{ x: p.x, y: p.y }] : p.points;
}

/** Пересекает ли примитив прямоугольник участка. */
function intersectsRegion(p: Primitive, rect: { x: number; y: number; w: number; h: number }): boolean {
  const box = bboxOf(primitivePoints(p));
  return box.maxX >= rect.x && box.minX <= rect.x + rect.w && box.maxY >= rect.y && box.minY <= rect.y + rect.h;
}

function clipVertices(points: Vec2[], warnings: string[], what: string): Vec2[] {
  if (points.length > MAX_BATTLE_VERTICES) {
    warnings.push(`«${what}»: упрощено до лимита ${MAX_BATTLE_VERTICES} вершин`);
    return douglasPeucker(points, 0).slice(0, MAX_BATTLE_VERTICES);
  }
  return points;
}

/* ---------- Детализация областей: контурный шум по периметру ---------- */

function detailArea(points: Vec2[], spec: BattleFieldSpec, seedOff: number, warnings: string[], name: string): Vec2[] {
  const rng = createRng(`${spec.seed}::area::${seedOff}`);
  const c = centerOf(points);
  const diag = Math.max(
    1,
    points.reduce((m, p) => Math.max(m, dist(p, c)), 0) * 2,
  );
  const amp = (0.04 + spec.detail * 0.1) * diag;
  const freq = 2 + Math.round(spec.detail * 4); // волн на периметр
  const per = points.reduce((s, p, i) => s + dist(p, points[(i + 1) % points.length]), 0);

  // Сгущаем периметр: на каждое ребро — несколько точек, каждая смещается
  // по нормали на детерминированный fBm от позиции вдоль периметра.
  const out: Vec2[] = [];
  const stepsPerEdge = Math.max(2, Math.round(4 + spec.detail * 6));
  let traveled = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const edgeLen = dist(a, b);
    if (edgeLen === 0) continue;
    const nx = -(b.y - a.y) / edgeLen;
    const ny = (b.x - a.x) / edgeLen;
    for (let s = 0; s < stepsPerEdge; s += 1) {
      const t = s / stepsPerEdge;
      const bx = a.x + (b.x - a.x) * t;
      const by = a.y + (b.y - a.y) * t;
      const along = (traveled + edgeLen * t) / Math.max(1, per);
      const n = fbm2(along * freq, seedOff * 13.7, hashSeed(spec.seed) % 1000, 3) * amp;
      // Лёгкий детерминированный джиттер, чтобы прямые ребра не оставались идеальными.
      const j = (rng() - 0.5) * amp * 0.15;
      out.push({ x: bx + nx * (n + j), y: by + ny * (n + j) });
    }
    traveled += edgeLen;
  }
  // Дедупликация слипшихся точек.
  const dedup: Vec2[] = [];
  for (const p of out) {
    const last = dedup[dedup.length - 1];
    if (!last || dist(last, p) > 0.01) dedup.push(p);
  }
  if (dedup.length < 3) return points.slice();
  const eps = Math.max(0.5, diag * 0.004);
  const simplified = douglasPeucker(dedup, eps);
  return clipVertices(simplified.length >= 3 ? simplified : dedup, warnings, name);
}

/* ---------- Детализация линий: мелкое меандрирование ---------- */

function detailLine(points: Vec2[], spec: BattleFieldSpec, seedOff: number, warnings: string[], name: string): Vec2[] {
  const rng = createRng(`${spec.seed}::line::${seedOff}`);
  const ampFactor = 0.03 + spec.detail * 0.07;
  const out: Vec2[] = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const len = dist(a, b);
    if (len === 0) continue;
    const nx = -(b.y - a.y) / len;
    const ny = (b.x - a.x) / len;
    const steps = Math.max(1, Math.round(2 + spec.detail * 4));
    for (let s = 1; s <= steps; s += 1) {
      const t = s / (steps + 1);
      const wiggle = (rng() - 0.5) * 2 * ampFactor * len;
      out.push({ x: a.x + (b.x - a.x) * t + nx * wiggle, y: a.y + (b.y - a.y) * t + ny * wiggle });
    }
    out.push({ ...b });
  }
  const simplified = douglasPeucker(out, Math.max(0.2, lenMedian(points) * 0.02));
  return clipVertices(simplified.length >= 2 ? simplified : out, warnings, name);
}

function lenMedian(points: Vec2[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i += 1) sum += dist(points[i - 1], points[i]);
  return points.length > 1 ? sum / (points.length - 1) : 1;
}

/* ---------- Главная функция ---------- */

export function generateBattleField(
  spec: BattleFieldSpec,
  parentMap: MapNode,
  nowIso: string = new Date().toISOString(),
): BattleFieldResult {
  const warnings: string[] = [];
  const worldWidth = BATTLE_WORLD_WIDTH;
  const worldHeight = Math.max(1, Math.round((spec.size.height / Math.max(1, spec.size.width)) * BATTLE_WORLD_WIDTH));
  const k = BATTLE_WORLD_WIDTH / Math.max(1, spec.size.width);
  const toChild = (p: Vec2): Vec2 => ({
    x: (p.x - spec.center.x) * k + worldWidth / 2,
    y: (p.y - spec.center.y) * k + worldHeight / 2,
  });
  const generationId = `bf-${hashSeed(
    `${spec.seed}::${spec.center.x}::${spec.center.y}::${spec.size.width}::${spec.size.height}`,
  ).toString(36)}`;

  const rect = { x: spec.center.x - spec.size.width / 2, y: spec.center.y - spec.size.height / 2, w: spec.size.width, h: spec.size.height };

  const stats: BattleFieldStats = {
    parentAreas: 0,
    parentLines: 0,
    parentPoints: 0,
    markers: 0,
    fillAreas: 0,
    fillLines: 0,
    fillPoints: 0,
  };

  let areaN = 0;
  let lineN = 0;
  let pointN = 0;
  const primitives: Primitive[] = [];
  const newId = (() => {
    let i = 0;
    return () => `bp-${generationId}-${i++}`;
  })();
  const base = {
    origin: "generated" as const,
    generationId,
    locked: false,
    visible: true,
    note: "",
    playerVisible: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // 1–3. Примитивы родителя внутри участка: масштаб + детализация.
  const inRegion = parentMap.primitives.filter((p) => intersectsRegion(p, rect));
  for (const p of inRegion) {
    if (p.kind === "area") {
      areaN += 1;
      const pts = detailArea(p.points.map(toChild), spec, areaN, warnings, p.name);
      if (pts.length < 3) continue;
      primitives.push({ ...base, id: newId(), kind: "area", name: `Область ${areaN}`, typeId: p.typeId, points: pts });
    } else if (p.kind === "line") {
      lineN += 1;
      const pts = detailLine(p.points.map(toChild), spec, lineN, warnings, p.name);
      if (pts.length < 2) continue;
      primitives.push({ ...base, id: newId(), kind: "line", name: `Линия ${lineN}`, typeId: p.typeId, points: pts });
    } else if (p.kind === "point") {
      pointN += 1;
      const c = toChild({ x: p.x, y: p.y });
      primitives.push({ ...base, id: newId(), kind: "point", name: `Точка ${pointN}`, typeId: p.typeId, x: c.x, y: c.y });
    }
    // Подписи родителя на баттл-карту не переносим (их место — родитель).
  }
  stats.parentAreas = areaN;
  stats.parentLines = lineN;
  stats.parentPoints = pointN;

  // 4. Маркеры-локации родителя внутри участка — переносим со сдвигом,
  //    targetMapId сохраняется (связь с исходной картой не теряется).
  const markers: LocationLinkEntity[] = [];
  for (const e of parentMap.entities) {
    if (e.x >= rect.x && e.x <= rect.x + rect.w && e.y >= rect.y && e.y <= rect.y + rect.h) {
      const c = toChild({ x: e.x, y: e.y });
      markers.push({
        ...e,
        id: `bm-${generationId}-${stats.markers}`,
        x: c.x,
        y: c.y,
        origin: "generated",
        generationId,
        updatedAt: nowIso,
      });
      stats.markers += 1;
    }
  }

  // 5. Пустое пространство — мелкая деталь через ядро итерации 3.
  if (spec.detail > 0) {
    const fill = generate({
      seed: `${spec.seed}::fill`,
      relief: 0.35 + spec.detail * 0.3,
      moisture: 0.5,
      temperature: 0,
      fluidLevel: 0.5,
      areaDensity: spec.detail * 0.5,
      lineDensity: spec.detail * 0.45,
      pointDensity: spec.detail * 0.35,
      detail: spec.detail,
      fieldScale: 1.2,
      bounds: { x: 0, y: 0, width: worldWidth, height: worldHeight },
      typeMapping: {
        area: spec.typeMapping.area,
        line: spec.typeMapping.line,
        point: spec.typeMapping.point,
        label: spec.typeMapping.point,
      },
      labels: { enabled: false },
    });
    stats.fillAreas = fill.stats.areas;
    stats.fillLines = fill.stats.lines;
    stats.fillPoints = fill.stats.points;
    for (const fp of fill.primitives) {
      // base после fp: даты и generationId — от спеки (детерминизм).
      primitives.push({ ...fp, ...base, id: newId(), name: fp.name });
    }
    warnings.push(...fill.warnings);
  }

  // 6. Лимит суммарного числа примитивов.
  if (primitives.length > MAX_BATTLE_PRIMITIVES) {
    warnings.push(
      `Лимит ${MAX_BATTLE_PRIMITIVES} примитивов: лишние (${primitives.length - MAX_BATTLE_PRIMITIVES}) отброшены`,
    );
    primitives.length = MAX_BATTLE_PRIMITIVES;
  }

  return { worldWidth, worldHeight, primitives, markers, stats, warnings };
}

/** Размер участка в единицах масштаба родителя (для проверки лимита). */
export function battleSizeInScaleUnits(spec: BattleFieldSpec, unitsPerCell: number | undefined): number {
  // Сторона в единицах масштаба — по ширине (квадратное поле считается по max).
  const scale = unitsPerCell && unitsPerCell > 0 ? unitsPerCell : 1;
  return Math.max(spec.size.width, spec.size.height) * scale;
}

/** Предупреждение о превышении базового размера (null — в пределах). */
export function battleSizeWarning(spec: BattleFieldSpec, unitsPerCell: number | undefined): string | null {
  const size = battleSizeInScaleUnits(spec, unitsPerCell);
  if (size > BASE_BATTLE_UNITS) {
    const km = (size / 1000).toFixed(1).replace(/\.0$/, "");
    const base = (BASE_BATTLE_UNITS / 1000).toFixed(0);
    return `Размер поля боя ${km} км превышает базовый ${base}×${base} км. Детализация больших участков даёт усреднённый результат.`;
  }
  return null;
}
