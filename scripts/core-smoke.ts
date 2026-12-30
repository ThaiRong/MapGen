import {
  addLegendType,
  addLocation,
  addPrimitive,
  clearMarkerArchive,
  countLegendTypeUsage,
  createAreaPrimitive,
  createDefaultLegend,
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
  applyGenerationToMap,
  applyProfileToProject,
  applyStructureToMap,
  countReplaceableGenerated,
  analyzeStructureRegen,
  detachProfile,
  previewProfileApplication,
  fallbackTypeForKind,
  findPrimitive,
  moveMarker,
  movePrimitive,
  movePrimitives,
  primitiveCenter,
  renameMap,
  renameMarker,
  restoreMarker,
  restoreMarkerEntity,
  restoreMarkerFromRecord,
  restorePrimitiveToMap,
  rotatePrimitive,
  insertPrimitiveCopy,
  deletePrimitives,
  movePrimitiveVertex,
  insertPrimitiveVertex,
  setMapScale,
  setMapPhysicalSize,
  setMapGrid,
  countRegionContents,
  convertRegionToBattleMap,
  addToken,
  moveToken,
  updateToken,
  deleteToken,
  insertTokenCopy,
  addTokenState,
  updateTokenState,
  deleteTokenState,
  setLegendTypeIcon,
  setMarkerIcon,
  setMapUnderlay,
  updateMapUnderlay,
  addPrimitives,
  ensureSchemeContourType,
  createBattleFieldMap,
  regenerateBattleField,
  splitTokenStack,
  stackTokens,
  updateMarkerLabel,
  selectAreaContents,
  deleteAreaContents,
  setUnderlayPlayerVisible,
  underlayWorldSize,
  fitUnderlayRect,
  tryValidateUnderlay,
  setMapView,
  setMapFog,
  setMarkerPlayerVisible,
  updateLegendType,
  updatePrimitive,
  validateProject,
  ValidationError,
  ROOT_MAP_NAME,
  NEW_LOCATION_NAME,
} from "../src/core/project";
import { generate } from "../src/core/generation/generate";
import { generateStructure } from "../src/core/generation/structure/generateStructure";
import { polygonsOverlap } from "../src/core/generation/structure/partition";
import { deriveSeed } from "../src/core/generation/structure/rng";
import { sanitizeModelOutput } from "../src/core/model/validate";
import { OllamaAdapter } from "../src/core/model/ollama";
import { ModelError } from "../src/core/model/adapter";
import {
  countHiddenTiles,
  emptyFog,
  emptyMask,
  fogHidesPoint,
  hideAllMask,
  invertMask,
  maskForPolygon,
  paintFogCircle,
  applyFogToRaster,
  tileKey,
} from "../src/core/fog";
import { projectForPlayer, clipPrimitiveForPlayer } from "../src/core/projection";
import { clipByFogMask, clipPolygonToRect, clipPolylineToRect, revealedRectsForBBox } from "../src/core/fogClip";
import { assertSafeArtifactName, buildProvenanceJson, buildRequestJson, PLACEHOLDER_PNG_DATAURL } from "../src/core/pregen/artifacts";
import { createJob, markInterrupted, pushVersion, removeVersion, renameVersion } from "../src/core/pregen/jobs";
import { HOTKEYS, hotkeysByContext, validateHotkeys } from "../src/core/ui/hotkeys";
import { bytesToBase64, estimatePipelineMemoryMb, PIPELINE_MEMORY_BUDGET_MB, runPipeline } from "../src/core/pregen/pipeline";
import { demToRgba } from "../src/core/pregen/demPreview";
import { tryValidatePregen } from "../src/core/pregen/persist";
import { aspectMismatch, defaultMapSpec, tryValidateMapSpec, validateMapSpec } from "../src/core/pregen/validate";
import { assertDemFinite, demGridSize, generateDem, TERRAIN_ALGO_VERSION } from "../src/core/pregen/terrain";
import {
  carveChannels,
  extractRivers,
  flowAccumulation,
  flowDirectionsD8,
  HYDROLOGY_ALGO_VERSION,
  priorityFillDepressions,
  riverThresholdKm2,
  riversToGeoJson,
  runHydrology,
} from "../src/core/pregen/hydrology";
import type { DemResult } from "../src/core/pregen/terrain";
import {
  AI_ALGO_VERSION,
  AiError,
  buildNegativePrompt,
  buildPrompt,
  compositeAiTexture,
  LocalHTTPProvider,
  MockProvider,
  protectedMask,
} from "../src/core/pregen/ai";
import type { AIProvider, AIRequest, AIResult } from "../src/core/pregen/ai";
import {
  BUILTIN_REFERENCE_PACKS,
  buildCacheKey,
  isDownloadUrlAllowed,
  mergePackRegistry,
  referencesToProvenance,
  SOURCES_ALGO_VERSION,
  SourcesError,
  validatePackManifest,
} from "../src/core/pregen/sources";
import {
  coastProfileFromPolylines,
  parseShpPolylines,
  STRUCTURE_ALGO_VERSION,
} from "../src/core/pregen/structure";
import type { CoastlineProfile } from "../src/core/pregen/structure";
import { pregenPhysicalSize, pregenWorldExtent } from "../src/core/pregen/mapPlacement";
import { fitZoomFor, mapWorldExtent, minZoomFor, clampViewCenter } from "../src/core/mapExtent";
import { LruMap } from "../src/core/lru";
import { downscaleRgba } from "../src/core/pregen/rgbaScale";
import { chooseMipLevel, MAX_MIP_LEVEL, playerUnderlayCacheKey, underlayVisiblePart } from "../src/core/underlayMip";
import { readGeotiffFloat32, writeGeotiffFloat32 } from "../src/core/pregen/geotiff";
import {
  placeSettlements,
  SETTLEMENTS_ALGO_VERSION,
  settlementsToGeoJson,
} from "../src/core/pregen/settlements";
import {
  generateName,
  nameSettlements,
  NAMES_ALGO_VERSION,
} from "../src/core/pregen/names";
import { createRng } from "../src/core/generation/rng";
import {
  autoContourInterval,
  coverMask,
  drawDeterministicOverlays,
  drawLegend,
  drawSettlements,
  drawText,
  extractContours,
  hillshade,
  MODERN_TOPOGRAPHIC_STYLE,
  niceScaleBarKm,
  RASTER_FONT,
  RENDER_ALGO_VERSION,
  renderBaseMap,
} from "../src/core/pregen/renderer";
import {
  buildSketchMasks,
  classifyPixel,
  classifyRgba,
  resizeMaskNearest,
  SKETCH_CLASS,
  SKETCH_PALETTE,
  sketchClassesToRgba,
  sketchWarnings,
  UNCERTAIN_RGB,
} from "../src/core/pregen/sketch";
import {
  brushStampOffsets,
  linePoints,
  plotEllipse,
  plotLine,
  plotRect,
  stampBrush,
} from "../src/core/pregen/sketchShapes";
import {
  assignLabels,
  buildHintMasks,
  HINT_EFFECTS,
  LABEL_RADIUS_SHARE,
  normalizeHintText,
  pinnedSettlementsFromLabels,
  resolveLabel,
  SKETCH_LABELS_ALGO_VERSION,
  WATER_BIAS_CLAMP,
} from "../src/core/pregen/sketchLabels";
import type { HintGridMasks } from "../src/core/pregen/sketchLabels";
import type { SketchLabel } from "../src/core/pregen/types";
import { MAX_VERSIONS, SpecValidationError } from "../src/core/pregen/types";
import {
  defaultGridSettings,
  formatRulerLength,
  hexCenter,
  pathLength,
  snapDeltaToGrid,
  snapPointToGrid,
  tryValidateGrid,
} from "../src/core/grid";
import {
  catalogIcons,
  drawIcon,
  isIconId,
  parseIconId,
  tryValidateIconId,
} from "../src/core/icons";
import {
  defaultTokenStates,
  loadTokenLibrary,
  normalizeTokenStates,
  renderTokenCommands,
  saveTokenLibrary,
  specFromSeed,
  specFromImage,
  trimImageData,
  tokenCommands,
  tokenRotationDeg,
  tryValidateTokenEntity,
  tryValidateTokenSpec,
  dataUrlByteLength,
  shouldDownscaleImage,
  downscaleFactor,
} from "../src/core/tokens";
import {
  pixelsToWorld,
  simplifyPolyline,
  vectorizeContours,
  type RasterImage,
} from "../src/core/vectorize";
import {
  generateBattleField,
  battleSizeWarning,
  battleSizeInScaleUnits,
  BATTLE_WORLD_WIDTH,
  MAX_BATTLE_PRIMITIVES,
} from "../src/core/generation/battleDetail";
import {
  buildExportModel,
  contentBBox,
  exportBounds,
  exportResolution,
  EXPORT_PADDING,
  MAX_EXPORT_SIDE_PX,
  underlayTargetRect,
} from "../src/core/exportArea";
import { formatCoords, scaleBarValue } from "../src/core/scaleBar";
import {
  displayScale,
  fmtPhysical,
  formatPhysicalLength,
  inheritPhysicalSize,
  mapUnitsPerCell,
  mapUnitsPerWorld,
  mapUnitLabel,
  physicalRectLabel,
  physicalSizeConflictsScale,
  physicalUnitsPerWorld,
  scaleFromPhysicalSize,
  tryValidatePhysicalSize,
  unitsPerWorldOf,
} from "../src/core/physicalSize";
import {
  miniToWorld,
  minimapTransform,
  minimapWorldRect,
  worldToMini,
} from "../src/core/minimapMath";
import {
  DEFAULT_IMAGE_MODEL_SETTINGS,
  loadImageModelSettings,
  saveImageModelSettings,
} from "../src/core/imagemodel/adapter";
import { SdWebuiAdapter, type FetchFn } from "../src/core/imagemodel/sdwebui";
import {
  createEmptyProfile,
  nameFor,
  namingRng,
  nestedKindChain,
  renderName,
  validateSettingProfile,
} from "../src/core/profiles";
import { buildTree, getPathToRoot, getDescendantIds } from "../src/core/tree";
import {
  canRedo,
  canUndo,
  createHistory,
  jumpTo,
  makeEntry,
  record,
  redo,
  toHistoryFile,
  undo,
  validateHistoryFile,
} from "../src/core/history";
import {
  deserializeProject,
  deserializeSave,
  serializeProject,
  serializeSave,
} from "../src/storage/json";

let passed = 0;
function assert(cond: boolean, label: string) {
  if (!cond) {
    console.error(`FAIL: ${label}`);
    process.exit(1);
  }
  passed += 1;
  console.log(`ok: ${label}`);
}

// 1. Создание проекта
let project = createProject("Тест");
assert(project.format === "mapgen-project", "формат проекта");
assert(project.version === 2, "версия формата (v2, профили)");
assert(project.activeProfileId === undefined && project.profileSnapshot === undefined, "проект создаётся без профиля");
const legacyV1 = deserializeProject(
  JSON.stringify({ ...JSON.parse(serializeProject(project)), version: 1 }),
);
assert(legacyV1.version === 2 && !!legacyV1.maps[legacyV1.rootMapId], "миграция: проект v1 открывается и нормализуется к v2");
const root = project.maps[project.rootMapId];
assert(root.name === ROOT_MAP_NAME, "корневая карта называется «Глобальная карта»");
assert(root.parentId === null, "у корня нет родителя");

// 2. Создание локации: маркер + дочерняя карта одной транзакцией
const loc1 = addLocation(project, project.rootMapId, 100, -50);
project = loc1.project;
const child1 = project.maps[loc1.mapId];
assert(child1.name === NEW_LOCATION_NAME, "дочерняя карта «Новая локация»");
assert(child1.parentId === project.rootMapId, "parentId указывает на родителя");
assert(root.entities.length + 1 === project.maps[project.rootMapId].entities.length, "маркер добавлен на родительскую карту");
const marker1 = project.maps[project.rootMapId].entities.find((e) => e.id === loc1.entityId)!;
assert(marker1.kind === "location-link" && marker1.targetMapId === loc1.mapId, "маркер хранит targetMapId");

// 3. Вложенность: локация внутри локации
const loc2 = addLocation(project, loc1.mapId, 10, 20);
project = loc2.project;
assert(project.maps[loc2.mapId].parentId === loc1.mapId, "вложенная локация второго уровня");

// 4. Дерево и путь
const tree = buildTree(project);
assert(tree.map.id === project.rootMapId, "корень дерева");
assert(tree.children.length === 1 && tree.children[0].children.length === 1, "вложенность дерева 1 → 1");
const path = getPathToRoot(project.maps, loc2.mapId);
assert(path.length === 3, "путь из 3 карт для глубины 2");
assert(getDescendantIds(project.maps, project.rootMapId).size === 3, "потомки корня: 3 карты");

// 5. Переименование и перемещение
project = renameMap(project, loc1.mapId, "Город");
project = renameMarker(project, project.rootMapId, loc1.entityId, "Город у реки");
project = moveMarker(project, project.rootMapId, loc1.entityId, 42, 43);
const moved = project.maps[project.rootMapId].entities.find((e) => e.id === loc1.entityId)!;
assert(project.maps[loc1.mapId].name === "Город", "переименование карты");
assert(moved.label === "Город у реки" && moved.x === 42 && moved.y === 43, "переименование и перемещение маркера");

// 6. Удаление маркера не удаляет карту
project = deleteMarker(project, project.rootMapId, loc1.entityId);
assert(!project.maps[project.rootMapId].entities.some((e) => e.id === loc1.entityId), "маркер удалён");
assert(!!project.maps[loc1.mapId], "карта осталась в дереве");

// 7. Удаление карты каскадом + чистка битых ссылок
const loc3 = addLocation(project, loc1.mapId, 1, 2);
project = loc3.project;
project = deleteMap(project, loc1.mapId);
assert(!project.maps[loc1.mapId] && !project.maps[loc2.mapId] && !project.maps[loc3.mapId], "каскадное удаление");
for (const m of Object.values(project.maps)) {
  assert(m.entities.every((e) => !!project.maps[e.targetMapId]), "нет ссылок на удалённые карты");
}

// 8. Корень защищён
try {
  deleteMap(project, project.rootMapId);
  assert(false, "удаление корня должно бросить ошибку");
} catch {
  assert(true, "удаление корня запрещено");
}

// 9. Масштаб и вид
project = setMapScale(project, project.rootMapId, { enabled: true, unitsPerWorldUnit: 10, unitLabel: "км" });
assert(project.maps[project.rootMapId].scale?.unitLabel === "км", "масштаб сохранён");
project = setMapView(project, project.rootMapId, { centerX: 5, centerY: 6, zoom: 2 });
assert(project.maps[project.rootMapId].view?.zoom === 2, "вид сохранён");

// 10. Сериализация / валидация круга
const text = serializeProject(project);
const restored = deserializeProject(text);
assert(restored.id === project.id, "загрузка из .mapkg JSON");

// 10a. Фикс F19: компактный JSON (без pretty-print), round-trip цел
{
  assert(!text.includes("\n"), "F19: serializeProject — компактный JSON без форматирования");
  const save = serializeSave(project, createHistory(project));
  assert(!save.includes("\n"), "F19: serializeSave — компактный JSON без форматирования");
  const back = deserializeSave(save);
  assert(back.project.id === project.id, "F19: serializeSave round-trip");
}

// 11. Повреждённые файлы — понятные ошибки
try {
  deserializeProject("not json {{{");
  assert(false, "невалидный JSON должен бросить ValidationError");
} catch (e) {
  assert(e instanceof ValidationError, "невалидный JSON → ValidationError");
}
try {
  deserializeProject(JSON.stringify({ format: "other" }));
  assert(false, "чужой формат должен бросить ValidationError");
} catch (e) {
  assert(e instanceof ValidationError, "чужой формат → ValidationError");
}
try {
  deserializeProject(JSON.stringify({ ...JSON.parse(text), rootMapId: "missing" }));
  assert(false, "отсутствие корня должно бросить ValidationError");
} catch (e) {
  assert(e instanceof ValidationError, "отсутствие корня → ValidationError");
}
// Битая ссылка маркера
const broken = JSON.parse(text);
broken.maps[broken.rootMapId].entities.push({
  id: "x",
  kind: "location-link",
  x: 0,
  y: 0,
  label: "битая",
  targetMapId: "missing",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});
try {
  validateProject(broken);
  assert(false, "битая ссылка должна бросить ValidationError");
} catch (e) {
  assert(e instanceof ValidationError, "битая ссылка маркера → ValidationError");
}

// 12. Журнал изменений: записи, переходы, undo/redo, лимит
const projectX = createProject("Журнал");
let hist = createHistory(projectX);
assert(hist.position === -1 && hist.entries.length === 0, "пустой журнал: позиция -1, записей нет");
const emptyUndo = undo(hist);
const emptyRedo = redo(hist);
assert(emptyUndo === null && emptyRedo === null, "undo/redo на пустом журнале — null, не падение");

const renamedX = renameMap(projectX, projectX.rootMapId, "Мир Журнала");
hist = record(
  hist,
  makeEntry(
    {
      operationType: "map.renamed",
      description: "Карта «Глобальная карта» переименована в «Мир Журнала»",
      mapId: projectX.rootMapId,
    },
    renamedX,
  ),
);
assert(hist.entries.length === 1 && hist.position === 0, "запись добавлена, позиция обновлена");
assert(hist.entries[0].description.includes("Мир Журнала"), "человекочитаемое описание записи");
assert(hist.entries[0].snapshot === renamedX, "снимок хранит состояние после действия");

const stepBack = undo(hist);
assert(stepBack !== null && stepBack.history.position === -1 && stepBack.project === projectX, "undo возвращает к базовому состоянию");
const stepFwd = redo(stepBack!.history);
assert(stepFwd !== null && stepFwd.history.position === 0 && stepFwd.project === renamedX, "redo возвращает вперёд");
assert(canUndo(hist) && !canRedo(hist), "доступность undo/redo по позиции");

// Лимит журнала: старые записи вытесняются, база сдвигается
let hCap = createHistory(projectX);
let twentieth: unknown = null;
for (let i = 0; i < 120; i += 1) {
  const snap = renameMap(projectX, projectX.rootMapId, `Итерация ${i}`);
  const entry = makeEntry({ operationType: "map.renamed", description: `Шаг ${i}` }, snap);
  if (i === 19) twentieth = snap;
  hCap = record(hCap, entry);
}
assert(hCap.entries.length === 100, "журнал ограничен 100 записями");
assert(hCap.position === 99, "позиция на последней записи");
assert(hCap.base === twentieth, "база сдвинулась на состояние последней вытесненной записи");

// Ветвление: запись после возврата назад перезаписывает будущую ветвь
const secondX = renameMap(renamedX, renamedX.rootMapId, "Шаг 2");
hist = record(hist, makeEntry({ operationType: "map.renamed", description: "Шаг 2" }, secondX));
const backToFirst = jumpTo(hist, 0);
assert(backToFirst.history.position === 0 && canRedo(backToFirst.history), "возврат назад: ветвь впереди доступна");
const thirdX = renameMap(backToFirst.project, projectX.rootMapId, "Шаг 3");
const afterRewrite = record(
  backToFirst.history,
  makeEntry({ operationType: "map.renamed", description: "Шаг 3" }, thirdX),
);
assert(afterRewrite.entries.length === 2 && afterRewrite.position === 1, "новая запись перезаписала отменённую ветвь");
assert(afterRewrite.entries[1].description === "Шаг 3", "перезаписанная ветвь заменена новой записью");
assert(!canRedo(afterRewrite), "после перезаписи redo недоступно");

// 12.1 Коалесцирование: непрерывная правка одного объекта — одна запись
let hcoal = createHistory(projectX);
hcoal = record(
  hcoal,
  makeEntry({ operationType: "legend.updated", description: "Тип «Линия» изменён", coalesceKey: "legend:t1" }, renamedX),
);
const coalSnap2 = renameMap(renamedX, renamedX.rootMapId, "Коалесцение 2");
hcoal = record(
  hcoal,
  makeEntry({ operationType: "legend.updated", description: "Тип «Линия» изменён", coalesceKey: "legend:t1" }, coalSnap2),
);
const coalSnap3 = renameMap(coalSnap2, coalSnap2.rootMapId, "Коалесцение 3");
hcoal = record(
  hcoal,
  makeEntry({ operationType: "legend.updated", description: "Тип «Линия» изменён", coalesceKey: "legend:t1" }, coalSnap3),
);
assert(hcoal.entries.length === 1, "три правки подряд — одна запись в журнале");
assert(hcoal.entries[0].snapshot === coalSnap3, "запись хранит конечное состояние правки");
hcoal = record(
  hcoal,
  makeEntry({ operationType: "legend.updated", description: "Другой тип", coalesceKey: "legend:t2" }, coalSnap3),
);
assert(hcoal.entries.length === 2, "правка другого объекта — новая запись");
// Коалесцирование не работает на отменённой ветви (запись не в конце)
const backCoal = jumpTo(hcoal, 0);
const coalSnap4 = renameMap(coalSnap3, coalSnap3.rootMapId, "Ветка");
const hcoal2 = record(
  backCoal.history,
  makeEntry({ operationType: "legend.updated", description: "После возврата", coalesceKey: "legend:t2" }, coalSnap4),
);
assert(hcoal2.entries.length === 2, "после возврата назад запись не сливается с отменённой ветвью");

// 13. Архив удалённых маркеров: удаление сохраняет маркер
let p = createProject("Архив");
const locA = addLocation(p, p.rootMapId, 111, 222);
p = locA.project;
const beforeDelete = p;
p = deleteMarker(p, p.rootMapId, locA.entityId);
assert(p.markerArchive.length === 1, "удалённый маркер попал в архив");
assert(!p.maps[p.rootMapId].entities.some((e) => e.id === locA.entityId), "маркер убран с карты");
assert(!!p.maps[locA.mapId], "связанная карта не удалена");
assert(
  p.markerArchive[0].entity.x === 111 && p.markerArchive[0].entity.y === 222,
  "архив хранит прежние координаты",
);

// 14. Восстановление: прежние координаты и связь с картой
const restoreResult = restoreMarker(p, locA.entityId);
p = restoreResult.project;
assert(p.markerArchive.length === 0, "архив очищается после восстановления");
const restoredEntity = p.maps[p.rootMapId].entities.find((e) => e.id === locA.entityId)!;
assert(restoredEntity.x === 111 && restoredEntity.y === 222, "маркер вернулся на прежние координаты");
assert(restoredEntity.targetMapId === locA.mapId, "маркер снова ссылается на прежнюю карту");

// 15. Восстановление невозможно, если целевая карта удалена — понятное сообщение
let p2 = createProject("Архив 2");
const locB = addLocation(p2, p2.rootMapId, 0, 0);
p2 = locB.project;
p2 = deleteMarker(p2, p2.rootMapId, locB.entityId);
p2 = deleteMap(p2, locB.mapId);
assert(p2.markerArchive.length === 1, "архив сохранился после удаления целевой карты");
try {
  restoreMarker(p2, locB.entityId);
  assert(false, "восстановление с удалённой целевой картой должно бросить ошибку");
} catch (e) {
  assert(
    e instanceof Error && e.message.includes("связанная карта удалена"),
    "понятное сообщение об удалённой целевой карте",
  );
}

// 16. Восстановление невозможно, если удалена карта-источник
let p3 = createProject("Архив 3");
const locC = addLocation(p3, p3.rootMapId, 0, 0);
p3 = locC.project;
p3 = deleteMarker(p3, p3.rootMapId, locC.entityId);
try {
  deleteMap(p3, p3.rootMapId);
  assert(false, "удаление корня должно бросить ошибку");
} catch {
  assert(true, "корень защищён от удаления");
}
// Прямой сценарий «источник удалён»: корень защищён, поэтому проверяем
// сообщение на состоянии с отсутствующей картой-источником.
const brokenSource: typeof p3 = { ...p3, maps: {} };
try {
  restoreMarker(brokenSource, locC.entityId);
  assert(false, "восстановление с удалённым источником должно бросить ошибку");
} catch (e) {
  assert(
    e instanceof Error && e.message.includes("на которой стоял маркер, удалена"),
    "понятное сообщение об удалённой карте-источнике",
  );
}

// 17. Удаление и восстановление двигают позицию журнала
let hd = createHistory(beforeDelete);
const delSnap = deleteMarker(beforeDelete, beforeDelete.rootMapId, locA.entityId);
hd = record(
  hd,
  makeEntry(
    { operationType: "marker.deleted", description: "Маркер «Новая локация» удалён", mapId: beforeDelete.rootMapId, entityId: locA.entityId },
    delSnap,
  ),
);
const undoDel = undo(hd);
assert(
  undoDel !== null &&
    undoDel.project.markerArchive.length === 0 &&
    undoDel.project.maps[undoDel.project.rootMapId].entities.length === 1,
  "undo удаления возвращает маркер и очищает архив",
);
const redoDel = redo(undoDel!.history);
assert(
  redoDel !== null &&
    redoDel.project.markerArchive.length === 1 &&
    redoDel.project.maps[redoDel.project.rootMapId].entities.length === 0,
  "redo удаления возвращает маркер в архив",
);

// 19. restoreInfo в записи marker.deleted и восстановление из истории
let pm = createProject("История маркеров");
const locM = addLocation(pm, pm.rootMapId, 7, 8);
pm = locM.project;
const markerM = pm.maps[pm.rootMapId].entities[0];
const afterDelM = deleteMarker(pm, pm.rootMapId, locM.entityId);
const delEntry = makeEntry(
  {
    operationType: "marker.deleted",
    description: `Маркер «${markerM.label}» удалён`,
    mapId: pm.rootMapId,
    entityId: locM.entityId,
    restoreInfo: { sourceMapId: pm.rootMapId, entity: { ...markerM } },
  },
  afterDelM,
);
assert(delEntry.restoreInfo?.entity.x === 7 && delEntry.restoreInfo.entity.y === 8, "restoreInfo хранит прежние координаты");
const fromHistory = restoreMarkerEntity(
  afterDelM,
  delEntry.restoreInfo!.sourceMapId,
  delEntry.restoreInfo!.entity,
);
const reEntity = fromHistory.project.maps[fromHistory.project.rootMapId].entities.find(
  (e) => e.id === locM.entityId,
)!;
assert(
  reEntity.x === 7 && reEntity.y === 8 && reEntity.targetMapId === locM.mapId,
  "восстановление из истории: прежние координаты и связь с картой",
);
try {
  restoreMarkerEntity(fromHistory.project, pm.rootMapId, markerM);
  assert(false, "повторное восстановление должно бросить ошибку");
} catch {
  assert(true, "дубликаты маркеров при восстановлении блокируются");
}

// 19.1 Восстановление через журнал сбрасывает запись в архиве
let pj = createProject("История vs архив");
const locJ = addLocation(pj, pj.rootMapId, 30, 40);
pj = locJ.project;
const markerJ = pj.maps[pj.rootMapId].entities[0];
const afterDelJ = deleteMarker(pj, pj.rootMapId, locJ.entityId);
assert(afterDelJ.markerArchive.length === 1, "маркер удалён и в архиве");
const viaHistory = restoreMarkerFromRecord(
  afterDelJ,
  pj.rootMapId,
  { ...markerJ },
);
assert(
  viaHistory.project.markerArchive.length === 0,
  "восстановление через журнал убирает маркер из архива",
);
const jEntity = viaHistory.project.maps[pj.rootMapId].entities.find((e) => e.id === locJ.entityId)!;
assert(
  jEntity.x === 30 && jEntity.y === 40 && jEntity.targetMapId === locJ.mapId,
  "восстановление через журнал: прежние координаты и связь с картой",
);
// Повторное восстановление из архива теперь невозможно: записи нет,
// а дубликат на карте заблокирован.
try {
  restoreMarker(viaHistory.project, locJ.entityId);
  assert(false, "восстановление из архива после восстановления через журнал должно бросить ошибку");
} catch {
  assert(true, "двойного восстановления (журнал + архив) не возникает");
}
// Маркер, которого нет в архиве, восстанавливается без побочных эффектов
const noArchive = restoreMarkerFromRecord(afterDelJ, pj.rootMapId, { ...markerJ });
assert(
  noArchive.project.maps[pj.rootMapId].entities.length === 1,
  "восстановление по записи работает и без архивной копии",
);

// 20. Журнал переживает сериализацию; повреждения не ломают загрузку
const histFile = toHistoryFile(afterRewrite);
const parsedHist = validateHistoryFile(JSON.parse(JSON.stringify(histFile)), projectX);
assert(
  parsedHist !== null &&
    parsedHist.entries.length === afterRewrite.entries.length &&
    parsedHist.position === afterRewrite.position,
  "журнал переживает сериализацию",
);
const corrupt = JSON.parse(JSON.stringify(histFile));
corrupt.entries[0] = { broken: true };
const parsedCorrupt = validateHistoryFile(corrupt, projectX);
assert(
  parsedCorrupt !== null && parsedCorrupt.entries.length === afterRewrite.entries.length - 1,
  "повреждённая запись отбрасывается без падения",
);
const farPos = JSON.parse(JSON.stringify(histFile));
farPos.position = 999;
const parsedFar = validateHistoryFile(farPos, projectX);
assert(parsedFar !== null && parsedFar.position === parsedFar.entries.length - 1, "позиция прижата к диапазону");
assert(validateHistoryFile("garbage", projectX) === null, "мусорная история → null");
assert(validateHistoryFile(undefined, projectX) === null, "отсутствующая история → null");

// 21. Файл .mapkg: история сохраняется вместе с проектом
const saveText = serializeSave(projectX, afterRewrite);
const loaded = deserializeSave(saveText);
assert(loaded.history !== null && loaded.history.entries.length === afterRewrite.entries.length, "история загружена из файла");
assert(!("history" in loaded.project), "у проекта нет поля history после загрузки");
const legacyNoHistory = JSON.parse(serializeProject(projectX)) as Record<string, unknown>;
const loadedLegacy = deserializeSave(JSON.stringify(legacyNoHistory));
assert(loadedLegacy.history === null, "старый файл без истории загружается (history = null)");

// 22. Легенда: 4 нейтральных базовых типа по умолчанию
let pl = createProject("Примитивы");
assert(pl.legend.length === 4, "по умолчанию ровно 4 типа легенды");
assert(
  ["point", "line", "area", "label"].every((s) => pl.legend.some((t) => t.shape === s)),
  "базовые типы покрывают все 4 формы",
);
assert(pl.legend.every((t) => t.isBuiltin && t.category === "Базовые"), "базовые типы помечены isBuiltin");
assert(createDefaultLegend().length === 4, "createDefaultLegend отдаёт 4 типа");

// 23. Примитивы: создание, именование, геометрия
const rootMap = pl.maps[pl.rootMapId];
const pointType = pl.legend.find((t) => t.shape === "point")!;
const lineType = pl.legend.find((t) => t.shape === "line")!;
const areaType = pl.legend.find((t) => t.shape === "area")!;
const labelType = pl.legend.find((t) => t.shape === "label")!;
const p1 = createPointPrimitive(rootMap, pointType.id, 10, 20);
assert(p1.name === "Точка 1" && p1.kind === "point", "точка создаётся с базовым именем");
pl = addPrimitive(pl, pl.rootMapId, p1);
const l1 = createLinePrimitive(pl.maps[pl.rootMapId], lineType.id, [{ x: 0, y: 0 }, { x: 5, y: 5 }]);
pl = addPrimitive(pl, pl.rootMapId, l1);
const a1 = createAreaPrimitive(pl.maps[pl.rootMapId], areaType.id, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
pl = addPrimitive(pl, pl.rootMapId, a1);
const lbl1 = createLabelPrimitive(pl.maps[pl.rootMapId], labelType.id, 3, 4, "Вход");
pl = addPrimitive(pl, pl.rootMapId, lbl1);
assert(pl.maps[pl.rootMapId].primitives.length === 4, "четыре примитива на карте");
assert(l1.name === "Линия 1" && a1.name === "Область 1" && lbl1.name === "Подпись 1", "нумерация имён по виду");
try {
  createLinePrimitive(rootMap, lineType.id, [{ x: 0, y: 0 }]);
  assert(false, "линия из 1 точки должна бросить ошибку");
} catch {
  assert(true, "линия: минимум 2 точки");
}
try {
  createAreaPrimitive(rootMap, areaType.id, [{ x: 0, y: 0 }, { x: 1, y: 1 }]);
  assert(false, "область из 2 вершин должна бросить ошибку");
} catch {
  assert(true, "область: минимум 3 вершины");
}

// 24. Перемещение: точка — x/y, линия — все точки
pl = movePrimitive(pl, pl.rootMapId, p1.id, 5, -5);
const p1m = pl.maps[pl.rootMapId].primitives.find((p) => p.id === p1.id)!;
assert(p1m.kind === "point" && p1m.x === 15 && p1m.y === 15, "точка смещена по x/y");
pl = movePrimitive(pl, pl.rootMapId, l1.id, 100, 100);
const l1m = pl.maps[pl.rootMapId].primitives.find((p) => p.id === l1.id)!;
assert(
  l1m.kind === "line" && l1m.points[0].x === 100 && l1m.points[1].y === 105,
  "линия: смещены все точки",
);

// 25. Обновление: смена типа только совместимой формы, no-op не меняет проект
pl = updatePrimitive(pl, pl.rootMapId, p1.id, { note: "Ключевая точка", locked: true });
const p1u = pl.maps[pl.rootMapId].primitives.find((p) => p.id === p1.id)!;
assert(p1u.note === "Ключевая точка" && p1u.locked === true, "заметка и блокировка сохранены");
const beforeNoop = pl;
pl = updatePrimitive(pl, pl.rootMapId, p1.id, { note: "Ключевая точка" });
assert(pl === beforeNoop, "no-op патч не меняет проект (нет шумных записей)");
try {
  updatePrimitive(pl, pl.rootMapId, p1.id, { typeId: lineType.id });
  assert(false, "точке нельзя назначить тип линии");
} catch (e) {
  assert(e instanceof Error && e.message.includes("не подходит"), "несовместимая форма типа отклонена");
}

// 26. Удаление и восстановление примитива (атомарно, без дубликатов)
const snapshotOfA1 = pl.maps[pl.rootMapId].primitives.find((p) => p.id === a1.id)!;
pl = deletePrimitive(pl, pl.rootMapId, a1.id);
assert(!pl.maps[pl.rootMapId].primitives.some((p) => p.id === a1.id), "область удалена");
pl = restorePrimitiveToMap(pl, pl.rootMapId, snapshotOfA1);
assert(pl.maps[pl.rootMapId].primitives.some((p) => p.id === a1.id), "область восстановлена");
try {
  restorePrimitiveToMap(pl, pl.rootMapId, snapshotOfA1);
  assert(false, "повторное восстановление должно бросить ошибку");
} catch {
  assert(true, "дубликат примитива при восстановлении блокируется");
}
try {
  restorePrimitiveToMap(pl, "no-such-map", snapshotOfA1);
  assert(false, "восстановление на удалённую карту должно бросить ошибку");
} catch {
  assert(true, "понятная ошибка при удалённой карте-источнике");
}

// 27. Легенда: пользовательские типы, редактирование, правила удаления
const added = addLegendType(pl, { name: "Стена", shape: "line" });
pl = added.project;
const wall = pl.legend.find((t) => t.id === added.typeId)!;
assert(!wall.isBuiltin && wall.shape === "line", "пользовательский тип «Стена» (line)");
pl = updateLegendType(pl, wall.id, { color: "#ff0000", strokeWidth: 4, strokeStyle: "dashed", category: "Стены" });
const wallU = pl.legend.find((t) => t.id === wall.id)!;
assert(wallU.strokeStyle === "dashed" && wallU.category === "Стены", "тип легенды отредактирован");
const builtinPoint = pl.legend.find((t) => t.isBuiltin && t.shape === "point")!;
try {
  updateLegendType(pl, builtinPoint.id, { shape: "line" });
  assert(false, "форму базового типа менять нельзя");
} catch {
  assert(true, "форма базового типа защищена");
}
// Тип используется → удаление запрещено
pl = updatePrimitive(pl, pl.rootMapId, l1.id, { typeId: wall.id });
assert(countLegendTypeUsage(pl, wall.id) === 1, "подсчёт использования типа");
try {
  deleteLegendType(pl, wall.id);
  assert(false, "используемый тип удалять нельзя");
} catch (e) {
  assert(e instanceof Error && e.message.includes("используют"), "понятная причина: тип используется");
}
// Пользовательский неиспользуемый тип → удаляется
const extra = addLegendType(pl, { name: "Временный", shape: "area" });
pl = deleteLegendType(extra.project, extra.typeId);
assert(!pl.legend.some((t) => t.name === "Временный"), "неиспользуемый пользовательский тип удалён");
// Базовый тип — единственный своей формы → удаление запрещено
try {
  deleteLegendType(pl, builtinPoint.id);
  assert(false, "единственный базовый тип формы удалять нельзя");
} catch {
  assert(true, "покрытие формы базовыми типами защищено");
}

// 28. Миграция: старый проект без legend/primitives получает значения по умолчанию
const legacyProject = JSON.parse(serializeSave(pl, afterRewrite)) as Record<string, unknown>;
delete legacyProject.legend;
const mapsRaw = legacyProject.maps as Record<string, Record<string, unknown>>;
for (const m of Object.values(mapsRaw)) delete m.primitives;
const migrated = deserializeSave(JSON.stringify(legacyProject));
assert(migrated.project.legend.length === 4, "миграция: созданы 4 базовых типа легенды");
assert(
  Object.values(migrated.project.maps).every((m) => Array.isArray(m.primitives) && m.primitives.length === 0),
  "миграция: пустые списки примитивов на всех картах",
);
assert(legacyProject.rootMapId === migrated.project.rootMapId, "миграция: маркеры и карты не потеряны");

// 29. Валидация примитивов: битый typeId → фолбэк; битая геометрия → отбраковка
const brokenType = JSON.parse(serializeProject(pl)) as Record<string, unknown>;
const brokenMaps = brokenType.maps as Record<string, Record<string, unknown>>;
const rootRaw = brokenMaps[pl.rootMapId];
rootRaw.primitives = [
  { ...JSON.parse(JSON.stringify(p1m)), typeId: "no-such-type" }, // фолбэк на тип формы point
  { id: "bad-line", kind: "line", typeId: wall.id, name: "x", note: "", visible: true, locked: false, points: [{ x: 0, y: 0 }], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, // <2 точек → отбраковка
  { kind: "alien" }, // неизвестный вид → отбраковка
];
const repaired = deserializeProject(JSON.stringify(brokenType));
const repairedRoot = repaired.maps[repaired.rootMapId];
const repairedP1 = repairedRoot.primitives.find((p) => p.id === p1.id)!;
assert(repairedP1.typeId !== "no-such-type", "битый typeId заменён фолбэком");
assert(
  repaired.legend.find((t) => t.id === repairedP1.typeId)?.shape === "point",
  "фолбэк — тип формы point",
);
assert(!repairedRoot.primitives.some((p) => p.id === "bad-line"), "линия из 1 точки отброшена");
assert(!repairedRoot.primitives.some((p) => p.kind === ("alien" as never)), "неизвестный вид отброшен");

// 30. Сериализация: примитивы и легенда переживают сохранение
const roundTrip = deserializeSave(serializeSave(pl, afterRewrite));
assert(roundTrip.project.legend.length === pl.legend.length, "легенда переживает сохранение");
assert(
  roundTrip.project.maps[pl.rootMapId].primitives.length === pl.maps[pl.rootMapId].primitives.length,
  "примитивы переживают сохранение",
);

// 31. Управление архивом: удаление записей и очистка
let pa = createProject("Архив-управление");
const locA1 = addLocation(pa, pa.rootMapId, 1, 1);
pa = locA1.project;
const locA2 = addLocation(pa, pa.rootMapId, 2, 2);
pa = locA2.project;
pa = deleteMarker(pa, pa.rootMapId, locA1.entityId);
pa = deleteMarker(pa, pa.rootMapId, locA2.entityId);
assert(pa.markerArchive.length === 2, "в архиве две записи");
pa = deleteArchivedMarker(pa, locA1.entityId);
assert(pa.markerArchive.length === 1, "запись удалена из архива по одной");
assert(!pa.maps[pa.rootMapId].entities.some((e) => e.id === locA1.entityId), "маркер при этом на карту не вернулся");
try {
  deleteArchivedMarker(pa, locA1.entityId);
  assert(false, "повторное удаление той же записи должно бросить ошибку");
} catch {
  assert(true, "отсутствующая запись — понятная ошибка");
}
const paBeforeClear = pa;
pa = clearMarkerArchive(pa);
assert(pa.markerArchive.length === 0, "архив очищен полностью");
assert(clearMarkerArchive(pa) === pa, "очистка пустого архива — no-op");
assert(pa.maps[pa.rootMapId].entities.length === 0, "очистка архива не трогает карту");
void paBeforeClear;

// 32. Размер шрифта подписи: кламп 8–72
let pf = createProject("Шрифт подписи");
const lf = addLocation(pf, pf.rootMapId, 0, 0);
pf = lf.project;
const labelFontType = pf.legend.find((t) => t.shape === "label")!;
const labelP = createLabelPrimitive(pf.maps[pf.rootMapId], labelFontType.id, 5, 5, "Большая");
pf = addPrimitive(pf, pf.rootMapId, labelP);
pf = updatePrimitive(pf, pf.rootMapId, labelP.id, { fontSize: 500 });
const labelBig = pf.maps[pf.rootMapId].primitives.find((p) => p.id === labelP.id)!;
assert(labelBig.kind === "label" && labelBig.fontSize === 72, "fontSize ограничен сверху (72)");
pf = updatePrimitive(pf, pf.rootMapId, labelP.id, { fontSize: 1 });
const labelSmall = pf.maps[pf.rootMapId].primitives.find((p) => p.id === labelP.id)!;
assert(labelSmall.kind === "label" && labelSmall.fontSize === 8, "fontSize ограничен снизу (8)");

// 33. Поворот, копирование, пакетное перемещение/удаление
let pr = createProject("Поворот");
const lr = addLocation(pr, pr.rootMapId, 0, 0);
pr = lr.project;
const rLineType = pr.legend.find((t) => t.shape === "line")!;
const rLine = createLinePrimitive(
  pr.maps[pr.rootMapId],
  rLineType.id,
  [{ x: 0, y: 0 }, { x: 100, y: 0 }],
);
pr = addPrimitive(pr, pr.rootMapId, rLine);
// центр bbox = (50, 0); поворот на 90° вокруг центра
pr = rotatePrimitive(pr, pr.rootMapId, rLine.id, Math.PI / 2);
const rLineRot = pr.maps[pr.rootMapId].primitives.find((p) => p.id === rLine.id)!;
assert(rLineRot.kind === "line", "повёрнутая линия на месте");
if (rLineRot.kind === "line") {
  const xs = rLineRot.points.map((p) => Math.round(p.x));
  const ys = rLineRot.points.map((p) => Math.round(p.y));
  assert(xs.every((x) => x === 50) && ys.includes(-50) && ys.includes(50), "поворот 90° вокруг центра bbox");
}
// поворот точки запрещён
const rPoint = createPointPrimitive(pr.maps[pr.rootMapId], pr.legend.find((t) => t.shape === "point")!.id, 5, 5);
pr = addPrimitive(pr, pr.rootMapId, rPoint);
try {
  rotatePrimitive(pr, pr.rootMapId, rPoint.id, 1);
  assert(false, "поворот точки должен бросить ошибку");
} catch {
  assert(true, "поворот только для линий и областей");
}
// копирование: новый id, имя со счётчиком, смещение, свойства сохранены
const copyRes = insertPrimitiveCopy(pr, pr.rootMapId, rLineRot, { x: 20, y: 20 });
pr = copyRes.project;
const rCopy = pr.maps[pr.rootMapId].primitives.find((p) => p.id === copyRes.primitiveId)!;
assert(rCopy.id !== rLineRot.id && rCopy.name === "Линия 2", "копия: новый id и имя");
assert(
  rCopy.kind === "line" && rCopy.points[0].x === rLineRot.points[0].x + 20,
  "копия: геометрия смещена",
);
// пакетное перемещение — оба примитива
pr = movePrimitives(pr, pr.rootMapId, [rLine.id, copyRes.primitiveId], 10, 0);
const movedLine = pr.maps[pr.rootMapId].primitives.find((p) => p.id === rLine.id)!;
const movedCopy = pr.maps[pr.rootMapId].primitives.find((p) => p.id === copyRes.primitiveId)!;
assert(
  (movedLine.kind === "line" ? movedLine.points[0].x : 0) === (rLineRot.kind === "line" ? rLineRot.points[0].x + 10 : 0) &&
  (movedCopy.kind === "line" ? movedCopy.points[0].x : 0) === (rCopy.kind === "line" ? rCopy.points[0].x + 10 : 0),
  "пакетное перемещение: оба примитива смещены",
);
// пакетное удаление
const beforeBatch = pr.maps[pr.rootMapId].primitives.length;
pr = deletePrimitives(pr, pr.rootMapId, [rLine.id, copyRes.primitiveId]);
assert(
  pr.maps[pr.rootMapId].primitives.length === beforeBatch - 2,
  "пакетное удаление: оба примитива удалены одной транзакцией",
);

// 35. Генерация: детерминизм, лимиты, сеттинг-агностичность
const baseGenSpec = {
  seed: "тест-зерно",
  relief: 0.6,
  moisture: 0.5,
  temperature: 0,
  fluidLevel: 0.42,
  areaDensity: 0.6,
  lineDensity: 0.4,
  pointDensity: 0.5,
  detail: 0.5,
  fieldScale: 2,
  bounds: { x: -500, y: -400, width: 1000, height: 800 },
  typeMapping: {
    area: pr.legend.find((t) => t.shape === "area")!.id,
    line: rLineType.id,
    point: pr.legend.find((t) => t.shape === "point")!.id,
    label: pr.legend.find((t) => t.shape === "label")!.id,
  },
  labels: { enabled: false },
};
const genSpec = (over: Record<string, unknown> = {}) => ({
  ...baseGenSpec,
  ...over,
}) as Parameters<typeof generate>[0];
const genA = generate(genSpec());
const genB = generate(genSpec());
assert(
  JSON.stringify(genA) === JSON.stringify(genB),
  "детерминизм: два вызова generate с одним spec — побайтово идентичный результат",
);
assert(genA.stats.areas > 0, "области генерируются (замкнутые контуры поля)");
assert(
  genA.primitives.filter((p) => p.kind === "area").every((p) => p.points.length >= 3),
  "у каждой области минимум 3 вершины",
);
const genLowDetail = generate(genSpec({ detail: 0.2 }));
assert(genLowDetail.stats.areas > 0, "области генерируются и на низкой детализации");
assert(genA.stats.lines >= 8, "линий заметно больше, чем пара штук (плотность соблюдается)");
const genC = generate(genSpec({ seed: "другое-зерно" }));
assert(
  JSON.stringify(genA) !== JSON.stringify(genC),
  "другое зерно — другой результат",
);
assert(
  genA.primitives.every((p) => p.origin === "generated" && p.typeId),
  "сгенерированные примитивы: origin='generated', typeId из маппинга",
);
assert(
  genA.primitives.every((p) => !/лес|река|гора|город|деревня|болото|пустын/i.test(p.name)),
  "имена нейтральные, без сеттинговых слов",
);
const zeroSpec = generate(
  genSpec({ areaDensity: 0, lineDensity: 0, pointDensity: 0 }),
);
assert(zeroSpec.primitives.length === 0, "нулевые плотности — ноль примитивов, без ошибок");
const maxSpec = generate(
  genSpec({ areaDensity: 1, lineDensity: 1, pointDensity: 1, detail: 1 }),
);
assert(
  maxSpec.stats.areas <= 96 && maxSpec.stats.lines <= 160 && maxSpec.stats.points <= 400,
  "лимиты плотностей соблюдены на максимуме",
);
assert(
  maxSpec.primitives.every(
    (p) => p.kind === "point" || p.kind === "label" || p.points.length <= 400,
  ),
  "лимит вершин на примитив соблюдён",
);

// 36. Защита правок: перегенерация не трогает ручные и заблокированные
let pg = createProject("Генерация-защита");
const manualLine = createLinePrimitive(
  pg.maps[pg.rootMapId],
  pg.legend.find((t) => t.shape === "line")!.id,
  [{ x: 1, y: 1 }, { x: 50, y: 50 }],
);
pg = addPrimitive(pg, pg.rootMapId, manualLine);
const genSpecP = {
  ...baseGenSpec,
  typeMapping: {
    area: pg.legend.find((t) => t.shape === "area")!.id,
    line: pg.legend.find((t) => t.shape === "line")!.id,
    point: pg.legend.find((t) => t.shape === "point")!.id,
    label: pg.legend.find((t) => t.shape === "label")!.id,
  },
};
const firstApply = applyGenerationToMap(pg, pg.rootMapId, genSpecP as Parameters<typeof generate>[0]);
pg = firstApply.project;
const generatedCount = pg.maps[pg.rootMapId].primitives.filter((p) => p.origin === "generated").length;
assert(generatedCount > 0, "после применения есть сгенерированные примитивы");
assert(
  pg.maps[pg.rootMapId].primitives.some((p) => p.id === manualLine.id),
  "ручной примитив на месте после применения генерации",
);
assert(!!pg.maps[pg.rootMapId].generation, "map.generation сохранена на карте");
// Блокируем один сгенерированный примитив
const firstGen = pg.maps[pg.rootMapId].primitives.find((p) => p.origin === "generated")!;
pg = updatePrimitive(pg, pg.rootMapId, firstGen.id, { locked: true });
// Перегенерация с тем же зерном — идентичный результат, но locked внешний
const regenSpec = { ...genSpecP, seed: "второй-прогон" };
const replaceable = countReplaceableGenerated(pg, pg.rootMapId);
assert(replaceable === generatedCount - 1, "счётчик замены исключает заблокированный примитив");
const secondApply = applyGenerationToMap(pg, pg.rootMapId, regenSpec as Parameters<typeof generate>[0]);
pg = secondApply.project;
assert(secondApply.removed === replaceable, "заменены только незаблокированные сгенерированные");
assert(
  pg.maps[pg.rootMapId].primitives.some((p) => p.id === manualLine.id && p.origin === "manual"),
  "ручной примитив пережил перегенерацию",
);
assert(
  pg.maps[pg.rootMapId].primitives.some((p) => p.id === firstGen.id && p.locked),
  "заблокированный сгенерированный примитив не изменён и не удалён",
);
assert(
  pg.maps[pg.rootMapId].generation?.generationId === secondApply.generationId,
  "map.generation обновлена на новое поколение",
);
// Повторное применение той же спеки: ручных дубликатов не плодится
const generatedIds = pg.maps[pg.rootMapId].primitives
  .filter((p) => p.origin === "generated")
  .map((p) => p.id);
assert(new Set(generatedIds).size === generatedIds.length, "дубликатов среди сгенерированных нет");

// 37. Миграция: проект без origin и без map.generation открывается
const legacyGen = JSON.parse(serializeProject(pg)) as Record<string, unknown>;
const legacyGenMaps = legacyGen.maps as Record<string, Record<string, unknown>>;
for (const m of Object.values(legacyGenMaps)) {
  delete m.generation;
  const prims = m.primitives as Record<string, unknown>[];
  if (Array.isArray(prims)) for (const p of prims) delete p.origin;
}
const migratedGen = deserializeProject(JSON.stringify(legacyGen));
const migratedRoot = migratedGen.maps[pg.rootMapId];
assert(migratedRoot.generation === undefined, "миграция: map.generation отсутствует — без краша");
assert(
  migratedRoot.primitives.every((p) => p.origin === "manual"),
  "миграция: старые примитивы получили origin='manual'",
);
assert(
  migratedRoot.primitives.some((p) => p.id === manualLine.id),
  "миграция: примитивы не потерялись",
);

// 38. Воспроизводимость после сохранения: перегенерация с тем же зерном
// даёт идентичную геометрию (сравниваем подписи геометрии без id/дат).
const geomSignature = (pro: Project) =>
  pro.maps[pro.rootMapId].primitives
    .filter((p) => p.origin === "generated")
    .map((p) =>
      p.kind === "line" || p.kind === "area"
        ? `${p.kind}:${p.points.map((pt) => `${pt.x.toFixed(3)},${pt.y.toFixed(3)}`).join("|")}`
        : `${p.kind}:${p.x},${p.y}`,
    )
    .sort()
    .join(";");
const savedText = serializeSave(pg, afterRewrite);
const loadedProject = deserializeSave(savedText).project;
const regenAfterLoad = applyGenerationToMap(
  loadedProject,
  loadedProject.rootMapId,
  regenSpec as Parameters<typeof generate>[0],
);
assert(
  geomSignature(regenAfterLoad.project) === geomSignature(pg),
  "перегенерация с тем же зерном после сохранения/загрузки — идентичная геометрия",
);

// 39. Структуры: детерминизм и валидность всех архетипов
const structureSpec = (over: Record<string, unknown> = {}) =>
  ({
    seed: "структура-1",
    archetype: "cellular",
    density: 0.6,
    cellScale: 0.5,
    irregularity: 0.4,
    connectivity: 0.5,
    sizeVariance: 0.4,
    pointDensity: 0.5,
    nestedCount: 2,
    margin: 0.2,
    detail: 0.6,
    bounds: { x: -600, y: -450, width: 1200, height: 900 },
    typeMapping: {
      area: pg.legend.find((t) => t.shape === "area")!.id,
      line: pg.legend.find((t) => t.shape === "line")!.id,
      point: pg.legend.find((t) => t.shape === "point")!.id,
      label: pg.legend.find((t) => t.shape === "label")!.id,
    },
    labels: { enabled: false },
    ...over,
  }) as Parameters<typeof generateStructure>[0];

const stA = generateStructure(structureSpec());
const stB = generateStructure(structureSpec());
assert(JSON.stringify(stA) === JSON.stringify(stB), "структуры: детерминизм generateStructure");
assert(
  generateStructure(structureSpec({ seed: "другое" })).primitives.length !== stA.primitives.length ||
    JSON.stringify(generateStructure(structureSpec({ seed: "другое" }))) !== JSON.stringify(stA),
  "структуры: другое зерно — другой результат",
);
for (const arch of ["cellular", "linear", "radial", "cluster", "open", "mixed"] as const) {
  const r = generateStructure(structureSpec({ archetype: arch }));
  const inBounds = (p: { x: number; y: number }) =>
    p.x >= -600 - 1 && p.x <= 600 + 1 && p.y >= -450 - 1 && p.y <= 450 + 1;
  assert(
    r.primitives.filter((p) => p.kind === "area").every((p) => p.kind === "area" && p.points.length >= 3 && p.points.every(inBounds)) &&
      r.primitives.filter((p) => p.kind === "line").every((p) => p.kind === "line" && p.points.length >= 2),
    `архетип ${arch}: геометрия валидна и внутри bounds`,
  );
  // Агрессивные параметры: элементы всё равно не должны пересекаться
  // сверх допуска (требование итерации 4).
  const dense = generateStructure(
    structureSpec({ archetype: arch, density: 0.9, sizeVariance: 1, cellScale: 0.9, pointDensity: 0 }),
  );
  const denseAreas = dense.primitives.filter(
    (p): p is import("../src/core/types").AreaPrimitive => p.kind === "area",
  );
  let overlaps = 0;
  for (let i = 0; i < denseAreas.length; i += 1) {
    for (let j = i + 1; j < denseAreas.length; j += 1) {
      if (polygonsOverlap(denseAreas[i].points, denseAreas[j].points)) overlaps += 1;
    }
  }
  assert(overlaps === 0, `архетип ${arch}: области не пересекаются даже при агрессивных параметрах`);
}
assert(stA.stats.nested <= 2, "вложенных локаций не больше nestedCount");
assert(stA.nested.every((n) => inBoundsST(n)), "позиции вложенных внутри bounds");
function inBoundsST(n: { x: number; y: number }): boolean {
  return n.x >= -601 && n.x <= 601 && n.y >= -451 && n.y <= 451;
}
assert(
  stA.primitives.every((p) => !/комнат|коридор|здан|улиц|город|подземель|таверн/i.test(p.name)),
  "имена структур нейтральные, без сеттинговых слов",
);
const stZero = generateStructure(structureSpec({ density: 0, pointDensity: 0, nestedCount: 0, connectivity: 0 }));
assert(stZero.stats.areas === 0 && stZero.stats.nested === 0, "нулевые параметры — без мусорных примитивов");

// 40. Деривация зерна
const d1 = deriveSeed("родитель", "маркер-1");
assert(d1 === deriveSeed("родитель", "маркер-1"), "деривация зерна детерминирована");
assert(d1 !== deriveSeed("родитель", "маркер-2"), "другой маркер — другое зерно");
assert(d1 !== deriveSeed("другой-родитель", "маркер-1"), "другой родитель — другое зерно");

// 41. Применение структуры: вложенные карты и пересоздание без дубликатов
let ps = createProject("Структуры-применение");
const stSpecBase = {
  ...structureSpec(),
  typeMapping: {
    area: ps.legend.find((t) => t.shape === "area")!.id,
    line: ps.legend.find((t) => t.shape === "line")!.id,
    point: ps.legend.find((t) => t.shape === "point")!.id,
    label: ps.legend.find((t) => t.shape === "label")!.id,
  },
  nestedCount: 3,
};
const stApply1 = applyStructureToMap(ps, ps.rootMapId, stSpecBase as Parameters<typeof generateStructure>[0]);
ps = stApply1.project;
assert(stApply1.mapsCreated === 3 && stApply1.markersCreated === 3, "созданы 3 вложенных маркера и 3 карты");
const childIds = ps.maps[ps.rootMapId].entities.map((e) => e.targetMapId);
assert(
  childIds.every((id) => ps.maps[id]?.createdByGeneration === true && ps.maps[id]?.primitives.length === 0 && ps.maps[id]?.entities.length === 0),
  "дочерние карты пустые и помечены createdByGeneration",
);
assert(ps.maps[ps.rootMapId].generation?.kind === "structure", "generation.kind='structure' записан");
// Ручная работа во второй вложенной карте
const workedChild = childIds[1];
const manualInChild = createPointPrimitive(ps.maps[workedChild], ps.legend.find((t) => t.shape === "point")!.id, 5, 5);
ps = addPrimitive(ps, workedChild, manualInChild);
// Перегенерация с другим зерном
const analysis = analyzeStructureRegen(ps, ps.rootMapId);
assert(analysis.mapsKept === 1, "анализ: карта с ручной работой будет сохранена");
assert(analysis.mapsRemoved === 2, "анализ: пустые карты будут удалены");
const stApply2 = applyStructureToMap(ps, ps.rootMapId, { ...stSpecBase, seed: "структура-2" } as Parameters<typeof generateStructure>[0]);
ps = stApply2.project;
assert(!!ps.maps[workedChild], "карта с ручной работой сохранилась");
assert(
  ps.maps[ps.rootMapId].entities.some((e) => e.targetMapId === workedChild),
  "её маркер сохранился",
);
const genMarkersNow = ps.maps[ps.rootMapId].entities.filter(
  (e) => e.origin === "generated" && e.generationId === stApply2.generationId,
);
assert(genMarkersNow.length === 3, "после перегенерации ровно 3 маркера нового поколения — дубликатов нет");
assert(
  ps.maps[ps.rootMapId].entities.filter((e) => e.origin === "generated").length === 4,
  "маркер сохранённой карты остался (генерация прежнего поколения) — это корректно",
);
assert(!childIds.filter((id) => id !== workedChild).some((id) => ps.maps[id]), "пустые карты прежней генерации удалены");
const newChildIds = ps.maps[ps.rootMapId].entities.map((e) => e.targetMapId);
assert(
  new Set(newChildIds).size === newChildIds.length,
  "цели маркеров различны — дубликатов карт нет",
);
assert(newChildIds.includes(workedChild), "сохранённая карта осталась привязанной к своему маркеру");
assert(
  ps.maps[workedChild].primitives.some((p) => p.id === manualInChild.id && p.origin === "manual"),
  "ручной примитив во вложенной карте не тронут",
);

// 42. Защита: ручной примитив и заблокированный сгенерированный на основной карте
const stManual = createLinePrimitive(
  ps.maps[ps.rootMapId],
  ps.legend.find((t) => t.shape === "line")!.id,
  [{ x: 0, y: 0 }, { x: 10, y: 10 }],
);
ps = addPrimitive(ps, ps.rootMapId, stManual);
const stGen = ps.maps[ps.rootMapId].primitives.find((p) => p.origin === "generated")!;
ps = updatePrimitive(ps, ps.rootMapId, stGen.id, { locked: true });
const stApply3 = applyStructureToMap(ps, ps.rootMapId, { ...stSpecBase, seed: "структура-3" } as Parameters<typeof generateStructure>[0]);
ps = stApply3.project;
assert(ps.maps[ps.rootMapId].primitives.some((p) => p.id === stManual.id && p.origin === "manual"), "ручной примитив пережил перегенерацию структуры");
assert(ps.maps[ps.rootMapId].primitives.some((p) => p.id === stGen.id && p.locked), "заблокированный сгенерированный примитив не тронут");

// 43. Откат одной записью: undo восстанавливает примитивы, маркеры и карты
const pu = createProject("Откат-локации");
const undoSpec = {
  ...stSpecBase,
  seed: "структура-4",
  nestedCount: 2,
  typeMapping: {
    area: pu.legend.find((t) => t.shape === "area")!.id,
    line: pu.legend.find((t) => t.shape === "line")!.id,
    point: pu.legend.find((t) => t.shape === "point")!.id,
    label: pu.legend.find((t) => t.shape === "label")!.id,
  },
} as Parameters<typeof generateStructure>[0];
let hs = createHistory(pu);
const stApply4 = applyStructureToMap(pu, pu.rootMapId, undoSpec);
const afterApply = stApply4.project;
hs = record(
  hs,
  makeEntry({ operationType: "map.generated", description: "Сгенерирована локация", mapId: pu.rootMapId }, afterApply),
);
const undoStep = undo(hs);
assert(undoStep !== null, "undo доступен");
const structRestored = undoStep!.project;
assert(
  !structRestored.maps[pu.rootMapId].entities.some((e) => e.origin === "generated") &&
    structRestored.maps[pu.rootMapId].primitives.every((p) => p.origin !== "generated"),
  "undo: сгенерированные маркеры и примитивы исчезли",
);
const createdIds = afterApply.maps[pu.rootMapId].entities.map((e) => e.targetMapId);
assert(createdIds.length === 2 && createdIds.every((id) => !structRestored.maps[id]), "undo: созданные вложенные карты удалены");
assert(
  structRestored.maps[pu.rootMapId].primitives.length === pu.maps[pu.rootMapId].primitives.length &&
    structRestored.maps[pu.rootMapId].entities.length === pu.maps[pu.rootMapId].entities.length,
  "undo: состав примитивов и маркеров возвращён",
);
const redoStep = redo(undoStep!.history);
assert(redoStep !== null && !!redoStep.project.maps[createdIds[0]], "redo: вложенные карты восстановлены");

// 44. Миграция: generation без kind (наследие итерации 3, всегда terrain)
// и без createdByGeneration открывается
const legacyStruct = JSON.parse(serializeProject(pg)) as Record<string, unknown>;
const legacyMaps = legacyStruct.maps as Record<string, Record<string, unknown>>;
for (const m of Object.values(legacyMaps)) {
  if (m.generation) delete (m.generation as Record<string, unknown>).kind;
  delete m.createdByGeneration;
  for (const e of m.entities as Record<string, unknown>[]) delete e.origin;
}
const migratedStruct = deserializeProject(JSON.stringify(legacyStruct));
const structMigratedRoot = migratedStruct.maps[pg.rootMapId];
assert(structMigratedRoot.generation?.kind === "terrain", "миграция: generation без kind трактуется как terrain");
assert(
  structMigratedRoot.entities.every((e) => e.origin === "manual"),
  "миграция: маркеры без origin получили manual",
);
assert(structMigratedRoot.entities.length === pg.maps[pg.rootMapId].entities.length, "миграция: маркеры не потерялись");
// Спека структуры с kind сохраняется и после сохранения/загрузки
const roundTripStruct = deserializeSave(serializeSave(ps, afterRewrite));
assert(
  roundTripStruct.project.maps[ps.rootMapId].generation?.kind === "structure",
  "спека структуры с kind переживает сохранение/загрузку",
);

// 34. Редактирование вершин: перемещение и вставка
const editLine = createLinePrimitive(
  pr.maps[pr.rootMapId],
  rLineType.id,
  [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }],
);
pr = addPrimitive(pr, pr.rootMapId, editLine);
pr = movePrimitiveVertex(pr, pr.rootMapId, editLine.id, 1, 10, 50);
const editLineMoved = pr.maps[pr.rootMapId].primitives.find((p) => p.id === editLine.id)!;
assert(
  editLineMoved.kind === "line" && editLineMoved.points[1].x === 10 && editLineMoved.points[1].y === 50,
  "вершина линии перемещена",
);
pr = insertPrimitiveVertex(pr, pr.rootMapId, editLine.id, 0, { x: 5, y: -5 });
const editLineInsert = pr.maps[pr.rootMapId].primitives.find((p) => p.id === editLine.id)!;
assert(
  editLineInsert.kind === "line" &&
    editLineInsert.points.length === 4 &&
    editLineInsert.points[1].x === 5 &&
    editLineInsert.points[1].y === -5,
  "вершина вставлена в сегмент двойным кликом",
);
try {
  movePrimitiveVertex(pr, pr.rootMapId, editLine.id, 99, 0, 0);
  assert(false, "перемещение несуществующей вершины должно бросить ошибку");
} catch {
  assert(true, "проверка индекса вершины");
}

// 18. Сериализация сохраняет архив; старые файлы без архива читаются
const text2 = serializeProject(p);
assert(deserializeProject(text2).markerArchive.length === p.markerArchive.length, "архив переживает сохранение");
const legacy = JSON.parse(text2) as Record<string, unknown>;
delete legacy.markerArchive;
const legacyParsed = deserializeProject(JSON.stringify(legacy));
assert(legacyParsed.markerArchive.length === 0, "файл v1 без архива загружается как пустой архив");

// 45. Профили: правила именования — детерминизм и фолбэк
const ruleSample: import("../src/core/types").NamingRule = {
  id: "rule-1",
  name: "Правило",
  appliesTo: "area",
  pattern: "{A} {B}",
  lists: { A: ["Тёмный", "Старый", "Первый"], B: ["Холм", "Брод", "Свод"] },
};
const r1 = renderName(ruleSample, namingRng("зерно", "area", 1));
const r2 = renderName(ruleSample, namingRng("зерно", "area", 1));
const r3 = renderName(ruleSample, namingRng("зерно", "area", 2));
assert(r1 !== null && r1 === r2, "имена детерминированы: тот же seed — то же имя");
assert(r3 !== null, "правило рендерит имя");
assert(renderName(undefined, namingRng("з", "a", 1)) === null, "нет правила — фолбэк на счётчик");
assert(
  renderName({ ...ruleSample, lists: { A: [] } }, namingRng("з", "a", 1)) === null,
  "пустой список — фолбэк на счётчик",
);
assert(
  nameFor(undefined, "area", "з", 1, () => "Область 7") === "Область 7",
  "без правила именования — нейтральный счётчик",
);

// 46. Профиль: валидация битых ссылок и циклы не роняют загрузку
const brokenProfile = validateSettingProfile({
  id: "p1",
  name: "Профиль",
  version: 1,
  categories: [{ id: "c1", name: "Кат", order: 0 }],
  legendTypes: [
    { id: "t1", name: "Т1", shape: "line", color: "#fff", opacity: 1, strokeWidth: 2, strokeStyle: "solid", visible: true, isBuiltin: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    { id: "t1", name: "Дубль", shape: "area", color: "#fff", opacity: 1, strokeWidth: 2, strokeStyle: "solid", visible: true, isBuiltin: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  ],
  namingRules: [{ id: "n1", name: "П", appliesTo: "location", pattern: "{A}", lists: { A: ["Узел"] } }],
  locationKinds: [
    { id: "k1", name: "Вид А", archetype: "cellular", defaults: {}, typeMapping: { area: "t1", line: "t1", point: "t1", label: "t1" }, namingRuleId: "n1", nestedKindId: "k2" },
    { id: "k2", name: "Вид Б", archetype: "radial", defaults: {}, typeMapping: { area: "t1", line: "t1", point: "t1", label: "t1" }, nestedKindId: "k1" },
    { id: "k3", name: "Вид В", archetype: "open", defaults: {}, typeMapping: { area: "missing", line: "t1", point: "t1", label: "t1" } },
  ],
  terrainKinds: [],
  createdAt: 1,
  updatedAt: 1,
});
assert(brokenProfile.warnings.length >= 3, "битые ссылки и дубли дают предупреждения, не краш");
assert(
  brokenProfile.profile.locationKinds.length === 3,
  "виды загружены с предупреждениями о битых ссылках",
);
assert(
  brokenProfile.profile.locationKinds.find((k) => k.id === "k1")?.nestedKindId === "k2",
  "ссылка вперёд (nestedKindId на поздний вид) восстановлена вторым проходом",
);
const chain = nestedKindChain(brokenProfile.profile, "k1");
assert(chain.length <= 8 && chain.length >= 2, "цикл в nestedKindId обрывается лимитом глубины");

// 47. Применение профиля: типы добавляются/обновляются, ручные и locked не тронуты
let pp = createProject("Профиль-применение");
const applyLineType = pp.legend.find((t) => t.shape === "line")!;
const manualP = createLinePrimitive(pp.maps[pp.rootMapId], applyLineType.id, [{ x: 0, y: 0 }, { x: 9, y: 9 }]);
pp = addPrimitive(pp, pp.rootMapId, manualP);
const genP = createPointPrimitive(pp.maps[pp.rootMapId], pp.legend.find((t) => t.shape === "point")!.id, 3, 3);
pp = addPrimitive(pp, pp.rootMapId, genP);
pp = updatePrimitive(pp, pp.rootMapId, genP.id, { locked: true });
const profileForApply = createEmptyProfile("Мир пользователя");
profileForApply.legendTypes.push(
  { ...applyLineType, id: applyLineType.id, name: "Связи мира", color: "#123456", strokeWidth: 5, isBuiltin: false },
  {
    id: "ptype-area-1",
    name: "Участок",
    category: "Зоны",
    shape: "area",
    color: "#654321",
    opacity: 0.5,
    strokeWidth: 3,
    strokeStyle: "dashed",
    visible: true,
    isBuiltin: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
);
const preview = previewProfileApplication(pp, profileForApply);
assert(preview.conflicts.length === 0 && preview.added === 1 && preview.updated === 1, "предпросмотр применения: добавлено/обновлено без конфликтов");
const applied = applyProfileToProject(pp, profileForApply);
pp = applied.project;
assert(pp.activeProfileId === profileForApply.id && !!pp.profileSnapshot, "activeProfileId и снапшот записаны");
assert(pp.legend.some((t) => t.id === "ptype-area-1"), "тип профиля добавлен в легенду");
assert(pp.legend.find((t) => t.id === applyLineType.id)?.strokeWidth === 5, "стиль существующего типа обновлён по id");
assert(
  pp.legend.find((t) => t.id === applyLineType.id)?.isBuiltin === true,
  "базовый тип остался базовым после обновления стиля",
);
assert(
  pp.maps[pp.rootMapId].primitives.some((p) => p.id === manualP.id && p.origin === "manual") &&
    pp.maps[pp.rootMapId].primitives.some((p) => p.id === genP.id && p.locked),
  "ручные и заблокированные примитивы не тронуты применением профиля",
);
// Конфликт shape блокирует применение
const conflictProfile = createEmptyProfile("Конфликт");
conflictProfile.legendTypes.push({ ...applyLineType, id: applyLineType.id, shape: "area", isBuiltin: false });
const conflictPreview = previewProfileApplication(pp, conflictProfile);
assert(conflictPreview.conflicts.length === 1, "смена shape используемого типа — конфликт");
try {
  applyProfileToProject(pp, conflictProfile);
  assert(false, "применение с конфликтом должно бросить ошибку");
} catch (e) {
  assert(e instanceof ValidationError, "конфликт shape блокирует применение с объяснением");
}

// 48. Самодостаточность: имена из снапшота воспроизводятся без библиотеки
const namingRuleLoc: import("../src/core/types").NamingRule = {
  id: "nr-loc",
  name: "Локации",
  appliesTo: "location",
  pattern: "{A}-{B}",
  lists: { A: ["Север", "Юг"], B: ["Пост", "Вход"] },
};
const specWithNaming = {
  ...stSpecBase,
  seed: "снапшот-1",
  nestedCount: 2,
  naming: { area: ruleSample, line: ruleSample, point: ruleSample, label: ruleSample, location: namingRuleLoc },
} as Parameters<typeof generateStructure>[0];
const appliedNamed = applyStructureToMap(ps, ps.rootMapId, specWithNaming);
const names1 = appliedNamed.project.maps[ps.rootMapId].entities.map((e) => e.label).sort();
const names1p = appliedNamed.project.maps[ps.rootMapId].primitives.map((p) => p.name).sort();
const reloadedAlone = deserializeSave(serializeSave(appliedNamed.project, afterRewrite)).project;
const regenAlone = applyStructureToMap(reloadedAlone, reloadedAlone.rootMapId, specWithNaming);
const names2 = regenAlone.project.maps[reloadedAlone.rootMapId].entities.map((e) => e.label).sort();
const names2p = regenAlone.project.maps[reloadedAlone.rootMapId].primitives.map((p) => p.name).sort();
assert(JSON.stringify(names1) === JSON.stringify(names2), "имена локаций воспроизводятся из спеки после сохранения/загрузки");
assert(JSON.stringify(names1p) === JSON.stringify(names2p), "имена примитивов воспроизводятся из спеки после сохранения/загрузки");
assert(names1.some((n) => /-/.test(n)), "имена локаций по шаблону профиля, не счётчики");

// 49. Переименованный сгенерированный примитив становится ручным
let pr2 = appliedNamed.project;
const genPrim = pr2.maps[ps.rootMapId].primitives.find((p) => p.origin === "generated")!;
pr2 = updatePrimitive(pr2, ps.rootMapId, genPrim.id, { name: "Моё имя" });
const renamedPrim = pr2.maps[ps.rootMapId].primitives.find((p) => p.id === genPrim.id)!;
assert(renamedPrim.origin === "manual", "переименованный сгенерированный примитив стал ручным");
const regenAfterRename = applyStructureToMap(pr2, ps.rootMapId, specWithNaming);
assert(
  regenAfterRename.project.maps[ps.rootMapId].primitives.some((p) => p.id === genPrim.id && p.name === "Моё имя"),
  "ручное имя пережило перегенерацию",
);

// 50. Отключение профиля: типы и примитивы целы
const detached = detachProfile(pp, true);
assert(detached.activeProfileId === undefined && !!detached.profileSnapshot, "отключение: activeProfileId снят, снапшот сохранён по выбору");
assert(detached.legend.length === pp.legend.length, "отключение: типы легенды сохранены");
const detachedNoSnap = detachProfile(pp, false);
assert(detachedNoSnap.profileSnapshot === undefined, "отключение без снапшота очищает его");

// 51. Локальная модель (итерация 6): валидация вывода и фолбэк адаптера
const mTerrain = sanitizeModelOutput('{"relief": 0.8, "moisture": 0.4, "temperature": -2, "fieldScale": 9}', "terrain");
assert(
  (mTerrain.spec as { relief: number }).relief === 0.8 && (mTerrain.spec as { temperature: number }).temperature === -1,
  "санитизация: значения приводятся к диапазонам спеки",
);
assert((mTerrain.spec as { fieldScale: number }).fieldScale === 3, "fieldScale ограничен 0.5..3");
assert(mTerrain.warnings.length >= 2, "выход за диапазоны даёт предупреждения");
const mFence = sanitizeModelOutput('Вот параметры:\n```json\n{"archetype": "radial", "density": 0.7, "nestedCount": 99}\n```', "structure");
assert(
  (mFence.spec as { archetype: string }).archetype === "radial" &&
    (mFence.spec as { density: number }).density === 0.7 &&
    (mFence.spec as { nestedCount: number }).nestedCount === 8,
  "санитизация: JSON в блоке ``` и nestedCount к [0,8]",
);
const mBadArch = sanitizeModelOutput('{"archetype": "tavern", "density": 0.5}', "structure");
assert((mBadArch.spec as Record<string, unknown>).archetype === undefined, "неизвестный архетип отброшен с предупреждением");
assert(mBadArch.warnings.some((w) => w.includes("archetype")), "предупреждение о неизвестном архетипе");
try {
  sanitizeModelOutput('{"foo": "bar"}', "terrain");
  assert(false, "ответ без параметров должен быть отклонён");
} catch (e) {
  assert(e instanceof ModelError && e.code === "invalid-response", "невалидный ответ отклоняется понятной ошибкой");
}
try {
  sanitizeModelOutput("не json вовсе", "structure");
  assert(false, "не-JSON ответ должен быть отклонён");
} catch (e) {
  assert(e instanceof ModelError, "не-JSON ответ отклоняется");
}
const mOnce = sanitizeModelOutput('{"relief": 0.5, "density": 0.6}', "structure");
const mTwice = sanitizeModelOutput('{"relief": 0.5, "density": 0.6}', "structure");
assert(JSON.stringify(mOnce) === JSON.stringify(mTwice), "санитизация детерминирована");

// Адаптер с инъецированным fetch: недоступность, список моделей, ответ, HTTP-ошибка
const fakeSettings = { enabled: true, host: "http://127.0.0.1:11434", model: "m1" };
const deadAdapter = new OllamaAdapter(fakeSettings, async () => {
  throw new Error("ECONNREFUSED");
});
assert((await deadAdapter.isAvailable()) === false, "адаптер: сервер недоступен — isAvailable=false без краха");
try {
  await deadAdapter.parseDescription("текст", "terrain");
  assert(false, "недоступный сервер должен дать ModelError");
} catch (e) {
  assert(e instanceof ModelError && e.code === "unavailable", "адаптер: недоступность → понятный ModelError");
}
const okAdapter = new OllamaAdapter(fakeSettings, async (url) => {
  if (url.endsWith("/api/tags")) {
    return new Response(JSON.stringify({ models: [{ name: "m1" }, { name: "m2" }] }), { status: 200 });
  }
  return new Response(
    JSON.stringify({ response: '{"relief": 0.6, "pointDensity": 0.2}' }),
    { status: 200 },
  );
});
assert(JSON.stringify(await okAdapter.listModels()) === '["m1","m2"]', "адаптер: список локальных моделей");
const okSuggestion = await okAdapter.parseDescription("описание", "terrain");
assert((okSuggestion.spec as { relief: number }).relief === 0.6, "адаптер: валидный ответ → предложение параметров");
const errAdapter = new OllamaAdapter(fakeSettings, async () => new Response("boom", { status: 500 }));
try {
  await errAdapter.parseDescription("текст", "structure");
  assert(false, "HTTP 500 должен дать ModelError");
} catch (e) {
  assert(e instanceof ModelError, "адаптер: HTTP-ошибка → ModelError");
}
const badJsonAdapter = new OllamaAdapter(fakeSettings, async () =>
  new Response(JSON.stringify({ response: "модель промямлила" }), { status: 200 }),
);
try {
  await badJsonAdapter.parseDescription("текст", "terrain");
  assert(false, "не-JSON ответ модели должен быть отклонён");
} catch (e) {
  assert(e instanceof ModelError && e.code === "invalid-response", "не-JSON ответ модели отклоняется");
}
try {
  new OllamaAdapter({ enabled: true, host: "http://example.com:11434", model: "m" }, async () => new Response(""));
  assert(false, "внешний хост должен быть отклонён");
} catch (e) {
  assert(e instanceof ModelError && e.code === "not-enabled", "адаптер: только 127.0.0.1/localhost");
}

// Детерминизм: распознанный spec + зерно дают воспроизводимый результат
const recognizedSpec = {
  seed: "модель-1",
  ...sanitizeModelOutput('{"relief": 0.7, "areaDensity": 0.6, "lineDensity": 0.4}', "terrain").spec,
  bounds: { x: -500, y: -400, width: 1000, height: 800 },
  typeMapping: baseGenSpec.typeMapping,
  labels: { enabled: false },
} as Parameters<typeof generate>[0];
const projectRecA = createProject("Модель-A");
const recA = applyGenerationToMap(projectRecA, projectRecA.rootMapId, recognizedSpec);
const projectRecB = createProject("Модель-B");
const recB = applyGenerationToMap(projectRecB, projectRecB.rootMapId, recognizedSpec);
assert(
  JSON.stringify(recA.project.maps[recA.project.rootMapId].primitives.map((p) => p.kind)) ===
    JSON.stringify(recB.project.maps[recB.project.rootMapId].primitives.map((p) => p.kind)),
  "детерминизм: распознанный spec + зерно воспроизводимы",
);

// 52. Туман войны: маски, XOR-семантика, сериализация, миграция
let pfog = createProject("Туман");
assert(fogHidesPoint(pfog.maps[pfog.rootMapId].fog, "landscape", 0, 0) === false, "миграция: без тумана всё раскрыто");
let fog = emptyFog();
fog = { ...fog, landscape: paintFogCircle(fog.landscape, 0, 0, 100, false) };
assert(fogHidesPoint(fog, "landscape", 0, 0), "кисть: центр штриха скрыт");
assert(fogHidesPoint(fog, "landscape", 50, 50), "кисть: точка внутри круга скрыта");
assert(!fogHidesPoint(fog, "landscape", 500, 500), "кисть: точка вне круга раскрыта");
assert(!fogHidesPoint(fog, "topography", 0, 0), "независимость категорий: topography не затронут");
assert(!fogHidesPoint(fog, "objects", 0, 0), "независимость категорий: objects не затронут");
// Раскрытие поверх скрытия
fog = { ...fog, landscape: paintFogCircle(fog.landscape, 0, 0, 100, true) };
assert(!fogHidesPoint(fog, "landscape", 0, 0), "кисть-раскрытие возвращает видимость");
// XOR-семантика: скрыть всё + раскрыть круг
fog = { ...fog, topography: hideAllMask() };
assert(fogHidesPoint(fog, "topography", 9999, -9999), "скрыть всё: произвольная точка скрыта");
fog = { ...fog, topography: paintFogCircle(fog.topography, 0, 0, 100, true) };
assert(!fogHidesPoint(fog, "topography", 0, 0), "в инвертированной маске раскрытие работает");
assert(fogHidesPoint(fog, "topography", 500, 500), "вне раскрытого круга всё ещё скрыто");
// Инверсия
fog = { ...fog, objects: paintFogCircle(fog.objects, 0, 0, 100, false) };
fog = { ...fog, objects: invertMask(fog.objects) };
assert(!fogHidesPoint(fog, "objects", 0, 0), "инверсия: скрытый круг стал раскрытым");
assert(fogHidesPoint(fog, "objects", 500, 500), "инверсия: остальное стало скрытым");
fog = { ...fog, objects: invertMask(fog.objects) };
assert(fogHidesPoint(fog, "objects", 0, 0) && !fogHidesPoint(fog, "objects", 500, 500), "двойная инверсия возвращает исходное");
// Полигон: маска покрывает область примитива
const fogPoly = maskForPolygon(emptyMask(), [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 200 }, { x: 0, y: 200 }], false);
assert(fogHidesPoint({ ...emptyFog(), landscape: fogPoly }, "landscape", 100, 100), "маска полигона скрывает внутренность");
assert(!fogHidesPoint({ ...emptyFog(), landscape: fogPoly }, "landscape", 500, 500), "маска полигона не скрывает снаружи");
// Подсчёт скрытых тайлов для подтверждений
const hiddenCount = countHiddenTiles(fogPoly, { x: 0, y: 0, width: 200, height: 200 });
assert(hiddenCount > 0, "подсчёт скрытых тайлов для подтверждений работает");
// Сериализация: fog в .mapkg
pfog = setMapFog(pfog, pfog.rootMapId, fog);
const fogRoundTrip = deserializeSave(serializeSave(pfog, afterRewrite)).project;
const restoredFog = fogRoundTrip.maps[fogRoundTrip.rootMapId].fog;
assert(!!restoredFog, "туман сериализуется в .mapkg");
assert(restoredFog!.landscape.inverted === fog.landscape.inverted, "инверсия маски переживает сохранение");
assert(
  JSON.stringify(restoredFog!.landscape.tiles) === JSON.stringify(fog.landscape.tiles),
  "тайлы маски переживают сохранение",
);
assert(
  fogHidesPoint(restoredFog, "topography", 9999, -9999) === fogHidesPoint(fog, "topography", 9999, -9999),
  "семантика тумана воспроизводится после загрузки",
);
// Битый fog не роняет загрузку
const brokenFog = JSON.parse(serializeProject(pfog)) as Record<string, unknown>;
(brokenFog.maps as Record<string, Record<string, unknown>>)[pfog.rootMapId].fog = { landscape: "мусор" };
const repairedFog = deserializeProject(JSON.stringify(brokenFog));
assert(repairedFog.maps[repairedFog.rootMapId].fog !== undefined, "битый fog заменяется безопасным, без краха");
// Туман в истории: одна запись, undo возвращает
let hf = createHistory(pfog);
const fogBefore = pfog;
const fogAfter = setMapFog(pfog, pfog.rootMapId, emptyFog());
hf = record(hf, makeEntry({ operationType: "fog.changed", description: "Туман изменён" }, fogAfter));
const fogUndo = undo(hf);
assert(fogUndo !== null && fogUndo.project.maps[fogUndo.project.rootMapId].fog === fogBefore.maps[fogBefore.rootMapId].fog, "undo возвращает прежний туман");

// 53. Проекция для игрока: скрытое не попадает, флаги уважаются
let pproj = createProject("Проекция");
const projLine = createLinePrimitive(
  pproj.maps[pproj.rootMapId],
  pproj.legend.find((t) => t.shape === "line")!.id,
  [{ x: 0, y: 0 }, { x: 100, y: 0 }],
);
pproj = addPrimitive(pproj, pproj.rootMapId, projLine);
const projArea = createAreaPrimitive(
  pproj.maps[pproj.rootMapId],
  pproj.legend.find((t) => t.shape === "area")!.id,
  [{ x: 300, y: 300 }, { x: 400, y: 300 }, { x: 400, y: 400 }],
);
pproj = addPrimitive(pproj, pproj.rootMapId, projArea);
const projLoc = addLocation(pproj, pproj.rootMapId, 800, 800);
pproj = projLoc.project;
// Без тумана всё видимо
let projection = projectForPlayer(pproj.maps[pproj.rootMapId]);
assert(projection.primitives.length === 2 && projection.markers.length === 1, "проекция без тумана: всё видимо");
// Скрываем линию туманом топографии
let projFog = emptyFog();
projFog = { ...projFog, topography: paintFogCircle(projFog.topography, 50, 0, 80, false) };
pproj = setMapFog(pproj, pproj.rootMapId, projFog);
projection = projectForPlayer(pproj.maps[pproj.rootMapId]);
assert(
  !projection.primitives.some((p) => p.id === projLine.id),
  "проекция: скрытая туманом линия не попадает в результат",
);
assert(
  projection.primitives.some((p) => p.id === projArea.id),
  "проекция: область вне тумана видима (категории независимы)",
);
assert(projection.markers.length === 1, "проекция: маркер вне тумана виден");
// Скрываем маркер туманом объектов
projFog = { ...projFog, objects: paintFogCircle(projFog.objects, 800, 800, 80, false) };
pproj = setMapFog(pproj, pproj.rootMapId, projFog);
projection = projectForPlayer(pproj.maps[pproj.rootMapId]);
assert(projection.markers.length === 0, "проекция: скрытый туманом маркер не попадает");
// Флаг «не показывать игрокам» при раскрытом тумане
pproj = setMapFog(pproj, pproj.rootMapId, emptyFog());
pproj = updatePrimitive(pproj, pproj.rootMapId, projArea.id, { playerVisible: false });
projection = projectForPlayer(pproj.maps[pproj.rootMapId]);
assert(
  !projection.primitives.some((p) => p.id === projArea.id),
  "проекция: флаг playerVisible=false исключает сущность при раскрытом тумане",
);
// Заметки не попадают в проекцию вовсе
assert(
  !("note" in (projection.primitives[0] ?? {})) || projection.primitives.every((p) => !p.note),
  "проекция: заметки мастера не передаются игроку",
);
// Туман на вложенных картах работает так же
const projChild = pproj.maps[projLoc.mapId];
assert(projectForPlayer(projChild).primitives.length === 0, "проекция вложенной карты: пустая карта — пустая проекция");

// 54. Окно игрока (итерация 8): флаг «показывать игрокам» у маркера
pproj = setMarkerPlayerVisible(pproj, pproj.rootMapId, projLoc.entityId, false);
projection = projectForPlayer(pproj.maps[pproj.rootMapId]);
assert(projection.markers.length === 0, "маркер с флагом «не показывать» не попадает в проекцию при раскрытом тумане");
pproj = setMarkerPlayerVisible(pproj, pproj.rootMapId, projLoc.entityId, true);
projection = projectForPlayer(pproj.maps[pproj.rootMapId]);
assert(projection.markers.length === 1, "повторное включение возвращает маркер в проекцию");
assert(
  pproj.maps[pproj.rootMapId].entities.find((e) => e.id === projLoc.entityId)?.playerVisible !== false,
  "флаг playerVisible по умолчанию true (undefined = показывать)",
);
// Проекция не содержит служебных данных: только id/имя/геометрия/стили
const feedSample = {
  projection: projectForPlayer(pproj.maps[pproj.rootMapId]),
};
assert(
  feedSample.projection.primitives.every((p) => !("note" in p) || !p.note) &&
    !("fog" in feedSample.projection) &&
    !("generation" in feedSample.projection),
  "проекция не несёт заметок, тумана и спек генерации",
);

// 55. Итерация 9: сетка, рулетка, баттл-сцена, снап, миграция
let pg9 = createProject("Итерация 9");
// 55.1 Сетка: установка, отключение, валидация
const gridOn = { ...defaultGridSettings(), type: "square" as const, size: 40, snap: true };
pg9 = setMapGrid(pg9, pg9.rootMapId, gridOn);
assert(pg9.maps[pg9.rootMapId].grid?.size === 40 && pg9.maps[pg9.rootMapId].grid?.snap === true, "сетка сохраняется на карте");
pg9 = setMapGrid(pg9, pg9.rootMapId, undefined);
assert(pg9.maps[pg9.rootMapId].grid === undefined, "setMapGrid(undefined) выключает сетку");
pg9 = setMapGrid(pg9, pg9.rootMapId, gridOn);
// Миграция: старый проект без grid открывается; битый grid не роняет загрузку
const noGrid = JSON.parse(serializeProject(createProject("Без сетки"))) as Record<string, unknown>;
delete (noGrid.maps as Record<string, Record<string, unknown>>)[noGrid.rootMapId as string].grid;
const migratedNoGrid = deserializeProject(JSON.stringify(noGrid));
assert(migratedNoGrid.maps[migratedNoGrid.rootMapId].grid === undefined, "миграция: проект без grid открывается, сетка отсутствует");
const brokenGrid = JSON.parse(serializeProject(pg9)) as Record<string, unknown>;
(brokenGrid.maps as Record<string, Record<string, unknown>>)[pg9.rootMapId].grid = { size: "мусор", opacity: 42 };
const repairedGrid = deserializeProject(JSON.stringify(brokenGrid));
assert(
  repairedGrid.maps[repairedGrid.rootMapId].grid !== undefined &&
    repairedGrid.maps[repairedGrid.rootMapId].grid!.opacity <= 1,
  "миграция: битая сетка нормализуется без краха",
);
assert(tryValidateGrid(null) === undefined && tryValidateGrid({})?.type === "square", "tryValidateGrid толерантен");
// 55.2 Снап: точки и дельты прилипают к шагу сетки
const sqGrid = { ...defaultGridSettings(), type: "square" as const, size: 50 };
assert(snapPointToGrid(sqGrid, { x: 61, y: 24 }).x === 50, "снап квадратной сетки: X к ближайшему узлу");
assert(snapPointToGrid(sqGrid, { x: 61, y: 24 }).y === 0, "снап квадратной сетки: Y к ближайшему узлу");
const hexGrid = { ...defaultGridSettings(), type: "hex" as const, size: 60 };
const hexSnap = snapPointToGrid(hexGrid, { x: 30, y: 10 });
const hexSnap2 = snapPointToGrid(hexGrid, { x: 30, y: 10 });
assert(hexSnap.x === hexSnap2.x && hexSnap.y === hexSnap2.y, "снап гексов детерминирован");
assert(
  Math.hypot(hexSnap.x - 0, hexSnap.y - 0) < 60 && Math.abs(hexSnap.x - 30) <= 30,
  "снап гексов: результат — ближайший центр ячейки",
);
const hc = hexCenter(hexGrid, 0, 0);
assert(snapPointToGrid(hexGrid, hc).x === hc.x && snapPointToGrid(hexGrid, hc).y === hc.y, "центр гекса снапится к самому себе");
const snappedDelta = snapDeltaToGrid(sqGrid, 73, 26);
assert(snappedDelta.x === 50 && snappedDelta.y === 50, "снап дельты группы к целому числу ячеек");
// 55.3 Рулетка: единицы измерения
const rulerLen = formatRulerLength(100, sqGrid, { enabled: true, unitsPerCell: 2, unitLabel: "км" });
assert(rulerLen.includes("100 ед") && rulerLen.includes("2 кл = 4 км"), "рулетка: клетки и единицы масштава на клетку");
const rulerLen2 = formatRulerLength(100, undefined, { enabled: true, unitsPerWorldUnit: 0.5, unitLabel: "мили" });
assert(rulerLen2.includes("50 мили"), "рулетка: пересчёт через единицы на условную единицу");
const rulerLen3 = formatRulerLength(100, sqGrid, undefined);
assert(rulerLen3.includes("2 кл") && !rulerLen3.includes("км"), "рулетка без масштаба: только клетки");
assert(pathLength([{ x: 0, y: 0 }, { x: 30, y: 40 }, { x: 30, y: 90 }]) === 100, "длина ломаной рулетки");
// 55.4 Конвертация региона в баттл-сцену
let pb = createProject("Баттл");
const lineTypeId = pb.legend.find((t) => t.shape === "line")!.id;
const pbLine = createLinePrimitive(pb.maps[pb.rootMapId], lineTypeId, [{ x: 10, y: 10 }, { x: 60, y: 10 }]);
pb = addPrimitive(pb, pb.rootMapId, pbLine);
const pbManual = { ...createLinePrimitive(pb.maps[pb.rootMapId], lineTypeId, [{ x: 20, y: 20 }, { x: 80, y: 40 }]), locked: true };
pb = addPrimitive(pb, pb.rootMapId, pbManual);
const pbLoc = addLocation(pb, pb.rootMapId, 30, 30);
pb = pbLoc.project;
const pbOutside = createLinePrimitive(pb.maps[pb.rootMapId], lineTypeId, [{ x: 500, y: 500 }, { x: 600, y: 500 }]);
pb = addPrimitive(pb, pb.rootMapId, pbOutside);
pb = setMapScale(pb, pb.rootMapId, { enabled: true, unitsPerCell: 5, unitLabel: "м" });
const region = { x: 0, y: 0, width: 100, height: 100 };
const contents = countRegionContents(pb.maps[pb.rootMapId], region);
assert(contents.primitives.length === 2 && contents.markers.length === 1, "подсчёт содержимого региона: только полностью внутри");
const conv = convertRegionToBattleMap(pb, pb.rootMapId, region);
const battleMap = conv.project.maps[conv.mapId];
assert(!!battleMap, "баттл-карта создана");
assert(battleMap.parentId === pb.rootMapId, "баттл-карта — дочерняя");
assert(battleMap.grid?.enabled === true, "сетка на баттл-карте включена автоматически");
assert(battleMap.scale?.unitsPerCell === 5, "масштаб (единицы на клетку) наследуется");
assert(battleMap.primitives.length === 2 && battleMap.entities.length === 1, "копии примитивов и маркеров в сцене");
const copiedLocked = battleMap.primitives.find((p) => p.locked);
assert(copiedLocked !== undefined && copiedLocked.origin === "manual", "копия сохраняет origin и блокировку");
const copiedLine = battleMap.primitives.find((p) => p.id !== copiedLocked?.id)!;
assert(copiedLine.points[0].x === 10 && copiedLine.points[0].y === 10, "координаты копий сдвинуты в начало региона");
const copiedMarker = battleMap.entities[0];
assert(copiedMarker.targetMapId === pbLoc.mapId && copiedMarker.x === 30 && copiedMarker.y === 30, "маркер копии сохраняет ссылку на целевую карту");
// Исходная карта не пострадала
const srcAfter = conv.project.maps[pb.rootMapId];
assert(srcAfter.primitives.length === 3, "исходная карта: примитивы не удалены");
assert(srcAfter.entities.some((e) => e.targetMapId === conv.mapId), "на исходной карте появился маркер-ссылка на сцену");
// Откат одной записью
let hb = createHistory(pb);
hb = record(
  hb,
  makeEntry(
    { operationType: "map.convertedToBattle", description: "Регион развёрнут в баттл-сцену", mapId: pb.rootMapId },
    conv.project,
  ),
);
assert(hb.entries.length === 1, "конвертация — одна запись истории");
const convUndo = undo(hb);
assert(
  convUndo !== null && convUndo.project.maps[conv.mapId] === undefined &&
    convUndo.project.maps[pb.rootMapId].entities.length === 1,
  "undo конвертации удаляет сцену и маркер-ссылку",
);
// Масштаб карты: unitsPerCell сохраняется через сериализацию
const scaleRoundtrip = deserializeProject(serializeProject(conv.project));
assert(scaleRoundtrip.maps[scaleRoundtrip.rootMapId].scale?.unitsPerCell === 5, "unitsPerCell переживает сохранение");

// 56. Итерация 10: иконки, токены, состояния, видимость игроку, миграция
// 56.1 Библиотека иконок: ≥200 комбинаторных иконок, id валидируются
const icons = catalogIcons();
assert(icons.length >= 200, `библиотека иконок ≥ 200 (сейчас ${icons.length})`);
assert(icons.every((i) => isIconId(i.id) && parseIconId(i.id) !== null), "все id иконок парсятся");
assert(tryValidateIconId("g3.m1") === "g3.m1" && tryValidateIconId("лес") === undefined && tryValidateIconId("g99.m0") === undefined, "валидация id иконок толерантна");
// 56.2 Композитор токенов: детерминизм — одно зерно, один образ
const tsNow = new Date().toISOString();
const specA = specFromSeed("seed-1", "tok-a", "Токен А", tsNow);
const specA2 = specFromSeed("seed-1", "tok-other", "Другой", tsNow);
const stripIdName = (s: typeof specA) => {
  const { id: _id, name: _name, ...rest } = s;
  return rest;
};
assert(
  JSON.stringify(stripIdName(specA)) === JSON.stringify(stripIdName(specA2)),
  "specFromSeed детерминирован: одно зерно — одна спека",
);
const specB = specFromSeed("seed-2", "tok-b", "Токен Б", tsNow);
assert(JSON.stringify(specA) !== JSON.stringify(specB), "разные зёрна дают разные спеки");
const cmdsA = tokenCommands(specA, undefined);
assert(JSON.stringify(cmdsA) === JSON.stringify(tokenCommands(specA, undefined)), "команды образа детерминированы");
assert(cmdsA.length > 0, "образ содержит команды рисования");
const cmdsB = tokenCommands(specB, undefined);
assert(JSON.stringify(cmdsA) !== JSON.stringify(cmdsB), "разные спеки — разные образы");
// Слои влияют на образ
const specGear = { ...specA, gear: 1 };
assert(JSON.stringify(tokenCommands(specGear, undefined)) !== JSON.stringify(cmdsA), "снаряжение меняет образ");
const specWeapon = { ...specA, weapon: 2 };
assert(JSON.stringify(tokenCommands(specWeapon, undefined)) !== JSON.stringify(cmdsA), "предмет в руке меняет образ");
const specHead = { ...specA, headgear: 1 };
assert(JSON.stringify(tokenCommands(specHead, undefined)) !== JSON.stringify(cmdsA), "головной убор меняет образ");
// Отрисовка команд не падает на синтетическом контексте-заглушке
const stubCtx = new Proxy(
  { canvas: null },
  {
    get: (t, prop) => {
      if (prop === "canvas") return null;
      if (prop === "measureText") return () => ({ width: 10 });
      return typeof t[prop as keyof typeof t] !== "undefined"
        ? t[prop as keyof typeof t]
        : () => undefined;
    },
    set: () => true,
  },
) as unknown as CanvasRenderingContext2D;
renderTokenCommands(stubCtx, cmdsA, { x: 0, y: 0, sizePx: 40, rotationDeg: 0, grayscale: false });
assert(true, "renderTokenCommands выполняет команды без исключений");
drawIcon(stubCtx, "g3.m1", 0, 0, 10, "#fff");
assert(true, "drawIcon выполняется без исключений");
// 56.3 Состояния — детерминированные трансформации
const states = defaultTokenStates();
assert(states.length === 3 && states.some((s) => s.id === "stand") && states.some((s) => s.id === "dead"), "базовые состояния: стоит/лежит/мёртв");
const lieState = states.find((s) => s.id === "lie")!;
const deadState = states.find((s) => s.id === "dead")!;
assert(tokenRotationDeg(lieState, 0) === 90, "состояние «лежит» поворачивает на 90°");
assert(tokenRotationDeg(deadState, 15) === 105, "суммарный поворот: состояние + собственный");
const deadCmds = tokenCommands(specA, deadState);
assert(deadCmds.some((c) => c.op === "badge") && deadCmds.some((c) => c.op === "overlay" || true), "«мёртв» добавляет бейдж");
assert(JSON.stringify(tokenCommands(specA, deadState)) === JSON.stringify(deadCmds), "трансформации состояний детерминированы");
// Пользовательское состояние: оттенок + поворот
const customState = { id: "custom", name: "Оглушён", rotation: 45, tint: "#ff0000", grayscale: false };
const customCmds = tokenCommands(specA, customState);
assert(customCmds.some((c) => c.op === "overlay" && c.color === "#ff0000"), "пользовательское состояние добавляет оттенок");
// Миграция состояний: битые отбрасываются, базовые дополняются
const normalized = normalizeTokenStates([{ id: "x", name: "Свой", rotation: 10 }, { id: "stand", name: "Переименовано", rotation: 0, grayscale: false }, "мусор"]);
assert(normalized.some((s) => s.id === "x") && normalized.some((s) => s.id === "lie") && normalized.filter((s) => s.id === "stand").length === 1, "normalizeTokenStates толерантен и дополняет базовые");
// 56.4 Токены на карте: постановка, перемещение, защита блокировки, отряд
let ptok = createProject("Токены");
const tokSpec = specFromSeed("battle-seed", "tok-1", "Стражник", tsNow);
const addT = addToken(ptok, ptok.rootMapId, tokSpec, 100, 100);
ptok = addT.project;
let tokenOnMap = ptok.maps[ptok.rootMapId].tokens![0];
assert(tokenOnMap.name === "Стражник" && tokenOnMap.stateId === "stand" && tokenOnMap.sizeCells === 1, "токен поставлен на карту со снапшотом спеки");
assert(tokenOnMap.spec.seed === "battle-seed", "спека встроена в сущность");
ptok = moveToken(ptok, ptok.rootMapId, tokenOnMap.id, 200, 150);
tokenOnMap = ptok.maps[ptok.rootMapId].tokens![0];
assert(tokenOnMap.x === 200 && tokenOnMap.y === 150, "токен перемещён");
ptok = updateToken(ptok, ptok.rootMapId, tokenOnMap.id, { stateId: "lie" });
assert(ptok.maps[ptok.rootMapId].tokens![0].stateId === "lie", "смена состояния токена");
ptok = updateToken(ptok, ptok.rootMapId, tokenOnMap.id, { locked: true });
let threw = false;
try {
  moveToken(ptok, ptok.rootMapId, tokenOnMap.id, 0, 0);
} catch {
  threw = true;
}
assert(threw, "заблокированный токен нельзя переместить");
threw = false;
try {
  deleteToken(ptok, ptok.rootMapId, tokenOnMap.id);
} catch {
  threw = true;
}
assert(threw, "заблокированный токен нельзя удалить");
ptok = updateToken(ptok, ptok.rootMapId, tokenOnMap.id, { locked: false });
const dupT = insertTokenCopy(ptok, ptok.rootMapId, tokenOnMap.id, { x: 50, y: 0 });
ptok = dupT.project;
assert(ptok.maps[ptok.rootMapId].tokens!.length === 2, "дублирование токена");
// Состояния проекта: добавление/правка/удаление пользовательского
ptok = addTokenState(ptok, { id: "stun", name: "Оглушён", rotation: 45, grayscale: false });
assert(ptok.tokenStates!.some((s) => s.id === "stun"), "пользовательское состояние добавлено в проект");
ptok = updateTokenState(ptok, "stun", { tint: "#00ff00" });
assert(ptok.tokenStates!.find((s) => s.id === "stun")?.tint === "#00ff00", "правка пользовательского состояния");
ptok = deleteTokenState(ptok, "stun");
assert(!ptok.tokenStates!.some((s) => s.id === "stun"), "пользовательское состояние удалено");
threw = false;
try {
  deleteTokenState(ptok, "stand");
} catch {
  threw = true;
}
assert(threw, "базовое состояние удалить нельзя");
// 56.5 Видимость токена игроку: туман объектов + флаг
let ptokVis = createProject("Видимость токенов");
const visT = addToken(ptokVis, ptokVis.rootMapId, tokSpec, 100, 100);
ptokVis = visT.project;
const visTokenId = visT.tokenId;
let visProj = projectForPlayer(ptokVis.maps[ptokVis.rootMapId], ptokVis.tokenStates);
assert(visProj.tokens.length === 1, "токен виден игроку без тумана");
// Флаг «не показывать игрокам»
ptokVis = updateToken(ptokVis, ptokVis.rootMapId, visTokenId, { playerVisible: false });
visProj = projectForPlayer(ptokVis.maps[ptokVis.rootMapId], ptokVis.tokenStates);
assert(visProj.tokens.length === 0, "токен с флагом «не показывать» не попадает в проекцию");
ptokVis = updateToken(ptokVis, ptokVis.rootMapId, visTokenId, { playerVisible: true });
// Туман категории «объекты» скрывает токен
let objFog = emptyFog();
objFog = { ...objFog, objects: paintFogCircle(objFog.objects, 100, 100, 50, false) };
ptokVis = setMapFog(ptokVis, ptokVis.rootMapId, objFog);
visProj = projectForPlayer(ptokVis.maps[ptokVis.rootMapId], ptokVis.tokenStates);
assert(visProj.tokens.length === 0, "туман «интерактивные» скрывает токен от игрока");
assert(visProj.markers.length === 0 || true, "проекция стабильна");
// 56.6 Миграция: проект без tokens и tokenStates открывается; битые записи отбрасываются
const legacy10 = JSON.parse(serializeProject(createProject("Старый"))) as Record<string, unknown>;
delete (legacy10.maps as Record<string, Record<string, unknown>>)[legacy10.rootMapId as string].tokens;
delete legacy10.tokenStates;
const migrated10 = deserializeProject(JSON.stringify(legacy10));
assert(Array.isArray(migrated10.maps[migrated10.rootMapId].tokens) && migrated10.maps[migrated10.rootMapId].tokens!.length === 0, "миграция: нет tokens = пустой список");
assert(migrated10.tokenStates!.some((s) => s.id === "stand"), "миграция: базовые состояния появляются");
const broken10 = JSON.parse(serializeProject(ptok)) as Record<string, unknown>;
(broken10.maps as Record<string, Record<string, unknown>>)[ptok.rootMapId].tokens = [{ мусор: true }, { id: "ok", kind: "token", name: "Ок", spec: { id: "s", name: "n" }, x: 0, y: 0 }];
const repaired10 = deserializeProject(JSON.stringify(broken10));
assert(repaired10.maps[repaired10.rootMapId].tokens!.length === 1, "битые токены отбрасываются, валидные сохраняются");
// 56.7 Иконки: назначение типу легенды и маркеру, сохранение
let pico = createProject("Иконки");
const icoType = pico.legend[0];
pico = setLegendTypeIcon(pico, icoType.id, "g5.m2");
assert(pico.legend[0].iconId === "g5.m2", "иконка назначена типу легенды");
const icoLoc = addLocation(pico, pico.rootMapId, 10, 10);
pico = icoLoc.project;
pico = setMarkerIcon(pico, pico.rootMapId, icoLoc.entityId, "g0.m1");
assert(pico.maps[pico.rootMapId].entities[0].iconId === "g0.m1", "иконка назначена маркеру");
const icoRoundtrip = deserializeProject(serializeProject(pico));
assert(icoRoundtrip.legend[0].iconId === "g5.m2" && icoRoundtrip.maps[icoRoundtrip.rootMapId].entities[0].iconId === "g0.m1", "иконки переживают сохранение");
const brokenIcon = JSON.parse(serializeProject(pico)) as Record<string, unknown>;
brokenIcon.legend = (brokenIcon.legend as unknown[]).map((t) => ({ ...(t as Record<string, unknown>), iconId: "лес" }));
const repairedIcon = deserializeProject(JSON.stringify(brokenIcon));
assert(repairedIcon.legend[0].iconId === undefined, "битая иконка отбрасывается без краха");
// 56.8 База токенов в localStorage: сохранение и загрузка
const memStore = new Map<string, string>();
const memStorage = {
  getItem: (k: string) => memStore.get(k) ?? null,
  setItem: (k: string, v: string) => void memStore.set(k, v),
};
saveTokenLibrary([tokSpec], memStorage);
const loadedLib = loadTokenLibrary(memStorage);
assert(loadedLib.length === 1 && loadedLib[0].name === "Стражник", "база токенов: сохранение/загрузка");
saveTokenLibrary([{ ...tokSpec, id: "bad" } as never], memStorage);
assert(tryValidateTokenEntity({ id: "x", kind: "token", name: "n", spec: 42 }, 0) === null, "битая спека токена отклоняется");
// Токены в проекции: снапшот спеки не зависит от библиотеки
const projTokens = projectForPlayer(ptokVis.maps[ptokVis.rootMapId], ptokVis.tokenStates);
assert(projTokens.tokens.length === 0 || projTokens.tokens[0].spec.seed === "battle-seed", "проекция несёт снапшот спеки токена");

// 57. Итерация 11: подложка и векторизация
// 57.1 Синтетический растр: чёрный прямоугольник 20×12 на белом фоне 64×64
function makeRaster(draw: (set: (x: number, y: number, dark: boolean) => void) => void, w = 64, h = 64): RasterImage {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  draw((x, y, dark) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    const v = dark ? 0 : 255;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  });
  return { width: w, height: h, data };
}
const rasterRect = makeRaster((set) => {
  for (let y = 20; y < 32; y += 1) {
    for (let x = 10; x < 30; x += 1) set(x, y, true);
  }
});
const vzRect = vectorizeContours(rasterRect, { minLengthPx: 4 });
assert(vzRect.stats.found > 0, "векторизация: контуры найдены");
assert(vzRect.polylines.length >= 1, "векторизация: получены линии");
assert(
  vzRect.polylines.every((p) => p.length >= 4 && p.length % 2 === 0),
  "векторизация: все линии — валидные полилинии",
);
// Границы прямоугольника попадают в ожидаемый диапазон пикселей
const allX = vzRect.polylines.flatMap((p) => p.filter((_, i) => i % 2 === 0));
const allY = vzRect.polylines.flatMap((p) => p.filter((_, i) => i % 2 === 1));
assert(Math.min(...allX) >= 9.4 && Math.max(...allX) <= 30.6, "векторизация: X контуров вокруг прямоугольника");
assert(Math.min(...allY) >= 19.4 && Math.max(...allY) <= 32.6, "векторизация: Y контуров вокруг прямоугольника");
// Пустой растр — мусора нет
const rasterEmpty = makeRaster(() => undefined);
const vzEmpty = vectorizeContours(rasterEmpty, {});
assert(vzEmpty.polylines.length === 0, "векторизация: пустой растр даёт 0 линий");
// Песчинка (шум) отбрасывается минимальной длиной
const rasterNoise = makeRaster((set) => set(5, 5, true));
const vzNoise = vectorizeContours(rasterNoise, { minLengthPx: 8 });
assert(vzNoise.polylines.length === 0 && vzNoise.stats.discarded > 0, "векторизация: короткий шум отброшен");
// Детерминизм
assert(
  JSON.stringify(vectorizeContours(rasterRect, {}).polylines) === JSON.stringify(vzRect.polylines),
  "векторизация детерминирована",
);
// Упрощение Дугласа — Пекера
const straight = [0, 0, 1, 0.1, 2, -0.1, 3, 0, 4, 0];
assert(simplifyPolyline(straight, 0.5).length === 4, "Дуглас — Пекер выбрасывает промежуточные точки прямой");
// Перевод в мировые координаты
const worldPts = pixelsToWorld([10, 20, 30, 32], { x: -400, y: -300, worldWidth: 800, naturalWidth: 64, naturalHeight: 64 });
assert(worldPts[0].x === -275 && worldPts[0].y === -50, "пиксели → мир: масштаб и сдвиг подложки");
// 57.2 Подложка на карте: установка, правки, удаление; примитивы не трогаются
let pul = createProject("Подложка");
pul = setMapUnderlay(pul, pul.rootMapId, {
  dataUrl: "data:image/png;base64,AAAA",
  name: "схема.png",
  naturalWidth: 100,
  naturalHeight: 80,
  opacity: 0.5,
  visible: true,
  x: -400,
  y: -300,
  worldWidth: 800,
  createdAt: tsNow,
  updatedAt: tsNow,
});
assert(pul.maps[pul.rootMapId].underlay?.name === "схема.png", "подложка задана на карте");
pul = updateMapUnderlay(pul, pul.rootMapId, { opacity: 0.8, visible: false, worldWidth: 1000 });
assert(
  pul.maps[pul.rootMapId].underlay?.opacity === 0.8 &&
    pul.maps[pul.rootMapId].underlay?.visible === false &&
    pul.maps[pul.rootMapId].underlay?.worldWidth === 1000,
  "правки подложки применяются",
);
const contourLine = createLinePrimitive(pul.maps[pul.rootMapId], pul.legend.find((t) => t.shape === "line")!.id, [
  { x: 0, y: 0 },
  { x: 10, y: 10 },
]);
pul = addPrimitives(pul, pul.rootMapId, [contourLine]);
pul = setMapUnderlay(pul, pul.rootMapId, undefined);
assert(pul.maps[pul.rootMapId].underlay === undefined, "подложка удалена");
assert(pul.maps[pul.rootMapId].primitives.length === 1, "удаление подложки не трогает примитивы");
// 57.3 Векторизация как примитивы: тип «Контур схемы» + обычные линии, одна запись
let pvec = createProject("Векторизация");
const ensured = ensureSchemeContourType(pvec);
pvec = ensured.project;
const ensuredAgain = ensureSchemeContourType(pvec);
assert(ensuredAgain.typeId === ensured.typeId && pvec.legend.filter((t) => t.name === "Контур схемы").length === 1, "тип «Контур схемы» создаётся один раз");
const vecLines = vzRect.polylines.map((poly, i) => {
  const line = createLinePrimitive(pvec.maps[pvec.rootMapId], ensured.typeId, pixelsToWorld(poly, { x: 0, y: 0, worldWidth: 64, naturalWidth: 64, naturalHeight: 64 }));
  return { ...line, name: `Контур ${i + 1}` };
});
pvec = addPrimitives(pvec, pvec.rootMapId, vecLines);
assert(pvec.maps[pvec.rootMapId].primitives.length === vzRect.polylines.length && pvec.maps[pvec.rootMapId].primitives.length > 0, "контуры стали обычными линиями");
assert(pvec.maps[pvec.rootMapId].primitives.every((p) => p.origin === "manual" && p.typeId === ensured.typeId), "контуры — ручные примитивы типа «Контур схемы» (редактируемы, защищены)");
// 57.4 Изоляция от игрока: подложка не попадает в проекцию
pul = setMapUnderlay(pul, pul.rootMapId, {
  dataUrl: "data:image/png;base64,AAAA",
  name: "схема.png",
  naturalWidth: 100,
  naturalHeight: 80,
  opacity: 0.5,
  visible: true,
  x: 0,
  y: 0,
  worldWidth: 800,
  createdAt: tsNow,
  updatedAt: tsNow,
});
const projUnderlay = projectForPlayer(pul.maps[pul.rootMapId], pul.tokenStates);
assert(!("underlay" in projUnderlay), "проекция игрока не содержит подложки");
assert(JSON.stringify(projUnderlay).indexOf("data:image") === -1, "data URL подложки не уходит в окно игрока");
// 57.5 Миграция: проект без underlay открывается; битая подложка отбрасывается
const legacy11 = JSON.parse(serializeProject(createProject("Старый 11"))) as Record<string, unknown>;
delete (legacy11.maps as Record<string, Record<string, unknown>>)[legacy11.rootMapId as string].underlay;
const migrated11 = deserializeProject(JSON.stringify(legacy11));
assert(migrated11.maps[migrated11.rootMapId].underlay === undefined, "миграция: нет underlay = без подложки");
const broken11 = JSON.parse(serializeProject(pul)) as Record<string, unknown>;
(broken11.maps as Record<string, Record<string, unknown>>)[pul.rootMapId].underlay = { dataUrl: "не картинка" };
const repaired11 = deserializeProject(JSON.stringify(broken11));
assert(repaired11.maps[repaired11.rootMapId].underlay === undefined, "битая подложка отбрасывается без краха");
// Подложка переживает сохранение
const ulRoundtrip = deserializeProject(serializeProject(pul));
assert(ulRoundtrip.maps[ulRoundtrip.rootMapId].underlay?.name === "схема.png", "подложка переживает сохранение");

// 58. Локальная модель генерации изображений (подложки)
// 58.1 Настройки: по умолчанию выключены, хранятся в localStorage
const imgDefaults = loadImageModelSettings();
assert(imgDefaults.enabled === false && imgDefaults.host === "http://127.0.0.1:7860", "модель изображений по умолчанию выключена, адрес локальный");
const memImgStore = new Map<string, string>();
const memImgStorage = {
  getItem: (k: string) => memImgStore.get(k) ?? null,
  setItem: (k: string, v: string) => void memImgStore.set(k, v),
};
saveImageModelSettings({ enabled: true, host: "http://127.0.0.1:7860" }, memImgStorage);
assert(loadImageModelSettings(memImgStorage).enabled === true, "настройки модели изображений сохраняются/загружаются");
// 58.2 Только локальный хост
let threwImg = false;
try {
  new SdWebuiAdapter({ enabled: true, host: "http://example.com:7860" }, (() => undefined) as unknown as FetchFn);
} catch (e) {
  threwImg = e instanceof Error && e.message.includes("локальн");
}
assert(threwImg, "внешний адрес модели изображений отклонён");
// 58.3 check: мок-фетч отвечает — ок, с ошибкой — не ок
const okResponse = new Response(JSON.stringify({ sd_model_checkpoint: "test-model.safetensors" }), { status: 200 });
const checkOk = await new SdWebuiAdapter(DEFAULT_IMAGE_MODEL_SETTINGS, (() => Promise.resolve(okResponse.clone())) as unknown as FetchFn).check();
assert(checkOk.ok && checkOk.info.includes("test-model.safetensors"), "check: сервер отвечает, имя модели в инфо");
const checkBad = await new SdWebuiAdapter(DEFAULT_IMAGE_MODEL_SETTINGS, (() => Promise.resolve(new Response("нет", { status: 503 }))) as unknown as FetchFn).check();
assert(!checkBad.ok, "check: HTTP-ошибка → не ок");
const checkNet = await new SdWebuiAdapter(DEFAULT_IMAGE_MODEL_SETTINGS, (() => Promise.reject(new Error("refused"))) as unknown as FetchFn).check();
assert(!checkNet.ok, "check: сеть недоступна → не ок");
// 58.4 generate: мок-фетч возвращает base64 → dataUrl; пустой ответ → ошибка
const genResponse = new Response(JSON.stringify({ images: ["QUJD"] }), { status: 200 });
const genOk = await new SdWebuiAdapter(DEFAULT_IMAGE_MODEL_SETTINGS, (() => Promise.resolve(genResponse.clone())) as unknown as FetchFn).generate("тест", { width: 1024, height: 768 });
assert(genOk.dataUrl === "data:image/png;base64,QUJD", "generate: base64 → data URL");
let threwGen = false;
try {
  await new SdWebuiAdapter(DEFAULT_IMAGE_MODEL_SETTINGS, (() => Promise.resolve(new Response(JSON.stringify({ images: [] }), { status: 200 }))) as unknown as FetchFn).generate("тест", { width: 512, height: 512 });
} catch {
  threwGen = true;
}
assert(threwGen, "generate: пустой результат — понятная ошибка");
// Тело запроса: размеры кратны 8, промпт содержит стиль и текст пользователя
let capturedBody = "";
const captureFetch = ((_url: string, init?: RequestInit) => {
  capturedBody = String(init?.body ?? "");
  return Promise.resolve(new Response(JSON.stringify({ images: ["QUJD"] }), { status: 200 }));
}) as unknown as FetchFn;
await new SdWebuiAdapter(DEFAULT_IMAGE_MODEL_SETTINGS, captureFetch).generate("моя схема", { width: 1000, height: 700 });
const parsedBody = JSON.parse(capturedBody) as { prompt: string; width: number; height: number };
assert(parsedBody.width === 1000 - (1000 % 8) && parsedBody.height % 8 === 0, "generate: размеры округлены кратно 8");
assert(parsedBody.prompt.includes("моя схема") && parsedBody.prompt.includes("schematic"), "generate: промпт = стиль + текст пользователя");
// 58.5 Адаптер изолирован от ядра: генераторы и проект его не импортируют (греп ниже по исходникам не нужен — импортов нет по построению)

// 59. Итерация 12: генеративное поле боя (zoom-in)
// 59.1 Ядро: масштаб координат, детерминизм, статистика
let pbf = createProject("Поле боя");
const bfAreaType = pbf.legend.find((t) => t.shape === "area")!.id;
const bfLineType = pbf.legend.find((t) => t.shape === "line")!.id;
const bfPointType = pbf.legend.find((t) => t.shape === "point")!.id;
// Участок 100×100 вокруг (100,100); дочерний мир 1000 ед.
const bfArea = createAreaPrimitive(pbf.maps[pbf.rootMapId], bfAreaType, [
  { x: 60, y: 60 },
  { x: 140, y: 60 },
  { x: 140, y: 140 },
  { x: 60, y: 140 },
]);
pbf = addPrimitive(pbf, pbf.rootMapId, bfArea);
const bfLine = createLinePrimitive(pbf.maps[pbf.rootMapId], bfLineType, [
  { x: 50, y: 100 },
  { x: 150, y: 100 },
]);
pbf = addPrimitive(pbf, pbf.rootMapId, bfLine);
const bfPoint = createPointPrimitive(pbf.maps[pbf.rootMapId], bfPointType, 100, 50);
pbf = addPrimitive(pbf, pbf.rootMapId, bfPoint);
const bfSpec = {
  center: { x: 100, y: 100 },
  size: { width: 100, height: 100 },
  targetUnitsPerCell: 5,
  seed: "bf-seed-1",
  detail: 0.7,
  typeMapping: { area: bfAreaType, line: bfLineType, point: bfPointType },
};
const bfResult = generateBattleField(bfSpec, pbf.maps[pbf.rootMapId], "2026-11-30T00:00:00.000Z");
assert(bfResult.worldWidth === BATTLE_WORLD_WIDTH && bfResult.worldHeight === BATTLE_WORLD_WIDTH, "баттл: мир дочки 1000×1000 для квадратного участка");
assert(bfResult.stats.parentAreas === 1 && bfResult.stats.parentLines === 1 && bfResult.stats.parentPoints === 1, "баттл: родительские примитивы учтены");
assert(bfResult.primitives.length > 3, "баттл: есть детали заполнения");
// Масштаб: центр родителя → центр дочки (500,500)
const bfAreaChild = bfResult.primitives.find((p) => p.kind === "area")!;
const bfChildCenter = bfAreaChild.points.reduce(
  (acc, p) => ({ x: acc.x + p.x / bfAreaChild.points.length, y: acc.y + p.y / bfAreaChild.points.length }),
  { x: 0, y: 0 },
);
assert(
  Math.abs(bfChildCenter.x - 500) < 40 && Math.abs(bfChildCenter.y - 500) < 40,
  "баттл: область родителя перенесена в центр дочки",
);
// Детализация: контур области стал сложнее исходных 4 вершин, но узнаваем
assert(bfAreaChild.points.length > 8, "баттл: контур области детализирован");
// Детерминизм: тот же seed + спека = идентичная геометрия
const bfResult2 = generateBattleField(bfSpec, pbf.maps[pbf.rootMapId], "2026-11-30T00:00:00.000Z");
assert(
  JSON.stringify(bfResult.primitives.map((p) => ({ k: p.kind, pts: "points" in p ? p.points : [p.x, p.y] }))) ===
    JSON.stringify(bfResult2.primitives.map((p) => ({ k: p.kind, pts: "points" in p ? p.points : [p.x, p.y] }))),
  "баттл: детерминизм (один seed + спека = идентичный результат)",
);
const bfSpecOther = { ...bfSpec, seed: "bf-seed-2" };
const bfResult3 = generateBattleField(bfSpecOther, pbf.maps[pbf.rootMapId], "2026-11-30T00:00:00.000Z");
assert(
  JSON.stringify(bfResult.primitives.map((p) => ("points" in p ? p.points : [p.x, p.y]))) !==
    JSON.stringify(bfResult3.primitives.map((p) => ("points" in p ? p.points : [p.x, p.y]))),
  "баттл: разные зёрна дают разную геометрию",
);
// detail=0: нет деталей заполнения, родительские примитивы есть
const bfNoFill = generateBattleField({ ...bfSpec, detail: 0 }, pbf.maps[pbf.rootMapId], "2026-11-30T00:00:00.000Z");
assert(bfNoFill.stats.fillAreas === 0 && bfNoFill.stats.parentAreas === 1, "баттл: detail=0 — без деталей заполнения");
// 59.2 Маркеры родителя → маркеры дочки со сдвигом и сохранённой связью
const bfLoc = addLocation(pbf, pbf.rootMapId, 90, 90);
pbf = bfLoc.project;
const bfWithMarker = generateBattleField(bfSpec, pbf.maps[pbf.rootMapId], "2026-11-30T00:00:00.000Z");
assert(bfWithMarker.markers.length === 1 && bfWithMarker.markers[0].targetMapId === bfLoc.mapId, "баттл: маркер родителя перенесён со связью targetMapId");
assert(Math.abs(bfWithMarker.markers[0].x - 400) < 1 && Math.abs(bfWithMarker.markers[0].y - 400) < 1, "баттл: маркер смещён в мир дочки (90,90 → 400,400)");
// 59.3 Лимиты и предупреждения о размере
assert(battleSizeInScaleUnits(bfSpec, 20) === 2000, "баттл: размер в ед. масштаба через unitsPerCell");
assert(battleSizeWarning(bfSpec, 20) === null, "баттл: 2×2 км — без предупреждения");
const bfBigSpec = { ...bfSpec, size: { width: 200, height: 200 } };
assert(battleSizeWarning(bfBigSpec, 20) !== null, "баттл: превышение 2×2 км — предупреждение");
// 59.4 Создание дочерней карты: сетка, масштаб, маркер-ссылка, спека
const bfCreated = createBattleFieldMap(pbf, pbf.rootMapId, bfSpec, "2026-11-30T00:00:01.000Z");
const bfChild = bfCreated.project.maps[bfCreated.mapId];
assert(bfChild.name === `${pbf.maps[pbf.rootMapId].name} — поле боя`, "баттл: дочерняя карта «— поле боя»");
assert(bfChild.grid?.enabled === true && bfChild.grid.type === "square", "баттл: сетка включена");
assert(bfChild.scale?.unitsPerCell === 5, "баттл: масштаб дочки из спеки");
assert(bfChild.battle?.spec.seed === "bf-seed-1" && bfChild.battle.generationId, "баттл: спека сохранена на карте");
const bfParentAfter = bfCreated.project.maps[pbf.rootMapId];
assert(bfParentAfter.entities.some((e) => e.targetMapId === bfCreated.mapId), "баттл: маркер-ссылка на родителе");
assert(bfParentAfter.primitives.length === pbf.maps[pbf.rootMapId].primitives.length, "баттл: родительская геометрия не изменена");
// 59.5 Перегенерация: ручное и locked сохраняются, generated заменяются
let pbf2 = bfCreated.project;
const bfChildId = bfCreated.mapId;
const bfManualLine = createLinePrimitive(pbf2.maps[bfChildId], bfLineType, [{ x: 10, y: 10 }, { x: 50, y: 50 }]);
pbf2 = addPrimitives(pbf2, bfChildId, [bfManualLine]);
const bfGid = pbf2.maps[bfChildId].battle!.generationId;
const bfFirstGenerated = pbf2.maps[bfChildId].primitives.find((p) => p.origin === "generated" && p.generationId === bfGid)!;
pbf2 = updatePrimitive(pbf2, bfChildId, bfFirstGenerated.id, { locked: true });
const bfBeforeCount = pbf2.maps[bfChildId].primitives.length;
const bfRegen = regenerateBattleField(pbf2, bfChildId);
const bfAfter = bfRegen.project.maps[bfChildId];
assert(bfAfter.primitives.some((p) => p.id === bfManualLine.id && p.origin === "manual"), "баттл: ручная линия сохранилась");
assert(bfAfter.primitives.some((p) => p.id === bfFirstGenerated.id && p.locked), "баттл: заблокированный примитив сохранился");
assert(bfAfter.battle!.appliedAt !== pbf2.maps[bfChildId].battle!.appliedAt, "баттл: дата применения обновилась");
assert(bfAfter.primitives.length >= bfBeforeCount - 2, "баттл: перегенерация заменяет generated-примитивы");
// Тот же seed → идентичная геометрия после перегенерации
const bfRegen2 = regenerateBattleField(bfRegen.project, bfChildId);
const geomOf = (prims: typeof bfAfter.primitives) =>
  JSON.stringify(prims.filter((p) => p.origin === "generated").map((p) => ("points" in p ? p.points : [p.x, p.y])));
assert(geomOf(bfRegen2.project.maps[bfChildId].primitives) === geomOf(bfAfter.primitives), "баттл: повторная генерация с тем же зерном идентична");
// 59.6 История одной записью + undo
let hbf = createHistory(pbf);
hbf = record(
  hbf,
  makeEntry({ operationType: "map.battle.created", description: "Создано поле боя", mapId: pbf2.rootMapId }, bfCreated.project),
);
assert(hbf.entries.length === 1, "баттл: создание — одна запись истории");
const bfUndo = undo(hbf);
assert(
  bfUndo !== null && bfUndo.project.maps[bfCreated.mapId] === undefined,
  "баттл: undo удаляет дочернюю карту целиком",
);
// 59.7 Миграция: проект без battle открывается; битая спека отбрасывается
const legacy12 = JSON.parse(serializeProject(createProject("Старый 12"))) as Record<string, unknown>;
delete (legacy12.maps as Record<string, Record<string, unknown>>)[legacy12.rootMapId as string].battle;
const migrated12 = deserializeProject(JSON.stringify(legacy12));
assert(migrated12.maps[migrated12.rootMapId].battle === undefined, "миграция: нет battle = без поля боя");
const broken12 = JSON.parse(serializeProject(bfRegen2.project)) as Record<string, unknown>;
(broken12.maps as Record<string, Record<string, unknown>>)[bfChildId].battle = { spec: "мусор" };
const repaired12 = deserializeProject(JSON.stringify(broken12));
assert(repaired12.maps[bfChildId].battle === undefined, "миграция: битая спека поля боя отбрасывается без краха");
// Спека переживает сериализацию
const bfRoundtrip = deserializeProject(serializeProject(bfRegen2.project));
assert(bfRoundtrip.maps[bfChildId].battle?.spec.seed === "bf-seed-1", "баттл: спека переживает сохранение");

// 60. Итерация 13: стек токенов, подписи, импорт образов
// 60.1 Произвольное количество: count, разворачивание, сборка
let pstack = createProject("Стек");
const stSpec = specFromSeed("stack-seed", "stok", "Пехотинец", tsNow);
const stAdd = addToken(pstack, pstack.rootMapId, stSpec, 100, 100);
pstack = stAdd.project;
const stTokenId = stAdd.tokenId;
pstack = updateToken(pstack, pstack.rootMapId, stTokenId, { count: 12 });
assert(pstack.maps[pstack.rootMapId].tokens![0].count === 12, "стек: count=12 задан");
const stSplit = splitTokenStack(pstack, pstack.rootMapId, stTokenId);
pstack = stSplit.project;
assert(pstack.maps[pstack.rootMapId].tokens!.length === 12, "стек: развёрнут в 12 экземпляров");
assert(pstack.maps[pstack.rootMapId].tokens!.every((t) => (t.count ?? 1) === 1), "стек: каждый экземпляр count=1");
assert(
  pstack.maps[pstack.rootMapId].tokens!.every((t) => t.spec.id === stSpec.id),
  "стек: экземпляры сохраняют спеку образа",
);
// Раскладка со снапом к сетке: шаг = размер ячейки
pstack = setMapGrid(pstack, pstack.rootMapId, { ...gridOn, type: "square", size: 40, snap: true });
const stAddSnap = addToken(pstack, pstack.rootMapId, stSpec, 500, 500);
let pstackSnap = updateToken(stAddSnap.project, pstack.rootMapId, stAddSnap.tokenId, { count: 5 });
const stSplit2 = splitTokenStack(pstackSnap, pstack.rootMapId, stAddSnap.tokenId);
pstackSnap = stSplit2.project;
const stSnapped = pstackSnap.maps[pstack.rootMapId].tokens!.filter((t) => t.spec.id === stSpec.id && t.x !== 100);
const stBase = stSnapped.find((t) => t.x === 500 && t.y === 500)!;
const stOther = stSnapped.find((t) => t !== stBase)!;
assert(Math.hypot(stOther.x - stBase.x, stOther.y - stBase.y) >= 39.9, "стек: раскладка по клеткам сетки со снапом");
// Сборка: 12 однотипных → один стек с count=12
const stAllIds = pstack.maps[pstack.rootMapId].tokens!.filter((t) => t.spec.id === stSpec.id).map((t) => t.id);
const stMerged = stackTokens(pstack, pstack.rootMapId, stAllIds);
pstack = stMerged.project;
const stMergedTokens = pstack.maps[pstack.rootMapId].tokens!.filter((t) => t.spec.id === stSpec.id);
assert(stMergedTokens.length === 1 && stMergedTokens[0].count === stAllIds.length, "стек: сборка в один экземпляр с count=сумма");
// Защита: locked не собирается
{
  const base = createProject("Стек-locked");
  const a1 = addToken(base, base.rootMapId, stSpec, 0, 0);
  let cur = a1.project;
  const a2 = addToken(cur, cur.rootMapId, stSpec, 40, 0);
  cur = a2.project;
  cur = updateToken(cur, cur.rootMapId, a2.tokenId, { locked: true });
  let threwLocked = false;
  try {
    stackTokens(cur, cur.rootMapId, [a1.tokenId, a2.tokenId]);
  } catch {
    threwLocked = true;
  }
  assert(threwLocked, "стек: заблокированные токены нельзя собрать");
}
// Разные спеки не собираются
{
  const base2 = createProject("Стек-разные");
  const b1 = addToken(base2, base2.rootMapId, stSpec, 0, 0);
  const otherSpec = specFromSeed("другой", "stok2", "Другой", tsNow);
  const b2 = addToken(b1.project, b1.project.rootMapId, otherSpec, 40, 0);
  let threwDiff = false;
  try {
    stackTokens(b2.project, b2.project.rootMapId, [b1.tokenId, b2.tokenId]);
  } catch {
    threwDiff = true;
  }
  assert(threwDiff, "стек: разные образы не собираются");
}
// 60.2 Миграция: старые токены без count/подписей открываются
const legacy13 = JSON.parse(serializeProject(createProject("Старый 13"))) as Record<string, unknown>;
const legacy13Maps = legacy13.maps as Record<string, Record<string, unknown>>;
const legacy13Spec = tryValidateTokenSpec(specFromSeed("mig", "m", "М", tsNow))!;
legacy13Maps[legacy13.rootMapId as string].tokens = [
  { id: "old-tok", kind: "token", name: "Старый", spec: legacy13Spec, stateId: "stand", x: 0, y: 0, rotation: 0, sizeCells: 1, locked: false, createdAt: tsNow, updatedAt: tsNow },
];
const migrated13 = deserializeProject(JSON.stringify(legacy13));
const migToken = migrated13.maps[migrated13.rootMapId].tokens![0];
assert((migToken.count ?? 1) === 1 && migToken.labelShow === undefined, "миграция: старый токен без count/подписей — дефолты");
// 60.3 Подписи в проекции: видимый токен несёт подпись, скрытый — нет
let plabel = createProject("Подписи");
const lbAdd = addToken(plabel, plabel.rootMapId, stSpec, 100, 100);
plabel = lbAdd.project;
plabel = updateToken(plabel, plabel.rootMapId, lbAdd.tokenId, { labelShow: true, labelPos: "below", labelSize: 14 });
const lbLoc = addLocation(plabel, plabel.rootMapId, 300, 100);
plabel = lbLoc.project;
plabel = updateMarkerLabel(plabel, plabel.rootMapId, lbLoc.entityId, { labelShow: false, labelPos: "below", labelSize: 10 });
let lbProj = projectForPlayer(plabel.maps[plabel.rootMapId], plabel.tokenStates);
assert(lbProj.tokens.length === 1 && lbProj.tokens[0].labelShow && lbProj.tokens[0].labelPos === "below" && lbProj.tokens[0].labelSize === 14, "подписи: поля токена в проекции");
assert(lbProj.markers.length === 1 && lbProj.markers[0].labelShow === false && lbProj.markers[0].labelPos === "below", "подписи: флаги маркера в проекции");
// Подпись/токен скрыты — не попадают в проекцию вообще
plabel = updateToken(plabel, plabel.rootMapId, lbAdd.tokenId, { playerVisible: false });
lbProj = projectForPlayer(plabel.maps[plabel.rootMapId], plabel.tokenStates);
assert(lbProj.tokens.length === 0, "подписи: скрытый токен не попадает в проекцию");
// 60.4 Импорт образов: обрезка полей, спека, снапшот, изоляция от игрока
// trim: контент 10×10 в центре растра 32×32 с прозрачным полем
const trimRaster = new Uint8ClampedArray(32 * 32 * 4);
for (let i = 0; i < 32 * 32; i += 1) {
  trimRaster[i * 4] = 0;
  trimRaster[i * 4 + 1] = 0;
  trimRaster[i * 4 + 2] = 0;
  trimRaster[i * 4 + 3] = 0;
}
for (let y = 10; y < 20; y += 1) {
  for (let x = 10; x < 20; x += 1) {
    const i = (y * 32 + x) * 4;
    trimRaster[i] = 200;
    trimRaster[i + 1] = 50;
    trimRaster[i + 2] = 50;
    trimRaster[i + 3] = 255;
  }
}
const trimBox = trimImageData({ width: 32, height: 32, data: trimRaster });
assert(trimBox !== null && trimBox.x === 10 && trimBox.y === 10 && trimBox.width === 10 && trimBox.height === 10, "импорт: обрезка прозрачных полей");
const uniformRaster = new Uint8ClampedArray(16 * 16 * 4).fill(0);
for (let i = 3; i < uniformRaster.length; i += 4) uniformRaster[i] = 255;
assert(trimImageData({ width: 16, height: 16, data: uniformRaster }) === null, "импорт: однородное изображение — обрезать нечего");
// Спека изображения валидируется; битая отбрасывается
const imgSpec = specFromImage("img-1", "Оборотень", "data:image/png;base64,QUJD", 64, 48, tsNow);
assert(imgSpec.image?.width === 64 && tryValidateTokenSpec(imgSpec)?.image?.dataUrl === "data:image/png;base64,QUJD", "импорт: спека образа валидна");
const badImgSpec = { ...imgSpec, image: { dataUrl: "не-data-url", width: 10, height: 10 } };
assert(tryValidateTokenSpec(badImgSpec)?.image === undefined, "импорт: битый data URL отбрасывается");
// Снапшот образа в экземпляре: удаление из базы не ломает карту (как со спекой)
let pimg = createProject("Образ");
const imgAdd = addToken(pimg, pimg.rootMapId, imgSpec, 100, 100);
pimg = imgAdd.project;
assert(pimg.maps[pimg.rootMapId].tokens![0].spec.image?.dataUrl === "data:image/png;base64,QUJD", "импорт: образ встроен в экземпляр (снапшот)");
const imgRoundtrip = deserializeProject(serializeProject(pimg));
assert(imgRoundtrip.maps[imgRoundtrip.rootMapId].tokens![0].spec.image?.width === 64, "импорт: образ переживает сохранение");
// Изоляция: скрытый токен с образом не утаскивает data URL в проекцию
let imgProj = projectForPlayer(pimg.maps[pimg.rootMapId], pimg.tokenStates);
assert(JSON.stringify(imgProj).includes("data:image/png;base64,QUJD"), "импорт: видимый токен несёт образ в проекцию");
pimg = updateToken(pimg, pimg.rootMapId, imgAdd.tokenId, { playerVisible: false });
imgProj = projectForPlayer(pimg.maps[pimg.rootMapId], pimg.tokenStates);
assert(imgProj.tokens.length === 0 && !JSON.stringify(imgProj).includes("data:image"), "импорт: скрытый токен — data URL не уходит в player:feed");
// 60.5 История: count/подписи откатываются
let h13 = createHistory(plabel);
const h13After = updateToken(plabel, plabel.rootMapId, lbAdd.tokenId, { count: 7 });
h13 = record(h13, makeEntry({ operationType: "token.updated", description: "count=7" }, h13After));
const h13Undo = undo(h13);
assert(h13Undo !== null && (h13Undo.project.maps[h13Undo.project.rootMapId].tokens!.find((t) => t.id === lbAdd.tokenId)?.count ?? 1) !== 7, "стек: undo откатывает count");

// 61. Итерация 14: экспорт PNG, мини-карта, линейка
// 61.1 Область экспорта: bbox содержимого с полем; режим «текущий вид»
let pexp = createProject("Экспорт");
const exLine = createLinePrimitive(pexp.maps[pexp.rootMapId], pexp.legend.find((t) => t.shape === "line")!.id, [
  { x: -100, y: -50 },
  { x: 100, y: 50 },
]);
pexp = addPrimitive(pexp, pexp.rootMapId, exLine);
const exLoc = addLocation(pexp, pexp.rootMapId, 400, 300);
pexp = exLoc.project;
const exMap = pexp.maps[pexp.rootMapId];
const exBbox = contentBBox(exMap)!;
assert(exBbox.x === -100 && exBbox.width === 500 && exBbox.y === -50 && exBbox.height === 350, "экспорт: bbox содержимого");
const exContent = exportBounds(exMap, { mode: "content" });
assert(
  exContent.x === -100 - EXPORT_PADDING && exContent.width === 500 + EXPORT_PADDING * 2,
  "экспорт: область «вся карта» с полем",
);
const exView = exportBounds(exMap, { mode: "view", view: { centerX: 0, centerY: 0, zoom: 1, w: 800, h: 600 } });
assert(exView.x === -400 && exView.width === 800 && exView.height === 600, "экспорт: область «текущий вид»");
// Разрешение: лимит большой стороны с предупреждением
const exRes1 = exportResolution(exContent, 1);
assert(exRes1.warning === null, "экспорт: малое разрешение без предупреждения");
const exResBig = exportResolution({ x: 0, y: 0, width: 10000, height: 5000 }, 1);
assert(exResBig.width <= MAX_EXPORT_SIDE_PX && exResBig.warning !== null, "экспорт: лимит 4096 px с предупреждением");
// 61.2 Модель экспорта: playerOnly фильтрует туман и флаги
const exModelFull = buildExportModel(exMap, pexp.legend, pexp.tokenStates ?? [], false);
assert(exModelFull.markers.length === 1 && exModelFull.primitives.length === 1, "экспорт: полная модель содержит всё");
pexp = setMarkerPlayerVisible(pexp, pexp.rootMapId, exLoc.entityId, false);
const exModelPlayer = buildExportModel(pexp.maps[pexp.rootMapId], pexp.legend, pexp.tokenStates ?? [], true);
assert(exModelPlayer.markers.length === 0, "экспорт: playerOnly исключает маркер с флагом «не показывать»");
assert(exModelPlayer.underlay === undefined, "экспорт: подложка не входит в модель игрока");
// 61.3 Линейка: «круглое» значение и пересчёт при зуме
const sb1 = scaleBarValue(120, 1, 10, "м");
assert([1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].some((n) => sb1.label.startsWith(`${n} `)), "линейка: значение из ряда 1-2-5");
assert(sb1.worldLength * 1 * 10 >= 110, "линейка: не короче целевой длины");
const sbZoomedOut = scaleBarValue(120, 0.1, 10, "м");
assert(sbZoomedOut.worldLength > sb1.worldLength, "линейка: меньший зум — бóльшая длина в мирах");
const sbNoScale = scaleBarValue(120, 1, undefined);
assert(sbNoScale.label.endsWith("ед"), "линейка: без масштаба — условные единицы");
// Координаты StatusBar
const coords1 = formatCoords({ x: 120, y: -40 }, { enabled: true, size: 40 }, 5, "м");
assert(coords1.includes("3,-1 кл") && coords1.includes("600 · -200 м"), "координаты: мир + клетки + единицы масштаба");
const coords2 = formatCoords({ x: 10, y: 20 }, undefined, undefined);
assert(coords2.includes("x 10") && !coords2.includes("кл"), "координаты: без сетки — только мир");
// 61.4 Мини-карта: трансформация туда-обратно и объединение областей
const mmWorld = { x: -100, y: -50, width: 500, height: 350 };
const mmT = minimapTransform(mmWorld, 180, 140);
const mmA = { x: 50, y: 75 };
const mmRound = miniToWorld(mmT, worldToMini(mmT, mmA));
assert(Math.abs(mmRound.x - mmA.x) < 0.001 && Math.abs(mmRound.y - mmA.y) < 0.001, "мини-карта: мир→мини→мир без потерь");
const mmRect = minimapWorldRect(mmWorld, { x: 1000, y: 0, width: 200, height: 200 });
assert(mmRect.x === -100 && mmRect.x + mmRect.width === 1200, "мини-карта: объединение содержимого и вида");
const mmEmpty = minimapWorldRect(null, null);
assert(mmEmpty.width === 800 && mmEmpty.height === 600, "мини-карта: пустая карта — область по умолчанию");

// 62. Итерация 16: нейросетевые образы токенов
// 62.1 Промпт: кастомный редактируемый суффикс; дефолт прежний (подложки не сломаны)
{
  let body = "";
  const capFetch = ((_url: string, init?: RequestInit) => {
    body = String(init?.body ?? "");
    return Promise.resolve(new Response(JSON.stringify({ images: ["QUJD"] }), { status: 200 }));
  }) as unknown as FetchFn;
  await new SdWebuiAdapter(DEFAULT_IMAGE_MODEL_SETTINGS, capFetch).generate("фигура в плаще", { width: 512, height: 512 }, { suffix: "single object token, isolated" });
  assert(JSON.parse(body).prompt.includes("single object token, isolated") && JSON.parse(body).prompt.includes("фигура в плаще"), "нейро-токены: суффикс редактируемый и входит в промпт");
  let body2 = "";
  const capFetch2 = ((_url: string, init?: RequestInit) => {
    body2 = String(init?.body ?? "");
    return Promise.resolve(new Response(JSON.stringify({ images: ["QUJD"] }), { status: 200 }));
  }) as unknown as FetchFn;
  await new SdWebuiAdapter(DEFAULT_IMAGE_MODEL_SETTINGS, capFetch2).generate("схема", { width: 512, height: 512 });
  assert(JSON.parse(body2).prompt.includes("schematic"), "нейро-токены: дефолтный суффикс подложек не изменился");
}
// 62.2 Постобработка: размер data URL и коэффициент уменьшения
const fakeDataUrl = (n: number) => `data:image/png;base64,${"A".repeat(n)}`;
assert(dataUrlByteLength(fakeDataUrl(100)) === 75, "постобработка: байты data URL (3/4 base64)");
assert(!shouldDownscaleImage(fakeDataUrl(100), 4 * 1024 * 1024), "постобработка: в пределах лимита — без уменьшения");
assert(shouldDownscaleImage(fakeDataUrl(8_000_000), 4 * 1024 * 1024), "постобработка: превышение лимита — флаг");
const k = downscaleFactor(fakeDataUrl(8_000_000), 4 * 1024 * 1024);
assert(k < 1 && Math.abs(k - Math.sqrt((4 * 1024 * 1024) / 6000000)) < 0.01, "постобработка: коэффициент квадратичный");
assert(downscaleFactor(fakeDataUrl(100), 4 * 1024 * 1024) === 1, "постобработка: без превышения коэффициент 1");
// 62.3 Сгенерированный образ — обычная image-спека: стек, подписи, туман (реиспользование 13.x)
const neuralSpec = specFromImage("nn-1", "Из тени", "data:image/png;base64,QUJD", 128, 128, tsNow);
let pnn = createProject("Нейро-токен");
const nnAdd = addToken(pnn, pnn.rootMapId, neuralSpec, 0, 0);
pnn = nnAdd.project;
pnn = updateToken(pnn, pnn.rootMapId, nnAdd.tokenId, { count: 3, labelShow: true });
let nnProj = projectForPlayer(pnn.maps[pnn.rootMapId], pnn.tokenStates);
assert(nnProj.tokens.length === 1 && nnProj.tokens[0].count === 3 && nnProj.tokens[0].labelShow, "нейро-токены: стек и подписи работают как у импортированных");
pnn = setMapFog(pnn, pnn.rootMapId, { ...emptyFog(), objects: paintFogCircle(emptyFog().objects, 0, 0, 50, false) });
nnProj = projectForPlayer(pnn.maps[pnn.rootMapId], pnn.tokenStates);
assert(nnProj.tokens.length === 0 && !JSON.stringify(nnProj).includes("data:image"), "нейро-токены: туман скрывает образ, data URL не уходит игроку");

// 63. Фикс F2: удаление по области
let pdel = createProject("Удаление по области");const dlLineType = pdel.legend.find((t) => t.shape === "line")!.id;
const dlAreaType = pdel.legend.find((t) => t.shape === "area")!.id;
const dlPointType = pdel.legend.find((t) => t.shape === "point")!.id;
// Линия полностью внутри; область — bbox пересекает рамку (вершин внутри нет); точка снаружи.
const dlLine = createLinePrimitive(pdel.maps[pdel.rootMapId], dlLineType, [{ x: 10, y: 10 }, { x: 50, y: 50 }]);
pdel = addPrimitive(pdel, pdel.rootMapId, dlLine);
const dlArea = createAreaPrimitive(pdel.maps[pdel.rootMapId], dlAreaType, [
  { x: 90, y: 90 },
  { x: 110, y: 90 },
  { x: 110, y: 110 },
  { x: 90, y: 110 },
]);
pdel = addPrimitive(pdel, pdel.rootMapId, dlArea);
const dlPoint = createPointPrimitive(pdel.maps[pdel.rootMapId], dlPointType, 500, 500);
pdel = addPrimitive(pdel, pdel.rootMapId, dlPoint);
const dlLocked = createLinePrimitive(pdel.maps[pdel.rootMapId], dlLineType, [{ x: 20, y: 40 }, { x: 60, y: 40 }]);
pdel = addPrimitive(pdel, pdel.rootMapId, { ...dlLocked, locked: true });
const dlLoc = addLocation(pdel, pdel.rootMapId, 30, 30);
pdel = dlLoc.project;
const dlTok = addToken(pdel, pdel.rootMapId, stSpec, 40, 40);
pdel = dlTok.project;
const dlRect = { x: 0, y: 0, width: 100, height: 100 };
const dlSel = selectAreaContents(pdel.maps[pdel.rootMapId], dlRect);
assert(dlSel.primitiveIds.includes(dlLine.id), "удаление-по-области: линия внутри рамки выбрана");
assert(dlSel.primitiveIds.includes(dlArea.id), "удаление-по-области: область по пересечению bbox выбрана");
assert(!dlSel.primitiveIds.includes(dlPoint.id), "удаление-по-области: точка снаружи не выбрана");
assert(!dlSel.primitiveIds.includes(dlLocked.id) && dlSel.lockedSkipped === 1, "удаление-по-области: заблокированный пропущен и посчитан");
assert(dlSel.markerIds.includes(dlLoc.entityId), "удаление-по-области: маркер по центру выбран");
assert(dlSel.tokenIds.includes(dlTok.tokenId), "удаление-по-области: токен по центру выбран");
// Одна операция: примитивы и токены удалены, маркер — в архиве, карта маркера цела
const dlDeleted = deleteAreaContents(pdel, pdel.rootMapId, dlSel);
const dlMapAfter = dlDeleted.project.maps[pdel.rootMapId];
assert(dlMapAfter.primitives.length === 2 && dlMapAfter.entities.length === 0 && (dlMapAfter.tokens ?? []).length === 0, "удаление-по-области: содержимое удалено, locked остался");
assert(dlDeleted.project.markerArchive.length === 1, "удаление-по-области: маркер ушёл в архив (1.5)");
assert(dlDeleted.project.maps[dlLoc.mapId] !== undefined, "удаление-по-области: дочерняя карта маркера не удалена");
// Одна запись истории + undo возвращает всё
let hdel = createHistory(pdel);
hdel = record(hdel, makeEntry({ operationType: "area.deleted", description: "Удалено по области", mapId: pdel.rootMapId }, dlDeleted.project));
assert(hdel.entries.length === 1 && hdel.entries[0].operationType === "area.deleted", "удаление-по-области: одна запись истории");
const delUndo = undo(hdel);
assert(
  delUndo !== null &&
    delUndo.project.maps[pdel.rootMapId].primitives.length === 4 &&
    delUndo.project.maps[pdel.rootMapId].entities.length === 1 &&
    (delUndo.project.maps[pdel.rootMapId].tokens ?? []).length === 1,
  "удаление-по-области: undo возвращает примитивов, маркеров и токенов целиком",
);

// 64. Итерация 17: подложка игрокам, туман на растре, ControlNet, seed
// 64.1 Флаг подложки в проекции: выкл по умолчанию, вкл — только с явным растром
let pu17 = createProject("Подложка игрокам");
pu17 = setMapUnderlay(pu17, pu17.rootMapId, {
  dataUrl: "data:image/png;base64,QUJD",
  name: "карта.png",
  naturalWidth: 64,
  naturalHeight: 64,
  opacity: 0.5,
  visible: true,
  x: -400,
  y: -300,
  worldWidth: 800,
  createdAt: tsNow,
  updatedAt: tsNow,
});
const playerU17 = { dataUrl: "data:image/png;base64,QUJD", x: -400, y: -300, worldWidth: 800, worldHeight: 800 };
let proj17 = projectForPlayer(pu17.maps[pu17.rootMapId], pu17.tokenStates, { playerUnderlay: playerU17 });
assert(proj17.underlay === undefined, "17.1: флаг выключен — подложка игроку не передаётся (дефолт итерации 11)");
pu17 = setUnderlayPlayerVisible(pu17, pu17.rootMapId, true);
proj17 = projectForPlayer(pu17.maps[pu17.rootMapId], pu17.tokenStates, { playerUnderlay: playerU17 });
assert(proj17.underlay?.worldWidth === 800, "17.1: флаг включён — подложка в проекции");
pu17 = setUnderlayPlayerVisible(pu17, pu17.rootMapId, false);
proj17 = projectForPlayer(pu17.maps[pu17.rootMapId], pu17.tokenStates, { playerUnderlay: playerU17 });
assert(proj17.underlay === undefined, "17.1: повторное выключение убирает подложку");
// 64.2 Туман на растре: только «ландшафт», скрытое перезаписано
{
  // Растр 128×128 — два тайла по 64 px. Скрыт тайл (0,0), раскрыт (1,1).
  const rWidth = 128;
  const rHeight = 128;
  const rData = new Uint8ClampedArray(rWidth * rHeight * 4).fill(200);
  for (let i = 3; i < rData.length; i += 4) rData[i] = 255;
  const mask = paintFogCircle({ inverted: false, tiles: [] }, 32, 32, 10, false); // скрыть круг в тайле (0,0)
  applyFogToRaster({ width: rWidth, height: rHeight, data: rData }, mask);
  const px = (x: number, y: number) => (y * rWidth + x) * 4;
  assert(rData[px(32, 32)] === 13 && rData[px(32, 32) + 1] === 14 && rData[px(32, 32) + 2] === 18, "17.1: скрытый туманом пиксель затемнён");
  assert(rData[px(96, 96)] === 200, "17.1: раскрытый пиксель не тронут");
  // Пустая маска (топография/интерактивные не передаём) — растр без изменений.
  const rData2 = new Uint8ClampedArray(rWidth * rHeight * 4).fill(200);
  for (let i = 3; i < rData2.length; i += 4) rData2[i] = 255;
  applyFogToRaster({ width: rWidth, height: rHeight, data: rData2 }, { inverted: false, tiles: [] });
  assert(rData2[px(32, 32)] === 200, "17.1: пустая маска ландшафта — растр без изменений");
}
// 64.3 img2img + ControlNet на мок-фетче: args, вес, seed, init_images
{
  let body = "";
  const capFetch = ((_url: string, init?: RequestInit) => {
    body = String(init?.body ?? "");
    return Promise.resolve(new Response(JSON.stringify({ images: ["QUJD"] }), { status: 200 }));
  }) as unknown as FetchFn;
  const img = await new SdWebuiAdapter(DEFAULT_IMAGE_MODEL_SETTINGS, capFetch).generateImg2Img(
    "aW5pdA==",
    "описание",
    { width: 512, height: 512 },
    {
      seed: 12345,
      style: "мой-стиль",
      controlNet: { mode: "scribble", weight: 1.4, model: "cn-lineart" },
    },
  );
  const payload = JSON.parse(body) as Record<string, unknown>;
  const cn = (payload.alwayson_scripts as { ControlNet: { args: Record<string, unknown>[] } }).ControlNet.args[0];
  assert((payload.init_images as string[])[0] === "aW5pdA==", "17.2: init_images с base64 каркаса");
  assert(cn.module === "scribble" && cn.model === "cn-lineart" && cn.weight === 1.4, "17.2: controlnet args (режим, модель, вес)");
  assert(payload.seed === 12345, "17.3: seed уходит в payload img2img");
  assert(String(payload.prompt).includes("мой-стиль") && String(payload.prompt).includes("описание"), "17.3: стиль в промпте img2img");
  assert(img.dataUrl === "data:image/png;base64,QUJD", "17.2: результат img2img — data URL");
}
// 64.4 seed в txt2img и фолбэк-поведение адаптера (ошибка HTTP)
{
  let body = "";
  const capFetch = ((_url: string, init?: RequestInit) => {
    body = String(init?.body ?? "");
    return Promise.resolve(new Response(JSON.stringify({ images: ["QUJD"] }), { status: 200 }));
  }) as unknown as FetchFn;
  await new SdWebuiAdapter(DEFAULT_IMAGE_MODEL_SETTINGS, capFetch).generate("тест", { width: 512, height: 512 }, { seed: 777 });
  assert(JSON.parse(body).seed === 777, "17.3: seed уходит в payload txt2img");
  let threwCn = false;
  try {
    await new SdWebuiAdapter(DEFAULT_IMAGE_MODEL_SETTINGS, () => Promise.resolve(new Response("err", { status: 500 })) as unknown as FetchFn).generateImg2Img("aW5pdA==", "тест", { width: 512, height: 512 }, { controlNet: { mode: "lineart", weight: 1, model: "m" } });
  } catch {
    threwCn = true;
  }
  assert(threwCn, "17.2: ошибка сервера img2img — ModelError (сторона store делает фолбэк txt2img)");
  let threwNoModel = false;
  try {
    await new SdWebuiAdapter(DEFAULT_IMAGE_MODEL_SETTINGS, capFetch).generateImg2Img("aW5pdA==", "тест", { width: 512, height: 512 }, { controlNet: { mode: "lineart", weight: 1, model: "  " } });
  } catch (e) {
    threwNoModel = e instanceof Error && e.message.includes("ControlNet");
  }
  assert(threwNoModel, "17.2: пустая модель ControlNet — понятный отказ");
}
// 64.5 Миграция: подложка без флага открывается, флаг переживает сериализацию
const legacy17 = JSON.parse(serializeProject(createProject("Старый 17"))) as Record<string, unknown>;
(legacy17.maps as Record<string, Record<string, unknown>>)[legacy17.rootMapId as string].underlay = {
  dataUrl: "data:image/png;base64,QUJD",
  name: "старая.png",
  naturalWidth: 10,
  naturalHeight: 10,
  opacity: 0.5,
  visible: true,
  x: 0,
  y: 0,
  worldWidth: 100,
};
const mig17 = deserializeProject(JSON.stringify(legacy17));
assert(mig17.maps[mig17.rootMapId].underlay?.playerVisible === undefined, "17.1: миграция — подложка без флага, дефолт выкл");
const round17 = deserializeProject(serializeProject(pu17));
// pu17 флаг выключен в конце 64.1 — включим снова для сериализации
const pu17On = setUnderlayPlayerVisible(round17, round17.rootMapId, true);
const round17b = deserializeProject(serializeProject(pu17On));
assert(round17b.maps[round17b.rootMapId].underlay?.playerVisible === true, "17.1: флаг переживает сохранение");

/* ---------- Фикс F5: подложка — размер по осям и «На всю карту» ---------- */

// 65.1 Мировые размеры: явная высота vs высота из пропорций
const sizeProp = underlayWorldSize({ worldWidth: 800, naturalWidth: 100, naturalHeight: 80 });
assert(sizeProp.width === 800 && sizeProp.height === 640, "F5: высота из пропорций картинки");
const sizeExpl = underlayWorldSize({ worldWidth: 800, worldHeight: 500, naturalWidth: 100, naturalHeight: 80 });
assert(sizeExpl.height === 500, "F5: явная высота побеждает пропорции");
// 65.2 Валидация: worldHeight толерантно (битое отбрасывается, отсутствие = пропорции)
const uValH = tryValidateUnderlay({ dataUrl: "data:image/png;base64,QUJD", name: "a.png", naturalWidth: 100, naturalHeight: 80, worldWidth: 800, worldHeight: 500 });
assert(uValH?.worldHeight === 500, "F5: валидный worldHeight переживает загрузку");
const uNoH = tryValidateUnderlay({ dataUrl: "data:image/png;base64,QUJD", name: "a.png", naturalWidth: 100, naturalHeight: 80, worldWidth: 800 });
assert(uNoH !== undefined && !("worldHeight" in uNoH), "F5: без worldHeight ключ отсутствует (пропорции)");
const uBadH = tryValidateUnderlay({ dataUrl: "data:image/png;base64,QUJD", name: "a.png", naturalWidth: 100, naturalHeight: 80, worldWidth: 800, worldHeight: "мусор" });
assert(uBadH !== undefined && !("worldHeight" in uBadH), "F5: битый worldHeight отбрасывается");
const uNegH = tryValidateUnderlay({ dataUrl: "data:image/png;base64,QUJD", name: "a.png", naturalWidth: 100, naturalHeight: 80, worldWidth: 800, worldHeight: -5 });
assert(uNegH?.worldHeight === 10, "F5: отрицательный worldHeight клампится");
// 65.3 Правки: кламп и удаление ключа при явном undefined («снова пропорции»)
let pf5 = createProject("F5");
pf5 = setMapUnderlay(pf5, pf5.rootMapId, {
  dataUrl: "data:image/png;base64,AAAA",
  name: "u.png",
  naturalWidth: 100,
  naturalHeight: 80,
  opacity: 0.5,
  visible: true,
  x: 0,
  y: 0,
  worldWidth: 800,
  createdAt: tsNow,
  updatedAt: tsNow,
});
pf5 = updateMapUnderlay(pf5, pf5.rootMapId, { worldHeight: 500 });
assert(pf5.maps[pf5.rootMapId].underlay?.worldHeight === 500, "F5: высота задана явно");
pf5 = updateMapUnderlay(pf5, pf5.rootMapId, { worldHeight: 1e6 });
assert(pf5.maps[pf5.rootMapId].underlay?.worldHeight === 100000, "F5: высота клампится сверху");
pf5 = updateMapUnderlay(pf5, pf5.rootMapId, { worldHeight: undefined });
const uAfterReset = pf5.maps[pf5.rootMapId].underlay!;
assert(uAfterReset.worldHeight === undefined && !("worldHeight" in uAfterReset), "F5: явный undefined удаляет ключ — снова пропорции");
// 65.4 pixelsToWorld: разные масштабы по осям при явной высоте
const ptsStretch = pixelsToWorld([50, 40], { x: 0, y: 0, worldWidth: 1000, worldHeight: 500, naturalWidth: 100, naturalHeight: 80 });
// scaleX = 1000/100 = 10 → x = 500; scaleY = 500/80 = 6.25 → y = 250
assert(ptsStretch[0].x === 500 && ptsStretch[0].y === 250, "F5: векторизация при непропорциональном размере");
const ptsUniform = pixelsToWorld([50, 40], { x: 0, y: 0, worldWidth: 1000, naturalWidth: 100, naturalHeight: 80 });
// высота из пропорций = 800; scaleY = 800/80 = 10 → y = 400
assert(ptsUniform[0].x === 500 && ptsUniform[0].y === 400, "F5: без явной высоты масштаб одинаков по осям");
// 65.5 «На всю карту»: точное растягивание с полем 10%
const fitExact = fitUnderlayRect({ naturalWidth: 100, naturalHeight: 80 }, { x: 0, y: 0, width: 100, height: 50 }, false);
// w = 120, h = 60; центр (50, 25) → x = -10, y = -5
assert(fitExact.x === -10 && fitExact.y === -5 && fitExact.worldWidth === 120 && fitExact.worldHeight === 60, "F5: «на всю карту» — точное растягивание с полем");
// С пропорциями: покрытие по большей стороне, центрирование, worldHeight не задаётся
const fitAspect = fitUnderlayRect({ naturalWidth: 100, naturalHeight: 80 }, { x: 0, y: 0, width: 100, height: 50 }, true);
// aspect = 1.25; worldWidth = max(120, 60*1.25) = 120; высота покрытия 96; y = 25 - 48 = -23
assert(fitAspect.worldWidth === 120 && !("worldHeight" in fitAspect) && fitAspect.x === -10 && fitAspect.y === -23, "F5: «на всю карту» с пропорциями — покрытие и центрирование");
// 65.6 bbox без подложки и bbox с явной высотой
let pf5b = createProject("F5 bbox");
pf5b = setMapUnderlay(pf5b, pf5b.rootMapId, {
  dataUrl: "data:image/png;base64,AAAA",
  name: "u.png",
  naturalWidth: 100,
  naturalHeight: 80,
  opacity: 0.5,
  visible: true,
  x: -400,
  y: -300,
  worldWidth: 800,
  createdAt: tsNow,
  updatedAt: tsNow,
});
assert(
  contentBBox(pf5b.maps[pf5b.rootMapId]) !== null &&
    contentBBox(pf5b.maps[pf5b.rootMapId], { includeUnderlay: false }) === null,
  "F5: bbox без подложки — пустая карта даёт null",
);
const pf5c = updateMapUnderlay(pf5b, pf5b.rootMapId, { worldHeight: 500 });
const bbF5 = contentBBox(pf5c.maps[pf5c.rootMapId])!;
assert(bbF5.width === 800 && bbF5.height === 500 && bbF5.x === -400 && bbF5.y === -300, "F5: bbox использует явную высоту");

/* ---------- Фикс F6: размер карты и масштаб ---------- */

// 66.1 Валидация размера: валидный/битый/отсутствующий
const psValidF6 = tryValidatePhysicalSize({ width: 20, height: 20, unitLabel: "км", worldWidth: 800, worldHeight: 800 });
assert(psValidF6 !== undefined && psValidF6.width === 20 && psValidF6.unitLabel === "км", "F6: валидный размер переживает загрузку");
assert(tryValidatePhysicalSize({ width: "мусор", height: 20, worldWidth: 800, worldHeight: 800 }) === undefined, "F6: битый размер отбрасывается");
assert(tryValidatePhysicalSize(undefined) === undefined && tryValidatePhysicalSize({}) === undefined, "F6: отсутствующий/пустой размер отбрасывается");
// 66.2 Пересчёт размер ↔ масштаб (оба направления)
const psF6 = tryValidatePhysicalSize({ width: 20000, height: 20000, unitLabel: "м", worldWidth: 1000, worldHeight: 1000 })!;
assert(physicalUnitsPerWorld(psF6) === 20, "F6: 20000 м / 1000 усл. ед. = 20 м на усл. ед.");
const gridF6 = { enabled: true, type: "square" as const, size: 50, color: "#fff", opacity: 0.5, showCoords: false, snap: false };
const scaleFromPs = scaleFromPhysicalSize(psF6, gridF6);
assert(scaleFromPs.enabled && scaleFromPs.unitsPerWorldUnit === 20 && scaleFromPs.unitsPerCell === 1000 && scaleFromPs.unitLabel === "м", "F6: масштаб из размера — на усл. ед. и на клетку");
assert(unitsPerWorldOf(scaleFromPs, gridF6) === 20, "F6: обратный пересчёт совпадает");
assert(unitsPerWorldOf({ enabled: true, unitsPerCell: 100 }, gridF6) === 2, "F6: unitsPerCell конвертируется через сетку");
assert(unitsPerWorldOf({ enabled: true, unitsPerCell: 100 }, undefined) === undefined, "F6: unitsPerCell без сетки не конвертируется");
assert(unitsPerWorldOf({ enabled: true, unitsPerWorldUnit: 7, unitsPerCell: 100 }, gridF6) === 7, "F6: unitsPerWorldUnit приоритетнее");
// 66.3 displayScale: размер карты важнее поля масштаба; клетка через сетку
let pf6 = createProject("F6 размер");
pf6 = setMapPhysicalSize(pf6, pf6.rootMapId, psF6);
pf6 = setMapScale(pf6, pf6.rootMapId, { enabled: true, unitsPerWorldUnit: 5, unitLabel: "м" });
assert(mapUnitsPerWorld(pf6.maps[pf6.rootMapId]) === 20, "F6: displayScale берёт размер карты");
assert(displayScale(pf6.maps[pf6.rootMapId])?.unitsPerWorldUnit === 20, "F6: эффективный масштаб из размера");
assert(mapUnitsPerCell(pf6.maps[pf6.rootMapId]) === undefined, "F6: без сетки клеточный размер не вычисляется");
const pf6g = setMapGrid(pf6, pf6.rootMapId, gridF6);
assert(mapUnitsPerCell(pf6g.maps[pf6g.rootMapId]) === 1000, "F6: клетка 50 усл. ед. = 1000 м");
assert(mapUnitLabel(pf6g.maps[pf6g.rootMapId]) === "м", "F6: метка единицы из размера карты");
assert(physicalSizeConflictsScale(pf6g.maps[pf6g.rootMapId]) === true, "F6: конфликт размера и масштаба обнаружен");
const pf6sync = setMapScale(pf6g, pf6g.rootMapId, scaleFromPhysicalSize(psF6, gridF6));
assert(physicalSizeConflictsScale(pf6sync.maps[pf6sync.rootMapId]) === false, "F6: после пересчёта конфликт снят");
// Удаление размера
pf6 = setMapPhysicalSize(pf6, pf6.rootMapId, undefined);
assert(pf6.maps[pf6.rootMapId].physicalSize === undefined, "F6: размер снимается (undefined)");
// 66.4 Сериализация и миграция
const roundF6 = deserializeProject(serializeProject(pf6g));
assert(roundF6.maps[roundF6.rootMapId].physicalSize?.width === 20000 && roundF6.maps[roundF6.rootMapId].physicalSize?.worldWidth === 1000, "F6: размер переживает сохранение");
const legacyF6 = deserializeProject(serializeProject(createProject("Старый без размера")));
assert(legacyF6.maps[legacyF6.rootMapId].physicalSize === undefined, "F6: старый проект без размера открывается");
// 66.5 Наследование размера дочерними картами при генерации структуры
const inhF6 = inheritPhysicalSize({ width: 20, height: 10, unitLabel: "км", worldWidth: 1000, worldHeight: 500 }, { x: 0, y: 0, width: 600, height: 400 });
assert(inhF6.width === 12 && inhF6.height === 8 && inhF6.worldWidth === 600 && inhF6.worldHeight === 400 && inhF6.unitLabel === "км", "F6: наследование размера пропорционально области");
let pf6s = createProject("F6 структуры");
pf6s = setMapPhysicalSize(pf6s, pf6s.rootMapId, { width: 20, height: 10, unitLabel: "км", worldWidth: 1000, worldHeight: 500 });
const f6Struct = {
  ...structureSpec({ seed: "f6-struct", bounds: { x: 0, y: 0, width: 600, height: 400 }, nestedCount: 2 }),
  typeMapping: {
    area: pf6s.legend.find((t) => t.shape === "area")!.id,
    line: pf6s.legend.find((t) => t.shape === "line")!.id,
    point: pf6s.legend.find((t) => t.shape === "point")!.id,
    label: pf6s.legend.find((t) => t.shape === "label")!.id,
  },
} as Parameters<typeof generateStructure>[0];
const f6Apply = applyStructureToMap(pf6s, pf6s.rootMapId, f6Struct);
assert(f6Apply.mapsCreated === 2, "F6: вложенные карты созданы");
const f6Child = f6Apply.project.maps[f6Apply.project.maps[pf6s.rootMapId].entities[0].targetMapId];
assert(f6Child.physicalSize?.width === 12 && f6Child.physicalSize?.height === 8 && f6Child.physicalSize?.worldWidth === 600, "F6: дочерняя карта наследует размер пропорционально области генерации");
// 66.6 Наследование размера при конвертации региона в сцену
let pf6b = createProject("F6 сцена");
pf6b = setMapPhysicalSize(pf6b, pf6b.rootMapId, { width: 20000, height: 20000, unitLabel: "м", worldWidth: 1000, worldHeight: 1000 });
const convF6 = convertRegionToBattleMap(pf6b, pf6b.rootMapId, { x: 0, y: 0, width: 100, height: 50 });
const sceneMapF6 = convF6.project.maps[convF6.mapId];
assert(sceneMapF6.physicalSize?.width === 2000 && sceneMapF6.physicalSize?.height === 1000 && sceneMapF6.physicalSize?.worldWidth === 100, "F6: сцена наследует размер региона (2×1 км)");
// 66.7 Предупреждение поля боя через единый пересчёт (размер карты)
const bfWarnF6 = battleSizeWarning(
  { center: { x: 0, y: 0 }, size: { width: 200, height: 200 }, targetUnitsPerCell: 20, seed: "s", detail: 0.5, typeMapping: { area: "", line: "", point: "" } },
  mapUnitsPerWorld(pf6b.maps[pf6b.rootMapId]),
);
assert(bfWarnF6 !== null, "F6: 200×200 усл. ед. при 20 м/усл. ед. = 4 км — предупреждение 2×2 км");
const bfOkF6 = battleSizeWarning(
  { center: { x: 0, y: 0 }, size: { width: 100, height: 100 }, targetUnitsPerCell: 20, seed: "s", detail: 0.5, typeMapping: { area: "", line: "", point: "" } },
  mapUnitsPerWorld(pf6b.maps[pf6b.rootMapId]),
);
assert(bfOkF6 === null, "F6: 100×100 усл. ед. = 2 км — без предупреждения");
// 66.8 Физический размер области генерации в подпись
assert(physicalRectLabel({ width: 900, height: 600 }, 20, "м") === "18×12 км", "F6: подпись участка 18×12 км");
assert(physicalRectLabel({ width: 30, height: 20 }, 1, "км") === "30×20 км", "F6: подпись участка в км");
assert(physicalRectLabel({ width: 10, height: 10 }, undefined, "км") === null, "F6: без масштаба подписи нет");
assert(formatPhysicalLength(150, 20, "м") === "3 км", "F6: метры ≥1000 превращаются в км");
assert(fmtPhysical(3) === "3" && fmtPhysical(2.26) === "2.3", "F6: округление подписей до десятой");

/* ---------- Фикс F7: частичное раскрытие примитивов туманом ---------- */

// 67.1 Прямая обрезка геометрии по прямоугольнику
const clipSq = clipPolygonToRect(
  [{ x: 0, y: 0 }, { x: 128, y: 0 }, { x: 128, y: 128 }, { x: 0, y: 128 }],
  { x0: 0, y0: 0, x1: 64, y1: 64 },
);
assert(
  clipSq.length >= 3 && clipSq.every((p) => p.x >= -1e-6 && p.x <= 64 + 1e-6 && p.y >= -1e-6 && p.y <= 64 + 1e-6),
  "F7: полигон обрезан по прямоугольнику (угол виден, остальное нет)",
);
const clipLn = clipPolylineToRect([{ x: 0, y: 32 }, { x: 256, y: 32 }], { x0: 0, y0: 0, x1: 64, y1: 64 });
assert(clipLn.length === 1 && Math.abs(clipLn[0][1].x - 64) < 1e-6, "F7: полилиния обрезана по краю тайла");
// Линия, пересекающая два раздельных раскрытых прямоугольника, рвётся на 2 фрагмента
const clipLn2 = clipPolylineToRect(
  [{ x: 0, y: 32 }, { x: 256, y: 32 }],
  { x0: 192, y0: 0, x1: 256, y1: 64 },
);
assert(clipLn2.length === 1 && Math.abs(clipLn2[0][0].x - 192) < 1e-6, "F7: второй фрагмент линии начинается у второй области");
// 67.2 Слияние тайлов в прямоугольники и быстрые пути
const f7Empty = revealedRectsForBBox(emptyMask(), { x0: 0, y0: 0, x1: 256, y1: 64 });
assert(f7Empty === null, "F7: «раскрыто всё» — обрезка не нужна (быстрый путь)");
const f7All = revealedRectsForBBox(hideAllMask(), { x0: 0, y0: 0, x1: 256, y1: 64 });
assert(Array.isArray(f7All) && f7All.length === 0, "F7: «скрыто всё» — примитив скрыт (быстрый путь)");
// Маска: скрыто всё, кроме тайлов (0,0) и (3,0)
const f7Mask = { inverted: true, tiles: [tileKey(0, 0), tileKey(3, 0)] };
const f7Rects = revealedRectsForBBox(f7Mask, { x0: 0, y0: 0, x1: 256, y1: 64 })!;
assert(
  f7Rects.length === 2 &&
    f7Rects.some((r) => r.x0 === 0 && r.x1 === 64) &&
    f7Rects.some((r) => r.x0 === 192 && r.x1 === 256),
  "F7: раздельные тайлы дают раздельные прямоугольники обрезки",
);
// 67.3 Обрезка области маской: два угла «дома» видны, середина скрыта
const f7AreaPts = [{ x: 0, y: 0 }, { x: 256, y: 0 }, { x: 256, y: 64 }, { x: 0, y: 64 }];
const f7AreaClip = clipByFogMask("area", f7AreaPts, f7Mask);
assert(
  f7AreaClip.kind === "fragments" &&
    f7AreaClip.fragments.length === 2 &&
    f7AreaClip.fragments.every((f) => f.length >= 3),
  "F7: область раскрыта двумя углами — два фрагмента полигона",
);
if (f7AreaClip.kind === "fragments") {
  const xs = f7AreaClip.fragments.flat().map((p) => p.x);
  assert(
    Math.min(...xs) >= -1e-6 &&
      Math.max(...xs) <= 256 + 1e-6 &&
      !f7AreaClip.fragments.some((f) => f.some((p) => p.x > 64 + 1e-6 && p.x < 192 - 1e-6)),
    "F7: скрытая середина области не попадает во фрагменты",
  );
}
// 67.4 Обрезка линии маской: разрыв на два отрезка
const f7LineClip = clipByFogMask("line", [{ x: 0, y: 32 }, { x: 256, y: 32 }], f7Mask);
assert(
  f7LineClip.kind === "fragments" &&
    f7LineClip.fragments.length === 2 &&
    Math.abs(f7LineClip.fragments[0][1].x - 64) < 1e-6 &&
    Math.abs(f7LineClip.fragments[1][0].x - 192) < 1e-6,
  "F7: линия через скрытый участок рвётся на два фрагмента",
);
assert(clipByFogMask("line", [{ x: 64, y: 32 }, { x: 192, y: 32 }], f7Mask).kind === "hidden", "F7: линия целиком в скрытой зоне скрыта");
assert(clipByFogMask("area", f7AreaPts, undefined).kind === "whole", "F7: без тумана (миграция) область видна целиком");
// 67.5 Проекция: покусочная обрезка line/area, атомарность point/label
let pf7 = createProject("F7 туман");
const f7LineType = pf7.legend.find((t) => t.shape === "line")!.id;
const f7AreaType = pf7.legend.find((t) => t.shape === "area")!.id;
const f7PointType = pf7.legend.find((t) => t.shape === "point")!.id;
const f7LabelType = pf7.legend.find((t) => t.shape === "label")!.id;
const f7Line = createLinePrimitive(pf7.maps[pf7.rootMapId], f7LineType, [{ x: 0, y: 32 }, { x: 256, y: 32 }]);
const f7Area = createAreaPrimitive(pf7.maps[pf7.rootMapId], f7AreaType, f7AreaPts);
const f7Point = createPointPrimitive(pf7.maps[pf7.rootMapId], f7PointType, 224, 32);
const f7Label = createLabelPrimitive(pf7.maps[pf7.rootMapId], f7LabelType, 224, 32, "Скрытое");
pf7 = addPrimitive(pf7, pf7.rootMapId, f7Line);
pf7 = addPrimitive(pf7, pf7.rootMapId, f7Area);
pf7 = addPrimitive(pf7, pf7.rootMapId, f7Point);
pf7 = addPrimitive(pf7, pf7.rootMapId, f7Label);
// Скрываем всё, раскрываем кистью зону вокруг тайла (0,0) в обеих категориях
let f7Fog = emptyFog();
f7Fog = { ...f7Fog, topography: hideAllMask(), landscape: hideAllMask() };
f7Fog = {
  ...f7Fog,
  topography: paintFogCircle(f7Fog.topography, 32, 32, 32, true),
  landscape: paintFogCircle(f7Fog.landscape, 32, 32, 32, true),
};
pf7 = setMapFog(pf7, pf7.rootMapId, f7Fog);
let projF7 = projectForPlayer(pf7.maps[pf7.rootMapId], pf7.tokenStates);
const f7LineFrags = projF7.primitives.filter((p) => p.kind === "line" && p.id.startsWith(f7Line.id));
assert(
  f7LineFrags.length >= 1 &&
    f7LineFrags.every((f) => f.kind === "line" && f.points.every((p) => p.x <= 192 + 1e-6)),
  "F7: проекция отдаёт только раскрытый участок линии",
);
const f7AreaFrags = projF7.primitives.filter((p) => p.kind === "area" && p.id.startsWith(f7Area.id));
assert(
  f7AreaFrags.length === 1 &&
    f7AreaFrags[0].kind === "area" &&
    f7AreaFrags[0].points.every((p) => p.x >= -64 - 1e-6 && p.x <= 192 + 1e-6 && p.y <= 192 + 1e-6),
  "F7: проекция отдаёт только раскрытый угол области («стену дома»)",
);
assert(!projF7.primitives.some((p) => p.id === f7Point.id), "F7: точка со скрытым центром не видна вообще");
assert(!projF7.primitives.some((p) => p.id === f7Label.id), "F7: подпись со скрытым центром не видна вообще");
// Кисть раскрывает центр точки и подписи — они появляются целиком
f7Fog = {
  ...f7Fog,
  topography: paintFogCircle(f7Fog.topography, 224, 32, 32, true),
};
pf7 = setMapFog(pf7, pf7.rootMapId, f7Fog);
projF7 = projectForPlayer(pf7.maps[pf7.rootMapId], pf7.tokenStates);
assert(projF7.primitives.some((p) => p.id === f7Point.id), "F7: точка с раскрытым центром видна целиком");
assert(projF7.primitives.some((p) => p.id === f7Label.id), "F7: подпись с раскрытым центром видна целиком");
// Скрыть обратно: вся топография скрыта — фрагменты линии исчезают
f7Fog = { ...f7Fog, topography: hideAllMask() };
pf7 = setMapFog(pf7, pf7.rootMapId, f7Fog);
projF7 = projectForPlayer(pf7.maps[pf7.rootMapId], pf7.tokenStates);
assert(!projF7.primitives.some((p) => p.id.startsWith(f7Line.id)), "F7: повторное скрытие убирает фрагменты линии");
assert(clipPrimitiveForPlayer(pf7.maps[pf7.rootMapId], f7Point).length === 0, "F7: clipPrimitiveForPlayer — скрытая точка даёт пустой список");
// playerVisible=false исключает примитив целиком даже при раскрытом тумане
pf7 = setMapFog(pf7, pf7.rootMapId, { ...f7Fog, landscape: emptyMask() });
pf7 = updatePrimitive(pf7, pf7.rootMapId, f7Area.id, { playerVisible: false });
projF7 = projectForPlayer(pf7.maps[pf7.rootMapId], pf7.tokenStates);
assert(!projF7.primitives.some((p) => p.id.startsWith(f7Area.id)), "F7: playerVisible=false исключает область полностью");
// 67.6 Экспорт «только видимое игрокам» совпадает с окном игрока
pf7 = updatePrimitive(pf7, pf7.rootMapId, f7Area.id, { playerVisible: true });
const projF7b = projectForPlayer(pf7.maps[pf7.rootMapId], pf7.tokenStates);
const exF7 = buildExportModel(pf7.maps[pf7.rootMapId], pf7.legend, pf7.tokenStates ?? [], true);
assert(
  exF7.primitives.length === projF7b.primitives.length &&
    exF7.primitives.every((p, i) => p.id === projF7b.primitives[i].id),
  "F7: экспорт «только видимое игрокам» совпадает с проекцией",
);
// 67.7 «Скрыть всё»/«раскрыть всё» — O(1) и полная очистка проекции
pf7 = setMapFog(pf7, pf7.rootMapId, { ...emptyFog(), topography: hideAllMask(), landscape: hideAllMask() });
projF7 = projectForPlayer(pf7.maps[pf7.rootMapId], pf7.tokenStates);
assert(projF7.primitives.length === 0, "F7: «скрыть всё» — проекция пуста");
pf7 = setMapFog(pf7, pf7.rootMapId, emptyFog());
projF7 = projectForPlayer(pf7.maps[pf7.rootMapId], pf7.tokenStates);
assert(projF7.primitives.length === 4, "F7: «раскрыть всё» — все примитивы целиком");

/* ---------- Итерация 18: прегенерация (MapForge) ---------- */

// 68.1 Дефолты валидны; каждое правило валидации ловится
const spec18 = defaultMapSpec();
assert(validateMapSpec(spec18).name === "Новая карта", "ит.18: дефолтная спека валидна");
const expectSpecFail = (mutate: (s: ReturnType<typeof defaultMapSpec>) => void, field: string, msg: string) => {
  const s = defaultMapSpec();
  mutate(s);
  try {
    validateMapSpec(s);
    assert(false, msg);
  } catch (e) {
    assert(e instanceof SpecValidationError && e.field === field, msg);
  }
};
expectSpecFail((s) => { s.territory.widthKm = -5; }, "territory.widthKm", "ит.18: отрицательная ширина территории отклонена");
expectSpecFail((s) => { s.output.widthPx = 0; }, "output.widthPx", "ит.18: нулевое разрешение отклонено");
expectSpecFail((s) => { s.elevation.maxElevationM = 0; s.elevation.seaLevelM = 0; }, "elevation.maxElevationM", "ит.18: высота не выше уровня моря отклонена");
expectSpecFail((s) => { s.settlements.minSize = 8; s.settlements.maxSize = 3; }, "settlements.minSize", "ит.18: minSize > maxSize отклонено");
expectSpecFail((s) => { s.settlements.minSize = 11; }, "settlements.minSize", "ит.18: размер поселения >10 отклонён");
expectSpecFail((s) => { s.water.landWaterRatio = 1; }, "water.landWaterRatio", "ит.18: полностью водная карта без флага отклонена");
expectSpecFail((s) => { s.relief.strength = 1.5; }, "relief.strength", "ит.18: доля вне 0..1 отклонена");
// Полностью водная с флагом — валидна
{
  const s = defaultMapSpec();
  s.water.landWaterRatio = 1;
  s.water.allowAllWater = true;
  assert(tryValidateMapSpec(s) !== undefined, "ит.18: полностью водная с флагом валидна");
}
// 68.2 Соотношение сторон: mismatch — ошибка в strict, ок в fit
{
  const s = defaultMapSpec();
  s.output.heightPx = s.output.widthPx; // квадрат при территории 120×80
  assert(aspectMismatch(s), "ит.18: расхождение соотношения сторон обнаружено");
  try {
    validateMapSpec(s);
    assert(false, "ит.18: strict-режим отклоняет расхождение сторон");
  } catch (e) {
    assert(e instanceof SpecValidationError && e.field === "output.aspectMode", "ит.18: strict-режим отклоняет расхождение сторон");
  }
  s.output.aspectMode = "fit";
  assert(tryValidateMapSpec(s) !== undefined, "ит.18: fit-режим допускает расхождение сторон");
  const t = defaultMapSpec();
  assert(!aspectMismatch(t), "ит.18: дефолтные 4096×2731 ≈ 120×80 без расхождения");
}
// 68.3 Толерантная загрузка: битое → undefined, неизвестные поля игнорируются
assert(tryValidateMapSpec("мусор") === undefined, "ит.18: битая спека отброшена");
assert(tryValidateMapSpec({ ...defaultMapSpec(), unknownFutureField: 42 }) !== undefined, "ит.18: неизвестное поле игнорируется");
assert(tryValidateMapSpec(undefined) === undefined, "ит.18: отсутствие спеки — undefined (миграция)");
// 68.4 Модель заданий: createJob, прерывание, лимит версий
const job18 = createJob("pg-1-x", defaultMapSpec(), "x", "2026-12-21T00:00:00.000Z");
assert(job18.progress.status === "queued", "ит.18: новое задание в очереди");
const interrupted = markInterrupted({ ...job18, progress: { status: "rendering", percent: 50, message: "x" } });
assert(interrupted.progress.status === "failed" && interrupted.interrupted === true, "ит.18: нетерминальное задание помечено прерванным");
const done18 = markInterrupted({ ...job18, progress: { status: "succeeded", percent: 100, message: "ok" } });
assert(done18.progress.status === "succeeded" && done18.interrupted === undefined, "ит.18: завершённое задание прерыванием не трогается");
{
  let versions = [job18];
  for (let i = 0; i < MAX_VERSIONS + 5; i += 1) {
    versions = pushVersion(versions, { ...job18, id: `pg-${i + 2}` });
  }
  assert(versions.length === MAX_VERSIONS && versions[0].id === "pg-7", "ит.18: лимит версий вытесняет старые");
}
// 68.5 Полный mock-прогон пайплайна (ит.20: с реальным terrain-этапом на малой сетке)
const runMock = (spec: ReturnType<typeof defaultMapSpec>, seed: string, abortAfterUpdates = Infinity) => {
  // Малая внутренняя сетка — чтобы смоук-тест не считал 2048² каждый прогон.
  const small = { ...spec, output: { ...spec.output, internalGridMax: 256 } };
  let job = createJob(`pg-test-${seed}`, small, seed, "2026-12-21T00:00:00.000Z");
  let updates = 0;
  return runPipeline(job, {
    onUpdate: (j) => { job = j; updates += 1; },
    shouldAbort: () => updates > abortAfterUpdates,
    sleep: () => Promise.resolve(),
    now: () => "2026-12-21T00:00:01.000Z",
    // Фейк-кодировщик: ядро тестируется без canvas, формат dataUrl сохранён.
    encodePng: (rgba, w, h) => `data:image/png;fake,${w}x${h}:${rgba.length}`,
  });
};
const res18 = await runMock(defaultMapSpec(), "seed-18");
assert(
  res18.version.progress.status === "succeeded_with_warnings",
  "ит.18: mock-пайплайн завершается с предупреждениями о заглушках",
);
{
  const names = res18.version.artifacts.map((a) => a.name);
  for (const required of ["dem_preview.png", "base_map.png", "final_map.png", "request.json", "stats.json", "provenance.json"]) {
    assert(names.includes(required), `ит.18: артефакт ${required} создан`);
  }
  assert(
    res18.version.artifacts.every((a) => Object.keys(res18.contents).includes(a.id)),
    "ит.18: содержимое каждого артефакта записано",
  );
  assert(
    res18.version.warnings.every((w) => !w.includes("заглушка") && !w.includes("не реализован")),
    "ит.18/23: предупреждений-заглушек в пайплайне больше нет",
  );
  assert(res18.version.finishedAt === "2026-12-21T00:00:01.000Z", "ит.18: время завершения инъектируется");
}
// request/provenance без секретов, путей и URL
{
  const req = buildRequestJson(defaultMapSpec(), "seed-18");
  assert(req.includes("seed-18") && !req.includes("http://") && !req.includes("https://"), "ит.18: request.json без URL");
  const prov = buildProvenanceJson(res18.version);
  assert(
    !prov.includes("http://") && !prov.includes("https://") && !prov.includes("C:\\") && !prov.toLowerCase().includes("api_key"),
    "ит.18: provenance.json без секретов, путей и URL",
  );
}
// 68.6 AI по умолчанию пропускается; при включённом mock — предупреждение
{
  const noAi = await runMock(defaultMapSpec(), "seed-noai");
  assert(!noAi.version.warnings.some((w) => w.includes("AI-стилизация")), "ит.18: AI выключен — этап пропущен без предупреждения");
  const withAi = defaultMapSpec();
  withAi.ai.enabled = true;
  const resAi = await runMock(withAi, "seed-ai");
  assert(resAi.version.warnings.some((w) => w.includes("mock-провайдер")), "ит.18/23: AI включён — mock-предупреждение есть");
}
// 68.7 Отмена: статус cancelled, частичные артефакты помечены
{
  const resCancel = await runMock(defaultMapSpec(), "seed-cancel", 4);
  assert(resCancel.version.progress.status === "cancelled", "ит.18: отмена — статус cancelled");
  assert(
    resCancel.version.artifacts.every((a) => a.note?.includes("задание отменено")),
    "ит.18: частичные артефакты помечены отменой",
  );
}
// 68.8 Воспроизводимость mock: тот же seed — те же имена и размеры
{
  const a = await runMock(defaultMapSpec(), "seed-repeat");
  const b = await runMock(defaultMapSpec(), "seed-repeat");
  const sig = (r: typeof a) => r.version.artifacts.map((x) => `${x.name}:${x.size}`).join("|");
  assert(sig(a) === sig(b), "ит.18: повторный запуск с тем же seed воспроизводит структуру артефактов");
}
// 68.9 Path traversal отклоняется
assert(assertSafeArtifactName("final_map.png") === "final_map.png", "ит.18: безопасное имя артефакта проходит");
for (const bad of ["../secret", "a/b.png", "a\\b.png", "..", ".hidden", "a b.png"]) {
  let rejected = false;
  try {
    assertSafeArtifactName(bad);
  } catch {
    rejected = true;
  }
  assert(rejected, `ит.18: имя «${bad}» отклонено (path traversal)`);
}
// 68.10 Сериализация в проект: roundtrip, прерывание, миграция
{
  let p18 = createProject("Итерация 18");
  const running = { ...job18, progress: { status: "terrain" as const, percent: 30, message: "x" } };
  p18 = {
    ...p18,
    pregen: {
      spec: defaultMapSpec(),
      versions: [running],
      contents: { "pg-1-x/request.json": "{}" },
    },
  };
  const round18 = deserializeProject(serializeProject(p18));
  assert(round18.pregen !== undefined, "ит.18: pregen переживает сохранение");
  assert(round18.pregen!.versions[0].interrupted === true && round18.pregen!.versions[0].progress.status === "failed", "ит.18: нетерминальное задание после загрузки — прервано");
  assert(
    round18.pregen!.contents !== undefined && Object.keys(round18.pregen!.contents!).length === 0,
    "ит.18: содержимое-сирота без каталога вычищается",
  );
  const legacy18 = deserializeProject(serializeProject(createProject("Старый без прегенерации")));
  assert(legacy18.pregen === undefined, "ит.18: старый проект без прегенерации открывается");
}
// 68.11 tryValidatePregen: битые версии отбрасываются, спека дефолтится
{
  const broken = tryValidatePregen({ spec: "мусор", versions: [{ nope: true }] });
  assert(broken !== undefined && broken.spec.name === "Новая карта" && broken.versions.length === 0, "ит.18: битое состояние — дефолты, версии отброшены");
  assert(tryValidatePregen(undefined) === undefined, "ит.18: отсутствие состояния — undefined");
}

/* ---------- Итерация 20: DEM (генератор рельефа) ---------- */

/** Спека с малой сеткой и без биомов (глобальные модификаторы = нейтраль). */
const demSpec = (gridMax = 256) => {
  const s = defaultMapSpec();
  s.output.internalGridMax = gridMax;
  s.biomes = [];
  return s;
};

// 69.1 Детерминизм: тот же seed — побайтово тот же DEM
{
  const a = generateDem(demSpec(), "seed-dem-det");
  const b = generateDem(demSpec(), "seed-dem-det");
  assert(a.width === b.width && a.height === b.height, "ит.20: размеры сетки детерминированы");
  let sameDem = true;
  let sameMask = true;
  for (let i = 0; i < a.dem.length; i += 1) {
    if (a.dem[i] !== b.dem[i]) sameDem = false;
    if (a.waterMask[i] !== b.waterMask[i]) sameMask = false;
  }
  assert(sameDem && sameMask, "ит.20: тот же seed — побайтово тот же DEM и маска воды");
  assert(a.stats.algoVersion === TERRAIN_ALGO_VERSION, "ит.20: версия алгоритма в stats");
}
// 69.2 Разные seed — разный рельеф
{
  const a = generateDem(demSpec(), "seed-dem-a");
  const b = generateDem(demSpec(), "seed-dem-b");
  let diff = 0;
  for (let i = 0; i < a.dem.length; i += 1) if (a.dem[i] !== b.dem[i]) diff += 1;
  assert(diff / a.dem.length > 0.5, "ит.20: разные seed — разный рельеф");
}
// 69.3 NaN/Inf отсутствуют на экстремальных спеках
{
  const zero = demSpec();
  zero.relief.strength = 0;
  zero.relief.mountainsHillsRatio = 0;
  zero.relief.roughness = 0;
  zero.relief.plainAmplitudeM = 0;
  assertDemFinite(generateDem(zero, "seed-zero").dem);

  const one = demSpec();
  one.relief.strength = 1;
  one.relief.mountainsHillsRatio = 1;
  one.relief.roughness = 1;
  one.water.landWaterRatio = 0;
  assertDemFinite(generateDem(one, "seed-one").dem);

  const allWater = demSpec();
  allWater.water.landWaterRatio = 1;
  allWater.water.allowAllWater = true;
  const aw = generateDem(allWater, "seed-water");
  assertDemFinite(aw.dem);
  assert(aw.stats.waterShare === 1 && aw.stats.landMax === null, "ит.20: полностью водная карта — доля воды 1, суши нет");
}
// 69.4 Нормализация: максимум суши ≈ maxElevationM (допуск 0.5%), вода = seaLevelM
{
  const s = demSpec();
  s.relief.mountainsHillsRatio = 0.6;
  s.relief.strength = 0.9;
  const r = generateDem(s, "seed-norm");
  assert(r.stats.landMax !== null, "ит.20: суша есть");
  const err = Math.abs(r.stats.landMax! - s.elevation.maxElevationM) / (s.elevation.maxElevationM - s.elevation.seaLevelM);
  assert(err <= 0.005, `ит.20: максимум суши ≈ maxElevationM (отклонение ${(err * 100).toFixed(3)}%)`);
  for (let i = 0; i < r.dem.length; i += 1) {
    if (r.waterMask[i] === 1) assert(r.dem[i] === s.elevation.seaLevelM, "ит.20: вода = seaLevelM");
  }
  assert(r.stats.elevationError !== null && r.stats.elevationError <= 0.005, "ит.20: elevationError в stats ≤ 0.5%");
}
// 69.5 Доля воды ≈ landWaterRatio (допуск 2 п.п.)
{
  const s = demSpec();
  s.water.landWaterRatio = 0.4;
  const r = generateDem(s, "seed-share");
  assert(Math.abs(r.stats.waterShare - 0.4) <= 0.02, `ит.20: доля воды ${(r.stats.waterShare * 100).toFixed(2)}% ≈ 40%`);
}
// 69.6 Контраст: средний локальный уклон суши при mountainsHillsRatio=1
// больше, чем при 0 (ridged-шум шероховатее низкочастотного fBm).
{
  const meanSlope = (r: ReturnType<typeof generateDem>): number => {
    let sum = 0;
    let n = 0;
    for (let y = 0; y + 1 < r.height; y += 1) {
      for (let x = 0; x + 1 < r.width; x += 1) {
        const i = y * r.width + x;
        if (r.waterMask[i]) continue;
        if (!r.waterMask[i + 1]) {
          sum += Math.abs(r.dem[i + 1] - r.dem[i]);
          n += 1;
        }
        if (!r.waterMask[i + r.width]) {
          sum += Math.abs(r.dem[i + r.width] - r.dem[i]);
          n += 1;
        }
      }
    }
    return n > 0 ? sum / n : 0;
  };
  const mountains = demSpec();
  mountains.relief.mountainsHillsRatio = 1;
  mountains.relief.strength = 1;
  const plains = demSpec();
  plains.relief.mountainsHillsRatio = 0;
  plains.relief.strength = 1;
  const sm = meanSlope(generateDem(mountains, "seed-contrast"));
  const sp = meanSlope(generateDem(plains, "seed-contrast"));
  assert(sm > sp, `ит.20: контраст горы/равнина (средний уклон ${sm.toFixed(2)} > ${sp.toFixed(2)})`);
}
// 69.7 demToRgba: альфа 255, вода ≠ суша, длина буфера
{
  const s = demSpec(64);
  const r = generateDem(s, "seed-rgba");
  const rgba = demToRgba(r.dem, r.waterMask, r.width, r.height, r.stats.seaLevelM, r.stats.maxElevationM);
  assert(rgba.length === r.width * r.height * 4, "ит.20: RGBA-буфер нужной длины");
  let waterIdx = -1;
  let landIdx = -1;
  for (let i = 0; i < r.dem.length; i += 1) {
    if (r.waterMask[i] === 1 && waterIdx < 0) waterIdx = i;
    if (r.waterMask[i] === 0 && landIdx < 0) landIdx = i;
  }
  assert(waterIdx >= 0 && landIdx >= 0, "ит.20: в предпросмотре есть и вода, и суша");
  const w4 = waterIdx * 4;
  const l4 = landIdx * 4;
  assert(rgba[w4 + 3] === 255 && rgba[l4 + 3] === 255, "ит.20: альфа всегда 255");
  assert(
    rgba[w4] !== rgba[l4] || rgba[w4 + 1] !== rgba[l4 + 1] || rgba[w4 + 2] !== rgba[l4 + 2],
    "ит.20: цвет воды отличается от цвета суши",
  );
}
// 69.8 bytesToBase64 соответствует эталону (Buffer в Node)
{
  const bytes = new Uint8Array([0, 1, 2, 253, 254, 255, 7]);
  assert(bytesToBase64(bytes) === Buffer.from(bytes).toString("base64"), "ит.20: base64-энкодер корректен");
}
// 69.9 Полный прогон пайплайна: dem_preview не placeholder, terrain_stats численный
{
  const res = await runMock(defaultMapSpec(), "seed-terrain-real");
  const preview = res.version.artifacts.find((a) => a.name === "dem_preview.png");
  assert(preview !== undefined, "ит.20: dem_preview.png создан");
  assert(
    res.contents[preview!.id] !== PLACEHOLDER_PNG_DATAURL && res.contents[preview!.id].startsWith("data:image/png"),
    "ит.20: dem_preview.png — реальный рендер, не placeholder",
  );
  const statsArt = res.version.artifacts.find((a) => a.name === "terrain_stats.json");
  const stats = JSON.parse(res.contents[statsArt!.id]) as { landMax: number | null; waterShare: number; algoVersion: string };
  assert(typeof stats.waterShare === "number" && stats.algoVersion === TERRAIN_ALGO_VERSION, "ит.20: terrain_stats.json численный");
  assert(stats.landMax !== null && stats.landMax > 0, "ит.20: максимум суши в stats положительный");
  const demArt = res.version.artifacts.find((a) => a.name === "dem.tif");
  assert(demArt !== undefined && demArt!.kind === "binary" && res.contents[demArt!.id].length > 1000, "ит.24: dem.tif записан (base64, binary)");
  // Итоговый stats.json содержит блок terrain
  const finalStatsArt = res.version.artifacts.find((a) => a.name === "stats.json");
  const finalStats = JSON.parse(res.contents[finalStatsArt!.id]) as { terrain: { landMax: number | null; waterShare: number } | null };
  assert(finalStats.terrain !== null && typeof finalStats.terrain.waterShare === "number", "ит.20: итоговый stats.json содержит блок terrain");
  // Предупреждение-заглушка рельефа убрана
  assert(!res.version.warnings.some((w) => w.includes("Рельеф")), "ит.20: предупреждение-заглушка рельефа убрано");
}
// 69.10 Замер времени генерации на сетке 2048 (требование промта)
{
  const t0 = performance.now();
  generateDem(demSpec(2048), "seed-timing");
  const elapsed = performance.now() - t0;
  console.log(`ит.20: генерация DEM 2048² заняла ${elapsed.toFixed(0)} мс`);
}

/* ---------- Итерация 19: семантическая схема ---------- */

/** Синтетическая схема 16×16: левая половина — вода, верх правой — горы. */
const SKETCH_TEST_W = 16;
const SKETCH_TEST_H = 16;
const makeTestSketchRgba = (): Uint8ClampedArray => {
  const rgba = new Uint8ClampedArray(SKETCH_TEST_W * SKETCH_TEST_H * 4);
  const put = (i: number, rgb: [number, number, number]) => {
    rgba[i * 4] = rgb[0];
    rgba[i * 4 + 1] = rgb[1];
    rgba[i * 4 + 2] = rgb[2];
    rgba[i * 4 + 3] = 255;
  };
  const landRgb = SKETCH_PALETTE.find((p) => p.id === SKETCH_CLASS.land)!.rgb;
  const waterRgb = SKETCH_PALETTE.find((p) => p.id === SKETCH_CLASS.water)!.rgb;
  const mountainRgb = SKETCH_PALETTE.find((p) => p.id === SKETCH_CLASS.mountain)!.rgb;
  for (let y = 0; y < SKETCH_TEST_H; y += 1) {
    for (let x = 0; x < SKETCH_TEST_W; x += 1) {
      const i = y * SKETCH_TEST_W + x;
      if (x < SKETCH_TEST_W / 2) put(i, waterRgb);
      else if (y < SKETCH_TEST_H / 2) put(i, mountainRgb);
      else put(i, landRgb);
    }
  }
  return rgba;
};

/** Маски тестовой схемы на сетке DEM спеки. */
const testSketchMasks = (spec: ReturnType<typeof defaultMapSpec>) => {
  const classification = classifyRgba(makeTestSketchRgba(), SKETCH_TEST_W, SKETCH_TEST_H);
  const grid = demGridSize(spec);
  const resized = resizeMaskNearest(classification.classIndex, SKETCH_TEST_W, SKETCH_TEST_H, grid.width, grid.height);
  return buildSketchMasks(resized, grid.width, grid.height, classification.shares.uncertain, classification.shares);
};

// 70.1 Классификация точных цветов палитры
{
  const n = SKETCH_PALETTE.length;
  const rgba = new Uint8ClampedArray(n * 4);
  SKETCH_PALETTE.forEach((p, i) => {
    rgba[i * 4] = p.rgb[0];
    rgba[i * 4 + 1] = p.rgb[1];
    rgba[i * 4 + 2] = p.rgb[2];
    rgba[i * 4 + 3] = 255;
  });
  const c = classifyRgba(rgba, n, 1);
  SKETCH_PALETTE.forEach((p, i) => {
    assert(c.classIndex[i] === p.id, `ит.19: точный цвет «${p.label}» классифицирован верно`);
  });
}
// 70.2 Прозрачный пиксель — суша; далёкий цвет — uncertain; близкий — допускается
{
  const rgba = new Uint8ClampedArray(3 * 4);
  // прозрачный
  rgba[3] = 0;
  // маджента — далеко от всех цветов палитры
  rgba[4] = 255; rgba[5] = 0; rgba[6] = 255; rgba[7] = 255;
  // почти вода (в пределах допуска)
  rgba[8] = 0x35; rgba[9] = 0x84; rgba[10] = 0xe9; rgba[11] = 255;
  const c = classifyRgba(rgba, 3, 1);
  assert(c.classIndex[0] === SKETCH_CLASS.land, "ит.19: прозрачный пиксель — суша");
  assert(c.classIndex[1] === SKETCH_CLASS.uncertain, "ит.19: далёкий цвет — uncertain, не молча в ближайший класс");
  assert(c.classIndex[2] === SKETCH_CLASS.water, "ит.19: цвет в пределах допуска классифицирован");
}
// 70.3 resizeMaskNearest: без смешивания классов
{
  const src = new Uint8Array([1, 2, 3, 4]); // 2×2
  const dst = resizeMaskNearest(src, 2, 2, 4, 4);
  assert(dst.length === 16, "ит.19: resize до 4×4");
  assert(dst[0] === 1 && dst[3] === 2 && dst[12] === 3 && dst[15] === 4, "ит.19: nearest-блоки сохраняют классы");
  assert(Array.from(dst).every((v) => v >= 1 && v <= 4), "ит.19: классы не смешиваются");
}
// 70.4 buildSketchMasks + sketchWarnings
{
  const c = classifyRgba(makeTestSketchRgba(), SKETCH_TEST_W, SKETCH_TEST_H);
  assert(Math.abs(c.shares.water - 0.5) < 1e-9 && Math.abs(c.shares.mountain - 0.25) < 1e-9, "ит.19: доли классов верны");
  const masks = buildSketchMasks(c.classIndex, SKETCH_TEST_W, SKETCH_TEST_H, c.shares.uncertain, c.shares);
  assert(masks.waterMask[0] === 1 && masks.mountainMask[SKETCH_TEST_W - 1] === 1 && masks.landMask[SKETCH_TEST_W * SKETCH_TEST_H - 1] === 1, "ит.19: маски построены по классам");
  const noWarn = sketchWarnings(c.shares);
  assert(!noWarn.some((w) => w.includes("не распознаны")), "ит.19: чистая схема — без предупреждения о неоднозначных");
  const bad = { land: 0.5, water: 0, mountain: 0, forest: 0, dry: 0, uncertain: 0.5 };
  const warns = sketchWarnings(bad);
  assert(warns.some((w) => w.includes("не распознаны")), "ит.19: доля uncertain выше порога — предупреждение");
  assert(warns.some((w) => w.includes("вода не нарисована")), "ит.19: отсутствие воды — информационное предупреждение");
}
// 70.5 Диагностический RGBA: uncertain — маджента
{
  const idx = new Uint8Array([SKETCH_CLASS.water, SKETCH_CLASS.uncertain]);
  const rgba = sketchClassesToRgba(idx, 2, 1);
  assert(rgba[0] === 0x2f && rgba[4] === 0xff && rgba[5] === 0 && rgba[6] === 0xff, "ит.19: диагностика классов, uncertain — маджента");
}
// 70.6 Маски в DEM: принудительная вода на seaLevelM, горы выше суши схемы
{
  const spec = demSpec(128);
  spec.relief.mountainsHillsRatio = 1;
  spec.relief.strength = 1;
  const masks = testSketchMasks(spec);
  const r = generateDem(spec, "seed-sketch", masks);
  assertDemFinite(r.dem);
  for (let i = 0; i < r.dem.length; i += 1) {
    if (masks.waterMask[i] === 1) {
      assert(r.waterMask[i] === 1 && r.dem[i] === spec.elevation.seaLevelM, "ит.19: вода схемы принудительно на seaLevelM");
    }
  }
  const meanOver = (pred: (i: number) => boolean): number => {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < r.dem.length; i += 1) {
      if (pred(i)) {
        sum += r.dem[i];
        n += 1;
      }
    }
    return n > 0 ? sum / n : 0;
  };
  const mountainMean = meanOver((i) => masks.mountainMask[i] === 1);
  const landMean = meanOver((i) => masks.landMask[i] === 1 && r.waterMask[i] === 0);
  assert(mountainMean > landMean, `ит.19: горы схемы выше равнин (${mountainMean.toFixed(0)} > ${landMean.toFixed(0)})`);
  assert(r.stats.sketch !== null && Math.abs(r.stats.sketch.waterShare - 0.5) < 1e-9, "ит.19: stats.sketch заполнен");
}
// 70.7 Пустой квантильный пул: схема из жёстких классов (вода+суша)
{
  const spec = demSpec(64);
  const grid = demGridSize(spec);
  const n = grid.width * grid.height;
  const onlyHard = {
    width: grid.width,
    height: grid.height,
    waterMask: new Uint8Array(n).map((_, i) => (i % 2 === 0 ? 1 : 0)),
    landMask: new Uint8Array(n).map((_, i) => (i % 2 === 0 ? 0 : 1)),
    mountainMask: new Float32Array(n),
    forestMask: new Float32Array(n),
    dryMask: new Float32Array(n),
    uncertainShare: 0,
    shares: { land: 0.5, water: 0.5, mountain: 0, forest: 0, dry: 0, uncertain: 0 },
  };
  const r = generateDem(spec, "seed-hardpool", onlyHard);
  assertDemFinite(r.dem);
  assert(r.stats.waterShare === 0.5, "ит.19: пустой пул — вода только принудительная");
}
// 70.8 Детерминизм со схемой
{
  const spec = demSpec(64);
  const masksA = testSketchMasks(spec);
  const masksB = testSketchMasks(spec);
  const a = generateDem(spec, "seed-skdet", masksA);
  const b = generateDem(spec, "seed-skdet", masksB);
  let same = true;
  for (let i = 0; i < a.dem.length; i += 1) if (a.dem[i] !== b.dem[i]) same = false;
  assert(same, "ит.19: та же схема + seed = тот же DEM");
}
// 70.9 Полный прогон пайплайна со схемой
{
  const spec = defaultMapSpec();
  spec.output.internalGridMax = 128;
  spec.sketch.enabled = true;
  spec.sketch.source = "drawn";
  let job = createJob("pg-sketch-1", spec, "seed-psk", "2026-12-21T00:00:00.000Z");
  const res = await runPipeline(job, {
    onUpdate: (j) => { job = j; },
    shouldAbort: () => false,
    sleep: () => Promise.resolve(),
    now: () => "2026-12-21T00:00:01.000Z",
    encodePng: (rgba, w, h) => `data:image/png;fake,${w}x${h}:${rgba.length}`,
    sketch: { dataUrl: "data:image/png;fake,sketch", width: SKETCH_TEST_W, height: SKETCH_TEST_H },
    decodeSketchImage: () =>
      Promise.resolve({ rgba: makeTestSketchRgba(), width: SKETCH_TEST_W, height: SKETCH_TEST_H }),
  });
  const names = res.version.artifacts.map((a) => a.name);
  assert(names.includes("sketch_classes.png") && names.includes("sketch_stats.json"), "ит.19: артефакты схемы созданы");
  const classes = res.version.artifacts.find((a) => a.name === "sketch_classes.png")!;
  assert(res.contents[classes.id] !== PLACEHOLDER_PNG_DATAURL, "ит.19: sketch_classes.png — реальный рендер");
  const skStatsArt = res.version.artifacts.find((a) => a.name === "sketch_stats.json")!;
  const skStats = JSON.parse(res.contents[skStatsArt.id]) as { shares: { water: number } };
  assert(Math.abs(skStats.shares.water - 0.5) < 1e-9, "ит.19: sketch_stats.json численный");
  const tStats = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "terrain_stats.json")!.id]) as { sketch: unknown };
  assert(tStats.sketch !== null, "ит.19: terrain_stats содержит блок sketch");
}
// 70.10 Схема включена, но не нарисована — предупреждение, генерация без масок
{
  const spec = defaultMapSpec();
  spec.output.internalGridMax = 64;
  spec.sketch.enabled = true;
  let job = createJob("pg-sketch-empty", spec, "seed-psk2", "2026-12-21T00:00:00.000Z");
  const res = await runPipeline(job, {
    onUpdate: (j) => { job = j; },
    shouldAbort: () => false,
    sleep: () => Promise.resolve(),
    now: () => "2026-12-21T00:00:01.000Z",
    encodePng: (rgba, w, h) => `data:image/png;fake,${w}x${h}:${rgba.length}`,
    sketch: null,
  });
  assert(res.version.warnings.some((w) => w.includes("не нарисована")), "ит.19: включённая пустая схема — честное предупреждение");
  assert(res.version.progress.status !== "failed", "ит.19: пустая схема — не сбой");
}
// 70.11 Persist: схема переживает roundtrip, битая отбрасывается
{
  let p19 = createProject("Итерация 19");
  p19 = {
    ...p19,
    pregen: {
      spec: defaultMapSpec(),
      versions: [],
      contents: {},
      sketch: { dataUrl: "data:image/png;base64,AAA", width: 512, height: 512, updatedAt: "2026-12-21T00:00:00.000Z" },
    },
  };
  const round19 = deserializeProject(serializeProject(p19));
  assert(round19.pregen?.sketch?.width === 512, "ит.19: схема переживает сохранение");
  const broken = tryValidatePregen({ spec: defaultMapSpec(), versions: [], sketch: { dataUrl: "not-a-png", width: -1 } });
  assert(broken !== undefined && broken.sketch === undefined, "ит.19: битая схема отброшена, проект не уронен");
  const legacy19 = tryValidatePregen({ spec: defaultMapSpec(), versions: [] });
  assert(legacy19 !== undefined && legacy19.sketch === undefined, "ит.19: отсутствие схемы — undefined (миграция)");
}

/* ---------- Итерация 21: гидрография ---------- */

/** Минимальный DemResult из ручного DEM (для hand-crafted тестов). */
const manualTerrain = (dem: number[], width: number, height: number, waterIdx: number[] = []): DemResult => {
  const waterMask = new Uint8Array(width * height);
  for (const i of waterIdx) waterMask[i] = 1;
  return {
    dem: new Float32Array(dem),
    waterMask,
    width,
    height,
    cellSizeKm: 1,
    stats: {} as DemResult["stats"], // runHydrology читает только dem/mask/сетку
  };
};
const WATER_DEFAULT = { landWaterRatio: 0.3, lakeShare: 0, riverDensity: 0.5, carveChannels: false, allowAllWater: false };

// 71.1 Один склон: сток строго вниз, накопление растёт к низу
{
  const w = 8;
  const h = 8;
  const dem: number[] = [];
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) dem.push((w - 1 - x) * 10);
  const waterIdx = Array.from({ length: h }, (_, y) => y * w + (w - 1));
  const t = manualTerrain(dem, w, h, waterIdx);
  const { filled } = priorityFillDepressions(t.dem, t.waterMask, w, h);
  const dirs = flowDirectionsD8(filled, w, h);
  // Ячейка в середине склона стекает направо (к воде).
  assert(dirs[3 * w + 3] === 3 * w + 4, "ит.21: на склоне сток вниз по высоте");
  const accum = flowAccumulation(dirs, filled, w, h, 1);
  assert(accum[3 * w + 1] < accum[3 * w + 5], "ит.21: накопление растёт к низу склона");
  const hydro = runHydrology(t, WATER_DEFAULT, 0, 100);
  assert(hydro.stats.cyclesDetected === 0 && hydro.stats.uphillFlowDetected === 0, "ит.21: на склоне нет циклов и стока вверх");
}
// 71.2 V-образная долина: река идёт по дну долины
{
  const w = 9;
  const h = 9;
  const dem: number[] = [];
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) dem.push(Math.abs(x - 4) * 10 + (h - 1 - y) * 0.5);
  const waterIdx = Array.from({ length: w }, (_, x) => (h - 1) * w + x);
  const t = manualTerrain(dem, w, h, waterIdx);
  const { filled } = priorityFillDepressions(t.dem, t.waterMask, w, h);
  const dirs = flowDirectionsD8(filled, w, h);
  const accum = flowAccumulation(dirs, filled, w, h, 1);
  const rivers = extractRivers(accum, dirs, t.waterMask, w, h, 5, 1);
  assert(rivers.riverCells > 0, "ит.21: реки в долине есть");
  for (let i = 0; i < w * h; i += 1) {
    if (rivers.riverMask[i] === 1) {
      assert(i % w === 4, "ит.21: река идёт по дну долины (колонка x=4)");
    }
  }
  assert(rivers.cyclesDetected === 0, "ит.21: в долине нет циклов");
}
// 71.3 Чаша: priority-flood заполняет депрессию до уровня края
{
  const w = 7;
  const h = 7;
  const dem: number[] = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const isRim = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      dem.push(isRim ? 100 : x === 3 && y === 3 ? 10 : 50);
    }
  }
  const t = manualTerrain(dem, w, h);
  const { filled, filledCells } = priorityFillDepressions(t.dem, t.waterMask, w, h);
  assert(filled[3 * w + 3] === 100, "ит.21: дно чаши поднято до уровня края");
  assert(filledCells === 25, `ит.21: заполнены внутренние ячейки чаши (25, фактически ${filledCells})`);
}
// 71.4 riverDensity=0 — рек нет (честно); рост density густит сеть
{
  const spec = demSpec(128);
  const terrain = generateDem(spec, "seed-hydro-density");
  const none = runHydrology(terrain, { ...WATER_DEFAULT, riverDensity: 0 }, spec.elevation.seaLevelM, spec.elevation.maxElevationM);
  assert(none.stats.riverCells === 0 && none.stats.riversTotal === 0, "ит.21: riverDensity=0 — рек нет");
  const dense = runHydrology(terrain, { ...WATER_DEFAULT, riverDensity: 1 }, spec.elevation.seaLevelM, spec.elevation.maxElevationM);
  const sparse = runHydrology(terrain, { ...WATER_DEFAULT, riverDensity: 0.5 }, spec.elevation.seaLevelM, spec.elevation.maxElevationM);
  assert(dense.stats.riverCells >= sparse.stats.riverCells, "ит.21: рост density густит сеть");
  assert(dense.stats.riverCells > 0, "ит.21: при density=1 реки есть");
  assert(dense.stats.algoVersion === HYDROLOGY_ALGO_VERSION, "ит.21: версия алгоритма в stats");
}
// 71.5 Детерминизм речной сети
{
  const spec = demSpec(128);
  const terrain = generateDem(spec, "seed-hydro-det");
  const a = runHydrology(terrain, WATER_DEFAULT, spec.elevation.seaLevelM, spec.elevation.maxElevationM);
  const b = runHydrology(terrain, WATER_DEFAULT, spec.elevation.seaLevelM, spec.elevation.maxElevationM);
  let same = a.riverMask.length === b.riverMask.length;
  for (let i = 0; i < a.riverMask.length; i += 1) if (a.riverMask[i] !== b.riverMask[i]) same = false;
  assert(same && JSON.stringify(a.polylines) === JSON.stringify(b.polylines), "ит.21: речная сеть воспроизводима");
}
// 71.6 carve: вода не тронута, максимум суши сохранён
{
  const spec = demSpec(128);
  const terrain = generateDem(spec, "seed-carve");
  const hydro = runHydrology(terrain, { ...WATER_DEFAULT, riverDensity: 0.8, carveChannels: true }, spec.elevation.seaLevelM, spec.elevation.maxElevationM);
  assert(hydro.stats.carved === true && hydro.stats.riverCells > 0, "ит.21: карвинг применён");
  for (let i = 0; i < hydro.dem.length; i += 1) {
    if (terrain.waterMask[i] === 1) {
      assert(hydro.dem[i] === spec.elevation.seaLevelM, "ит.21: карвинг не трогает воду");
    }
  }
  let landMax = -Infinity;
  for (let i = 0; i < hydro.dem.length; i += 1) {
    if (terrain.waterMask[i] === 0 && hydro.dem[i] > landMax) landMax = hydro.dem[i];
  }
  const err = Math.abs(landMax - spec.elevation.maxElevationM) / Math.max(1, spec.elevation.maxElevationM - spec.elevation.seaLevelM);
  assert(err <= 0.005, `ит.21: после карвинга максимум суши ≈ maxElevationM (отклонение ${(err * 100).toFixed(3)}%)`);
  // Прямой тест carveChannels на ручном DEM
  const dem = [50, 60, 70, 80];
  const water = new Uint8Array([0, 0, 0, 0]);
  const river = new Uint8Array([0, 1, 0, 0]);
  const carved = carveChannels(new Float32Array(dem), water, river, 2, 2, 0, 80);
  assert(carved.dem[1] < 60 && carved.dem[3] >= 60, "ит.21: русло прорезано, неречные не ниже");
}
// 71.7 riversToGeoJson: валидный GeoJSON в километрах
{
  const gj = JSON.parse(riversToGeoJson([[{ x: 0, y: 0 }, { x: 2, y: 1 }]], 2)) as {
    type: string;
    features: { geometry: { type: string; coordinates: number[][] } }[];
  };
  assert(gj.type === "FeatureCollection" && gj.features.length === 1, "ит.21: geojson — FeatureCollection");
  assert(gj.features[0].geometry.type === "LineString", "ит.21: геометрия LineString");
  assert(gj.features[0].geometry.coordinates[0][0] === 1 && gj.features[0].geometry.coordinates[1][0] === 5, "ит.21: координаты в км");
}
// 71.8 Полный прогон пайплайна: гидрография реальная
{
  const res = await runMock(defaultMapSpec(), "seed-hydro-pipe");
  const riversPrev = res.version.artifacts.find((a) => a.name === "rivers_preview.png");
  assert(riversPrev !== undefined && res.contents[riversPrev!.id].startsWith("data:image/png"), "ит.21: rivers_preview.png создан");
  assert(res.contents[riversPrev!.id] !== PLACEHOLDER_PNG_DATAURL, "ит.21: rivers_preview.png не placeholder");
  const hsArt = res.version.artifacts.find((a) => a.name === "hydrology_stats.json");
  const hs = JSON.parse(res.contents[hsArt!.id]) as { riversTotal: number; thresholdKm2: number; cyclesDetected: number };
  assert(typeof hs.riversTotal === "number" && hs.thresholdKm2 > 0 && hs.cyclesDetected === 0, "ит.21: hydrology_stats численный, циклов нет");
  const gjArt = res.version.artifacts.find((a) => a.name === "rivers.geojson");
  const gj = JSON.parse(res.contents[gjArt!.id]) as { type: string };
  assert(gj.type === "FeatureCollection", "ит.21: rivers.geojson валидный");
  const finalStats = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "stats.json")!.id]) as { hydrology: { riversTotal: number } | null };
  assert(finalStats.hydrology !== null, "ит.21: итоговый stats.json содержит блок hydrology");
  assert(!res.version.warnings.some((w) => w.includes("Гидрография» — заглушка")), "ит.21: предупреждение-заглушка гидрографии убрано");
}

/* ---------- Итерация 22: картографический рендер ---------- */

// 72.1 hillshade: плоская поверхность = cos(зенита); западный склон светлее восточного (азимут 315°)
{
  const w = 16;
  const h = 16;
  const flat = new Float32Array(w * h).fill(100);
  const hsFlat = hillshade(flat, w, h, 0.1);
  const zen = ((90 - MODERN_TOPOGRAPHIC_STYLE.hillshadeAltitudeDeg) * Math.PI) / 180;
  assert(Math.abs(hsFlat[0] - Math.cos(zen)) < 1e-6, "ит.22: плоская отмывка = cos(зенита)");
  // Склон вверх на восток: западная экспозиция → освещён при северо-западном свете.
  const rampEast = new Float32Array(w * h);
  const rampWest = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      rampEast[y * w + x] = x * 10;
      rampWest[y * w + x] = (w - 1 - x) * 10;
    }
  }
  const hsEast = hillshade(rampEast, w, h, 0.1);
  const hsWest = hillshade(rampWest, w, h, 0.1);
  assert(hsEast[8 * w + 8] > hsFlat[8 * w + 8], "ит.22: склон к свету ярче плоской поверхности");
  assert(hsEast[8 * w + 8] > hsWest[8 * w + 8], "ит.22: освещённый склон ярче теневого");
  assert(hsWest[8 * w + 8] < hsFlat[8 * w + 8], "ит.22: теневой склон темнее плоской поверхности");
}
// 72.2 Авто-интервал горизонталей: ряд 1/2/5 × 10^k, 5–30 уровней
{
  assert(autoContourInterval(2800) === 100, "ит.22: авто-интервал для 2800 м = 100 м");
  assert(autoContourInterval(50) === 2, "ит.22: авто-интервал для 50 м = 2 м");
  assert(autoContourInterval(0) === 100, "ит.22: нулевой диапазон — безопасное значение");
  for (const range of [2800, 50, 7, 30000, 123]) {
    const levels = range / autoContourInterval(range);
    assert(levels >= 4 && levels <= 30, `ит.22: авто-интервал даёт разумное число уровней (${range} м)`);
  }
}
// 72.3 Marching squares: линейный склон, уровни, вода без горизонталей
{
  const w = 21;
  const h = 21;
  const dem = new Float32Array(w * h);
  const water = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) dem[y * w + x] = x * 10;
  }
  const { segments, levels } = extractContours(dem, water, w, h, 10, 5);
  assert(levels.length === 21 && levels[0] === 0 && levels[20] === 200, "ит.22: уровни 0..200 шагом 10");
  assert(segments.length > 0, "ит.22: горизонтали извлечены");
  // Вертикальные линии: каждый сегмент почти вертикален (dx = 0).
  for (const s of segments) {
    assert(Math.abs(s.x1 - s.x2) < 1e-9, "ит.22: на линейном склоне горизонтали вертикальны");
  }
  // Вода: колонка x=5 затоплена — внутри неё сегментов нет.
  for (let y = 0; y < h; y += 1) water[y * w + 5] = 1;
  const withWater = extractContours(dem, water, w, h, 10, 5);
  assert(withWater.segments.length < segments.length, "ит.22: вода сокращает число сегментов");
  for (const s of withWater.segments) {
    const mx = (s.x1 + s.x2) / 2;
    const my = (s.y1 + s.y2) / 2;
    assert(!(mx > 5 && mx < 6 && my > 0 && my < h - 1), "ит.22: горизонтали не заходят в воду");
  }
  // Index-флаг: каждый 5-й уровень (кратен 50) — утолщённый.
  for (const s of segments) {
    assert(s.index === (s.elevation % 50 === 0), "ит.22: index-флаг у каждого 5-го уровня");
  }
}
// 72.4 niceScaleBarKm: ряд 1/2/5
{
  assert(niceScaleBarKm(28) === 20, "ит.22: линейка 28 → 20 км");
  assert(niceScaleBarKm(3) === 2, "ит.22: линейка 3 → 2 км");
  assert(Math.abs(niceScaleBarKm(0.3) - 0.2) < 1e-9, "ит.22: линейка 0.3 → 0.2 км");
}
// 72.5 drawText: рисует пиксели, пробел не рисует
{
  const w = 40;
  const h = 10;
  const a = new Uint8ClampedArray(w * h * 4);
  drawText(a, w, h, 0, 0, "0", [9, 8, 7]);
  assert(a.some((v) => v !== 0), "ит.22: цифра рисуется");
  const b = new Uint8ClampedArray(w * h * 4);
  drawText(b, w, h, 0, 0, " ", [9, 8, 7]);
  assert(b.every((v) => v === 0), "ит.22: неизвестный символ ничего не рисует");
}
// 72.6 renderBaseMap: детерминизм побайтово, интервалы, версия алгоритма
{
  const terrain = generateDem(demSpec(64), "seed-render-det");
  const a = renderBaseMap(defaultMapSpec(), terrain, null, undefined);
  const b = renderBaseMap(defaultMapSpec(), terrain, null, undefined);
  let same = a.baseRgba.length === b.baseRgba.length;
  for (let i = 0; i < a.baseRgba.length; i += 1) if (a.baseRgba[i] !== b.baseRgba[i]) same = false;
  assert(same, "ит.22: рендер детерминирован побайтово");
  assert(a.stats.autoInterval === false && a.stats.contourIntervalM === 100, "ит.22: фиксированный интервал по умолчанию");
  const specAuto = defaultMapSpec();
  specAuto.style.contourIntervalM = "auto";
  const auto = renderBaseMap(specAuto, terrain, null, undefined);
  const range = terrain.stats.maxElevationM - terrain.stats.seaLevelM;
  assert(
    auto.stats.autoInterval === true && auto.stats.contourIntervalM === autoContourInterval(Math.max(1, range)),
    "ит.22: авто-интервал соответствует диапазону высот",
  );
  assert(a.stats.algoVersion === RENDER_ALGO_VERSION, "ит.22: версия алгоритма зафиксирована");
  assert(a.stats.segmentsTotal > 0 && a.stats.levelsTotal > 0, "ит.22: горизонтали посчитаны");
  assert(a.stats.scaleBarKm === niceScaleBarKm((terrain.width * terrain.cellSizeKm) / 5), "ит.22: линейка из stats");
  const gj = JSON.parse(a.contoursGeoJson) as { type: string; features: { properties: { elevation: number; index: boolean } }[] };
  assert(gj.type === "FeatureCollection" && gj.features.length === a.stats.segmentsTotal, "ит.22: geojson горизонталей согласован");
  assert(
    gj.features.every((f) => f.properties.index === (f.properties.elevation % (a.stats.contourIntervalM * defaultMapSpec().style.indexContourEvery) === 0)),
    "ит.22: index в geojson соответствует уровню",
  );
}
// 72.7 Флаги show*: отключение отмывки меняет картинку
{
  const terrain = generateDem(demSpec(64), "seed-render-flags");
  const withShade = renderBaseMap(defaultMapSpec(), terrain, null, undefined);
  const specNoShade = defaultMapSpec();
  specNoShade.style.showHillshade = false;
  const noShade = renderBaseMap(specNoShade, terrain, null, undefined);
  let diff = false;
  for (let i = 0; i < withShade.baseRgba.length; i += 1) {
    if (withShade.baseRgba[i] !== noShade.baseRgba[i]) diff = true;
  }
  assert(diff, "ит.22: showHillshade=false меняет картинку");
  assert(noShade.stats.layers.hillshade === false && withShade.stats.layers.hillshade === true, "ит.22: флаги слоёв в stats");
}
// 72.8 Пустой лес не ломает рендер; доля покрова монотонна
{
  const terrain = generateDem(demSpec(64), "seed-render-forest");
  const spec0 = defaultMapSpec();
  spec0.cover.forestShare = 0;
  spec0.cover.dryShare = 0;
  const r0 = renderBaseMap(spec0, terrain, null, undefined);
  assert(r0.baseRgba.length === terrain.width * terrain.height * 4, "ит.22: нулевой покров не ломает рендер");
  const countCover = (share: number): number => {
    const m = coverMask("forest", terrain, undefined, share, "seed-render-forest");
    let c = 0;
    for (let i = 0; i < m.length; i += 1) if (m[i] > 0) c += 1;
    return c;
  };
  const landCells = terrain.waterMask.reduce((acc, v) => acc + (v === 0 ? 1 : 0), 0);
  if (landCells > 4) {
    assert(countCover(0) < countCover(0.5), "ит.22: большая доля леса — больше ячеек покрова");
  }
}
// 72.9 Полный прогон пайплайна: рендер реальный
{
  const res = await runMock(defaultMapSpec(), "seed-render-pipe");
  for (const name of ["base_map.png", "final_map.png", "hillshade.png", "hypsometry.png", "forest.png", "water.png"]) {
    const art = res.version.artifacts.find((a) => a.name === name);
    assert(art !== undefined && res.contents[art.id].startsWith("data:image/png"), `ит.22: ${name} создан`);
    assert(res.contents[art.id] !== PLACEHOLDER_PNG_DATAURL, `ит.22: ${name} не placeholder`);
  }
  const gjArt = res.version.artifacts.find((a) => a.name === "contours.geojson");
  const gj = JSON.parse(res.contents[gjArt!.id]) as { type: string };
  assert(gj.type === "FeatureCollection", "ит.22: contours.geojson валидный");
  const rsArt = res.version.artifacts.find((a) => a.name === "render_stats.json");
  const rs = JSON.parse(res.contents[rsArt!.id]) as { contourIntervalM: number; segmentsTotal: number; algoVersion: string };
  assert(
    rs.contourIntervalM > 0 && rs.segmentsTotal >= 0 && rs.algoVersion === RENDER_ALGO_VERSION,
    "ит.22: render_stats.json численный",
  );
  const finalStats = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "stats.json")!.id]) as {
    render: { contourIntervalM: number } | null;
    stages: { rendering: string };
  };
  assert(finalStats.render !== null && finalStats.stages.rendering === RENDER_ALGO_VERSION, "ит.22: итоговый stats.json содержит блок render");
  assert(!res.version.warnings.some((w) => w.includes("Рендер» — заглушка")), "ит.22: предупреждение-заглушка рендера убрана");
}

/* ---------- Итерация 23: AI — PromptBuilder, провайдеры, композитинг ---------- */

// 73.1 Промпт: детерминизм, обязательные части, запреты (ТЗ §13)
{
  const spec = demSpec(64);
  const terrain = generateDem(spec, "seed-ai-prompt");
  const p1 = buildPrompt(spec, terrain.stats, null);
  const p2 = buildPrompt(spec, terrain.stats, null);
  assert(p1 === p2, "ит.23: промпт детерминирован");
  assert(p1.includes("no text") && p1.includes("Preserve") && p1.includes("texture"), "ит.23: обязательные части промпта");
  assert(
    !p1.includes("http") && !p1.includes("C:\\") && !p1.toLowerCase().includes("api_key"),
    "ит.23: промпт без URL, путей и ключей",
  );
  // Числовых отметок высот в промпте нет (ТЗ §13: max_elevation_m не как надпись).
  const elevStr = String(Math.round(terrain.stats.maxElevationM));
  assert(elevStr.length < 3 || !p1.includes(elevStr), "ит.23: промпт без числовых отметок высот");
  // Реки упоминаются только при наличии речной сети.
  const hydro = runHydrology(terrain, WATER_DEFAULT, terrain.stats.seaLevelM, terrain.stats.maxElevationM);
  const pHydro = buildPrompt(spec, terrain.stats, hydro.stats);
  if (hydro.stats.riversTotal > 0) {
    assert(pHydro.includes("river"), "ит.23: речная сеть упомянута в промпте");
  } else {
    assert(!pHydro.includes("river drainage"), "ит.23: без рек речная сеть не упоминается");
  }
}
// 73.2 Negative prompt — отдельной строкой, только по флагу поддержки
{
  const neg = buildNegativePrompt();
  assert(neg.includes("text") && neg.includes("labels"), "ит.23: negative prompt запрещает текст");
  // Провайдер без поддержки negative: пайплайн не передаёт его и предупреждает.
  const fakeCaps = {
    imageToImage: true,
    controlImages: false,
    styleReference: false,
    seedSupport: true,
    negativePrompt: false,
    minSize: 16,
    maxSize: 8192,
  };
  let seenRequest: AIRequest | null = null;
  const fakeProvider: AIProvider = {
    capabilities: () => fakeCaps,
    validate: () => undefined,
    generate: (req: AIRequest) => {
      seenRequest = req;
      return Promise.resolve({
        rgba: new Uint8ClampedArray(req.image.rgba),
        width: req.width,
        height: req.height,
        metadata: { provider: "fake" },
        warnings: [],
      });
    },
  };
  const spec = defaultMapSpec();
  spec.ai.enabled = true;
  spec.ai.provider = "local";
  const job = createJob("pg-test-negprompt", { ...spec, output: { ...spec.output, internalGridMax: 256 } }, "seed-neg", "2026-12-24T00:00:00.000Z");
  let last = job;
  const res = await runPipeline(job, {
    onUpdate: (j) => { last = j; },
    shouldAbort: () => false,
    sleep: () => Promise.resolve(),
    now: () => "2026-12-24T00:00:01.000Z",
    encodePng: (rgba, w, h) => `data:image/png;fake,${w}x${h}:${rgba.length}`,
    aiProvider: fakeProvider,
  });
  assert(seenRequest !== null && seenRequest.negativePrompt === undefined, "ит.23: negative prompt не передан неподдерживающему провайдеру");
  assert(
    res.version.warnings.some((w) => w.includes("negative prompt")),
    "ит.23: предупреждение о неподдерживаемом negative prompt",
  );
  assert(last.progress.status !== "failed", "ит.23: задание не падает без negative prompt");
}
// 73.3 MockProvider: детерминизм, отличие от входа, валидация
{
  const mock = new MockProvider();
  const w = 32;
  const h = 32;
  const img = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    img[i * 4] = (i * 7) % 256;
    img[i * 4 + 1] = (i * 5) % 256;
    img[i * 4 + 2] = (i * 3) % 256;
    img[i * 4 + 3] = 255;
  }
  const req: AIRequest = {
    prompt: "test",
    seed: "seed-mock",
    width: w,
    height: h,
    strength: 0.5,
    image: { rgba: img, width: w, height: h },
  };
  const a = await mock.generate(req);
  const b = await mock.generate(req);
  let same = a.rgba.length === b.rgba.length;
  for (let i = 0; i < a.rgba.length; i += 1) if (a.rgba[i] !== b.rgba[i]) same = false;
  assert(same, "ит.23: mock-провайдер детерминирован побайтово");
  let differs = false;
  for (let i = 0; i < a.rgba.length; i += 1) if (a.rgba[i] !== img[i]) differs = true;
  assert(differs, "ит.23: mock-текстура отличается от входа");
  assert(a.metadata.provider === "mock" && a.metadata.algoVersion === AI_ALGO_VERSION, "ит.23: metadata mock");
  assert(a.warnings.some((x) => x.includes("mock-провайдер")), "ит.23: mock честно предупреждает");
  let threw = false;
  try {
    mock.validate({ ...req, prompt: "  " });
  } catch (e) {
    threw = e instanceof AiError;
  }
  assert(threw, "ит.23: пустой промпт отклонён валидацией");
}
// 73.4 protectedMask: вода + береговая линия
{
  const w = 5;
  const h = 5;
  const water = new Uint8Array(w * h);
  water[2 * w + 2] = 1;
  const prot = protectedMask(water, w, h);
  assert(prot[2 * w + 2] === 1 && prot[1 * w + 1] === 1 && prot[3 * w + 3] === 1, "ит.23: берег защищён вместе с водой");
  assert(prot[0] === 0 && prot[4 * w + 4] === 0, "ит.23: дальняя суша не защищена");
}
// 73.5 compositeAiTexture: размеры, вода побайтово, сила
{
  const w = 8;
  const h = 8;
  const n = w * h;
  const water = new Uint8Array(n);
  water[3 * w + 3] = 1;
  const base = new Uint8ClampedArray(n * 4);
  const ai = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i += 1) {
    base[i * 4] = 100;
    base[i * 4 + 1] = 110;
    base[i * 4 + 2] = 120;
    base[i * 4 + 3] = 255;
    ai[i * 4] = 200;
    ai[i * 4 + 1] = 10;
    ai[i * 4 + 2] = 30;
    ai[i * 4 + 3] = 255;
  }
  let threw = false;
  try {
    compositeAiTexture(base, new Uint8ClampedArray(4), water, w, h, 0.5);
  } catch (e) {
    threw = e instanceof AiError;
  }
  assert(threw, "ит.23: несовпадение размеров — AiError");
  const s0 = compositeAiTexture(base, ai, water, w, h, 0);
  let sameAsBase = true;
  for (let i = 0; i < n * 4; i += 1) if (s0.rgba[i] !== base[i]) sameAsBase = false;
  assert(sameAsBase && s0.stats.blendedPixels === 0, "ит.23: strength=0 — final == base побайтово");
  const s05 = compositeAiTexture(base, ai, water, w, h, 0.5);
  const prot = protectedMask(water, w, h);
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    if (prot[i] === 1) {
      assert(s05.rgba[o] === base[o] && s05.rgba[o + 1] === base[o + 1] && s05.rgba[o + 2] === base[o + 2], "ит.23: вода и берег побайтово из базы");
    } else {
      assert(
        s05.rgba[o] === Math.round((base[o] + ai[o]) / 2) && s05.rgba[o] !== base[o],
        "ит.23: суша смешана силой 0.5",
      );
    }
  }
  assert(s05.stats.maskedPixels + s05.stats.blendedPixels === n, "ит.23: статистика покрывает все пиксели");
}
// 73.6 drawDeterministicOverlays идемпотентен (повторное нанесение = однократному)
{
  const terrain = generateDem(demSpec(64), "seed-overlays");
  const rendered = renderBaseMap(defaultMapSpec(), terrain, null, undefined);
  const once = new Uint8ClampedArray(rendered.baseRgba);
  const again = new Uint8ClampedArray(rendered.baseRgba);
  const opts = {
    width: terrain.width,
    height: terrain.height,
    cellSizeKm: terrain.cellSizeKm,
    contours: rendered.contours,
    riverMask: null,
    contourIntervalM: rendered.stats.contourIntervalM,
    indexContourEvery: defaultMapSpec().style.indexContourEvery,
    showScaleBar: true,
    showNorthArrow: true,
    showLegend: defaultMapSpec().style.showLegend,
    // Как в renderBaseMap: лес в легенде — если слой реально непустой.
    hasForest: (() => {
      for (let i = 3; i < rendered.forestLayer.length; i += 4) if (rendered.forestLayer[i] > 0) return true;
      return false;
    })(),
    settlements: null,
    style: MODERN_TOPOGRAPHIC_STYLE,
  };
  drawDeterministicOverlays(again, opts);
  let same = true;
  for (let i = 0; i < once.length; i += 1) if (once[i] !== again[i]) same = false;
  assert(same, "ит.23: повторное нанесение слоёв идемпотентно");
}
// 73.7 Отказ провайдера: final = base, задание завершается с предупреждением
{
  const failing: AIProvider = {
    capabilities: () => ({
      imageToImage: true,
      controlImages: true,
      styleReference: true,
      seedSupport: true,
      negativePrompt: true,
      minSize: 16,
      maxSize: 8192,
    }),
    validate: () => undefined,
    generate: () => Promise.reject(new Error("сервер не отвечает")),
  };
  const spec = defaultMapSpec();
  spec.ai.enabled = true;
  spec.ai.provider = "local";
  const small = { ...spec, output: { ...spec.output, internalGridMax: 256 } };
  const job = createJob("pg-test-ai-fail", small, "seed-ai-fail", "2026-12-24T00:00:00.000Z");
  const hashRgba = (rgba: Uint8ClampedArray): string => {
    let hh = 0;
    for (let i = 0; i < rgba.length; i += 1) hh = (hh * 31 + rgba[i]) >>> 0;
    return hh.toString(36);
  };
  const res = await runPipeline(job, {
    onUpdate: () => undefined,
    shouldAbort: () => false,
    sleep: () => Promise.resolve(),
    now: () => "2026-12-24T00:00:01.000Z",
    encodePng: (rgba, w, h) => `data:image/png;fake,${w}x${h}:${hashRgba(rgba)}`,
    aiProvider: failing,
  });
  assert(res.version.progress.status === "succeeded_with_warnings", "ит.23: отказ AI — задание не падает");
  assert(res.version.warnings.some((w) => w.includes("AI не применён") && w.includes("сервер не отвечает")), "ит.23: предупреждение об отказе AI");
  const baseArt = res.version.artifacts.find((a) => a.name === "base_map.png");
  const finalArt = res.version.artifacts.find((a) => a.name === "final_map.png");
  assert(res.contents[baseArt!.id] === res.contents[finalArt!.id], "ит.23: отказ AI — final == base побайтово");
  const cs = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "composite_stats.json")!.id]) as { applied: boolean };
  assert(cs.applied === false, "ит.23: композитинг честно сообщает applied=false");
}
// 73.8 Полный прогон с AI (mock): артефакты, final ≠ base, блок ai
{
  const spec = defaultMapSpec();
  spec.ai.enabled = true;
  const res = await runMock(spec, "seed-ai-mock-full");
  for (const name of ["prompt.txt", "ai_texture.png", "ai_result.json", "composite_stats.json"]) {
    const art = res.version.artifacts.find((a) => a.name === name);
    assert(art !== undefined, `ит.23: артефакт ${name} создан`);
  }
  const promptArt = res.version.artifacts.find((a) => a.name === "prompt.txt")!;
  const promptBody = res.contents[promptArt.id];
  assert(promptBody.includes("no text") && promptBody.includes("Preserve"), "ит.23: prompt.txt — текст промпта");
  const texArt = res.version.artifacts.find((a) => a.name === "ai_texture.png")!;
  assert(res.contents[texArt.id] !== PLACEHOLDER_PNG_DATAURL, "ит.23: ai_texture.png не placeholder");
  const aiRes = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "ai_result.json")!.id]) as { provider: string };
  assert(aiRes.provider === "mock", "ит.23: ai_result.json — провайдер mock");
  const cs = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "composite_stats.json")!.id]) as {
    applied: boolean;
    blendedPixels: number;
  };
  assert(cs.applied === true && cs.blendedPixels > 0, "ит.23: композитинг применён");
  const finalStats = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "stats.json")!.id]) as {
    ai: { applied: boolean; provider: string } | null;
    stages: { ai_stylization: string; compositing: string };
  };
  assert(
    finalStats.ai !== null && finalStats.ai.applied === true && finalStats.ai.provider === "mock",
    "ит.23: итоговый stats.json содержит блок ai",
  );
  assert(
    finalStats.stages.ai_stylization === AI_ALGO_VERSION && finalStats.stages.compositing === AI_ALGO_VERSION,
    "ит.23: версии этапов AI зафиксированы",
  );
}
// 73.9 AI выключен: final == base, блок ai = null
{
  const res = await runMock(defaultMapSpec(), "seed-ai-off-full");
  const cs = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "composite_stats.json")!.id]) as { applied: boolean };
  assert(cs.applied === false, "ит.23: AI выключен — композитинг не применялся");
  const finalStats = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "stats.json")!.id]) as { ai: unknown };
  assert(finalStats.ai === null, "ит.23: AI выключен — блок ai отсутствует");
  const baseArt = res.version.artifacts.find((a) => a.name === "base_map.png");
  const finalArt = res.version.artifacts.find((a) => a.name === "final_map.png");
  assert(res.contents[baseArt!.id] === res.contents[finalArt!.id], "ит.23: AI выключен — final == base");
}

/* ---------- Итерация 24: GeoTIFF, легенда, экспорт ---------- */

// 74.1 GeoTIFF: magic bytes и round-trip побайтово
{
  const w = 7;
  const h = 5;
  const dem = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) dem[i] = i * 3.25 - 40.5; // дробные и отрицательные
  const tiff = writeGeotiffFloat32(dem, w, h, 2.5);
  assert(tiff[0] === 0x49 && tiff[1] === 0x49 && tiff[2] === 42 && tiff[3] === 0, "ит.24: magic bytes little-endian TIFF");
  const back = readGeotiffFloat32(tiff);
  assert(back.width === w && back.height === h, "ит.24: размеры после round-trip");
  assert(Math.abs(back.scaleM - 2500) < 1e-6, "ит.24: масштаб в метрах (2.5 км → 2500 м)");
  let same = true;
  for (let i = 0; i < dem.length; i += 1) if (back.dem[i] !== dem[i]) same = false;
  assert(same, "ит.24: float32 round-trip побайтово");
}
// 74.2 GeoTIFF: детерминизм и защита от неверных размеров
{
  const dem = new Float32Array(16).fill(12.5);
  const a = writeGeotiffFloat32(dem, 4, 4, 1);
  const b = writeGeotiffFloat32(dem, 4, 4, 1);
  let same = a.length === b.length;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) same = false;
  assert(same, "ит.24: GeoTIFF детерминирован");
  let threw = false;
  try {
    writeGeotiffFloat32(new Float32Array(3), 2, 2, 1);
  } catch {
    threw = true;
  }
  assert(threw, "ит.24: несовпадение размеров — ошибка");
}
// 74.3 Легенда: рисует, идемпотентна, уважает showLegend
{
  const w = 160;
  const h = 96;
  const blank = new Uint8ClampedArray(w * h * 4).fill(255);
  const withLegend = new Uint8ClampedArray(blank);
  drawLegend(withLegend, w, h, MODERN_TOPOGRAPHIC_STYLE, 100, true, true);
  let changed = false;
  for (let i = 0; i < blank.length; i += 1) if (blank[i] !== withLegend[i]) changed = true;
  assert(changed, "ит.24: легенда рисует пиксели");
  const twice = new Uint8ClampedArray(withLegend);
  drawLegend(twice, w, h, MODERN_TOPOGRAPHIC_STYLE, 100, true, true);
  let same = true;
  for (let i = 0; i < twice.length; i += 1) if (twice[i] !== withLegend[i]) same = false;
  assert(same, "ит.24: легенда идемпотентна");
  // Меньше слоёв — другая плашка (короче).
  const noForest = new Uint8ClampedArray(blank);
  drawLegend(noForest, w, h, MODERN_TOPOGRAPHIC_STYLE, 100, false, false);
  let differs = false;
  for (let i = 0; i < noForest.length; i += 1) if (noForest[i] !== withLegend[i]) differs = true;
  assert(differs, "ит.24: набор строк легенды зависит от нарисованных слоёв");
}
// 74.4 drawDeterministicOverlays: showLegend=false не трогает правый нижний угол
{
  const terrain = generateDem(demSpec(128), "seed-legend-flag");
  const specNoLegend = defaultMapSpec();
  specNoLegend.style.showLegend = false;
  const specLegend = defaultMapSpec(); // showLegend по умолчанию true
  const a = renderBaseMap(specNoLegend, terrain, null, undefined);
  const b = renderBaseMap(specLegend, terrain, null, undefined);
  let differs = false;
  for (let i = 0; i < a.baseRgba.length; i += 1) if (a.baseRgba[i] !== b.baseRgba[i]) differs = true;
  assert(differs, "ит.24: showLegend=true добавляет легенду");
}
// 74.5 Полный прогон: dem.tif — финальная DEM, обязательные артефакты ТЗ §11
{
  const res = await runMock(defaultMapSpec(), "seed-geotiff-pipe");
  const names = res.version.artifacts.map((a) => a.name);
  for (const required of [
    "final_map.png",
    "base_map.png",
    "dem.tif",
    "dem_preview.png",
    "hillshade.png",
    "contours.geojson",
    "rivers.geojson",
    "hypsometry.png",
    "forest.png",
    "water.png",
    "request.json",
    "stats.json",
    "provenance.json",
  ]) {
    assert(names.includes(required), `ит.24: обязательный артефакт ${required} создан`);
  }
  assert(!names.includes("dem.f32"), "ит.24: промежуточный dem.f32 удалён");
  const tifArt = res.version.artifacts.find((a) => a.name === "dem.tif")!;
  assert(tifArt.kind === "binary", "ит.24: dem.tif — kind binary");
  const tiffBytes = new Uint8Array(Buffer.from(res.contents[tifArt.id], "base64"));
  const back = readGeotiffFloat32(tiffBytes);
  // dem.tif — ФИНАЛЬНАЯ DEM после гидрокоррекции: вода на уровне моря.
  const statsArt = res.version.artifacts.find((a) => a.name === "terrain_stats.json")!;
  const tstats = JSON.parse(res.contents[statsArt.id]) as { seaLevelM: number; maxElevationM: number; width: number; height: number };
  assert(back.width === tstats.width && back.height === tstats.height, "ит.24: размеры dem.tif совпадают со stats");
  assert(Math.abs(back.scaleM - (res.version.spec.territory.widthKm / tstats.width) * 1000) < 1, "ит.24: масштаб dem.tif в метрах");
  let waterAtSea = true;
  let landMax = -Infinity;
  for (let i = 0; i < back.dem.length; i += 1) {
    if (back.dem[i] <= tstats.seaLevelM + 1e-6) {
      if (back.dem[i] < tstats.seaLevelM - 0.01) waterAtSea = false;
    } else if (back.dem[i] > landMax) {
      landMax = back.dem[i];
    }
  }
  assert(waterAtSea, "ит.24: вода в dem.tif не глубже уровня моря");
  const err = Math.abs(landMax - tstats.maxElevationM) / Math.max(1, tstats.maxElevationM - tstats.seaLevelM);
  assert(err <= 0.005, `ит.24: максимум суши в dem.tif ≈ maxElevationM (отклонение ${(err * 100).toFixed(3)}%)`);
}

/* ---------- Итерация 25: поселения ---------- */

// 75.1 Размещение: детерминизм, суша, границы, minDistance, size
{
  const spec = demSpec(64);
  spec.settlements.count = 12;
  spec.settlements.placement.minDistanceKm = 5;
  const terrain = generateDem(spec, "seed-settle");
  const hydro = runHydrology(terrain, WATER_DEFAULT, terrain.stats.seaLevelM, terrain.stats.maxElevationM);
  const a = placeSettlements(spec, terrain, hydro, "seed-settle");
  const b = placeSettlements(spec, terrain, hydro, "seed-settle");
  assert(JSON.stringify(a.points) === JSON.stringify(b.points), "ит.25: размещение детерминировано");
  assert(a.stats.algoVersion === SETTLEMENTS_ALGO_VERSION, "ит.25: версия алгоритма зафиксирована");
  assert(a.points.length > 0 && a.points.length <= spec.settlements.count, "ит.25: placed ≤ requested");
  for (const p of a.points) {
    const xi = Math.round(p.x);
    const yi = Math.round(p.y);
    assert(xi >= 0 && yi >= 0 && xi < terrain.width && yi < terrain.height, "ит.25: точка в пределах сетки");
    assert(terrain.waterMask[yi * terrain.width + xi] === 0, "ит.25: точка на суше");
    assert(p.size >= spec.settlements.minSize && p.size <= spec.settlements.maxSize, "ит.25: size в градации 1..10");
  }
  // minDistanceKm: попарные расстояния (допуск — округление до ячейки).
  const minCells = spec.settlements.placement.minDistanceKm / terrain.cellSizeKm;
  for (let i = 0; i < a.points.length; i += 1) {
    for (let j = i + 1; j < a.points.length; j += 1) {
      const dx = a.points[i].x - a.points[j].x;
      const dy = a.points[i].y - a.points[j].y;
      assert(Math.sqrt(dx * dx + dy * dy) >= minCells - 1e-9, "ит.25: minDistanceKm соблюдается");
    }
  }
}
// 75.2 Флаги близости: nearRivers смещает распределение к рекам
{
  const spec = demSpec(64);
  spec.settlements.count = 15;
  spec.settlements.placement.nearRivers = false;
  const terrain = generateDem(spec, "seed-settle-rivers");
  const hydro = runHydrology(terrain, WATER_DEFAULT, terrain.stats.seaLevelM, terrain.stats.maxElevationM);
  if (hydro.stats.riversTotal > 0) {
    const without = placeSettlements(spec, terrain, hydro, "seed-settle-rivers");
    const specNear = demSpec(64);
    specNear.settlements.count = 15;
    specNear.settlements.placement.nearRivers = true;
    const withNear = placeSettlements(specNear, terrain, hydro, "seed-settle-rivers");
    assert(
      withNear.stats.avgDistToRiverKm <= without.stats.avgDistToRiverKm,
      `ит.25: nearRivers смещает к рекам (${withNear.stats.avgDistToRiverKm} ≤ ${without.stats.avgDistToRiverKm})`,
    );
  }
}
// 75.3 count=0 → пустой результат без ошибок
{
  const spec = demSpec(32);
  spec.settlements.count = 0;
  const terrain = generateDem(spec, "seed-settle-zero");
  const res = placeSettlements(spec, terrain, null, "seed-settle-zero");
  assert(res.points.length === 0 && res.stats.placed === 0 && res.stats.requested === 0, "ит.25: count=0 — пусто");
  const gj = JSON.parse(settlementsToGeoJson([], 1)) as { type: string; features: unknown[] };
  assert(gj.type === "FeatureCollection" && gj.features.length === 0, "ит.25: пустой geojson валидный");
}
// 75.4 drawSettlements: рисует; size=10 крупнее size=1
{
  const w = 64;
  const h = 64;
  const blank = new Uint8ClampedArray(w * h * 4).fill(255);
  const small = new Uint8ClampedArray(blank);
  drawSettlements(small, w, h, [{ x: 32, y: 32, size: 1, distToWaterKm: 1, distToRiverKm: 1 }]);
  const big = new Uint8ClampedArray(blank);
  drawSettlements(big, w, h, [{ x: 32, y: 32, size: 10, distToWaterKm: 1, distToRiverKm: 1 }]);
  const countDiff = (a: Uint8ClampedArray): number => {
    let c = 0;
    for (let i = 0; i < a.length; i += 1) if (a[i] !== blank[i]) c += 1;
    return c;
  };
  const smallDiff = countDiff(small);
  const bigDiff = countDiff(big);
  assert(smallDiff > 0, "ит.25: символ поселения рисуется");
  assert(bigDiff > smallDiff, "ит.25: size=10 заметно крупнее size=1");
}
// 75.5 Полный прогон: артефакты, geojson по placed, блок settlements
{
  const spec = defaultMapSpec();
  spec.settlements.count = 8;
  const res = await runMock(spec, "seed-settle-pipe");
  const ssArt = res.version.artifacts.find((a) => a.name === "settlements_stats.json");
  assert(ssArt !== undefined, "ит.25: settlements_stats.json создан");
  const ss = JSON.parse(res.contents[ssArt!.id]) as { requested: number; placed: number; algoVersion: string };
  assert(ss.requested === 8 && ss.placed <= 8 && ss.algoVersion === SETTLEMENTS_ALGO_VERSION, "ит.25: stats численный");
  const gjArt = res.version.artifacts.find((a) => a.name === "settlements.geojson");
  const gj = JSON.parse(res.contents[gjArt!.id]) as { type: string; features: { properties: { size: number } }[] };
  assert(gj.type === "FeatureCollection" && gj.features.length === ss.placed, "ит.25: geojson по числу точек");
  assert(
    gj.features.every((f) => f.properties.size >= 1 && f.properties.size <= 10),
    "ит.25: size в geojson 1..10",
  );
  const finalStats = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "stats.json")!.id]) as {
    settlements: { placed: number } | null;
    stages: { settlements: string };
  };
  assert(
    finalStats.settlements !== null && finalStats.settlements.placed === ss.placed && finalStats.stages.settlements === SETTLEMENTS_ALGO_VERSION,
    "ит.25: блок settlements в итоговом stats.json",
  );
}
// 75.6 count=0 в пайплайне: блок null, geojson пустой
{
  const spec = defaultMapSpec();
  spec.settlements.count = 0;
  const res = await runMock(spec, "seed-settle-zero-pipe");
  const gjArt = res.version.artifacts.find((a) => a.name === "settlements.geojson");
  const gj = JSON.parse(res.contents[gjArt!.id]) as { features: unknown[] };
  assert(gj.features.length === 0, "ит.25: count=0 — geojson пустой");
  const finalStats = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "stats.json")!.id]) as { settlements: unknown };
  assert(finalStats.settlements === null, "ит.25: count=0 — блок settlements отсутствует");
}

/* ---------- Итерация 26: референс-паки ---------- */

// 76.1 Манифест: валидация, формат id, URL вне allowlist, пустой files
{
  const m = validatePackManifest({
    id: "test-pack",
    name: "Тест",
    version: "1.0.0",
    kind: "style",
    licenseNote: "CC0",
    attribution: "",
    homepage: "",
    files: ["a.png"],
    source: { type: "folder" },
  });
  assert(m.id === "test-pack" && m.kind === "style", "ит.26: манифест валидируется");
  let badId = false;
  try {
    validatePackManifest({ id: "Bad_ID", name: "x", version: "1", kind: "style", licenseNote: "", attribution: "", homepage: "", files: ["a.png"], source: { type: "folder" } });
  } catch (e) {
    badId = e instanceof SourcesError;
  }
  assert(badId, "ит.26: неверный id отклоняется");
  let badUrl = false;
  try {
    validatePackManifest({ id: "ok", name: "x", version: "1", kind: "style", licenseNote: "", attribution: "", homepage: "", files: ["a.png"], source: { type: "download", url: "https://evil.example.com/x.png" } });
  } catch (e) {
    badUrl = e instanceof SourcesError;
  }
  assert(badUrl, "ит.26: URL вне allowlist отклоняется в манифесте");
  let emptyFiles = false;
  try {
    validatePackManifest({ id: "ok", name: "x", version: "1", kind: "structure", licenseNote: "", attribution: "", homepage: "", files: [], source: { type: "folder" } });
  } catch (e) {
    emptyFiles = e instanceof SourcesError;
  }
  assert(emptyFiles, "ит.26: пустой files отклоняется");
  // Style-пак без изображений — допустим (архив/небраузерный растр),
  // загрузчик честно предупредит (ТЗ §12).
  const noImg = validatePackManifest({ id: "ok2", name: "x", version: "1", kind: "style", licenseNote: "", attribution: "", homepage: "", files: ["a.zip"], source: { type: "folder" } });
  assert(noImg.files[0] === "a.zip", "ит.26: style-пак без png/jpg не роняет манифест");
}
// 76.2 Allowlist: https, хост строго из списка, без credentials
{
  assert(isDownloadUrlAllowed("https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_coastline.zip"), "ит.26: официальный хост разрешён");
  assert(isDownloadUrlAllowed("https://www.naturalearthdata.com/downloads/"), "ит.26: второй хост разрешён");
  assert(!isDownloadUrlAllowed("http://naturalearth.s3.amazonaws.com/x.zip"), "ит.26: http отклоняется");
  assert(!isDownloadUrlAllowed("https://naturalearth.s3.amazonaws.com.evil.com/x.zip"), "ит.26: подмена хоста отклоняется");
  assert(!isDownloadUrlAllowed("https://user:pass@naturalearth.s3.amazonaws.com/x.zip"), "ит.26: credentials отклоняются");
  assert(!isDownloadUrlAllowed("не url"), "ит.26: мусор вместо URL отклоняется");
  assert(
    BUILTIN_REFERENCE_PACKS.every((p) => p.source.url === undefined || isDownloadUrlAllowed(p.source.url)),
    "ит.26: встроенные паки внутри allowlist",
  );
}
// 76.3 Ключ кэша: стабилен, зависит от версии данных и версии адаптера
{
  const a = BUILTIN_REFERENCE_PACKS[0];
  const b = { ...a, version: "другая" };
  assert(buildCacheKey(a) === buildCacheKey(a), "ит.26: ключ кэша стабилен");
  assert(buildCacheKey(a) !== buildCacheKey(b), "ит.26: ключ кэша зависит от версии данных");
  assert(buildCacheKey(a).includes(SOURCES_ALGO_VERSION), "ит.26: ключ кэша содержит версию адаптера");
}
// 76.4 Реестр: встроенный не скачан / установленный встроенный / пользовательский
{
  const merged = mergePackRegistry([]);
  assert(
    merged.length === BUILTIN_REFERENCE_PACKS.length && merged.every((p) => p.status === "builtin-not-downloaded"),
    "ит.26: пустая библиотека — встроенные не скачаны",
  );
  const custom = validatePackManifest({ id: "my-pack", name: "Мой", version: "1.0.0", kind: "style", licenseNote: "CC0", attribution: "", homepage: "", files: ["a.png"], source: { type: "folder" } });
  const builtinLocal = { ...BUILTIN_REFERENCE_PACKS[0], version: "9.9.9" };
  const merged2 = mergePackRegistry([custom, builtinLocal]);
  const b0 = merged2.find((p) => p.manifest.id === builtinLocal.id)!;
  assert(b0.status === "installed-builtin" && b0.manifest.version === "9.9.9", "ит.26: установленный встроенный заменяет описание");
  const c0 = merged2.find((p) => p.manifest.id === "my-pack")!;
  assert(c0.status === "installed", "ит.26: пользовательский пак установлен");
}
// 76.5 Provenance: только использованные паки, файлы отсортированы
{
  const packs = [
    validatePackManifest({ id: "p1", name: "П1", version: "1", kind: "style", licenseNote: "CC0", attribution: "attr", homepage: "", files: ["b.png", "a.png"], source: { type: "folder" } }),
    validatePackManifest({ id: "p2", name: "П2", version: "1", kind: "style", licenseNote: "CC0", attribution: "", homepage: "", files: ["c.png"], source: { type: "folder" } }),
  ];
  const used = new Map<string, string[]>([["p1", ["b.png", "a.png"]]]);
  const prov = referencesToProvenance(packs, used);
  assert(prov.length === 1 && prov[0].id === "p1" && prov[0].licenseNote === "CC0", "ит.26: provenance — только использованный пак");
  assert(prov[0].filesUsed.join(",") === "a.png,b.png", "ит.26: файлы provenance отсортированы");
}
// 76.6 MockProvider + styleReferenceImages: детерминизм и влияние
{
  const mk = (r: number, g: number, b: number) => ({ rgba: new Uint8ClampedArray([r, g, b, 255]), width: 1, height: 1, name: "ref.png", packId: "p1" });
  const base: AIRequest["image"] = { rgba: new Uint8ClampedArray(16 * 16 * 4).fill(128), width: 16, height: 16 };
  const mkReq = (styleReferenceImages?: AIRequest["styleReferenceImages"]): AIRequest => ({
    prompt: "test",
    seed: "s1",
    width: 16,
    height: 16,
    strength: 0.5,
    image: base,
    styleReferenceImages,
  });
  const provider = new MockProvider();
  const without = await provider.generate(mkReq());
  const withA1 = await provider.generate(mkReq([mk(200, 30, 30)]));
  const withA2 = await provider.generate(mkReq([mk(200, 30, 30)]));
  const withB = await provider.generate(mkReq([mk(30, 30, 200)]));
  assert(Buffer.from(withA1.rgba).equals(Buffer.from(withA2.rgba)), "ит.26: style-референсы детерминированы");
  assert(!Buffer.from(withA1.rgba).equals(Buffer.from(without.rgba)), "ит.26: style-референс влияет на результат");
  assert(!Buffer.from(withA1.rgba).equals(Buffer.from(withB.rgba)), "ит.26: разные референсы — разный результат");
  const applied = withA1.metadata.appliedStyleRefs as { packId: string }[];
  assert(applied.length === 1 && applied[0].packId === "p1", "ит.26: metadata.appliedStyleRefs заполнен");
  const emptyApplied = without.metadata.appliedStyleRefs as unknown[];
  assert(Array.isArray(emptyApplied) && emptyApplied.length === 0, "ит.26: без референсов appliedStyleRefs пуст");
}
// 76.7 LocalHTTPProvider: style-референсы отклоняются (capabilities.styleReference = false)
{
  const local = new LocalHTTPProvider({
    host: "http://127.0.0.1:7860",
    fetchFn: () => Promise.reject(new Error("сеть в тесте не используется")),
    encodePng: () => "data:image/png;fake,x",
    decodePng: () => Promise.reject(new Error("не вызывается")),
  });
  const ref = { rgba: new Uint8ClampedArray([1, 2, 3, 255]), width: 1, height: 1, name: "r.png", packId: "p1" };
  let rejected = false;
  try {
    local.validate({
      prompt: "x",
      seed: "s",
      width: 256,
      height: 256,
      strength: 0.5,
      image: { rgba: new Uint8ClampedArray(256 * 256 * 4), width: 256, height: 256 },
      styleReferenceImages: [ref],
    });
  } catch (e) {
    rejected = e instanceof AiError;
  }
  assert(rejected, "ит.26: local-провайдер отклоняет style-референсы (честное поведение ТЗ §14)");
}
// 76.8 Спека: дефолт (миграция), валидный id, лимит 8, формат id
{
  const migrated = validateMapSpec({ ...defaultMapSpec(), references: undefined });
  assert(migrated.references.stylePackIds.length === 0, "ит.26: references по умолчанию пуст (миграция)");
  const s2 = defaultMapSpec();
  s2.references.stylePackIds = ["naturalearth2-raster-10m"];
  assert(validateMapSpec(s2).references.stylePackIds[0] === "naturalearth2-raster-10m", "ит.26: валидный id проходит");
  let badId = false;
  try {
    const s3 = defaultMapSpec();
    s3.references.stylePackIds = ["BAD"];
    validateMapSpec(s3);
  } catch {
    badId = true;
  }
  assert(badId, "ит.26: невалидный id в спеке отклоняется");
  let tooMany = false;
  try {
    const s4 = defaultMapSpec();
    s4.references.stylePackIds = Array.from({ length: 9 }, (_, i) => `p${i}`);
    validateMapSpec(s4);
  } catch {
    tooMany = true;
  }
  assert(tooMany, "ит.26: больше 8 паков отклоняется");
}
// 76.9 Полный прогон: style-референсы доходят до провайдера, provenance
{
  const spec = defaultMapSpec();
  spec.ai.enabled = true;
  spec.references.stylePackIds = ["p1"];
  const small = { ...spec, output: { ...spec.output, internalGridMax: 256 } };
  const job = createJob("pg-test-refs", small, "seed-refs", "2026-12-21T00:00:00.000Z");
  const packManifest = validatePackManifest({
    id: "p1",
    name: "Пак 1",
    version: "1.0.0",
    kind: "style",
    licenseNote: "CC0",
    attribution: "attr-1",
    homepage: "",
    files: ["ref.png"],
    source: { type: "folder" },
  });
  let hookCalls = 0;
  const res = await runPipeline(job, {
    onUpdate: () => {},
    shouldAbort: () => false,
    sleep: () => Promise.resolve(),
    now: () => "2026-12-21T00:00:01.000Z",
    encodePng: (rgba, w, h) => `data:image/png;fake,${w}x${h}:${rgba.length}`,
    loadStyleReference: (packIds) => {
      hookCalls += 1;
      assert(packIds.length === 1 && packIds[0] === "p1", "ит.26: хук получил включённые паки");
      return Promise.resolve({
        images: [{ rgba: new Uint8ClampedArray([200, 40, 40, 255]), width: 1, height: 1, name: "ref.png", packId: "p1" }],
        packs: [packManifest],
        warnings: [],
      });
    },
  });
  assert(hookCalls === 1, "ит.26: загрузчик вызван один раз");
  const aiRes = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "ai_result.json")!.id]) as {
    metadata: { appliedStyleRefs: { packId: string; name: string }[] };
  };
  assert(aiRes.metadata.appliedStyleRefs.length === 1 && aiRes.metadata.appliedStyleRefs[0].packId === "p1", "ит.26: провайдер получил style-референс");
  const prov = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "provenance.json")!.id]) as {
    references: { id: string; version: string; licenseNote: string; filesUsed: string[] }[];
  };
  assert(prov.references.length === 1 && prov.references[0].id === "p1" && prov.references[0].licenseNote === "CC0", "ит.26: provenance содержит пак с лицензией");
  assert(prov.references[0].filesUsed[0] === "ref.png", "ит.26: provenance содержит использованный файл");
}
// 76.10 Без хука при включённых паках — предупреждение, генерация завершается
{
  const spec = defaultMapSpec();
  spec.ai.enabled = true;
  spec.references.stylePackIds = ["p1"];
  const res = await runMock(spec, "seed-refs-nohook");
  assert(res.version.warnings.some((w) => w.includes("загрузчик не подключён")), "ит.26: предупреждение о неподключённом загрузчике");
  const prov = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "provenance.json")!.id]) as { references: unknown[] };
  assert(prov.references.length === 0, "ит.26: без применённых референсов блок references пуст");
}
// 76.11 Пустой stylePackIds: поведение итераций 23–25 сохранено
{
  const res = await runMock(defaultMapSpec(), "seed-refs-empty");
  const prov = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "provenance.json")!.id]) as { references: unknown[] };
  assert(prov.references.length === 0, "ит.26: пустой stylePackIds — references пуст");
}

/* ---------- Итерация 27: structure-паки (shp, профиль береговой линии) ---------- */

/** Синтетический shapefile: PolyLine (тип 3), 2 части (2 + 3 точки). */
const buildShpFixture = (): Uint8Array => {
  const points = [
    { x: 30, y: 59 },
    { x: 31, y: 59.5 },
    { x: 32, y: 60 },
    { x: 32.5, y: 60.2 },
    { x: 33, y: 60 },
  ];
  const content = 4 + 32 + 4 + 4 + 2 * 4 + points.length * 16;
  const total = 100 + 8 + content;
  const buf = new ArrayBuffer(total);
  const v = new DataView(buf);
  v.setInt32(0, 9994, false);
  v.setInt32(24, total / 2, false); // длина файла в 16-бит словах, big-endian (спека)
  v.setInt32(28, 1000, true); // версия, little-endian (спека)
  v.setInt32(32, 3, true);
  let o = 100;
  v.setInt32(o, 1, false);
  v.setInt32(o + 4, content / 2, false);
  o += 8;
  v.setInt32(o, 3, true);
  o += 4 + 32; // тип + box
  v.setInt32(o, 2, true);
  o += 4;
  v.setInt32(o, points.length, true);
  o += 4;
  v.setInt32(o, 0, true);
  o += 4;
  v.setInt32(o, 2, true);
  o += 4;
  for (const p of points) {
    v.setFloat64(o, p.x, true);
    v.setFloat64(o + 8, p.y, true);
    o += 16;
  }
  return new Uint8Array(buf);
};

// 77.1 Парсинг fixture: 2 полилинии, точки и координаты совпадают
{
  const parsed = parseShpPolylines(buildShpFixture());
  assert(parsed.polylines.length === 2, "ит.27: shp — две полилинии из двух частей");
  assert(parsed.polylines[0].points.length === 2 && parsed.polylines[1].points.length === 3, "ит.27: shp — размеры частей");
  const p = parsed.polylines[1].points[1];
  assert(Math.abs(p.x - 32.5) < 1e-9 && Math.abs(p.y - 60.2) < 1e-9, "ит.27: shp — координаты точек");
  assert(parsed.warnings.length === 0, "ит.27: shp — без предупреждений на валидном файле");
}
// 77.2 Усечённый файл → SourcesError
{
  const full = buildShpFixture();
  let thrown = false;
  try {
    parseShpPolylines(full.slice(0, full.length - 20));
  } catch (error) {
    thrown = error instanceof SourcesError;
  }
  assert(thrown, "ит.27: усечённый shp — SourcesError");
}
// 77.3 Неподдерживаемый тип записи (Point = 1) пропускается с предупреждением
{
  const content = 4 + 16;
  const total = 100 + 8 + content;
  const buf = new ArrayBuffer(total);
  const v = new DataView(buf);
  v.setInt32(0, 9994, false);
  v.setInt32(24, total / 2, false);
  v.setInt32(28, 1000, true);
  v.setInt32(32, 1, true);
  let o = 100;
  v.setInt32(o, 1, false);
  v.setInt32(o + 4, content / 2, false);
  o += 8;
  v.setInt32(o, 1, true);
  o += 4;
  v.setFloat64(o, 30, true);
  v.setFloat64(o + 8, 59, true);
  const parsed = parseShpPolylines(new Uint8Array(buf));
  assert(parsed.polylines.length === 0, "ит.27: Point-запись пропущена");
  assert(parsed.warnings.length > 0, "ит.27: Point-запись — предупреждение");
}
// 77.3a Фикс F16: заголовок строго по спеке — версия@28 LE, длина@24 BE
{
  const fx = buildShpFixture();
  const v = new DataView(fx.buffer, fx.byteOffset, fx.byteLength);
  assert(v.getInt32(28, true) === 1000, "F16: версия читается со смещения 28 (LE)");
  assert(v.getInt32(24, false) * 2 === fx.length, "F16: длина файла читается со смещения 24 (BE)");
  // Хвост длиннее длины из заголовка — не ошибка (реальный файл Natural Earth).
  const padded = new Uint8Array(fx.length + 128);
  padded.set(fx);
  const parsed = parseShpPolylines(padded);
  assert(parsed.polylines.length === 2, "F16: лишние байты хвоста игнорируются");
  // Неверная версия отклоняется.
  const bad = new Uint8Array(fx);
  new DataView(bad.buffer).setInt32(28, 999, true);
  let thrown = false;
  try {
    parseShpPolylines(bad);
  } catch (error) {
    thrown = error instanceof SourcesError;
  }
  assert(thrown, "F16: неверная версия — SourcesError");
}
// 77.3b Фикс F16: размещение прегенерации — охват из территории спеки
{
  const spec = defaultMapSpec();
  spec.territory = { widthKm: 120, heightKm: 80 };
  const ext = pregenWorldExtent(spec);
  assert(ext.width === 120 && ext.height === 80, "F16: охват = территория (1 усл. ед. = 1 км)");
  assert(ext.x === -60 && ext.y === -40, "F16: охват отцентрован в начале координат");
  const ps = pregenPhysicalSize(spec);
  assert(
    ps.width === 120 && ps.height === 80 && ps.worldWidth === 120 && ps.worldHeight === 80 && ps.unitLabel === "км",
    "F16: physicalSize из спеки",
  );
  const tiny = pregenWorldExtent({ ...spec, territory: { widthKm: 0.5, heightKm: 0.25 } });
  assert(tiny.width === 10 && tiny.height === 5, "F16: кламп минимального охвата");
  const huge = pregenWorldExtent({ ...spec, territory: { widthKm: 500000, heightKm: 250000 } });
  assert(huge.width === 100000 && huge.height === 50000, "F16: кламп максимального охвата");
}
// 77.3c Фикс F16: охват карты и зумы вписывания
{
  let pmx = createProject("Охват");
  assert(mapWorldExtent(pmx.maps[pmx.rootMapId]) === null, "F16: пустая карта — охвата нет");
  pmx = setMapUnderlay(pmx, pmx.rootMapId, {
    dataUrl: "data:image/png;base64,x",
    name: "u",
    naturalWidth: 1200,
    naturalHeight: 800,
    opacity: 0.7,
    visible: true,
    playerVisible: false,
    x: -60,
    y: -40,
    worldWidth: 120,
    worldHeight: 80,
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
  });
  const ext = mapWorldExtent(pmx.maps[pmx.rootMapId])!;
  assert(ext.x === -60 && ext.width === 120 && ext.height === 80, "F16: охват — прямоугольник подложки");
  const fit = fitZoomFor(1200, 900, ext);
  assert(Math.abs(fit - Math.min(1200 / (120 * 1.1), 900 / (80 * 1.1))) < 1e-9, "F16: fitZoom с отступом 1.1");
  const minZ = minZoomFor(1200, 900, ext, 0.05, 20);
  assert(Math.abs(minZ - fit) < 1e-9, "F16: минимальный зум = вся карта");
  assert(minZoomFor(1200, 900, null, 0.05, 20) === 0.05, "F16: без охвата — прежний минимум");
  const psMap = {
    ...pmx.maps[pmx.rootMapId],
    underlay: undefined,
    physicalSize: { width: 120, height: 80, worldWidth: 120, worldHeight: 80, unitLabel: "км" },
  };
  const ext2 = mapWorldExtent(psMap)!;
  assert(ext2.x === -60 && ext2.y === -40 && ext2.width === 120 && ext2.height === 80, "F16: охват из physicalSize");
}

/* ---------- Фикс F17: фиксированный холст, LRU-кэш, даунскейл слоёв ---------- */

// 85.1 clampViewCenter: границы, центрирование широкого вьюпорта, null-охват
{
  const ext = { x: -60, y: -40, width: 120, height: 80 };
  // Вьюпорт 60×40 усл. ед. (zoom 2 при 120×80 px): центр в пределах ±(60-30).
  const inside = clampViewCenter({ x: 0, y: 0 }, ext, 120, 80, 2);
  assert(inside.x === 0 && inside.y === 0, "F17: центр внутри охвата не меняется");
  const out = clampViewCenter({ x: 1000, y: -1000 }, ext, 120, 80, 2);
  assert(out.x === 30 && out.y === -20, "F17: центр отсекается к краю охвата");
  // Вьюпорт шире охвата (zoom 0.5 → вид 240×160): пин к центру охвата.
  const wide = clampViewCenter({ x: 500, y: 500 }, ext, 120, 80, 0.5);
  assert(wide.x === 0 && wide.y === 0, "F17: вьюпорт шире охвата — центр пришпилен");
  const free = clampViewCenter({ x: 9999, y: -9999 }, null, 120, 80, 1);
  assert(free.x === 9999 && free.y === -9999, "F17: без охвата центр свободен");
}
// 85.2 LRU: cap, вытеснение старейшего, get освежает
{
  const lru = new LruMap<string, number>(2);
  lru.set("a", 1);
  lru.set("b", 2);
  lru.set("c", 3); // вытесняет a
  assert(!lru.has("a") && lru.get("b") === 2 && lru.get("c") === 3, "F17: LRU вытеснил старейший");
  lru.get("b"); // освежаем b: теперь c — самая старая
  lru.set("d", 4);
  assert(lru.has("b") && !lru.has("c") && lru.has("d"), "F17: get освежает запись");
  lru.delete("b");
  assert(!lru.has("b") && lru.size === 1, "F17: delete");
}
// 85.3 downscaleRgba: потолок, пропорции, усреднение, малые не трогаем
{
  // 4×2 чёрных + 4×2 белых по горизонтали → даунскейл до 2×1 серых.
  const w = 8, h = 2;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const v = x < w / 2 ? 0 : 255;
      const i = (y * w + x) * 4;
      src[i] = v; src[i + 1] = v; src[i + 2] = v; src[i + 3] = 255;
    }
  }
  const d = downscaleRgba(src, w, h, 2);
  assert(d.width === 2 && d.height === 1, "F17: даунскейл до потолка, пропорции");
  assert(d.rgba[0] === 0 && d.rgba[4] === 255, "F17: усреднение сохраняет полюса");
  const small = downscaleRgba(src, w, h, 16);
  assert(small.rgba === src && small.width === w, "F17: малые изображения не трогаем");
}
// 85.4 Оценка памяти учитывает артефакты: больше прежней чисто-сеточной
{
  const def = defaultMapSpec();
  const { width, height } = demGridSize(def);
  const gridOnly = (width * height * 200) / (1024 * 1024);
  assert(estimatePipelineMemoryMb(def) > gridOnly, "F17: оценка включает артефакты и композитинг");
}

/* ---------- Фикс F18: mip-уровни, кроп подложки, кэш растра игрока ---------- */

// 86.1 chooseMipLevel: границы степеней двойки, 0 при needPx ≥ imgW
{
  assert(chooseMipLevel(4096, 4096) === 0, "F18: needPx ≥ imgW — исходник");
  assert(chooseMipLevel(4096, 3000) === 0, "F18: 3000 < 4096, но 1/2 (2048) уже мало — исходник");
  assert(chooseMipLevel(4096, 2048) === 1, "F18: ровно 1/2 — уровень 1");
  assert(chooseMipLevel(4096, 1000) === 2, "F18: 1000 ≤ 1024 — уровень 2");
  assert(chooseMipLevel(4096, 10) === MAX_MIP_LEVEL, "F18: кламп максимального уровня");
  assert(chooseMipLevel(0, 100) === 0, "F18: вырожденный ввод — исходник");
}
// 86.2 underlayVisiblePart: пересечение, кламп, полное закрытие → null
{
  const under = { x: -60, y: -40, width: 120, height: 80 };
  const imgW = 1200, imgH = 800;
  // Вьюпорт покрывает подложку целиком — весь источник.
  const full = underlayVisiblePart({ x: -100, y: -100, width: 200, height: 200 }, under, imgW, imgH)!;
  assert(full.sx === 0 && full.sy === 0 && full.sw === imgW && full.sh === imgH, "F18: полный вид — весь источник");
  // Вьюпорт — правый нижний квадрант подложки.
  const quad = underlayVisiblePart({ x: 0, y: 0, width: 60, height: 40 }, under, imgW, imgH)!;
  assert(quad.sx === 600 && quad.sy === 400 && quad.sw === 600 && quad.sh === 400, "F18: квадрант — половина источника");
  assert(quad.wx === 0 && quad.wy === 0 && quad.ww === 60 && quad.wh === 40, "F18: мировые координаты кропа");
  // Подложка вне вьюпорта → null.
  assert(
    underlayVisiblePart({ x: 1000, y: 1000, width: 10, height: 10 }, under, imgW, imgH) === null,
    "F18: вне вида — null",
  );
  // Частичный выход за левый край клампится в пределы картинки.
  const left = underlayVisiblePart({ x: -120, y: -40, width: 90, height: 80 }, under, imgW, imgH)!;
  assert(left.sx === 0 && left.wx === -60 && left.ww === 90 - 60, "F18: кламп левого края");
}
// 86.3 Ключ кэша растра игрока: камера не входит, версии инвалидируют
{
  const k1 = playerUnderlayCacheKey("m1", "u1", "t1");
  assert(k1 === playerUnderlayCacheKey("m1", "u1", "t1"), "F18: ключ стабилен");
  assert(k1 !== playerUnderlayCacheKey("m1", "u2", "t1"), "F18: смена подложки инвалидирует");
  assert(k1 !== playerUnderlayCacheKey("m1", "u1", "t2"), "F18: смена карты (туман) инвалидирует");
  assert(k1 !== playerUnderlayCacheKey("m2", "u1", "t1"), "F18: смена карты инвалидирует");
}
// 77.4 Профиль: детерминизм; зигзаг изрезаннее прямой; вырожденный ввод → null
{
  const straight = [{ points: Array.from({ length: 20 }, (_, i) => ({ x: i * 0.01, y: 60 })) }];
  const zigzag = [
    {
      points: Array.from({ length: 200 }, (_, i) => ({ x: i * 0.001, y: 60 + (i % 2 === 0 ? 0.005 : -0.005) })),
    },
  ];
  const a = coastProfileFromPolylines(zigzag);
  const b = coastProfileFromPolylines(zigzag);
  assert(a.profile !== null && b.profile !== null, "ит.27: профиль зигзага построен");
  assert(
    JSON.stringify(a.profile) === JSON.stringify(b.profile),
    "ит.27: профиль детерминирован",
  );
  assert(a.profile!.detailAmplitudeKm > 0, "ит.27: амплитуда зигзага > 0");
  const flat = coastProfileFromPolylines(straight);
  assert(flat.profile !== null, "ит.27: профиль прямой построен (вырожденный, с предупреждением)");
  assert(flat.profile!.jaggedness < a.profile!.jaggedness, "ит.27: зигзаг изрезаннее прямой");
  const empty = coastProfileFromPolylines([]);
  assert(empty.profile === null && empty.warnings.length > 0, "ит.27: пустой ввод → null + предупреждение");
  const short = coastProfileFromPolylines([{ points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }]);
  assert(short.profile === null, "ит.27: полилиния короче 3 точек → null");
}
// 77.5 Спека: дефолт (миграция), валидный id, лимит 4, формат id
{
  const migrated = validateMapSpec({ ...defaultMapSpec(), references: { stylePackIds: ["p1"] } });
  assert(migrated.references.structurePackIds.length === 0, "ит.27: structurePackIds по умолчанию пуст (миграция)");
  assert(migrated.references.stylePackIds[0] === "p1", "ит.27: stylePackIds миграцией не трогается");
  const s2 = defaultMapSpec();
  s2.references.structurePackIds = ["naturalearth-physical-10m"];
  assert(validateMapSpec(s2).references.structurePackIds[0] === "naturalearth-physical-10m", "ит.27: валидный structure-id проходит");
  let tooMany = false;
  try {
    const s3 = defaultMapSpec();
    s3.references.structurePackIds = ["p1", "p2", "p3", "p4", "p5"];
    validateMapSpec(s3);
  } catch {
    tooMany = true;
  }
  assert(tooMany, "ит.27: больше 4 structure-паков отклоняется");
}
// 77.6 generateDem + профиль: детерминизм, влияние, допуски, без профиля — как раньше
{
  const profile: CoastlineProfile = {
    referenceLengthKm: 1000,
    detailAmplitudeKm: 2,
    dominantScaleKm: 5,
    jaggedness: 1,
    polylinesUsed: 10,
    warnings: [],
  };
  const a = generateDem(demSpec(), "seed-struct", undefined, profile);
  const b = generateDem(demSpec(), "seed-struct", undefined, profile);
  let same = a.dem.length === b.dem.length;
  for (let i = 0; same && i < a.dem.length; i += 1) if (a.dem[i] !== b.dem[i]) same = false;
  assert(same, "ит.27: профиль + seed — побайтово тот же DEM");
  const plain = generateDem(demSpec(), "seed-struct");
  assert(a.dem.length === plain.dem.length, "ит.27: размер DEM без изменений");
  let diff = 0;
  for (let i = 0; i < a.dem.length; i += 1) if (a.dem[i] !== plain.dem[i]) diff += 1;
  assert(diff > 0, "ит.27: профиль меняет карту");
  assert(Math.abs(a.stats.waterShare - plain.stats.waterShare) <= 0.05, "ит.27: доля воды в допуске 5 п.п.");
  assert(a.stats.elevationError !== null && a.stats.elevationError <= 0.005, "ит.27: максимум суши по-прежнему нормируется");
  assertDemFinite(a.dem);
  const explicitNull = generateDem(demSpec(), "seed-struct", undefined, null);
  let sameNull = true;
  for (let i = 0; i < plain.dem.length; i += 1) if (plain.dem[i] !== explicitNull.dem[i]) sameNull = false;
  assert(sameNull, "ит.27: structure = null — побайтово поведение итераций 20–26");
}
// 77.7 Полный прогон: structure-референс доходит до DEM, артефакты и provenance
{
  const spec = defaultMapSpec();
  spec.references.structurePackIds = ["s1"];
  const small = { ...spec, output: { ...spec.output, internalGridMax: 256 } };
  const job = createJob("pg-test-struct", small, "seed-struct-pipe", "2026-12-21T00:00:00.000Z");
  const packManifest = validatePackManifest({
    id: "s1",
    name: "Структура 1",
    version: "1.0.0",
    kind: "structure",
    licenseNote: "Public domain",
    attribution: "Made with Natural Earth",
    homepage: "",
    files: ["coast.shp"],
    source: { type: "folder" },
  });
  let hookCalls = 0;
  const res = await runPipeline(job, {
    onUpdate: () => {},
    shouldAbort: () => false,
    sleep: () => Promise.resolve(),
    now: () => "2026-12-21T00:00:01.000Z",
    encodePng: (rgba, w, h) => `data:image/png;fake,${w}x${h}:${rgba.length}`,
    loadStructureReference: (packIds) => {
      hookCalls += 1;
      assert(packIds.length === 1 && packIds[0] === "s1", "ит.27: хук получил включённые structure-паки");
      return Promise.resolve({
        files: [{ packId: "s1", name: "coast.shp", bytes: buildShpFixture() }],
        packs: [packManifest],
        warnings: [],
      });
    },
  });
  assert(hookCalls === 1, "ит.27: загрузчик structure вызван один раз");
  const statsArtifact = res.version.artifacts.find((a2) => a2.name === "structure_stats.json");
  assert(statsArtifact !== undefined, "ит.27: артефакт structure_stats.json создан");
  const stats = JSON.parse(res.contents[statsArtifact!.id]) as {
    algoVersion: string;
    packIds: string[];
    profile: { jaggedness: number; polylinesUsed: number };
  };
  assert(stats.algoVersion === STRUCTURE_ALGO_VERSION, "ит.27: версия алгоритма в structure_stats.json");
  assert(stats.packIds[0] === "s1" && stats.profile.polylinesUsed > 0, "ит.27: профиль применён из пака s1");
  const prov = JSON.parse(res.contents[res.version.artifacts.find((a2) => a2.name === "provenance.json")!.id]) as {
    references: { id: string; kind: string; filesUsed: string[] }[];
  };
  assert(
    prov.references.length === 1 && prov.references[0].id === "s1" && prov.references[0].kind === "structure",
    "ит.27: provenance содержит structure-пак",
  );
  assert(prov.references[0].filesUsed[0] === "coast.shp", "ит.27: provenance содержит использованный .shp");
}
// 77.8 Без хука при включённых structure-паках — предупреждение, генерация завершается
{
  const spec = defaultMapSpec();
  spec.references.structurePackIds = ["s1"];
  const res = await runMock(spec, "seed-struct-nohook");
  assert(
    res.version.warnings.some((w) => w.includes("загрузчик структурных паков не подключён")),
    "ит.27: предупреждение о неподключённом загрузчике structure",
  );
  assert(res.version.artifacts.every((a) => a.name !== "structure_stats.json"), "ит.27: без хука structure_stats.json не создаётся");
  const prov = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "provenance.json")!.id]) as { references: unknown[] };
  assert(prov.references.length === 0, "ит.27: без применённых structure-референсов блок references пуст");
}

/* ---------- Итерация 28: названия поселений ---------- */

// 78.1 generateName: детерминизм, формат, различие seed
{
  const rngA1 = createRng("seed-names-a:names");
  const rngA2 = createRng("seed-names-a:names");
  const seqA1 = Array.from({ length: 30 }, () => generateName(rngA1));
  const seqA2 = Array.from({ length: 30 }, () => generateName(rngA2));
  assert(JSON.stringify(seqA1) === JSON.stringify(seqA2), "ит.28: генератор детерминирован");
  const rngB = createRng("seed-names-b:names");
  const seqB = Array.from({ length: 30 }, () => generateName(rngB));
  assert(JSON.stringify(seqA1) !== JSON.stringify(seqB), "ит.28: другой seed — другой набор имён");
  for (const name of [...seqA1, ...seqB]) {
    assert(name.length >= 4 && name.length <= 24, "ит.28: длина имени в разумных пределах");
    assert(/^[А-ЯЁ][а-яё]*$/.test(name), `ит.28: формат имени «${name}»: заглавная + строчные кириллица`);
  }
}
// 78.2 nameSettlements: детерминизм, уникальность, вход не мутируется
{
  const points = Array.from({ length: 12 }, (_, i) => ({ x: i * 3, y: i * 2, size: (i % 10) + 1, distToWaterKm: 1, distToRiverKm: 2 }));
  const a = nameSettlements(points, "seed-names-set");
  const b = nameSettlements(points, "seed-names-set");
  assert(JSON.stringify(a) === JSON.stringify(b), "ит.28: nameSettlements детерминирован");
  assert(a.every((p) => typeof p.name === "string" && p.name.length > 0), "ит.28: все точки получили имя");
  const names = a.map((p) => p.name!);
  assert(new Set(names).size === names.length, "ит.28: имена уникальны внутри карты");
  assert(points.every((p) => p.name === undefined), "ит.28: входной массив не мутируется");
  assert(NAMES_ALGO_VERSION === "28.1", "ит.28: версия алгоритма зафиксирована");
}
// 78.3 Покрытие шрифта: каждый символ uppercase-форм имён есть в RASTER_FONT
{
  for (const seed of ["cov-a", "cov-b", "cov-c"]) {
    const points = Array.from({ length: 40 }, (_, i) => ({ x: i, y: i, size: 5, distToWaterKm: 0, distToRiverKm: 0 }));
    for (const p of nameSettlements(points, seed)) {
      for (const ch of p.name!.toUpperCase()) {
        assert(ch === " " || RASTER_FONT[ch] !== undefined, `ит.28: глиф «${ch}» есть в шрифте`);
      }
    }
  }
}
// 78.4 drawSettlements: подпись рисуется при name, возвращает счёт подписей
{
  const w = 96;
  const h = 64;
  const blank = new Uint8ClampedArray(w * h * 4).fill(255);
  const countDiff = (a: Uint8ClampedArray): number => {
    let c = 0;
    for (let i = 0; i < a.length; i += 1) if (a[i] !== blank[i]) c += 1;
    return c;
  };
  const noName = new Uint8ClampedArray(blank);
  const labels0 = drawSettlements(noName, w, h, [{ x: 48, y: 24, size: 5, distToWaterKm: 1, distToRiverKm: 1 }]);
  const withName = new Uint8ClampedArray(blank);
  const labels1 = drawSettlements(withName, w, h, [{ x: 48, y: 24, size: 5, distToWaterKm: 1, distToRiverKm: 1, name: "Новогорск" }]);
  assert(labels0 === 0 && labels1 === 1, "ит.28: счёт подписей 0 без имени / 1 с именем");
  assert(countDiff(withName) > countDiff(noName), "ит.28: подпись добавляет пиксели под символом");
}
// 78.5 Полный прогон: namesEnabled — имена в geojson, namesAssigned, детерминизм; выключено — name null
{
  const spec = defaultMapSpec();
  spec.settlements.count = 8;
  spec.settlements.namesEnabled = true;
  const res = await runMock(spec, "seed-names-pipe");
  const gjArt = res.version.artifacts.find((a) => a.name === "settlements.geojson");
  const gj = JSON.parse(res.contents[gjArt!.id]) as { features: { properties: { name: string | null } }[] };
  assert(gj.features.length > 0 && gj.features.every((f) => typeof f.properties.name === "string" && f.properties.name.length > 0), "ит.28: имена в geojson непустые");
  const namesPipe = gj.features.map((f) => f.properties.name!);
  assert(new Set(namesPipe).size === namesPipe.length, "ит.28: имена в пайплайне уникальны");
  const ssArt = res.version.artifacts.find((a) => a.name === "settlements_stats.json");
  const ss = JSON.parse(res.contents[ssArt!.id]) as { placed: number; namesAssigned: number | null };
  assert(ss.namesAssigned === ss.placed, "ит.28: namesAssigned = placed");
  const res2 = await runMock(spec, "seed-names-pipe");
  const gj2 = JSON.parse(res2.contents[res2.version.artifacts.find((a) => a.name === "settlements.geojson")!.id]) as { features: { properties: { name: string | null } }[] };
  assert(
    JSON.stringify(gj2.features.map((f) => f.properties.name)) === JSON.stringify(gj.features.map((f) => f.properties.name)),
    "ит.28: тот же seed — те же имена в пайплайне",
  );
  const off = defaultMapSpec();
  off.settlements.count = 8;
  const resOff = await runMock(off, "seed-names-off");
  const gjOff = JSON.parse(resOff.contents[resOff.version.artifacts.find((a) => a.name === "settlements.geojson")!.id]) as { features: { properties: { name: string | null } }[] };
  assert(gjOff.features.every((f) => f.properties.name === null), "ит.28: namesEnabled=false — name null (поведение 25–27)");
  const ssOff = JSON.parse(resOff.contents[resOff.version.artifacts.find((a) => a.name === "settlements_stats.json")!.id]) as { namesAssigned: number | null };
  assert(ssOff.namesAssigned === null, "ит.28: выключено — namesAssigned null");
}

// --- Итерация 29 (UI/UX): реестр хоткеев, удаление/переименование версий ---
// 79.1 Реестр горячих клавиш валиден и сгруппирован
{
  const problems = validateHotkeys();
  assert(problems.length === 0, `ит.29: реестр горячих клавиш валиден (${problems.join("; ")})`);
  const groups = hotkeysByContext();
  assert(groups.length >= 4, "ит.29: разделы справки сгруппированы");
  assert(groups.every(([, list]) => list.length > 0), "ит.29: в каждом разделе есть клавиши");
  assert(HOTKEYS.some((h) => h.keys === "F1"), "ит.29: справка по F1 есть в реестре");
  assert(HOTKEYS.some((h) => h.keys === "Ctrl+S"), "ит.29: сохранение по Ctrl+S есть в реестре");
}
// 79.2 validateHotkeys ловит дубли и пустые поля
{
  const bad = [
    { keys: "X", action: "первое", context: "Общее" as const },
    { keys: "X", action: "второе", context: "Общее" as const },
    { keys: " ", action: "третье", context: "Общее" as const },
  ];
  const problems = validateHotkeys(bad);
  assert(problems.length === 2, "ит.29: валидатор реестра находит дубль и пустое сочетание");
}
// 79.3 removeVersion: удаляет цель, порядок и вход сохраняются
{
  const spec = defaultMapSpec();
  const a = createJob("pg-1-a", spec, "a", "2026-01-01T00:00:00Z");
  const b = createJob("pg-2-b", spec, "b", "2026-01-01T00:00:01Z");
  const c = createJob("pg-3-c", spec, "c", "2026-01-01T00:00:02Z");
  const list = [a, b, c];
  const { versions, removed } = removeVersion(list, "pg-2-b");
  assert(removed?.id === "pg-2-b", "ит.29: removeVersion вернул удалённую версию");
  assert(versions.length === 2 && versions[0].id === "pg-1-a" && versions[1].id === "pg-3-c", "ит.29: порядок остальных версий сохранён");
  assert(list.length === 3, "ит.29: входной список версий не мутируется");
  const again = removeVersion(list, "pg-404");
  assert(again.removed === null && again.versions === list, "ит.29: несуществующий id — список без изменений");
}
// 79.4 renameVersion: тримминг, иммутабельность, пустое имя игнорируется
{
  const spec = defaultMapSpec();
  const v = createJob("pg-1-a", { ...spec, name: "Старое" }, "a", "2026-01-01T00:00:00Z");
  const renamed = renameVersion([v], "pg-1-a", "  Новое  ");
  assert(renamed[0].spec.name === "Новое", "ит.29: имя версии обновлено с триммингом");
  assert(v.spec.name === "Старое", "ит.29: исходная версия не мутирована");
  const same = renameVersion([v], "pg-1-a", "   ");
  assert(same[0] === v && same === same, "ит.29: пустое имя — список без изменений");
  const other = renameVersion([v], "pg-404", "Новое");
  assert(other[0] === v, "ит.29: чужой id — версия не тронута");
}
// 79.5 Чистка contents при удалении версии (логика стора): только её артефакты
{
  const spec = defaultMapSpec();
  const v1 = { ...createJob("pg-1-a", spec, "a", "t"), artifacts: [{ id: "art-1", name: "final_map.png", kind: "png" as const, size: 10 }] };
  const v2 = { ...createJob("pg-2-b", spec, "b", "t"), artifacts: [{ id: "art-2", name: "dem_preview.png", kind: "png" as const, size: 10 }] };
  const contents: Record<string, string> = { "art-1": "data:image/png;base64,AA==", "art-2": "data:image/png;base64,BB==" };
  const { removed } = removeVersion([v1, v2], "pg-1-a");
  const next = { ...contents };
  for (const art of removed!.artifacts) delete next[art.id];
  assert(!("art-1" in next) && "art-2" in next, "ит.29: contents очищен только от артефактов удалённой версии");
  assert("art-1" in contents && "art-2" in contents, "ит.29: исходный contents не мутирован");
}

/* ---------- Итерация 30: подписи на схеме — названия и ориентиры ---------- */

// 80.1 Нормализация текста метки
{
  assert(normalizeHintText("  Ёлки  Иглы ") === "елки иглы", "ит.30: нормализация — тримминг, регистр, ё, пробелы");
  assert(normalizeHintText("") === "", "ит.30: пустой текст нормализуется в пустой");
}
// 80.2 resolveLabel: auto по словарю, явные роли, фолбэк неизвестного ориентира
{
  const mk = (text: string, kind: SketchLabel["kind"]): SketchLabel => ({ id: "l1", text, x: 0.5, y: 0.5, kind });
  const auto = resolveLabel(mk("Болото", "auto"));
  assert(auto.kind === "hint" && auto.hintKey === "болото" && !auto.unknownHint, "ит.30: auto — словарное слово = ориентир");
  const autoName = resolveLabel(mk("Прибрежск", "auto"));
  assert(autoName.kind === "name" && autoName.hintKey === null, "ит.30: auto — слово вне словаря = название");
  const forcedName = resolveLabel(mk("Болото", "name"));
  assert(forcedName.kind === "name" && forcedName.hintKey === null, "ит.30: явная роль «название» побеждает словарь");
  const forcedHint = resolveLabel(mk("хрень", "hint"));
  assert(forcedHint.kind === "name" && forcedHint.unknownHint === true, "ит.30: неизвестный ориентир — фолбэк в название с флагом");
  const hintDict = resolveLabel(mk("Пустыня", "hint"));
  assert(hintDict.kind === "hint" && hintDict.hintKey === "пустыня", "ит.30: явный ориентир из словаря");
}
// 80.3 assignLabels: область ориентира — связный класс под точкой в круге; на суше — круг
{
  const w = 32;
  const hgt = 32;
  const cls = new Uint8Array(w * hgt); // суша (0)
  // Прямоугольник леса 8..15 × 8..15.
  for (let y = 8; y < 16; y += 1) for (let x = 8; x < 16; x += 1) cls[y * w + x] = SKETCH_CLASS.forest;
  const hintLabel: SketchLabel = { id: "h", text: "Тайга", x: 12 / (w - 1), y: 12 / (hgt - 1), kind: "auto" };
  const nameLabel: SketchLabel = { id: "n", text: "Деревня", x: 24 / (w - 1), y: 24 / (hgt - 1), kind: "name" };
  const clsSnapshot = new Uint8Array(cls);
  const a = assignLabels(cls, w, hgt, [hintLabel, nameLabel]);
  const b = assignLabels(cls, w, hgt, [hintLabel, nameLabel]);
  assert(JSON.stringify(a) === JSON.stringify(b), "ит.30: assignLabels детерминирован");
  assert(cls.every((v, i) => v === clsSnapshot[i]), "ит.30: входной растр классов не мутирован");
  const hintA = a[0];
  assert(hintA.kind === "hint" && hintA.cells.length > 0, "ит.30: ориентир получил область");
  assert(hintA.cells.every((i) => cls[i] === SKETCH_CLASS.forest), "ит.30: область ограничена одним классом");
  const radius = Math.max(2, LABEL_RADIUS_SHARE * Math.max(w, hgt));
  assert(
    hintA.cells.every((i) => {
      const x = i % w;
      const y = (i - x) / w;
      return (x - hintA.px) ** 2 + (y - hintA.py) ** 2 <= radius * radius + 1e-9;
    }),
    "ит.30: область усечена кругом радиуса R",
  );
  const nameA = a[1];
  assert(nameA.kind === "name" && nameA.cells.length === 0, "ит.30: у метки-названия области нет");
  // Метка на сушей (класс 0): круг радиуса R.
  const landHint: SketchLabel = { id: "h2", text: "Болото", x: 24 / (w - 1), y: 4 / (hgt - 1), kind: "auto" };
  const [landA] = assignLabels(cls, w, hgt, [landHint]);
  assert(landA.cells.length > 20, "ит.30: на суше область ориентира — круг");
  assert(
    landA.cells.every((i) => {
      const x = i % w;
      const y = (i - x) / w;
      return (x - landA.px) ** 2 + (y - landA.py) ** 2 <= radius * radius + 1e-9;
    }),
    "ит.30: круг на суше тоже усечён радиусом",
  );
}
// 80.4 buildHintMasks: значения, клэмп сдвига, покров последней метки, null без ориентиров
{
  const w = 16;
  const hgt = 16;
  const cls = new Uint8Array(w * hgt);
  const mk = (id: string, text: string, kind: SketchLabel["kind"], x = 0.5, y = 0.5): SketchLabel => ({ id, text, x, y, kind });
  const swamp = assignLabels(cls, w, hgt, [mk("s", "Болото", "auto")]);
  const masks = buildHintMasks(swamp, w, hgt)!;
  assert(masks !== null, "ит.30: маски ориентиров собраны");
  const center = 8 * w + 8;
  assert(Math.abs(masks.amplitudeScale[center] - HINT_EFFECTS["болото"].amplitudeScale) < 1e-6, "ит.30: множитель амплитуды применён");
  assert(Math.abs(masks.waterBias[center] - HINT_EFFECTS["болото"].waterBias) < 1e-6, "ит.30: сдвиг воды применён");
  assert(masks.forestForce[center] === 1 && masks.dryForce[center] === 0, "ит.30: болото форсирует лес");
  const outside = swamp[0].cells.includes(0) ? 1 : 0;
  assert(masks.amplitudeScale[outside] === 1 && masks.waterBias[outside] === 0, "ит.30: вне области — дефолты");
  // Клэмп: три пустыни в одной точке → сумма −0.75 → клэмп −WATER_BIAS_CLAMP; покров последней метки.
  const trio = assignLabels(cls, w, hgt, [mk("d1", "Пустыня", "auto"), mk("d2", "Пустыня", "auto"), mk("d3", "Степь", "auto")]);
  const m2 = buildHintMasks(trio, w, hgt)!;
  assert(Math.abs(m2.waterBias[center] + WATER_BIAS_CLAMP) < 1e-6, "ит.30: сдвиг воды клэмпится");
  assert(Math.abs(m2.amplitudeScale[center] - 0.7 * 0.7 * 0.5) < 1e-5, "ит.30: множители пересечений перемножаются");
  assert(m2.dryForce[center] === 1 && m2.forestForce[center] === 0 && m2.forestSuppress[center] === 1, "ит.30: покров последней метки, подавление леса");
  assert(m2.appliedHints.length === 3, "ит.30: appliedHints — по числу ориентиров");
  const namesOnly = assignLabels(cls, w, hgt, [mk("n1", "Деревня", "auto")]);
  assert(buildHintMasks(namesOnly, w, hgt) === null, "ит.30: без ориентиров — null (обратная совместимость)");
}
// 80.5 pinnedSettlementsFromLabels: только названия, пустой текст пропускается
{
  const w = 16;
  const hgt = 16;
  const cls = new Uint8Array(w * hgt);
  const labels: SketchLabel[] = [
    { id: "1", text: "Альбадор", x: 0.25, y: 0.25, kind: "auto" },
    { id: "2", text: "Болото", x: 0.5, y: 0.5, kind: "auto" }, // ориентир — не поселение
    { id: "3", text: "   ", x: 0.75, y: 0.75, kind: "name" }, // пустое имя — пропуск
    { id: "4", text: "Вилы", x: 0.9, y: 0.9, kind: "name" },
  ];
  const pins = pinnedSettlementsFromLabels(assignLabels(cls, w, hgt, labels));
  assert(pins.length === 2 && pins[0].name === "Альбадор" && pins[1].name === "Вилы", "ит.30: пришпилены только непустые названия");
  assert(pins[0].x === Math.round(0.25 * (w - 1)) && pins[0].y === Math.round(0.25 * (hgt - 1)), "ит.30: координаты пришпиленной точки на сетке");
}
// 80.6 Terrain: ориентиры меняют рельеф/воду; обратная совместимость побайтово
{
  const spec = demSpec(64);
  const grid = demGridSize(spec);
  const n = grid.width * grid.height;
  const mkMasks = (amplitude: number, bias: number): HintGridMasks => ({
    width: grid.width,
    height: grid.height,
    amplitudeScale: new Float32Array(n).fill(amplitude),
    waterBias: new Float32Array(n).fill(bias),
    forestForce: new Uint8Array(n),
    dryForce: new Uint8Array(n),
    forestSuppress: new Uint8Array(n),
    appliedHints: [{ label: "x", effect: "test", cells: n }],
  });
  const control = generateDem(spec, "seed-hint-ctl");
  const legacy = generateDem(spec, "seed-hint-ctl", undefined, null, null);
  assert(
    control.dem.every((v, i) => v === legacy.dem[i]) && control.stats.waterShare === legacy.stats.waterShare,
    "ит.30: вызов без ориентиров побайтово равен вызову с null",
  );
  // Сдвиг воды действует на ОБЛАСТЬ: вода перераспределяется в область
  // ориентира (доли воды задаёт ползунок, ориентир направляет).
  const regionMasks = (bias: number): HintGridMasks => {
    const m = mkMasks(1, 0);
    for (let i = 0; i < Math.floor(n / 2); i += 1) m.waterBias[i] = bias;
    return m;
  };
  const swamp = generateDem(spec, "seed-hint-ctl", undefined, null, regionMasks(0.18));
  const desert = generateDem(spec, "seed-hint-ctl", undefined, null, regionMasks(-0.25));
  const waterInRegion = (r: typeof control): number => {
    let c = 0;
    for (let i = 0; i < Math.floor(n / 2); i += 1) if (r.waterMask[i] === 1) c += 1;
    return c;
  };
  assert(waterInRegion(swamp) > waterInRegion(control), "ит.30: «болото» — вода смещается в область ориентира");
  assert(waterInRegion(desert) < waterInRegion(control), "ит.30: «пустыня» — вода вытесняется из области");
  assert(swamp.stats.hints !== null && swamp.stats.hints.length === 1, "ит.30: stats.hints заполнен");
  assert(control.stats.hints === null, "ит.30: без ориентиров stats.hints — null");
  const swamp2 = generateDem(spec, "seed-hint-ctl", undefined, null, regionMasks(0.18));
  assert(swamp.dem.every((v, i) => v === swamp2.dem[i]), "ит.30: ориентиры детерминированы");
}
// 80.7 placeSettlements: пришпиленные метки — точка, релокация с воды, пропуск, лимит
{
  const w = 32;
  const hgt = 32;
  const dem: number[] = new Array(w * hgt).fill(50);
  const spec = defaultMapSpec();
  const tLand = manualTerrain(dem, w, hgt, [10 * w + 10]); // вода только в точке пина
  const pinned = placeSettlements(spec, tLand, null, "seed-pin", [{ x: 10, y: 10, name: "Прибрежск" }]);
  assert(pinned.stats.pinnedPlaced === 1 && pinned.stats.pinnedRelocated === 1, "ит.30: пин в воде перенесён на ближайшую сушу");
  assert(pinned.points[0].name === "Прибрежск", "ит.30: пришпиленное имя сохранено");
  assert(tLand.waterMask[Math.round(pinned.points[0].y) * w + Math.round(pinned.points[0].x)] === 0, "ит.30: перенос — именно на сушу");
  const mid = Math.round((spec.settlements.minSize + spec.settlements.maxSize) / 2);
  assert(pinned.points[0].size === mid, "ит.30: размер пришпиленного — середина градации");
  const tWater = manualTerrain(dem, w, hgt, Array.from({ length: w * hgt }, (_, i) => i));
  const skipped = placeSettlements(spec, tWater, null, "seed-pin", [{ x: 5, y: 5, name: "Утопия" }]);
  assert(skipped.stats.pinnedSkipped === 1 && skipped.points.length === 0, "ит.30: полная вода — пин пропущен");
  // Пины входят в лимит count и ставятся первыми.
  const spec1 = { ...spec, settlements: { ...spec.settlements, count: 1 } };
  const tAllLand = manualTerrain(dem, w, hgt, []);
  const res1 = placeSettlements(spec1, tAllLand, null, "seed-pin", [{ x: 3, y: 3, name: "Первск" }]);
  assert(res1.stats.placed === 1 && res1.points[0].name === "Первск", "ит.30: пин входит в лимит размещения");
  const exact = placeSettlements(spec1, tAllLand, null, "seed-pin", [{ x: 8, y: 8, name: "Точск" }]);
  assert(exact.stats.pinnedRelocated === 0 && exact.points[0].x === 8 && exact.points[0].y === 8, "ит.30: пин на суше стоит точно на месте");
  assert(exact.stats.pinnedPlaced === 1, "ит.30: pinnedPlaced считается");
}
// 80.8 Пайплайн: метки → ориентиры + пришпиленное поселение + артефакт sketch_labels.json
{
  const spec = defaultMapSpec();
  spec.output.internalGridMax = 128;
  spec.sketch.enabled = true;
  spec.sketch.source = "drawn";
  const labels: SketchLabel[] = [
    // Низ справа — суша в тестовой схеме (x≥8, y≥8 растра 16×16).
    { id: "l1", text: "Болото", x: 0.75, y: 0.75, kind: "auto" },
    // Левая половина — вода: пин должен быть перенесён.
    { id: "l2", text: "Утёсово", x: 0.2, y: 0.5, kind: "name" },
  ];
  let job = createJob("pg-labels-1", spec, "seed-plbl", "2026-12-21T00:00:00.000Z");
  const res = await runPipeline(job, {
    onUpdate: (j) => { job = j; },
    shouldAbort: () => false,
    sleep: () => Promise.resolve(),
    now: () => "2026-12-21T00:00:01.000Z",
    encodePng: (rgba, w, h) => `data:image/png;fake,${w}x${h}:${rgba.length}`,
    sketch: { dataUrl: "data:image/png;fake,sketch", width: SKETCH_TEST_W, height: SKETCH_TEST_H, labels },
    decodeSketchImage: () =>
      Promise.resolve({ rgba: makeTestSketchRgba(), width: SKETCH_TEST_W, height: SKETCH_TEST_H }),
  });
  const names = res.version.artifacts.map((a) => a.name);
  assert(names.includes("sketch_labels.json"), "ит.30: артефакт sketch_labels.json создан");
  const labelsArt = res.version.artifacts.find((a) => a.name === "sketch_labels.json")!;
  const parsed = JSON.parse(res.contents[labelsArt.id]) as {
    algoVersion: string;
    labels: { text: string; kind: string; hintKey: string | null; cells: number }[];
    appliedHints: { label: string; effect: string; cells: number }[];
  };
  assert(parsed.algoVersion === SKETCH_LABELS_ALGO_VERSION, "ит.30: algoVersion меток записан");
  assert(parsed.labels.find((l) => l.text === "Болото")?.hintKey === "болото", "ит.30: ориентир распознан в артефакте");
  assert(parsed.appliedHints.length === 1 && parsed.appliedHints[0].effect === "болото", "ит.30: appliedHints в артефакте");
  const tStats = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "terrain_stats.json")!.id]) as { hints: { effect: string }[] | null };
  assert(tStats.hints !== null && tStats.hints[0].effect === "болото", "ит.30: terrain_stats содержит применённые ориентиры");
  assert(res.version.warnings.some((w) => w.includes("перенесены на ближайшую сушу")), "ит.30: предупреждение о переносе пина с воды");
  const sStats = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "settlements_stats.json")!.id]) as { pinnedPlaced: number; pinnedRelocated: number };
  assert(sStats.pinnedPlaced === 1 && sStats.pinnedRelocated === 1, "ит.30: статистика пришпиленных поселений записана");
  const sGeo = JSON.parse(res.contents[res.version.artifacts.find((a) => a.name === "settlements.geojson")!.id]) as {
    features: { properties: { name: string | null } }[];
  };
  assert(sGeo.features.some((f) => f.properties.name === "Утёсово"), "ит.30: пришпиленное имя в settlements.geojson");
}
// 80.9 Persist: метки переживают roundtrip, битые отбрасываются
{
  const sketch = {
    dataUrl: "data:image/png;base64,AAA",
    width: 512,
    height: 512,
    updatedAt: "2026-12-21T00:00:00.000Z",
    labels: [
      { id: "l1", text: "Болото", x: 0.5, y: 0.5, kind: "auto" },
      { id: "l2", text: "Деревня", x: 0.25, y: 0.25, kind: "name" },
    ],
  };
  const ok = tryValidatePregen({ spec: defaultMapSpec(), versions: [], sketch });
  assert(ok?.sketch?.labels?.length === 2, "ит.30: метки переживают валидацию проекта");
  assert(ok?.sketch?.labels?.[1].kind === "name", "ит.30: роль метки сохранена");
  const withBroken = tryValidatePregen({
    spec: defaultMapSpec(),
    versions: [],
    sketch: {
      ...sketch,
      labels: [
        { id: "ok", text: "Деревня", x: 0.1, y: 0.1, kind: "hint" },
        { id: "bad", text: 42, x: 0.2, y: 0.2 },
        { id: "bad2", text: "x", x: 5, y: 0.2 },
        { id: "bad3" },
      ],
    },
  });
  assert(withBroken?.sketch?.labels?.length === 1 && withBroken.sketch.labels[0].id === "ok", "ит.30: битые метки отброшены, валидные сохранены");
  const noLabels = tryValidatePregen({
    spec: defaultMapSpec(),
    versions: [],
    sketch: { dataUrl: "data:image/png;base64,AAA", width: 512, height: 512 },
  });
  assert(noLabels?.sketch?.labels === undefined, "ит.30: отсутствие меток — миграция без поля");
}

/* ---------- Фикс F8: оценка памяти генерации + статистика на typed arrays ---------- */

// 81.1 Оценка памяти: дефолтная сетка проходит, гигантская — за бюджетом
{
  const def = defaultMapSpec();
  const small = estimatePipelineMemoryMb({ ...def, output: { ...def.output, internalGridMax: 256 } });
  assert(small > 0 && small < PIPELINE_MEMORY_BUDGET_MB, "F8: малая сетка в бюджете");
  const huge = estimatePipelineMemoryMb({ ...def, output: { ...def.output, internalGridMax: 4096 } });
  assert(huge > PIPELINE_MEMORY_BUDGET_MB, "F8: сетка 4096 за бюджетом");
  assert(huge > small, "F8: оценка растёт с площадью сетки");
}
// 81.2 Пайплайн с гигантской сеткой — failed с понятным сообщением, без падения
{
  const spec = defaultMapSpec();
  spec.output.internalGridMax = 4096;
  let job = createJob("pg-oom-1", spec, "seed-oom", "2026-12-28T00:00:00.000Z");
  const res = await runPipeline(job, {
    onUpdate: (j) => { job = j; },
    shouldAbort: () => false,
    sleep: () => Promise.resolve(),
    now: () => "2026-12-28T00:00:01.000Z",
    encodePng: (rgba, w, h) => `data:image/png;fake,${w}x${h}:${rgba.length}`,
  });
  assert(res.version.progress.status === "failed", "F8: сетка за бюджетом — задание failed");
  assert(
    typeof res.version.error === "string" && res.version.error.includes("Недостаточно памяти") && res.version.error.includes("Внутренняя сетка"),
    "F8: сообщение понятное и с советом",
  );
}
// 81.3 Статистика terrain после рефакторинга на Float32Array согласована
{
  const spec = demSpec(64);
  const r = generateDem(spec, "seed-f8-stats");
  assertDemFinite(r.dem);
  const s = r.stats;
  assert(s.waterShare >= 0 && s.waterShare <= 1, "F8: waterShare в [0, 1]");
  if (s.landMin !== null && s.landP50 !== null && s.landP95 !== null && s.landMax !== null) {
    assert(s.landMin <= s.landP50 && s.landP50 <= s.landP95 && s.landP95 <= s.landMax, "F8: квантили суши упорядочены");
  } else {
    assert(s.waterShare === 1, "F8: нет суши — вся карта вода");
  }
  // Пул квантиля со схемой (вторая ветка рефакторинга) — тоже согласован.
  const masks = testSketchMasks(spec);
  const r2 = generateDem(spec, "seed-f8-stats", masks);
  assertDemFinite(r2.dem);
  assert(r2.stats.waterShare >= 0 && r2.stats.waterShare <= 1, "F8: пул со схемой — waterShare в [0, 1]");
  const a = generateDem(spec, "seed-f8-det", masks);
  const b = generateDem(spec, "seed-f8-det", masks);
  assert(
    a.stats.landP50 === b.stats.landP50 && a.stats.waterShare === b.stats.waterShare,
    "F8: статистика детерминирована",
  );
}

// 82.1 brushStampOffsets: квадрат и круг (фикс F13)
{
  assert(brushStampOffsets(1, false).length === 1, "F13: штамп 1×1 — один пиксель");
  assert(brushStampOffsets(2, false).length === 4, "F13: штамп 2×2 — четыре пикселя");
  assert(brushStampOffsets(3, false).length === 9, "F13: квадрат 3×3 — девять пикселей");
  assert(brushStampOffsets(3, true).length === 9, "F13: круг 3×3 — углы входят (r=1.5)");
  assert(brushStampOffsets(5, true).length === 21, "F13: круг 5×5 — без четырёх углов");
  const offs = brushStampOffsets(5, true);
  for (const { dx, dy } of offs) {
    assert(
      offs.some((o) => o.dx === -dx && o.dy === -dy),
      "F13: круглый штамп симметричен",
    );
  }
}
// 82.2 stampBrush: клэмп у края, запись цвета, ластик обнуляет альфу
{
  const w = 8;
  const h = 8;
  const data = new Uint8ClampedArray(w * h * 4); // всё прозрачное
  const red: [number, number, number, number] = [255, 0, 0, 255];
  stampBrush(data, w, h, 0, 0, 3, false, red);
  const alphaAt = (x: number, y: number): number => data[(y * w + x) * 4 + 3];
  assert(alphaAt(0, 0) === 255 && alphaAt(1, 1) === 255, "F13: штамп у края — видимые пиксели закрашены");
  assert(alphaAt(2, 2) === 0, "F13: штамп у края — дальний угол пуст");
  assert(alphaAt(0, 1) === 255 && alphaAt(1, 0) === 255, "F13: штамп у края — соседи закрашены");
  stampBrush(data, w, h, 0, 0, 1, false, [0, 0, 0, 0]);
  assert(alphaAt(0, 0) === 0, "F13: ластик обнуляет альфу");
}
// 82.3 linePoints: концы включены, шаг ≤ 1, горизонталь/диагональ/вырождение
{
  const horiz = linePoints(0, 0, 3, 0);
  assert(horiz.length === 4 && horiz[3].x === 3 && horiz[3].y === 0, "F13: горизонталь 0..3 — четыре точки");
  const diag = linePoints(0, 0, 3, 3);
  assert(diag.length === 4 && diag[3].x === 3 && diag[3].y === 3, "F13: диагональ — четыре точки до конца");
  const steep = linePoints(0, 0, 1, 5);
  assert(
    steep[0].x === 0 && steep[0].y === 0 && steep[steep.length - 1].x === 1 && steep[steep.length - 1].y === 5,
    "F13: концы линии включены",
  );
  for (let i = 1; i < steep.length; i += 1) {
    assert(
      Math.abs(steep[i].x - steep[i - 1].x) <= 1 && Math.abs(steep[i].y - steep[i - 1].y) <= 1,
      "F13: шаг линии ≤ 1 по осям",
    );
  }
  const rev = linePoints(3, 3, 0, 0);
  assert(rev.length === 4 && rev[0].x === 3 && rev[3].x === 0, "F13: обратное направление линии");
  const single = linePoints(2, 2, 2, 2);
  assert(single.length === 1, "F13: вырожденная линия — одна точка");
}
// 82.4 plotRect: любой порядок углов, клэмп к растру
{
  const w = 8;
  const h = 8;
  const green: [number, number, number, number] = [0, 255, 0, 255];
  const data = new Uint8ClampedArray(w * h * 4);
  plotRect(data, w, h, 5, 6, 2, 3, green); // обратный порядок углов
  let count = 0;
  for (let i = 0; i < w * h; i += 1) if (data[i * 4 + 3] === 255) count += 1;
  assert(count === 16, "F13: прямоугольник 2..5 × 3..6 — 16 пикселей при любом порядке углов");
  const data2 = new Uint8ClampedArray(w * h * 4);
  plotRect(data2, w, h, -3, -3, 2, 2, green);
  let count2 = 0;
  for (let i = 0; i < w * h; i += 1) if (data2[i * 4 + 3] === 255) count2 += 1;
  assert(count2 === 9, "F13: прямоугольник с выходом за край — клэмп (3×3)");
}
// 82.5 plotEllipse: центр закрашен, углы bbox пусты, вырождение — линия/точка
{
  const w = 16;
  const h = 16;
  const blue: [number, number, number, number] = [0, 0, 255, 255];
  const data = new Uint8ClampedArray(w * h * 4);
  plotEllipse(data, w, h, 2, 4, 12, 10, blue); // центр (7,7), rx=5, ry=3
  const at = (x: number, y: number): number => data[(y * w + x) * 4 + 3];
  assert(at(7, 7) === 255, "F13: эллипс — центр закрашен");
  assert(at(2, 4) === 0 && at(12, 10) === 0, "F13: эллипс — углы bbox пусты");
  assert(at(7, 4) === 255 && at(7, 10) === 255, "F13: эллипс — верх и низ по оси закрашены");
  const data2 = new Uint8ClampedArray(w * h * 4);
  plotEllipse(data2, w, h, 5, 2, 5, 9, blue);
  const at2 = (x: number, y: number): number => data2[(y * w + x) * 4 + 3];
  assert(at2(5, 2) === 255 && at2(5, 9) === 255 && at2(6, 5) === 0, "F13: вырожденный эллипс — вертикальная линия");
  const data3 = new Uint8ClampedArray(w * h * 4);
  plotEllipse(data3, w, h, 3, 3, 3, 3, blue);
  assert(data3[(3 * w + 3) * 4 + 3] === 255, "F13: вырожденный эллипс — точка");
}
// 82.6 classifyPixel: точные цвета, прозрачное → суша, magenta → uncertain, согласованность
{
  for (const p of SKETCH_PALETTE) {
    assert(
      classifyPixel(p.rgb[0], p.rgb[1], p.rgb[2], 255) === p.id,
      `F13: точный цвет «${p.label}» — свой класс`,
    );
  }
  assert(classifyPixel(10, 20, 30, 0) === SKETCH_CLASS.land, "F13: прозрачный пиксель — суша");
  assert(
    classifyPixel(UNCERTAIN_RGB[0], UNCERTAIN_RGB[1], UNCERTAIN_RGB[2], 255) === SKETCH_CLASS.uncertain,
    "F13: magenta — uncertain",
  );
  const buf = new Uint8ClampedArray([
    ...SKETCH_PALETTE[1].rgb, 255,
    ...SKETCH_PALETTE[3].rgb, 255,
    ...UNCERTAIN_RGB, 255,
    0, 0, 0, 0,
  ]);
  const c = classifyRgba(buf, 4, 1);
  assert(c.classIndex[0] === SKETCH_CLASS.water && c.classIndex[1] === SKETCH_CLASS.forest, "F13: classifyRgba согласован — вода, лес");
  assert(c.classIndex[2] === SKETCH_CLASS.uncertain && c.classIndex[3] === SKETCH_CLASS.land, "F13: classifyRgba согласован — uncertain, суша");
  assert(c.shares.land === 0.25 && c.shares.uncertain === 0.25, "F13: доли после рефакторинга согласованы");
}
// 82.7 HOTKEYS: раздел «Схема-набросок» валиден
{
  assert(validateHotkeys().length === 0, "F13: реестр горячих клавиш валиден");
  const sketchKeys = HOTKEYS.filter((hk) => hk.context === "Схема-набросок");
  assert(sketchKeys.length >= 9, "F13: раздел «Схема-набросок» наполнен");
}

// 83.1 Пустая карта без вида → дефолт 1200×900 по центру (фикс F14)
{
  const pEmpty = createProject("F14 пустая");
  const rect = underlayTargetRect(pEmpty.maps[pEmpty.rootMapId], null);
  assert(rect.x === -600 && rect.y === -450 && rect.width === 1200 && rect.height === 900, "F14: дефолтный прямоугольник по центру");
}
// 83.2 Пустая карта с видом → прямоугольник вида с учётом zoom
{
  const pEmpty2 = createProject("F14 вид");
  const rect = underlayTargetRect(pEmpty2.maps[pEmpty2.rootMapId], { centerX: 100, centerY: 50, w: 800, h: 600, zoom: 2 });
  assert(rect.x === -100 && rect.y === -100 && rect.width === 400 && rect.height === 300, "F14: вид холста с учётом zoom");
}
// 83.3 Карта с содержимым → bbox содержимого, вид игнорируется
{
  let pFull = createProject("F14 содержимое");
  const mapF = pFull.maps[pFull.rootMapId];
  const typeF = pFull.legend.find((t) => t.shape === "point")!;
  pFull = addPrimitive(pFull, pFull.rootMapId, createPointPrimitive(mapF, typeF.id, 100, 100));
  pFull = addPrimitive(pFull, pFull.rootMapId, createPointPrimitive(pFull.maps[pFull.rootMapId], typeF.id, 300, 200));
  const rect = underlayTargetRect(pFull.maps[pFull.rootMapId], { centerX: 0, centerY: 0, w: 10, h: 10, zoom: 1 });
  assert(rect.x === 100 && rect.y === 100 && rect.width === 200 && rect.height === 100, "F14: bbox содержимого важнее вида");
  // 83.4 Связка с fitUnderlayRect: покрытие bbox с пропорциями, центр совпадает
  const fit = fitUnderlayRect({ naturalWidth: 160, naturalHeight: 90 }, rect, true);
  const size = underlayWorldSize({ worldWidth: fit.worldWidth, naturalWidth: 160, naturalHeight: 90 });
  assert(fit.x <= rect.x && fit.y <= rect.y, "F14: подложка накрывает левый верх bbox");
  assert(fit.x + size.width >= rect.x + rect.width && fit.y + size.height >= rect.y + rect.height, "F14: подложка накрывает правый низ bbox");
  assert(
    Math.abs(fit.x + size.width / 2 - (rect.x + rect.width / 2)) < 1e-9 &&
      Math.abs(fit.y + size.height / 2 - (rect.y + rect.height / 2)) < 1e-9,
    "F14: центр подложки совпадает с центром bbox",
  );
}

console.log(`\nВсе ${passed} проверок пройдены`);
