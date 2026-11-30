import { useAppStore } from "../state/store";
import { formatCoords } from "../core/scaleBar";

export default function StatusBar() {
  const status = useAppStore((s) => s.status);
  const cursor = useAppStore((s) => s.cursor);
  const viewZoom = useAppStore((s) => s.viewZoom);
  const mapName = useAppStore((s) => s.project.maps[s.activeMapId]?.name ?? "—");
  const minimapVisible = useAppStore((s) => s.minimapVisible);
  const toggleMinimap = useAppStore((s) => s.toggleMinimap);
  const coordText = useAppStore((s) => {
    if (!s.cursor) return null;
    const map = s.project.maps[s.activeMapId];
    return formatCoords(
      s.cursor,
      map?.grid?.enabled ? { enabled: true, size: map.grid.size } : undefined,
      map?.scale?.enabled ? map.scale.unitsPerCell : undefined,
      map?.scale?.unitLabel,
    );
  });

  return (
    <div className="status-bar">
      <span className="status">{status}</span>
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
    </div>
  );
}
