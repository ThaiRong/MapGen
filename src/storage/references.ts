/**
 * Библиотека референс-паков (итерация 26, ТЗ §12): обёртки invoke
 * поверх Tauri-команд. Данные живут в ~/.mapgen/references/<packId>/
 * (манифест + файлы), сеть — только reference_download по явной
 * кнопке пользователя, allowlist проверяется и в ядре, и в Rust.
 */

import { invoke } from "@tauri-apps/api/core";

/** Запись списка: manifest = null — повреждённый пак (UI помечает). */
export interface ReferencePackEntry {
  id: string;
  manifest: string | null;
}

export interface ReferenceImportResult {
  id: string;
  manifest: string;
  /** Предупреждение (например, пустая лицензия у папки без манифеста). */
  warning: string | null;
}

export interface ReferenceImagePayload {
  base64: string;
  mime: string;
}

export function referenceList(): Promise<ReferencePackEntry[]> {
  return invoke<ReferencePackEntry[]>("reference_list");
}

export function referenceImportFolder(path: string): Promise<ReferenceImportResult> {
  return invoke<ReferenceImportResult>("reference_import_folder", { path });
}

/** manifestJson — валидированный манифест ядра с source.url из allowlist. */
export function referenceDownload(manifestJson: string): Promise<string> {
  return invoke<string>("reference_download", { manifestJson });
}

export function referenceDelete(id: string): Promise<void> {
  return invoke<void>("reference_delete", { id });
}

export function referenceReadImage(packId: string, fileName: string): Promise<ReferenceImagePayload> {
  return invoke<ReferenceImagePayload>("reference_read_image", { packId, fileName });
}

export interface ReferenceFilePayload {
  base64: string;
}

/** Структурные файлы пака (итерация 27): .shp/.shx/.dbf/.prj/.json/.geojson/.txt/.csv, до 50 МБ. */
export function referenceReadFile(packId: string, fileName: string): Promise<ReferenceFilePayload> {
  return invoke<ReferenceFilePayload>("reference_read_file", { packId, fileName });
}
