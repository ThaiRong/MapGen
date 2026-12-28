/**
 * Редактор семантической схемы-наброска (итерация 19).
 *
 * Растр фиксированного размера (большая сторона SKETCH_RASTER_MAX,
 * пропорции — территории спеки): палитра 5 семантических цветов
 * (ТЗ §7.1), кисть, ластик (прозрачное = суша), заливка, undo/redo
 * (снимки ImageData, лимит UNDO_LIMIT), масштаб просмотра, очистка,
 * импорт PNG (вписывается в растр). Сохранение — по окончании штриха
 * с debounce: PNG dataUrl → PregenState.sketch.
 *
 * Классификация и диагностика — через ядро sketch.ts (classifyRgba):
 * UI берёт RGBA с canvas, ядро dataUrl не парсит. Интерфейс на русском.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  classifyRgba,
  SKETCH_CLASS,
  SKETCH_PALETTE,
  sketchWarnings,
} from "../core/pregen/sketch";
import { resolveLabel } from "../core/pregen/sketchLabels";
import type { MapSpec, SketchLabel } from "../core/pregen/types";
import { useAppStore } from "../state/store";
import ConfirmDialog from "./ConfirmDialog";

/** Большая сторона растра схемы, px (задокументированный фикс). */
export const SKETCH_RASTER_MAX = 512;
/** Лимит снимков undo/redo. */
const UNDO_LIMIT = 32;
/** Debounce сохранения dataUrl в проект, мс. */
const SAVE_DEBOUNCE_MS = 500;

type Tool = { kind: "brush" | "fill" | "text"; classId: number | "eraser" };

/** Размер растра схемы по пропорциям территории. */
export function sketchRasterSize(spec: MapSpec): { width: number; height: number } {
  const ratio = spec.territory.widthKm / spec.territory.heightKm;
  const width = ratio >= 1 ? SKETCH_RASTER_MAX : Math.max(64, Math.round(SKETCH_RASTER_MAX * ratio));
  const height = ratio >= 1 ? Math.max(64, Math.round(SKETCH_RASTER_MAX / ratio)) : SKETCH_RASTER_MAX;
  return { width, height };
}

