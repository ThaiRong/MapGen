/**
 * Прегенерация (итерация 18): очередь заданий — чистые функции над
 * моделью GenerationVersion. Само исполнение — pipeline.ts; эти
 * функции только переводят задание между статусами. Время передаётся
 * параметром: логика не зависит от Date.now/Math.random.
 */

import { MAX_VERSIONS } from "./types";
import type { GenerationVersion, JobStatus, MapSpec } from "./types";

/** Терминальные статусы: задание завершено, прогресса больше нет. */
export function isTerminalStatus(status: JobStatus): boolean {
  return status === "succeeded" || status === "failed" || status === "cancelled" || status === "succeeded_with_warnings";
}

/** Порядок рабочих этапов (ТЗ §16); AI-этап может пропускаться. */
export const STAGE_ORDER: JobStatus[] = [
  "validating",
  "terrain",
  "hydrology",
  "rendering",
  "ai_stylization",
  "compositing",
  "exporting",
];

let counter = 0;

/**
 * Id версии: детерминирован от счётчика и зерна (без Math.random —
 * воспроизводимость структуры при повторном запуске того же seed).
 * Уникальность в пределах списка версий обеспечивает счётчик модуля;
 * при загрузке проекта счётчик пересоздаётся из числа версий.
 */
export function nextVersionId(existing: number, seed: string): string {
  counter = Math.max(counter, existing) + 1;
  return `pg-${counter}-${seed || "rnd"}`;
}

/** Новое задание в статусе queued. startedAt — из вызывающего кода. */
export function createJob(id: string, spec: MapSpec, seed: string, startedAt: string): GenerationVersion {
  return {
    id,
    spec,
    seed,
    progress: { status: "queued", percent: 0, message: "В очереди" },
    warnings: [],
    artifacts: [],
    startedAt,
  };
}

/** Переводит задание в новый статус (иммутабельно). */
export function advance(job: GenerationVersion, status: JobStatus, percent: number | null, message: string): GenerationVersion {
  return { ...job, progress: { status, percent, message } };
}

/** Добавляет предупреждение (доступно и после завершения задания). */
export function warn(job: GenerationVersion, message: string): GenerationVersion {
  return { ...job, warnings: [...job.warnings, message] };
}

/** Добавляет артефакт в каталог версии. */
export function withArtifact(job: GenerationVersion, artifact: GenerationVersion["artifacts"][number]): GenerationVersion {
  return { ...job, artifacts: [...job.artifacts, artifact] };
}

/** Успешное завершение: succeeded или succeeded_with_warnings. */
export function finishJob(job: GenerationVersion, finishedAt: string): GenerationVersion {
  const status: JobStatus = job.warnings.length > 0 ? "succeeded_with_warnings" : "succeeded";
  return { ...job, progress: { status, percent: 100, message: "Готово" }, finishedAt };
}

/** Ошибка этапа: частичные артефакты сохраняются и помечаются. */
export function failJob(job: GenerationVersion, error: string, finishedAt: string): GenerationVersion {
  return { ...job, progress: { status: "failed", percent: null, message: error }, error, finishedAt };
}

/** Отмена пользователем: частичные артефакты помечаются. */
export function cancelJob(job: GenerationVersion, finishedAt: string): GenerationVersion {
  const artifacts = job.artifacts.map((a) => ({ ...a, note: `${a.note ? `${a.note}; ` : ""}задание отменено` }));
  return { ...job, artifacts, progress: { status: "cancelled", percent: null, message: "Отменено пользователем" }, finishedAt };
}

/**
 * Пометка прерванного задания при загрузке проекта: любой
 * нетерминальный статус означает, что приложение было закрыто
 * посреди генерации. Детерминировано, времени не требует.
 */
export function markInterrupted(job: GenerationVersion): GenerationVersion {
  if (isTerminalStatus(job.progress.status)) return job;
  return {
    ...job,
    interrupted: true,
    error: "Задание прервано перезапуском приложения",
    progress: { status: "failed", percent: null, message: "Прервано перезапуском приложения" },
  };
}

/** Добавление версии в список с лимитом MAX_VERSIONS (старые вытесняются). */
export function pushVersion(versions: GenerationVersion[], version: GenerationVersion): GenerationVersion[] {
  const next = [...versions, version];
  return next.length > MAX_VERSIONS ? next.slice(next.length - MAX_VERSIONS) : next;
}

/** Замена версии по id (прогресс/завершение исполняющегося задания). */
export function replaceVersion(versions: GenerationVersion[], version: GenerationVersion): GenerationVersion[] {
  return versions.map((v) => (v.id === version.id ? version : v));
}

/**
 * Удаление версии по id (итерация 29). Возвращает обновлённый список
 * и удалённую версию — вызывающий код чистит её артефакты из
 * contents. Активное задание удалять нельзя (проверка на UI-слое).
 */
export function removeVersion(
  versions: GenerationVersion[],
  id: string,
): { versions: GenerationVersion[]; removed: GenerationVersion | null } {
  const removed = versions.find((v) => v.id === id) ?? null;
  if (!removed) return { versions, removed: null };
  return { versions: versions.filter((v) => v.id !== id), removed };
}

/**
 * Переименование версии (итерация 29): меняет name в снапшоте спеки.
 * Пустое имя не применяется, список не трогается.
 */
export function renameVersion(versions: GenerationVersion[], id: string, name: string): GenerationVersion[] {
  const trimmed = name.trim();
  if (!trimmed) return versions;
  return versions.map((v) => (v.id === id ? { ...v, spec: { ...v.spec, name: trimmed } } : v));
}
