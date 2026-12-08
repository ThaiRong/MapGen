import { useAppStore } from "../state/store";
import { formatCoords } from "../core/scaleBar";
import { mapUnitsPerWorld, mapUnitLabel } from "../core/physicalSize";

export default function StatusBar() {
  const status = useAppStore((s) => s.status);
  const cursor = useAppStore((s) => s.cursor);
  const viewZoom = useAppStore((s) => s.viewZoom);
  const mapName = useAppStore((s) => s.project.maps[s.activeMapId]?.name ?? "—");
  const projectTitle = useAppStore((s) => s.project.title);
  const renameProjectTitle = useAppStore((s) => s.renameProjectTitle);
  const minimapVisible = useAppStore((s) => s.minimapVisible);
  const toggleMinimap = useAppStore((s) => s.toggleMinimap);
  const uiScale = useAppStore((s) => s.uiScale);
  const setUiScale = useAppStore((s) => s.setUiScale);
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
        title="Название проекта"
        onBlur={(e) => renameProjectTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
      />
      <span>Карта: {mapName}</span>
      {cursor && <span>{coordText}</span>}
      <span>Масштаб: {Math.round(viewZoom * 100)}%</span>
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
    </div>
  );
}
