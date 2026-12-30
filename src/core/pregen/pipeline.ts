/**
 * Прегенерация (итерации 18–20): оркестратор пайплайна.
 *
 * Итерация 20: этап «terrain» — настоящий генератор DEM (terrain.ts)
 * с растровым предпросмотром (demPreview.ts). Ядро остаётся чистым:
 * кодирование RGBA → dataUrl инъектируется через hooks.encodePng
 * (в браузере — canvas, в тестах Node — фейк-энкодер).
 *
 * Остальные численные этапы (hydrology/rendering/compositing) — ЧЕСТНЫЕ
 * заглушки: создают placeholder-артефакты с правильными именами и
 * предупреждением «этап не реализован», не имитируют численный
 * результат. AI-этап при ai.enabled=false пропускается; при провайдере
 * mock — с предупреждением.
 *
 * Исполнение асинхронное, с уступкой потока между этапами; отмена
 * проверяется на границе этапа. Детерминизм: содержимое артефактов
 * зависит только от спеки и зерна (без Date.now/Math.random) —
 * повторный запуск с тем же seed воспроизводит структуру и метаданные.
 */

import {
  buildProvenanceJson,
  buildRequestJson,
  buildStatsJson,
  makeArtifact,
  PLACEHOLDER_PNG_DATAURL,
  STUB_NOTE,
} from "./artifacts";
import { advance, cancelJob, failJob, finishJob, warn, withArtifact } from "./jobs";
import { validateMapSpec } from "./validate";
import { demToRgba } from "./demPreview";
import { demGridSize, generateDem } from "./terrain";
import type { DemResult, DemStats } from "./terrain";
import { riversOverlayRgba, riversToGeoJson, runHydrology } from "./hydrology";
import type { HydrologyResult, HydrologyStats } from "./hydrology";
import { writeGeotiffFloat32 } from "./geotiff";
import { downscaleRgba } from "./rgbaScale";
import { placeSettlements, settlementsToGeoJson } from "./settlements";
import type { SettlementPoint, SettlementStats } from "./settlements";
import { nameSettlements } from "./names";
import { renderBaseMap, drawDeterministicOverlays, MODERN_TOPOGRAPHIC_STYLE } from "./renderer";
import type { RenderResult } from "./renderer";
import {
  buildNegativePrompt,
  buildPrompt,
  compositeAiTexture,
  MockProvider,
} from "./ai";
import type { AiImage, AIProvider, AIRequest, AIResult } from "./ai";
import { referencesToProvenance } from "./sources";
import type { ProvenanceReference, ReferencePackManifest } from "./sources";
import {
  coastProfileFromPolylines,
  parseShpPolylines,
  STRUCTURE_ALGO_VERSION,
} from "./structure";
import type { CoastlineProfile, Polyline } from "./structure";
import {
  buildSketchMasks,
  classifyRgba,
  resizeMaskNearest,
  sketchClassesToRgba,
  sketchWarnings,
} from "./sketch";
import {
  assignLabels,
  buildHintMasks,
  pinnedSettlementsFromLabels,
  SKETCH_LABELS_ALGO_VERSION,
} from "./sketchLabels";
import type { HintGridMasks, PinnedSettlement } from "./sketchLabels";
import type { GenerationVersion, MapSpec, PipelineStage, SketchLabel } from "./types";

export interface PipelineHooks {
  /** Уведомление о каждом обновлении задания (прогресс/артефакты). */
  onUpdate: (job: GenerationVersion) => void;
  /** true — пользователь отменил задание; остановиться на границе этапа. */
  shouldAbort: () => boolean;
  /** Уступка потока между этапами (инъектируется: тесты — 0 мс). */
  sleep: (ms: number) => Promise<void>;
  /** Время завершения (инъектируется: в тестах — фиксированное). */
  now: () => string;
  /**
   * Кодирование RGBA-буфера в dataUrl PNG (инъектируется из UI-слоя:
   * canvas в браузере). Без него dem_preview.png — placeholder с
   * честным предупреждением (так ядро остаётся тестируемым в Node).
   */
  encodePng?: (rgba: Uint8ClampedArray, width: number, height: number) => string;
  /**
   * Схема-набросок запуска (итерация 19): dataUrl растра из проекта.
   * null/отсутствует — генерация без масок (поведение итерации 20).
   */
  sketch?: { dataUrl: string; width: number; height: number; labels?: SketchLabel[] } | null;
  /**
   * Декодирование PNG dataUrl схемы в RGBA (canvas UI-слоя). Ядро
   * dataUrl не парсит; без декодера схема не применяется (предупреждение).
   */
  decodeSketchImage?: (dataUrl: string) => Promise<{ rgba: Uint8ClampedArray; width: number; height: number }>;
  /**
   * AI-провайдер для provider="local"/"external" (итерация 23): ядро не
   * знает о fetch — провайдер инъецируется из UI-слоя. Mock-провайдер
   * живёт в ядре и хука не требует. Отсутствие хука при включённом
   * внешнем провайдере — предупреждение «AI не применён», final = base.
   */
  aiProvider?: AIProvider;
  /**
   * Загрузчик стилевых референсов (итерация 26, ТЗ §12): UI читает
   * включённые паки из библиотеки (~/.mapgen/references) и возвращает
   * изображения, манифесты (для provenance) и предупреждения.
   * Отсутствие хука при непустом stylePackIds — предупреждение,
   * генерация продолжается без референсов.
   */
  loadStyleReference?: (packIds: string[]) => Promise<{
    images: (AiImage & { name: string; packId: string })[];
    packs: ReferencePackManifest[];
    warnings: string[];
  }>;
  /**
   * Загрузчик структурных референсов (итерация 27, ТЗ §12): UI читает
   * включённые паки из библиотеки и возвращает байты файлов (.shp),
   * манифесты (для provenance) и предупреждения. Отсутствие хука при
   * непустом structurePackIds — предупреждение, генерация продолжается
   * без калибровки (поведение итераций 20–26).
   */
  loadStructureReference?: (packIds: string[]) => Promise<{
    files: { packId: string; name: string; bytes: Uint8Array }[];
    packs: ReferencePackManifest[];
    warnings: string[];
  }>;
}

