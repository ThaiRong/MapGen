/**
 * Прегенерация (итерация 18, направление MapForge): контракт MapSpec,
 * модель заданий и версий генераций.
 *
 * Направление реализуется в текущем стеке TS/Tauri: «бэкенд» ТЗ —
 * внутренние сервисы приложения, без сетевого API. Принципы PROJECT_BRIEF
 * сохранены: ядро итераций 1–17 остаётся сеттинг-агностичным, семантика
 * (биомы, вода, горы) живёт только в ДАННЫХ спеки и декларативных
 * определениях биомов — в коде движка нет логики «по имени биома».
 * Численные этапы (DEM, гидрография, рендер) — итерации 19+, здесь
 * только каркас: типы, валидация, очередь, артефакты, mock-пайплайн.
 */

/* ---------- MapSpec: параметры прегенерации ---------- */

/** Размер территории (физический) — отдельно от размера изображения. */
export interface TerritorySize {
  widthKm: number;
  heightKm: number;
}

/** Выходное изображение и внутренняя расчётная сетка. */
export interface OutputSettings {
  widthPx: number;
  heightPx: number;
  /** Лимит внутренней сетки по большей стороне (ячейки). */
  internalGridMax: number;
  /**
   * Политика при расхождении соотношения сторон территории и выхода:
   * "error" — структурированная ошибка (по умолчанию);
   * "fit" — пользователь осознанно выбрал вписывание, предупреждение.
   */
  aspectMode: "error" | "fit";
}

export interface ElevationSettings {
  /** Максимальная высота суши, м над условным уровнем моря. */
  maxElevationM: number;
  seaLevelM: number;
}

export interface ReliefSettings {
  /** 0..1 — сила рельефа. */
  strength: number;
  /** 0..1 — шероховатость (мягкие холмы ↔ острые хребты). */
  roughness: number;
  /** Характерный масштаб горных структур, км. */
  mountainScaleKm: number;
  /** Амплитуда равнин, м. */
  plainAmplitudeM: number;
  /** 0..1 — соотношение гор и холмов (0 = только холмы). */
  mountainsHillsRatio: number;
}

export interface WaterSettings {
  /** 0..1 — доля воды (0 = вся суша, 1 = вся вода). */
  landWaterRatio: number;
  /** 0..1 — доля озёр среди воды. */
  lakeShare: number;
  /** 0..1 — плотность речной сети. */
  riverDensity: number;
  /** Прорезать русла в DEM (когда DEM появится в итерации 20+). */
  carveChannels: boolean;
  /** Разрешить полностью водную карту (по умолчанию — ошибка). */
  allowAllWater: boolean;
}

export interface CoverSettings {
  /** 0..1 — доля лесного покрова (вне выбранных биомов). */
  forestShare: number;
  /** 0..1 — доля сухих/открытых территорий. */
  dryShare: number;
}

/**
 * Биом — декларативные ДАННЫЕ, не код: набор весов и числовых
 * параметров. Движок читает только числа; смысл имён задаёт
 * пользователь. Предустановленные биомы — в biomesData.ts.
 */
export interface BiomeEntry {
  id: string;
  name: string;
  /** 0..1 — вес биома при размещении. */
  weight: number;
  /** Числовые параметры: лес, сухость, рельеф, влажность. */
  params: {
    forestShare: number;
    dryShare: number;
    reliefStrength: number;
    moisture: number;
  };
}

export interface SettlementsSettings {
  /** Сколько населённых пунктов разместить. */
  count: number;
  /** Градация размеров 1..10: 1 — деревня (~10 домов), 10 — мегаполис. */
  minSize: number;
  maxSize: number;
  placement: {
    nearWater: boolean;
    nearRivers: boolean;
    /** Минимальное расстояние между пунктами, км. */
    minDistanceKm: number;
  };
  /** Генерация названий — позже; по умолчанию выключена. */
  namesEnabled: boolean;
}

/**
 * Схема-набросок: контракт и место данных. Редактор и классификация
 * цветов — итерация 19. priority="mask": схема жёстко ограничивает
 * генерацию, ползунки перераспределяются в её пределах.
 */
export interface SketchSettings {
  enabled: boolean;
  source: "drawn" | "imported" | null;
  priority: "mask";
}

export interface StyleSettings {
  preset: "modern_topographic";
  /** Интервал горизонталей, м; "auto" — подбор из диапазона высот. */
  contourIntervalM: number | "auto";
  /** Каждая N-я горизонталь — утолщённая (index). */
  indexContourEvery: number;
  showHillshade: boolean;
  showHypsometry: boolean;
  showForest: boolean;
  showLegend: boolean;
  showScaleBar: boolean;
  showNorthArrow: boolean;
}

