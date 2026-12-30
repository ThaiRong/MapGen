import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { PLAYER_READY_EVENT, type PlayerFeedPayload } from "../core/playerFeed";
import { projectForPlayer } from "../core/projection";
import { playerUnderlayCacheKey } from "../core/underlayMip";
import { createJob, nextVersionId, pushVersion, removeVersion, renameVersion, replaceVersion } from "../core/pregen/jobs";
import { pregenPhysicalSize, pregenWorldExtent } from "../core/pregen/mapPlacement";
import { runPipeline } from "../core/pregen/pipeline";
import { defaultMapSpec, validateMapSpec } from "../core/pregen/validate";
import { styleImageFiles, validatePackManifest } from "../core/pregen/sources";
import { referenceList, referenceReadFile, referenceReadImage } from "../storage/references";
import { SpecValidationError, type MapSpec, type PregenSketch, type SketchLabel } from "../core/pregen/types";
import {
  addLegendType,
  addLocation,
  addPrimitive,
  addToken as addTokenCore,
  addTokenState as addTokenStateCore,
  applyGenerationToMap,
  applyProfileToProject as applyProfileToProjectCore,
  applyStructureToMap,
  clearMarkerArchive,
  convertRegionToBattleMap,
  countRegionContents,
  deleteAreaContents,
  createAreaPrimitive,
  createBattleFieldMap,
  regenerateBattleField,
  createLabelPrimitive,
  createLinePrimitive,
  createPointPrimitive,
  createProject,
  deleteArchivedMarker,
  deleteLegendType,
  deleteMap,
  deleteMarker,
  deletePrimitive,
  deletePrimitives,
  deleteToken as deleteTokenCore,
  deleteTokenState as deleteTokenStateCore,
  detachProfile as detachProfileCore,
  fallbackTypeForKind,
  findPrimitive,
  insertPrimitiveCopy,
  insertTokenCopy,
  legendTypeById,
  moveMarker,
  movePrimitive,
  movePrimitives,
  movePrimitiveVertex,
  insertPrimitiveVertex,
  moveToken as moveTokenCore,
  splitTokenStack as splitTokenStackCore,
  stackTokens as stackTokensCore,
  updateMarkerLabel,
  NEW_LOCATION_NAME,
  renameMap,
  renameMarker,
  renameProject,
  restoreMarker,
  restoreMarkerFromRecord,
  restorePrimitiveToMap,
  rotatePrimitive,
  setLegendTypeIcon,
  setMapFog,
  setMapGrid,
  setMapScale,
  setMapPhysicalSize,
  setMapUnderlay,
  setUnderlayPlayerVisible,
  underlayWorldSize,
  updateMapUnderlay,
  addPrimitives,
  ensureSchemeContourType,
  setMapView,
  setMarkerIcon,
  setMarkerKind,
  setMarkerPlayerVisible,
  updateLegendType,
  updatePrimitive,
  updateToken as updateTokenCore,
  updateTokenState as updateTokenStateCore,
  ValidationError,
  type LegendTypePatch,
  type PrimitivePatch,
} from "../core/project";
import { mapUnitsPerWorld, scaleFromPhysicalSize } from "../core/physicalSize";
import {
  createHistory,
  jumpTo,
  makeEntry,
  record,
  redo,
  undo,
  type EntryInput,
  type ProjectHistory,
} from "../core/history";
import type {
  EntityId,
  FogCategory,
  FogState,
  GenerationSpec,
  GridSettings,
  LegendShape,
  LocationKind,
  LocationLinkEntity,
  MapId,
  MapNode,
  MapScale,
  MapView,
  Primitive,
  Project,
  Rect,
  SettingProfile,
  StructureSpec,
  Vec2,
} from "../core/types";
import { snapDeltaToGrid, snapPointToGrid } from "../core/grid";
import {
  dataUrlByteLength,
  loadTokenLibrary,
  saveTokenLibrary,
  type TokenSpec,
  type TokenStateDef,
} from "../core/tokens";
import { pixelsToWorld, vectorizeContours } from "../core/vectorize";
import type { UnderlaySettings } from "../core/types";
import type { BattleFieldSpec } from "../core/types";
import { buildExportModel, exportBounds, exportResolution } from "../core/exportArea";
import { renderExportPng } from "../components/exportImage";
import { save } from "@tauri-apps/plugin-dialog";

/** Растровые данные data URL — для векторизации и предзагрузки рендера. */
export function decodeImageDataUrl(dataUrl: string): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Нет доступа к canvas"));
        return;
      }
      ctx.drawImage(img, 0, 0);
      resolve({ width: w, height: h, data: ctx.getImageData(0, 0, w, h).data });
    };
    img.onerror = () => reject(new Error("Не удалось прочитать изображение"));
    img.src = dataUrl;
  });
}

/** Бюджет передачи подложки в окно игрока по IPC (даунскейл копии). */
const PLAYER_UNDERLAY_MAX_SIDE = 1600;
const PLAYER_UNDERLAY_MAX_BYTES = 3 * 1024 * 1024;

/**
 * Подложка для окна игрока (итерация 17.1): растр с применённым туманом
 * «ландшафт» (скрытое затемнено безвозвратно), даунскейл копии до лимита
 * IPC. Оригинал подложки в проекте не трогаем.
 */
