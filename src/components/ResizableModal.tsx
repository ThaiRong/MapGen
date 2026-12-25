import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Изменяемый по размеру модальный диалог (фикс F3): драг за правый
 * нижний угол (ручка) и за правый/нижний край. Размер каждого диалога
 * запоминается в localStorage и переживает перезапуск; минимум — рабочий
 * дефолт, максимум — 95% окна приложения.
 * Итерация 29 (UI/UX P3.14): перетаскивание за заголовок (h3) с
 * запоминанием позиции (смещение от центра) — тоже в localStorage.
 * В историю проекта размер и позиция не пишутся.
 */
export interface DialogSize {
  width: number;
  height: number;
}

interface DialogPos {
  dx: number;
  dy: number;
}

const SIZES_KEY = "mapgen-dialog-sizes";
const POS_KEY = "mapgen-dialog-positions";

function loadSize(key: string, fallback: DialogSize): DialogSize {
  try {
    const raw = localStorage.getItem(SIZES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, Partial<DialogSize>>;
      const s = parsed[key];
      if (s && typeof s.width === "number" && typeof s.height === "number") {
        return { width: Math.max(1, s.width), height: Math.max(1, s.height) };
      }
    }
  } catch {
    // localStorage недоступен — дефолт.
  }
  return fallback;
}

function persistSize(key: string, size: DialogSize): void {
  try {
    const raw = localStorage.getItem(SIZES_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, DialogSize>) : {};
    all[key] = size;
    localStorage.setItem(SIZES_KEY, JSON.stringify(all));
  } catch {
    // Не критично.
  }
}

function loadPos(key: string): DialogPos {
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, Partial<DialogPos>>;
      const p = parsed[key];
      if (p && typeof p.dx === "number" && typeof p.dy === "number") {
        return { dx: p.dx, dy: p.dy };
      }
    }
  } catch {
    // localStorage недоступен — центр.
  }
  return { dx: 0, dy: 0 };
}

function persistPos(key: string, pos: DialogPos): void {
  try {
    const raw = localStorage.getItem(POS_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, DialogPos>) : {};
    all[key] = pos;
    localStorage.setItem(POS_KEY, JSON.stringify(all));
  } catch {
    // Не критично.
  }
}

export default function ResizableModal({
  storageKey,
  defaultSize,
  minSize,
  onClose,
  overlayClassName,
  modalClassName,
  children,
}: {
  storageKey: string;
  defaultSize: DialogSize;
  minSize: DialogSize;
  onClose: () => void;
  overlayClassName?: string;
  modalClassName?: string;
  children: React.ReactNode;
}) {
  const [size, setSize] = useState<DialogSize>(() => {
    const s = loadSize(storageKey, defaultSize);
    return {
      width: Math.max(minSize.width, s.width),
      height: Math.max(minSize.height, s.height),
    };
  });
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const [pos, setPos] = useState<DialogPos>(() => loadPos(storageKey));
  const posRef = useRef(pos);
  posRef.current = pos;

  const clampToWindow = useCallback(
    (w: number, h: number): DialogSize => {
      const maxW = Math.max(minSize.width, Math.floor(window.innerWidth * 0.95));
      const maxH = Math.max(minSize.height, Math.floor(window.innerHeight * 0.95));
      return {
        width: Math.min(maxW, Math.max(minSize.width, Math.round(w))),
        height: Math.min(maxH, Math.max(minSize.height, Math.round(h))),
      };
    },
    [minSize.height, minSize.width],
  );

  /** Смещение от центра: диалог не должен уехать за края окна. */
  const clampPos = useCallback((dx: number, dy: number, s: DialogSize): DialogPos => {
    const maxDx = Math.max(0, Math.floor((window.innerWidth - s.width) / 2));
    const maxDy = Math.max(0, Math.floor((window.innerHeight - s.height) / 2));
    return {
      dx: Math.min(maxDx, Math.max(-maxDx, Math.round(dx))),
      dy: Math.min(maxDy, Math.max(-maxDy, Math.round(dy))),
    };
  }, []);

  // При уменьшении окна приложения диалог поджимается, чтобы не уехать за края.
  useEffect(() => {
    const onResize = () => {
      setSize((s) => {
        const next = clampToWindow(s.width, s.height);
        setPos((p) => clampPos(p.dx, p.dy, next));
        return next;
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clampToWindow, clampPos]);

  const startDrag = useCallback(
    (e: React.PointerEvent, mode: "corner" | "right" | "bottom") => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const start = sizeRef.current;
      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const w = mode === "bottom" ? start.width : start.width + dx;
        const h = mode === "right" ? start.height : start.height + dy;
        const next = clampToWindow(w, h);
        setSize(next);
        setPos((p) => clampPos(p.dx, p.dy, next));
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        persistSize(storageKey, sizeRef.current);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [clampToWindow, clampPos, storageKey],
  );

  /** Перетаскивание за заголовок (h3); интерактивные элементы пропускаем. */
  const startMove = useCallback(
    (e: React.PointerEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest("h3")) return;
      if (target.closest("button, input, select, textarea, a")) return;
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const startPos = posRef.current;
      const onMove = (ev: PointerEvent) => {
        setPos(clampPos(startPos.dx + ev.clientX - startX, startPos.dy + ev.clientY - startY, sizeRef.current));
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        persistPos(storageKey, posRef.current);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [clampPos, storageKey],
  );

  return (
    <div className={overlayClassName ?? "modal-overlay"} onClick={onClose}>
      <div
        className={`modal resizable-modal ${modalClassName ?? ""}`}
        style={{
          width: size.width,
          height: size.height,
          maxWidth: "95vw",
          maxHeight: "95vh",
          transform: `translate(${pos.dx}px, ${pos.dy}px)`,
        }}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={startMove}
      >
        {children}
        <div
          className="resize-edge resize-edge-right"
          title="Тяните, чтобы изменить ширину"
          aria-label="Изменить ширину диалога"
          onPointerDown={(e) => startDrag(e, "right")}
        />
        <div
          className="resize-edge resize-edge-bottom"
          title="Тяните, чтобы изменить высоту"
          aria-label="Изменить высоту диалога"
          onPointerDown={(e) => startDrag(e, "bottom")}
        />
        <div
          className="resize-grip"
          title="Тяните, чтобы изменить размер диалога"
          aria-label="Изменить размер диалога"
          onPointerDown={(e) => startDrag(e, "corner")}
        />
      </div>
    </div>
  );
}
