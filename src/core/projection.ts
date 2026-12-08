/**
 * Проекция карты для окна игрока (итерация 7, фаза 7.5; окно — итерация 8;
 * покусочная обрезка линий/областей — фикс F7, см. fogClip.ts).
 *
 * Видимость сущности для игрока = НЕ скрыта туманом нужной категории
 * И флаг «показывать игрокам» не снят. Скрытые сущности НЕ попадают в
 * проекцию вообще — ни геометрия, ни названия, ни заметки: фильтрация
 * выполняется здесь, в основном процессе, до передачи в окно игрока.
 * Чистые функции.
 */

import { fogHidesPoint } from "./fog";
import { clipByFogMask } from "./fogClip";
import { defaultTokenStates } from "./tokens";
import type { TokenEntity, TokenStateDef } from "./tokens";
import type { FogCategory, MapNode, Primitive } from "./types";

/** Категория тумана для вида примитива. */
export function fogCategoryOfPrimitive(kind: Primitive["kind"]): FogCategory {
  // Ландшафт — области; топография — линии, точки, подписи.
  return kind === "area" ? "landscape" : "topography";
}

/** Категория тумана для маркеров-локаций — интерактивные элементы. */
export const FOG_CATEGORY_MARKERS: FogCategory = "objects";

/** Видна ли примитив игроку: туман её категории + флаг playerVisible. */
export function primitiveVisibleToPlayer(map: MapNode, primitive: Primitive): boolean {
  if (primitive.playerVisible === false) return false;
  const category = fogCategoryOfPrimitive(primitive.kind);
  if (primitive.kind === "line" || primitive.kind === "area") {
    // Сущность видна, если хотя бы одна её точка раскрыта.
    return primitive.points.some((p) => !fogHidesPoint(map.fog, category, p.x, p.y));
  }
  return !fogHidesPoint(map.fog, category, primitive.x, primitive.y);
}

/**
 * Примитив для окна игрока с покусочной обрезкой туманом (фикс F7).
 * line/area режутся маской своей категории: в проекцию попадают только
 * раскрытые фрагменты; скрытая геометрия процесс мастера не покидает.
 * Первый фрагмент сохраняет исходный id (стабильность для тестов и
 * обновлений), остальные получают суффикс "#i". point/label атомарны.
 * Пустой массив — примитив полностью скрыт или playerVisible=false.
 */
export function clipPrimitiveForPlayer(map: MapNode, primitive: Primitive): Primitive[] {
  if (primitive.playerVisible === false) return [];
  const category = fogCategoryOfPrimitive(primitive.kind);
  if (primitive.kind === "line" || primitive.kind === "area") {
    const mask = map.fog?.[category];
    const result = clipByFogMask(primitive.kind, primitive.points, mask);
    if (result.kind === "hidden") return [];
    if (result.kind === "whole") return [primitive];
    const minPoints = primitive.kind === "area" ? 3 : 2;
    const fragments = result.fragments.filter((pts) => pts.length >= minPoints);
    return fragments.map((pts, i) => ({
      ...primitive,
      id: i === 0 ? primitive.id : `${primitive.id}#${i}`,
      points: pts,
    }));
  }
  return fogHidesPoint(map.fog, category, primitive.x, primitive.y) ? [] : [primitive];
}

/** Виден ли маркер игроку. */
export function markerVisibleToPlayer(map: MapNode, x: number, y: number, playerVisible?: boolean): boolean {
  if (playerVisible === false) return false;
  return !fogHidesPoint(map.fog, FOG_CATEGORY_MARKERS, x, y);
}

/** Виден ли токен игроку: туман «интерактивные» + флаг (итерация 10). */
export function tokenVisibleToPlayer(map: MapNode, token: TokenEntity): boolean {
  return markerVisibleToPlayer(map, token.x, token.y, token.playerVisible);
}

/** Токен в проекции: полная информация для рендера, без служебных полей. */
export interface PlayerToken {
  id: string;
  x: number;
  y: number;
  name: string;
  spec: TokenEntity["spec"];
  stateId: string;
  rotation: number;
  sizeCells: number;
  /** Диаметр основания в мировых единицах (размер × клетка сетки). */
  worldDiameter: number;
  /** Стек (итерация 13): >1 — бейдж с числом. */
  count: number;
  /** Подпись на холсте (итерация 13). */
  labelShow: boolean;
  labelPos: "above" | "below";
  labelSize: number;
  state: TokenStateDef | undefined;
}

export interface PlayerProjection {
  id: string;
  name: string;
  primitives: Primitive[];
  markers: {
    id: string;
    x: number;
    y: number;
    label: string;
    targetMapId: string;
    labelShow: boolean;
    labelPos: "above" | "below";
    labelSize: number;
  }[];
  tokens: PlayerToken[];
  /**
   * Подложка для игрока (итерация 17.1): передаётся ТОЛЬКО когда у
   * подложки включён флаг «показывать игрокам»; растр уже обработан
   * мастером (туман «ландшафт» затемнён) — вставляется через параметр.
   */
  underlay?: PlayerUnderlay;
}

/** Подложка, готовая для окна игрока (туман уже применён к растру). */
export interface PlayerUnderlay {
  dataUrl: string;
  x: number;
  y: number;
  worldWidth: number;
  worldHeight: number;
}

/**
 * Строит проекцию карты для игрока: только раскрытые туманом и явно
 * разрешённые сущности. Заметки (note) в проекцию не входят вовсе.
 * Линии и области обрезаются туманом покусочно (фикс F7): скрытая
 * геометрия в проекцию не попадает вообще.
 * Состояния токенов передаются с проектом: без них — только базовые.
 */
export function projectForPlayer(
  map: MapNode,
  tokenStates: TokenStateDef[] = defaultTokenStates(),
  opts?: { playerUnderlay?: PlayerUnderlay },
): PlayerProjection {
  const stateById = new Map<string, TokenStateDef>(tokenStates.map((s) => [s.id, s]));
  return {
    id: map.id,
    name: map.name,
    ...(opts?.playerUnderlay && map.underlay?.playerVisible === true
      ? { underlay: opts.playerUnderlay }
      : null),
    primitives: map.primitives.flatMap((p) => clipPrimitiveForPlayer(map, p)),
    markers: map.entities
      .filter((e) => markerVisibleToPlayer(map, e.x, e.y, e.playerVisible))
      .map((e) => ({
        id: e.id,
        x: e.x,
        y: e.y,
        label: e.label,
        targetMapId: e.targetMapId,
        labelShow: e.labelShow !== false,
        labelPos: (e.labelPos === "below" ? "below" : "above") as "above" | "below",
        labelSize: typeof e.labelSize === "number" ? e.labelSize : 12,
      })),
    tokens: (map.tokens ?? [])
      .filter((t) => tokenVisibleToPlayer(map, t))
      .map((t) => ({
        id: t.id,
        x: t.x,
        y: t.y,
        name: t.name,
        spec: t.spec,
        stateId: t.stateId,
        rotation: t.rotation,
        sizeCells: t.sizeCells,
        worldDiameter: t.sizeCells * (map.grid?.size ?? 40),
        count: Math.max(1, Math.round(t.count ?? 1)),
        labelShow: t.labelShow !== false,
        labelPos: (t.labelPos === "below" ? "below" : "above") as "above" | "below",
        labelSize: typeof t.labelSize === "number" ? t.labelSize : 11,
        state: stateById.get(t.stateId),
      })),
  };
}
