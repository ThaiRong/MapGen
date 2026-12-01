import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Изменяемый по размеру модальный диалог (фикс F3): драг за правый
 * нижний угол (ручка) и за правый/нижний край. Размер каждого диалога
 * запоминается в localStorage и переживает перезапуск; минимум — рабочий
 * дефолт, максимум — 95% окна приложения. В историю проекта не пишется.
 */
export interface DialogSize {
  width: number;
  height: number;
}

const SIZES_KEY = "mapgen-dialog-sizes";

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

  // При уменьшении окна приложения диалог поджимается, чтобы не уехать за края.
  useEffect(() => {
    const onResize = () => setSize((s) => clampToWindow(s.width, s.height));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clampToWindow]);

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
        setSize(clampToWindow(w, h));
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        persistSize(storageKey, sizeRef.current);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [clampToWindow, storageKey],
  );

  return (
    <div className={overlayClassName ?? "modal-overlay"} onClick={onClose}>
      <div
        className={`modal resizable-modal ${modalClassName ?? ""}`}
        style={{ width: size.width, height: size.height, maxWidth: "95vw", maxHeight: "95vh" }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
        <div
          className="resize-edge resize-edge-right"
          title="Тяните, чтобы изменить ширину"
          onPointerDown={(e) => startDrag(e, "right")}
        />
        <div
          className="resize-edge resize-edge-bottom"
          title="Тяните, чтобы изменить высоту"
          onPointerDown={(e) => startDrag(e, "bottom")}
        />
        <div
          className="resize-grip"
          title="Тяните, чтобы изменить размер диалога"
          onPointerDown={(e) => startDrag(e, "corner")}
        />
      </div>
    </div>
  );
}
