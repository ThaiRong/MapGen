/**
 * Референс-паки (итерация 26, ТЗ §12): манифесты, встроенный реестр,
 * allowlist хостов скачивания, ключ кэша, блок provenance.
 *
 * Модуль — чистые функции: ни сети, ни fs. Чтение/запись файлов и
 * скачивание живут в src-tauri и инъецируются в пайплайн через
 * PipelineHooks (как encodePng/aiProvider). Runtime-генерация
 * остаётся полностью офлайн; сеть — только явная кнопка «Скачать».
 *
 * Structure-паки в итерации 26 только регистрируются: применение
 * (правдоподобие береговых линий/хребтов) — итерация 27.
 */

/** Версия подсистемы источников — входит в ключ кэша (ТЗ §12). */
export const SOURCES_ALGO_VERSION = "26.1";

export type ReferencePackKind = "style" | "structure";

export interface ReferencePackSource {
  type: "builtin" | "folder" | "download";
  /** Только https и только хост из ALLOWED_DOWNLOAD_HOSTS. */
  url?: string;
  /** ISO-время скачивания; заполняет слой хранения, не ядро. */
  downloadedAt?: string;
}

export interface ReferencePackManifest {
  /** [a-z0-9-], уникален в реестре. */
  id: string;
  name: string;
  version: string;
  kind: ReferencePackKind;
  /** Обязательно; пустая строка — видимое предупреждение (ТЗ §18). */
  licenseNote: string;
  attribution: string;
  homepage: string;
  /** Файлы пака относительно его папки. */
  files: string[];
  source: ReferencePackSource;
  sizeHintBytes?: number | null;
}

export class SourcesError extends Error {
  constructor(
    public readonly field: string,
    message: string,
  ) {
    super(message);
    this.name = "SourcesError";
  }
}

const PACK_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const IMAGE_FILE_RE = /\.(png|jpe?g)$/i;
const STRUCTURE_FILE_RE = /\.(zip|shp|geojson|json|tif|tiff)$/i;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function mstr(v: unknown, field: string): string {
  if (typeof v !== "string") throw new SourcesError(field, `${field}: ожидается строка`);
  return v;
}

/** Строгая валидация манифеста пака; ошибки — SourcesError на русском. */
export function validatePackManifest(raw: unknown): ReferencePackManifest {
  if (!isRecord(raw)) throw new SourcesError("manifest", "Манифест пака повреждён");
  const id = mstr(raw.id, "id");
  if (!PACK_ID_RE.test(id)) {
    throw new SourcesError("id", "id пака: только латиница в нижнем регистре, цифры и дефис");
  }
  const kind = raw.kind === "structure" ? "structure" : raw.kind === "style" ? "style" : null;
  if (kind === null) throw new SourcesError("kind", "kind пака: style или structure");
  const version = mstr(raw.version, "version");
  if (version.length === 0) throw new SourcesError("version", "Версия пака обязательна (ТЗ §12)");
  const files = Array.isArray(raw.files) ? raw.files.map((f, i) => mstr(f, `files[${i}]`)) : null;
  if (files === null || files.length === 0) throw new SourcesError("files", "files: непустой список файлов пака");
  // Пустой style-пак без изображений — не ошибка манифеста: пак может
  // содержать архив/растр небраузерного формата; загрузчик честно
  // предупредит «нет загружаемых изображений» (ТЗ §12: необязательный
  // источник не роняет генерацию).
  const rawSource = isRecord(raw.source) ? raw.source : {};
  const sourceType =
    rawSource.type === "folder" ? "folder" : rawSource.type === "download" ? "download" : "builtin";
  const source: ReferencePackSource = { type: sourceType };
  if (typeof rawSource.url === "string" && rawSource.url.length > 0) {
    if (!isDownloadUrlAllowed(rawSource.url)) {
      throw new SourcesError("source.url", "URL источника вне allowlist хостов (ТЗ §12, §18)");
    }
    source.url = rawSource.url;
  }
  if (typeof rawSource.downloadedAt === "string" && rawSource.downloadedAt.length > 0) {
    source.downloadedAt = rawSource.downloadedAt;
  }
  const sizeHint =
    typeof raw.sizeHintBytes === "number" && Number.isFinite(raw.sizeHintBytes) && raw.sizeHintBytes > 0
      ? Math.floor(raw.sizeHintBytes)
      : null;
  return {
    id,
    name: mstr(raw.name, "name") || id,
    version,
    kind,
    licenseNote: mstr(raw.licenseNote, "licenseNote"),
    attribution: mstr(raw.attribution, "attribution"),
    homepage: mstr(raw.homepage, "homepage"),
    files,
    source,
    sizeHintBytes: sizeHint,
  };
}

/* ---------- Встроенный реестр («базово вшитый список паков») ---------- */

/**
 * Встроенные паки — только метаданные; данные скачиваются по явной
 * кнопке пользователя. URL — официальные пакеты Natural Earth
 * (public domain); доступность не гарантируется, ошибка скачивания
 * честно показывается в UI.
 */
