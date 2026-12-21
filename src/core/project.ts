import {
  PROJECT_FORMAT,
  PROJECT_VERSION,
  type ArchivedMarker,
  type BattleFieldSpec,
  type EntityId,
  type FogState,
  type LegendShape,
  type LegendType,
  type LinePrimitive,
  type LocationLinkEntity,
  type MapGeneration,
  type GridSettings,
  type MapId,
  type MapNode,
  type MapScale,
  type MapView,
  type PhysicalMapSize,
  type PointPrimitive,
  type UnderlaySettings,
  type Primitive,
  type PrimitiveKind,
  type Project,
  type Rect,
  type Vec2,
} from "./types";
import { inheritPhysicalSize, tryValidatePhysicalSize } from "./physicalSize";
import { tryValidatePregen } from "./pregen/persist";
import { generate } from "./generation/generate";
import { generateBattleField } from "./generation/battleDetail";
import { hashSeed } from "./generation/rng";
import { generateStructure } from "./generation/structure/generateStructure";
import { emptyFog } from "./fog";
import { defaultGridSettings, tryValidateGrid } from "./grid";
import { tryValidateIconId } from "./icons";
import {
  normalizeTokenStates,
  tryValidateTokenEntity,
  type TokenEntity,
  type TokenSpec,
  type TokenStateDef,
} from "./tokens";
import { nameFor, validateSettingProfile } from "./profiles";

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export const ROOT_MAP_NAME = "Глобальная карта";
export const NEW_LOCATION_NAME = "Новая локация";

function newId(): string {
  return crypto.randomUUID();
}

function now(): string {
  return new Date().toISOString();
}

function touch(project: Project): Project {
  return { ...project, updatedAt: now() };
}

export function createMap(name: string, parentId: MapId | null): MapNode {
  const ts = now();
  return {
    id: newId(),
    name,
    parentId,
    entities: [],
    primitives: [],
    createdAt: ts,
    updatedAt: ts,
  };
}

export function createProject(title = "Новый проект"): Project {
  const root = createMap(ROOT_MAP_NAME, null);
  const ts = now();
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    id: newId(),
    title,
    rootMapId: root.id,
    maps: { [root.id]: root },
    markerArchive: [],
    legend: createDefaultLegend(),
    createdAt: ts,
    updatedAt: ts,
  };
}

export interface AddLocationResult {
  project: Project;
  mapId: MapId;
  entityId: EntityId;
}

export function addLocation(
  project: Project,
  parentMapId: MapId,
  x: number,
  y: number,
): AddLocationResult {
  const parent = project.maps[parentMapId];
  if (!parent) throw new Error("Карта не найдена");
  const ts = now();
  const child: MapNode = {
    id: newId(),
    name: NEW_LOCATION_NAME,
    parentId: parentMapId,
    entities: [],
    primitives: [],
    createdAt: ts,
    updatedAt: ts,
  };
  const entity: LocationLinkEntity = {
    id: newId(),
    kind: "location-link",
    x,
    y,
    label: NEW_LOCATION_NAME,
    targetMapId: child.id,
    createdAt: ts,
    updatedAt: ts,
  };
  const updatedParent: MapNode = {
    ...parent,
    entities: [...parent.entities, entity],
    updatedAt: ts,
  };
  return {
    project: touch({
      ...project,
      maps: { ...project.maps, [parentMapId]: updatedParent, [child.id]: child },
    }),
    mapId: child.id,
    entityId: entity.id,
  };
}

export function renameMap(project: Project, mapId: MapId, name: string): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const trimmed = name.trim();
  if (!trimmed || trimmed === map.name) return project;
  const ts = now();
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: { ...map, name: trimmed, updatedAt: ts },
    },
  });
}

export function renameMarker(
  project: Project,
  mapId: MapId,
  entityId: EntityId,
  label: string,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const trimmed = label.trim();
  if (!trimmed) return project;
  const ts = now();
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: {
        ...map,
        updatedAt: ts,
        entities: map.entities.map((e) => {
          if (e.id !== entityId) return e;
          // Переименованный сгенерированный маркер выходит из-под
          // управления генерации и переживёт перегенерацию.
          const renamed = e.origin === "generated" && trimmed !== e.label;
          return {
            ...e,
            label: trimmed,
            updatedAt: ts,
            ...(renamed ? { origin: "manual" as const } : null),
          };
        }),
      },
    },
  });
}

/** Задаёт маркеру вид локации из профиля (итерация 5). */
export function setMarkerKind(
  project: Project,
  mapId: MapId,
  entityId: EntityId,
  kindId: string | undefined,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const ts = now();
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: {
        ...map,
        updatedAt: ts,
        entities: map.entities.map((e) =>
          e.id === entityId
            ? {
                ...e,
                kindId,
                updatedAt: ts,
                ...(e.origin === "generated" ? { origin: "manual" as const } : null),
              }
            : e,
        ),
      },
    },
  });
}

/**
 * Флаг «показывать игрокам» у маркера (итерация 8). Скрытый от игрока
 * маркер не попадает в проекцию окна игрока, но остаётся у мастера.
 */
export function setMarkerPlayerVisible(
  project: Project,
  mapId: MapId,
  entityId: EntityId,
  visible: boolean,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const ts = now();
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: {
        ...map,
        updatedAt: ts,
        entities: map.entities.map((e) =>
          e.id === entityId ? { ...e, playerVisible: visible ? undefined : false, updatedAt: ts } : e,
        ),
      },
    },
  });
}

export function moveMarker(
  project: Project,
  mapId: MapId,
  entityId: EntityId,
  x: number,
  y: number,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const ts = now();
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: {
        ...map,
        updatedAt: ts,
        entities: map.entities.map((e) =>
          e.id === entityId ? { ...e, x, y, updatedAt: ts } : e,
        ),
      },
    },
  });
}

/**
 * Удаляет маркер с карты. Связанная карта не удаляется —
 * маркер переносится в архив, откуда его можно восстановить.
 */
export function deleteMarker(project: Project, mapId: MapId, entityId: EntityId): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const entity = map.entities.find((e) => e.id === entityId);
  if (!entity) throw new Error("Маркер не найден");
  const ts = now();
  const archived: ArchivedMarker = {
    entity: { ...entity },
    sourceMapId: mapId,
    archivedAt: ts,
  };
  return touch({
    ...project,
    markerArchive: [...project.markerArchive, archived],
    maps: {
      ...project.maps,
      [mapId]: {
        ...map,
        updatedAt: ts,
        entities: map.entities.filter((e) => e.id !== entityId),
      },
    },
  });
}

export interface RestoreMarkerResult {
  project: Project;
  mapId: MapId;
  entityId: EntityId;
}

/**
 * Вставляет маркер обратно на карту-источник: прежние координаты
 * и связь с целевой картой. Используется и архивом удалённых
 * маркеров (1.5.1), и восстановлением из записи истории (1.5.2).
 * Бросает Error с понятным сообщением, если восстановить невозможно;
 * проект при этом не изменяется.
 */
export function restoreMarkerEntity(
  project: Project,
  sourceMapId: MapId,
  entity: LocationLinkEntity,
): RestoreMarkerResult {
  const source = project.maps[sourceMapId];
  if (!source) {
    throw new Error("Нельзя восстановить: карта, на которой стоял маркер, удалена из проекта");
  }
  if (!project.maps[entity.targetMapId]) {
    throw new Error(`Нельзя восстановить «${entity.label}»: связанная карта удалена из проекта`);
  }
  if (source.entities.some((e) => e.id === entity.id)) {
    throw new Error("Такой маркер уже существует на карте");
  }

  const ts = now();
  const restored: LocationLinkEntity = { ...entity, updatedAt: ts };
  return {
    project: touch({
      ...project,
      maps: {
        ...project.maps,
        [sourceMapId]: {
          ...source,
          updatedAt: ts,
          entities: [...source.entities, restored],
        },
      },
    }),
    mapId: sourceMapId,
    entityId: restored.id,
  };
}

/**
 * Восстанавливает маркер из архива удалённых маркеров (1.5.1).
 */
export function restoreMarker(project: Project, archivedEntityId: EntityId): RestoreMarkerResult {
  const index = project.markerArchive.findIndex((a) => a.entity.id === archivedEntityId);
  if (index < 0) throw new Error("Маркер не найден в архиве");
  const entry = project.markerArchive[index];

  const result = restoreMarkerEntity(project, entry.sourceMapId, entry.entity);
  return {
    ...result,
    project: touch({
      ...result.project,
      markerArchive: result.project.markerArchive.filter((_, i) => i !== index),
    }),
  };
}

/**
 * Восстанавливает маркер по записи истории (restoreInfo записи
 * marker.deleted, 1.5.2). В отличие от голого restoreMarkerEntity,
 * убирает маркер из архива удалённых, если он там ещё числится, —
 * иначе один и тот же маркер можно было бы восстановить дважды
 * (и из истории, и из архива).
 */
export function restoreMarkerFromRecord(
  project: Project,
  sourceMapId: MapId,
  entity: LocationLinkEntity,
): RestoreMarkerResult {
  const result = restoreMarkerEntity(project, sourceMapId, entity);
  if (!result.project.markerArchive.some((a) => a.entity.id === entity.id)) {
    return result;
  }
  return {
    ...result,
    project: touch({
      ...result.project,
      markerArchive: result.project.markerArchive.filter((a) => a.entity.id !== entity.id),
    }),
  };
}

/**
 * Удаляет запись из архива удалённых маркеров без восстановления
 * маркера. Сам маркер при этом не возвращается на карту.
 */
export function deleteArchivedMarker(project: Project, archivedEntityId: EntityId): Project {
  if (!project.markerArchive.some((a) => a.entity.id === archivedEntityId)) {
    throw new Error("Запись не найдена в архиве");
  }
  return touch({
    ...project,
    markerArchive: project.markerArchive.filter((a) => a.entity.id !== archivedEntityId),
  });
}

/** Полностью очищает архив удалённых маркеров. */
export function clearMarkerArchive(project: Project): Project {
  if (project.markerArchive.length === 0) return project;
  return touch({ ...project, markerArchive: [] });
}

export function deleteMap(project: Project, mapId: MapId): Project {
  if (mapId === project.rootMapId) throw new Error("Корневую карту нельзя удалить");
  if (!project.maps[mapId]) return project;

  const removedIds = collectDescendants(project.maps, mapId);
  const maps: Record<MapId, MapNode> = {};
  for (const [id, map] of Object.entries(project.maps)) {
    if (removedIds.has(id)) continue;
    // Удаляем маркеры-ссылки на удалённые карты — проект не должен ломаться.
    const entities = map.entities.filter((e) => !removedIds.has(e.targetMapId));
    maps[id] = entities.length === map.entities.length ? map : { ...map, entities };
  }
  return touch({ ...project, maps });
}

export function setMapScale(
  project: Project,
  mapId: MapId,
  scale: MapScale | undefined,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  return touch({
    ...project,
    maps: { ...project.maps, [mapId]: { ...map, scale, updatedAt: now() } },
  });
}

/** Установка или удаление (undefined) физического размера карты (фикс F6). */
export function setMapPhysicalSize(
  project: Project,
  mapId: MapId,
  physicalSize: PhysicalMapSize | undefined,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  return touch({
    ...project,
    maps: { ...project.maps, [mapId]: { ...map, physicalSize, updatedAt: now() } },
  });
}

