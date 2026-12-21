export type MapId = string;
export type EntityId = string;

export const PROJECT_FORMAT = "mapgen-project";
export const PROJECT_VERSION = 2;

export interface Project {
  format: typeof PROJECT_FORMAT;
  version: typeof PROJECT_VERSION;
  id: string;
  title: string;
  rootMapId: MapId;
  maps: Record<MapId, MapNode>;
  markerArchive: ArchivedMarker[];
  /** Типы легенды на уровне проекта (итерация 2). */
  legend: LegendType[];
  /** Активный профиль сеттинга (итерация 5). */
  activeProfileId?: string;
  /** Встроенная копия применённого профиля — самодостаточность проекта. */
  profileSnapshot?: SettingProfile;
  /** Состояния токенов (итерация 10): базовые + пользовательские. */
  tokenStates?: import("./tokens").TokenStateDef[];
  /** Прегенерация (итерация 18, направление MapForge): спека + версии. */
  pregen?: import("./pregen/types").PregenState;
  createdAt: string;
  updatedAt: string;
}

/**
 * Маркер, удалённый с карты. Хранит сущность в состоянии на момент
 * удаления: восстановление вернёт прежние координаты и targetMapId.
 * Записи архива переживают сохранение/загрузку проекта.
 */
export interface ArchivedMarker {
  entity: LocationLinkEntity;
  /** Карта, с которой маркер был удалён. */
  sourceMapId: MapId;
  archivedAt: string;
}

export interface MapScale {
  enabled: boolean;
  unitsPerWorldUnit?: number;
  unitLabel?: string;
  /** Единиц масштаба на одну клетку сетки (итерация 9; для рулетки). */
  unitsPerCell?: number;
}

/**
 * Физический размер карты (фикс F6): привязка физических величин
 * (ширина/высота в единицах вроде «км» или «м») к мировому охвату
 * в условных единицах холста. Отсутствие = размер не задан (миграция).
 */
export interface PhysicalMapSize {
  /** Ширина карты в единицах измерения. */
  width: number;
  /** Высота карты в единицах измерения. */
  height: number;
  /** Подпись единицы (км, м, мили…), свободный текст. */
  unitLabel?: string;
  /** Мировой охват по ширине (усл. ед.), которому соответствует width. */
  worldWidth: number;
  /** Мировой охват по высоте (усл. ед.), которому соответствует height. */
  worldHeight: number;
}

/* ---------- Генеративное поле боя (итерация 12) ---------- */

/**
 * Спека виртуального увеличения: участок родительской карты
 * (центр + размер в её мировых единицах) превращается в детальную
 * баттл-карту. Хранится на дочерней карте (map.battle) — это делает
 * перегенерацию самодостаточной и миграцию тривиальной.
 */
export interface BattleFieldSpec {
  center: Vec2;
  size: { width: number; height: number };
  /** Масштаб дочерней карты: единиц масштаба на клетку сетки. */
  targetUnitsPerCell: number;
  seed: string;
  /** 0..1 — уровень детализации порождаемой местности. */
  detail: number;
  /** Типы легенды для генерируемых деталей (shape соответствует kind). */
  typeMapping: { area: string; line: string; point: string };
}

/** Применение генеративного поля боя на дочерней карте. */
export interface BattleApplication {
  spec: BattleFieldSpec;
  generationId: string;
  appliedAt: string;
}

/* ---------- Подложка (итерация 11) ---------- */

/**
 * Картинка-подложка под картой: мастер видит её под примитивами и может
 * обводить. В проекцию игрока НЕ входит никогда. Хранится в проекте
 * как data URL.
 */
export interface UnderlaySettings {
  /** PNG/JPEG как data URL. */
  dataUrl: string;
  /** Имя файла — для показа в интерфейсе. */
  name: string;
  naturalWidth: number;
  naturalHeight: number;
  /** Непрозрачность 0..1. */
  opacity: number;
  /** Видимость на холсте мастера. */
  visible: boolean;
  /** Показывать подложку игрокам (итерация 17). По умолчанию выключено:
   * подложка — рабочий материал мастера, включение — явное действие. */
  playerVisible?: boolean;
  /** Левый верхний угол в мировых координатах. */
  x: number;
  y: number;
  /** Ширина изображения в мировых единицах. */
  worldWidth: number;
  /** Высота в мировых единицах (фикс F5). Отсутствие = высота вычисляется
   * из пропорций картинки («Сохранять пропорции»). Миграция: у старых
   * подложек поля нет — поведение прежнее. */
  worldHeight?: number;
  createdAt: string;
  updatedAt: string;
}

/* ---------- Сетка и привязки (итерация 9) ---------- */

export type GridType = "square" | "hex";

/** Настраиваемая сетка карты. Хранится на карте, рисуется под примитивами. */
export interface GridSettings {
  enabled: boolean;
  /** square — квадратная; hex — гексагональная (pointy-top). */
  type: GridType;
  /** Размер ячейки в мировых единицах (сторона квадрата / шаг между центрами гексов по горизонтали). */
  size: number;
  color: string;
  /** Прозрачность линий 0..1. */
  opacity: number;
  /** Подписи координат ячеек. */
  showCoords: boolean;
  /** Снап сущностей и маркеров к сетке при перемещении. */
  snap: boolean;
}

