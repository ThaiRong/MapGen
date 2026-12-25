/**
 * Прегенерация (итерация 18): дефолты MapSpec, строгая валидация для
 * запуска и толерантная для загрузки проекта.
 *
 * Политика неизвестных полей: при загрузке проекта они молча
 * отбрасываются (протоколируется комментарием здесь — UI проекта
 * не показывает), при строгой валидации запуска допускаются только
 * известные поля схемы ниже. Это сохраняет совместимость вперёд:
 * старый файл, открытый новой версией, не роняет загрузку.
 */

import { PREGEN_LIMITS, SpecValidationError } from "./types";
import type { BiomeEntry, MapSpec, ReferencesSettings } from "./types";

/** Дефолты позволяют запустить генерацию без чтения документации. */
export function defaultMapSpec(): MapSpec {
  return {
    name: "Новая карта",
    seed: "",
    territory: { widthKm: 120, heightKm: 80 },
    output: {
      widthPx: 4096,
      heightPx: 2731,
      internalGridMax: 2048,
      aspectMode: "error",
    },
    elevation: { maxElevationM: 2800, seaLevelM: 0 },
    relief: {
      strength: 0.75,
      roughness: 0.55,
      mountainScaleKm: 18,
      plainAmplitudeM: 90,
      mountainsHillsRatio: 0.5,
    },
    water: {
      landWaterRatio: 0.3,
      lakeShare: 0.3,
      riverDensity: 0.45,
      carveChannels: true,
      allowAllWater: false,
    },
    cover: { forestShare: 0.35, dryShare: 0.1 },
    biomes: [],
    settlements: {
      count: 12,
      minSize: 1,
      maxSize: 6,
      placement: { nearWater: true, nearRivers: true, minDistanceKm: 5 },
      namesEnabled: false,
    },
    sketch: { enabled: false, source: null, priority: "mask" },
    style: {
      preset: "modern_topographic",
      contourIntervalM: 100,
      indexContourEvery: 5,
      showHillshade: true,
      showHypsometry: true,
      showForest: true,
      showLegend: true,
      showScaleBar: true,
      showNorthArrow: true,
    },
    ai: { enabled: false, provider: "mock", strength: 0.25, useControlImages: true },
    references: { stylePackIds: [], structurePackIds: [] },
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function fail(field: string, message: string): never {
  throw new SpecValidationError(field, message);
}

function num(v: unknown, field: string, opts: { min?: number; max?: number; int?: boolean } = {}): number {
  if (typeof v !== "number" || !Number.isFinite(v)) fail(field, `${field}: ожидается число`);
  if (opts.int && !Number.isInteger(v)) fail(field, `${field}: ожидается целое число`);
  if (opts.min !== undefined && v < opts.min) fail(field, `${field}: значение меньше допустимого (${opts.min})`);
  if (opts.max !== undefined && v > opts.max) fail(field, `${field}: значение больше допустимого (${opts.max})`);
  return v;
}

function frac(v: unknown, field: string): number {
  return num(v, field, { min: 0, max: 1 });
}

function bool(v: unknown, field: string): boolean {
  if (typeof v !== "boolean") fail(field, `${field}: ожидается да/нет`);
  return v;
}

function str(v: unknown, field: string): string {
  if (typeof v !== "string") fail(field, `${field}: ожидается строка`);
  return v;
}

/** Проверка соотношения сторон территории и выходного изображения. */
export function aspectMismatch(spec: MapSpec): boolean {
  const territoryRatio = spec.territory.widthKm / spec.territory.heightKm;
  const outputRatio = spec.output.widthPx / spec.output.heightPx;
  return Math.abs(outputRatio / territoryRatio - 1) > PREGEN_LIMITS.aspectTolerance;
}

const PACK_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

function validatePackIdList(raw: unknown, field: string, max: number, labelRu: string): string[] {
  if (!Array.isArray(raw)) fail(field, `${field}: ожидается список id паков`);
  if (raw.length > max) fail(field, `Не больше ${max} ${labelRu} референс-паков`);
  return raw.map((v, i) => {
    const s = str(v, `${field}[${i}]`);
    if (!PACK_ID_RE.test(s)) fail(`${field}[${i}]`, "id пака: только латиница в нижнем регистре, цифры и дефис");
    return s;
  });
}

/**
 * Референсы (итерации 26–27): блок необязателен — старые проекты без
 * него (и без structurePackIds итерации 27) получают дефолт.
 * Неизвестные id — НЕ ошибка: реестр паков живёт на машине
 * пользователя, отсутствие пака чинится предупреждением на этапе
 * применения, а не отказом запуска.
 */
function validateReferences(raw: unknown): ReferencesSettings {
  if (!isRecord(raw)) return { stylePackIds: [], structurePackIds: [] };
  const stylePackIds =
    raw.stylePackIds === undefined ? [] : validatePackIdList(raw.stylePackIds, "references.stylePackIds", 8, "стилевых");
  const structurePackIds =
    raw.structurePackIds === undefined
      ? []
      : validatePackIdList(raw.structurePackIds, "references.structurePackIds", 4, "структурных");
  return { stylePackIds, structurePackIds };
}

function validateBiome(raw: unknown, index: number): BiomeEntry {
  const where = `biomes[${index}]`;
  if (!isRecord(raw)) fail(where, `${where}: запись биома повреждена`);
  const params = isRecord(raw.params) ? raw.params : {};
  return {
    id: str(raw.id, `${where}.id`),
    name: str(raw.name, `${where}.name`),
    weight: frac(raw.weight, `${where}.weight`),
    params: {
      forestShare: frac(params.forestShare, `${where}.params.forestShare`),
      dryShare: frac(params.dryShare, `${where}.params.dryShare`),
      reliefStrength: frac(params.reliefStrength, `${where}.params.reliefStrength`),
      moisture: frac(params.moisture, `${where}.params.moisture`),
    },
  };
}

/**
 * Строгая валидация MapSpec перед запуском генерации.
 * Ошибки — SpecValidationError с полем и сообщением на русском.
 */
export function validateMapSpec(raw: unknown): MapSpec {
  if (!isRecord(raw)) fail("spec", "Спецификация прегенерации повреждена");
  const territory = isRecord(raw.territory) ? raw.territory : fail("territory", "Нет размера территории");
  const output = isRecord(raw.output) ? raw.output : fail("output", "Нет параметров изображения");
  const elevation = isRecord(raw.elevation) ? raw.elevation : fail("elevation", "Нет параметров высот");
  const relief = isRecord(raw.relief) ? raw.relief : fail("relief", "Нет параметров рельефа");
  const water = isRecord(raw.water) ? raw.water : fail("water", "Нет параметров воды");
  const cover = isRecord(raw.cover) ? raw.cover : fail("cover", "Нет параметров покрова");
  const settlements = isRecord(raw.settlements) ? raw.settlements : fail("settlements", "Нет параметров населённых пунктов");
  const placement = isRecord(settlements.placement) ? settlements.placement : fail("settlements.placement", "Нет правил размещения");
  const sketch = isRecord(raw.sketch) ? raw.sketch : fail("sketch", "Нет параметров схемы");
  const style = isRecord(raw.style) ? raw.style : fail("style", "Нет параметров оформления");
  const ai = isRecord(raw.ai) ? raw.ai : fail("ai", "Нет параметров AI");

  const spec: MapSpec = {
    name: str(raw.name, "name") || "Новая карта",
    seed: str(raw.seed, "seed"),
    territory: {
      widthKm: num(territory.widthKm, "territory.widthKm", { min: 0.1, max: PREGEN_LIMITS.maxTerritoryKm }),
      heightKm: num(territory.heightKm, "territory.heightKm", { min: 0.1, max: PREGEN_LIMITS.maxTerritoryKm }),
    },
    output: {
      widthPx: num(output.widthPx, "output.widthPx", { min: 16, max: PREGEN_LIMITS.maxOutputPx, int: true }),
      heightPx: num(output.heightPx, "output.heightPx", { min: 16, max: PREGEN_LIMITS.maxOutputPx, int: true }),
      internalGridMax: num(output.internalGridMax, "output.internalGridMax", { min: 16, max: PREGEN_LIMITS.maxInternalGrid, int: true }),
      aspectMode: output.aspectMode === "fit" ? "fit" : "error",
    },
    elevation: {
      maxElevationM: num(elevation.maxElevationM, "elevation.maxElevationM", { min: 1, max: PREGEN_LIMITS.maxElevationM }),
      seaLevelM: num(elevation.seaLevelM, "elevation.seaLevelM", { min: -PREGEN_LIMITS.maxElevationM, max: PREGEN_LIMITS.maxElevationM }),
    },
    relief: {
      strength: frac(relief.strength, "relief.strength"),
      roughness: frac(relief.roughness, "relief.roughness"),
      mountainScaleKm: num(relief.mountainScaleKm, "relief.mountainScaleKm", { min: 0.1 }),
      plainAmplitudeM: num(relief.plainAmplitudeM, "relief.plainAmplitudeM", { min: 0 }),
      mountainsHillsRatio: frac(relief.mountainsHillsRatio, "relief.mountainsHillsRatio"),
    },
    water: {
      landWaterRatio: frac(water.landWaterRatio, "water.landWaterRatio"),
      lakeShare: frac(water.lakeShare, "water.lakeShare"),
      riverDensity: frac(water.riverDensity, "water.riverDensity"),
      carveChannels: bool(water.carveChannels, "water.carveChannels"),
      allowAllWater: bool(water.allowAllWater, "water.allowAllWater"),
    },
    cover: {
      forestShare: frac(cover.forestShare, "cover.forestShare"),
      dryShare: frac(cover.dryShare, "cover.dryShare"),
    },
    biomes: Array.isArray(raw.biomes) ? raw.biomes.map(validateBiome) : [],
    settlements: {
      count: num(settlements.count, "settlements.count", { min: 0, max: PREGEN_LIMITS.maxSettlements, int: true }),
      minSize: num(settlements.minSize, "settlements.minSize", { min: 1, max: 10, int: true }),
      maxSize: num(settlements.maxSize, "settlements.maxSize", { min: 1, max: 10, int: true }),
      placement: {
        nearWater: bool(placement.nearWater, "settlements.placement.nearWater"),
        nearRivers: bool(placement.nearRivers, "settlements.placement.nearRivers"),
        minDistanceKm: num(placement.minDistanceKm, "settlements.placement.minDistanceKm", { min: 0 }),
      },
      namesEnabled: bool(settlements.namesEnabled, "settlements.namesEnabled"),
    },
    sketch: {
      enabled: bool(sketch.enabled, "sketch.enabled"),
      source: sketch.source === "drawn" || sketch.source === "imported" ? sketch.source : null,
      priority: "mask",
    },
    style: {
      preset: "modern_topographic",
      contourIntervalM:
        style.contourIntervalM === "auto"
          ? "auto"
          : num(style.contourIntervalM, "style.contourIntervalM", { min: 1 }),
      indexContourEvery: num(style.indexContourEvery, "style.indexContourEvery", { min: 1, max: 100, int: true }),
      showHillshade: bool(style.showHillshade, "style.showHillshade"),
      showHypsometry: bool(style.showHypsometry, "style.showHypsometry"),
      showForest: bool(style.showForest, "style.showForest"),
      showLegend: bool(style.showLegend, "style.showLegend"),
      showScaleBar: bool(style.showScaleBar, "style.showScaleBar"),
      showNorthArrow: bool(style.showNorthArrow, "style.showNorthArrow"),
    },
    ai: {
      enabled: bool(ai.enabled, "ai.enabled"),
      provider: ai.provider === "local" || ai.provider === "external" ? ai.provider : "mock",
      strength: frac(ai.strength, "ai.strength"),
      useControlImages: bool(ai.useControlImages, "ai.useControlImages"),
    },
    references: validateReferences(raw.references),
  };

  // Сквозные правила (после сборки спеки).
  if (spec.output.widthPx * spec.output.heightPx > PREGEN_LIMITS.maxOutputPixelsTotal) {
    fail("output", `Разрешение изображения превышает лимит ${PREGEN_LIMITS.maxOutputPx}×${PREGEN_LIMITS.maxOutputPx} px`);
  }
  if (spec.elevation.maxElevationM <= spec.elevation.seaLevelM) {
    fail("elevation.maxElevationM", "Максимальная высота должна быть выше уровня моря");
  }
  if (spec.settlements.minSize > spec.settlements.maxSize) {
    fail("settlements.minSize", "Минимальный размер поселения больше максимального");
  }
  if (spec.water.landWaterRatio >= 1 && !spec.water.allowAllWater) {
    fail("water.landWaterRatio", "Карта полностью из воды: включите «разрешить полностью водную карту» или снизьте долю воды");
  }
  if (spec.output.aspectMode === "error" && aspectMismatch(spec)) {
    fail(
      "output.aspectMode",
      `Соотношение сторон территории (${spec.territory.widthKm}×${spec.territory.heightKm} км) и изображения ` +
        `(${spec.output.widthPx}×${spec.output.heightPx} px) различается: согласуйте размеры или выберите режим «вписать»`,
    );
  }
  return spec;
}

/**
 * Толерантная валидация для загрузки проекта: битая/отсутствующая
 * спека — undefined (форма откроется с дефолтами), неизвестные поля
 * отбрасываются. Неизвестные поля молча игнорируются строгим
 * построением выше — это задокументированная политика совместимости.
 */
export function tryValidateMapSpec(raw: unknown): MapSpec | undefined {
  if (!isRecord(raw)) return undefined;
  try {
    return validateMapSpec(raw);
  } catch {
    return undefined;
  }
}