function bboxOfPoints(points: Vec2[]): { minX: number; minY: number; maxX: number; maxY: number } {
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

/** Сетка карты (итерация 9): undefined выключает и удаляет настройки. */
export function setMapGrid(
  project: Project,
  mapId: MapId,
  grid: GridSettings | undefined,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  return touch({
    ...project,
    maps: { ...project.maps, [mapId]: { ...map, grid, updatedAt: now() } },
  });
}

/* ---------- Подложка (итерация 11) ---------- */

/**
 * Мировые размеры подложки (фикс F5): высота — явный worldHeight либо
 * вычисляется из пропорций картинки (миграция старых подложек).
 * Единственный источник этой формулы — используй во всех рендерах и
 * пересчётах вместо ручного worldWidth*naturalHeight/naturalWidth.
 */
export function underlayWorldSize(
  u: Pick<UnderlaySettings, "worldWidth" | "worldHeight" | "naturalWidth" | "naturalHeight">,
): { width: number; height: number } {
  const height =
    typeof u.worldHeight === "number" && Number.isFinite(u.worldHeight) && u.worldHeight > 0
      ? u.worldHeight
      : (u.worldWidth * u.naturalHeight) / Math.max(1, u.naturalWidth);
  return { width: u.worldWidth, height };
}

/**
 * Растяжение подложки на область с полем по краям (фикс F5, «На всю карту»).
 * keepAspect=true — покрытие области по большей стороне с сохранением
 * пропорций и центрированием (worldHeight не задаётся: остаётся «по
 * пропорциям»); keepAspect=false — точное растягивание по обеим осям.
 * padRatio — поле от размеров области с каждой стороны (0.1 = 10%).
 */
export function fitUnderlayRect(
  underlay: Pick<UnderlaySettings, "naturalWidth" | "naturalHeight">,
  rect: { x: number; y: number; width: number; height: number },
  keepAspect: boolean,
  padRatio = 0.1,
): Pick<UnderlaySettings, "x" | "y" | "worldWidth"> & Partial<Pick<UnderlaySettings, "worldHeight">> {
  const w = Math.max(10, rect.width * (1 + padRatio * 2));
  const h = Math.max(10, rect.height * (1 + padRatio * 2));
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  if (keepAspect) {
    const aspect = underlay.naturalWidth / Math.max(1, underlay.naturalHeight);
    const worldWidth = Math.max(w, h * aspect);
    const worldHeight = worldWidth / aspect;
    return { x: cx - worldWidth / 2, y: cy - worldHeight / 2, worldWidth };
  }
  return { x: cx - w / 2, y: cy - h / 2, worldWidth: w, worldHeight: h };
}

/** Толерантная валидация подложки: битые данные отбрасываются. */
export function tryValidateUnderlay(raw: unknown): UnderlaySettings | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const u = raw as Record<string, unknown>;
  if (typeof u.dataUrl !== "string" || !u.dataUrl.startsWith("data:image/")) return undefined;
  const nw = typeof u.naturalWidth === "number" && Number.isFinite(u.naturalWidth) && u.naturalWidth > 0 ? u.naturalWidth : 0;
  const nh = typeof u.naturalHeight === "number" && Number.isFinite(u.naturalHeight) && u.naturalHeight > 0 ? u.naturalHeight : 0;
  if (nw === 0 || nh === 0) return undefined;
  const num = (v: unknown, fb: number, min: number, max: number) => {
    const n = typeof v === "number" && Number.isFinite(v) ? v : fb;
    return Math.max(min, Math.min(max, n));
  };
  return {
    dataUrl: u.dataUrl,
    name: typeof u.name === "string" && u.name ? u.name : "подложка",
    naturalWidth: nw,
    naturalHeight: nh,
    opacity: num(u.opacity, 0.5, 0.05, 1),
    visible: u.visible !== false,
    ...(u.playerVisible === true ? { playerVisible: true } : null),
    x: num(u.x, 0, -1e9, 1e9),
    y: num(u.y, 0, -1e9, 1e9),
    worldWidth: num(u.worldWidth, 800, 10, 100000),
    ...(typeof u.worldHeight === "number" && Number.isFinite(u.worldHeight)
      ? { worldHeight: num(u.worldHeight, 800, 10, 100000) }
      : null),
    createdAt: typeof u.createdAt === "string" ? u.createdAt : now(),
    updatedAt: typeof u.updatedAt === "string" ? u.updatedAt : now(),
  };
}

/** Установка или удаление (undefined) подложки карты. */
export function setMapUnderlay(
  project: Project,
  mapId: MapId,
  underlay: UnderlaySettings | undefined,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  return touch({
    ...project,
    maps: { ...project.maps, [mapId]: { ...map, underlay, updatedAt: now() } },
  });
}

export type UnderlayPatch = Partial<
  Pick<UnderlaySettings, "opacity" | "visible" | "x" | "y" | "worldWidth" | "worldHeight" | "name">
>;

export function updateMapUnderlay(
  project: Project,
  mapId: MapId,
  patch: UnderlayPatch,
): Project {
  const map = project.maps[mapId];
  if (!map?.underlay) throw new Error("Подложка не задана");
  const clean: UnderlayPatch = { ...patch };
  if (clean.opacity !== undefined) {
    clean.opacity = Math.max(0.05, Math.min(1, Number(clean.opacity) || 0.5));
  }
  if (clean.worldWidth !== undefined) {
    clean.worldWidth = Math.max(10, Math.min(100000, Number(clean.worldWidth) || 800));
  }
  if (clean.worldHeight !== undefined) {
    clean.worldHeight = Math.max(10, Math.min(100000, Number(clean.worldHeight) || 800));
  }
  const next: UnderlaySettings = { ...map.underlay, ...clean, updatedAt: now() };
  // Пропорции: явный undefined означает «снова высота из пропорций» —
  // ключ удаляем, а не храним undefined (миграция F5).
  if (patch.worldHeight === undefined && "worldHeight" in patch) {
    delete next.worldHeight;
  }
  return touch({
    ...project,
    maps: { ...project.maps, [mapId]: { ...map, underlay: next, updatedAt: now() } },
  });
}

/** Пакетное добавление примитивов (векторизация подложки) — одна запись истории. */
export function addPrimitives(
  project: Project,
  mapId: MapId,
  primitives: Primitive[],
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  if (primitives.length === 0) return project;
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: { ...map, primitives: [...map.primitives, ...primitives], updatedAt: now() },
    },
  });
}

/** Тип легенды для контуров схемы: ищем по имени или создаём нейтральный. */
export function ensureSchemeContourType(project: Project): { project: Project; typeId: string } {  const existing = project.legend.find((t) => t.shape === "line" && t.name === "Контур схемы");
  if (existing) return { project, typeId: existing.id };
  const ts = now();
  const type: LegendType = {
    id: newId(),
    name: "Контур схемы",
    category: "",
    shape: "line",
    color: "#9aa3b2",
    opacity: 0.9,
    strokeWidth: 1.5,
    strokeStyle: "solid",
    visible: true,
    isBuiltin: false,
    createdAt: ts,
    updatedAt: ts,
  };
  return {
    project: touch({ ...project, legend: [...project.legend, type] }),
    typeId: type.id,
  };
}

/* ---------- Конвертация региона в баттл-сцену (итерация 9.4) ---------- */

export interface RegionContents {
  /** Примитивы, чей ограничивающий прямоугольник полностью внутри региона. */
  primitives: Primitive[];
  /** Маркеры-локации внутри региона. */
  markers: LocationLinkEntity[];
}

/**
 * Что попадёт в баттл-сцену. Чистый подсчёт — для подтверждения
 * с точными числами до применения операции.
 */
export function countRegionContents(map: MapNode, rect: Rect): RegionContents {
  const inside = (p: Vec2) =>
    p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height;
  const primitives = map.primitives.filter((p) => {
    if (p.kind === "point" || p.kind === "label") return inside({ x: p.x, y: p.y });
    const box = bboxOfPoints(p.points);
    return (
      box.minX >= rect.x &&
      box.maxX <= rect.x + rect.width &&
      box.minY >= rect.y &&
      box.maxY <= rect.y + rect.height
    );
  });
  const markers = map.entities.filter((e) => inside({ x: e.x, y: e.y }));
  return { primitives, markers };
}

export interface BattleConversionResult {
  project: Project;
  /** Созданная баттл-карта. */
  mapId: MapId;
  /** Маркер на исходной карте, ведущий в баттл-сцену. */
  entityId: EntityId;
  copiedPrimitives: number;
  copiedMarkers: number;
}

/**
 * Разворачивает прямоугольник региона в отдельную дочернюю карту-сцену.
 * Исходная карта не изменяется (кроме добавления маркера-ссылки):
 * примитивы и маркеры КОПИРУЮТСЯ со сдвигом координат. Копии сохраняют
 * origin/locked, так что ручная работа остаётся ручной. Сетка на новой
 * карте включается автоматически.
 */
export function convertRegionToBattleMap(
  project: Project,
  sourceMapId: MapId,
  rect: Rect,
): BattleConversionResult {
  const source = project.maps[sourceMapId];
  if (!source) throw new Error("Карта не найдена");
  if (rect.width < 1 || rect.height < 1) {
    throw new Error("Область слишком мала для баттл-сцены");
  }
  const ts = now();
  const contents = countRegionContents(source, rect);

  const grid = defaultGridSettings();
  const child: MapNode = {
    id: newId(),
    name: `${source.name} — сцена`,
    parentId: sourceMapId,
    // Масштаб наследуется: «единицы на клетку» рулетки сохраняются.
    scale: source.scale ? { ...source.scale } : undefined,
    // Фикс F6: физический размер наследуется пропорционально региону.
    ...(source.physicalSize
      ? { physicalSize: inheritPhysicalSize(source.physicalSize, rect) }
      : null),
    grid,
    entities: [],
    primitives: [],
    createdAt: ts,
    updatedAt: ts,
  };

  const shift = (p: Vec2): Vec2 => ({ x: p.x - rect.x, y: p.y - rect.y });
  const copiedPrimitives: Primitive[] = contents.primitives.map((p) => {
    const base = {
      ...p,
      id: newId(),
      createdAt: ts,
      updatedAt: ts,
    };
    if (p.kind === "point" || p.kind === "label") {
      const c = shift({ x: p.x, y: p.y });
      return { ...base, x: c.x, y: c.y };
    }
    return { ...base, points: p.points.map(shift) };
  });
  child.primitives = copiedPrimitives;

  const copiedMarkers: LocationLinkEntity[] = contents.markers.map((e) => {
    const c = shift({ x: e.x, y: e.y });
    return { ...e, id: newId(), x: c.x, y: c.y, createdAt: ts, updatedAt: ts };
  });
  child.entities = copiedMarkers;

  // Маркер-ссылка на исходной карте — в центре региона.
  const link: LocationLinkEntity = {
    id: newId(),
    kind: "location-link",
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
    label: child.name,
    targetMapId: child.id,
    createdAt: ts,
    updatedAt: ts,
  };
  const updatedSource: MapNode = {
    ...source,
    entities: [...source.entities, link],
    updatedAt: ts,
  };

  return {
    project: touch({
      ...project,
      maps: {
        ...project.maps,
        [sourceMapId]: updatedSource,
        [child.id]: child,
      },
    }),
    mapId: child.id,
    entityId: link.id,
    copiedPrimitives: copiedPrimitives.length,
    copiedMarkers: copiedMarkers.length,
  };
}

/* ---------- Генеративное поле боя (итерация 12) ---------- */

/** Толерантная валидация применения поля боя: битая спека отбрасывается. */
export function tryValidateBattleApplication(raw: unknown): import("./types").BattleApplication | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const b = raw as Record<string, unknown>;
  if (typeof b.generationId !== "string" || !b.generationId) return undefined;
  if (typeof b.appliedAt !== "string" || !isIsoDate(b.appliedAt)) return undefined;
  const s = b.spec;
  if (typeof s !== "object" || s === null) return undefined;
  const sp = s as Record<string, unknown>;
  const num = (v: unknown, fb: number, min: number, max: number) => {
    const n = typeof v === "number" && Number.isFinite(v) ? v : fb;
    return Math.max(min, Math.min(max, n));
  };
  const center =
    typeof sp.center === "object" && sp.center !== null
      ? (sp.center as Record<string, unknown>)
      : {};
  const size =
    typeof sp.size === "object" && sp.size !== null
      ? (sp.size as Record<string, unknown>)
      : {};
  const tm =
    typeof sp.typeMapping === "object" && sp.typeMapping !== null
      ? (sp.typeMapping as Record<string, unknown>)
      : {};
  const str = (v: unknown) => (typeof v === "string" && v ? v : "");
  return {
    generationId: b.generationId,
    appliedAt: b.appliedAt,
    spec: {
      center: { x: num(center.x, 0, -1e9, 1e9), y: num(center.y, 0, -1e9, 1e9) },
      size: {
        width: num(size.width, 100, 1, 1e7),
        height: num(size.height, 100, 1, 1e7),
      },
      targetUnitsPerCell: num(sp.targetUnitsPerCell, 5, 0.001, 1e6),
      seed: str(sp.seed),
      detail: num(sp.detail, 0.5, 0, 1),
      typeMapping: {
        area: str(tm.area),
        line: str(tm.line),
        point: str(tm.point),
      },
    },
  };
}

