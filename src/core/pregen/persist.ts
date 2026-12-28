/**
 * Прегенерация (итерация 18): толерантная загрузка состояния из
 * проекта (.mapkg). Отсутствие поля = прегенерация не настраивалась
 * (миграция старых проектов). Повреждённое состояние не роняет
 * загрузку: спека отбрасывается к дефолтам, версии — к пустому
 * списку; нетерминальные задания помечаются прерванными.
 */

import { markInterrupted } from "./jobs";
import { isTerminalStatus } from "./jobs";
import { tryValidateMapSpec } from "./validate";
import { defaultMapSpec } from "./validate";
import type { ArtifactMeta, GenerationVersion, JobProgress, JobStatus, MapSpec, PregenState, SketchLabel } from "./types";

const STATUSES: JobStatus[] = [
  "queued",
  "validating",
  "terrain",
  "hydrology",
  "rendering",
  "ai_stylization",
  "compositing",
  "exporting",
  "succeeded",
  "failed",
  "cancelled",
  "succeeded_with_warnings",
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function tryProgress(raw: unknown): JobProgress | null {
  if (!isRecord(raw)) return null;
  const status = typeof raw.status === "string" && (STATUSES as string[]).includes(raw.status) ? (raw.status as JobStatus) : null;
  if (!status) return null;
  const percent = typeof raw.percent === "number" && Number.isFinite(raw.percent) ? raw.percent : null;
  const message = typeof raw.message === "string" ? raw.message : "";
  return { status, percent, message };
}

function tryArtifact(raw: unknown): ArtifactMeta | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || typeof raw.name !== "string") return null;
  if (raw.kind !== "json" && raw.kind !== "png" && raw.kind !== "placeholder") return null;
  return {
    id: raw.id,
    name: raw.name,
    kind: raw.kind,
    size: typeof raw.size === "number" && Number.isFinite(raw.size) ? raw.size : 0,
    ...(typeof raw.note === "string" ? { note: raw.note } : null),
  };
}

function tryVersion(raw: unknown, specFallback: MapSpec): GenerationVersion | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || typeof raw.seed !== "string") return null;
  const progress = tryProgress(raw.progress);
  if (!progress) return null;
  const spec = tryValidateMapSpec(raw.spec) ?? specFallback;
  const artifacts = Array.isArray(raw.artifacts)
    ? raw.artifacts.map(tryArtifact).filter((a): a is ArtifactMeta => a !== null)
    : [];
  const version: GenerationVersion = {
    id: raw.id,
    spec,
    seed: raw.seed,
    progress,
    warnings: Array.isArray(raw.warnings) ? raw.warnings.filter((w): w is string => typeof w === "string") : [],
    ...(typeof raw.error === "string" ? { error: raw.error } : null),
    artifacts,
    startedAt: typeof raw.startedAt === "string" ? raw.startedAt : "",
    ...(typeof raw.finishedAt === "string" ? { finishedAt: raw.finishedAt } : null),
    ...(raw.interrupted === true ? { interrupted: true } : null),
  };
  // Нетерминальное задание из файла = прервано перезапуском приложения.
  return markInterrupted(version);
}

/** Толерантная загрузка PregenState; undefined — поля в проекте нет. */
export function tryValidatePregen(raw: unknown): PregenState | undefined {
  if (!isRecord(raw)) return undefined;
  const spec = tryValidateMapSpec(raw.spec) ?? defaultMapSpec();
  const versions = Array.isArray(raw.versions)
    ? raw.versions.map((v) => tryVersion(v, spec)).filter((v): v is GenerationVersion => v !== null)
    : [];
  const contents: Record<string, string> = {};
  if (isRecord(raw.contents)) {
    for (const [key, value] of Object.entries(raw.contents)) {
      if (typeof value === "string") contents[key] = value;
    }
  }
  // Содержимое без артефакта-каталога не храним: чистим сирот.
  const known = new Set(versions.flatMap((v) => v.artifacts.map((a) => a.id)));
  for (const key of Object.keys(contents)) {
    if (!known.has(key)) delete contents[key];
  }
  // Итерация 19: схема — необязательное поле; битое отбрасывается,
  // проект не роняем.
  let sketch: PregenState["sketch"];
  if (isRecord(raw.sketch)) {
    const s = raw.sketch;
    if (
      typeof s.dataUrl === "string" &&
      s.dataUrl.startsWith("data:image/png") &&
      typeof s.width === "number" &&
      Number.isFinite(s.width) &&
      s.width > 0 &&
      typeof s.height === "number" &&
      Number.isFinite(s.height) &&
      s.height > 0
    ) {
      // Итерация 30: метки — необязательное поле; битые отбрасываются.
      let labels: SketchLabel[] | undefined;
      if (Array.isArray(s.labels)) {
        labels = [];
        for (const item of s.labels) {
          if (!isRecord(item)) continue;
          if (typeof item.id !== "string" || typeof item.text !== "string") continue;
          if (typeof item.x !== "number" || !Number.isFinite(item.x)) continue;
          if (typeof item.y !== "number" || !Number.isFinite(item.y)) continue;
          if (item.x < 0 || item.x > 1 || item.y < 0 || item.y > 1) continue;
          const kind = item.kind === "name" || item.kind === "hint" ? item.kind : "auto";
          labels.push({ id: item.id, text: item.text, x: item.x, y: item.y, kind });
        }
      }
      sketch = {
        dataUrl: s.dataUrl,
        width: s.width,
        height: s.height,
        updatedAt: typeof s.updatedAt === "string" ? s.updatedAt : "",
        ...(labels !== undefined ? { labels } : null),
      };
    }
  }
  return { spec, versions, contents, ...(sketch !== undefined ? { sketch } : null) };
}

/** Для UI: есть ли активное (нетерминальное) задание в версиях. */
export function hasActiveJob(versions: GenerationVersion[]): boolean {
  return versions.some((v) => !isTerminalStatus(v.progress.status));
}

export { isTerminalStatus };
