import { useCallback, useRef } from "react";
import { useAppStore } from "../state/store";
import TreePanel from "./TreePanel";
import LegendPanel from "./LegendPanel";

/**
 * Левая колонка (итерация 15.3): TreePanel и LegendPanel с вертикальным
 * сплиттером, каждая сворачивается в заголовок. Доли высот — в localStorage.
 */
export default function LeftColumn() {
  const fraction = useAppStore((s) => s.leftTreeFraction);
  const treeCollapsed = useAppStore((s) => s.leftTreeCollapsed);
  const toggleTree = useAppStore((s) => s.toggleLeftTree);
  const legendCollapsed = useAppStore((s) => s.leftLegendCollapsed);
  const toggleLegend = useAppStore((s) => s.toggleLeftLegend);
  const rootRef = useRef<HTMLDivElement>(null);

  const onSplitterDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      const root = rootRef.current;
      if (!root) return;
      const rect = root.getBoundingClientRect();
      const onMove = (ev: PointerEvent) => {
        const f = (ev.clientY - rect.top) / rect.height;
        useAppStore.getState().setLeftTreeFraction(f);
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [],
  );

  return (
    <div ref={rootRef} className="left-column">
      <div className="left-section" style={treeCollapsed ? undefined : { flexBasis: `${fraction * 100}%` }}>
        <button
          className="section-header"
          onClick={toggleTree}
          title={treeCollapsed ? "Развернуть дерево карт" : "Свернуть дерево карт"}
        >
          <span className="chevron">{treeCollapsed ? "▸" : "▾"}</span> Карты
        </button>
        {!treeCollapsed && (
          <div className="section-body">
            <TreePanel />
          </div>
        )}
      </div>
      {!treeCollapsed && !legendCollapsed && (
        <div className="row-splitter" title="Тяните, чтобы изменить пропорцию панелей" onPointerDown={onSplitterDown} />
      )}
      <div className="left-section" style={legendCollapsed || treeCollapsed ? { flex: 1 } : undefined}>
        <button
          className="section-header"
          onClick={toggleLegend}
          title={legendCollapsed ? "Развернуть легенду" : "Свернуть легенду"}
        >
          <span className="chevron">{legendCollapsed ? "▸" : "▾"}</span> Легенда
        </button>
        {!legendCollapsed && (
          <div className="section-body">
            <LegendPanel />
          </div>
        )}
      </div>
    </div>
  );
}