export interface CreateBattleFieldResult {
  project: Project;
  mapId: MapId;
  entityId: EntityId;
  stats: import("./generation/battleDetail").BattleFieldStats;
  warnings: string[];
}

/**
 * Создаёт дочернюю карту-поле боя: участок родителя генерируется
 * (виртуальное увеличение), родитель не изменяется (кроме маркера-ссылки).
 * Одна транзакция — одна запись истории.
 */
export function createBattleFieldMap(
  project: Project,
  parentMapId: MapId,
  spec: BattleFieldSpec,
  nowIso: string = now(),
): CreateBattleFieldResult {
  const parent = project.maps[parentMapId];
  if (!parent) throw new Error("Карта не найдена");
  if (spec.size.width < 1 || spec.size.height < 1) {
    throw new Error("Размер поля боя слишком мал");
  }
  const result = generateBattleField(spec, parent, nowIso);
  const generationId = result.primitives[0]?.generationId ?? `bf-${hashSeed(spec.seed).toString(36)}`;
  const ts = nowIso;

  const child: MapNode = {
    id: newId(),
    name: `${parent.name} — поле боя`,
    parentId: parentMapId,
    scale: { enabled: true, unitsPerCell: spec.targetUnitsPerCell },
    grid: { ...defaultGridSettings(), type: "square" },
    entities: result.markers,
    primitives: result.primitives,
    battle: { spec, generationId, appliedAt: ts },
    createdAt: ts,
    updatedAt: ts,
  };

  const link: LocationLinkEntity = {
    id: newId(),
    kind: "location-link",
    x: spec.center.x,
    y: spec.center.y,
    label: child.name,
    targetMapId: child.id,
    createdAt: ts,
    updatedAt: ts,
  };
  const updatedParent: MapNode = {
    ...parent,
    entities: [...parent.entities, link],
    updatedAt: ts,
  };

  return {
    project: touch({
      ...project,
      maps: { ...project.maps, [parentMapId]: updatedParent, [child.id]: child },
    }),
    mapId: child.id,
    entityId: link.id,
    stats: result.stats,
    warnings: result.warnings,
  };
}

/**
 * Перегенерация поля боя: заменяет только примитивы и маркеры с
 * origin='generated' и текущим generationId карты. Ручные и
 * заблокированные объекты не трогаются никогда.
 */
export function regenerateBattleField(project: Project, mapId: MapId): CreateBattleFieldResult {
  const map = project.maps[mapId];
  if (!map?.battle) throw new Error("Поле боя не задано на этой карте");
  const parent = map.parentId ? project.maps[map.parentId] : null;
  if (!parent) throw new Error("Родительская карта не найдена");
  const spec = map.battle.spec;
  const result = generateBattleField(spec, parent);
  const generationId = map.battle.generationId;
  const ts = now();

  const keptPrimitives = map.primitives.filter(
    (p) => !(p.origin === "generated" && p.generationId === generationId && !p.locked),
  );
  const keptMarkers = map.entities.filter(
    (e) => !(e.origin === "generated" && e.generationId === generationId),
  );

  const updated: MapNode = {
    ...map,
    primitives: [...keptPrimitives, ...result.primitives],
    entities: [...keptMarkers, ...result.markers],
    battle: { spec, generationId, appliedAt: ts },
    updatedAt: ts,
  };
  return {
    project: touch({ ...project, maps: { ...project.maps, [mapId]: updated } }),
    mapId,
    entityId: keptMarkers[0]?.id ?? map.entities[0]?.id ?? "",
    stats: result.stats,
    warnings: result.warnings,
  };
}

/* ---------- Токены (итерация 10) ---------- */

function tokensOf(map: MapNode): TokenEntity[] {
  return map.tokens ?? [];
}

function replaceToken(
  project: Project,
  mapId: MapId,
  tokens: TokenEntity[],
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  return touch({
    ...project,
    maps: { ...project.maps, [mapId]: { ...map, tokens, updatedAt: now() } },
  });
}

export interface AddTokenResult {
  project: Project;
  tokenId: EntityId;
}

/** Постановка токена на карту. Спека копируется в сущность (снапшот). */
export function addToken(
  project: Project,
  mapId: MapId,
  spec: TokenSpec,
  x: number,
  y: number,
): AddTokenResult {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const ts = now();
  const token: TokenEntity = {
    id: newId(),
    kind: "token",
    name: spec.name,
    spec: { ...spec, palette: { ...spec.palette } },
    stateId: "stand",
    x,
    y,
    rotation: 0,
    sizeCells: 1,
    locked: false,
    createdAt: ts,
    updatedAt: ts,
  };
  return {
    project: replaceToken(project, mapId, [...tokensOf(map), token]),
    tokenId: token.id,
  };
}

export function moveToken(
  project: Project,
  mapId: MapId,
  tokenId: EntityId,
  x: number,
  y: number,
): Project {
  const map = project.maps[mapId];
  const token = map && tokensOf(map).find((t) => t.id === tokenId);
  if (!map || !token) throw new Error("Токен не найден");
  if (token.locked) throw new Error("Токен заблокирован");
  return replaceToken(
    project,
    mapId,
    tokensOf(map).map((t) => (t.id === tokenId ? { ...t, x, y, updatedAt: now() } : t)),
  );
}

export type TokenPatch = Partial<
  Pick<
    TokenEntity,
    | "name"
    | "stateId"
    | "rotation"
    | "sizeCells"
    | "count"
    | "labelShow"
    | "labelPos"
    | "labelSize"
    | "playerVisible"
    | "locked"
  >
>;

export function updateToken(
  project: Project,
  mapId: MapId,
  tokenId: EntityId,
  patch: TokenPatch,
): Project {
  const map = project.maps[mapId];
  const token = map && tokensOf(map).find((t) => t.id === tokenId);
  if (!map || !token) throw new Error("Токен не найден");
  // Заблокированный токен нельзя править, кроме самой блокировки.
  if (token.locked && (patch.locked === undefined || Object.keys(patch).length > 1)) {
    throw new Error("Токен заблокирован");
  }
  const clean: TokenPatch = { ...patch };
  if (clean.rotation !== undefined) {
    clean.rotation = Math.max(-3600, Math.min(3600, Number(clean.rotation) || 0));
  }
  if (clean.sizeCells !== undefined) {
    clean.sizeCells = Math.max(0.5, Math.min(20, Number(clean.sizeCells) || 1));
  }
  if (clean.count !== undefined) {
    clean.count = Math.max(1, Math.min(999, Math.round(Number(clean.count) || 1)));
  }
  if (clean.labelSize !== undefined) {
    clean.labelSize = Math.max(8, Math.min(32, Number(clean.labelSize) || 12));
  }
  if (clean.labelPos !== undefined && clean.labelPos !== "below") {
    clean.labelPos = "above";
  }
  return replaceToken(
    project,
    mapId,
    tokensOf(map).map((t) => (t.id === tokenId ? { ...t, ...clean, updatedAt: now() } : t)),
  );
}

/**
 * Развернуть стек: токен с count=N заменяется N отдельными экземплярами.
 * Раскладка: по клеткам сетки при включённом снапе, компактной решёткой
 * рядом — без него. Одна запись истории.
 */
export function splitTokenStack(
  project: Project,
  mapId: MapId,
  tokenId: EntityId,
): { project: Project; createdIds: EntityId[] } {
  const map = project.maps[mapId];
  const token = map && tokensOf(map).find((t) => t.id === tokenId);
  if (!map || !token) throw new Error("Токен не найден");
  const n = Math.max(1, Math.min(999, Math.round(token.count ?? 1)));
  if (n <= 1) throw new Error("Стек из одного токена разворачивать нечего");
  const ts = now();
  const snap = map.grid?.enabled && map.grid.snap;
  const step = snap && map.grid ? map.grid.size : Math.max(16, token.sizeCells * (map.grid?.size ?? 40) * 1.1);
  // Спиральные смещения: первый экземпляр остаётся на месте стека.
  const offsets: { dx: number; dy: number }[] = [{ dx: 0, dy: 0 }];
  for (let r = 1; offsets.length < n; r += 1) {
    for (let dy = -r; dy <= r && offsets.length < n; dy += 1) {
      for (let dx = -r; dx <= r && offsets.length < n; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        offsets.push({ dx: dx * step, dy: dy * step });
      }
    }
  }
  const created: TokenEntity[] = offsets.slice(0, n).map((o, i) => ({
    ...token,
    id: i === 0 ? token.id : newId(),
    x: token.x + o.dx,
    y: token.y + o.dy,
    count: 1,
    locked: false,
    createdAt: ts,
    updatedAt: ts,
  }));
  const rest = tokensOf(map).filter((t) => t.id !== tokenId);
  return {
    project: replaceToken(project, mapId, [...rest, ...created]),
    createdIds: created.map((t) => t.id),
  };
}

/**
 * Собрать в стек: выбранные (!locked) токены с идентичной спекой образа
 * и состоянием объединяются в один экземпляр с count=сумма. Одна запись.
 */
export function stackTokens(
  project: Project,
  mapId: MapId,
  tokenIds: EntityId[],
): { project: Project; tokenId: EntityId; stacked: number } {
  const map = project.maps[mapId];
  if (!map || tokenIds.length < 2) throw new Error("Выберите хотя бы два токена");
  const picked = tokenIds
    .map((id) => tokensOf(map).find((t) => t.id === id))
    .filter((t): t is TokenEntity => !!t);
  if (picked.some((t) => t.locked)) throw new Error("Заблокированные токены нельзя собирать в стек");
  const specId = picked[0].spec.id;
  const stateId = picked[0].stateId;
  const same = picked.every((t) => t.spec.id === specId && t.stateId === stateId);
  if (!same) throw new Error("В стек собираются только токены с идентичным образом и состоянием");
  const ts = now();
  const total = picked.reduce((s, t) => s + (t.count ?? 1), 0);
  const cx = picked.reduce((s, t) => s + t.x, 0) / picked.length;
  const cy = picked.reduce((s, t) => s + t.y, 0) / picked.length;
  const stackedToken: TokenEntity = {
    ...picked[0],
    id: newId(),
    x: cx,
    y: cy,
    count: total,
    locked: false,
    createdAt: ts,
    updatedAt: ts,
  };
  const ids = new Set(tokenIds);
  const rest = tokensOf(map).filter((t) => !ids.has(t.id));
  return {
    project: replaceToken(project, mapId, [...rest, stackedToken]),
    tokenId: stackedToken.id,
    stacked: picked.length,
  };
}

/** Подпись маркера на холсте (итерация 13.2). */
export interface MarkerLabelPatch {
  labelShow?: boolean;
  labelPos?: "above" | "below";
  labelSize?: number;
}