export interface MapView {
  centerX: number;
  centerY: number;
  zoom: number;
}

export interface MapNode {
  id: MapId;
  name: string;
  parentId: MapId | null;
  scale?: MapScale;
  /** Физический размер карты (фикс F6). Отсутствие = размер не задан (миграция). */
  physicalSize?: PhysicalMapSize;
  /** Настраиваемая сетка (итерация 9). Отсутствие = сетка выключена (миграция). */
  grid?: GridSettings;
  /** Картинка-подложка (итерация 11). Только мастер, игроку не передаётся. */
  underlay?: UnderlaySettings;
  /** Генеративное поле боя (итерация 12): дочерняя карта создана
   * виртуальным увеличением участка родителя. */
  battle?: BattleApplication;
  entities: Entity[];
  /** Нарисованные вручную примитивы (итерация 2). */
  primitives: Primitive[];
  /** Токены баттл-сцен (итерация 10). Миграция: отсутствие = []. */
  tokens?: import("./tokens").TokenEntity[];
  /** Туман войны: три независимые маски (итерация 7). */
  fog?: FogState;
  /** Последнее применение генерации на этой карте (итерация 3/4). */
  generation?: MapGeneration;
  /** Карта создана как вложенная при генерации структуры (итерация 4). */
  createdByGeneration?: boolean;
  view?: MapView;
  createdAt: string;
  updatedAt: string;
}

/* ---------- Туман войны (итерация 7) ---------- */

/** Категории тумана — независимые маски. */
export type FogCategory = "landscape" | "topography" | "objects";

/**
 * Маска одной категории. Мир бесконечен, поэтому храним разреженное
 * множество скрытых тайлов + флаг инверсии:
 * скрыто = inverted XOR (тайл в множестве).
 * По умолчанию (нет fog) — всё раскрыто (миграция старых карт).
 */
export interface FogMask {
  /** false: скрыты только тайлы из tiles; true: скрыто всё, КРОМЕ tiles. */
  inverted: boolean;
  /** Отсортированные упакованные ключи тайлов. */
  tiles: number[];
}

export interface FogState {
  landscape: FogMask;
  topography: FogMask;
  objects: FogMask;
}

export type Entity = LocationLinkEntity;

export interface LocationLinkEntity {
  id: EntityId;
  kind: "location-link";
  x: number;
  y: number;
  label: string;
  targetMapId: MapId;
  /** Происхождение: создан вручную или генерацией структуры (итерация 4). */
  origin?: PrimitiveOrigin;
  generationId?: string;
  /** Вид локации из профиля, необязательно (итерация 5). */
  kindId?: string;
  /** Иконка из библиотеки (итерация 10.1, id вида "g3.m1"). */
  iconId?: string;
  /** Подпись на холсте (итерация 13): по умолчанию показана (label). */
  labelShow?: boolean;
  labelPos?: "above" | "below";
  labelSize?: number;
  /** Флаг «показывать игрокам» (итерация 7/8); по умолчанию true. */
  playerVisible?: boolean;
  createdAt: string;
  updatedAt: string;
}

/* ---------- Генерация (итерация 3) ---------- */

/** Сеттинг-агностичная спецификация генерации. */
export interface GenerationSpec {
  seed: string;
  /** 0..1 — амплитуда и резкость рельефа */
  relief: number;
  /** 0..1 */
  moisture: number;
  /** -1..1 */
  temperature: number;
  /** 0..1 — порог жидкости (изолиния) */
  fluidLevel: number;
  /** 0..1 */
  areaDensity: number;
  /** 0..1 */
  lineDensity: number;
  /** 0..1 */
  pointDensity: number;
  /** 0..1 — число октав и сила упрощения */
  detail: number;
  /** частота структур поля */
  fieldScale: number;
  bounds: { x: number; y: number; width: number; height: number };
  typeMapping: { area: string; line: string; point: string; label: string };
  labels: { enabled: boolean };
  /** Правила именования, встроенные в спеку для воспроизводимости (итерация 5). */
  naming?: SpecNaming;
  /** Имя вида местности из профиля — только для описаний, не влияет на расчёт. */
  kindName?: string;
}

export type MapGeneration =
  | { kind: "terrain"; spec: GenerationSpec; generationId: string; appliedAt: number }
  | { kind: "structure"; spec: StructureSpec; generationId: string; appliedAt: number };

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type StructureArchetype = "cellular" | "linear" | "radial" | "cluster" | "open" | "mixed";