export class PipelineCancelled extends Error {
  constructor() {
    super("cancelled");
    this.name = "PipelineCancelled";
  }
}

interface StageDef {
  stage: PipelineStage;
  label: string;
  /** Placeholder-артефакты этапа (имена из ТЗ §11). */
  artifacts: { name: string; kind: "json" | "png" | "placeholder" }[];
}

const STAGES: StageDef[] = [
  // terrain — настоящий этап (итерация 20), артефакты создаются отдельно.
  { stage: "terrain", label: "Рельеф (DEM)", artifacts: [] },
  { stage: "hydrology", label: "Гидрография", artifacts: [] },
  {
    stage: "rendering",
    label: "Картографический рендер",
    artifacts: [],
  },
  { stage: "ai_stylization", label: "AI-стилизация", artifacts: [] },
  { stage: "compositing", label: "Компоновка слоёв", artifacts: [] },
  {
    stage: "exporting",
    label: "Экспорт артефактов",
    artifacts: [
      { name: "request.json", kind: "json" },
      { name: "stats.json", kind: "json" },
      { name: "provenance.json", kind: "json" },
    ],
  },
];

/** Статистика AI-этапа для итогового stats.json (итерация 23). */
export interface AiStageStats {
  enabled: boolean;
  provider: string;
  applied: boolean;
  strength: number;
}

/** base64 без btoa: ядро работает и в Node, и в браузере. */
const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function bytesToBase64(bytes: Uint8Array): string {
  // Поблочно, чтобы не строить одну гигантскую строку аргументов.
  // CHUNK кратен 3 — границы блоков не разрывают тройки байт;
  // неполная тройка остаётся только глобальный хвост.
  const CHUNK = 32766;
  const parts: string[] = [];
  for (let start = 0; start + 3 <= bytes.length; start += CHUNK) {
    const end = Math.min(bytes.length - (bytes.length % 3), start + CHUNK);
    let chunk = "";
    for (let i = start; i + 2 < end; i += 3) {
      const v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      chunk += BASE64_ALPHABET[(v >> 18) & 63] + BASE64_ALPHABET[(v >> 12) & 63] + BASE64_ALPHABET[(v >> 6) & 63] + BASE64_ALPHABET[v & 63];
    }
    parts.push(chunk);
  }
  const rem = bytes.length % 3;
  if (rem === 1) {
    const v = bytes[bytes.length - 1] << 16;
    parts.push(BASE64_ALPHABET[(v >> 18) & 63] + BASE64_ALPHABET[(v >> 12) & 63] + "==");
  } else if (rem === 2) {
    const v = (bytes[bytes.length - 2] << 16) | (bytes[bytes.length - 1] << 8);
    parts.push(BASE64_ALPHABET[(v >> 18) & 63] + BASE64_ALPHABET[(v >> 12) & 63] + BASE64_ALPHABET[(v >> 6) & 63] + "=");
  }
  return parts.join("");
}

export interface PipelineResult {
  version: GenerationVersion;
  /** Содержимое артефактов запуска (для записи в проект). */
  contents: Record<string, string>;
}

/**
 * Фикс F8: оценка пиковой памяти пайплайна на ячейку сетки DEM,
 * байт. Эвристика: поля terrain (raw/mountain/dem/smoothed/eff,
 * Float32×5–6), маски (Uint8×3–5), слои renderer (RGBA×6–8 +
 * Float32×2–3), служебные копии и GeoTIFF/base64-артефакты.
 */