export function updateMarkerLabel(
  project: Project,
  mapId: MapId,
  entityId: EntityId,
  patch: MarkerLabelPatch,
): Project {
  const map = project.maps[mapId];
  const entity = map?.entities.find((e) => e.id === entityId);
  if (!map || !entity) throw new Error("Маркер не найден");
  const clean: MarkerLabelPatch = { ...patch };
  if (clean.labelSize !== undefined) {
    clean.labelSize = Math.max(8, Math.min(32, Number(clean.labelSize) || 12));
  }
  if (clean.labelPos !== undefined && clean.labelPos !== "below") {
    clean.labelPos = "above";
  }
  const ts = now();
  const updated: MapNode = {
    ...map,
    entities: map.entities.map((e) => (e.id === entityId ? { ...e, ...clean, updatedAt: ts } : e)),
    updatedAt: ts,
  };
  return touch({ ...project, maps: { ...project.maps, [mapId]: updated } });
}

/** Флаг «показывать подложку игрокам» (итерация 17.1). */
export function setUnderlayPlayerVisible(
  project: Project,
  mapId: MapId,
  playerVisible: boolean,
): Project {
  const map = project.maps[mapId];
  if (!map?.underlay) throw new Error("Подложка не задана");
  const ts = now();
  const next: UnderlaySettings = { ...map.underlay, playerVisible, updatedAt: ts };
  return touch({
    ...project,
    maps: { ...project.maps, [mapId]: { ...map, underlay: next, updatedAt: ts } },
  });
}

export function deleteToken(project: Project, mapId: MapId, tokenId: EntityId): Project {
  const map = project.maps[mapId];
  const token = map && tokensOf(map).find((t) => t.id === tokenId);
  if (!map || !token) throw new Error("Токен не найден");
  if (token.locked) throw new Error("Токен заблокирован");
  return replaceToken(project, mapId, tokensOf(map).filter((t) => t.id !== tokenId));
}

/** Копия токена со сдвигом (дублирование и «отряд ×4»). */
export function insertTokenCopy(
  project: Project,
  mapId: MapId,
  tokenId: EntityId,
  offset: Vec2,
): AddTokenResult {
  const map = project.maps[mapId];
  const token = map && tokensOf(map).find((t) => t.id === tokenId);
  if (!map || !token) throw new Error("Токен не найден");
  const ts = now();
  const copy: TokenEntity = {
    ...token,
    id: newId(),
    x: token.x + offset.x,
    y: token.y + offset.y,
    locked: false,
    createdAt: ts,
    updatedAt: ts,
  };
  return {
    project: replaceToken(project, mapId, [...tokensOf(map), copy]),
    tokenId: copy.id,
  };
}

/* ---------- Состояния токенов ---------- */

export function addTokenState(project: Project, state: TokenStateDef): Project {
  if (project.tokenStates?.some((s) => s.id === state.id)) {
    throw new Error("Состояние с таким id уже есть");
  }
  return touch({ ...project, tokenStates: [...(project.tokenStates ?? []), state] });
}

export function updateTokenState(
  project: Project,
  stateId: string,
  patch: Partial<Omit<TokenStateDef, "id">>,
): Project {
  const states = project.tokenStates ?? [];
  if (!states.some((s) => s.id === stateId)) throw new Error("Состояние не найдено");
  return touch({
    ...project,
    tokenStates: states.map((s) => (s.id === stateId ? { ...s, ...patch, id: s.id } : s)),
  });
}

/** Удаление пользовательского состояния; базовые (stand/lie/dead) не трогаем. */
export function deleteTokenState(project: Project, stateId: string): Project {
  if (stateId === "stand" || stateId === "lie" || stateId === "dead") {
    throw new Error("Базовое состояние удалить нельзя");
  }
  const states = project.tokenStates ?? [];
  if (!states.some((s) => s.id === stateId)) throw new Error("Состояние не найдено");
  return touch({
    ...project,
    tokenStates: states.filter((s) => s.id !== stateId),
  });
}

/* ---------- Иконки (итерация 10.1) ---------- */

export function setLegendTypeIcon(
  project: Project,
  typeId: string,
  iconId: string | undefined,
): Project {
  const type = legendTypeById(project, typeId);
  if (!type) throw new Error("Тип легенды не найден");
  const ts = now();
  return touch({
    ...project,
    legend: project.legend.map((t) =>
      t.id === typeId ? { ...t, iconId, updatedAt: ts } : t,
    ),
  });
}

export function setMarkerIcon(
  project: Project,
  mapId: MapId,
  entityId: EntityId,
  iconId: string | undefined,
): Project {
  const map = project.maps[mapId];
  const entity = map?.entities.find((e) => e.id === entityId);
  if (!map || !entity) throw new Error("Маркер не найден");
  const ts = now();
  const updated: MapNode = {
    ...map,
    entities: map.entities.map((e) => (e.id === entityId ? { ...e, iconId, updatedAt: ts } : e)),
    updatedAt: ts,
  };
  return touch({ ...project, maps: { ...project.maps, [mapId]: updated } });
}

export function setMapView(project: Project, mapId: MapId, view: MapView): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const prev = map.view;
  if (prev && prev.centerX === view.centerX && prev.centerY === view.centerY && prev.zoom === view.zoom) {
    return project;
  }
  return {
    ...project,
    maps: { ...project.maps, [mapId]: { ...map, view } },
  };
}

export function renameProject(project: Project, title: string): Project {
  const trimmed = title.trim();
  if (!trimmed || trimmed === project.title) return project;
  return touch({ ...project, title: trimmed });
}

export function countChildren(project: Project, mapId: MapId): number {
  let count = 0;
  for (const map of Object.values(project.maps)) {
    if (map.parentId === mapId) count += 1;
  }
  return count;
}

/* ---------- Легенда (итерация 2) ---------- */

const LEGEND_BUILTIN_CATEGORY = "Базовые";

function builtinType(
  name: string,
  shape: LegendShape,
  color: string,
  opacity: number,
  strokeWidth: number,
): LegendType {
  const ts = now();
  return {
    id: newId(),
    name,
    category: LEGEND_BUILTIN_CATEGORY,
    shape,
    color,
    opacity,
    strokeWidth,
    strokeStyle: "solid",
    visible: true,
    isBuiltin: true,
    createdAt: ts,
    updatedAt: ts,
  };
}

/** Ровно 4 нейтральных базовых типа — никакой сеттинг-стилистики. */
export function createDefaultLegend(): LegendType[] {
  return [
    builtinType("Точка", "point", "#4f8cff", 1, 2),
    builtinType("Линия", "line", "#9aa3b2", 1, 2),
    builtinType("Область", "area", "#8a94a6", 1, 2),
    builtinType("Подпись", "label", "#d7d9e0", 1, 2),
  ];
}

export function legendTypeById(project: Project, typeId: string): LegendType | undefined {
  return project.legend.find((t) => t.id === typeId);
}

export function legendTypesByShape(project: Project, shape: LegendShape): LegendType[] {
  return project.legend.filter((t) => t.shape === shape);
}

/** Первый подходящий тип для примитива данного вида (фолбэк при рисовании). */
export function fallbackTypeForKind(project: Project, kind: PrimitiveKind): LegendType | undefined {
  return legendTypesByShape(project, kind)[0];
}

export interface AddLegendTypeResult {
  project: Project;
  typeId: string;
}

/** Создаёт пользовательский тип легенды. Форму задаёт вызывающий код. */
export function addLegendType(
  project: Project,
  input: { name: string; shape: LegendShape },
): AddLegendTypeResult {
  const ts = now();
  const type: LegendType = {
    id: newId(),
    name: input.name.trim() || "Новый тип",
    category: "",
    shape: input.shape,
    color: "#9aa3b2",
    opacity: 1,
    strokeWidth: 2,
    strokeStyle: "solid",
    visible: true,
    isBuiltin: false,
    createdAt: ts,
    updatedAt: ts,
  };
  return {
    project: touch({ ...project, legend: [...project.legend, type] }),
    typeId: type.id,
  };
}

export type LegendTypePatch = Partial<
  Pick<
    LegendType,
    "name" | "category" | "shape" | "color" | "opacity" | "strokeWidth" | "strokeStyle" | "visible"
  >
>;

export function updateLegendType(project: Project, typeId: string, patch: LegendTypePatch): Project {
  const type = legendTypeById(project, typeId);
  if (!type) throw new Error("Тип легенды не найден");
  if (type.isBuiltin && patch.shape !== undefined && patch.shape !== type.shape) {
    throw new Error("Нельзя менять форму базового типа");
  }
  const ts = now();
  return touch({
    ...project,
    legend: project.legend.map((t) =>
      t.id === typeId ? { ...t, ...patch, name: patch.name !== undefined ? patch.name.trim() || t.name : t.name, updatedAt: ts } : t,
    ),
  });
}

/** Сколько примитивов использует тип легенды. */
export function countLegendTypeUsage(project: Project, typeId: string): number {
  let count = 0;
  for (const map of Object.values(project.maps)) {
    for (const primitive of map.primitives) {
      if (primitive.typeId === typeId) count += 1;
    }
  }
  return count;
}

/**
 * Удаляет тип легенды. Бросает Error с понятной причиной, если удалить
 * нельзя: тип используется примитивами или является последним опорным
 * типом своей формы (базовые типы нельзя удалять, если это сломает
 * покрытие формы).
 */
export function deleteLegendType(project: Project, typeId: string): Project {
  const type = legendTypeById(project, typeId);
  if (!type) throw new Error("Тип легенды не найден");
  const usage = countLegendTypeUsage(project, typeId);
  if (usage > 0) {
    throw new Error(`Нельзя удалить тип «${type.name}»: его используют ${usage} примитивов`);
  }
  const sameShapeLeft = project.legend.filter((t) => t.shape === type.shape && t.id !== typeId);
  if (type.isBuiltin && sameShapeLeft.length === 0) {
    throw new Error(`Нельзя удалить базовый тип «${type.name}»: это единственный тип формы «${type.shape}»`);
  }
  return touch({ ...project, legend: project.legend.filter((t) => t.id !== typeId) });
}

/* ---------- Примитивы (итерация 2) ---------- */

const PRIMITIVE_BASE_NAME: Record<PrimitiveKind, string> = {
  point: "Точка",
  line: "Линия",
  area: "Область",
  label: "Подпись",
};

function nextPrimitiveName(map: MapNode, kind: PrimitiveKind): string {
  const count = map.primitives.filter((p) => p.kind === kind).length;
  return `${PRIMITIVE_BASE_NAME[kind]} ${count + 1}`;
}

/**
 * Неймер для генерации: применяет правила именования из спеки
 * (детерминированно от seed), с фолбэком на нейтральный счётчик;
 * гарантирует уникальность имён в пределах карты.
 */
function makeNamer(
  specNaming: import("./types").SpecNaming | undefined,
  seed: string,
  map: MapNode,
): (kind: PrimitiveKind | "location") => string {
  const used = new Set<string>([
    ...map.primitives.map((p) => p.name),
    ...map.entities.map((e) => e.label),
  ]);
  const indexes: Record<string, number> = {};
  return (kind) => {
    const key = kind;
    indexes[key] = (indexes[key] ?? 0) + 1;
    const index = indexes[key];
    let candidate = nameFor(specNaming, kind, seed, index, () =>
      kind === "location" ? "Локация" : nextPrimitiveName(map, kind),
    );
    if (kind === "location" && candidate === "Локация") candidate = `Локация ${index}`;
    let guard = 0;
    while (used.has(candidate) && guard < 50) {
      guard += 1;
      candidate = `${candidate}·${guard}`;
    }
    used.add(candidate);
    return candidate;
  };
}

function primitiveBase(map: MapNode, kind: PrimitiveKind, typeId: string) {
  const ts = now();
  return {
    id: newId(),
    kind,
    name: nextPrimitiveName(map, kind),
    typeId,
    origin: "manual" as const,
    note: "",
    visible: true,
    locked: false,
    createdAt: ts,
    updatedAt: ts,
  };
}

export function createPointPrimitive(
  map: MapNode,
  typeId: string,
  x: number,
  y: number,
): PointPrimitive {
  return { ...primitiveBase(map, "point", typeId), kind: "point", x, y };
}