export const BUILTIN_REFERENCE_PACKS: readonly ReferencePackManifest[] = [
  {
    id: "naturalearth-physical-10m",
    name: "Natural Earth — физическая география 1:10m (береговые линии)",
    version: "5.1.1",
    kind: "structure",
    licenseNote: "Public domain (Natural Earth)",
    attribution: "Made with Natural Earth",
    homepage: "https://www.naturalearthdata.com/downloads/10m-physical-vectors/",
    files: ["ne_10m_coastline.zip"],
    source: {
      type: "builtin",
      url: "https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_coastline.zip",
    },
    sizeHintBytes: null,
  },
  {
    id: "naturalearth2-raster-10m",
    name: "Natural Earth II — растр с отмывкой (образец фактуры рельефа)",
    version: "2.0.0",
    kind: "style",
    licenseNote: "Public domain (Natural Earth)",
    attribution: "Made with Natural Earth",
    homepage: "https://www.naturalearthdata.com/downloads/10m-raster-data/10m-natural-earth-2/",
    files: ["NE2_LR_LC_SR_W.zip"],
    source: {
      type: "builtin",
      url: "https://naturalearth.s3.amazonaws.com/10m_raster/NE2_LR_LC_SR_W.zip",
    },
    sizeHintBytes: null,
  },
];

/* ---------- Allowlist хостов (ТЗ §12, §18: SSRF-защита) ---------- */

/**
 * Скачивание разрешено только с этих хостов, строго по https.
 * Расширение списка — только правкой кода с обоснованием в коммите.
 * Произвольный URL пользователя отклоняется (ТЗ §3.3).
 */
export const ALLOWED_DOWNLOAD_HOSTS: readonly string[] = [
  "www.naturalearthdata.com",
  "naturalearth.s3.amazonaws.com",
];

/** Проверка URL: https, хост строго из списка, без credentials. */
export function isDownloadUrlAllowed(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username !== "" || parsed.password !== "") return false;
  // Строгое равенство: suffix-проверки пропускают подмены вида
  // naturalearth.s3.amazonaws.com.evil.com.
  return ALLOWED_DOWNLOAD_HOSTS.includes(parsed.host);
}

/* ---------- Ключ кэша (ТЗ §12) ---------- */

/**
 * Ключ кэша: источник + id + версия данных + версия адаптера.
 * Смена SOURCES_ALGO_VERSION инвалидирует все ключи.
 */
export function buildCacheKey(manifest: ReferencePackManifest): string {
  const origin = manifest.source.url ?? manifest.source.type;
  return `${origin}|${manifest.id}|${manifest.version}|${SOURCES_ALGO_VERSION}`;
}

/* ---------- Реестр: слияние встроенного и установленного ---------- */

export type PackInstallStatus =
  /** Встроенный, данные не скачаны. */
  | "builtin-not-downloaded"
  /** Встроенный, данные на диске. */
  | "installed-builtin"
  /** Пользовательский (папка/ссылка). */
  | "installed";

export interface RegisteredPack {
  manifest: ReferencePackManifest;
  status: PackInstallStatus;
}

/**
 * Слияние встроенного списка и установленных манифестов (со диска).
 * Установленная версия встроенного пака заменяет встроенное описание.
 */
export function mergePackRegistry(installed: ReferencePackManifest[]): RegisteredPack[] {
  const installedById = new Map(installed.map((m) => [m.id, m]));
  const result: RegisteredPack[] = [];
  for (const builtin of BUILTIN_REFERENCE_PACKS) {
    const local = installedById.get(builtin.id);
    if (local) {
      result.push({ manifest: local, status: "installed-builtin" });
      installedById.delete(builtin.id);
    } else {
      result.push({ manifest: builtin, status: "builtin-not-downloaded" });
    }
  }
  const custom = [...installedById.values()].sort((a, b) => a.id.localeCompare(b.id));
  for (const manifest of custom) result.push({ manifest, status: "installed" });
  return result;
}

/* ---------- Файлы паков ---------- */

/** Style-изображения пака (.png/.jpg/.jpeg) — потребитель итерации 26. */
export function styleImageFiles(manifest: ReferencePackManifest): string[] {
  return manifest.files.filter((f) => IMAGE_FILE_RE.test(f));
}

/** Structure-файлы: регистрируются, применение — итерация 27. */
export function structureDataFiles(manifest: ReferencePackManifest): string[] {
  return manifest.files.filter((f) => STRUCTURE_FILE_RE.test(f));
}

/* ---------- Provenance (ТЗ §12, §18) ---------- */

export interface ProvenanceReference {
  id: string;
  name: string;
  version: string;
  kind: ReferencePackKind;
  licenseNote: string;
  attribution: string;
  filesUsed: string[];
}

/**
 * Блок references для provenance.json: только фактически
 * использованные паки, без локальных путей и секретов.
 */
export function referencesToProvenance(
  packs: ReferencePackManifest[],
  usedFilesByPack: Map<string, string[]>,
): ProvenanceReference[] {
  const out: ProvenanceReference[] = [];
  for (const pack of packs) {
    const filesUsed = usedFilesByPack.get(pack.id) ?? [];
    if (filesUsed.length === 0) continue;
    out.push({
      id: pack.id,
      name: pack.name,
      version: pack.version,
      kind: pack.kind,
      licenseNote: pack.licenseNote,
      attribution: pack.attribution,
      filesUsed: [...filesUsed].sort(),
    });
  }
  return out;
}
