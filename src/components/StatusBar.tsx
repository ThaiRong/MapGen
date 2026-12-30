import { useEffect, useState } from "react";
import { useAppStore } from "../state/store";
import { formatCoords } from "../core/scaleBar";
import { mapUnitsPerWorld, mapUnitLabel } from "../core/physicalSize";

interface MemoryInfo {
  usedJSHeapSize: number;
  jsHeapSizeLimit: number;
}

/** JS heap из performance.memory (Chromium/WebView2); иначе null. */
function readHeapMb(): number | null {
  const mem = (performance as unknown as { memory?: MemoryInfo }).memory;
  return mem ? Math.round(mem.usedJSHeapSize / (1024 * 1024)) : null;
}

/** Индикатор JS-памяти (фикс F18): отличает рост кучи от кэшей рендера. */
function useHeapMb(): number | null {
  const [heap, setHeap] = useState<number | null>(readHeapMb);
  useEffect(() => {
    const id = setInterval(() => setHeap(readHeapMb()), 1000);
    return () => clearInterval(id);
  }, []);
  return heap;
}

export default function StatusBar() {
  const status = useAppStore((s) => s.status);
  const cursor = useAppStore((s) => s.cursor);
  const viewZoom = useAppStore((s) => s.viewZoom);
  const mapName = useAppStore((s) => s.project.maps[s.activeMapId]?.name ?? "—");
  const projectTitle = useAppStore((s) => s.project.title);
  const projectDirty = useAppStore((s) => s.projectDirty);
  const renameProjectTitle = useAppStore((s) => s.renameProjectTitle);
  const requestCameraZoom100 = useAppStore((s) => s.requestCameraZoom100);
  const minimapVisible = useAppStore((s) => s.minimapVisible);
  const toggleMinimap = useAppStore((s) => s.toggleMinimap);
  const uiScale = useAppStore((s) => s.uiScale);
  const setUiScale = useAppStore((s) => s.setUiScale);
  const heapMb = useHeapMb();
  const coordText = useAppStore((s) => {
    if (!s.cursor) return null;
    const map = s.project.maps[s.activeMapId];
    return formatCoords(
      s.cursor,
      map?.grid?.enabled ? { enabled: true, size: map.grid.size } : undefined,
      map ? mapUnitsPerWorld(map) : undefined,
      map ? mapUnitLabel(map) : undefined,
    );
  });

  return (
    <div className="status-bar">
      <span className="status">{status}</span>
      <input
        className="project-title"
        type="text"
        key={projectTitle}
        defaultValue={projectTitle}
        title="Название проекта (редактируется, Enter — применить)"
        onBlur={(e) => renameProjectTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
      />
      <span
        className="hint"
        title={projectDirty ? "Есть несохранённые изменения (Ctrl+S — сохранить)" : "Все изменения сохранены"}
        style={projectDirty ? { color: "var(--warning, #e5c07b)" } : undefined}
      >
        {projectDirty ? "● изменён" : "○ сохранён"}
      </span>
      <span>Карта: {mapName}</span>
      {cursor && <span>{coordText}</span>}
      <span
        className="status-zoom"
        role="button"
        tabIndex={0}
        title="Масштаб вида. Клик — сброс к 100% (Ctrl+1); Ctrl+0 — вписать карту"
        onClick={() => requestCameraZoom100()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") requestCameraZoom100();
        }}
      >
        Масштаб: {Math.round(viewZoom * 100)}%
      </span>
      <button
        className={`mini${minimapVisible ? " active" : ""}`}
        title="Мини-карта: показать/скрыть обзорный уголок (состояние сохраняется)"
        onClick={toggleMinimap}
      >
        Мини-карта
      </button>
      <label className="ui-scale" title="Масштаб интерфейса">
        UI:
        <select value={uiScale} onChange={(e) => setUiScale(Number(e.target.value) as 100 | 125 | 150)}>
          <option value={100}>100%</option>
          <option value={125}>125%</option>
          <option value={150}>150%</option>
        </select>
      </label>
      {heapMb !== null && (
        <span className="hint" title="Память JS (heap). Рост диспетчера задач при стабильном heap — кэши рендера WebView2">
          {heapMb} МБ
        </span>
      )}
    </div>
  );
}
