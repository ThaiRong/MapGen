/**
 * Прегенерация (итерация 18): оркестратор пайплайна и mock-этапы.
 *
 * Каждый численный этап (terrain/hydrology/rendering/compositing) в
 * этой итерации — ЧЕСТНАЯ заглушка: создаёт placeholder-артефакты с
 * правильными именами и предупреждением «этап не реализован», не
 * имитирует численный результат. AI-этап при ai.enabled=false
 * пропускается; при провайдере mock — с предупреждением.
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
import type { GenerationVersion, PipelineStage } from "./types";

export interface PipelineHooks {
  /** Уведомление о каждом обновлении задания (прогресс/артефакты). */
  onUpdate: (job: GenerationVersion) => void;
  /** true — пользователь отменил задание; остановиться на границе этапа. */
  shouldAbort: () => boolean;
  /** Уступка потока между этапами (инъектируется: тесты — 0 мс). */
  sleep: (ms: number) => Promise<void>;
  /** Время завершения (инъектируется: в тестах — фиксированное). */
  now: () => string;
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
  { stage: "terrain", label: "Рельеф (DEM)", artifacts: [{ name: "dem_preview.png", kind: "png" }] },
  { stage: "hydrology", label: "Гидрография", artifacts: [] },
  {
    stage: "rendering",
    label: "Картографический рендер",
    artifacts: [
      { name: "base_map.png", kind: "png" },
      { name: "final_map.png", kind: "png" },
    ],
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

const STUB_WARNING: Record<string, string> = {
  terrain: "Этап «Рельеф» — заглушка (DEM — итерация 20)",
  hydrology: "Этап «Гидрография» — заглушка (реки из стока — итерация 21)",
  rendering: "Этап «Рендер» — заглушка (отмывка/горизонтали — итерация 22)",
  ai_stylization: "Этап «AI-стилизация» — mock-провайдер, не реализован (итерация 23)",
  compositing: "Этап «Компоновка» — заглушка (итерация 23)",
};

export interface PipelineResult {
  version: GenerationVersion;
  /** Содержимое артефактов запуска (для записи в проект). */
  contents: Record<string, string>;
}

/**
 * Исполняет задание: validating → mock-этапы → succeeded/failed/cancelled.
 * Все промежуточные состояния — через onUpdate; финал — в результате.
 */
export async function runPipeline(job: GenerationVersion, hooks: PipelineHooks): Promise<PipelineResult> {
  let current = job;
  const contents: Record<string, string> = {};
  const update = (next: GenerationVersion): void => {
    current = next;
    hooks.onUpdate(current);
  };
  const abortIfNeeded = (): void => {
    if (hooks.shouldAbort()) throw new PipelineCancelled();
  };
  const addArtifact = (name: string, kind: "json" | "png" | "placeholder", body: string, note?: string): void => {
    const artifact = makeArtifact(current.id, name, kind, body, note);
    contents[artifact.id] = artifact.contents;
    update(withArtifact(current, artifact.meta));
  };

  try {
    // validating: строгая проверка спеки до любой работы.
    update(advance(current, "validating", 5, "Проверка параметров"));
    await hooks.sleep(0);
    abortIfNeeded();
    validateMapSpec(current.spec);

    for (let i = 0; i < STAGES.length; i += 1) {
      const def = STAGES[i];
      // AI-этап при выключенном AI пропускается без шума.
      if (def.stage === "ai_stylization" && !current.spec.ai.enabled) continue;
      abortIfNeeded();
      const percent = 10 + Math.round(((i + 1) / STAGES.length) * 80);
      update(advance(current, def.stage, percent, def.label));
      await hooks.sleep(0);
      abortIfNeeded();
      const warning = STUB_WARNING[def.stage];
      if (warning) update(warn(current, warning));
      for (const a of def.artifacts) {
        if (a.name === "request.json") {
          addArtifact(a.name, a.kind, buildRequestJson(current.spec, current.seed));
        } else if (a.name === "stats.json") {
          addArtifact(a.name, a.kind, buildStatsJson(current));
        } else if (a.name === "provenance.json") {
          addArtifact(a.name, a.kind, buildProvenanceJson(current));
        } else {
          addArtifact(a.name, a.kind, PLACEHOLDER_PNG_DATAURL, STUB_NOTE);
        }
      }
    }

    // provenance собирается после всех предупреждений — обновляем.
    const provIdx = current.artifacts.findIndex((a) => a.name === "provenance.json");
    if (provIdx >= 0) {
      const body = buildProvenanceJson(current);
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