function hex(c: [number, number, number]): string {
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export default function SketchEditor({ spec, patch }: { spec: MapSpec; patch: (p: Partial<MapSpec>) => void }) {
  const setPregenSketch = useAppStore((s) => s.setPregenSketch);
  const setPregenSketchLabels = useAppStore((s) => s.setPregenSketchLabels);
  const existing = useAppStore((s) => s.project.pregen?.sketch);
  // Итерация 30: текстовые метки схемы (названия/ориентиры).
  const labels = existing?.labels ?? [];

  const [{ width, height }] = useState(() => sketchRasterSize(spec));
  const rasterRef = useRef<HTMLCanvasElement | null>(null); // растр 1:1
  const displayRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const undoRef = useRef<ImageData[]>([]);
  const redoRef = useRef<ImageData[]>([]);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [tool, setTool] = useState<Tool>({ kind: "brush", classId: SKETCH_CLASS.water });
  const [brushSize, setBrushSize] = useState(9);
  const [zoom, setZoom] = useState(1);
  const [confirmClear, setConfirmClear] = useState(false); // подтверждение очистки (итерация 29)
  const [diag, setDiag] = useState<{ shares: ReturnType<typeof classifyRgba>["shares"]; warnings: string[] } | null>(null);
  const [, setUndoTick] = useState(0); // перерисовка кнопок undo/redo
  // Итерация 30: точка, куда добавляется новая метка (нормированные 0..1).
  const [pendingLabel, setPendingLabel] = useState<{ x: number; y: number } | null>(null);
  const [labelDraft, setLabelDraft] = useState("");

  /** Инициализация растра: существующая схема или прозрачное (суша). */
  useEffect(() => {
    const raster = document.createElement("canvas");
    raster.width = width;
    raster.height = height;
    rasterRef.current = raster;
    const ctx = raster.getContext("2d");
    if (!ctx) return;
    if (existing?.dataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, width, height);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, width, height);
        redraw();
        refreshDiag();
      };
      img.src = existing.dataUrl;
    } else {
      redraw();
      refreshDiag();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const redraw = useCallback(() => {
    const display = displayRef.current;
    const raster = rasterRef.current;
    if (!display || !raster) return;
    display.width = width * zoom;
    display.height = height * zoom;
    const ctx = display.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, display.width, display.height);
    ctx.drawImage(raster, 0, 0, display.width, display.height);
    // Итерация 30: метки поверх растра (точка + текст с обводкой).
    const fontPx = Math.max(8, 9 * zoom);
    ctx.font = `${fontPx}px sans-serif`;
    ctx.textBaseline = "bottom";
    const drawMarker = (nx: number, ny: number, text: string): void => {
      const px = nx * (width - 1) * zoom;
      const py = ny * (height - 1) * zoom;
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#000000";
      ctx.beginPath();
      ctx.arc(px, py, Math.max(2, 2 * zoom), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (text !== "") {
        ctx.lineWidth = Math.max(2, fontPx / 5);
        ctx.strokeText(text, px + 4, py - 2);
        ctx.fillText(text, px + 4, py - 2);
      }
    };
    for (const label of labels) {
      drawMarker(label.x, label.y, label.text);
    }
    if (pendingLabel) drawMarker(pendingLabel.x, pendingLabel.y, "");
  }, [width, height, zoom, labels, pendingLabel]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  /** Диагностика классов текущего растра (ядро classifyRgba). */
  const refreshDiag = useCallback(() => {
    const raster = rasterRef.current;
    const ctx = raster?.getContext("2d");
    if (!raster || !ctx) return;
    const data = ctx.getImageData(0, 0, width, height);
    const c = classifyRgba(data.data, width, height);
    setDiag({ shares: c.shares, warnings: sketchWarnings(c.shares) });
  }, [width, height]);

  /** Сохранение растра в проект (debounce): PNG dataUrl. */
  const scheduleSave = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      const raster = rasterRef.current;
      if (!raster) return;
      // Метки (итерация 30) живут в проекте отдельно от растра —
      // переносим актуальные из стора, чтобы не стереть их перезаписью.
      const currentLabels = useAppStore.getState().project.pregen?.sketch?.labels;
      setPregenSketch({
        dataUrl: raster.toDataURL("image/png"),
        width,
        height,
        updatedAt: new Date().toISOString(),
        ...(currentLabels !== undefined ? { labels: currentLabels } : null),
      });
      patch({ sketch: { ...spec.sketch, enabled: spec.sketch.enabled, source: spec.sketch.source ?? "drawn" } });
      refreshDiag();
    }, SAVE_DEBOUNCE_MS);
  }, [setPregenSketch, width, height, patch, spec.sketch, refreshDiag]);

  const pushUndo = useCallback(() => {
    const raster = rasterRef.current;
    const ctx = raster?.getContext("2d");
    if (!raster || !ctx) return;
    undoRef.current.push(ctx.getImageData(0, 0, width, height));
    if (undoRef.current.length > UNDO_LIMIT) undoRef.current.shift();
    redoRef.current = [];
    setUndoTick((t) => t + 1);
  }, [width, height]);

  const applySnapshot = useCallback(
    (snap: ImageData) => {
      const ctx = rasterRef.current?.getContext("2d");
      if (!ctx) return;
      ctx.putImageData(snap, 0, 0);
      redraw();
      scheduleSave();
    },
    [redraw, scheduleSave],
  );

  const undo = useCallback(() => {
    const raster = rasterRef.current;
    const ctx = raster?.getContext("2d");
    const snap = undoRef.current.pop();
    if (!raster || !ctx || !snap) return;
    redoRef.current.push(ctx.getImageData(0, 0, width, height));
    applySnapshot(snap);
    setUndoTick((t) => t + 1);
  }, [applySnapshot, width, height]);

  const redo = useCallback(() => {
    const raster = rasterRef.current;
    const ctx = raster?.getContext("2d");
    const snap = redoRef.current.pop();
    if (!raster || !ctx || !snap) return;
    undoRef.current.push(ctx.getImageData(0, 0, width, height));
    applySnapshot(snap);
    setUndoTick((t) => t + 1);
  }, [applySnapshot, width, height]);

  /** Заливка области одного цвета (4-связность, по RGBA). */
  const floodFill = useCallback(
    (sx: number, sy: number, rgba: [number, number, number, number]) => {
      const ctx = rasterRef.current?.getContext("2d");
      if (!ctx) return;
      const img = ctx.getImageData(0, 0, width, height);
      const d = img.data;
      const start = (sy * width + sx) * 4;
      const tr = d[start];
      const tg = d[start + 1];
      const tb = d[start + 2];
      const ta = d[start + 3];
      if (tr === rgba[0] && tg === rgba[1] && tb === rgba[2] && ta === rgba[3]) return;
      const stack: number[] = [sy * width + sx];
      while (stack.length > 0) {
        const p = stack.pop()!;
        const o = p * 4;
        if (d[o] !== tr || d[o + 1] !== tg || d[o + 2] !== tb || d[o + 3] !== ta) continue;
        d[o] = rgba[0];
        d[o + 1] = rgba[1];
        d[o + 2] = rgba[2];
        d[o + 3] = rgba[3];
        const x = p % width;
        const y = (p - x) / width;
        if (x > 0) stack.push(p - 1);
        if (x + 1 < width) stack.push(p + 1);
        if (y > 0) stack.push(p - width);
        if (y + 1 < height) stack.push(p + width);
      }
      ctx.putImageData(img, 0, 0);
    },
    [width, height],
  );

  /** Цвет инструмента в RGBA (ластик — прозрачное = суша по ТЗ). */
  const toolRgba = useCallback((): [number, number, number, number] => {
    if (tool.classId === "eraser") return [0, 0, 0, 0];
    const rgb = SKETCH_PALETTE.find((p) => p.id === tool.classId)?.rgb ?? [255, 255, 255];
    return [rgb[0], rgb[1], rgb[2], 255];
  }, [tool]);

  const paintAt = useCallback(
    (rx: number, ry: number) => {
      const ctx = rasterRef.current?.getContext("2d");
      if (!ctx) return;
      const [r, g, b, a] = toolRgba();
      if (tool.kind === "fill") {
        floodFill(rx, ry, [r, g, b, a]);
        return;
      }
      ctx.fillStyle = `rgba(${r},${g},${b},${a / 255})`;
      const half = Math.floor(brushSize / 2);
      // Ластик — прозрачное: destination-out не подходит (альфа
      // композитинга не даст чистый 0), стираем через clearRect.
      if (tool.classId === "eraser") {
        ctx.clearRect(rx - half, ry - half, brushSize, brushSize);
      } else {
        ctx.fillRect(rx - half, ry - half, brushSize, brushSize);
      }
    },
    [tool, brushSize, toolRgba, floodFill],
  );

  const eventToRaster = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } | null => {
      const rect = displayRef.current?.getBoundingClientRect();
      if (!rect) return null;
      const x = Math.floor(((e.clientX - rect.left) / rect.width) * width);
      const y = Math.floor(((e.clientY - rect.top) / rect.height) * height);
      if (x < 0 || y < 0 || x >= width || y >= height) return null;
      return { x, y };
    },
    [width, height],
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const pt = eventToRaster(e);
      if (!pt) return;
      // Итерация 30: текстовый инструмент — точка для новой метки.
      if (tool.kind === "text") {
        setPendingLabel({
          x: pt.x / Math.max(1, width - 1),
          y: pt.y / Math.max(1, height - 1),
        });
        setLabelDraft("");
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      pushUndo();
      drawingRef.current = true;
      paintAt(pt.x, pt.y);
      redraw();
    },
    [tool.kind, eventToRaster, pushUndo, paintAt, redraw, width, height],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!drawingRef.current || tool.kind !== "brush") return;
      const pt = eventToRaster(e);
      if (!pt) return;
      paintAt(pt.x, pt.y);
      redraw();
    },
    [tool.kind, eventToRaster, paintAt, redraw],
  );

  const onPointerUp = useCallback(() => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    scheduleSave();
  }, [scheduleSave]);

  const clearAll = useCallback(() => {
    const ctx = rasterRef.current?.getContext("2d");
    if (!ctx) return;
    pushUndo();
    ctx.clearRect(0, 0, width, height);
    redraw();
    scheduleSave();
  }, [pushUndo, redraw, scheduleSave, width, height]);

  const importPng = useCallback(
    (file: File) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const ctx = rasterRef.current?.getContext("2d");
        if (!ctx) return;
        pushUndo();
        ctx.clearRect(0, 0, width, height);
        // Вписать импорт в растр схемы (пропорции растра = территории).
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, width, height);
        redraw();
        patch({ sketch: { ...spec.sketch, enabled: true, source: "imported" } });
        scheduleSave();
      };
      img.src = url;
    },
    [pushUndo, redraw, scheduleSave, width, height, patch, spec.sketch],
  );

  // Итерация 30: действия с текстовыми метками (названия/ориентиры).
  const addLabel = useCallback(() => {
    if (!pendingLabel) return;
    const text = labelDraft.trim();
    if (text === "") return;
    setPregenSketchLabels([
      ...labels,
      { id: crypto.randomUUID(), text, x: pendingLabel.x, y: pendingLabel.y, kind: "auto" },
    ]);
    setPendingLabel(null);
    setLabelDraft("");
  }, [pendingLabel, labelDraft, labels, setPregenSketchLabels]);

  const cycleLabelKind = useCallback(
    (id: string) => {
      const order: SketchLabel["kind"][] = ["auto", "name", "hint"];
      setPregenSketchLabels(
        labels.map((l) =>
          l.id === id ? { ...l, kind: order[(order.indexOf(l.kind) + 1) % order.length] } : l,
        ),
      );
    },
    [labels, setPregenSketchLabels],
  );

  const removeLabel = useCallback(
    (id: string) => {
      setPregenSketchLabels(labels.filter((l) => l.id !== id));
    },
    [labels, setPregenSketchLabels],
  );

  const paletteBtn = (id: number | "eraser", label: string, color: string) => {
    const active = tool.classId === id;
    return (
      <button
        key={label}
        className="mini"
        title={label}
        onClick={() => setTool((t) => ({ ...t, classId: id }))}
        style={{
          width: 22,
          height: 22,
          padding: 0,
          background: color,
          border: active ? "2px solid var(--accent, #61afef)" : "1px solid var(--border, #444)",
          borderRadius: 3,
        }}
      />
    );
  };

  return (
    <div className="field">
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center", marginBottom: 4 }}>
        {SKETCH_PALETTE.map((p) => paletteBtn(p.id, p.label, hex(p.rgb)))}
        {paletteBtn("eraser", "Ластик (прозрачное = суша)", "repeating-conic-gradient(#666 0 25%, #333 0 50%) 0 0 / 8px 8px")}
        <span className="hint" style={{ marginLeft: 4 }}>
          {tool.classId === "eraser"
            ? "Ластик"
            : (SKETCH_PALETTE.find((p) => p.id === tool.classId)?.label ?? "")}
        </span>
      </div>
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center", marginBottom: 4 }}>
        <button className={`mini${tool.kind === "brush" ? " primary" : ""}`} onClick={() => setTool((t) => ({ ...t, kind: "brush" }))}>
          Кисть
        </button>
        <button className={`mini${tool.kind === "fill" ? " primary" : ""}`} onClick={() => setTool((t) => ({ ...t, kind: "fill" }))}>
          Заливка
        </button>
        <button
          className={`mini${tool.kind === "text" ? " primary" : ""}`}
          onClick={() => setTool((t) => ({ ...t, kind: "text" }))}
          title="Текстовая метка: название поселения или ориентир генерации (Болото, Джунгли, Пустыня…)"
        >
          Текст
        </button>
        <label className="hint" style={{ display: "flex", gap: 4, alignItems: "center" }}>
          Размер: {brushSize}
          <input type="range" min={1} max={25} step={2} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} style={{ width: 70 }} />
        </label>
        <button className="mini" onClick={undo} disabled={undoRef.current.length === 0}>↩ Отмена</button>
        <button className="mini" onClick={redo} disabled={redoRef.current.length === 0}>↪ Повтор</button>
        <button className="mini" onClick={() => setZoom((z) => Math.max(1, z - 1))} aria-label="Уменьшить масштаб схемы">−</button>
        <span className="hint">{zoom}×</span>
        <button className="mini" onClick={() => setZoom((z) => Math.min(6, z + 1))} aria-label="Увеличить масштаб схемы">+</button>
        <button className="mini" onClick={() => setConfirmClear(true)} title="Стереть всю схему (доступна отмена ↩)">Очистить</button>
        <label className="mini" style={{ cursor: "pointer", border: "1px solid var(--border, #444)", borderRadius: 3, padding: "1px 6px" }}>
          Импорт PNG
          <input
            type="file"
            accept="image/png"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importPng(f);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <div style={{ overflow: "auto", maxHeight: 320, border: "1px solid var(--border, #444)", borderRadius: 3, alignSelf: "flex-start" }}>
        <canvas
          ref={displayRef}
          style={{ display: "block", touchAction: "none", cursor: tool.kind === "text" ? "text" : "crosshair", background: "repeating-conic-gradient(#3a3a3a 0 25%, #2c2c2c 0 50%) 0 0 / 16px 16px" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      </div>
      {pendingLabel && (
        <div style={{ display: "flex", gap: 4, alignItems: "center", margin: "4px 0" }}>
          <span className="hint">Новая метка:</span>
          <input
            autoFocus
            type="text"
            value={labelDraft}
            placeholder="Название или ориентир (Болото, Пустыня…)"
            onChange={(e) => setLabelDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") addLabel();
              if (e.key === "Escape") setPendingLabel(null);
            }}
            style={{ flex: 1, maxWidth: 260 }}
          />
          <button className="mini primary" onClick={addLabel} disabled={labelDraft.trim() === ""}>
            Добавить
          </button>
          <button className="mini" onClick={() => setPendingLabel(null)}>
            Отмена
          </button>
        </div>
      )}
      {labels.length > 0 && (
        <div style={{ margin: "4px 0" }}>
          {labels.map((label) => {
            const resolved = resolveLabel(label);
            const badge =
              resolved.kind === "hint"
                ? `ориентир: ${resolved.hintKey}`
                : "название";
            return (
              <div key={label.id} style={{ display: "flex", gap: 6, alignItems: "center", margin: "2px 0" }}>
                <button
                  className="mini"
                  title="Сменить роль метки: авто → название → ориентир"
                  onClick={() => cycleLabelKind(label.id)}
                >
                  {label.kind === "auto" ? "авто" : label.kind === "name" ? "назв." : "ориент."}
                </button>
                <span>{label.text}</span>
                <span
                  className="hint"
                  style={resolved.unknownHint ? { color: "var(--warning, #e5c07b)" } : undefined}
                >
                  {resolved.unknownHint ? "не из словаря — станет названием" : badge}
                </span>
                <button className="mini" title="Удалить метку" onClick={() => removeLabel(label.id)}>
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div className="hint">
        Приоритет: схема жёстко ограничивает генерацию — ползунки перераспределяются в её пределах.
        Прозрачный фон = суша. Растр {width}×{height} (пропорции территории).
      </div>
      {diag && (
        <div className="hint">
          Распознано: суша {(diag.shares.land * 100).toFixed(0)}% · вода {(diag.shares.water * 100).toFixed(0)}% · горы{" "}
          {(diag.shares.mountain * 100).toFixed(0)}% · лес {(diag.shares.forest * 100).toFixed(0)}% · сухая{" "}
          {(diag.shares.dry * 100).toFixed(0)}%
          {diag.shares.uncertain > 0.001 && <> · не распознано {(diag.shares.uncertain * 100).toFixed(1)}%</>}
          {diag.warnings.map((w, i) => (
            <div key={i} style={{ color: "var(--warning, #e5c07b)" }}>⚠ {w}</div>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={confirmClear}
        title="Очистить схему?"
        message="Весь нарисованный растр будет стёрт (останется доступна отмена ↩ в редакторе). Продолжить?"
        confirmLabel="Очистить"
        danger
        onConfirm={() => {
          clearAll();
          setConfirmClear(false);
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
