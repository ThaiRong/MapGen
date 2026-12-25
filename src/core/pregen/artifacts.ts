/**
 * Прегенерация (итерация 18): каталог артефактов версий генераций.
 *
 * Имена — из фиксированного набора пайплайна; даже если имя пришло
 * извне, оно валидируется строгим шаблоном: path traversal («..»,
 * разделители, абсолютные пути) отклоняется. Содержимое в итерации 18
 * хранится в проекте (PregenState.contents) — заглушки маленькие;
 * файловое хранилище появится с численными этапами (DEM/PNG).
 *
 * provenance.json / request.json собираются без секретов, локальных
 * путей пользователя и URL источников: таких полей в модели нет
 * по построению, а сборщик проходит белый список полей.
 */

import type { ArtifactMeta, GenerationVersion, MapSpec } from "./types";
import type { DemStats } from "./terrain";
import type { HydrologyStats } from "./hydrology";
import type { RenderResult } from "./renderer";
import type { ProvenanceReference } from "./sources";

/** Строгий шаблон имени артефакта: только безопасные символы. */
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

export class ArtifactNameError extends Error {
  constructor(name: string) {
    super(`Недопустимое имя артефакта: ${name}`);
    this.name = "ArtifactNameError";
  }
}

/** Валидация имени артефакта (path traversal отклоняется). */
export function assertSafeArtifactName(name: string): string {
  if (!SAFE_NAME.test(name) || name.includes("..")) throw new ArtifactNameError(name);
  return name;
}

/** Метаданные артефакта из имени и содержимого. */
export function makeArtifact(
  versionId: string,
  name: string,
  kind: ArtifactMeta["kind"],
  contents: string,
  note?: string,
): { meta: ArtifactMeta; id: string; contents: string } {
  assertSafeArtifactName(name);
  const id = `${versionId}/${name}`;
  return {
    id,
    contents,
    meta: {
      id,
      name,
      kind,
      size: contents.length,
      ...(note ? { note } : null),
    },
  };
}

/** 1×1 прозрачный PNG — placeholder для будущих растров. */
export const PLACEHOLDER_PNG_DATAURL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

export const STUB_NOTE = "заглушка: этап не реализован (итерация 18)";

/** Версии приложения и этапов — для воспроизводимости (ТЗ §18). */
export const PREGEN_VERSION = { app: "mapgen", pregenPipeline: "25.1" } as const;

/**
 * request.json: спека запуска. Белый список — сама MapSpec: в ней нет
 * секретов/путей/URL по построению (валидатор такие поля не принимает).
 */
export function buildRequestJson(spec: MapSpec, seed: string): string {
  return JSON.stringify({ seed, spec }, null, 2);
}

/**
 * provenance.json: происхождение результата — версии алгоритмов,
 * параметры без секретов, предупреждения. Времени запуска здесь нет
 * нарочно: файл должен быть воспроизводим по seed (время — в метаданных
 * версии GenerationVersion.startedAt).
 */
export function buildProvenanceJson(version: GenerationVersion, references?: ProvenanceReference[]): string {
  return JSON.stringify(
    {
      generator: PREGEN_VERSION,
      seed: version.seed,
      status: version.progress.status,
      warnings: version.warnings,
      artifacts: version.artifacts.map((a) => ({ name: a.name, kind: a.kind, size: a.size, note: a.note ?? null })),
      sources: [],
      references: references && references.length > 0 ? references : [],
      licenseNote:
        references && references.length > 0
          ? "использованы референс-паки пользователя — лицензии и attribution см. в блоке references"
          : "внешние источники не использовались (offline, итерация 18)",
    },
    null,
    2,
  );
}

/**
 * stats.json: структурная статистика версии. Детерминирована от спеки
 * и зерна — без времени и случайности. Итерация 20 добавляет блок
 * terrain (максимум суши, доля воды), итерация 21 — hydrology
 * (реки, сток, диагностика циклов), итерация 22 — render, итерация
 * 23 — ai (включён/провайдер/применён/сила; null если AI выключен).
 */
export function buildStatsJson(
  version: GenerationVersion,
  terrain?: DemStats | null,
  hydrology?: HydrologyStats | null,
  render?: RenderResult["stats"] | null,
  ai?: { enabled: boolean; provider: string; applied: boolean; strength: number } | null,
  settlements?: { requested: number; placed: number; avgDistToWaterKm: number; avgDistToRiverKm: number; namesAssigned: number | null } | null,
): string {
  return JSON.stringify(
    {
      generator: PREGEN_VERSION,
      seed: version.seed,
      stages: { terrain: "20.1", hydrology: "21.1", rendering: "22.1", ai_stylization: "23.1", compositing: "23.1", settlements: "25.1" },
      terrain: terrain
        ? {
            landMax: terrain.landMax,
            maxElevationM: terrain.maxElevationM,
            elevationError: terrain.elevationError,
            waterShare: terrain.waterShare,
            seaLevelM: terrain.seaLevelM,
            biomesAppliedGlobally: terrain.biomesAppliedGlobally,
            sketch: terrain.sketch,
          }
        : null,
      hydrology: hydrology
        ? {
            riversTotal: hydrology.riversTotal,
            totalLengthKm: Math.round(hydrology.totalLengthKm * 100) / 100,
            thresholdKm2: Math.round(hydrology.thresholdKm2 * 1000) / 1000,
            sinksTotal: hydrology.sinksTotal,
            cyclesDetected: hydrology.cyclesDetected,
            uphillFlowDetected: hydrology.uphillFlowDetected,
            carved: hydrology.carved,
          }
        : null,
      render: render
        ? {
            contourIntervalM: render.contourIntervalM,
            autoInterval: render.autoInterval,
            levelsTotal: render.levelsTotal,
            segmentsTotal: render.segmentsTotal,
            labelsTotal: render.labelsTotal,
            scaleBarKm: render.scaleBarKm,
            layers: render.layers,
          }
        : null,
      ai: ai
        ? {
            enabled: ai.enabled,
            provider: ai.provider,
            applied: ai.applied,
            strength: ai.strength,
          }
        : null,
      settlements: settlements && settlements.requested > 0
        ? {
            requested: settlements.requested,
            placed: settlements.placed,
            avgDistToWaterKm: settlements.avgDistToWaterKm,
            avgDistToRiverKm: settlements.avgDistToRiverKm,
            namesAssigned: settlements.namesAssigned,
          }
        : null,
      artifactsTotal: version.artifacts.length,
      warningsTotal: version.warnings.length,
    },
    null,
    2,
  );
}