/** Сеттинг-агностичная спецификация генерации структуры локации. */
export interface StructureSpec {
  seed: string;
  archetype: StructureArchetype;
  /** 0..1 — заполнение области */
  density: number;
  /** 0..1 — характерный размер элемента */
  cellScale: number;
  /** 0..1 — отклонение от регулярности */
  irregularity: number;
  /** 0..1 — количество связей */
  connectivity: number;
  /** 0..1 — разброс размеров */
  sizeVariance: number;
  /** 0..1 — количество узловых точек */
  pointDensity: number;
  /** 0..8 — вложенные локации */
  nestedCount: number;
  /** 0..1 — отступ от границ */
  margin: number;
  /** 0..1 — детализация и упрощение */
  detail: number;
  bounds: Rect;
  typeMapping: { area: string; line: string; point: string; label: string };
  labels: { enabled: boolean };
  /** Правила именования, встроенные в спеку для воспроизводимости (итерация 5). */
  naming?: SpecNaming;
  /** Вид вложенных локаций из профиля (итерация 5). */
  nestedKindId?: string;
  /** Имя вида локации из профиля — только для описаний, не влияет на расчёт. */
  kindName?: string;
}

/** Правила именования, вшитые в спеку генерации. */
export interface SpecNaming {
  area?: NamingRule;
  line?: NamingRule;
  point?: NamingRule;
  label?: NamingRule;
  location?: NamingRule;
}

/* ---------- Профили сеттинга (итерация 5) ---------- */

export interface ProfileCategory {
  id: string;
  name: string;
  order: number;
}

export interface NamingRule {
  id: string;
  name: string;
  appliesTo: "area" | "line" | "point" | "label" | "location";
  /** Шаблон вида "{A} {B}" — ключи подставляются из списков. */
  pattern: string;
  /** Списки слов: ключ шаблона → варианты. Всё приходит из данных пользователя. */
  lists: Record<string, string[]>;
}

export interface LocationKind {
  id: string;
  name: string;
  categoryId?: string;
  archetype: StructureArchetype;
  defaults: Partial<StructureSpec>;
  typeMapping: { area: string; line: string; point: string; label: string };
  namingRuleId?: string;
  nestedKindId?: string;
}

export interface TerrainKind {
  id: string;
  name: string;
  categoryId?: string;
  defaults: Partial<GenerationSpec>;
  typeMapping: { area: string; line: string; point: string; label: string };
  namingRuleId?: string;
}

/** Профиль сеттинга — чистые данные, без семантики в коде ядра. */
export interface SettingProfile {
  id: string;
  name: string;
  description: string;
  version: number;
  categories: ProfileCategory[];
  legendTypes: LegendType[];
  namingRules: NamingRule[];
  locationKinds: LocationKind[];
  terrainKinds: TerrainKind[];
  createdAt: number;
  updatedAt: number;
}

export interface StructureNested {
  x: number;
  y: number;
  label: string;
}

export interface StructureStats {
  areas: number;
  lines: number;
  points: number;
  labels: number;
  nested: number;
  vertices: number;
}

export interface StructureResult {
  primitives: Primitive[];
  nested: StructureNested[];
  stats: StructureStats;
  warnings: string[];
}

/* ---------- Примитивы (итерация 2) ---------- */

export type PrimitiveOrigin = "manual" | "generated";
export type PrimitiveKind = "point" | "line" | "area" | "label";
export type LegendShape = PrimitiveKind;

export interface Vec2 {
  x: number;
  y: number;
}

interface PrimitiveBase {
  id: EntityId;
  kind: PrimitiveKind;
  name: string;
  /** Ссылка на тип легенды. */
  typeId: string;
  /** Происхождение: нарисован вручную или создан генерацией. */
  origin: PrimitiveOrigin;
  /** Для origin='generated' — id применения генерации (защита правок). */
  generationId?: string;
  /** Флаг «показывать игрокам» (итерация 7/8); по умолчанию true. */
  playerVisible?: boolean;
  /** Произвольная заметка мастера. */
  note: string;
  visible: boolean;
  locked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PointPrimitive extends PrimitiveBase {
  kind: "point";
  x: number;
  y: number;
}

export interface LinePrimitive extends PrimitiveBase {
  kind: "line";
  /** Минимум 2 точки; линия не обязана быть замкнутой. */
  points: Vec2[];
}

export interface AreaPrimitive extends PrimitiveBase {
  kind: "area";
  /** Минимум 3 вершины; область — замкнутый полигон. */
  points: Vec2[];
}

export interface LabelPrimitive extends PrimitiveBase {
  kind: "label";
  x: number;
  y: number;
  text: string;
  fontSize: number;
}

export type Primitive = PointPrimitive | LinePrimitive | AreaPrimitive | LabelPrimitive;

/* ---------- Легенда (итерация 2) ---------- */

export type StrokeStyleKind = "solid" | "dashed";

/** Тип легенды: нейтральный стиль, который пользователь присваивает примитивам. */
export interface LegendType {
  id: string;
  name: string;
  category: string;
  shape: LegendShape;
  color: string;
  /** 0..1 */
  opacity: number;
  strokeWidth: number;
  strokeStyle: StrokeStyleKind;
  visible: boolean;
  /** Базовые типы защищены: нельзя менять форму, можно удалить только
   *  при ненулевом остаточном покрытии формы (см. core/project.ts). */
  isBuiltin: boolean;
  /** Иконка из библиотеки (итерация 10.1, id вида "g3.m1"). */
  iconId?: string;
  createdAt: string;
  updatedAt: string;
}