export const PIPELINE_MEMORY_BYTES_PER_CELL = 200;
/** Фикс F8: бюджет пиковой памяти пайплайна, МБ (лимит вкладки WebView2). */
export const PIPELINE_MEMORY_BUDGET_MB = 1500;
/**
 * Фикс F17: PNG-артефакты версии живут в проекте (dataUrl) и в памяти.
 * Эвристика: ~0,5 байт/px сжатый PNG × 1,33 (base64) на слой полного
 * размера; отладочные слои кодируются уменьшенными (≤1024).
 */
export const PIPELINE_ARTIFACT_PNG_BYTES_PER_PX = 0.5 * 1.33;
/** Фикс F17: потолок большей стороны отладочных слоёв рендера. */
export const DEBUG_LAYER_MAX_SIDE = 1024;

/** Оценка пиковой памяти пайплайна в МБ по спецификации. */
export function estimatePipelineMemoryMb(spec: MapSpec): number {
  const { width, height } = demGridSize(spec);
  const gridMb = (width * height * PIPELINE_MEMORY_BYTES_PER_CELL) / (1024 * 1024);
  // Артефакты: base + final (полный размер), dem/rivers превью, 4 отладочных
  // слоя (уменьшенные) + пик RGBA-композитинга (2 буфера × 4 Б/px).
  const fullPx = width * height;
  const dbgPx = Math.min(width, DEBUG_LAYER_MAX_SIDE) * Math.min(height, DEBUG_LAYER_MAX_SIDE);
  const artifactsMb = ((4 * fullPx + 4 * dbgPx) * PIPELINE_ARTIFACT_PNG_BYTES_PER_PX) / (1024 * 1024);
  const compositeMb = (2 * fullPx * 4) / (1024 * 1024);
  return gridMb + artifactsMb + compositeMb;
}

/**
 * Исполняет задание: validating → этапы → succeeded/failed/cancelled.
 * Все промежуточные состояния — через onUpdate; финал — в результате.
 */