export function createLinePrimitive(
  map: MapNode,
  typeId: string,
  points: Vec2[],
): LinePrimitive {
  if (points.length < 2) throw new Error("Линия должна иметь минимум 2 точки");
  return { ...primitiveBase(map, "line", typeId), kind: "line", points: points.map((p) => ({ ...p })) };
}

export function createAreaPrimitive(
  map: MapNode,
  typeId: string,
  points: Vec2[],
): Primitive {
  if (points.length < 3) throw new Error("Область должна иметь минимум 3 вершины");
  return { ...primitiveBase(map, "area", typeId), kind: "area", points: points.map((p) => ({ ...p })) };
}

export function createLabelPrimitive(
  map: MapNode,
  typeId: string,
  x: number,
  y: number,
  text: string,
): Primitive {
  return {
    ...primitiveBase(map, "label", typeId),
    kind: "label",
    x,
    y,
    text,
    fontSize: 14,
  };
}

export function findPrimitive(project: Project, mapId: MapId, primitiveId: EntityId) {
  const map = project.maps[mapId];
  if (!map) return undefined;
  return map.primitives.find((p) => p.id === primitiveId);
}

export function addPrimitive(project: Project, mapId: MapId, primitive: Primitive): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const type = legendTypeById(project, primitive.typeId);
  if (!type || type.shape !== primitive.kind) {
    throw new Error("Тип легенды не соответствует виду примитива");
  }
  const ts = now();
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: { ...map, updatedAt: ts, primitives: [...map.primitives, primitive] },
    },
  });
}

/** Смещает примитив: точку/подпись — x/y, линию/область — все точки. */
export function movePrimitive(
  project: Project,
  mapId: MapId,
  primitiveId: EntityId,
  dx: number,
  dy: number,
): Project {
  return movePrimitives(project, mapId, [primitiveId], dx, dy);
}

/** Смещает несколько примитивов одной транзакцией (одна запись в журнале). */
export function movePrimitives(
  project: Project,
  mapId: MapId,
  primitiveId: EntityId[],
  dx: number,
  dy: number,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const idSet = new Set(primitiveId);
  const ts = now();
  const move = (p: Primitive): Primitive => {
    if (!idSet.has(p.id)) return p;
    if (p.kind === "point" || p.kind === "label") {
      return { ...p, x: p.x + dx, y: p.y + dy, updatedAt: ts };
    }
    return { ...p, points: p.points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })), updatedAt: ts };
  };
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: { ...map, updatedAt: ts, primitives: map.primitives.map(move) },
    },
  });
}

/** Условный центр примитива — центр ограничивающего прямоугольника. */
export function primitiveCenter(p: Primitive): Vec2 | null {
  if (p.kind === "line" || p.kind === "area") {
    if (p.points.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of p.points) {
      minX = Math.min(minX, pt.x);
      minY = Math.min(minY, pt.y);
      maxX = Math.max(maxX, pt.x);
      maxY = Math.max(maxY, pt.y);
    }
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  }
  return { x: p.x, y: p.y };
}

/**
 * Поворачивает линию/область вокруг условного центра (центра
 * ограничивающего прямоугольника) на угол в радианах. Угол запекается
 * в координаты точек — модель данных не меняется.
 */
export function rotatePrimitive(
  project: Project,
  mapId: MapId,
  primitiveId: EntityId,
  angleRad: number,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const primitive = map.primitives.find((p) => p.id === primitiveId);
  if (!primitive) throw new Error("Примитив не найден");
  if (primitive.kind !== "line" && primitive.kind !== "area") {
    throw new Error("Поворот доступен только для линий и областей");
  }
  const center = primitiveCenter(primitive);
  if (!center) return project;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const ts = now();
  const points = primitive.points.map((pt) => ({
    x: center.x + (pt.x - center.x) * cos - (pt.y - center.y) * sin,
    y: center.y + (pt.x - center.x) * sin + (pt.y - center.y) * cos,
  }));
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: {
        ...map,
        updatedAt: ts,
        primitives: map.primitives.map((p) =>
          p.id === primitiveId ? { ...p, points, updatedAt: ts } : p,
        ),
      },
    },
  });
}

/**
 * Вставляет копию примитива на карту: новый id, имя по нумерации вида,
 * геометрия со смещением. Свойства (тип, заметка, видимость, блокировка,
 * текст, размер шрифта) сохраняются.
 */
export function insertPrimitiveCopy(
  project: Project,
  mapId: MapId,
  source: Primitive,
  offset: Vec2,
): { project: Project; primitiveId: EntityId } {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const type = legendTypeById(project, source.typeId);
  if (!type || type.shape !== source.kind) {
    throw new Error("Тип легенды копии не подходит для этой карты");
  }
  const ts = now();
  const base = {
    id: newId(),
    kind: source.kind,
    name: nextPrimitiveName(map, source.kind),
    typeId: source.typeId,
    origin: "manual" as const,
    note: source.note,
    visible: source.visible,
    locked: source.locked,
    createdAt: ts,
    updatedAt: ts,
  };
  let copy: Primitive;
  if (source.kind === "line" || source.kind === "area") {
    copy = {
      ...base,
      kind: source.kind,
      points: source.points.map((pt) => ({ x: pt.x + offset.x, y: pt.y + offset.y })),
    };
  } else if (source.kind === "point") {
    copy = { ...base, kind: "point", x: source.x + offset.x, y: source.y + offset.y };
  } else {
    copy = {
      ...base,
      kind: "label",
      x: source.x + offset.x,
      y: source.y + offset.y,
      text: source.text,
      fontSize: source.fontSize,
    };
  }
  return { project: addPrimitive(project, mapId, copy), primitiveId: copy.id };
}

/** Перемещает одну вершину линии/области (редактирование геометрии). */
export function movePrimitiveVertex(
  project: Project,
  mapId: MapId,
  primitiveId: EntityId,
  vertexIndex: number,
  x: number,
  y: number,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const primitive = map.primitives.find((p) => p.id === primitiveId);
  if (!primitive) throw new Error("Примитив не найден");
  if (primitive.kind !== "line" && primitive.kind !== "area") {
    throw new Error("Вершины есть только у линий и областей");
  }
  if (vertexIndex < 0 || vertexIndex >= primitive.points.length) {
    throw new Error("Вершина не найдена");
  }
  const ts = now();
  const points = primitive.points.map((pt, i) => (i === vertexIndex ? { x, y } : pt));
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: {
        ...map,
        updatedAt: ts,
        primitives: map.primitives.map((p) =>
          p.id === primitiveId ? { ...p, points, updatedAt: ts } : p,
        ),
      },
    },
  });
}

/**
 * Вставляет вершину в сегмент (после индекса segmentIndex) линии/области.
 * Двойной клик по ребру в редакторе.
 */
export function insertPrimitiveVertex(
  project: Project,
  mapId: MapId,
  primitiveId: EntityId,
  segmentIndex: number,
  point: Vec2,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const primitive = map.primitives.find((p) => p.id === primitiveId);
  if (!primitive) throw new Error("Примитив не найден");
  if (primitive.kind !== "line" && primitive.kind !== "area") {
    throw new Error("Вершины есть только у линий и областей");
  }
  if (segmentIndex < 0 || segmentIndex >= primitive.points.length) {
    throw new Error("Сегмент не найден");
  }
  const ts = now();
  const points = [...primitive.points];
  points.splice(segmentIndex + 1, 0, { ...point });
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: {
        ...map,
        updatedAt: ts,
        primitives: map.primitives.map((p) =>
          p.id === primitiveId ? { ...p, points, updatedAt: ts } : p,
        ),
      },
    },
  });
}

/** Удаляет несколько примитивов одной транзакцией. */
export function deletePrimitives(
  project: Project,
  mapId: MapId,
  primitiveIds: EntityId[],
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const idSet = new Set(primitiveIds);
  if (!map.primitives.some((p) => idSet.has(p.id))) return project;
  const ts = now();
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: {
        ...map,
        updatedAt: ts,
        primitives: map.primitives.filter((p) => !idSet.has(p.id)),
      },
    },
  });
}

export type PrimitivePatch = Partial<{
  name: string;
  note: string;
  visible: boolean;
  locked: boolean;
  typeId: string;
  text: string;
  fontSize: number;
  playerVisible: boolean;
}>;

export function updatePrimitive(
  project: Project,
  mapId: MapId,
  primitiveId: EntityId,
  patch: PrimitivePatch,
): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const current = map.primitives.find((p) => p.id === primitiveId);
  if (!current) throw new Error("Примитив не найден");
  if (patch.typeId !== undefined) {
    const type = legendTypeById(project, patch.typeId);
    if (!type) throw new Error("Тип легенды не найден");
    if (type.shape !== current.kind) {
      throw new Error(`Тип «${type.name}» не подходит: форма «${type.shape}», а примитив — «${current.kind}»`);
    }
  }
  const ts = now();
  const apply = (p: Primitive): Primitive => {
    if (p.id !== primitiveId) return p;
    const next = { ...p, ...patch, updatedAt: ts };
    if (patch.name !== undefined) next.name = patch.name.trim() || p.name;
    if (patch.text !== undefined) next.text = patch.text;
    if (patch.fontSize !== undefined) next.fontSize = Math.max(8, Math.min(72, patch.fontSize));
    // Переименованный сгенерированный примитив выходит из-под управления
    // генерации: ручное имя не перетирается перегенерацией.
    if (patch.name !== undefined && p.origin === "generated" && next.name !== p.name) {
      next.origin = "manual";
    }
    return next;
  };
  // Не трогаем проект, если патч ничего не меняет (blur без изменений
  // не должен плодить записи в журнале).
  const nextPrimitive = apply(current);
  const comparable = (p: Primitive) =>
    JSON.stringify({
      name: p.name,
      note: p.note,
      visible: p.visible,
      locked: p.locked,
      typeId: p.typeId,
      playerVisible: p.playerVisible !== false,
      text: p.kind === "label" ? p.text : undefined,
      fontSize: p.kind === "label" ? p.fontSize : undefined,
    });
  if (comparable(nextPrimitive) === comparable(current)) return project;
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: { ...map, updatedAt: ts, primitives: map.primitives.map(apply) },
    },
  });
}

export function deletePrimitive(project: Project, mapId: MapId, primitiveId: EntityId): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  if (!map.primitives.some((p) => p.id === primitiveId)) return project;
  const ts = now();
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: { ...map, updatedAt: ts, primitives: map.primitives.filter((p) => p.id !== primitiveId) },
    },
  });
}

/**
 * Вставляет примитив обратно на карту (восстановление из записи истории).
 * Атомарно: либо примитив восстановлен, либо брошена ошибка и проект
 * не изменился. Дубликаты по id блокируются.
 */
export function restorePrimitiveToMap(project: Project, mapId: MapId, primitive: Primitive): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Нельзя восстановить: карта, на которой был примитив, удалена из проекта");
  if (map.primitives.some((p) => p.id === primitive.id)) {
    throw new Error("Такой примитив уже существует на карте");
  }
  const typeId = legendTypeById(project, primitive.typeId)
    ? primitive.typeId
    : (fallbackTypeForKind(project, primitive.kind)?.id ?? primitive.typeId);
  const ts = now();
  const restored: Primitive = { ...primitive, typeId, updatedAt: ts };
  return touch({
    ...project,
    maps: {
      ...project.maps,
      [mapId]: { ...map, updatedAt: ts, primitives: [...map.primitives, restored] },
    },
  });
}

/* ---------- Генерация (итерация 3) ---------- */

/** Сколько примитивов заменит перегенерация (сгенерированные незаблокированные текущего поколения). */
export function countReplaceableGenerated(project: Project, mapId: MapId): number {
  const map = project.maps[mapId];
  if (!map?.generation) return 0;
  const prevId = map.generation.generationId;
  return map.primitives.filter(
    (p) => p.origin === "generated" && p.generationId === prevId && !p.locked,
  ).length;
}

export interface ApplyGenerationResult {
  project: Project;
  generationId: string;
  warnings: string[];
  added: number;
  removed: number;
  stats: { areas: number; lines: number; points: number; labels: number };
}

