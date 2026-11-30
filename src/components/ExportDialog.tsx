import { useState } from "react";
import { useAppStore } from "../state/store";

/**
 * Экспорт текущей карты в PNG (итерация 14.1). Не пишет историю и не
 * меняет проект: рендер в offscreen-canvas, сохранение через Tauri-диалог.
 */
export default function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const exportPng = useAppStore((s) => s.exportPng);
  const mapName = useAppStore((s) => s.project.maps[s.activeMapId]?.name ?? "");
  const hasContent = useAppStore((s) => {
    const map = s.project.maps[s.activeMapId];
    return !!map && map.primitives.length + map.entities.length + (map.tokens ?? []).length > 0;
  });
  const [scale, setScale] = useState(2);
  const [mode, setMode] = useState<"content" | "view">("content");
  const [playerOnly, setPlayerOnly] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const doExport = () => {
    setBusy(true);
    const view = useAppStore.getState().generationViewport;
    void exportPng({
      scaleFactor: scale,
      mode,
      playerOnly,
      view:
        mode === "view" && view
          ? { centerX: view.centerX, centerY: view.centerY, zoom: view.zoom, w: view.w, h: view.h }
          : undefined,
    }).finally(() => {
      setBusy(false);
      onClose();
    });
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Экспорт «{mapName}» в PNG</h3>
        <div className="field">
          <label>Масштаб</label>
          <select value={scale} onChange={(e) => setScale(Number(e.target.value))}>
            <option value={1}>×1</option>
            <option value={2}>×2</option>
            <option value={4}>×4</option>
          </select>
        </div>
        <div className="field">
          <label>Область</label>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value === "view" ? "view" : "content")}
          >
            <option value="content">Вся карта (вокруг содержимого)</option>
            <option value="view">Текущий вид</option>
          </select>
        </div>
        {mode === "content" && !hasContent && (
          <div className="hint">Карта пуста — будет экспортирован пустой лист стандартного размера.</div>
        )}
        <div className="field">
          <label>
            <input
              type="checkbox"
              checked={playerOnly}
              onChange={(e) => setPlayerOnly(e.target.checked)}
            />{" "}
            Только видимое игрокам (туман + флаги «показывать»)
          </label>
        </div>
        <div className="hint">
          Экспорт не изменяет проект и не пишется в историю. Большая сторона
          ограничена 4096 px с предупреждением.
        </div>
        <div className="modal-buttons">
          <button disabled={busy} onClick={doExport}>
            {busy ? "Экспорт…" : "Сохранить PNG…"}
          </button>
          <button onClick={onClose}>Отмена</button>
        </div>
      </div>
    </div>
  );
}