export async function runPipeline(job: GenerationVersion, hooks: PipelineHooks): Promise<PipelineResult> {
  let current = job;
  const contents: Record<string, string> = {};
  let terrainStats: DemStats | null = null;
  let terrainResult: DemResult | null = null;
  let hydrologyResult: HydrologyResult | null = null;
  let hydrologyStats: HydrologyStats | null = null;
  let renderStats: RenderResult["stats"] | null = null;
  /** Полный результат рендера (слои + горизонтали) для AI и композитинга. */
  let renderResult: RenderResult | null = null;
  /** Успешный результат AI-этапа (null — AI не применён, final = base). */
  let aiResult: AIResult | null = null;
  let aiStageStats: AiStageStats | null = null;
  /** Размещённые поселения (итерация 25): для рендера и композитинга. */
  let settlementsResult: { points: SettlementPoint[]; stats: SettlementStats } | null = null;
  /** Фактически применённые style-референсы (итерация 26): для provenance. */
  let usedStyleRefs: { images: { name: string; packId: string }[]; packs: ReferencePackManifest[] } | null = null;
  /** Фактически применённые structure-референсы (итерация 27): для provenance. */
  let usedStructureRefs: { files: { name: string; packId: string }[]; packs: ReferencePackManifest[] } | null = null;
  /** Маски схемы, применённые на этапе terrain (для покрова в рендере). */
  let sketchMasksApplied: ReturnType<typeof buildSketchMasks> | undefined;
  /** Итерация 30: маски ориентиров с подписей схемы (null — не было). */
  let hintMasksApplied: HintGridMasks | null = null;
  /** Итерация 30: пришпиленные метками поселения (для этапа rendering). */
  let pinnedSettlements: PinnedSettlement[] = [];
  const update = (next: GenerationVersion): void => {
    current = next;
    hooks.onUpdate(current);
  };
  const abortIfNeeded = (): void => {
    if (hooks.shouldAbort()) throw new PipelineCancelled();
  };
  /**
   * Блок references для provenance (итерации 26–27): только фактически
   * применённые паки (style и structure — в одном блоке). Читается в
   * замыкании — сужения TS нет.
   */
  const buildReferencesBlock = (): ProvenanceReference[] | undefined => {
    if (!usedStyleRefs && !usedStructureRefs) return undefined;
    const usedFilesByPack = new Map<string, string[]>();
    const packsById = new Map<string, ReferencePackManifest>();
    const addFile = (packId: string, name: string): void => {
      const list = usedFilesByPack.get(packId) ?? [];
      list.push(name);
      usedFilesByPack.set(packId, list);
    };
    if (usedStyleRefs) {
      for (const pack of usedStyleRefs.packs) packsById.set(pack.id, pack);
      for (const img of usedStyleRefs.images) addFile(img.packId, img.name);
    }
    if (usedStructureRefs) {
      for (const pack of usedStructureRefs.packs) packsById.set(pack.id, pack);
      for (const file of usedStructureRefs.files) addFile(file.packId, file.name);
    }
    return referencesToProvenance([...packsById.values()], usedFilesByPack);
  };
  const addArtifact = (name: string, kind: "json" | "png" | "binary" | "placeholder", body: string, note?: string): void => {
    const artifact = makeArtifact(current.id, name, kind, body, note);
    contents[artifact.id] = artifact.contents;
    update(withArtifact(current, artifact.meta));
  };

  /** Настоящий этап рельефа (итерации 19–20): DEM → артефакты. */
  const runTerrainStage = async (): Promise<void> => {
    // Итерация 19: маски схемы-наброска (priority="mask").
    let sketchMasks: ReturnType<typeof buildSketchMasks> | undefined;
    if (current.spec.sketch.enabled) {
      const sketchData = hooks.sketch?.dataUrl ? hooks.sketch : null;
      if (!sketchData || !hooks.decodeSketchImage) {
        update(
          warn(
            current,
            "Схема-набросок включена, но не нарисована (или декодер недоступен) — генерация без масок",
          ),
        );
      } else {
        const decoded = await hooks.decodeSketchImage(sketchData.dataUrl);
        const classification = classifyRgba(decoded.rgba, decoded.width, decoded.height);
        for (const w of sketchWarnings(classification.shares)) {
          update(warn(current, w));
        }
        const grid = demGridSize(current.spec);
        const resized = resizeMaskNearest(
          classification.classIndex,
          decoded.width,
          decoded.height,
          grid.width,
          grid.height,
        );
        sketchMasks = buildSketchMasks(resized, grid.width, grid.height, classification.shares.uncertain, classification.shares);
        sketchMasksApplied = sketchMasks;
        // Итерация 30: текстовые метки схемы — ориентиры генерации и
        // пришпиленные названия поселений. Привязка к сетке DEM.
        const labels = hooks.sketch?.labels ?? [];
        if (labels.length > 0) {
          const assignments = assignLabels(resized, grid.width, grid.height, labels);
          for (const a of assignments) {
            if (a.unknownHint) {
              update(
                warn(
                  current,
                  `Метка «${a.label.text}» помечена как ориентир, но её нет в словаре — обработана как название`,
                ),
              );
            }
          }
          const hintMasks = buildHintMasks(assignments, grid.width, grid.height);
          hintMasksApplied = hintMasks;
          pinnedSettlements = pinnedSettlementsFromLabels(assignments);
          addArtifact(
            "sketch_labels.json",
            "json",
            JSON.stringify(
              {
                algoVersion: SKETCH_LABELS_ALGO_VERSION,
                labels: assignments.map((a) => ({
                  text: a.label.text,
                  kind: a.kind,
                  hintKey: a.hintKey,
                  unknownHint: a.unknownHint,
                  x: a.px,
                  y: a.py,
                  cells: a.cells.length,
                })),
                appliedHints: hintMasks ? hintMasks.appliedHints : [],
              },
              null,
              2,
            ),
          );
        }
        // Диагностика классов — в разрешении источника схемы.
        const diagRgba = sketchClassesToRgba(classification.classIndex, decoded.width, decoded.height);
        if (hooks.encodePng) {
          addArtifact("sketch_classes.png", "png", hooks.encodePng(diagRgba, decoded.width, decoded.height));
        }
        addArtifact(
          "sketch_stats.json",
          "json",
          JSON.stringify(
            {
              source: { width: decoded.width, height: decoded.height },
              grid: { width: grid.width, height: grid.height },
              shares: classification.shares,
              warnings: sketchWarnings(classification.shares),
            },
            null,
            2,
          ),
        );
      }
    }
    // Итерация 27: структурные референсы (береговые линии Natural
    // Earth) калибруют мелкую детализацию DEM — характер линии берега,
    // не географию. Необязательный источник (ТЗ §12): без хука/файлов
    // — предупреждение, генерация идёт без калибровки.
    let coastProfile: CoastlineProfile | null = null;
    const structurePackIds = current.spec.references.structurePackIds;
    if (structurePackIds.length > 0) {
      if (!hooks.loadStructureReference) {
        update(warn(current, "Референсы: загрузчик структурных паков не подключён, structure-референсы пропущены"));
      } else {
        const loaded = await hooks.loadStructureReference(structurePackIds);
        for (const refWarning of loaded.warnings) {
          update(warn(current, `Референсы: ${refWarning}`));
        }
        const polylines: Polyline[] = [];
        const usedFiles: { name: string; packId: string }[] = [];
        for (const file of loaded.files) {
          if (!/\.shp$/i.test(file.name)) {
            update(warn(current, `Референсы: «${file.name}» не читается (поддерживается .shp)`));
            continue;
          }
          try {
            const parsed = parseShpPolylines(file.bytes);
            for (const parseWarning of parsed.warnings) {
              update(warn(current, `Референсы (${file.name}): ${parseWarning}`));
            }
            polylines.push(...parsed.polylines);
            usedFiles.push({ name: file.name, packId: file.packId });
          } catch (error) {
            update(
              warn(
                current,
                `Референсы: «${file.name}» — ${error instanceof Error ? error.message : "ошибка чтения"}`,
              ),
            );
          }
        }
        const profileResult = coastProfileFromPolylines(polylines);
        for (const profileWarning of profileResult.warnings) {
          update(warn(current, `Референсы: ${profileWarning}`));
        }
        coastProfile = profileResult.profile;
        if (coastProfile) {
          usedStructureRefs = { files: usedFiles, packs: loaded.packs };
        }
      }
    }
    const result = generateDem(current.spec, current.seed, sketchMasks, coastProfile, hintMasksApplied);
    terrainResult = result;
    terrainStats = result.stats;
    if (coastProfile) {
      addArtifact(
        "structure_stats.json",
        "json",
        JSON.stringify(
          {
            algoVersion: STRUCTURE_ALGO_VERSION,
            packIds: structurePackIds,
            profile: coastProfile,
          },
          null,
          2,
        ),
      );
    }
    const rgba = demToRgba(
      result.dem,
      result.waterMask,
      result.width,
      result.height,
      result.stats.seaLevelM,
      result.stats.maxElevationM,
    );
    if (hooks.encodePng) {
      addArtifact("dem_preview.png", "png", hooks.encodePng(rgba, result.width, result.height));
    } else {
      update(warn(current, "Кодировщик PNG не подключён: dem_preview.png — placeholder"));
      addArtifact("dem_preview.png", "png", PLACEHOLDER_PNG_DATAURL, STUB_NOTE);
    }
    addArtifact("terrain_stats.json", "json", JSON.stringify(result.stats, null, 2));
  };

  /** Настоящий этап гидрографии (итерация 21): реки из стока. */
  const runHydrologyStage = (): void => {
    if (!terrainResult || !terrainStats) {
      update(warn(current, "Гидрография пропущена: DEM этапа рельефа недоступен"));
      return;
    }
    const hydro = runHydrology(
      terrainResult,
      current.spec.water,
      terrainStats.seaLevelM,
      terrainStats.maxElevationM,
    );
    hydrologyResult = hydro;
    hydrologyStats = hydro.stats;
    // Диагностика нефизичных ситуаций — не скрываем (ТЗ §9, п.8).
    if (hydro.stats.cyclesDetected > 0) {
      update(warn(current, `Гидрография: обнаружены циклы стока (${hydro.stats.cyclesDetected}) — дефект алгоритма`));
    }
    if (hydro.stats.uphillFlowDetected > 0) {
      update(warn(current, `Гидрография: сток вверх по высоте (${hydro.stats.uphillFlowDetected} ячеек)`));
    }
    if (hydro.stats.endorheicEnds > 0) {
      update(
        warn(
          current,
          `Гидрография: бессточных окончаний рек: ${hydro.stats.endorheicEnds} (допустимы как явные окончания стока)`,
        ),
      );
    }
    const baseRgba = demToRgba(
      hydro.dem,
      terrainResult.waterMask,
      terrainResult.width,
      terrainResult.height,
      terrainStats.seaLevelM,
      terrainStats.maxElevationM,
    );
    const overlay = riversOverlayRgba(baseRgba, hydro.riverMask, terrainResult.width, terrainResult.height);
    if (hooks.encodePng) {
      addArtifact("rivers_preview.png", "png", hooks.encodePng(overlay, terrainResult.width, terrainResult.height));
    } else {
      update(warn(current, "Кодировщик PNG не подключён: rivers_preview.png — placeholder"));
      addArtifact("rivers_preview.png", "png", PLACEHOLDER_PNG_DATAURL, STUB_NOTE);
    }
    addArtifact("hydrology_stats.json", "json", JSON.stringify(hydro.stats, null, 2));
    addArtifact("rivers.geojson", "json", riversToGeoJson(hydro.polylines, terrainResult.cellSizeKm));
    // Итерация 24: dem.tif — ФИНАЛЬНАЯ float32 DEM после гидрокоррекции
    // (ТЗ: «dem.tif — финальная float32 DEM»). Локальная метрическая
    // сетка, не WGS84 — задокументировано в geotiff.ts.
    const tiff = writeGeotiffFloat32(hydro.dem, terrainResult.width, terrainResult.height, terrainResult.cellSizeKm);
    addArtifact("dem.tif", "binary", bytesToBase64(tiff), "финальная float32 DEM после гидрокоррекции; локальная метрическая сетка, не WGS84");
  };

  /** Настоящий этап рендера (итерация 22): слои ТЗ §11 → base и слои. */
  const runRenderingStage = (): void => {
    if (!terrainResult || !terrainStats) {
      update(warn(current, "Рендер пропущен: DEM этапа рельефа недоступен"));
      return;
    }
    // Итерация 25: поселения размещаются до рендера (часть этапа rendering).
    // Итерация 30: пришпиленные метками поселения — первыми, с именами.
    const settlements = placeSettlements(current.spec, terrainResult, hydrologyResult, current.seed, pinnedSettlements);
    // Итерация 28: названия — только при namesEnabled (ТЗ: чекбокс
    // спеки); без него поведение итераций 25–27 побайтово сохранено.
    // Итерация 30: пришпиленные имена НЕ перезаписываются — генератор
    // называет только безымянные точки.
    if (current.spec.settlements.namesEnabled && settlements.points.length > 0) {
      const autoNamed = nameSettlements(
        settlements.points.filter((p) => p.name == null),
        current.seed,
      );
      let autoIdx = 0;
      let named = 0;
      settlements.points = settlements.points.map((p) => {
        if (p.name != null) return p;
        const q = autoNamed[autoIdx];
        autoIdx += 1;
        named += 1;
        return q;
      });
      settlements.stats.namesAssigned = named;
    }
    settlementsResult = settlements;
    if (settlements.stats.placed < settlements.stats.requested) {
      update(
        warn(
          current,
          `Поселения: размещено ${settlements.stats.placed} из ${settlements.stats.requested} (ограничения размещения: уклон, минимальное расстояние)`,
        ),
      );
    }
    if (settlements.stats.pinnedRelocated > 0) {
      update(
        warn(
          current,
          `Поселения: ${settlements.stats.pinnedRelocated} пришпиленных меток попали в воду и перенесены на ближайшую сушу`,
        ),
      );
    }
    if (settlements.stats.pinnedSkipped > 0) {
      update(
        warn(
          current,
          `Поселения: ${settlements.stats.pinnedSkipped} пришпиленных меток пропущены — суши рядом не нашлось`,
        ),
      );
    }
    if (settlements.stats.pinnedPlaced > settlements.stats.requested) {
      update(
        warn(
          current,
          `Поселения: пришпиленных меток больше лимита (${settlements.stats.pinnedPlaced} > ${settlements.stats.requested}) — размещены все`,
        ),
      );
    }
    const rendered = renderBaseMap(current.spec, terrainResult, hydrologyResult, sketchMasksApplied, settlements.points, undefined, hintMasksApplied);
    renderResult = rendered;
    renderStats = rendered.stats;
    const w = terrainResult.width;
    const h = terrainResult.height;
    if (!hooks.encodePng) {
      update(warn(current, "Кодировщик PNG не подключён: слои рендера — placeholder"));
      for (const name of ["base_map.png", "hillshade.png", "hypsometry.png", "forest.png", "water.png"]) {
        addArtifact(name, "png", PLACEHOLDER_PNG_DATAURL, STUB_NOTE);
      }
    } else {
      addArtifact("base_map.png", "png", hooks.encodePng(rendered.baseRgba, w, h));
      // Фикс F17: отладочные слои — только для диагностики, кодируем
      // уменьшенными (≤1024 по большей стороне), экономия памяти версии.
      const dbg = (rgba: Uint8ClampedArray): { dataUrl: string; note?: string } => {
        const d = downscaleRgba(rgba, w, h, DEBUG_LAYER_MAX_SIDE);
        const note = d.width === w ? undefined : `половинный размер: ${d.width}×${d.height} (исходно ${w}×${h})`;
        return { dataUrl: hooks.encodePng!(d.rgba, d.width, d.height), note };
      };
      const hill = dbg(rendered.hillshadeRgba);
      addArtifact("hillshade.png", "png", hill.dataUrl, hill.note);
      const hyps = dbg(rendered.hypsometryLayer);
      addArtifact("hypsometry.png", "png", hyps.dataUrl, hyps.note);
      const forest = dbg(rendered.forestLayer);
      addArtifact("forest.png", "png", forest.dataUrl, forest.note);
      const water = dbg(rendered.waterLayer);
      addArtifact("water.png", "png", water.dataUrl, water.note);
    }
    addArtifact("contours.geojson", "json", rendered.contoursGeoJson);
    addArtifact("render_stats.json", "json", JSON.stringify(rendered.stats, null, 2));
    // Итерация 25: поселения — geojson всегда (при 0 точек — пустой).
    addArtifact("settlements.geojson", "json", settlementsToGeoJson(settlements.points, terrainResult.cellSizeKm));
    addArtifact("settlements_stats.json", "json", JSON.stringify(settlements.stats, null, 2));
  };

  /**
   * Настоящий AI-этап (итерация 23): промпт из спеки, провайдер,
   * текстура. Отказ AI не уничтожает базовую карту (ТЗ §14) —
   * предупреждение, final останется base.
   */
  const runAiStage = async (): Promise<void> => {
    aiStageStats = {
      enabled: true,
      provider: current.spec.ai.provider,
      applied: false,
      strength: current.spec.ai.strength,
    };
    if (!renderResult || !terrainResult || !terrainStats) {
      update(warn(current, "AI-стилизация пропущена: нет базовой карты этапа рендера"));
      return;
    }
    const prompt = buildPrompt(current.spec, terrainStats, hydrologyStats);
    addArtifact("prompt.txt", "json", prompt);
    const provider: AIProvider | undefined =
      current.spec.ai.provider === "mock" ? new MockProvider() : hooks.aiProvider;
    if (!provider) {
      update(
        warn(
          current,
          current.spec.ai.provider === "external"
            ? "AI не применён: внешний провайдер не выбран (ТЗ §14 — реализуется только под конкретный сервис)"
            : "AI не применён: локальный провайдер не подключён (сервер модели не настроен)",
        ),
      );
      return;
    }
    const caps = provider.capabilities();
    const w = terrainResult.width;
    const h = terrainResult.height;
    const request: AIRequest = {
      prompt,
      seed: current.seed,
      width: w,
      height: h,
      strength: current.spec.ai.strength,
      image: { rgba: renderResult.baseRgba, width: w, height: h },
    };
    if (caps.negativePrompt) {
      request.negativePrompt = buildNegativePrompt();
    } else {
      update(warn(current, "AI: negative prompt не поддерживается провайдером — не передан"));
    }
    if (current.spec.ai.useControlImages) {
      if (caps.controlImages) {
        request.controlImages = [
          { name: "hillshade", rgba: renderResult.hillshadeRgba, width: w, height: h },
          { name: "water", rgba: renderResult.waterLayer, width: w, height: h },
        ];
      } else {
        update(warn(current, "AI: управляющие изображения не переданы — провайдер их не поддерживает"));
      }
    }
    // Стилевые референсы (итерация 26, ТЗ §12): загрузка только через
    // инъецированный хук; без хука/паков/поддержки — предупреждения,
    // генерация продолжается (необязательный источник, ТЗ §12).
    const stylePackIds = current.spec.references.stylePackIds;
    if (stylePackIds.length > 0) {
      if (!hooks.loadStyleReference) {
        update(warn(current, "Референсы: загрузчик не подключён, style-референсы пропущены"));
      } else {
        const loaded = await hooks.loadStyleReference(stylePackIds);
        for (const refWarning of loaded.warnings) {
          update(warn(current, `Референсы: ${refWarning}`));
        }
        if (loaded.images.length > 0) {
          if (caps.styleReference) {
            request.styleReferenceImages = loaded.images;
            usedStyleRefs = {
              images: loaded.images.map((img) => ({ name: img.name, packId: img.packId })),
              packs: loaded.packs,
            };
          } else {
            update(warn(current, "AI: провайдер не поддерживает стилевой референс, изображения не переданы"));
          }
        }
      }
    }
    try {
      provider.validate(request);
      const result = await provider.generate(request);
      aiResult = result;
      aiStageStats = { ...aiStageStats, applied: true };
      if (hooks.encodePng) {
        addArtifact("ai_texture.png", "png", hooks.encodePng(result.rgba, result.width, result.height));
      }
      addArtifact(
        "ai_result.json",
        "json",
        JSON.stringify(
          { provider: result.metadata.provider ?? current.spec.ai.provider, metadata: result.metadata, warnings: result.warnings },
          null,
          2,
        ),
      );
      for (const w2 of result.warnings) {
        update(warn(current, `AI: ${w2}`));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "неизвестная ошибка провайдера";
      update(warn(current, `AI не применён: ${message}`));
      aiResult = null;
      aiStageStats = { ...aiStageStats, applied: false };
    }
  };

  /**
   * Настоящий композитинг (итерация 23, ТЗ §15): AI-текстура в
   * разрешённых масках с ограниченной силой; вода/берег — побайтово из
   * базы; детерминированные слои наносятся повторно поверх текстуры.
   */
  const runCompositingStage = (): void => {
    if (!renderResult || !terrainResult) {
      update(warn(current, "Компоновка пропущена: нет базовой карты этапа рендера"));
      return;
    }
    const w = terrainResult.width;
    const h = terrainResult.height;
    if (aiResult) {
      try {
        const composite = compositeAiTexture(
          renderResult.baseRgba,
          aiResult.rgba,
          terrainResult.waterMask,
          w,
          h,
          current.spec.ai.strength,
        );
        // Повторно поверх AI-текстуры: горизонтали, подписи, реки, рамка.
        let hasForest = current.spec.style.showForest;
        if (hasForest) {
          hasForest = false;
          for (let i = 3; i < renderResult.forestLayer.length; i += 4) {
            if (renderResult.forestLayer[i] > 0) {
              hasForest = true;
              break;
            }
          }
        }
        const overlays = drawDeterministicOverlays(composite.rgba, {
          width: w,
          height: h,
          cellSizeKm: terrainResult.cellSizeKm,
          contours: renderResult.contours,
          riverMask: hydrologyResult ? hydrologyResult.riverMask : null,
          contourIntervalM: renderResult.stats.contourIntervalM,
          indexContourEvery: current.spec.style.indexContourEvery,
          showScaleBar: current.spec.style.showScaleBar,
          showNorthArrow: current.spec.style.showNorthArrow,
          showLegend: current.spec.style.showLegend,
          hasForest,
          settlements: settlementsResult ? settlementsResult.points : null,
          style: MODERN_TOPOGRAPHIC_STYLE,
        });
        if (hooks.encodePng) {
          addArtifact("final_map.png", "png", hooks.encodePng(composite.rgba, w, h));
        }
        addArtifact(
          "composite_stats.json",
          "json",
          JSON.stringify({ ...composite.stats, labelsTotal: overlays.labelsTotal }, null, 2),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : "неизвестная ошибка композитинга";
        update(warn(current, `AI не применён: композитинг не выполнен (${message})`));
        aiStageStats = aiStageStats ? { ...aiStageStats, applied: false } : null;
        if (hooks.encodePng) {
          addArtifact("final_map.png", "png", hooks.encodePng(renderResult.baseRgba, w, h), "AI не применён: final = base");
        } else {
          addArtifact("final_map.png", "png", PLACEHOLDER_PNG_DATAURL, STUB_NOTE);
        }
        addArtifact("composite_stats.json", "json", JSON.stringify({ applied: false }, null, 2));
      }
      return;
    }
    // AI выключен или не применён: финальная карта = базовая (честно).
    if (hooks.encodePng) {
      addArtifact(
        "final_map.png",
        "png",
        hooks.encodePng(renderResult.baseRgba, w, h),
        current.spec.ai.enabled ? "AI не применён: final = base" : "AI выключен: final = base",
      );
    } else {
      addArtifact("final_map.png", "png", PLACEHOLDER_PNG_DATAURL, STUB_NOTE);
    }
    addArtifact("composite_stats.json", "json", JSON.stringify({ applied: false }, null, 2));
  };

  try {
    // validating: строгая проверка спеки до любой работы.
    update(advance(current, "validating", 5, "Проверка параметров"));
    await hooks.sleep(0);
    abortIfNeeded();
    validateMapSpec(current.spec);

    // Фикс F8: честная оценка памяти ДО выделения гигантских массивов —
    // вместо падения вкладки с «Out of memory».
    const memoryMb = estimatePipelineMemoryMb(current.spec);
    if (memoryMb > PIPELINE_MEMORY_BUDGET_MB) {
      const { width, height } = demGridSize(current.spec);
      throw new Error(
        `Недостаточно памяти для генерации: сетка ${width}×${height} потребует ~${Math.round(memoryMb)} МБ, ` +
          `бюджет — ${PIPELINE_MEMORY_BUDGET_MB} МБ. Уменьшите «Внутренняя сетка» (internalGridMax) в форме генерации.`,
      );
    }

    for (let i = 0; i < STAGES.length; i += 1) {
      const def = STAGES[i];
      // AI-этап при выключенном AI пропускается без шума.
      if (def.stage === "ai_stylization" && !current.spec.ai.enabled) continue;
      abortIfNeeded();
      const percent = 10 + Math.round(((i + 1) / STAGES.length) * 80);
      update(advance(current, def.stage, percent, def.label));
      await hooks.sleep(0);
      abortIfNeeded();
      if (def.stage === "terrain") {
        await runTerrainStage();
        continue;
      }
      if (def.stage === "hydrology") {
        runHydrologyStage();
        continue;
      }
      if (def.stage === "rendering") {
        runRenderingStage();
        continue;
      }
      if (def.stage === "ai_stylization") {
        await runAiStage();
        continue;
      }
      if (def.stage === "compositing") {
        runCompositingStage();
        continue;
      }
      for (const a of def.artifacts) {
        if (a.name === "request.json") {
          addArtifact(a.name, a.kind, buildRequestJson(current.spec, current.seed));
        } else if (a.name === "stats.json") {
          // Приведение: переменная присваивается в замыкании этапа,
          // поэтому прямое чтение TS сузил бы до never.
          const sStats = (settlementsResult as { points: SettlementPoint[]; stats: SettlementStats } | null)?.stats ?? null;
          addArtifact(a.name, a.kind, buildStatsJson(current, terrainStats, hydrologyStats, renderStats, aiStageStats, sStats));
        } else if (a.name === "provenance.json") {
          addArtifact(a.name, a.kind, buildProvenanceJson(current, buildReferencesBlock()));
        } else {
          addArtifact(a.name, a.kind, PLACEHOLDER_PNG_DATAURL, STUB_NOTE);
        }
      }
    }

    // provenance собирается после всех предупреждений — обновляем.
    const provIdx = current.artifacts.findIndex((a) => a.name === "provenance.json");
    if (provIdx >= 0) {
      const body = buildProvenanceJson(current, buildReferencesBlock());
      const meta = { ...current.artifacts[provIdx], size: body.length };
      contents[meta.id] = body;
      const artifacts = current.artifacts.map((a, i) => (i === provIdx ? meta : a));
      current = { ...current, artifacts };
    }

    update(finishJob(current, hooks.now()));
    return { version: current, contents };
  } catch (error) {
    if (error instanceof PipelineCancelled) {
      update(cancelJob(current, hooks.now()));
      return { version: current, contents };
    }
    const message = error instanceof Error ? error.message : "Неизвестная ошибка пайплайна";
    update(failJob(current, message, hooks.now()));
    return { version: current, contents };
  }
}