/**
 * Применяет генерацию к карте одной транзакцией:
 * - считает результат по спеке (детерминированно);
 * - удаляет только примитивы прошлой генерации этой карты
 *   (origin='generated' с прежним generationId, не заблокированные);
 * - ручные примитивы (origin='manual') и locked=true никогда не трогает;
 * - валидирует маппинг типов: неподходящий тип заменяется базовым
 *   типом формы с предупреждением; новые типы не создаются;
 * - сохраняет map.generation = { spec, generationId, appliedAt }.
 */
export function applyGenerationToMap(
  project: Project,
  mapId: MapId,
  spec: import("./types").GenerationSpec,
): ApplyGenerationResult {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const result = generate(spec);
  const warnings: string[] = [...result.warnings];
  const generationId = newId();
  const ts = now();

  const resolveType = (kind: PrimitiveKind, typeId: string): string => {
    const t = legendTypeById(project, typeId);
    if (t && t.shape === kind) return typeId;
    const fallback = fallbackTypeForKind(project, kind);
    if (!fallback) {
      throw new Error(`В проекте нет типа легенды формы «${kind}» — создайте его вручную`);
    }
    warnings.push(
      `Тип «${typeId || "—"}» не подходит для формы «${kind}» — использован «${fallback.name}»`,
    );
    return fallback.id;
  };
  const mapping: Record<PrimitiveKind, string> = {
    area: resolveType("area", spec.typeMapping.area),
    line: resolveType("line", spec.typeMapping.line),
    point: resolveType("point", spec.typeMapping.point),
    label: resolveType("label", spec.typeMapping.label),
  };

  let current = map;
  let removed = 0;
  if (map.generation) {
    const prevId = map.generation.generationId;
    const kept = current.primitives.filter((p) => {
      const drop = p.origin === "generated" && p.generationId === prevId && !p.locked;
      if (drop) removed += 1;
      return !drop;
    });
    if (kept.length !== current.primitives.length) {
      current = { ...current, primitives: kept };
    }
  }

  let work: Project = { ...project, maps: { ...project.maps, [mapId]: current } };
  let added = 0;
  const namer = makeNamer(spec.naming, spec.seed, work.maps[mapId]);
  for (const src of result.primitives) {
    const copy = {
      ...(src as unknown as Record<string, unknown>),
      id: newId(),
      name: namer(src.kind),
      typeId: mapping[src.kind],
      generationId,
      createdAt: ts,
      updatedAt: ts,
    } as unknown as Primitive;
    if (
      (copy.kind === "line" || copy.kind === "area") &&
      (src.kind === "line" || src.kind === "area")
    ) {
      copy.points = src.points.map((pt) => ({ ...pt }));
    }
    work = addPrimitive(work, mapId, copy);
    added += 1;
  }

  work = touch({
    ...work,
    maps: {
      ...work.maps,
      [mapId]: {
        ...work.maps[mapId],
        generation: { kind: "terrain", spec, generationId, appliedAt: Date.now() },
      },
    },
  });
  return {
    project: work,
    generationId,
    warnings,
    added,
    removed,
    stats: {
      areas: result.stats.areas,
      lines: result.stats.lines,
      points: result.stats.points,
      labels: result.stats.labels,
    },
  };
}

/* ---------- Профили сеттинга (итерация 5) ---------- */

export interface ProfileApplyPreview {
  added: number;
  updated: number;
  unchanged: number;
  /** Конфликты, блокирующие применение: тип используется и меняет shape. */
  conflicts: string[];
}

/** Предпросмотр применения профиля: что добавится, обновится, конфликты. */
export function previewProfileApplication(project: Project, profile: import("./types").SettingProfile): ProfileApplyPreview {
  const conflicts: string[] = [];
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  for (const type of profile.legendTypes) {
    const existing = legendTypeById(project, type.id);
    if (!existing) {
      added += 1;
      continue;
    }
    if (existing.shape !== type.shape) {
      const usage = countLegendTypeUsage(project, type.id);
      if (usage > 0) {
        conflicts.push(
          `Тип «${existing.name}» используется ${usage} примитивами — профиль меняет его форму с «${existing.shape}» на «${type.shape}». Переназначьте примитивы или удалите тип из профиля.`,
        );
        continue;
      }
      updated += 1; // не используется — shape менять можно
      continue;
    }
    const sameStyle =
      existing.name === type.name &&
      existing.category === type.category &&
      existing.color === type.color &&
      existing.opacity === type.opacity &&
      existing.strokeWidth === type.strokeWidth &&
      existing.strokeStyle === type.strokeStyle &&
      existing.visible === type.visible;
    if (sameStyle) unchanged += 1;
    else updated += 1;
  }
  return { added, updated, unchanged, conflicts };
}

export interface ApplyProfileResult {
  project: Project;
  added: number;
  updated: number;
  unchanged: number;
}

/**
 * Применяет профиль к проекту: типы добавляются по id, при совпадении
 * обновляется стиль и имя; типы проекта вне профиля сохраняются;
 * примитивы, маркеры и карты не трогаются. Снапшот профиля встраивается
 * в проект — воспроизводимость не зависит от библиотеки.
 */
export function applyProfileToProject(
  project: Project,
  profile: import("./types").SettingProfile,
): ApplyProfileResult {
  const preview = previewProfileApplication(project, profile);
  if (preview.conflicts.length > 0) {
    throw new ValidationError(preview.conflicts.join("\n"));
  }
  const ts = now();
  const byId = new Map(project.legend.map((t) => [t.id, t]));
  const legend: LegendType[] = project.legend.map((t) => {
    const incoming = profile.legendTypes.find((p) => p.id === t.id);
    if (!incoming) return t;
    return {
      ...t,
      name: incoming.name,
      category: incoming.category,
      color: incoming.color,
      opacity: incoming.opacity,
      strokeWidth: incoming.strokeWidth,
      strokeStyle: incoming.strokeStyle,
      visible: incoming.visible,
      shape: incoming.shape,
      updatedAt: ts,
    };
  });
  for (const incoming of profile.legendTypes) {
    if (!byId.has(incoming.id)) {
      legend.push({ ...incoming, createdAt: ts, updatedAt: ts });
    }
  }
  const snapshot = JSON.parse(JSON.stringify(profile)) as import("./types").SettingProfile;
  return {
    project: touch({
      ...project,
      legend,
      activeProfileId: profile.id,
      profileSnapshot: snapshot,
    }),
    added: preview.added,
    updated: preview.updated,
    unchanged: preview.unchanged,
  };
}

/** Отключение профиля: activeProfileId снимается, типы и примитивы целы. */
export function detachProfile(project: Project, keepSnapshot: boolean): Project {
  return touch({
    ...project,
    activeProfileId: undefined,
    profileSnapshot: keepSnapshot ? project.profileSnapshot : undefined,
  });
}

/* ---------- Генерация структур локаций (итерация 4) ---------- */

export interface ApplyStructureResult {
  project: Project;
  generationId: string;
  warnings: string[];
  added: number;
  removed: number;
  markersCreated: number;
  mapsCreated: number;
  mapsRemoved: number;
  mapsKept: number;
  stats: { areas: number; lines: number; points: number; labels: number; nested: number };
}

function uniqueLocationLabel(base: string, used: Set<string>): string {
  if (!used.has(base)) return base;
  const m = /^(.*?)(\d+)$/.exec(base);
  const stem = m ? m[1] : `${base} `;
  let n = m ? Number(m[2]) : 2;
  let candidate = `${stem}${n}`;
  while (used.has(candidate)) {
    n += 1;
    candidate = `${stem}${n}`;
  }
  return candidate;
}

/** Дочерняя карта пуста для целей перегенерации: нет ручной работы. */
function isDisposableGeneratedMap(map: MapNode | undefined): boolean {
  if (!map) return false;
  if (map.generation) return false;
  if (map.entities.length > 0) return false;
  return map.primitives.every((p) => p.origin !== "manual" && !p.locked);
}

/** Что именно затронет перегенерация структуры на карте (для подтверждения). */
export function analyzeStructureRegen(
  project: Project,
  mapId: MapId,
): { primitives: number; mapsRemoved: number; mapsKept: number } {
  const map = project.maps[mapId];
  if (!map?.generation) return { primitives: 0, mapsRemoved: 0, mapsKept: 0 };
  const prevId = map.generation.generationId;
  const primitives = map.primitives.filter(
    (p) => p.origin === "generated" && p.generationId === prevId && !p.locked,
  ).length;
  let mapsRemoved = 0;
  let mapsKept = 0;
  for (const e of map.entities) {
    if (e.origin !== "generated" || e.generationId !== prevId) continue;
    if (isDisposableGeneratedMap(project.maps[e.targetMapId])) mapsRemoved += 1;
    else mapsKept += 1;
  }
  return { primitives, mapsRemoved, mapsKept };
}

/**
 * Применяет генерацию структуры одной транзакцией: заменяет примитивы
 * прежней генерации (только сгенерированные незаблокированные), создаёт
 * вложенные маркеры с пустыми дочерними картами (createdByGeneration).
 * Вложенные маркеры прежней генерации удаляются вместе с картами только
 * если те полностью пусты; карта с любой работой пользователя сохраняется.
 */
export function applyStructureToMap(
  project: Project,
  mapId: MapId,
  spec: import("./types").StructureSpec,
): ApplyStructureResult {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  const result = generateStructure(spec);
  const warnings: string[] = [...result.warnings];
  const generationId = newId();
  const ts = now();

  const resolveType = (kind: PrimitiveKind, typeId: string): string => {
    const t = legendTypeById(project, typeId);
    if (t && t.shape === kind) return typeId;
    const fallback = fallbackTypeForKind(project, kind);
    if (!fallback) {
      throw new Error(`В проекте нет типа легенды формы «${kind}» — создайте его вручную`);
    }
    warnings.push(
      `Тип «${typeId || "—"}» не подходит для формы «${kind}» — использован «${fallback.name}»`,
    );
    return fallback.id;
  };
  const mapping: Record<PrimitiveKind, string> = {
    area: resolveType("area", spec.typeMapping.area),
    line: resolveType("line", spec.typeMapping.line),
    point: resolveType("point", spec.typeMapping.point),
    label: resolveType("label", spec.typeMapping.label),
  };

  let current = map;
  let removed = 0;
  let mapsRemoved = 0;
  let mapsKept = 0;
  if (map.generation) {
    const prevId = map.generation.generationId;
    const keptPrimitives = current.primitives.filter((p) => {
      const drop = p.origin === "generated" && p.generationId === prevId && !p.locked;
      if (drop) removed += 1;
      return !drop;
    });
    if (keptPrimitives.length !== current.primitives.length) {
      current = { ...current, primitives: keptPrimitives };
    }
    // Вложенные маркеры прежней генерации.
    const keptEntities: LocationLinkEntity[] = [];
    for (const e of current.entities) {
      const isPrev = e.origin === "generated" && e.generationId === prevId;
      if (!isPrev) {
        keptEntities.push(e);
        continue;
      }
      if (isDisposableGeneratedMap(project.maps[e.targetMapId])) {
        mapsRemoved += 1; // карта удаляется ниже, после сбора всех
      } else {
        keptEntities.push(e);
        mapsKept += 1;
      }
    }
    current = { ...current, entities: keptEntities };
  }

  let work: Project = { ...project, maps: { ...project.maps, [mapId]: current } };
  // Удаление осиротевших пустых карт прежней генерации.
  if (map.generation) {
    const prevId = map.generation.generationId;
    const mapsCopy = { ...work.maps };
    let changed = false;
    for (const e of map.entities) {
      if (e.origin !== "generated" || e.generationId !== prevId) continue;
      if (isDisposableGeneratedMap(work.maps[e.targetMapId])) {
        delete mapsCopy[e.targetMapId];
        changed = true;
      }
    }
    if (changed) work = { ...work, maps: mapsCopy };
  }

  let added = 0;
  const namer = makeNamer(spec.naming, spec.seed, work.maps[mapId]);
  for (const src of result.primitives) {
    const copy = {
      ...(src as unknown as Record<string, unknown>),
      id: newId(),
      name: namer(src.kind),
      typeId: mapping[src.kind],
      generationId,
      createdAt: ts,
      updatedAt: ts,
    } as unknown as Primitive;
    if (
      (copy.kind === "line" || copy.kind === "area") &&
      (src.kind === "line" || src.kind === "area")
    ) {
      copy.points = src.points.map((pt) => ({ ...pt }));
    }
    work = addPrimitive(work, mapId, copy);
    added += 1;
  }

  // Вложенные маркеры и пустые дочерние карты.
  let markersCreated = 0;
  let mapsCreated = 0;
  // Фикс F6: дочерние карты наследуют физический размер пропорционально
  // области генерации (масштаб единиц на усл. ед. сохраняется).
  const childPhysicalSize = map.physicalSize
    ? inheritPhysicalSize(map.physicalSize, spec.bounds)
    : undefined;
  const usedLabels = new Set<string>(work.maps[mapId].entities.map((e) => e.label));
  for (const n of result.nested) {
    const child = createMap(n.label, mapId);
    child.createdByGeneration = true;
    if (childPhysicalSize) child.physicalSize = { ...childPhysicalSize };
    const label = uniqueLocationLabel(namer("location"), usedLabels);
    usedLabels.add(label);
    const marker: LocationLinkEntity = {
      id: newId(),
      kind: "location-link",
      x: n.x,
      y: n.y,
      label,
      targetMapId: child.id,
      origin: "generated",
      generationId,
      ...(spec.nestedKindId ? { kindId: spec.nestedKindId } : null),
      createdAt: ts,
      updatedAt: ts,
    };
    const parentMap = work.maps[mapId];
    work = {
      ...work,
      maps: {
        ...work.maps,
        [mapId]: { ...parentMap, entities: [...parentMap.entities, marker] },
        [child.id]: child,
      },
    };
    markersCreated += 1;
    mapsCreated += 1;
  }

  work = touch({
    ...work,
    maps: {
      ...work.maps,
      [mapId]: {
        ...work.maps[mapId],
        generation: { kind: "structure", spec, generationId, appliedAt: Date.now() },
      },
    },
  });
  return {
    project: work,
    generationId,
    warnings,
    added,
    removed,
    markersCreated,
    mapsCreated,
    mapsRemoved,
    mapsKept,
    stats: result.stats,
  };
}

