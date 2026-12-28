/**
 * Панель референс-паков (итерация 26, ТЗ §12): список реестра
 * (встроенные + установленные), включение style-паков в спеку,
 * добавление папкой или ссылкой, скачивание встроенных паков по
 * явной кнопке (единственная сетевая операция, allowlist в ядре
 * и в Rust), удаление установленных. Интерфейс на русском.
 */

import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import type { MapSpec } from "../core/pregen/types";
import type { ReferencePackManifest, RegisteredPack } from "../core/pregen/sources";
import { isDownloadUrlAllowed, mergePackRegistry, styleImageFiles, validatePackManifest } from "../core/pregen/sources";
import { referenceDelete, referenceDownload, referenceImportFolder, referenceList } from "../storage/references";

/** Полезная нагрузка события прогресса скачивания (фикс F11, Rust). */
interface DownloadProgressPayload {
  id: string;
  downloadedBytes: number;
  totalBytes: number | null;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

/** Стабильный id из имени файла ссылки (как в core: [a-z0-9-]). */
function slugFromUrl(url: string): string {
  let name = "pack";
  try {
    const path = new URL(url).pathname;
    name = path.split("/").filter(Boolean).pop() ?? "pack";
  } catch {
    return "pack";
  }
  const base = name.replace(/\.[a-z0-9]+$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return base.length > 0 && /^[a-z0-9]/.test(base) ? base.slice(0, 64) : "pack";
}

function fileNameFromUrl(url: string): string {
  try {
    const path = new URL(url).pathname;
    return path.split("/").filter(Boolean).pop() ?? "pack.bin";
  } catch {
    return "pack.bin";
  }
}

export default function ReferencesPanel({ spec, patch }: { spec: MapSpec; patch: (p: Partial<MapSpec>) => void }) {
  const [packs, setPacks] = useState<RegisteredPack[] | null>(null);
  const [broken, setBroken] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [urlDraft, setUrlDraft] = useState("");
  // Фикс F11: прогресс скачивания (события reference-download://progress).
  const [progress, setProgress] = useState<DownloadProgressPayload | null>(null);
  // Фикс F12: между кликом «Скачать» и первым событием прогресса
  // (connect/TLS/заголовки могут занять секунды) показываем индикатор
  // подключения, чтобы загрузка не выглядела зависшей.
  const [pendingDownload, setPendingDownload] = useState<string | null>(null);
  const unlistenRef = useRef<(() => void) | null>(null);

  const enabledStyle = spec.references.stylePackIds;
  const enabledStructure = spec.references.structurePackIds;

  useEffect(() => {
    let cancelled = false;
    void listen<DownloadProgressPayload>("reference-download://progress", (event) => {
      if (!cancelled) setProgress(event.payload);
    }).then((unlisten) => {
      if (cancelled) unlisten();
      else unlistenRef.current = unlisten;
    });
    return () => {
      cancelled = true;
      unlistenRef.current?.();
      unlistenRef.current = null;
    };
  }, []);

  const refresh = async (): Promise<void> => {
    try {
      const entries = await referenceList();
      const manifests: ReferencePackManifest[] = [];
      const brokenIds: string[] = [];
      for (const entry of entries) {
        if (entry.manifest === null) {
          brokenIds.push(entry.id);
          continue;
        }
        try {
          manifests.push(validatePackManifest(JSON.parse(entry.manifest)));
        } catch {
          brokenIds.push(entry.id);
        }
      }
      setPacks(mergePackRegistry(manifests));
      setBroken(brokenIds);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось прочитать библиотеку референсов");
    }
  };

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (packId: string, kind: ReferencePackManifest["kind"], on: boolean): void => {
    if (kind === "structure") {
      const next = on ? [...enabledStructure, packId] : enabledStructure.filter((id) => id !== packId);
      patch({ references: { ...spec.references, structurePackIds: next } });
    } else {
      const next = on ? [...enabledStyle, packId] : enabledStyle.filter((id) => id !== packId);
      patch({ references: { ...spec.references, stylePackIds: next } });
    }
  };

  const run = async (action: () => Promise<string | null>): Promise<void> => {
    setBusy(true);
    setNotice(null);
    setProgress(null); // фикс F11: прогресс живёт только на время операции
    try {
      const message = await action();
      setNotice(message);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Операция не удалась");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const downloadPack = (pack: ReferencePackManifest): void => {
    const url = pack.source.url;
    if (!url) return;
    if (!window.confirm(`Пак «${pack.name}» будет скачан из сети:\n${url}\n\nЭто единственная сетевая операция; генерация карт остаётся офлайн. Продолжить?`)) {
      return;
    }
    void run(async () => {
      setPendingDownload(pack.id);
      try {
        await referenceDownload(JSON.stringify(pack));
      } finally {
        setPendingDownload(null);
      }
      return `Пак «${pack.name}» скачан и установлен`;
    });
  };

  const addFolder = (): void => {
    void (async () => {
      const target = await open({ title: "Папка референс-пака", directory: true, multiple: false });
      if (typeof target !== "string") return;
      await run(async () => {
        const result = await referenceImportFolder(target);
        return result.warning ?? `Пак «${result.id}» добавлен из папки`;
      });
    })();
  };

  const addByUrl = (): void => {
    const url = urlDraft.trim();
    if (!isDownloadUrlAllowed(url)) {
      setError("URL вне allowlist: разрешены только официальные хосты из списка (ТЗ §12). Скачивание произвольных ссылок отключено.");
      return;
    }
    if (!window.confirm(`Пак будет скачан из сети:\n${url}\n\nПродолжить?`)) return;
    void run(async () => {
      const fileName = fileNameFromUrl(url);
      const manifest: ReferencePackManifest = {
        id: slugFromUrl(url),
        name: fileName,
        version: "1.0.0",
        kind: "style",
        licenseNote: "",
        attribution: "",
        homepage: url,
        files: [fileName],
        source: { type: "download", url },
        sizeHintBytes: null,
      };
      setPendingDownload(manifest.id);
      try {
        await referenceDownload(JSON.stringify(manifest));
      } finally {
        setPendingDownload(null);
      }
      return `Пак «${manifest.id}» скачан; укажите лицензию в манифесте пака`;
    });
    setUrlDraft("");
  };

  const removePack = (pack: ReferencePackManifest): void => {
    if (!window.confirm(`Удалить пак «${pack.name}» с диска?`)) return;
    void run(async () => {
      await referenceDelete(pack.id);
      if (enabledStyle.includes(pack.id)) toggle(pack.id, "style", false);
      if (enabledStructure.includes(pack.id)) toggle(pack.id, "structure", false);
      return `Пак «${pack.name}» удалён`;
    });
  };

  const statusLabel = (pack: RegisteredPack): string => {
    switch (pack.status) {
      case "builtin-not-downloaded":
        return "встроенный · не скачан";
      case "installed-builtin":
        return "встроенный · установлен";
      case "installed":
        return "установлен";
    }
  };

  return (
    <>
      {error && <div className="hint" style={{ color: "var(--danger, #e06c75)" }}>{error}</div>}
      {notice && <div className="hint">{notice}</div>}
      {(progress !== null || pendingDownload !== null) && (
        <div className="field">
          <div className="hint">
            {progress === null
              ? `Подключение к серверу («${pendingDownload}»)…`
              : `Скачивание «${progress.id}»: ${formatMb(progress.downloadedBytes)}${
                  progress.totalBytes
                    ? ` из ${formatMb(progress.totalBytes)} (${Math.min(100, Math.floor((progress.downloadedBytes / progress.totalBytes) * 100))}%)`
                    : "… (размер неизвестен)"
                }`}
          </div>
          <div style={{ height: 6, background: "var(--border, #444)", borderRadius: 3, overflow: "hidden" }}>
            <div
              style={{
                height: "100%",
                width:
                  progress !== null && progress.totalBytes
                    ? `${Math.min(100, (progress.downloadedBytes / progress.totalBytes) * 100)}%`
                    : "35%",
                background: "var(--accent, #61afef)",
                transition: "width 0.3s",
              }}
            />
          </div>
        </div>
      )}
      {packs === null && <div className="hint">Загрузка библиотеки…</div>}
      {packs?.map((pack) => {
        const m = pack.manifest;
        const isStyle = m.kind === "style";
        const installed = pack.status !== "builtin-not-downloaded";
        const hasImages = styleImageFiles(m).length > 0;
        const checked = isStyle ? enabledStyle.includes(m.id) : enabledStructure.includes(m.id);
        return (
          <div key={m.id} className="field" style={{ borderTop: "1px solid var(--border, #444)", paddingTop: 4 }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input
                type="checkbox"
                disabled={!installed}
                checked={checked}
                onChange={(e) => toggle(m.id, m.kind, e.target.checked)}
              />
              <span>
                <b>{m.name}</b> <span className="hint">v{m.version} · {statusLabel(pack)}</span>
              </span>
            </label>
            <div className="hint">
              {isStyle ? "Стилевой референс (AI-стилизация). " : "Структура (береговые линии): калибрует изрезанность берега в рельефе. "}
              {isStyle && installed && !hasImages && "Нет загружаемых изображений .png/.jpg — при генерации будет пропущен. "}
              {m.licenseNote === "" ? "Лицензия не указана!" : m.licenseNote}
              {m.attribution && ` · ${m.attribution}`}
            </div>
            {/* Итерация 29 (P3.16): следующий шаг после скачивания — включить пак. */}
            {installed && !checked && (
              <div className="hint" style={{ color: "var(--accent, #61afef)" }}>
                {isStyle
                  ? "Пак установлен — включите его чекбоксом выше, и он попадёт в AI-стилизацию."
                  : "Пак скачан — включите его чекбоксом выше: береговые линии станут изрезаннее."}
              </div>
            )}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {!installed && m.source.url && (
                <button className="mini" disabled={busy} onClick={() => downloadPack(m)}>
                  Скачать
                </button>
              )}
              {installed && (
                <button className="mini" disabled={busy} onClick={() => removePack(m)}>
                  Удалить
                </button>
              )}
              {m.homepage && (
                <span className="hint" style={{ wordBreak: "break-all" }}>{m.homepage}</span>
              )}
            </div>
          </div>
        );
      })}
      {broken.map((id) => (
        <div key={id} className="field hint" style={{ color: "var(--danger, #e06c75)" }}>
          Пак «{id}» повреждён (манифест не читается)
          <button className="mini" style={{ marginLeft: 6 }} disabled={busy} onClick={() => void run(async () => { await referenceDelete(id); return `Повреждённый пак «${id}» удалён`; })}>
            Удалить
          </button>
        </div>
      ))}
      <div className="field" style={{ display: "flex", gap: 6 }}>
        <button className="mini" disabled={busy} onClick={addFolder}>
          Добавить папку…
        </button>
        <input
          className="input"
          style={{ flex: 1 }}
          placeholder="https://… (только хосты из allowlist)"
          value={urlDraft}
          onChange={(e) => setUrlDraft(e.target.value)}
        />
        <button className="mini" disabled={busy || urlDraft.trim() === ""} onClick={addByUrl}>
          По ссылке
        </button>
      </div>
      <div className="hint">
        Паки хранятся локально (~/.mapgen/references). Сеть — только по кнопке «Скачать»; генерация карт полностью офлайн.
      </div>
    </>
  );
}