async function buildPlayerUnderlay(
  map: MapNode,
): Promise<import("../core/projection").PlayerUnderlay | null> {
  const underlay = map.underlay;
  if (!underlay) return null;
  try {
    const raster = await decodeImageDataUrl(underlay.dataUrl);
    const data = new Uint8ClampedArray(raster.data);
    // Туман категории «ландшафт»; топография/интерактивные на растр
    // подложки не действуют.
    applyFogToRaster({ width: raster.width, height: raster.height, data }, map.fog?.landscape ?? { inverted: false, tiles: [] });
    const canvas = document.createElement("canvas");
    let w = raster.width;
    let h = raster.height;
    const sideK = Math.min(1, PLAYER_UNDERLAY_MAX_SIDE / Math.max(w, h));
    if (sideK < 1) {
      w = Math.max(64, Math.floor(w * sideK));
      h = Math.max(64, Math.floor(h * sideK));
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const full = document.createElement("canvas");
    full.width = raster.width;
    full.height = raster.height;
    full.getContext("2d")?.putImageData(new ImageData(data, raster.width, raster.height), 0, 0);
    ctx.drawImage(full, 0, 0, w, h);
    let dataUrl = canvas.toDataURL("image/png");
    // Повторный даунскейл, если PNG всё ещё крупный (квадратичный рост байт).
    while (dataUrlByteLength(dataUrl) > PLAYER_UNDERLAY_MAX_BYTES && w > 64) {
      w = Math.max(64, Math.floor(w * 0.7));
      h = Math.max(64, Math.floor(h * 0.7));
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d")?.drawImage(full, 0, 0, w, h);
      dataUrl = canvas.toDataURL("image/png");
    }
    const size = underlayWorldSize(underlay);
    return { dataUrl, x: underlay.x, y: underlay.y, worldWidth: size.width, worldHeight: size.height };
  } catch {
    return null; // растр недоступен — окно игрока живёт без подложки
  }
}
import { deriveSeed } from "../core/generation/structure/rng";
import { applyFogToRaster, countHiddenTiles, emptyFog, hideAllMask, invertMask, mapFogCategories, maskForPolygon, paintFogCircle, revealAllMask } from "../core/fog";
import {
  DEFAULT_MODEL_SETTINGS,
  ModelError,
  type ModelMode,
  type ModelSettings,
  type SpecSuggestion,
} from "../core/model/adapter";
import { createAdapter } from "../core/model/ollama";
import {
  loadImageModelSettings,
  saveImageModelSettings,
  type ImageModelSettings,
} from "../core/imagemodel/adapter";
import { createImageAdapter } from "../core/imagemodel/sdwebui";
import {
  createEmptyProfile,
  validateSettingProfile,
  type ProfileValidationResult,
} from "../core/profiles";
import {
  deleteProfile,
  exportProfileToFile,
  importProfileFromFile,
  listProfiles,
  readProfile,
  UserCancelledProfile,
  writeProfile,
  type ProfileMeta,
} from "../storage/profiles";
import { UserCancelledError } from "../storage/interface";
import { createStorage } from "../storage/tauri";

export type Tool =
  | "select"
  | "add-location"
  | "point"
  | "line"
  | "area"
  | "pen"
  | "label"
  | "fog"
  | "ruler"
  | "battle"
  | "delete";

export interface DrawingDraft {
  kind: "line" | "area" | "pen";
  points: Vec2[];
}

export interface LabelDraft {
  x: number;
  y: number;
}

const storage = createStorage();

const MODEL_SETTINGS_KEY = "mapgen-model-settings";
const MINIMAP_KEY = "mapgen-minimap-visible";
const UI_STATE_KEY = "mapgen-ui-state-v1";
const IMAGE_SUFFIX_KEY = "mapgen-image-prompt-suffix";
const IMAGE_STYLE_KEY = "mapgen-image-style";

/** Технический суффикс промпта образов токенов (редактируемый, нейтральный). */
export const DEFAULT_TOKEN_IMAGE_SUFFIX =
  "single object token, isolated on plain uniform light background, centered, full figure visible, clean silhouette, no text";

function loadImagePromptSuffix(): string {
  try {
    return localStorage.getItem(IMAGE_SUFFIX_KEY) || DEFAULT_TOKEN_IMAGE_SUFFIX;
  } catch {
    return DEFAULT_TOKEN_IMAGE_SUFFIX;
  }
}

function loadImageStyle(): string {
  try {
    return localStorage.getItem(IMAGE_STYLE_KEY) || "";
  } catch {
    return "";
  }
}

interface UiState {
  rightWidth: number;
  rightCollapsed: boolean;
  rightTab: "inspector" | "generation" | "history" | "pregen";
  leftTreeFraction: number;
  leftTreeCollapsed: boolean;
  leftLegendCollapsed: boolean;
  uiScale: 100 | 125 | 150;
}

const DEFAULT_UI_STATE: UiState = {
  rightWidth: 340,
  rightCollapsed: false,
  rightTab: "inspector",
  leftTreeFraction: 0.55,
  leftTreeCollapsed: false,
  leftLegendCollapsed: false,
  uiScale: 100,
};

function loadUiState(): UiState {
  try {
    const raw = localStorage.getItem(UI_STATE_KEY);
    if (!raw) return { ...DEFAULT_UI_STATE };
    const parsed = JSON.parse(raw) as Partial<UiState>;
    return {
      rightWidth:
        typeof parsed.rightWidth === "number" && parsed.rightWidth >= 260 && parsed.rightWidth <= 560
          ? parsed.rightWidth
          : DEFAULT_UI_STATE.rightWidth,
      rightCollapsed: parsed.rightCollapsed === true,
      rightTab:
        parsed.rightTab === "generation" || parsed.rightTab === "history" || parsed.rightTab === "pregen" ? parsed.rightTab : "inspector",
      leftTreeFraction:
        typeof parsed.leftTreeFraction === "number" && parsed.leftTreeFraction >= 0.2 && parsed.leftTreeFraction <= 0.8
          ? parsed.leftTreeFraction
          : DEFAULT_UI_STATE.leftTreeFraction,
      leftTreeCollapsed: parsed.leftTreeCollapsed === true,
      leftLegendCollapsed: parsed.leftLegendCollapsed === true,
      uiScale: parsed.uiScale === 125 || parsed.uiScale === 150 ? parsed.uiScale : 100,
    };
  } catch {
    return { ...DEFAULT_UI_STATE };
  }
}

function applyUiScaleToDom(scale: number): void {
  try {
    document.documentElement.style.fontSize = `${(16 * scale) / 100}px`;
  } catch {
    // Не браузер — пропускаем.
  }
}

function loadMinimapVisible(): boolean {
  try {
    return localStorage.getItem(MINIMAP_KEY) !== "0";
  } catch {
    return true;
  }
}

let toastSeq = 0;

/** Сохранение раскладки UI (итерация 15) — отдельно от истории проекта. */
function persistUi(s: {
  rightWidth: number;
  rightCollapsed: boolean;
  rightTab: string;
  leftTreeFraction: number;
  leftTreeCollapsed: boolean;
  leftLegendCollapsed: boolean;
  uiScale: number;
}): void {
  try {
    localStorage.setItem(
      UI_STATE_KEY,
      JSON.stringify({
        rightWidth: s.rightWidth,
        rightCollapsed: s.rightCollapsed,
        rightTab: s.rightTab,
        leftTreeFraction: s.leftTreeFraction,
        leftTreeCollapsed: s.leftTreeCollapsed,
        leftLegendCollapsed: s.leftLegendCollapsed,
        uiScale: s.uiScale,
      }),
    );
  } catch {
    // localStorage недоступен — раскладка живёт в сессии.
  }
}

function loadModelSettings(): ModelSettings {
  try {
    const raw = localStorage.getItem(MODEL_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ModelSettings>;
      return { ...DEFAULT_MODEL_SETTINGS, ...parsed };
    }
  } catch {
    // localStorage недоступен (тесты) — работаем с дефолтом
  }
  return DEFAULT_MODEL_SETTINGS;
}

/**
 * Профиль итерации 5: проект самодостаточен за счёт снапшота.
 * Если снапшота нет, а activeProfileId есть — пробуем подтянуть профиль
 * из библиотеки. Если файла в библиотеке нет — ненавязчивое уведомление,
 * работа продолжается на снапшоте.
 */
async function ensureProfileSnapshot(project: Project): Promise<Project> {
  if (!project.activeProfileId) return project;
  try {
    const raw = await readProfile(project.activeProfileId);
    const { profile } = validateSettingProfile(JSON.parse(raw));
    if (!project.profileSnapshot) {
      useAppStore.setState({
        status: `Профиль «${profile.name}» подтянут из библиотеки и встроен в проект (снапшот)`,
      });
      return { ...project, profileSnapshot: profile };
    }
    return project;
  } catch {
    if (project.profileSnapshot) {
      useAppStore.setState({
        status: `Файл профиля «${project.activeProfileId}» не найден в библиотеке — проект работает на встроенном снапшоте`,
      });
    } else {
      useAppStore.setState({
        status: "Активный профиль отсутствует и в проекте, и в библиотеке — доступны только нейтральные средства генерации",
      });
    }
    return project;
  }
}

function sanitize(
  project: Project,
  activeMapId: MapId,
  selectedEntityId: EntityId | null,
  selectedPrimitiveIds: EntityId[],
  selectedTokenId: EntityId | null,
) {
  const active = project.maps[activeMapId] ? activeMapId : project.rootMapId;
  let selected = selectedEntityId;
  if (selected) {
    const map = project.maps[active];
    if (!map || !map.entities.some((e) => e.id === selected)) selected = null;
  }
  let selectedPrimitives = selectedPrimitiveIds;
  if (selectedPrimitives.length > 0) {
    const map = project.maps[active];
    if (!map) {
      selectedPrimitives = [];
    } else {
      selectedPrimitives = selectedPrimitives.filter((id) =>
        map.primitives.some((p) => p.id === id),
      );
    }
  }
  let selectedToken = selectedTokenId;
  if (selectedToken) {
    const map = project.maps[active];
    if (!map || !(map.tokens ?? []).some((t) => t.id === selectedToken)) selectedToken = null;
  }
  return {
    activeMapId: active,
    selectedEntityId: selected,
    selectedPrimitiveIds: selectedPrimitives,
    selectedTokenId: selectedToken,
  };
}

function positionDescription(history: ProjectHistory): string {
  if (history.position < 0) return "начало проекта";
  return history.entries[history.position]?.description ?? "";
}

function pointInPolygonStore(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function bboxPolygon(points: Vec2[], pad: number): Vec2[] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return [
    { x: minX - pad, y: minY - pad },
    { x: maxX + pad, y: minY - pad },
    { x: maxX + pad, y: maxY + pad },
    { x: minX - pad, y: maxY + pad },
  ];
}

export interface AppState {
  project: Project;
  projectPath: string | null;
  /** Проект изменён с последнего сохранения/загрузки (итерация 29). */
  projectDirty: boolean;
  activeMapId: MapId;
  selectedEntityId: EntityId | null;
  /** Выбранные примитивы (мультивыделение рамкой или shift+клик). */
  selectedPrimitiveIds: EntityId[];
  /** Копия примитива в сессионном буфере (Ctrl+C / Ctrl+V). */
  clipboard: Primitive | null;
  /** Счётчик вставок: каждая следующая копия смещается дальше. */
  pasteCount: number;
  /** Предпросмотр генерации — только по явной команде пользователя (не пишется в проект и историю). */
  generationPreview: {
    primitives: Primitive[];
    stats: {
      areas: number;
      lines: number;
      points: number;
      labels: number;
      vertices: number;
      nested?: number;
    };
    warnings: string[];
    nested?: { x: number; y: number; label: string }[];
  } | null;
  generationCalculating: boolean;
  /** Текущий вид холста — для области генерации «Видимая область». */
  generationViewport: { centerX: number; centerY: number; zoom: number; w: number; h: number } | null;
  /** Режим одноразового задания рамки области генерации на холсте. */
  generationBoundsPick: boolean;
  /** Рамка области генерации, заданная на холсте (режим «Выделенный прямоугольник»). */
  generationBoundsRect: { x: number; y: number; width: number; height: number } | null;
  tool: Tool;
  /** Черновик рисуемой линии/области (ветвь, предпросмотр на холсте). */
  drawingDraft: DrawingDraft | null;
  /** Позиция inline-поля ввода подписи. */
  labelDraft: LabelDraft | null;
  /** Выбранный в легенде тип — используется инструментами рисования. */
  selectedTypeId: string | null;
  history: ProjectHistory;
  /** Панель журнала изменений (1.5.2). */
  /** Открытый диалог подтверждения перезаписи отменённой ветви. */
  branchConfirm: { futureCount: number } | null;
  /** Действие, ожидающее подтверждения перезаписи ветви истории. */
  pendingMutation: (() => void) | null;
  status: string;
  cursor: { x: number; y: number } | null;
  viewZoom: number;

  setStatus: (status: string) => void;
  setCursor: (cursor: { x: number; y: number } | null) => void;
  setViewZoom: (zoom: number) => void;
  setTool: (tool: Tool) => void;
  selectEntity: (id: EntityId | null) => void;
  selectPrimitive: (id: EntityId | null) => void;
  selectPrimitives: (ids: EntityId[]) => void;
  togglePrimitiveSelection: (id: EntityId) => void;
  clearSelection: () => void;
  copySelectedPrimitive: () => void;
  pastePrimitive: () => void;
  duplicateSelectedPrimitive: () => void;
  setGenerationPreview: (preview: AppState["generationPreview"]) => void;
  setGenerationCalculating: (v: boolean) => void;
  setGenerationViewport: (v: NonNullable<AppState["generationViewport"]>) => void;
  startGenerationBoundsPick: () => void;
  cancelGenerationBoundsPick: () => void;
  setGenerationBoundsRect: (rect: { x: number; y: number; width: number; height: number } | null) => void;
  applyGeneration: (spec: GenerationSpec) => void;
  applyStructure: (spec: StructureSpec) => void;
  regenerateGeneration: () => void;
  generationMode: "terrain" | "structure";
  setGenerationMode: (mode: "terrain" | "structure") => void;
  /** Деривация зерна для панели локации (устанавливается из инспектора маркера). */
  structureSeedPreset: string | null;
  /** Вид локации из инспектора маркера — предзаполняет панель. */
  structureKindPreset: LocationKind | null;
  openLocationGeneration: (targetMapId: MapId, markerId: EntityId) => void;
  setMarkerKindById: (mapId: MapId, entityId: EntityId, kindId: string | undefined) => void;
  setMarkerPlayerVisibleById: (mapId: MapId, entityId: EntityId, visible: boolean) => void;

  /* Профили сеттинга (итерация 5) */
  profilesList: ProfileMeta[];
  profilesLoaded: boolean;
  refreshProfiles: () => Promise<void>;
  createProfile: (name: string) => Promise<string | null>;
  duplicateProfileById: (id: string) => Promise<void>;
  deleteProfileById: (id: string) => Promise<void>;
  importProfile: () => Promise<void>;
  exportProfile: (id: string) => Promise<void>;
  saveProfile: (profile: SettingProfile) => Promise<void>;
  applyProfileById: (id: string) => void;
  detachActiveProfile: (keepSnapshot: boolean) => void;

  /* Локальная модель (итерация 6) */
  modelSettings: ModelSettings;
  modelStatus: "off" | "unknown" | "checking" | "available" | "unavailable";
  modelList: string[];
  setModelSettings: (patch: Partial<ModelSettings>) => void;
  checkModelConnection: () => Promise<void>;
  recognizeDescription: (text: string, mode: ModelMode) => Promise<SpecSuggestion | null>;

  /* Локальная модель генерации изображений (подложки) */
  imageModelSettings: ImageModelSettings;
  imageModelStatus: "off" | "unknown" | "checking" | "available" | "unavailable";
  setImageModelSettings: (patch: Partial<ImageModelSettings>) => void;
  checkImageModelConnection: () => Promise<void>;
  /** Генерация картинки локальной моделью и установка её подложкой карты. */
  generateUnderlayFromModel: (
    mapId: MapId,
    prompt: string,
    opts?: {
      seed?: number;
      style?: string;
      controlNet?: { enabled: boolean; mode: "lineart" | "scribble"; weight: number; includeGrid?: boolean };
    },
  ) => Promise<void>;
  /** Каркас карты для ControlNet (примитивы по легенде, без объектов). */
  renderUnderlaySkeleton: (mapId: MapId, includeGrid: boolean) => Promise<{ dataUrl: string; base64: string } | null>;
  /** Редактируемый технический суффикс промпта (токены, итерация 16). */
  imagePromptSuffix: string;
  setImagePromptSuffix: (suffix: string) => void;
  /** Свободный текст стиля генерации подложек (LoRA/суффикс, итерация 17.3). */
  imageStyle: string;
  setImageStyle: (style: string) => void;

  /* Прегенерация (итерация 18, направление MapForge) */
  /** id исполняющегося задания прегенерации; null — свободно. */
  pregenActiveJobId: string | null;
  /** Ошибка валидации формы прегенерации (показывается в панели). */
  pregenError: string | null;
  setPregenSpec: (spec: MapSpec) => void;
  /** Сохранить/удалить схему-набросок (итерация 19). */
  setPregenSketch: (sketch: PregenSketch | null) => void;
  /** Заменить список текстовых меток схемы (итерация 30). */
  setPregenSketchLabels: (labels: SketchLabel[]) => void;
  startPregenGeneration: () => Promise<void>;
  cancelPregenGeneration: () => void;
  /** Подставить спеку завершённой версии обратно в форму. */
  repeatPregenVersion: (id: string) => void;
  /** Удалить версию и её артефакты из contents (итерация 29). */
  deletePregenVersion: (id: string) => void;
  /** Переименовать версию (итерация 29). */
  renamePregenVersion: (id: string, name: string) => void;
  /** Создать карту проекта из итоговой карты версии (итерация 29). */
  createMapFromPregenVersion: (id: string) => void;

  /* Туман войны (итерация 7) */
  fogRadius: number;
  fogReveal: boolean;
  fogCategories: FogCategory[];
  fogOverlayVisible: boolean;
  /** Черновик штриха: живёт вне истории, коммитится одним действием. */
  fogDraft: FogState | null;
  setFogRadius: (r: number) => void;
  setFogReveal: (reveal: boolean) => void;
  toggleFogCategory: (category: FogCategory) => void;
  toggleFogOverlay: () => void;
  fogStrokeBegin: () => void;
  fogStrokePaint: (x: number, y: number) => void;
  fogStrokeEnd: () => void;
  fogEntityAt: (x: number, y: number, reveal: boolean) => void;
  fogSetAll: (reveal: boolean) => void;
  fogInvert: () => void;
  fogHiddenCountForConfirm: (reveal: boolean) => number;

  /* Токены и иконки (итерация 10) */
  /** База токенов (localStorage): спеки процедурных образов. */
  tokenList: TokenSpec[];
  refreshTokens: () => void;
  saveToken: (spec: TokenSpec) => void;
  deleteTokenSpec: (id: string) => void;
  /** Выбранный на карте токен. */
  selectedTokenId: EntityId | null;
  selectToken: (id: EntityId | null) => void;
  /** Режим постановки токена из базы: клики на холсте ставят экземпляры. */
  tokenPlacement: { spec: TokenSpec } | null;
  startTokenPlacement: (spec: TokenSpec) => void;
  cancelTokenPlacement: () => void;
  addTokenAt: (x: number, y: number) => void;
  moveTokenTo: (tokenId: EntityId, x: number, y: number) => void;
  updateTokenProps: (tokenId: EntityId, patch: import("../core/project").TokenPatch) => void;
  deleteTokenById: (tokenId: EntityId) => void;
  duplicateTokenById: (tokenId: EntityId) => void;
  squadTokensById: (tokenId: EntityId) => void;
  /** Развернуть стек в N отдельных экземпляров (итерация 13.1). */
  splitTokenStackById: (tokenId: EntityId) => void;
  /** Собрать однотипные экземпляры карты в стек (итерация 13.1). */
  stackSameTokensById: (tokenId: EntityId) => void;
  /** Подпись маркера на холсте (итерация 13.2). */
  updateMarkerLabelById: (mapId: MapId, entityId: EntityId, patch: import("../core/project").MarkerLabelPatch) => void;

  /* Экспорт PNG (итерация 14.1): без истории, не меняет проект. */
  exportPng: (opts: {
    scaleFactor: number;
    mode: "content" | "view";
    playerOnly: boolean;
    view?: { centerX: number; centerY: number; zoom: number; w: number; h: number };
  }) => Promise<void>;

  /* Мини-карта и камера (итерация 14.2/14.4) */
  minimapVisible: boolean;
  toggleMinimap: () => void;
  /** Одноразовый запрос камере: fit — вся карта, zoom=1 — 100%. */
  cameraRequest: { kind: "fit" | "zoom100"; seq: number } | null;
  requestCameraFit: () => void;
  requestCameraZoom100: () => void;

  /* Раскладка UI (итерация 15): localStorage, не история проекта. */
  rightTab: "inspector" | "generation" | "history" | "pregen";
  setRightTab: (tab: "inspector" | "generation" | "history" | "pregen") => void;
  /** Диалог справки по горячим клавишам (итерация 29). */
  hotkeysOpen: boolean;
  setHotkeysOpen: (open: boolean) => void;
  rightWidth: number;
  setRightWidth: (w: number) => void;
  rightCollapsed: boolean;
  toggleRightColumn: () => void;
  leftTreeFraction: number;
  setLeftTreeFraction: (f: number) => void;
  leftTreeCollapsed: boolean;
  toggleLeftTree: () => void;
  leftLegendCollapsed: boolean;
  toggleLeftLegend: () => void;
  uiScale: 100 | 125 | 150;
  setUiScale: (scale: 100 | 125 | 150) => void;
  /** Тосты с результатами обратимых операций. */
  toasts: { id: number; text: string }[];
  pushToast: (text: string) => void;
  /** Одно подтверждение на удаление группы примитивов (число — в тексте). */
  confirmGroupDelete: { count: number; locked: number } | null;
  requestDeleteSelectedPrimitives: () => void;
  cancelGroupDelete: () => void;
  confirmGroupDeleteNow: () => void;
  /** Удаление по области (фикс F2): рамка инструмента «Удаление». */
  areaDeleteDraft: import("../core/project").AreaSelection | null;
  requestAreaDelete: (selection: import("../core/project").AreaSelection) => void;
  cancelAreaDelete: () => void;
  confirmAreaDeleteNow: () => void;
  createTokenState: (state: TokenStateDef) => void;
  changeTokenState: (stateId: string, patch: Partial<Omit<TokenStateDef, "id">>) => void;
  removeTokenState: (stateId: string) => void;
  setLegendTypeIconById: (typeId: string, iconId: string | undefined) => void;
  setMarkerIconById: (mapId: MapId, entityId: EntityId, iconId: string | undefined) => void;

  /* Сетка, рулетка, баттл-сцены (итерация 9) */
  /** Сетка активной карты. */
  setGrid: (mapId: MapId, grid: GridSettings | undefined) => void;
  /** Точки рулетки: сессионное состояние, в проект и окно игрока не пишется. */
  rulerPoints: Vec2[];
  rulerAddPoint: (x: number, y: number) => void;
  rulerRemoveLastPoint: () => void;
  rulerClear: () => void;
  /** Регион, выбранный инструментом «Баттл», — ждёт подтверждения конвертации. */
  battleRegionRect: Rect | null;
  setBattleRegionRect: (rect: Rect | null) => void;
  /** Числа для подтверждения конвертации (без изменения проекта). */
  battleRegionPreview: { primitives: number; markers: number } | null;
  confirmBattleConversion: () => void;
  cancelBattleConversion: () => void;

  /* Инструмент «Баттл»: режимы и генеративное поле боя (итерация 12) */
  battleMode: "copy" | "generate";
  setBattleMode: (mode: "copy" | "generate") => void;
  /** Настройки и состояние режима «Сгенерировать поле боя». */
  battleGen: {
    center: Vec2 | null;
    size: { width: number; height: number };
    seed: string;
    detail: number;
    targetUnitsPerCell: number;
    typeMapping: { area: string; line: string; point: string };
    rectPick: boolean;
  };
  patchBattleGen: (patch: Partial<AppState["battleGen"]>) => void;
  placeBattleCenter: (x: number, y: number) => void;
  beginBattleRectPick: () => void;
  /** Рамка drag-ом задала центр и размер (мировые координаты). */
  setBattleRectWorld: (rect: { x: number; y: number; width: number; height: number }) => void;
  cancelBattleGenerate: () => void;
  confirmBattleGenerate: () => void;
  /** Перегенерация существующего поля боя (одна запись истории). */
  regenerateBattleMap: (mapId: MapId) => void;

  /* Подложка и векторизация (итерация 11) */
  /** Версия кэша картинок подложки: инкремент при загрузке изображения. */
  underlayVersion: number;
  bumpUnderlayVersion: () => void;
  setUnderlay: (mapId: MapId, underlay: UnderlaySettings | undefined) => void;
  /** Подложка результата прегенерации + размер/масштаб карты из спеки —
   * одной записью истории, с автовписыванием вида (фикс F16). */
  setGeneratedUnderlay: (mapId: MapId, underlay: UnderlaySettings, physicalSize: import("../core/types").PhysicalMapSize) => void;
  updateUnderlayProps: (mapId: MapId, patch: import("../core/project").UnderlayPatch) => void;
  /** Флаг «показывать подложку игрокам» (итерация 17.1). */
  setUnderlayPlayerVisibleById: (mapId: MapId, playerVisible: boolean) => void;
  vectorizeUnderlay: (mapId: MapId) => Promise<void>;

  /* Окно игрока (итерация 8) */
  playerWindowOpen: boolean;
  togglePlayerWindow: () => Promise<void>;
  openMap: (id: MapId) => void;
  openParent: () => void;
  newProject: () => void;
  addLocationAt: (x: number, y: number) => void;
  addPointPrimitiveAt: (x: number, y: number) => void;
  startLabelDraft: (x: number, y: number) => void;
  cancelLabelDraft: () => void;
  confirmLabelDraft: (text: string) => void;
  drawingAddPoint: (x: number, y: number) => void;
  startPenStroke: (x: number, y: number) => void;
  penAddPoint: (x: number, y: number) => void;
  finishDrawing: () => void;
  cancelDrawing: () => void;
  movePrimitiveVertexBy: (primitiveId: EntityId, vertexIndex: number, x: number, y: number) => void;
  insertVertexInto: (primitiveId: EntityId, segmentIndex: number, point: Vec2) => void;
  movePrimitiveBy: (primitiveId: EntityId, dx: number, dy: number) => void;
  moveSelectedPrimitives: (dx: number, dy: number) => void;
  rotatePrimitiveBy: (primitiveId: EntityId, angleRad: number) => void;
  adjustLabelFontSize: (primitiveId: EntityId, delta: number) => void;
  updatePrimitiveProps: (mapId: MapId, primitiveId: EntityId, patch: PrimitivePatch) => void;
  deletePrimitiveById: (mapId: MapId, primitiveId: EntityId) => void;
  deleteSelectedPrimitives: () => void;
  restorePrimitiveFromHistory: (entryId: string) => void;
  addLegendTypeFor: (shape: LegendShape) => void;
  updateLegendTypeProps: (typeId: string, patch: LegendTypePatch) => void;
  deleteLegendTypeById: (typeId: string) => void;
  selectLegendType: (typeId: string | null) => void;
  moveMarker: (entityId: EntityId, x: number, y: number) => void;
  renameMapById: (mapId: MapId, name: string) => void;
  renameSelectedMarker: (label: string) => void;
  deleteSelectedMarker: () => void;
  deleteMarkerAt: (mapId: MapId, entityId: EntityId) => void;
  restoreArchivedMarker: (archivedEntityId: EntityId) => void;
  deleteArchivedMarkerById: (archivedEntityId: EntityId) => void;
  clearArchive: () => void;
  restoreMarkerFromHistory: (entryId: string) => void;
  deleteMapById: (mapId: MapId) => void;
  setScale: (mapId: MapId, scale: MapScale | undefined) => void;
  setPhysicalSize: (mapId: MapId, physicalSize: import("../core/types").PhysicalMapSize | undefined) => void;
  setView: (mapId: MapId, view: MapView) => void;
  renameProjectTitle: (title: string) => void;
  undoChange: () => void;
  redoChange: () => void;
  jumpToHistory: (index: number) => void;
  resolveBranchOverwrite: (accept: boolean) => void;
  saveProjectAs: () => Promise<void>;
  saveProject: () => Promise<void>;
  openProject: () => Promise<void>;
}

export const useAppStore = create<AppState>()((set, get) => {
  /** Применяет новое состояние проекта и пишет запись в журнал. */
  const applyNow = (next: Project, meta: EntryInput, status?: string) => {
    const { project, activeMapId, selectedEntityId, selectedPrimitiveIds, selectedTokenId, history } = get();
    if (next === project) return;
    const entry = makeEntry(meta, next);
    const newHistory = record(history, entry);
    set({
      project: next,
      projectDirty: true,
      history: newHistory,
      ...sanitize(next, activeMapId, selectedEntityId, selectedPrimitiveIds, selectedTokenId),
      ...(status !== undefined ? { status } : null),
    });
  };

  /**
   * Действие, не меняющее проект, но значимое для журнала
   * (сохранение проекта). Запись получает снимок текущего состояния.
   */
  const recordOnly = (meta: EntryInput, status?: string) => {
    const { project, history } = get();
    const entry = makeEntry(meta, project);
    set({
      history: record(history, entry),
      ...(status !== undefined ? { status } : null),
    });
  };

  /**
   * Если пользователь вернулся назад по истории, будущая ветвь ещё
   * существует — новое действие перезапишет её. Спрашиваем подтверждение,
   * чтобы не терять отменённые изменения молча.
   */
  const withBranchGuard = (action: () => void) => {
    const { history } = get();
    const futureCount = history.entries.length - 1 - history.position;
    if (futureCount <= 0) {
      action();
      return;
    }
    set({
      branchConfirm: { futureCount },
      pendingMutation: action,
    });
  };

  const apply = (next: Project, meta: EntryInput, status?: string) => {
    if (next === get().project) return;
    withBranchGuard(() => applyNow(next, meta, status));
  };

  /** Тип легенды для рисования: выбранный, если форма совпадает, иначе фолбэк. */
  const activeTypeForShape = (shape: LegendShape) => {
    const { project, selectedTypeId } = get();
    const selected = selectedTypeId ? legendTypeById(project, selectedTypeId) : undefined;
    return selected && selected.shape === shape
      ? selected
      : fallbackTypeForKind(project, shape);
  };

  const PRIMITIVE_KIND_NOUN: Record<string, string> = {
    point: "точка",
    line: "линия",
    area: "область",
    label: "подпись",
  };

  function displayNameOf(p: Primitive): string {
    return p.kind === "label" && p.text.trim() ? p.text.trim() : p.name;
  }

  /** Удаление маркера с записью в журнал и архив (общий путь). */
  const deleteMarkerWithHistory = (mapId: MapId, entityId: EntityId) => {
    const { project } = get();
    const map = project.maps[mapId];
    const entity = map?.entities.find((e) => e.id === entityId);
    if (!entity) return;
    const snapshot = { ...entity };
    withBranchGuard(() => {
      applyNow(
        deleteMarker(project, mapId, entityId),
        {
          operationType: "marker.deleted",
          description: `Маркер «${entity.label}» удалён`,
          mapId,
          entityId,
          restoreInfo: { kind: "marker", sourceMapId: mapId, entity: snapshot },
        },
        "Маркер удалён в архив. Карта осталась в дереве; восстановление — кнопка «Архив»",
      );
      set({ selectedEntityId: null });
    });
  };

  const initialProject = createProject();
  const initialHistory = record(
    createHistory(initialProject),
    makeEntry(
      { operationType: "project.created", description: `Проект «${initialProject.title}» создан` },
      initialProject,
    ),
  );

  return {
    project: initialProject,
    projectPath: null,
    projectDirty: false,
    activeMapId: initialProject.rootMapId,
    selectedEntityId: null,
    selectedPrimitiveIds: [],
    clipboard: null,
    pasteCount: 0,
    generationPreview: null,
    generationCalculating: false,
    generationViewport: null,
    generationBoundsPick: false,
    generationBoundsRect: null,
    generationMode: "terrain" as const,
    structureSeedPreset: null,
    structureKindPreset: null,
    profilesList: [],
    profilesLoaded: false,
    modelSettings: loadModelSettings(),
    modelStatus: loadModelSettings().enabled ? "unknown" : "off",
    modelList: [],
    fogRadius: 120,
    fogReveal: true,
    fogCategories: ["landscape", "topography", "objects"],
    fogOverlayVisible: true,
    fogDraft: null,
    playerWindowOpen: false,
    tool: "select",
    rulerPoints: [],
    battleRegionRect: null,
    battleRegionPreview: null,
    drawingDraft: null,
    labelDraft: null,
    selectedTypeId: null,
    history: initialHistory,
    branchConfirm: null,
    pendingMutation: null,
    status: "Готов к работе",
    cursor: null,
    viewZoom: 1,

    setStatus: (status) => set({ status }),
    setCursor: (cursor) => set({ cursor }),
    setViewZoom: (zoom) => {
      if (get().viewZoom !== zoom) set({ viewZoom: zoom });
    },

    setTool: (tool) => {
      set({ tool, labelDraft: null });
      // Рулетка, постановка токенов, баттл-режимы и незавершённая
      // конвертация — сессионные режимы: при смене инструмента сбрасываются.
      if (tool !== "ruler") set({ rulerPoints: [] });
      if (tool !== "battle") {
        set({ battleRegionRect: null, battleRegionPreview: null });
        set({ battleGen: { ...get().battleGen, center: null, rectPick: false } });
      }
      set({ tokenPlacement: null });
      set({
        status:
          tool === "add-location"
            ? "Кликните по холсту, чтобы поставить локацию"
            : tool === "ruler"
              ? "Рулетка: клики ставят точки измерения, Esc — очистить"
              : tool === "battle"
                ? "Выделите рамкой область, чтобы развернуть её в баттл-сцену"
                : "Режим выбора",
      });
    },

    setGrid: (mapId, grid) => {
      const { project } = get();
      const map = project.maps[mapId];
      if (!map) return;
      apply(
        setMapGrid(project, mapId, grid),
        {
          operationType: "map.grid",
          description: grid?.enabled
            ? `Сетка карты «${map.name}» включена (${grid.type === "hex" ? "гексагональная" : "квадратная"}, шаг ${grid.size})`
            : `Сетка карты «${map.name}» выключена`,
          mapId,
        },
        grid?.enabled ? "Сетка включена" : "Сетка выключена",
      );
    },

    rulerAddPoint: (x, y) => {
      const { rulerPoints, project, activeMapId } = get();
      const grid = project.maps[activeMapId]?.grid;
      const p = grid?.enabled && grid.snap ? snapPointToGrid(grid, { x, y }) : { x, y };
      set({ rulerPoints: [...rulerPoints, p] });
    },

    rulerRemoveLastPoint: () => {
      const { rulerPoints } = get();
      if (rulerPoints.length > 0) set({ rulerPoints: rulerPoints.slice(0, -1) });
    },

    rulerClear: () => set({ rulerPoints: [] }),

    setBattleRegionRect: (rect) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      if (!map || !rect) {
        set({ battleRegionRect: rect, battleRegionPreview: null });
        return;
      }
      const contents = countRegionContents(map, rect);
      set({
        battleRegionRect: rect,
        battleRegionPreview: { primitives: contents.primitives.length, markers: contents.markers.length },
      });
    },

    confirmBattleConversion: () => {
      const { project, activeMapId, battleRegionRect } = get();
      const map = project.maps[activeMapId];
      if (!map || !battleRegionRect) return;
      try {
        const result = convertRegionToBattleMap(project, activeMapId, battleRegionRect);
        withBranchGuard(() => {
          applyNow(
            result.project,
            {
              operationType: "map.convertedToBattle",
              description: `Регион развёрнут в баттл-сцену «${result.project.maps[result.mapId]?.name ?? ""}» (примитивов: ${result.copiedPrimitives}, маркеров: ${result.copiedMarkers})`,
              mapId: activeMapId,
              entityId: result.entityId,
            },
            `Баттл-сцена создана: ${result.copiedPrimitives} примитивов, ${result.copiedMarkers} маркеров`,
          );
          set({
            battleRegionRect: null,
            battleRegionPreview: null,
            tool: "select",
            selectedEntityId: result.entityId,
            selectedPrimitiveIds: [],
          });
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось создать баттл-сцену" });
      }
    },

    cancelBattleConversion: () => set({ battleRegionRect: null, battleRegionPreview: null }),

    /* ---- Инструмент «Баттл»: генеративное поле боя (итерация 12) ---- */

    battleMode: "copy",
    battleGen: {
      center: null,
      size: { width: 100, height: 100 },
      seed: `bf-${Date.now().toString(36)}`,
      detail: 0.6,
      targetUnitsPerCell: 5,
      typeMapping: { area: "", line: "", point: "" },
      rectPick: false,
    },

    setBattleMode: (mode) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      // Фикс F6: единый пересчёт (размер карты важнее поля масштаба).
      const upw = map ? mapUnitsPerWorld(map) : undefined;
      const baseWorld = 2000 / (upw && upw > 0 ? upw : 1);
      set({
        battleMode: mode,
        battleGen: {
          ...get().battleGen,
          center: null,
          rectPick: false,
          // Базовое поле 2×2 км в мировых единицах родителя.
          size: { width: Math.round(baseWorld), height: Math.round(baseWorld) },
        },
      });
    },

    patchBattleGen: (patch) => set({ battleGen: { ...get().battleGen, ...patch } }),

    placeBattleCenter: (x, y) => {
      const { battleGen } = get();
      if (battleGen.rectPick) return; // в режиме рамки центр задаёт drag
      set({ battleGen: { ...battleGen, center: { x: Math.round(x), y: Math.round(y) } } });
    },

    beginBattleRectPick: () =>
      set({ battleGen: { ...get().battleGen, rectPick: true, center: null } }),

    setBattleRectWorld: (rect) => {
      if (rect.width < 4 || rect.height < 4) {
        set({ battleGen: { ...get().battleGen, rectPick: false } });
        return;
      }
      set({
        battleGen: {
          ...get().battleGen,
          rectPick: false,
          center: { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) },
          size: { width: Math.round(rect.width), height: Math.round(rect.height) },
        },
      });
    },

    cancelBattleGenerate: () =>
      set({ battleGen: { ...get().battleGen, center: null, rectPick: false } }),

    confirmBattleGenerate: () => {
      const { project, activeMapId, battleGen } = get();
      const parent = project.maps[activeMapId];
      if (!parent || !battleGen.center) return;
      const spec: BattleFieldSpec = {
        center: battleGen.center,
        size: {
          width: Math.max(1, battleGen.size.width),
          height: Math.max(1, battleGen.size.height),
        },
        targetUnitsPerCell: battleGen.targetUnitsPerCell,
        seed: battleGen.seed.trim() || `bf-${Date.now().toString(36)}`,
        detail: Math.max(0, Math.min(1, battleGen.detail)),
        typeMapping: {
          area:
            battleGen.typeMapping.area ||
            fallbackTypeForKind(project, "area")?.id ||
            project.legend.find((t) => t.shape === "area")?.id ||
            "",
          line:
            battleGen.typeMapping.line ||
            fallbackTypeForKind(project, "line")?.id ||
            project.legend.find((t) => t.shape === "line")?.id ||
            "",
          point:
            battleGen.typeMapping.point ||
            fallbackTypeForKind(project, "point")?.id ||
            project.legend.find((t) => t.shape === "point")?.id ||
            "",
        },
      };
      try {
        const result = createBattleFieldMap(project, activeMapId, spec);
        withBranchGuard(() => {
          applyNow(
            result.project,
            {
              operationType: "map.battle.created",
              description: `Создано поле боя: ${spec.size.width}×${spec.size.height} ед., примитивов: ${result.project.maps[result.mapId]?.primitives.length ?? 0}`,
              mapId: activeMapId,
              entityId: result.entityId,
            },
            `Поле боя «${parent.name} — поле боя» создано. ${result.warnings.join(" ")}`.trim(),
          );
          set({
            battleGen: { ...get().battleGen, center: null, rectPick: false },
            tool: "select",
            selectedEntityId: result.entityId,
            selectedPrimitiveIds: [],
          });
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось создать поле боя" });
      }
    },

    regenerateBattleMap: (mapId) => {
      const { project } = get();
      const map = project.maps[mapId];
      if (!map?.battle) return;
      try {
        const result = regenerateBattleField(project, mapId);
        withBranchGuard(() => {
          applyNow(
            result.project,
            {
              operationType: "map.battle.regenerated",
              description: `Поле боя «${map.name}» перегенерировано: ${result.stats.parentAreas + result.stats.parentLines + result.stats.parentPoints} деталей родителя`,
              mapId,
            },
            `Поле боя перегенерировано. ${result.warnings.join(" ")}`.trim(),
          );
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось перегенерировать поле боя" });
      }
    },

    /* ---- Мини-карта и камера (итерация 14.2/14.4) ---- */

    minimapVisible: loadMinimapVisible(),
    toggleMinimap: () => {
      const next = !get().minimapVisible;
      try {
        localStorage.setItem(MINIMAP_KEY, next ? "1" : "0");
      } catch {
        // localStorage недоступен — состояние живёт в сессии.
      }
      set({ minimapVisible: next });
    },

    cameraRequest: null,
    requestCameraFit: () =>
      set((s) => ({ cameraRequest: { kind: "fit", seq: (s.cameraRequest?.seq ?? 0) + 1 } })),
    requestCameraZoom100: () =>
      set((s) => ({ cameraRequest: { kind: "zoom100", seq: (s.cameraRequest?.seq ?? 0) + 1 } })),

    /* ---- Раскладка UI (итерация 15) ---- */

    ...(() => {
      const initial = loadUiState();
      applyUiScaleToDom(initial.uiScale);
      return {
        rightTab: initial.rightTab,
        rightWidth: initial.rightWidth,
        rightCollapsed: initial.rightCollapsed,
        leftTreeFraction: initial.leftTreeFraction,
        leftTreeCollapsed: initial.leftTreeCollapsed,
        leftLegendCollapsed: initial.leftLegendCollapsed,
        uiScale: initial.uiScale,
      };
    })(),

    setRightTab: (tab) => {
      set((s) => ({
        rightTab: tab,
        rightCollapsed: false,
        // Фикс F4: уход с вкладки «Генерация» скрывает предпросмотр.
        generationPreview: tab === "generation" ? s.generationPreview : null,
      }));
      persistUi(get());
    },
    hotkeysOpen: false,
    setHotkeysOpen: (open) => set({ hotkeysOpen: open }),
    setRightWidth: (w) => {
      const clamped = Math.max(260, Math.min(560, Math.round(w)));
      set({ rightWidth: clamped });
      persistUi(get());
    },
    toggleRightColumn: () => {
      set((s) => ({
        rightCollapsed: !s.rightCollapsed,
        // Фикс F4: сворачивание колонки скрывает предпросмотр.
        generationPreview: s.rightCollapsed ? s.generationPreview : null,
      }));
      persistUi(get());
    },
    setLeftTreeFraction: (f) => {
      const clamped = Math.max(0.2, Math.min(0.8, f));
      set({ leftTreeFraction: clamped });
      persistUi(get());
    },
    toggleLeftTree: () => {
      set({ leftTreeCollapsed: !get().leftTreeCollapsed });
      persistUi(get());
    },
    toggleLeftLegend: () => {
      set({ leftLegendCollapsed: !get().leftLegendCollapsed });
      persistUi(get());
    },
    setUiScale: (scale) => {
      set({ uiScale: scale });
      applyUiScaleToDom(scale);
      persistUi(get());
    },

    toasts: [],
    pushToast: (text) => {
      toastSeq += 1;
      const id = toastSeq;
      set({ toasts: [...get().toasts, { id, text }] });
      setTimeout(() => {
        set({ toasts: get().toasts.filter((t) => t.id !== id) });
      }, 5000);
    },

    confirmGroupDelete: null,
    requestDeleteSelectedPrimitives: () => {
      const { project, activeMapId, selectedPrimitiveIds } = get();
      const map = project.maps[activeMapId];
      if (!map || selectedPrimitiveIds.length === 0) return;
      let locked = 0;
      for (const id of selectedPrimitiveIds) {
        if (map.primitives.find((x) => x.id === id)?.locked) locked += 1;
      }
      if (selectedPrimitiveIds.length - locked <= 0) {
        set({ status: "Выбранные примитивы заблокированы: разблокируйте перед удалением" });
        return;
      }
      set({ confirmGroupDelete: { count: selectedPrimitiveIds.length, locked } });
    },
    cancelGroupDelete: () => set({ confirmGroupDelete: null }),
    confirmGroupDeleteNow: () => {
      set({ confirmGroupDelete: null });
      get().deleteSelectedPrimitives();
    },

    areaDeleteDraft: null,
    requestAreaDelete: (selection) => {
      const total =
        selection.primitiveIds.length + selection.markerIds.length + selection.tokenIds.length;
      if (total === 0) {
        set({
          status:
            selection.lockedSkipped > 0
              ? `В рамке только заблокированные объекты (${selection.lockedSkipped}) — они не удаляются`
              : "В рамке нет объектов",
        });
        return;
      }
      set({ areaDeleteDraft: selection });
    },
    cancelAreaDelete: () => set({ areaDeleteDraft: null }),
    confirmAreaDeleteNow: () => {
      const { project, activeMapId, areaDeleteDraft } = get();
      if (!areaDeleteDraft) return;
      set({ areaDeleteDraft: null });
      try {
        const result = deleteAreaContents(project, activeMapId, areaDeleteDraft);
        withBranchGuard(() => {
          applyNow(
            result.project,
            {
              operationType: "area.deleted",
              description: `Удалено по области: примитивов ${areaDeleteDraft.primitiveIds.length}, маркеров ${areaDeleteDraft.markerIds.length}, токенов ${areaDeleteDraft.tokenIds.length}`,
              mapId: activeMapId,
            },
            `Удалено по области. Маркеров в архиве: ${result.archivedMarkers}. Отмена — Ctrl+Z`,
          );
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось удалить область" });
      }
    },

    /* ---- Подложка и векторизация (итерация 11) ---- */

    underlayVersion: 0,
    bumpUnderlayVersion: () => set((s) => ({ underlayVersion: s.underlayVersion + 1 })),

    setUnderlay: (mapId, underlay) => {
      const { project } = get();
      const map = project.maps[mapId];
      if (!map) return;
      apply(
        setMapUnderlay(project, mapId, underlay),
        {
          operationType: "underlay.changed",
          description: underlay
            ? `Подложка «${underlay.name}» задана на карте «${map.name}»`
            : `Подложка удалена с карты «${map.name}»`,
          mapId,
        },
        underlay ? "Подложка задана. Видна только вам — игроку не передаётся" : "Подложка удалена, примитивы сохранены",
      );
    },

    setGeneratedUnderlay: (mapId, underlay, physicalSize) => {
      const { project } = get();
      const map = project.maps[mapId];
      if (!map) return;
      // Одна запись истории: подложка + физический размер + масштаб (F16).
      let next = setMapUnderlay(project, mapId, underlay);
      next = setMapPhysicalSize(next, mapId, physicalSize);
      next = setMapScale(next, mapId, scaleFromPhysicalSize(physicalSize, map.grid));
      apply(
        next,
        {
          operationType: "underlay.changed",
          description:
            `Подложка «${underlay.name}» на карте «${map.name}»; ` +
            `размер ${physicalSize.width}×${physicalSize.height} ${physicalSize.unitLabel ?? "ед."}`,
          mapId,
        },
        "Карта генерации размещена на весь холст, масштаб — из параметров генерации",
      );
      get().requestCameraFit();
    },

    setUnderlayPlayerVisibleById: (mapId, playerVisible) => {
      const { project } = get();
      const map = project.maps[mapId];
      if (!map?.underlay) return;
      try {
        apply(
          setUnderlayPlayerVisible(project, mapId, playerVisible),
          {
            operationType: "underlay.playerVisible",
            description: `Подложка карты «${map.name}» ${playerVisible ? "показывается игрокам" : "скрыта от игроков"}`,
            mapId,
          },
          playerVisible
            ? "Подложка передаётся игрокам с туманом «ландшафт». Раскрытие откроет участки растра"
            : "Подложка скрыта от игроков",
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось изменить флаг подложки" });
      }
    },

    updateUnderlayProps: (mapId, patch) => {
      const { project } = get();
      const map = project.maps[mapId];
      if (!map?.underlay) return;
      apply(
        updateMapUnderlay(project, mapId, patch),
        {
          operationType: "underlay.changed",
          description: `Подложка карты «${map.name}» изменена`,
          mapId,
          coalesceKey: `underlay:${mapId}`,
        },
      );
    },

    vectorizeUnderlay: async (mapId) => {
      const { project } = get();
      const map = project.maps[mapId];
      const underlay = map?.underlay;
      if (!map || !underlay) return;
      set({ status: "Векторизация подложки…" });
      try {
        const raster = await decodeImageDataUrl(underlay.dataUrl);
        const result = vectorizeContours(raster, {});
        if (result.polylines.length === 0) {
          set({
            status:
              "Контуры не найдены. Попробуйте более контрастную схему: тёмные линии на светлом фоне.",
          });
          return;
        }
        let next = project;
        let typeId: string;
        try {
          const ensured = ensureSchemeContourType(next);
          next = ensured.project;
          typeId = ensured.typeId;
        } catch {
          set({ status: "Не удалось подготовить тип легенды для контуров" });
          return;
        }
        const mapAfter = next.maps[mapId];
        const primitives: Primitive[] = result.polylines.map((poly, i) => {
          const line = createLinePrimitive(mapAfter, typeId, pixelsToWorld(poly, underlay));
          return { ...line, name: `Контур ${i + 1}` };
        });
        apply(
          addPrimitives(next, mapId, primitives),
          {
            operationType: "underlay.vectorized",
            description: `Векторизация подложки: ${primitives.length} линий (отброшено шума: ${result.stats.discarded})`,
            mapId,
          },
          `Контуров создано: ${primitives.length}. Это обычные линии — их можно править`,
        );
        get().pushToast(`Векторизация: ${primitives.length} линий`);
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Векторизация не удалась" });
      }
    },

    /* ---- Токены и иконки (итерация 10) ---- */

    tokenList: loadTokenLibrary(),
    refreshTokens: () => set({ tokenList: loadTokenLibrary() }),

    saveToken: (spec) => {
      const { tokenList } = get();
      const idx = tokenList.findIndex((t) => t.id === spec.id);
      const next =
        idx >= 0
          ? tokenList.map((t, i) => (i === idx ? { ...spec, order: t.order } : t))
          : [...tokenList, { ...spec, order: tokenList.length }];
      saveTokenLibrary(next);
      set({ tokenList: next });
    },

    deleteTokenSpec: (id) => {
      const { tokenList } = get();
      const next = tokenList.filter((t) => t.id !== id);
      saveTokenLibrary(next);
      set({ tokenList: next, status: "Токен удалён из базы. Уже поставленные на карты копии сохранены" });
    },

    selectedTokenId: null,
    selectToken: (id) =>
      set({
        selectedTokenId: id,
        ...(id ? { selectedEntityId: null, selectedPrimitiveIds: [], rightTab: "inspector", rightCollapsed: false } : null),
      }),

    tokenPlacement: null,
    startTokenPlacement: (spec) =>
      set({
        tokenPlacement: { spec },
        selectedTokenId: null,
        status: `Постановка «${spec.name}»: кликайте по холсту, Esc — закончить`,
      }),
    cancelTokenPlacement: () => set({ tokenPlacement: null }),

    addTokenAt: (x, y) => {
      const { project, activeMapId, tokenPlacement } = get();
      if (!tokenPlacement) return;
      const map = project.maps[activeMapId];
      if (!map) return;
      const grid = map.grid;
      const p = grid?.enabled && grid.snap ? snapPointToGrid(grid, { x, y }) : { x, y };
      try {
        const result = addTokenCore(project, activeMapId, tokenPlacement.spec, p.x, p.y);
        withBranchGuard(() => {
          applyNow(
            result.project,
            {
              operationType: "token.created",
              description: `Токен «${tokenPlacement.spec.name}» поставлен на карту`,
              mapId: activeMapId,
              entityId: result.tokenId,
            },
            `Токен «${tokenPlacement.spec.name}» поставлен (Esc — закончить постановку)`,
          );
          set({ selectedTokenId: result.tokenId });
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось поставить токен" });
      }
    },

    moveTokenTo: (tokenId, x, y) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      const token = map && (map.tokens ?? []).find((t) => t.id === tokenId);
      if (!map || !token) return;
      const grid = map.grid;
      const p = grid?.enabled && grid.snap ? snapPointToGrid(grid, { x, y }) : { x, y };
      try {
        apply(
          moveTokenCore(project, activeMapId, tokenId, p.x, p.y),
          {
            operationType: "token.moved",
            description: `Токен «${token.name}» перемещён`,
            mapId: activeMapId,
            entityId: tokenId,
          },
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось переместить токен" });
      }
    },

    updateTokenProps: (tokenId, patch) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      const token = map && (map.tokens ?? []).find((t) => t.id === tokenId);
      if (!map || !token) return;
      try {
        apply(
          updateTokenCore(project, activeMapId, tokenId, patch),
          {
            operationType: "token.updated",
            description: `Токен «${token.name}» изменён`,
            mapId: activeMapId,
            entityId: tokenId,
          },
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось изменить токен" });
      }
    },

    deleteTokenById: (tokenId) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      const token = map && (map.tokens ?? []).find((t) => t.id === tokenId);
      if (!map || !token) return;
      try {
        apply(
          deleteTokenCore(project, activeMapId, tokenId),
          {
            operationType: "token.deleted",
            description: `Токен «${token.name}» удалён с карты`,
            mapId: activeMapId,
            entityId: tokenId,
          },
          `Токен «${token.name}» удалён`,
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось удалить токен" });
      }
    },

    duplicateTokenById: (tokenId) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      const token = map && (map.tokens ?? []).find((t) => t.id === tokenId);
      if (!map || !token) return;
      const step = map.grid?.size ?? 40;
      const result = insertTokenCopy(project, activeMapId, tokenId, { x: step, y: step });
      withBranchGuard(() => {
        applyNow(
          result.project,
          {
            operationType: "token.created",
            description: `Токен «${token.name}» продублирован`,
            mapId: activeMapId,
            entityId: result.tokenId,
          },
          "Токен продублирован",
        );
        set({ selectedTokenId: result.tokenId });
      });
    },

    squadTokensById: (tokenId) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      const token = map && (map.tokens ?? []).find((t) => t.id === tokenId);
      if (!map || !token) return;
      const step = map.grid?.size ?? 40;
      // Отряд ×4: оригинал + три копии квадратом 2×2.
      const offsets = [
        { x: step, y: 0 },
        { x: 0, y: step },
        { x: step, y: step },
      ];
      try {
        let current = project;
        let lastId: EntityId = tokenId;
        for (const off of offsets) {
          const r = insertTokenCopy(current, activeMapId, lastId === tokenId ? tokenId : lastId, off);
          current = r.project;
          lastId = r.tokenId;
        }
        withBranchGuard(() => {
          applyNow(
            current,
            {
              operationType: "token.created",
              description: `Из токена «${token.name}» собран отряд ×4`,
              mapId: activeMapId,
              entityId: tokenId,
            },
            "Отряд ×4 создан",
          );
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось собрать отряд" });
      }
    },

    splitTokenStackById: (tokenId) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      const token = map && (map.tokens ?? []).find((t) => t.id === tokenId);
      if (!map || !token) return;
      try {
        const result = splitTokenStackCore(project, activeMapId, tokenId);
        withBranchGuard(() => {
          applyNow(
            result.project,
            {
              operationType: "token.updated",
              description: `Стек «${token.name}» (×${token.count ?? 1}) развёрнут в ${result.createdIds.length} экземпляров`,
              mapId: activeMapId,
              entityId: tokenId,
            },
            `Стек развёрнут: ${result.createdIds.length} экземпляров`,
          );
          set({ selectedTokenId: tokenId });
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось развернуть стек" });
      }
    },

    stackSameTokensById: (tokenId) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      const token = map && (map.tokens ?? []).find((t) => t.id === tokenId);
      if (!map || !token) return;
      // Собираем все НЕзаблокированные токены с идентичной спекой и состоянием.
      const ids = (map.tokens ?? [])
        .filter((t) => !t.locked && t.spec.id === token.spec.id && t.stateId === token.stateId)
        .map((t) => t.id);
      if (ids.length < 2) {
        set({ status: "На карте нет других однотипных токенов для сборки в стек" });
        return;
      }
      try {
        const result = stackTokensCore(project, activeMapId, ids);
        withBranchGuard(() => {
          applyNow(
            result.project,
            {
              operationType: "token.updated",
              description: `Собран стек «${token.name}»: ${result.stacked} токенов → один (×${result.project.maps[activeMapId]?.tokens?.find((t) => t.id === result.tokenId)?.count ?? 1})`,
              mapId: activeMapId,
              entityId: result.tokenId,
            },
            "Однотипные токены собраны в стек",
          );
          set({ selectedTokenId: result.tokenId });
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось собрать стек" });
      }
    },

    updateMarkerLabelById: (mapId, entityId, patch) => {
      const { project } = get();
      const map = project.maps[mapId];
      const entity = map?.entities.find((e) => e.id === entityId);
      if (!map || !entity) return;
      apply(
        updateMarkerLabel(project, mapId, entityId, patch),
        {
          operationType: "marker.label",
          description: `Подпись маркера «${entity.label}» изменена`,
          mapId,
          entityId,
          coalesceKey: `markerLabel:${entityId}`,
        },
      );
    },

    /* ---- Экспорт PNG (итерация 14.1): вне истории, проект не меняется ---- */

    exportPng: async (opts) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      if (!map) return;
      set({ status: "Подготовка экспорта…" });
      try {
        const model = buildExportModel(map, project.legend, project.tokenStates ?? [], opts.playerOnly);
        const bounds = exportBounds(map, { mode: opts.mode, view: opts.view });
        const res = exportResolution(bounds, opts.scaleFactor);
        const rendered = renderExportPng(model, bounds, res.width, res.height);
        if (!rendered) {
          set({ status: "Не удалось отрисовать экспорт" });
          return;
        }
        const target = await save({
          title: "Экспорт карты в PNG",
          defaultPath: `${map.name.replace(/[\\/:*?"<>|]/g, "_")}.png`,
          filters: [{ name: "PNG-изображение", extensions: ["png"] }],
        });
        if (!target) {
          set({ status: "Экспорт отменён" });
          return;
        }
        const base64 = rendered.dataUrl.replace(/^data:image\/png;base64,/, "");
        await invoke("save_png", { path: target, base64 });
        const doneText =
          `Экспортировано: ${rendered.width}×${rendered.height} px` +
          (res.warning ? `. ${res.warning}` : "");
        set({ status: doneText });
        get().pushToast(doneText);
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Экспорт не удался" });
      }
    },

    createTokenState: (state) => {
      const { project } = get();
      try {
        apply(
          addTokenStateCore(project, state),
          { operationType: "tokenState.changed", description: `Состояние «${state.name}» добавлено` },
          `Состояние «${state.name}» добавлено`,
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось добавить состояние" });
      }
    },

    changeTokenState: (stateId, patch) => {
      const { project } = get();
      const state = (project.tokenStates ?? []).find((s) => s.id === stateId);
      if (!state) return;
      try {
        apply(
          updateTokenStateCore(project, stateId, patch),
          {
            operationType: "tokenState.changed",
            description: `Состояние «${state.name}» изменено`,
            coalesceKey: `tokenState:${stateId}`,
          },
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось изменить состояние" });
      }
    },

    removeTokenState: (stateId) => {
      const { project } = get();
      const state = (project.tokenStates ?? []).find((s) => s.id === stateId);
      if (!state) return;
      try {
        apply(
          deleteTokenStateCore(project, stateId),
          { operationType: "tokenState.changed", description: `Состояние «${state.name}» удалено` },
          `Состояние «${state.name}» удалено. Токены вернутся к «Стоит»`,
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось удалить состояние" });
      }
    },

    setLegendTypeIconById: (typeId, iconId) => {
      const { project } = get();
      const type = legendTypeById(project, typeId);
      if (!type) return;
      apply(
        setLegendTypeIcon(project, typeId, iconId),
        {
          operationType: "legend.updated",
          description: `Иконка типа «${type.name}» ${iconId ? "назначена" : "снята"}`,
          coalesceKey: `legend:${typeId}`,
        },
      );
    },

    setMarkerIconById: (mapId, entityId, iconId) => {
      const { project } = get();
      const map = project.maps[mapId];
      const entity = map?.entities.find((e) => e.id === entityId);
      if (!map || !entity) return;
      apply(
        setMarkerIcon(project, mapId, entityId, iconId),
        {
          operationType: "marker.icon",
          description: `Иконка маркера «${entity.label}» ${iconId ? "назначена" : "снята"}`,
          mapId,
          entityId,
        },
      );
    },

    selectEntity: (id) =>
      set({
        selectedEntityId: id,
        selectedPrimitiveIds: [],
        ...(id ? { selectedTokenId: null, rightTab: "inspector", rightCollapsed: false } : null),
      }),

    selectPrimitive: (id) =>
      set({
        selectedPrimitiveIds: id ? [id] : [],
        selectedEntityId: null,
        ...(id ? { selectedTokenId: null, rightTab: "inspector", rightCollapsed: false } : null),
      }),

    selectPrimitives: (ids) =>
      set({
        selectedPrimitiveIds: ids,
        selectedEntityId: null,
        ...(ids.length > 0 ? { selectedTokenId: null, rightTab: "inspector", rightCollapsed: false } : null),
      }),

    togglePrimitiveSelection: (id) => {
      const current = get().selectedPrimitiveIds;
      set({
        selectedPrimitiveIds: current.includes(id)
          ? current.filter((x) => x !== id)
          : [...current, id],
        selectedEntityId: null,
        selectedTokenId: null,
      });
    },

    clearSelection: () => set({ selectedEntityId: null, selectedPrimitiveIds: [], selectedTokenId: null }),

    copySelectedPrimitive: () => {
      const { project, activeMapId, selectedPrimitiveIds } = get();
      if (selectedPrimitiveIds.length !== 1) return;
      const primitive = findPrimitive(project, activeMapId, selectedPrimitiveIds[0]);
      if (!primitive) return;
      set({
        clipboard: JSON.parse(JSON.stringify(primitive)) as Primitive,
        pasteCount: 0,
        status: `Скопировано: ${PRIMITIVE_KIND_NOUN[primitive.kind]} «${displayNameOf(primitive)}» (Ctrl+V — вставить)`,
      });
    },

    pastePrimitive: () => {
      const { project, activeMapId, clipboard, pasteCount } = get();
      if (!clipboard) {
        set({ status: "Буфер пуст: скопируйте примитив (Ctrl+C)" });
        return;
      }
      const step = 20;
      const offset = { x: step * (pasteCount + 1), y: step * (pasteCount + 1) };
      try {
        const result = insertPrimitiveCopy(project, activeMapId, clipboard, offset);
        const name = result.project.maps[activeMapId]?.primitives.find(
          (p) => p.id === result.primitiveId,
        )?.name;
        set({ pasteCount: pasteCount + 1 });
        withBranchGuard(() => {
          applyNow(
            result.project,
            {
              operationType: "primitive.created",
              description: `Создана копия: ${PRIMITIVE_KIND_NOUN[clipboard.kind]} «${name ?? clipboard.name}»`,
              mapId: activeMapId,
              entityId: result.primitiveId,
            },
            `Вставлено: ${PRIMITIVE_KIND_NOUN[clipboard.kind]} «${name ?? clipboard.name}»`,
          );
          set({ selectedPrimitiveIds: [result.primitiveId] });
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось вставить примитив" });
      }
    },

    duplicateSelectedPrimitive: () => {
      get().copySelectedPrimitive();
      get().pastePrimitive();
    },

    setGenerationPreview: (preview) => set({ generationPreview: preview }),
    setGenerationCalculating: (v) => set({ generationCalculating: v }),
    setGenerationViewport: (v) => {
      const prev = get().generationViewport;
      if (
        prev &&
        Math.abs(prev.centerX - v.centerX) < 1 &&
        Math.abs(prev.centerY - v.centerY) < 1 &&
        Math.abs(prev.zoom - v.zoom) < 0.001 &&
        prev.w === v.w &&
        prev.h === v.h
      ) {
        return;
      }
      set({ generationViewport: v });
    },
    startGenerationBoundsPick: () =>
      set({ generationBoundsPick: true, status: "Обведите на холсте прямоугольник области генерации" }),
    cancelGenerationBoundsPick: () => set({ generationBoundsPick: false }),
    setGenerationBoundsRect: (rect) => set({ generationBoundsPick: false, generationBoundsRect: rect }),

    applyGeneration: (spec) => {
      const { project, activeMapId } = get();
      try {
        const result = applyGenerationToMap(project, activeMapId, spec);
        const warnText = result.warnings.length > 0 ? ` Предупреждения: ${result.warnings.join("; ")}` : "";
        withBranchGuard(() => {
          applyNow(
            result.project,
            {
              operationType: "map.generated",
              description: `Сгенерирована местность${spec.kindName ? ` (вид «${spec.kindName}»)` : ""}: ${result.stats.areas} областей, ${result.stats.lines} линий, ${result.stats.points} точек`,
              mapId: activeMapId,
            },
            `Генерация применена: добавлено ${result.added}, заменено ${result.removed}.${warnText}`,
          );
          set({ generationPreview: null, selectedPrimitiveIds: [] });
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось применить генерацию" });
      }
    },

    regenerateGeneration: () => {
      const { project, activeMapId } = get();
      const gen = project.maps[activeMapId]?.generation;
      if (!gen) {
        set({ status: "На этой карте генерация ещё не применялась — сначала нажмите «Применить к карте»" });
        return;
      }
      if (gen.kind === "structure") {
        get().applyStructure(gen.spec);
      } else {
        get().applyGeneration(gen.spec);
      }
    },

    applyStructure: (spec) => {
      const { project, activeMapId } = get();
      try {
        const result = applyStructureToMap(project, activeMapId, spec);
        const warnText = result.warnings.length > 0 ? ` Предупреждения: ${result.warnings.join("; ")}` : "";
        withBranchGuard(() => {
          applyNow(
            result.project,
            {
              operationType: "map.generated",
              description: `Сгенерирована локация${spec.kindName ? ` (вид «${spec.kindName}»)` : ""}: ${result.stats.areas} областей, ${result.stats.lines} связей, ${result.stats.points} узлов, ${result.stats.nested} вложенные локации`,
              mapId: activeMapId,
            },
            `Локация сгенерирована: примитивов добавлено ${result.added}, заменено ${result.removed}; вложенных маркеров создано ${result.markersCreated}, карт создано ${result.mapsCreated}, удалено пустых ${result.mapsRemoved}, сохранено с содержимым ${result.mapsKept}.${warnText}`,
          );
          set({ generationPreview: null, selectedPrimitiveIds: [] });
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось применить генерацию локации" });
      }
    },

    setGenerationMode: (mode) => {
      set({ generationMode: mode, generationPreview: null });
    },

    openLocationGeneration: (targetMapId, markerId) => {
      const { project } = get();
      const parent = get().activeMapId;
      const parentGen = project.maps[parent]?.generation;
      const parentSeed = parentGen?.spec.seed ?? "зерно-1";
      const marker = project.maps[parent]?.entities.find((e) => e.id === markerId);
      const seed = marker ? deriveSeed(parentSeed, marker.id) : deriveSeed(parentSeed, markerId);
      const profile = project.profileSnapshot;
      const kind = marker?.kindId ? profile?.locationKinds.find((k) => k.id === marker.kindId) : undefined;
      get().openMap(targetMapId);
      set({
        generationMode: "structure",
        structureSeedPreset: seed,
        structureKindPreset: kind ?? null,
        rightTab: "generation",
        rightCollapsed: false,
        status: kind
          ? `Панель генерации локации открыта. Вид: «${kind.name}», зерно: ${seed}`
          : `Панель генерации локации открыта. Зерно выведено из родительской карты: ${seed}`,
      });
    },

    setMarkerKindById: (mapId, entityId, kindId) => {
      const { project } = get();
      const marker = project.maps[mapId]?.entities.find((e) => e.id === entityId);
      if (!marker) return;
      apply(
        setMarkerKind(project, mapId, entityId, kindId),
        {
          operationType: "marker.kindChanged",
          description: kindId
            ? `Маркеру «${marker.label}» назначен вид локации`
            : `У маркера «${marker.label}» снят вид локации`,
          mapId,
          entityId,
        },
        kindId
          ? "Вид локации назначен — «Сгенерировать локацию» использует его параметры"
          : "Вид локации снят",
      );
    },

    setModelSettings: (patch) => {
      const next = { ...get().modelSettings, ...patch };
      set({
        modelSettings: next,
        modelStatus: next.enabled ? "unknown" : "off",
        ...(next.enabled ? null : { modelList: [] }),
      });
      try {
        localStorage.setItem(MODEL_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // localStorage недоступен — настройки живут в сессии
      }
    },

    /* ---- Локальная модель генерации изображений (подложки) ---- */

    imageModelSettings: loadImageModelSettings(),
    imageModelStatus: loadImageModelSettings().enabled ? "unknown" : "off",
    imagePromptSuffix: loadImagePromptSuffix(),
    imageStyle: loadImageStyle(),

    setImageStyle: (style) => {
      set({ imageStyle: style });
      try {
        localStorage.setItem(IMAGE_STYLE_KEY, style);
      } catch {
        // localStorage недоступен — стиль живёт в сессии.
      }
    },

    setImagePromptSuffix: (suffix) => {
      set({ imagePromptSuffix: suffix });
      try {
        localStorage.setItem(IMAGE_SUFFIX_KEY, suffix);
      } catch {
        // localStorage недоступен — суффикс живёт в сессии.
      }
    },

    setImageModelSettings: (patch) => {
      const next = { ...get().imageModelSettings, ...patch };
      set({
        imageModelSettings: next,
        imageModelStatus: next.enabled ? "unknown" : "off",
      });
      saveImageModelSettings(next);
    },

    /* ---- Прегенерация (итерация 18, направление MapForge) ---- */

    pregenActiveJobId: null,
    pregenError: null,

    setPregenSpec: (spec) => {
      const { project } = get();
      const pregen = project.pregen ?? { spec, versions: [] };
      set({ project: { ...project, pregen: { ...pregen, spec } }, pregenError: null, projectDirty: true });
    },

    setPregenSketch: (sketch) => {
      const { project } = get();
      const pregen = project.pregen ?? { spec: defaultMapSpec(), versions: [] };
      set({ project: { ...project, pregen: { ...pregen, sketch } }, projectDirty: true });
    },

    setPregenSketchLabels: (labels) => {
      const { project } = get();
      const sketch = project.pregen?.sketch;
      if (!sketch) return; // метки живут только на существующей схеме
      set({
        project: {
          ...project,
          pregen: { ...project.pregen!, sketch: { ...sketch, labels } },
        },
        projectDirty: true,
      });
    },

    startPregenGeneration: async () => {
      if (get().pregenActiveJobId) return;
      const { project } = get();
      const pregen = project.pregen ?? { spec: defaultMapSpec(), versions: [] };
      let spec: MapSpec;
      try {
        spec = validateMapSpec(pregen.spec);
      } catch (e) {
        set({ pregenError: e instanceof SpecValidationError ? e.message : "Параметры прегенерации некорректны" });
        return;
      }
      // Пустое зерно = случайное (UI-слой, вне ядра детерминизма).
      const seed = spec.seed || `зерно-${Math.floor(Math.random() * 1e9).toString(36)}`;
      const id = nextVersionId(pregen.versions.length, seed);
      const nowIso = () => new Date().toISOString();
      const job = createJob(id, spec, seed, nowIso());
      pregenAbortFlag = false;
      set({
        pregenActiveJobId: id,
        pregenError: null,
        projectDirty: true,
        project: {
          ...get().project,
          pregen: { ...pregen, spec, versions: pushVersion(pregen.versions, job) },
        },
      });
      const result = await runPipeline(job, {
        onUpdate: (j) => {
          const s = get();
          const pg = s.project.pregen;
          if (!pg) return; // проект сменился посреди генерации
          // Фикс F19: тики прогресса не запускают автосохранение.
          transientProjectChange = true;
          set({ project: { ...s.project, pregen: { ...pg, versions: replaceVersion(pg.versions, j) } } });
        },
        shouldAbort: () => pregenAbortFlag,
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(ms, 200))),
        now: nowIso,
        // Итерация 19: схема-набросок из проекта (маски для DEM).
        sketch: get().project.pregen?.sketch ?? null,
        decodeSketchImage: async (dataUrl) => {
          const img = new Image();
          img.src = dataUrl;
          await img.decode();
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Canvas 2D недоступен: декодирование схемы невозможно");
          ctx.drawImage(img, 0, 0);
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
          return { rgba: data.data, width: canvas.width, height: canvas.height };
        },
        // Итерация 20: кодирование предпросмотра DEM в dataUrl (canvas UI-слоя).
        encodePng: (rgba, width, height) => {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Canvas 2D недоступен: предпросмотр DEM невозможен");
          ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
          return canvas.toDataURL("image/png");
        },
        // Итерация 26: style-референсы из библиотеки ~/.mapgen/references
        // (ТЗ §12). Необязательный источник: отсутствие пака/файла —
        // предупреждение, генерация продолжается.
        loadStyleReference: async (packIds) => {
          const warnings: string[] = [];
          const images: { rgba: Uint8ClampedArray; width: number; height: number; name: string; packId: string }[] = [];
          const packs: ReturnType<typeof validatePackManifest>[] = [];
          const entries = await referenceList();
          const decodeImage = async (dataUrl: string): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> => {
            const img = new Image();
            img.src = dataUrl;
            await img.decode();
            const canvas = document.createElement("canvas");
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("Canvas 2D недоступен: декодирование референса невозможно");
            ctx.drawImage(img, 0, 0);
            const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
            return { rgba: data.data, width: canvas.width, height: canvas.height };
          };
          for (const packId of packIds) {
            const entry = entries.find((e) => e.id === packId);
            if (!entry) {
              warnings.push(`пак «${packId}» не найден, пропущен`);
              continue;
            }
            if (entry.manifest === null) {
              warnings.push(`манифест пака «${packId}» повреждён, пропущен`);
              continue;
            }
            let manifest: ReturnType<typeof validatePackManifest>;
            try {
              manifest = validatePackManifest(JSON.parse(entry.manifest));
            } catch {
              warnings.push(`манифест пака «${packId}» невалиден, пропущен`);
              continue;
            }
            const files = styleImageFiles(manifest);
            if (files.length === 0) {
              warnings.push(`в паке «${manifest.name}» нет загружаемых изображений .png/.jpg — пропущен`);
              continue;
            }
            // До 2 изображений на пак — ограничение памяти AI-запроса.
            let used = false;
            for (const fileName of files.slice(0, 2)) {
              try {
                const payload = await referenceReadImage(packId, fileName);
                const decoded = await decodeImage(`data:${payload.mime};base64,${payload.base64}`);
                images.push({ ...decoded, name: fileName, packId });
                used = true;
              } catch {
                warnings.push(`не удалось прочитать «${fileName}» пака «${packId}»`);
              }
            }
            if (used) packs.push(manifest);
          }
          return { images, packs, warnings };
        },
        // Итерация 27: структурные референсы (.shp береговых линий) из
        // библиотеки ~/.mapgen/references (ТЗ §12). Необязательный
        // источник: отсутствие пака/файла — предупреждение, генерация
        // продолжается без калибровки.
        loadStructureReference: async (packIds) => {
          const warnings: string[] = [];
          const files: { packId: string; name: string; bytes: Uint8Array }[] = [];
          const packs: ReturnType<typeof validatePackManifest>[] = [];
          const entries = await referenceList();
          const base64ToBytes = (base64: string): Uint8Array => {
            const text = atob(base64);
            const out = new Uint8Array(text.length);
            for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i);
            return out;
          };
          for (const packId of packIds) {
            const entry = entries.find((e) => e.id === packId);
            if (!entry) {
              warnings.push(`пак «${packId}» не найден, пропущен`);
              continue;
            }
            if (entry.manifest === null) {
              warnings.push(`манифест пака «${packId}» повреждён, пропущен`);
              continue;
            }
            let manifest: ReturnType<typeof validatePackManifest>;
            try {
              manifest = validatePackManifest(JSON.parse(entry.manifest));
            } catch {
              warnings.push(`манифест пака «${packId}» невалиден, пропущен`);
              continue;
            }
            const shpFiles = manifest.files.filter((f) => /\.shp$/i.test(f));
            if (shpFiles.length === 0) {
              warnings.push(`в паке «${manifest.name}» нет файлов .shp — пропущен`);
              continue;
            }
            // До 4 shapefile на пак — ограничение памяти профиля.
            let used = false;
            for (const fileName of shpFiles.slice(0, 4)) {
              try {
                const payload = await referenceReadFile(packId, fileName);
                files.push({ packId, name: fileName, bytes: base64ToBytes(payload.base64) });
                used = true;
              } catch {
                warnings.push(`не удалось прочитать «${fileName}» пака «${packId}»`);
              }
            }
            if (used) packs.push(manifest);
          }
          return { files, packs, warnings };
        },
      });
      {
        const s = get();
        const pg = s.project.pregen;
        set({
          pregenActiveJobId: null,
          ...(pg
            ? { project: { ...s.project, pregen: { ...pg, contents: { ...pg.contents, ...result.contents } } } }
            : null),
        });
      }
      const finalStatus = result.version.progress.status;
      set({
        status:
          finalStatus === "failed"
            ? `Прегенерация: ${result.version.error ?? "ошибка"}`
            : finalStatus === "cancelled"
              ? "Прегенерация отменена"
              : "Прегенерация завершена",
      });
    },

    cancelPregenGeneration: () => {
      pregenAbortFlag = true;
    },

    repeatPregenVersion: (id) => {
      const version = get().project.pregen?.versions.find((v) => v.id === id);
      if (!version) return;
      get().setPregenSpec(version.spec);
      set({ status: "Параметры версии подставлены в форму" });
    },

    deletePregenVersion: (id) => {
      // Активное задание не удаляем — сначала отменить (UI скрывает кнопку).
      if (get().pregenActiveJobId === id) return;
      const { project } = get();
      const pg = project.pregen;
      if (!pg) return;
      const { versions, removed } = removeVersion(pg.versions, id);
      if (!removed) return;
      const contents = { ...pg.contents };
      for (const a of removed.artifacts) delete contents[a.id];
      set({
        project: { ...project, pregen: { ...pg, versions, contents } },
        projectDirty: true,
        status: `Версия «${removed.spec.name}» (${removed.seed}) удалена`,
      });
    },

    renamePregenVersion: (id, name) => {
      const { project } = get();
      const pg = project.pregen;
      if (!pg) return;
      const versions = renameVersion(pg.versions, id, name);
      if (versions !== pg.versions) {
        set({ project: { ...project, pregen: { ...pg, versions } }, projectDirty: true });
      }
    },

    createMapFromPregenVersion: (id) => {
      const { project } = get();
      const pg = project.pregen;
      const version = pg?.versions.find((v) => v.id === id);
      if (!pg || !version) return;
      const art = version.artifacts.find((a) => a.name === "final_map.png");
      const dataUrl = art ? pg.contents?.[art.id] : undefined;
      if (!art || !dataUrl || !dataUrl.startsWith("data:image")) {
        set({ status: "У этой версии нет итоговой карты (final_map.png)" });
        return;
      }
      const naturalWidth = Math.max(1, version.spec.output.widthPx);
      const naturalHeight = Math.max(1, version.spec.output.heightPx);
      // Фикс F16: охват карты = территория генерации (1 усл. ед. = 1 км),
      // размер и масштаб дочерней карты — из спеки.
      const extent = pregenWorldExtent(version.spec);
      const physicalSize = pregenPhysicalSize(version.spec);
      const ts = new Date().toISOString();
      const name = version.spec.name.trim() || "Карта из версии";
      // Маркер в центре глобальной карты + дочерняя карта с итогом подложкой.
      const loc = addLocation(project, project.rootMapId, 0, 0);
      let next = renameMap(loc.project, loc.mapId, name);
      next = renameMarker(next, project.rootMapId, loc.entityId, name);
      next = setMapUnderlay(next, loc.mapId, {
        dataUrl,
        name: `Итоговая карта «${name}» (${version.seed})`,
        naturalWidth,
        naturalHeight,
        opacity: 0.7,
        visible: true,
        playerVisible: false,
        x: extent.x,
        y: extent.y,
        worldWidth: extent.width,
        worldHeight: extent.height,
        createdAt: ts,
        updatedAt: ts,
      });
      next = setMapPhysicalSize(next, loc.mapId, physicalSize);
      next = setMapScale(next, loc.mapId, scaleFromPhysicalSize(physicalSize, next.maps[loc.mapId]?.grid));
      apply(
        next,
        {
          operationType: "marker.created",
          description: `Карта «${name}» создана из версии прегенерации`,
          mapId: project.rootMapId,
          entityId: loc.entityId,
        },
        "Карта создана из версии: маркер в центре глобальной карты",
      );
    },

    checkImageModelConnection: async () => {
      const { imageModelSettings } = get();
      if (!imageModelSettings.enabled) {
        set({ imageModelStatus: "off" });
        return;
      }
      set({ imageModelStatus: "checking" });
      try {
        const result = await createImageAdapter(imageModelSettings).check();
        set({ imageModelStatus: result.ok ? "available" : "unavailable" });
        set({ status: result.info });
      } catch (e) {
        set({ imageModelStatus: "unavailable" });
        set({ status: e instanceof Error ? e.message : "Сервер генерации недоступен" });
      }
    },

    generateUnderlayFromModel: async (mapId, prompt, genOpts) => {
      const { imageModelSettings } = get();
      if (!imageModelSettings.enabled) {
        set({ status: "Включите локальную модель генерации в настройках подложки" });
        return;
      }
      const map = get().project.maps[mapId];
      if (!map) return;
      set({ status: "Генерация изображения локальной моделью… (первый запуск может быть долгим)" });
      const opts = { ...genOpts };
      try {
        const adapter = createImageAdapter(imageModelSettings);
        let image;
        if (opts.controlNet?.enabled) {
          // Каркас из набросков карты → img2img + ControlNet (17.2).
          const skeleton = await get().renderUnderlaySkeleton(mapId, opts.controlNet.includeGrid === true);
          if (!skeleton) {
            set({ status: "Не удалось построить каркас из примитивов карты" });
            return;
          }
          try {
            image = await adapter.generateImg2Img(skeleton.base64, prompt, { width: 1024, height: 768 }, {
              suffix: get().imagePromptSuffix,
              style: opts.style,
              seed: opts.seed,
              controlNet: {
                mode: opts.controlNet.mode,
                weight: opts.controlNet.weight,
                model: imageModelSettings.controlNetModel ?? "",
              },
            });
          } catch (e) {
            // Фолбэк: ControlNet/сервер недоступен — обычный txt2img (поведение 16).
            set({
              status: `${e instanceof Error ? e.message : "img2img недоступен"} — генерирую без каркаса (txt2img)`,
            });
            image = await adapter.generate(prompt, { width: 1024, height: 768 }, {
              suffix: get().imagePromptSuffix,
              style: opts.style,
              seed: opts.seed,
            });
            get().pushToast("ControlNet недоступен — подложка сгенерирована без каркаса");
          }
        } else {
          image = await adapter.generate(prompt, { width: 1024, height: 768 }, {
            suffix: get().imagePromptSuffix,
            style: opts.style,
            seed: opts.seed,
          });
        }
        // Реальные размеры результата — из декодированной картинки.
        const raster = await decodeImageDataUrl(image.dataUrl);
        const ts = new Date().toISOString();
        get().setUnderlay(mapId, {
          dataUrl: image.dataUrl,
          name: `нейросеть: ${prompt.trim().slice(0, 40)}`,
          naturalWidth: raster.width,
          naturalHeight: raster.height,
          opacity: 0.55,
          visible: true,
          x: -400,
          y: -300,
          worldWidth: 800,
          createdAt: ts,
          updatedAt: ts,
        });
        set({
          status:
            `Подложка сгенерирована` +
            (typeof opts.seed === "number" && opts.seed >= 0 ? `. Зерно: ${Math.round(opts.seed)} — вариант воспроизводим` : ""),
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Генерация не удалась" });
      }
    },

    renderUnderlaySkeleton: async (mapId, includeGrid) => {
      const { project } = get();
      const map = project.maps[mapId];
      if (!map) return null;
      try {
        // Каркас: примитивы по легенде; без маркеров/токенов/подложки/тумана.
        const model = buildExportModel(map, project.legend, project.tokenStates ?? [], false);
        const skeletonModel = {
          ...model,
          markers: [],
          tokens: [],
          underlay: undefined,
          grid: includeGrid ? model.grid : undefined,
        };
        const bounds = exportBounds(map, { mode: "content" });
        const res = exportResolution(bounds, 1);
        const rendered = renderExportPng(skeletonModel, bounds, Math.min(res.width, 1024), Math.min(res.height, 768));
        if (!rendered) return null;
        return {
          dataUrl: rendered.dataUrl,
          base64: rendered.dataUrl.replace(/^data:image\/png;base64,/, ""),
        };
      } catch {
        return null;
      }
    },

    checkModelConnection: async () => {
      const { modelSettings } = get();
      if (!modelSettings.enabled) {
        set({ modelStatus: "off", modelList: [] });
        return;
      }
      set({ modelStatus: "checking" });
      try {
        const adapter = createAdapter(modelSettings);
        if (!(await adapter.isAvailable())) {
          set({ modelStatus: "unavailable", modelList: [] });
          return;
        }
        const models = await adapter.listModels();
        set({ modelStatus: "available", modelList: models });
        if (!get().modelSettings.model && models.length > 0) {
          get().setModelSettings({ model: models[0] });
        }
      } catch {
        set({ modelStatus: "unavailable", modelList: [] });
      }
    },

    recognizeDescription: async (text, mode) => {
      const { modelSettings } = get();
      if (!modelSettings.enabled) {
        set({
          status: "Локальная модель выключена — задайте параметры вручную или включите её в блоке «Модель»",
        });
        return null;
      }
      if (!modelSettings.model) {
        set({ status: "Не выбрана модель — проверьте соединение и выберите модель в блоке «Модель»" });
        return null;
      }
      try {
        const adapter = createAdapter(modelSettings);
        const suggestion = await adapter.parseDescription(text, mode);
        set({
          status: `Распознано параметров: ${suggestion.recognized.length}. Проверьте предложение и подставьте в форму — зерно остаётся вашим`,
        });
        return suggestion;
      } catch (e) {
        const message = e instanceof Error ? e.message : "Модель недоступна";
        set({ status: `${message} — параметры можно задать вручную` });
        if (e instanceof ModelError && (e.code === "unavailable" || e.code === "timeout")) {
          set({ modelStatus: "unavailable" });
        }
        return null;
      }
    },

    setFogRadius: (r) => set({ fogRadius: Math.max(32, Math.min(600, Math.round(r))) }),
    setFogReveal: (reveal) => set({ fogReveal: reveal }),
    toggleFogCategory: (category) => {
      const current = get().fogCategories;
      const next = current.includes(category)
        ? current.filter((c) => c !== category)
        : [...current, category];
      // Хотя бы одна категория должна остаться выбранной.
      set({ fogCategories: next.length > 0 ? next : current });
    },
    toggleFogOverlay: () => set({ fogOverlayVisible: !get().fogOverlayVisible }),

    fogStrokeBegin: () => {
      const { project, activeMapId } = get();
      const fog = project.maps[activeMapId]?.fog ?? emptyFog();
      set({ fogDraft: fog });
    },

    fogStrokePaint: (x, y) => {
      const { fogDraft, fogRadius, fogReveal, fogCategories } = get();
      if (!fogDraft) return;
      const next = mapFogCategories(fogDraft, fogCategories, (mask) =>
        paintFogCircle(mask, x, y, fogRadius, fogReveal),
      );
      if (next !== fogDraft) set({ fogDraft: next });
    },

    fogStrokeEnd: () => {
      const { fogDraft, project, activeMapId, fogReveal } = get();
      if (!fogDraft) return;
      set({ fogDraft: null });
      const map = project.maps[activeMapId];
      if (!map) return;
      const current = map.fog ?? emptyFog();
      if (current === fogDraft) return;
      // Один штрих (или группа штрихов за жест) — одна запись истории.
      apply(
        setMapFog(project, activeMapId, fogDraft),
        {
          operationType: "fog.changed",
          description: `Туман ${fogReveal ? "раскрыт" : "скрыт"} кистью`,
          mapId: activeMapId,
        },
        fogReveal ? "Туман раскрыт" : "Туман скрыт",
      );
    },

    fogEntityAt: (x, y, reveal) => {
      const { project, activeMapId, fogCategories } = get();
      const map = project.maps[activeMapId];
      if (!map) return;
      // Маркеры приоритетнее примитивов.
      let polygon: Vec2[] | null = null;
      let label = "";
      for (let i = map.entities.length - 1; i >= 0; i -= 1) {
        const e = map.entities[i];
        if (Math.hypot(e.x - x, e.y - y) <= 28) {
          polygon = [
            { x: e.x - 28, y: e.y - 28 },
            { x: e.x + 28, y: e.y - 28 },
            { x: e.x + 28, y: e.y + 28 },
            { x: e.x - 28, y: e.y + 28 },
          ];
          label = e.label;
          break;
        }
      }
      if (!polygon) {
        for (let i = map.primitives.length - 1; i >= 0; i -= 1) {
          const p = map.primitives[i];
          const pts = p.kind === "line" || p.kind === "area" ? p.points : [{ x: p.x, y: p.y }];
          const near = pts.some((pt) => Math.hypot(pt.x - x, pt.y - y) <= 36);
          const inside = p.kind === "area" && pointInPolygonStore({ x, y }, p.points);
          if (near || inside) {
            polygon = bboxPolygon(pts, 24);
            label = p.kind === "label" && p.text.trim() ? p.text.trim() : p.name;
            break;
          }
        }
      }
      if (!polygon) {
        set({ status: "Под курсором нет сущности — кликните по маркеру или примитиву" });
        return;
      }
      const next = mapFogCategories(map.fog ?? emptyFog(), fogCategories, (mask) =>
        maskForPolygon(mask, polygon!, reveal),
      );
      apply(
        setMapFog(project, activeMapId, next),
        {
          operationType: "fog.changed",
          description: `Туман ${reveal ? "раскрыт" : "скрыт"} для «${label}»`,
          mapId: activeMapId,
        },
        `Туман ${reveal ? "раскрыт" : "скрыт"} для «${label}»`,
      );
    },

    fogSetAll: (reveal) => {
      const { project, activeMapId, fogCategories } = get();
      const map = project.maps[activeMapId];
      if (!map) return;
      const next = mapFogCategories(map.fog ?? emptyFog(), fogCategories, () =>
        reveal ? revealAllMask() : hideAllMask(),
      );
      apply(
        setMapFog(project, activeMapId, next),
        {
          operationType: "fog.changed",
          description: reveal ? "Туман раскрыт полностью" : "Туман скрыт полностью",
          mapId: activeMapId,
        },
        reveal ? "Туман раскрыт полностью" : "Туман скрыт полностью",
      );
    },

    fogInvert: () => {
      const { project, activeMapId, fogCategories } = get();
      const map = project.maps[activeMapId];
      if (!map) return;
      const next = mapFogCategories(map.fog ?? emptyFog(), fogCategories, invertMask);
      apply(
        setMapFog(project, activeMapId, next),
        {
          operationType: "fog.changed",
          description: "Туман инвертирован",
          mapId: activeMapId,
        },
        "Туман инвертирован",
      );
    },

    fogHiddenCountForConfirm: (reveal) => {
      // Число тайлов, которые изменит массовая операция, в текущем виде.
      const { project, activeMapId, fogCategories, generationViewport } = get();
      const map = project.maps[activeMapId];
      if (!map) return 0;
      const fog = map.fog ?? emptyFog();
      const vp = generationViewport ?? { centerX: 0, centerY: 0, zoom: 1, w: 1200, h: 800 };
      const bounds = {
        x: vp.centerX - vp.w / (2 * vp.zoom),
        y: vp.centerY - vp.h / (2 * vp.zoom),
        width: vp.w / vp.zoom,
        height: vp.h / vp.zoom,
      };
      const min = { tx: Math.floor(bounds.x / 64), ty: Math.floor(bounds.y / 64) };
      const max = {
        tx: Math.floor((bounds.x + bounds.width) / 64),
        ty: Math.floor((bounds.y + bounds.height) / 64),
      };
      const totalTiles = (max.tx - min.tx + 1) * (max.ty - min.ty + 1);
      let hidden = 0;
      for (const category of fogCategories) {
        hidden += countHiddenTiles(fog[category], bounds);
      }
      // «Раскрыть всё» меняет скрытые тайлы; «скрыть всё» — видимые.
      return reveal ? hidden : totalTiles * fogCategories.length - hidden;
    },

    togglePlayerWindow: async () => {
      try {
        const open = await invoke<boolean>("toggle_player_window");
        set({
          playerWindowOpen: open,
          status: open
            ? "Окно игрока открыто — перетащите его на второй монитор"
            : "Окно игрока закрыто",
        });
        if (open) emitPlayerFeed(true);
      } catch (e) {
        set({
          status: e instanceof Error ? `Окно игрока: ${e.message}` : "Не удалось переключить окно игрока",
        });
      }
    },

    setMarkerPlayerVisibleById: (mapId, entityId, visible) => {
      const { project } = get();
      const marker = project.maps[mapId]?.entities.find((e) => e.id === entityId);
      if (!marker) return;
      apply(
        setMarkerPlayerVisible(project, mapId, entityId, visible),
        {
          operationType: "entity.playerVisible",
          description: `Маркер «${marker.label}» ${visible ? "показывается" : "скрыт"} игрокам`,
          mapId,
          entityId,
        },
        visible ? `Маркер «${marker.label}» виден игрокам` : `Маркер «${marker.label}» скрыт от игроков`,
      );
    },

    refreshProfiles: async () => {
      try {
        const list = await listProfiles();
        set({ profilesList: list, profilesLoaded: true });
      } catch (e) {
        set({
          profilesLoaded: true,
          status: e instanceof Error ? `Не удалось прочитать библиотеку профилей: ${e.message}` : "Ошибка библиотеки профилей",
        });
      }
    },

    createProfile: async (name) => {
      try {
        const profile = createEmptyProfile(name);
        await writeProfile(profile.id, JSON.stringify(profile, null, 2));
        await get().refreshProfiles();
        set({ status: `Профиль «${profile.name}» создан — пустой, наполните его в редакторе` });
        return profile.id;
      } catch (e) {
        set({ status: e instanceof Error ? `Не удалось создать профиль: ${e.message}` : "Не удалось создать профиль" });
        return null;
      }
    },

    duplicateProfileById: async (id) => {
      try {
        const raw = await readProfile(id);
        const parsed: ProfileValidationResult = validateSettingProfile(JSON.parse(raw));
        const copy = {
          ...parsed.profile,
          id: crypto.randomUUID(),
          name: `${parsed.profile.name} (копия)`,
          updatedAt: Date.now(),
        };
        await writeProfile(copy.id, JSON.stringify(copy, null, 2));
        await get().refreshProfiles();
        set({ status: `Профиль продублирован: «${copy.name}»` });
      } catch (e) {
        if (e instanceof UserCancelledProfile) return;
        set({ status: e instanceof Error ? `Не удалось продублировать профиль: ${e.message}` : "Ошибка дублирования" });
      }
    },

    deleteProfileById: async (id) => {
      try {
        await deleteProfile(id);
        await get().refreshProfiles();
        set({ status: "Профиль удалён из библиотеки. Если он был применён к проекту, проект продолжит работать на снапшоте" });
      } catch (e) {
        set({ status: e instanceof Error ? `Не удалось удалить профиль: ${e.message}` : "Ошибка удаления профиля" });
      }
    },

    importProfile: async () => {
      try {
        const raw = await importProfileFromFile();
        const parsed = validateSettingProfile(JSON.parse(raw));
        const { profile, warnings } = parsed;
        // Конфликт id решается новым id — существующие профили не затираются.
        const existing = get().profilesList.some((p) => p.id === profile.id);
        const finalProfile = existing ? { ...profile, id: crypto.randomUUID() } : profile;
        await writeProfile(finalProfile.id, JSON.stringify(finalProfile, null, 2));
        await get().refreshProfiles();
        set({
          status:
            `Профиль «${finalProfile.name}» импортирован${existing ? " (назначен новый id из-за конфликта)" : ""}` +
            (warnings.length > 0 ? `. Предупреждения: ${warnings.join("; ")}` : ""),
        });
      } catch (e) {
        if (e instanceof UserCancelledProfile) return;
        set({ status: e instanceof Error ? `Импорт профиля не удался: ${e.message}` : "Импорт профиля не удался" });
      }
    },

    exportProfile: async (id) => {
      try {
        const raw = await readProfile(id);
        const meta = get().profilesList.find((p) => p.id === id);
        await exportProfileToFile(id, meta?.name ?? id, raw);
        set({ status: "Профиль экспортирован" });
      } catch (e) {
        if (e instanceof UserCancelledProfile) return;
        set({ status: e instanceof Error ? `Экспорт профиля не удался: ${e.message}` : "Экспорт профиля не удался" });
      }
    },

    saveProfile: async (profile) => {
      try {
        const next = { ...profile, updatedAt: Date.now() };
        await writeProfile(next.id, JSON.stringify(next, null, 2));
        await get().refreshProfiles();
        set({ status: `Профиль «${next.name}» сохранён в библиотеке. Проект не изменён — примените профиль отдельно` });
      } catch (e) {
        set({ status: e instanceof Error ? `Не удалось сохранить профиль: ${e.message}` : "Ошибка сохранения профиля" });
        throw e;
      }
    },

    applyProfileById: (id) => {
      void (async () => {
        try {
          const raw = await readProfile(id);
          const { profile, warnings } = validateSettingProfile(JSON.parse(raw));
          const { project } = get();
          const result = applyProfileToProjectCore(project, profile);
          withBranchGuard(() => {
            applyNow(
              result.project,
              {
                operationType: "profile.applied",
                description: `Применён профиль «${profile.name}»: добавлено ${result.added} типов, обновлено ${result.updated}`,
              },
              `Профиль «${profile.name}» применён: добавлено типов ${result.added}, обновлено ${result.updated}, без изменений ${result.unchanged}` +
                (warnings.length > 0 ? `. Предупреждения профиля: ${warnings.join("; ")}` : ""),
            );
          });
        } catch (e) {
          set({ status: e instanceof Error ? e.message : "Не удалось применить профиль" });
        }
      })();
    },

    detachActiveProfile: (keepSnapshot) => {
      const { project } = get();
      if (!project.activeProfileId) return;
      apply(
        detachProfileCore(project, keepSnapshot),
        {
          operationType: "profile.applied",
          description: "Профиль отключён от проекта",
        },
        keepSnapshot
          ? "Профиль отключён. Типы и примитивы сохранены; снапшот оставлен для воспроизводимости"
          : "Профиль отключён, снапшот удалён. Типы и примитивы сохранены",
      );
    },

    openMap: (id) => {
      const { project } = get();
      if (!project.maps[id]) return;
      set({
        activeMapId: id,
        selectedEntityId: null,
        selectedPrimitiveIds: [],
        labelDraft: null,
        // Предпросмотр принадлежит конкретной карте — не тащим его на другую.
        generationPreview: null,
        generationBoundsRect: null,
        // Измерения и незавершённая конвертация принадлежат карте — сбрасываем.
        rulerPoints: [],
        battleRegionRect: null,
        battleRegionPreview: null,
        battleGen: { ...get().battleGen, center: null, rectPick: false },
        selectedTokenId: null,
        tokenPlacement: null,
        status: `Открыта карта «${project.maps[id].name}»`,
      });
    },

    openParent: () => {
      const { project, activeMapId } = get();
      const parent = project.maps[activeMapId]?.parentId;
      if (parent) get().openMap(parent);
    },

    newProject: () => {
      const project = createProject();
      const history = record(
        createHistory(project),
        makeEntry(
          { operationType: "project.created", description: `Проект «${project.title}» создан` },
          project,
        ),
      );
      set({
        project,
        projectPath: null,
        projectDirty: false,
        activeMapId: project.rootMapId,
        selectedEntityId: null,
        selectedPrimitiveIds: [],
        drawingDraft: null,
        labelDraft: null,
        selectedTypeId: null,
        generationPreview: null,
        generationBoundsRect: null,
        tool: "select",
        history,
        branchConfirm: null,
        status: "Создан новый проект",
      });
    },

    addLocationAt: (x, y) => {
      const { project, activeMapId } = get();
      const result = addLocation(project, activeMapId, x, y);
      if (result.project === project) return;
      withBranchGuard(() => {
        applyNow(
          result.project,
          {
            operationType: "marker.created",
            description: `Создана локация «${NEW_LOCATION_NAME}»`,
            mapId: activeMapId,
            entityId: result.entityId,
          },
          "Локация создана. Двойной клик по маркеру — вход внутрь",
        );
        set({ selectedEntityId: result.entityId, selectedPrimitiveIds: [], tool: "select" });
      });
    },

    addPointPrimitiveAt: (x, y) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      if (!map) return;
      const type = activeTypeForShape("point");
      if (!type) {
        set({ status: "Нет типа легенды формы «точка» — создайте его в панели легенды" });
        return;
      }
      const primitive = createPointPrimitive(map, type.id, x, y);
      withBranchGuard(() => {
        applyNow(
          addPrimitive(project, activeMapId, primitive),
          {
            operationType: "primitive.created",
            description: `Создана точка «${primitive.name}»`,
            mapId: activeMapId,
            entityId: primitive.id,
          },
          `Создана точка «${primitive.name}»`,
        );
        set({ selectedPrimitiveIds: [primitive.id], selectedEntityId: null });
      });
    },

    startLabelDraft: (x, y) => set({ labelDraft: { x, y } }),

    cancelLabelDraft: () => set({ labelDraft: null }),

    confirmLabelDraft: (text) => {
      const { project, activeMapId, labelDraft } = get();
      if (!labelDraft) return;
      const trimmed = text.trim();
      set({ labelDraft: null });
      if (!trimmed) {
        set({ status: "Пустая подпись не создана" });
        return;
      }
      const map = project.maps[activeMapId];
      if (!map) return;
      const type = activeTypeForShape("label");
      if (!type) {
        set({ status: "Нет типа легенды формы «подпись» — создайте его в панели легенды" });
        return;
      }
      const primitive = createLabelPrimitive(map, type.id, labelDraft.x, labelDraft.y, trimmed);
      withBranchGuard(() => {
        applyNow(
          addPrimitive(project, activeMapId, primitive),
          {
            operationType: "primitive.created",
            description: `Создана подпись «${trimmed}»`,
            mapId: activeMapId,
            entityId: primitive.id,
          },
          `Создана подпись «${trimmed}»`,
        );
        set({ selectedPrimitiveIds: [primitive.id], selectedEntityId: null });
      });
    },

    drawingAddPoint: (x, y) => {
      const { drawingDraft, tool } = get();
      if (!drawingDraft) {
        const kind = tool === "area" ? "area" : "line";
        set({ drawingDraft: { kind, points: [{ x, y }] } });
      } else {
        set({ drawingDraft: { ...drawingDraft, points: [...drawingDraft.points, { x, y }] } });
      }
    },

    startPenStroke: (x, y) => {
      set({ drawingDraft: { kind: "pen", points: [{ x, y }] } });
    },

    penAddPoint: (x, y) => {
      const { drawingDraft } = get();
      if (!drawingDraft || drawingDraft.kind !== "pen") return;
      const last = drawingDraft.points[drawingDraft.points.length - 1];
      if (last && Math.hypot(x - last.x, y - last.y) < 1) return;
      set({ drawingDraft: { ...drawingDraft, points: [...drawingDraft.points, { x, y }] } });
    },

    finishDrawing: () => {
      const { project, activeMapId, drawingDraft } = get();
      if (!drawingDraft) return;
      const kind = drawingDraft.kind;
      const points = drawingDraft.points;
      const min = kind === "area" ? 3 : 2;
      if (points.length < min) {
        set({
          drawingDraft: null,
          status:
            kind === "area"
              ? "Черновик области отброшен: меньше 3 вершин"
              : "Черновик линии отброшен: меньше 2 точек",
        });
        return;
      }
      const map = project.maps[activeMapId];
      if (!map) return;
      // Перо рисует линию — тип берём формы line.
      const shape = kind === "area" ? "area" : "line";
      const type = activeTypeForShape(shape);
      if (!type) {
        set({
          drawingDraft: null,
          status: `Нет типа легенды формы «${shape}» — создайте его в панели легенды`,
        });
        return;
      }
      const primitive: Primitive =
        kind === "area"
          ? createAreaPrimitive(map, type.id, points)
          : createLinePrimitive(map, type.id, points);
      const name = primitive.name;
      const noun =
        kind === "pen" ? "Свободная линия" : PRIMITIVE_KIND_NOUN[kind][0].toUpperCase() + PRIMITIVE_KIND_NOUN[kind].slice(1);
      withBranchGuard(() => {
        applyNow(
          addPrimitive(project, activeMapId, primitive),
          {
            operationType: "primitive.created",
            description: `${noun} «${name}» создана`,
            mapId: activeMapId,
            entityId: primitive.id,
          },
          `${noun} «${name}» создана. Esc — выйти из инструмента`,
        );
        set({ selectedPrimitiveIds: [primitive.id], selectedEntityId: null, drawingDraft: null });
      });
    },

    cancelDrawing: () => {
      if (!get().drawingDraft) return;
      set({ drawingDraft: null, status: "Черновик отменён" });
    },

    movePrimitiveVertexBy: (primitiveId, vertexIndex, x, y) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      const primitive = findPrimitive(project, activeMapId, primitiveId);
      if (!primitive || primitive.locked) return;
      // Снап к сетке: вершина прилипает к ближайшему узлу/центру ячейки.
      const grid = map?.grid;
      const target = grid?.enabled && grid.snap ? snapPointToGrid(grid, { x, y }) : { x, y };
      const noun = PRIMITIVE_KIND_NOUN[primitive.kind];
      try {
        apply(
          movePrimitiveVertex(project, activeMapId, primitiveId, vertexIndex, target.x, target.y),
          {
            operationType: "primitive.updated",
            description: `${noun[0].toUpperCase() + noun.slice(1)} «${displayNameOf(primitive)}»: вершина ${vertexIndex + 1} перемещена`,
            mapId: activeMapId,
            entityId: primitiveId,
          },
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось переместить вершину" });
      }
    },

    insertVertexInto: (primitiveId, segmentIndex, point) => {
      const { project, activeMapId } = get();
      const primitive = findPrimitive(project, activeMapId, primitiveId);
      if (!primitive || primitive.locked) return;
      const noun = PRIMITIVE_KIND_NOUN[primitive.kind];
      try {
        apply(
          insertPrimitiveVertex(project, activeMapId, primitiveId, segmentIndex, point),
          {
            operationType: "primitive.updated",
            description: `${noun[0].toUpperCase() + noun.slice(1)} «${displayNameOf(primitive)}»: добавлена вершина`,
            mapId: activeMapId,
            entityId: primitiveId,
          },
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось добавить вершину" });
      }
    },

    movePrimitiveBy: (primitiveId, dx, dy) => {
      if (dx === 0 && dy === 0) return;
      const { project, activeMapId, selectedPrimitiveIds } = get();
      const map = project.maps[activeMapId];
      const primitive = findPrimitive(project, activeMapId, primitiveId);
      if (!primitive || !map) return;
      // Если примитив входит в мультивыделение — двигаем всю группу.
      if (selectedPrimitiveIds.includes(primitiveId) && selectedPrimitiveIds.length > 1) {
        get().moveSelectedPrimitives(dx, dy);
        return;
      }
      const grid = map.grid;
      const delta = grid?.enabled && grid.snap ? snapDeltaToGrid(grid, dx, dy) : { x: dx, y: dy };
      if (delta.x === 0 && delta.y === 0) return;
      apply(
        movePrimitive(project, activeMapId, primitiveId, delta.x, delta.y),
        {
          operationType: "primitive.moved",
          description: `${PRIMITIVE_KIND_NOUN[primitive.kind]} «${displayNameOf(primitive)}» перемещена`,
          mapId: activeMapId,
          entityId: primitiveId,
        },
      );
    },

    moveSelectedPrimitives: (dx, dy) => {
      if (dx === 0 && dy === 0) return;
      const { project, activeMapId, selectedPrimitiveIds } = get();
      const map = project.maps[activeMapId];
      if (!map || selectedPrimitiveIds.length === 0) return;
      const movable = selectedPrimitiveIds.filter((id) => {
        const p = map.primitives.find((x) => x.id === id);
        return !!p && !p.locked;
      });
      if (movable.length === 0) return;
      const first = map.primitives.find((x) => x.id === movable[0]);
      const grid = map.grid;
      const delta = grid?.enabled && grid.snap ? snapDeltaToGrid(grid, dx, dy) : { x: dx, y: dy };
      if (delta.x === 0 && delta.y === 0) return;
      apply(
        movePrimitives(project, activeMapId, movable, delta.x, delta.y),
        {
          operationType: "primitive.moved",
          description:
            movable.length === 1 && first
              ? `${PRIMITIVE_KIND_NOUN[first.kind]} «${displayNameOf(first)}» перемещена`
              : `Перемещено примитивов: ${movable.length}`,
          mapId: activeMapId,
          entityId: movable[0],
        },
      );
    },

    rotatePrimitiveBy: (primitiveId, angleRad) => {
      const { project, activeMapId } = get();
      const primitive = findPrimitive(project, activeMapId, primitiveId);
      if (!primitive) return;
      const deg = Math.round((angleRad * 180) / Math.PI);
      if (deg === 0) return;
      const noun = PRIMITIVE_KIND_NOUN[primitive.kind];
      try {
        apply(
          rotatePrimitive(project, activeMapId, primitiveId, angleRad),
          {
            operationType: "primitive.updated",
            description: `${noun[0].toUpperCase() + noun.slice(1)} «${displayNameOf(primitive)}» повёрнута на ${deg}°`,
            mapId: activeMapId,
            entityId: primitiveId,
            coalesceKey: `rotate:${primitiveId}`,
          },
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось повернуть примитив" });
      }
    },

    adjustLabelFontSize: (primitiveId, delta) => {
      const { project, activeMapId } = get();
      const primitive = findPrimitive(project, activeMapId, primitiveId);
      if (!primitive || primitive.kind !== "label") return;
      const next = Math.max(8, Math.min(72, primitive.fontSize + delta));
      if (next === primitive.fontSize) return;
      apply(
        updatePrimitive(project, activeMapId, primitiveId, { fontSize: next }),
        {
          operationType: "primitive.updated",
          description: `Подпись «${displayNameOf(primitive)}»: размер шрифта ${next}px`,
          mapId: activeMapId,
          entityId: primitiveId,
          coalesceKey: `label-fontsize:${primitiveId}`,
        },
      );
    },

    updatePrimitiveProps: (mapId, primitiveId, patch) => {
      const { project } = get();
      const current = findPrimitive(project, mapId, primitiveId);
      if (!current) return;
      const changed = (Object.keys(patch) as (keyof PrimitivePatch)[]).some(
        (key) => patch[key] !== (current as unknown as Record<string, unknown>)[key],
      );
      if (!changed) return;
      let description: string;
      if (patch.typeId !== undefined) {
        const typeName = legendTypeById(project, patch.typeId)?.name ?? "—";
        description = `Примитив «${current.name}»: тип изменён на «${typeName}»`;
      } else if (patch.name !== undefined) {
        description = `Примитив «${current.name}» переименован в «${patch.name.trim() || current.name}»`;
      } else if (patch.visible !== undefined) {
        description = `Примитив «${current.name}» ${patch.visible ? "показан" : "скрыт"}`;
      } else if (patch.locked !== undefined) {
        description = `Примитив «${current.name}» ${patch.locked ? "заблокирован" : "разблокирован"}`;
      } else if (patch.playerVisible !== undefined) {
        description = `Примитив «${current.name}» ${patch.playerVisible ? "показывается" : "скрыт"} игрокам`;
      } else if (patch.text !== undefined) {
        description = `Подпись «${displayNameOf(current)}»: текст изменён`;
      } else {
        description = `Примитив «${current.name}» обновлён`;
      }
      try {
        apply(
          updatePrimitive(project, mapId, primitiveId, patch),
          {
            operationType: "primitive.updated",
            description,
            mapId,
            entityId: primitiveId,
          },
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось обновить примитив" });
      }
    },

    deletePrimitiveById: (mapId, primitiveId) => {
      const { project } = get();
      const primitive = findPrimitive(project, mapId, primitiveId);
      if (!primitive) return;
      if (primitive.locked) {
        set({ status: `«${displayNameOf(primitive)}» заблокирован: разблокируйте перед удалением` });
        return;
      }
      const name = displayNameOf(primitive);
      withBranchGuard(() => {
        applyNow(
          deletePrimitive(project, mapId, primitiveId),
          {
            operationType: "primitive.deleted",
            description: `Удалена ${PRIMITIVE_KIND_NOUN[primitive.kind]} «${name}»`,
            mapId,
            entityId: primitiveId,
            restoreInfo: { kind: "primitive", mapId, primitive: { ...primitive } },
          },
          `«${name}» удалена. Восстановить: Ctrl+Z или кнопка в панели «История»`,
        );
        set({ selectedPrimitiveIds: [] });
      });
    },

    deleteSelectedPrimitives: () => {
      const { project, activeMapId, selectedPrimitiveIds } = get();
      const map = project.maps[activeMapId];
      if (!map || selectedPrimitiveIds.length === 0) return;
      const deletable: EntityId[] = [];
      let lockedCount = 0;
      for (const id of selectedPrimitiveIds) {
        const p = map.primitives.find((x) => x.id === id);
        if (!p) continue;
        if (p.locked) lockedCount += 1;
        else deletable.push(id);
      }
      if (deletable.length === 0) {
        set({
          status:
            lockedCount > 0
              ? "Выбранные примитивы заблокированы: разблокируйте перед удалением"
              : "Нечего удалять",
        });
        return;
      }
      const first = map.primitives.find((x) => x.id === deletable[0]);
      withBranchGuard(() => {
        applyNow(
          deletePrimitives(project, activeMapId, deletable),
          {
            operationType: "primitive.deleted",
            description:
              deletable.length === 1 && first
                ? `Удалена ${PRIMITIVE_KIND_NOUN[first.kind]} «${displayNameOf(first)}»`
                : `Удалено примитивов: ${deletable.length}`,
            mapId: activeMapId,
            entityId: deletable[0],
            restoreInfo:
              deletable.length === 1 && first
                ? { kind: "primitive", mapId: activeMapId, primitive: { ...first } }
                : undefined,
          },
          `Удалено примитивов: ${deletable.length}${
            lockedCount > 0 ? ` (заблокированные пропущены: ${lockedCount})` : ""
          }. Восстановить: Ctrl+Z или панель «История»`,
        );
        set({ selectedPrimitiveIds: [] });
      });
    },

    restorePrimitiveFromHistory: (entryId) => {
      const { project, activeMapId, history } = get();
      const entry = history.entries.find((e) => e.id === entryId);
      const info = entry?.restoreInfo;
      if (!info || info.kind !== "primitive") {
        set({ status: "Запись не позволяет восстановить примитив" });
        return;
      }
      try {
        const result = restorePrimitiveToMap(project, info.mapId, info.primitive);
        const mapId = info.mapId;
        const primitiveId = info.primitive.id;
        const name = displayNameOf(info.primitive);
        withBranchGuard(() => {
          applyNow(
            result,
            {
              operationType: "primitive.restored",
              description: `Восстановлена ${PRIMITIVE_KIND_NOUN[info.primitive.kind]} «${name}»`,
              mapId,
              entityId: primitiveId,
            },
            `Примитив «${name}» восстановлен`,
          );
          if (mapId === activeMapId) set({ selectedPrimitiveIds: [primitiveId] });
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось восстановить примитив" });
      }
    },

    addLegendTypeFor: (shape) => {
      const { project } = get();
      const name = `Тип ${project.legend.length + 1}`;
      const result = addLegendType(project, { name, shape });
      withBranchGuard(() => {
        applyNow(
          result.project,
          {
            operationType: "legend.created",
            description: `Создан тип легенды «${name}»`,
          },
          `Создан тип легенды «${name}» — задайте имя, категорию, цвет и стиль в панели легенды`,
        );
        set({ selectedTypeId: result.typeId });
      });
    },

    updateLegendTypeProps: (typeId, patch) => {
      const { project } = get();
      const current = legendTypeById(project, typeId);
      if (!current) return;
      const changed = (Object.keys(patch) as (keyof LegendTypePatch)[]).some(
        (key) => patch[key] !== (current as unknown as Record<string, unknown>)[key],
      );
      if (!changed) return;
      try {
        apply(
          updateLegendType(project, typeId, patch),
          {
            operationType: "legend.updated",
            description: `Тип легенды «${current.name}» изменён`,
            coalesceKey: `legend:${typeId}`,
          },
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось изменить тип легенды" });
      }
    },

    deleteLegendTypeById: (typeId) => {
      const { project } = get();
      const current = legendTypeById(project, typeId);
      if (!current) return;
      try {
        apply(
          deleteLegendType(project, typeId),
          {
            operationType: "legend.deleted",
            description: `Тип легенды «${current.name}» удалён`,
          },
          `Тип легенды «${current.name}» удалён`,
        );
        if (get().selectedTypeId === typeId) set({ selectedTypeId: null });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось удалить тип легенды" });
      }
    },

    selectLegendType: (typeId) => set({ selectedTypeId: typeId }),

    moveMarker: (entityId, x, y) => {
      const { project, activeMapId } = get();
      const map = project.maps[activeMapId];
      const entity = map?.entities.find((e) => e.id === entityId);
      if (!entity || !map) return;
      // Снап к сетке: маркер прилипает к ближайшему узлу/центру ячейки.
      const grid = map.grid;
      const target = grid?.enabled && grid.snap ? snapPointToGrid(grid, { x, y }) : { x, y };
      apply(
        moveMarker(project, activeMapId, entityId, target.x, target.y),
        {
          operationType: "marker.moved",
          description: `Маркер «${entity.label}» перемещён`,
          mapId: activeMapId,
          entityId,
        },
      );
    },

    renameMapById: (mapId, name) => {
      const { project } = get();
      const map = project.maps[mapId];
      if (!map) return;
      apply(
        renameMap(project, mapId, name),
        {
          operationType: "map.renamed",
          description: `Карта «${map.name}» переименована в «${name.trim() || map.name}»`,
          mapId,
        },
        "Карта переименована",
      );
    },

    renameSelectedMarker: (label) => {
      const { project, activeMapId, selectedEntityId } = get();
      if (!selectedEntityId) return;
      const map = project.maps[activeMapId];
      const entity = map?.entities.find((e) => e.id === selectedEntityId);
      if (!entity) return;
      apply(
        renameMarker(project, activeMapId, selectedEntityId, label),
        {
          operationType: "marker.renamed",
          description: `Маркер «${entity.label}» переименован в «${label.trim() || entity.label}»`,
          mapId: activeMapId,
          entityId: selectedEntityId,
        },
      );
    },

    deleteSelectedMarker: () => {
      const { activeMapId, selectedEntityId } = get();
      if (!selectedEntityId) return;
      deleteMarkerWithHistory(activeMapId, selectedEntityId);
    },

    deleteMarkerAt: (mapId, entityId) => {
      deleteMarkerWithHistory(mapId, entityId);
    },

    deleteArchivedMarkerById: (archivedEntityId) => {
      const { project } = get();
      const entry = project.markerArchive.find((a) => a.entity.id === archivedEntityId);
      if (!entry) return;
      try {
        apply(
          deleteArchivedMarker(project, archivedEntityId),
          {
            operationType: "archive.entryDeleted",
            description: `Запись архива «${entry.entity.label}» удалена`,
            entityId: archivedEntityId,
          },
          `Запись «${entry.entity.label}» удалена из архива`,
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось удалить запись архива" });
      }
    },

    clearArchive: () => {
      const { project } = get();
      const count = project.markerArchive.length;
      if (count === 0) {
        set({ status: "Архив уже пуст" });
        return;
      }
      apply(
        clearMarkerArchive(project),
        {
          operationType: "archive.cleared",
          description: `Архив удалённых маркеров очищен (${count})`,
        },
        `Архив очищен: удалено записей — ${count}`,
      );
    },

    restoreArchivedMarker: (archivedEntityId) => {
      const { project, activeMapId } = get();
      try {
        const archived = project.markerArchive.find((a) => a.entity.id === archivedEntityId);
        const result = restoreMarker(project, archivedEntityId);
        const label = archived?.entity.label ?? "";
        const mapId = result.mapId;
        const entityId = result.entityId;
        withBranchGuard(() => {
          applyNow(
            result.project,
            {
              operationType: "marker.restored",
              description: `Маркер «${label}» восстановлен`,
              mapId,
              entityId,
            },
            "Маркер восстановлен на прежнем месте",
          );
          if (mapId === activeMapId) set({ selectedEntityId: entityId });
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось восстановить маркер" });
      }
    },

    restoreMarkerFromHistory: (entryId) => {
      const { project, activeMapId, history } = get();
      const entry = history.entries.find((e) => e.id === entryId);
      const info = entry?.restoreInfo;
      if (!info || info.kind !== "marker") {
        set({ status: "Запись не позволяет восстановить маркер" });
        return;
      }
      try {
        const result = restoreMarkerFromRecord(project, info.sourceMapId, info.entity);
        const mapId = info.sourceMapId;
        const entityId = info.entity.id;
        const label = info.entity.label;
        withBranchGuard(() => {
          applyNow(
            result.project,
            {
              operationType: "marker.restored",
              description: `Маркер «${label}» восстановлен`,
              mapId,
              entityId,
            },
            `Маркер «${label}» восстановлен из истории`,
          );
          if (mapId === activeMapId) set({ selectedEntityId: entityId });
        });
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось восстановить маркер" });
      }
    },

    deleteMapById: (mapId) => {
      const { project } = get();
      const map = project.maps[mapId];
      if (!map) return;
      try {
        apply(
          deleteMap(project, mapId),
          { operationType: "map.deleted", description: `Карта «${map.name}» удалена`, mapId },
          "Карта удалена",
        );
      } catch (e) {
        set({ status: e instanceof Error ? e.message : "Не удалось удалить карту" });
      }
    },

    setScale: (mapId, scale) => {
      const { project } = get();
      const map = project.maps[mapId];
      if (!map) return;
      apply(
        setMapScale(project, mapId, scale),
        {
          operationType: "map.scale",
          description: `Масштаб карты «${map.name}» обновлён`,
          mapId,
        },
        "Масштаб обновлён",
      );
    },

    setPhysicalSize: (mapId, physicalSize) => {
      const { project } = get();
      const map = project.maps[mapId];
      if (!map) return;
      apply(
        setMapPhysicalSize(project, mapId, physicalSize),
        {
          operationType: "map.physicalSize",
          description: `Размер карты «${map.name}» обновлён`,
          mapId,
        },
        "Размер карты обновлён",
      );
    },

    // Вид — навигация: в журнал не пишем.
    setView: (mapId, view) => {
      const { project } = get();
      const next = setMapView(project, mapId, view);
      // Фикс F19: навигация не должна запускать автосохранение.
      if (next !== project) {
        transientProjectChange = true;
        set({ project: next });
      }
    },

    renameProjectTitle: (title) => {
      const { project } = get();
      const next = renameProject(project, title);
      if (next !== project) {
        set({ project: next, projectDirty: true, status: "Проект переименован" });
      }
    },

    undoChange: () => {
      const { project, history, activeMapId, selectedEntityId, selectedPrimitiveIds, selectedTokenId } = get();
      const step = undo(history);
      if (!step) {
        set({ status: "Отменять нечего" });
        return;
      }
      if (step.project === project) return;
      set({
        project: step.project,
        history: step.history,
        rightTab: "history",
        rightCollapsed: false,
        ...sanitize(step.project, activeMapId, selectedEntityId, selectedPrimitiveIds, selectedTokenId),
        status: `Отменено. Текущая запись: ${positionDescription(step.history)}`,
      });
    },

    redoChange: () => {
      const { project, history, activeMapId, selectedEntityId, selectedPrimitiveIds, selectedTokenId } = get();
      const step = redo(history);
      if (!step) {
        set({ status: "Повторять нечего" });
        return;
      }
      if (step.project === project) return;
      set({
        project: step.project,
        history: step.history,
        rightTab: "history",
        rightCollapsed: false,
        ...sanitize(step.project, activeMapId, selectedEntityId, selectedPrimitiveIds, selectedTokenId),
        status: `Повторено. Текущая запись: ${positionDescription(step.history)}`,
      });
    },

    jumpToHistory: (index) => {
      const { project, history, activeMapId, selectedEntityId, selectedPrimitiveIds, selectedTokenId } = get();
      if (index === history.position) return;
      const step = jumpTo(history, index);
      if (step.project === project) {
        set({ history: step.history });
        return;
      }
      set({
        project: step.project,
        history: step.history,
        ...sanitize(step.project, activeMapId, selectedEntityId, selectedPrimitiveIds, selectedTokenId),
        status: `Текущая запись: ${positionDescription(step.history)}`,
      });
    },

    resolveBranchOverwrite: (accept) => {
      const pending = get().pendingMutation;
      set({ branchConfirm: null, pendingMutation: null });
      if (accept && pending) {
        pending();
      } else if (!accept) {
        set({ status: "Действие отменено — отменённая ветвь истории сохранена" });
      }
    },

    saveProjectAs: async () => {
      const { project, history } = get();
      try {
        const path = await storage.saveToFile(project, history);
        set({ projectPath: path, projectDirty: false });
        withBranchGuard(() => {
          recordOnly(
            { operationType: "project.saved", description: `Проект «${project.title}» сохранён` },
            `Сохранено: ${path}`,
          );
        });
      } catch (e) {
        if (e instanceof UserCancelledError) return;
        set({ status: e instanceof Error ? `Ошибка сохранения: ${e.message}` : "Ошибка сохранения" });
      }
    },

    saveProject: async () => {
      const { project, projectPath, history } = get();
      try {
        const path = await storage.saveToFile(project, history, projectPath ?? undefined);
        set({ projectPath: path, projectDirty: false });
        withBranchGuard(() => {
          recordOnly(
            { operationType: "project.saved", description: `Проект «${project.title}» сохранён` },
            `Сохранено: ${path}`,
          );
        });
      } catch (e) {
        if (e instanceof UserCancelledError) return;
        set({ status: e instanceof Error ? `Ошибка сохранения: ${e.message}` : "Ошибка сохранения" });
      }
    },

    openProject: async () => {
      try {
        const { project: loaded, history: loadedHistory, path } = await storage.loadFromFile();
        const project = await ensureProfileSnapshot(loaded);
        const history = loadedHistory ?? (() => {
          const h = createHistory(project);
          return record(
            h,
            makeEntry(
              { operationType: "project.loaded", description: `Проект «${project.title}» загружен` },
              project,
            ),
          );
        })();
        const clean = sanitize(project, project.rootMapId, null, [], null);
        set({
          project,
          projectPath: path,
          projectDirty: false,
          history,
          ...clean,
          selectedEntityId: null,
          selectedPrimitiveIds: [],
          drawingDraft: null,
          labelDraft: null,
          selectedTypeId: null,
          tool: "select",
          branchConfirm: null,
          status: loadedHistory
            ? `Проект загружен: ${path}`
            : `Проект загружен: ${path} (журнал начат заново)`,
        });
      } catch (e) {
        if (e instanceof UserCancelledError) return;
        const message =
          e instanceof ValidationError
            ? e.message
            : e instanceof Error
              ? `Не удалось открыть проект: ${e.message}`
              : "Не удалось открыть проект";
        set({ status: message });
      }
    },
  };
});

/** Инициализация: пробуем поднять автосохранение, иначе — новый проект. */
export async function initApp(): Promise<void> {
  try {
    const saved = await storage.loadAutosave();
    if (saved) {
      const { project: loaded, history: loadedHistory } = saved;
      const project = await ensureProfileSnapshot(loaded);
      const { activeMapId } = useAppStore.getState();
      const history = loadedHistory ?? (() => {
        const h = createHistory(project);
        return record(
          h,
          makeEntry(
            { operationType: "project.loaded", description: "Восстановлено автосохранение" },
            project,
          ),
        );
      })();
      useAppStore.setState({
        project,
        projectDirty: false,
        history,
        activeMapId: project.maps[activeMapId] ? activeMapId : project.rootMapId,
        status: loadedHistory
          ? `Восстановлено автосохранение: «${project.title}»`
          : `Восстановлено автосохранение: «${project.title}» (журнал начат заново)`,
      });
      return;
    }
  } catch {
    // Повреждённое автосохранение не должно мешать запуску.
  }
  useAppStore.getState().newProject();
}

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;

/** Флаг отмены задания прегенерации (итерация 18): проверяется пайплайном. */
let pregenAbortFlag = false;

/**
 * Фикс F19: изменения project, НЕ требующие автосохранения (навигация
 * камерой через setView, тики прогресса пайплайна). Флаг выставляется
 * ПЕРЕД set() и синхронно читается подпиской (zustand зовёт подписчиков
 * синхронно). Иначе каждая панорама/зум сериализовала сотни МБ проекта
 * (pregen.contents, подложка) в JSON — heap рос до гигабайт.
 */
let transientProjectChange = false;

useAppStore.subscribe((state, prev) => {
  if (state.project === prev.project) return;
  if (transientProjectChange) {
    transientProjectChange = false;
    return;
  }
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    const { project, history } = useAppStore.getState();
    storage.saveAutosave(project, history).catch(() => {
      useAppStore.setState({ status: "Ошибка автосохранения" });
    });
  }, 800);
});

/* ---- Окно игрока: троттлированная отправка проекции (итерация 8.5) ---- */

let playerFeedTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Фикс F18: растр подложки для игрока НЕ зависит от камеры — кэшируем по
 * (карта, версия подложки, версия карты). Раньше каждое движение вида при
 * открытом окне игрока запускало полный decode + туман + PNG-encode.
 */
let playerUnderlayCache: { key: string; value: import("../core/projection").PlayerUnderlay | null } | null = null;

function emitPlayerFeed(immediate = false): void {
  const doEmit = () => {
    void (async () => {
      const { project, activeMapId, generationViewport } = useAppStore.getState();
      const map = project.maps[activeMapId];
      if (!map) return;
      // Подложка для игрока (итерация 17.1): только при явно включённом
      // флаге; растр уже затуманен мастером — скрытое не уходит в окно.
      let playerUnderlay: import("../core/projection").PlayerUnderlay | undefined;
      if (map.underlay?.playerVisible === true) {
        const key = playerUnderlayCacheKey(map.id, map.underlay.updatedAt, map.updatedAt);
        if (!playerUnderlayCache || playerUnderlayCache.key !== key) {
          playerUnderlayCache = { key, value: await buildPlayerUnderlay(map) };
        }
        playerUnderlay = playerUnderlayCache.value ?? undefined;
      }
      // Проекция фильтруется ЗДЕСЬ, в основном процессе: в окно игрока
      // не уходит ничего скрытого — ни геометрия, ни имена, ни заметки.
      const payload: PlayerFeedPayload = {
        mapId: map.id,
        mapName: map.name,
        projection: projectForPlayer(map, project.tokenStates, { playerUnderlay }),
        legend: project.legend,
        camera: generationViewport
          ? {
              centerX: generationViewport.centerX,
              centerY: generationViewport.centerY,
              zoom: generationViewport.zoom,
            }
          : { centerX: 0, centerY: 0, zoom: 1 },
      };
    // Доставку выполняет основной процесс Tauri (emit_all из Rust) —
    // надёжнее, чем emit из JS одного окна в другое.
    void invoke("player_feed_send", { payload })
      .then(() => {
        if (immediate) {
          const count =
            payload.projection.primitives.length +
            payload.projection.markers.length +
            payload.projection.tokens.length;
          useAppStore.setState({
            status: `Окну игрока отправлен снимок: карта «${payload.mapName}», объектов: ${count}`,
          });
        }
      })
      .catch((e) => {
        useAppStore.setState({
          status: e instanceof Error ? e.message : "Не удалось отправить снимок окну игрока",
        });
      });
    })();
  };
  if (immediate) {
    doEmit();
    return;
  }
  if (playerFeedTimer) clearTimeout(playerFeedTimer);
  playerFeedTimer = setTimeout(doEmit, 200);
}

useAppStore.subscribe((state, prev) => {
  if (!state.playerWindowOpen) return;
  if (
    state.project === prev.project &&
    state.activeMapId === prev.activeMapId &&
    state.generationViewport === prev.generationViewport
  ) {
    return;
  }
  emitPlayerFeed();
});

/**
 * Рукопожатие с окном игрока: оно открывается асинхронно и может пропустить
 * моментальную отправку из togglePlayerWindow. Когда игрок зарегистрировал
 * слушателя, он шлёт player:ready — мастер отвечает актуальным снимком.
 * Слушатель живёт только в окне мастера.
 */
if (new URLSearchParams(window.location.search).get("player") !== "1" && window.location.hash !== "#player") {
  void listen(PLAYER_READY_EVENT, () => emitPlayerFeed(true));
  // Крестик окна игрока скрывает его на стороне Rust — синхронизируем
  // состояние кнопки, чтобы рассылка не шла в скрытое окно.
  void listen("player:hidden", () => {
    useAppStore.setState({ playerWindowOpen: false, status: "Окно игрока скрыто" });
  });
}

export function useSelectedMarker(): LocationLinkEntity | null {
  return useAppStore((s) => {
    if (!s.selectedEntityId) return null;
    const map = s.project.maps[s.activeMapId];
    if (!map) return null;
    const entity = map.entities.find((e) => e.id === s.selectedEntityId);
    return entity && entity.kind === "location-link" ? entity : null;
  });
}

export function useSelectedPrimitive(): Primitive | null {
  return useAppStore((s) => {
    if (s.selectedPrimitiveIds.length !== 1) return null;
    const map = s.project.maps[s.activeMapId];
    if (!map) return null;
    return map.primitives.find((p) => p.id === s.selectedPrimitiveIds[0]) ?? null;
  });
}

const EMPTY_PRIMITIVES: Primitive[] = [];

export function useSelectedPrimitives(): Primitive[] {
  return useAppStore(
    useShallow((s) => {
      const map = s.project.maps[s.activeMapId];
      if (!map || s.selectedPrimitiveIds.length === 0) return EMPTY_PRIMITIVES;
      return s.selectedPrimitiveIds
        .map((id) => map.primitives.find((p) => p.id === id))
        .filter((p): p is Primitive => !!p);
    }),
  );
}