function collectDescendants(maps: Record<MapId, MapNode>, mapId: MapId): Set<MapId> {
  const result = new Set<MapId>([mapId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const map of Object.values(maps)) {
      if (map.parentId && result.has(map.parentId) && !result.has(map.id)) {
        result.add(map.id);
        changed = true;
      }
    }
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIsoDate(value: unknown): boolean {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function validateEntityShape(raw: unknown, where: string): LocationLinkEntity {
  if (!isRecord(raw)) throw new ValidationError(`${where}: сущность повреждена`);
  if (raw.kind !== "location-link") throw new ValidationError(`${where}: неизвестный тип сущности`);
  if (typeof raw.id !== "string" || !raw.id) throw new ValidationError(`${where}: у сущности нет id`);
  if (typeof raw.x !== "number" || typeof raw.y !== "number") {
    throw new ValidationError(`${where}: у сущности нет координат`);
  }
  if (typeof raw.label !== "string") throw new ValidationError(`${where}: у сущности нет подписи`);
  if (typeof raw.targetMapId !== "string" || !raw.targetMapId) {
    throw new ValidationError(`${where}: у сущности нет целевой карты`);
  }
  if (!isIsoDate(raw.createdAt) || !isIsoDate(raw.updatedAt)) {
    throw new ValidationError(`${where}: повреждены даты сущности`);
  }
  const entity = raw as unknown as LocationLinkEntity;
  // Миграция: маркеры до итерации 4 не имеют origin — считаем ручными.
  entity.origin = raw.origin === "generated" ? "generated" : "manual";
  if (typeof raw.generationId === "string" && raw.generationId) {
    entity.generationId = raw.generationId;
  }
  // Флаг видимости игроку (итерация 7): по умолчанию true.
  if (raw.playerVisible === false) {
    entity.playerVisible = false;
  }
  // Иконка (итерация 10): битая ссылка отбрасывается.
  entity.iconId = tryValidateIconId(raw.iconId);
  // Подпись на холсте (итерация 13): толерантная нормализация.
  if (raw.labelShow === false) {
    entity.labelShow = false;
  }
  if (raw.labelPos === "below") {
    entity.labelPos = "below";
  }
  if (typeof raw.labelSize === "number" && Number.isFinite(raw.labelSize)) {
    entity.labelSize = Math.max(8, Math.min(32, raw.labelSize));
  }
  return entity;
}

function validateEntity(raw: unknown, maps: Record<MapId, MapNode>, where: string): LocationLinkEntity {
  const entity = validateEntityShape(raw, where);
  if (!maps[entity.targetMapId]) {
    throw new ValidationError(`${where}: маркер ссылается на отсутствующую карту`);
  }
  return entity;
}

// Архив удалённых маркеров появился после первых файлов формата v1:
// в них поле отсутствует, читаем как пустой архив.
function validateArchive(raw: unknown, where: string): ArchivedMarker[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new ValidationError(`${where}: архив удалённых маркеров повреждён`);
  return raw.map((entry, i) => {
    const place = `${where}, запись №${i + 1}`;
    if (!isRecord(entry)) throw new ValidationError(`${place}: запись повреждена`);
    const entity = validateEntityShape(entry.entity, `${place}: маркер`);
    if (typeof entry.sourceMapId !== "string" || !entry.sourceMapId) {
      throw new ValidationError(`${place}: нет карты-источника`);
    }
    const archivedAt = entry.archivedAt;
    if (typeof archivedAt !== "string" || !isIsoDate(archivedAt)) {
      throw new ValidationError(`${place}: повреждена дата архивации`);
    }
    return { entity, sourceMapId: entry.sourceMapId, archivedAt };
  });
}

/* ---------- Легенда и примитивы: валидация с миграцией ---------- */

const LEGEND_SHAPES = new Set<string>(["point", "line", "area", "label"]);

/**
 * Разбирает легенду. Файлы итерации 1 поля legend не имеют —
 * им создаются 4 базовых типа (миграция). Битые записи пропускаются;
 * если валидных типов нет вообще — безопасный фолбэк на базовые.
 */
function validateLegend(raw: unknown): LegendType[] {
  if (raw === undefined) return createDefaultLegend();
  if (!Array.isArray(raw)) throw new ValidationError("Легенда повреждена: это не список типов");
  const seen = new Set<string>();
  const result: LegendType[] = [];
  for (const rawType of raw) {
    if (!isRecord(rawType)) continue;
    if (typeof rawType.id !== "string" || !rawType.id || seen.has(rawType.id)) continue;
    if (typeof rawType.name !== "string" || !rawType.name.trim()) continue;
    if (typeof rawType.shape !== "string" || !LEGEND_SHAPES.has(rawType.shape)) continue;
    if (typeof rawType.color !== "string" || !rawType.color) continue;
    const createdAt = rawType.createdAt;
    const updatedAt = rawType.updatedAt;
    if (typeof createdAt !== "string" || !isIsoDate(createdAt)) continue;
    if (typeof updatedAt !== "string" || !isIsoDate(updatedAt)) continue;
    seen.add(rawType.id);
    const iconId = tryValidateIconId(rawType.iconId);
    const opacity =
      typeof rawType.opacity === "number" && Number.isFinite(rawType.opacity)
        ? Math.min(1, Math.max(0, rawType.opacity))
        : 1;
    const strokeWidth =
      typeof rawType.strokeWidth === "number" && Number.isFinite(rawType.strokeWidth)
        ? Math.min(20, Math.max(1, rawType.strokeWidth))
        : 2;
    result.push({
      id: rawType.id,
      name: rawType.name.trim(),
      category: typeof rawType.category === "string" ? rawType.category : "",
      shape: rawType.shape as LegendShape,
      color: rawType.color,
      opacity,
      strokeWidth,
      strokeStyle: rawType.strokeStyle === "dashed" ? "dashed" : "solid",
      visible: rawType.visible !== false,
      isBuiltin: rawType.isBuiltin === true,
      ...(iconId ? { iconId } : null),
      createdAt,
      updatedAt,
    });
  }
  return result.length > 0 ? result : createDefaultLegend();
}

function tryValidatePrimitive(raw: unknown, legend: LegendType[]): Primitive | null {
  try {
    if (!isRecord(raw)) return null;
    if (raw.kind !== "point" && raw.kind !== "line" && raw.kind !== "area" && raw.kind !== "label") {
      return null;
    }
    if (typeof raw.id !== "string" || !raw.id) return null;
    if (!isIsoDate(raw.createdAt) || !isIsoDate(raw.updatedAt)) return null;
    const kind = raw.kind as PrimitiveKind;
    // Миграция: у примитивов до итерации 3 нет origin — считаем ручными.
    const origin = raw.origin === "generated" ? ("generated" as const) : ("manual" as const);
    const base = {
      id: raw.id,
      kind,
      origin,
      name:
        typeof raw.name === "string" && raw.name.trim()
          ? raw.name.trim()
          : PRIMITIVE_BASE_NAME[kind],
      note: typeof raw.note === "string" ? raw.note : "",
      visible: raw.visible !== false,
      locked: raw.locked === true,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
    };
    if (origin === "generated" && typeof raw.generationId === "string" && raw.generationId) {
      (base as Record<string, unknown>).generationId = raw.generationId;
    }
    // Флаг видимости игроку (итерация 7): по умолчанию true.
    if (raw.playerVisible === false) {
      (base as Record<string, unknown>).playerVisible = false;
    }
    // typeId: должен ссылаться на существующий тип той же формы;
    // иначе — фолбэк на первый подходящий тип, а если типов такой
    // формы нет — примитив выбрасывается (безопасно, не краш).
    const byShape = legend.filter((t) => t.shape === kind);
    let typeId = typeof raw.typeId === "string" ? raw.typeId : "";
    if (!byShape.some((t) => t.id === typeId)) {
      if (byShape.length === 0) return null;
      typeId = byShape[0].id;
    }
    if (kind === "point") {
      if (typeof raw.x !== "number" || typeof raw.y !== "number") return null;
      return { ...base, typeId, x: raw.x, y: raw.y } as Primitive;
    }
    if (kind === "label") {
      if (typeof raw.x !== "number" || typeof raw.y !== "number") return null;
      const fontSize =
        typeof raw.fontSize === "number" && Number.isFinite(raw.fontSize)
          ? Math.max(8, Math.min(72, raw.fontSize))
          : 14;
      return {
        ...base,
        typeId,
        x: raw.x,
        y: raw.y,
        text: typeof raw.text === "string" ? raw.text : "",
        fontSize,
      } as Primitive;
    }
    if (!Array.isArray(raw.points)) return null;
    const points: Vec2[] = [];
    for (const pt of raw.points) {
      if (!isRecord(pt) || typeof pt.x !== "number" || typeof pt.y !== "number") return null;
      points.push({ x: pt.x, y: pt.y });
    }
    if (kind === "line" && points.length < 2) return null;
    if (kind === "area" && points.length < 3) return null;
    return { ...base, typeId, points } as Primitive;
  } catch {
    return null;
  }
}

function validatePrimitives(raw: unknown, legend: LegendType[], where: string): Primitive[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new ValidationError(`${where}: список примитивов повреждён`);
  const result: Primitive[] = [];
  for (const rawPrimitive of raw) {
    const primitive = tryValidatePrimitive(rawPrimitive, legend);
    if (primitive) result.push(primitive);
  }
  return result;
}

/**
 * Толерантный разбор тумана (итерация 7): отсутствие поля у старых
 * карт — всё раскрыто (undefined); битые маски отбрасываются без краха.
 */
function tryValidateFog(raw: unknown): FogState | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) return undefined;
  const fog = emptyFog();
  for (const category of ["landscape", "topography", "objects"] as const) {
    const mask = raw[category];
    if (!isRecord(mask)) continue;
    fog[category] = {
      inverted: mask.inverted === true,
      tiles: Array.isArray(mask.tiles)
        ? mask.tiles.filter((t): t is number => typeof t === "number" && Number.isInteger(t)).sort((a, b) => a - b)
        : [],
    };
  }
  return fog;
}

/** Обновляет туман карты (одна запись истории на действие мастера). */
export function setMapFog(project: Project, mapId: MapId, fog: FogState): Project {
  const map = project.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  return touch({
    ...project,
    maps: { ...project.maps, [mapId]: { ...map, fog, updatedAt: now() } },
  });
}

/**
 * Проверяет map.generation (union: terrain | structure). Повреждённая
 * спека не роняет загрузку: генерация считается неприменённой (поле
 * отбрасывается). Запись без kind — наследие итерации 3, трактуется
 * как terrain (миграция).
 */
function tryValidateGeneration(raw: unknown): MapGeneration | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) return undefined;
  if (typeof raw.generationId !== "string" || !raw.generationId) return undefined;
  if (typeof raw.appliedAt !== "number" || !Number.isFinite(raw.appliedAt)) return undefined;
  const spec = raw.spec;
  if (!isRecord(spec)) return undefined;
  const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (
    !isRecord(spec.bounds) ||
    !num(spec.bounds.x) ||
    !num(spec.bounds.y) ||
    !num(spec.bounds.width) ||
    !num(spec.bounds.height) ||
    spec.bounds.width <= 0 ||
    spec.bounds.height <= 0
  ) {
    return undefined;
  }
  if (!isRecord(spec.typeMapping)) return undefined;
  for (const shape of ["area", "line", "point", "label"]) {
    if (typeof spec.typeMapping[shape] !== "string") return undefined;
  }
  if (!isRecord(spec.labels) || typeof spec.labels.enabled !== "boolean") return undefined;
  if (typeof spec.seed !== "string") return undefined;

  const kind = raw.kind === "structure" ? "structure" : "terrain";
  if (kind === "structure") {
    const ARCHETYPES = new Set(["cellular", "linear", "radial", "cluster", "open", "mixed"]);
    if (typeof spec.archetype !== "string" || !ARCHETYPES.has(spec.archetype)) return undefined;
    if (
      !num(spec.density) ||
      !num(spec.cellScale) ||
      !num(spec.irregularity) ||
      !num(spec.connectivity) ||
      !num(spec.sizeVariance) ||
      !num(spec.pointDensity) ||
      !num(spec.nestedCount) ||
      !num(spec.margin) ||
      !num(spec.detail)
    ) {
      return undefined;
    }
    return {
      kind: "structure",
      spec: spec as unknown as import("./types").StructureSpec,
      generationId: raw.generationId,
      appliedAt: raw.appliedAt,
    };
  }
  if (
    !num(spec.relief) ||
    !num(spec.moisture) ||
    !num(spec.temperature) ||
    !num(spec.fluidLevel) ||
    !num(spec.areaDensity) ||
    !num(spec.lineDensity) ||
    !num(spec.pointDensity) ||
    !num(spec.detail) ||
    !num(spec.fieldScale)
  ) {
    return undefined;
  }
  return {
    kind: "terrain",
    spec: spec as unknown as import("./types").GenerationSpec,
    generationId: raw.generationId,
    appliedAt: raw.appliedAt,
  };
}