export interface AiSettings {
  /** AI выключен по умолчанию — сначала надёжная базовая карта. */
  enabled: boolean;
  provider: "mock" | "local" | "external";
  /** 0..1 — сила стилизации. */
  strength: number;
  useControlImages: boolean;
}

/** Референс-паки (итерации 26–27, ТЗ §12): выбор пользователя в спеке. */
export interface ReferencesSettings {
  /** Id включённых style-паков (реестр живёт на машине пользователя). */
  stylePackIds: string[];
  /** Id включённых structure-паков (итерация 27: калибровка береговых линий). */
  structurePackIds: string[];
}

export interface MapSpec {
  name: string;
  /** Пустая строка = случайное зерно при запуске; фактическое — в версии. */
  seed: string;
  territory: TerritorySize;
  output: OutputSettings;
  elevation: ElevationSettings;
  relief: ReliefSettings;
  water: WaterSettings;
  cover: CoverSettings;
  biomes: BiomeEntry[];
  settlements: SettlementsSettings;
  sketch: SketchSettings;
  style: StyleSettings;
  ai: AiSettings;
  references: ReferencesSettings;
}

/* ---------- Задания и версии генераций ---------- */

/** Этапы пайплайна (ТЗ §16). */
export type PipelineStage =
  | "validating"
  | "terrain"
  | "hydrology"
  | "rendering"
  | "ai_stylization"
  | "compositing"
  | "exporting";

export type JobStatus =
  | "queued"
  | PipelineStage
  | "succeeded"
  | "failed"
  | "cancelled"
  | "succeeded_with_warnings";

export interface JobProgress {
  status: JobStatus;
  /** 0..100; null — корректно не вычислим. */
  percent: number | null;
  message: string;
}

/** Метаданные артефакта версии. Содержимое — в ArtifactStore. */
export interface ArtifactMeta {
  id: string;
  /** Имя файла: строгий набор символов (path traversal отклоняется). */
  name: string;
  kind: "json" | "png" | "binary" | "placeholder";
  /** Размер содержимого, байт. */
  size: number;
  /** Честная пометка заглушки: «этап не реализован (итерация N)». */
  note?: string;
}

export interface GenerationVersion {
  id: string;
  /** Снимок спеки на момент запуска (повтор версии = её spec). */
  spec: MapSpec;
  /** Фактическое зерно запуска (при пустом spec.seed — сгенерированное). */
  seed: string;
  progress: JobProgress;
  warnings: string[];
  error?: string;
  artifacts: ArtifactMeta[];
  startedAt: string;
  finishedAt?: string;
  /** Помечено при загрузке проекта: задание не пережило перезапуск. */
  interrupted?: boolean;
}

/** Схема-набросок в проекте (итерация 19): растр PNG dataUrl. */
export interface PregenSketch {
  /** PNG dataUrl растра схемы (редактор — UI; ядро dataUrl не парсит). */
  dataUrl: string;
  width: number;
  height: number;
  /** Метка UI-слоя; в детерминизме ядра не участвует. */
  updatedAt: string;
  /** Итерация 30: текстовые метки (названия/ориентиры), координаты 0..1. */
  labels?: SketchLabel[];
}

/** Текстовая метка на схеме-наброске (итерация 30). */
export interface SketchLabel {
  id: string;
  text: string;
  /** Нормированные координаты на растре схемы (0..1). */
  x: number;
  y: number;
  /** Роль: auto — по словарю ориентиров; name/hint — принудительно. */
  kind: "auto" | "name" | "hint";
}

/** Состояние прегенерации в проекте (Project.pregen). */
export interface PregenState {
  /** Рабочая спека формы (редактируется пользователем). */
  spec: MapSpec;
  /** Версии генераций, новые в конце. Лимит — MAX_VERSIONS. */
  versions: GenerationVersion[];
  /**
   * Содержимое артефактов по artifactId (итерация 18 — маленькие
   * заглушки и JSON внутри проекта; файловое хранилище для реальных
   * DEM/PNG — когда появятся численные этапы). Доступ — только по
   * известному id из каталога версии (см. artifacts.ts).
   */
  contents?: Record<string, string>;
  /** Схема-набросок (итерация 19); null/отсутствует — не нарисована. */
  sketch?: PregenSketch | null;
}

/** Максимум хранимых версий генераций (старые вытесняются). */
export const MAX_VERSIONS = 20;

/* ---------- Лимиты конфигурации ---------- */

export const PREGEN_LIMITS = {
  maxOutputPx: 8192,
  maxOutputPixelsTotal: 8192 * 8192,
  maxInternalGrid: 4096,
  maxTerritoryKm: 100000,
  maxElevationM: 30000,
  maxSettlements: 10000,
  /** Допуск соотношения сторон (rounding), 2%. */
  aspectTolerance: 0.02,
} as const;

/* ---------- Служебные типы ---------- */

export class SpecValidationError extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.name = "SpecValidationError";
    this.field = field;
  }
}
