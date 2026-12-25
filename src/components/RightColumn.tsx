import { useCallback, useEffect, useRef } from "react";
import { useAppStore } from "../state/store";
import Inspector from "./Inspector";
import GenerationPanel from "./GenerationPanel";
import HistoryPanel from "./HistoryPanel";
import PregenPanel from "./PregenPanel";

const TABS = [
  { id: "inspector", label: "Инспектор" },
  { id: "generation", label: "Быстрая местность" },
  { id: "pregen", label: "Карты (MapForge)" },
  { id: "history", label: "История" },
] as const;

/**
 * Правая колонка (итерация 15.2): Inspector / GenerationPanel / HistoryPanel
 * объединены вкладками. Драг-сплиттер слева меняет ширину, кнопка «✕»
 * сворачивает колонку в узкую полосу. Состояние — в localStorage, в
 * историю проекта не пишется.
 */
export default function RightColumn() {
  const tab = useAppStore((s) => s.rightTab);
  const setTab = useAppStore((s) => s.setRightTab);
  const width = useAppStore((s) => s.rightWidth);
  const collapsed = useAppStore((s) => s.rightCollapsed);
  const toggle = useAppStore((s) => s.toggleRightColumn);
  const splitterRef = useRef<HTMLDivElement>(null);

  const onSplitterDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = useAppStore.getState().rightWidth;
      splitterRef.current?.setPointerCapture(e.pointerId);
      const onMove = (ev: PointerEvent) => {
        useAppStore.getState().setRightWidth(startWidth + (startX - ev.clientX));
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

  useEffect(() => () => {
    // cleanup на случай размонтирования во время драга
    window.removeEventListener("pointermove", () => undefined);
  }, []);

  if (collapsed) {
    return (
      <div className="right-column collapsed">
        <button
          className="mini expand-tab"
          title="Развернуть панель"
          aria-label="Развернуть панель"
          onClick={toggle}
        >
          ◀
        </button>
      </div>
    );
  }

  return (
    <div className="right-column" style={{ width }}>
      <div
        ref={splitterRef}
        className="column-splitter"
        title="Тяните, чтобы изменить ширину панели"
        onPointerDown={onSplitterDown}
      />
      <div className="right-column-header">
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={`tab${tab === t.id ? " active" : ""}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button className="mini" title="Свернуть панель" aria-label="Свернуть панель" onClick={toggle}>
          ▶
        </button>
      </div>
      <div className="right-column-body">
        {tab === "inspector" && <Inspector />}
        {tab === "generation" && <GenerationPanel />}
        {tab === "pregen" && <PregenPanel />}
        {tab === "history" && <HistoryPanel />}
      </div>
    </div>
  );
}