export function validateProject(raw: unknown): Project {
  if (!isRecord(raw)) throw new ValidationError("Файл не является проектом MapGen");
  if (raw.format !== PROJECT_FORMAT) {
    throw new ValidationError("Файл не является проектом MapGen (нет метки формата)");
  }
  // Миграция: проекты формата v1 (до профилей) открываются и далее
  // сохраняются уже как v2. Идемпотентно: v2 проходит без изменений.
  if (raw.version !== PROJECT_VERSION && raw.version !== 1) {
    throw new ValidationError(
      `Неподдерживаемая версия формата: ${String(raw.version)}. Ожидается ${PROJECT_VERSION}.`,
    );
  }
  raw.version = PROJECT_VERSION;
  if (typeof raw.id !== "string" || !raw.id) {
    throw new ValidationError("В проекте отсутствует id");
  }
  if (typeof raw.title !== "string") throw new ValidationError("В проекте отсутствует название");
  if (!isRecord(raw.maps)) throw new ValidationError("В проекте отсутствует список карт");
  if (typeof raw.rootMapId !== "string" || !raw.maps[raw.rootMapId]) {
    throw new ValidationError("В проекте отсутствует корневая карта");
  }
  if (!isIsoDate(raw.createdAt) || !isIsoDate(raw.updatedAt)) {
    throw new ValidationError("В проекте повреждены даты");
  }

  const legend = validateLegend(raw.legend);

  const maps: Record<MapId, MapNode> = {};
  for (const [mapId, rawMap] of Object.entries(raw.maps)) {
    const where = `Карта «${mapId}»`;
    if (!isRecord(rawMap)) throw new ValidationError(`${where}: данные повреждены`);
    if (rawMap.id !== mapId) throw new ValidationError(`${where}: id не совпадает с ключом`);
    if (typeof rawMap.name !== "string" || !rawMap.name) {
      throw new ValidationError(`${where}: нет названия`);
    }
    if (rawMap.parentId !== null && typeof rawMap.parentId !== "string") {
      throw new ValidationError(`${where}: повреждён родитель`);
    }
    if (!Array.isArray(rawMap.entities)) {
      throw new ValidationError(`${where}: список сущностей повреждён`);
    }
    if (!isIsoDate(rawMap.createdAt) || !isIsoDate(rawMap.updatedAt)) {
      throw new ValidationError(`${where}: повреждены даты`);
    }
    maps[mapId] = rawMap as unknown as MapNode;
  }

  // Проверяем сущности и родительские связи после того, как все карты разобраны.
  for (const [mapId, map] of Object.entries(maps)) {
    if (mapId !== raw.rootMapId) {
      if (!map.parentId || !maps[map.parentId]) {
        throw new ValidationError(`Карта «${map.name}» ссылается на отсутствующего родителя`);
      }
    } else if (map.parentId !== null) {
      throw new ValidationError("Корневая карта не должна иметь родителя");
    }
    map.entities = map.entities.map((e, i) => validateEntity(e, maps, `Карта «${map.name}», сущность №${i + 1}`));
    map.primitives = validatePrimitives(map.primitives, legend, `Карта «${map.name}»`);
    map.fog = tryValidateFog(map.fog);
    map.grid = tryValidateGrid(map.grid);
    map.underlay = tryValidateUnderlay(map.underlay);
    map.battle = tryValidateBattleApplication(map.battle);
    map.physicalSize = tryValidatePhysicalSize(map.physicalSize);
    map.generation = tryValidateGeneration(map.generation);
    // Токены (итерация 10): отсутствие = пусто (миграция); битые записи отбрасываются.
    const rawMapRecord = raw.maps[mapId] as Record<string, unknown>;
    const rawTokens = Array.isArray(rawMapRecord.tokens) ? (rawMapRecord.tokens as unknown[]) : [];
    map.tokens = rawTokens
      .map((t, i) => tryValidateTokenEntity(t, i))
      .filter((t): t is TokenEntity => t !== null);
  }

  raw.markerArchive = validateArchive(raw.markerArchive, "Архив удалённых маркеров");
  raw.legend = legend;
  // Профиль-снапшот (итерация 5): повреждённый снапшот отбрасывается
  // без краха — проект остаётся рабочим, просто без данных профиля.
  if (raw.profileSnapshot !== undefined) {
    try {
      const parsed = validateSettingProfile(raw.profileSnapshot);
      raw.profileSnapshot = parsed.profile;
    } catch {
      raw.profileSnapshot = undefined;
    }
  }
  if (raw.activeProfileId !== undefined && typeof raw.activeProfileId !== "string") {
    raw.activeProfileId = undefined;
  }
  // Состояния токенов (итерация 10): отсутствие = базовые состояния.
  raw.tokenStates = normalizeTokenStates(raw.tokenStates);
  // Прегенерация (итерация 18): отсутствие = не настраивалась;
  // повреждённое состояние отбрасывается, нетерминальные задания
  // помечаются прерванными перезапуском.
  raw.pregen = tryValidatePregen(raw.pregen);

  return raw as unknown as Project;
}

/* ---------- Удаление по области (фикс F2) ---------- */

export interface AreaSelection {
  primitiveIds: EntityId[];
  markerIds: EntityId[];
  tokenIds: EntityId[];
  /** Заблокированные объекты в рамке — пропускаются, считаем их. */
  lockedSkipped: number;
}

/**
 * Что попадает в рамку удаления. Правило попадания: точка/подпись —
 * координата внутри; линия/область — любая вершина внутри ИЛИ bbox
 * пересекает рамку; маркер/токен — центр внутри. Locked не входят.
 */
export function selectAreaContents(map: MapNode, rect: Rect): AreaSelection {
  const inside = (p: Vec2) =>
    p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height;
  const out: AreaSelection = { primitiveIds: [], markerIds: [], tokenIds: [], lockedSkipped: 0 };
  for (const p of map.primitives) {
    if (p.locked) {
      const hit =
        p.kind === "point" || p.kind === "label"
          ? inside({ x: p.x, y: p.y })
          : p.points.some(inside) || bboxOfPoints(p.points).maxX >= rect.x && bboxOfPoints(p.points).minX <= rect.x + rect.width && bboxOfPoints(p.points).maxY >= rect.y && bboxOfPoints(p.points).minY <= rect.y + rect.height;
      if (hit) out.lockedSkipped += 1;
      continue;
    }
    if (p.kind === "point" || p.kind === "label") {
      if (inside({ x: p.x, y: p.y })) out.primitiveIds.push(p.id);
    } else {
      const box = bboxOfPoints(p.points);
      const bboxHits =
        box.maxX >= rect.x && box.minX <= rect.x + rect.width && box.maxY >= rect.y && box.minY <= rect.y + rect.height;
      if (p.points.some(inside) || bboxHits) out.primitiveIds.push(p.id);
    }
  }
  for (const e of map.entities) {
    // У маркеров-локаций нет блокировки: попавший в рамку — в архив.
    if (inside({ x: e.x, y: e.y })) {
      out.markerIds.push(e.id);
    }
  }
  for (const t of map.tokens ?? []) {
    if (inside({ x: t.x, y: t.y })) {
      if (t.locked) out.lockedSkipped += 1;
      else out.tokenIds.push(t.id);
    }
  }
  return out;
}

export interface DeleteAreaResult {
  project: Project;
  archivedMarkers: number;
}

/**
 * Удаляет содержимое рамки одной транзакцией: примитивы и токены —
 * безвозвратно (undo через журнал), маркеры — через архив итерации 1.5
 * (дочерние карты не удаляются). Одна запись истории — на уровне store.
 */
export function deleteAreaContents(
  project: Project,
  mapId: MapId,
  selection: AreaSelection,
): DeleteAreaResult {
  let next = deletePrimitives(project, mapId, selection.primitiveIds);
  const map = next.maps[mapId];
  if (!map) throw new Error("Карта не найдена");
  if (selection.tokenIds.length > 0) {
    const idSet = new Set(selection.tokenIds);
    const ts = now();
    next = touch({
      ...next,
      maps: {
        ...next.maps,
        [mapId]: { ...map, tokens: (map.tokens ?? []).filter((t) => !idSet.has(t.id)), updatedAt: ts },
      },
    });
  }
  let archived = 0;
  for (const id of selection.markerIds) {
    next = deleteMarker(next, mapId, id);
    archived += 1;
  }
  return { project: next, archivedMarkers: archived };
}
