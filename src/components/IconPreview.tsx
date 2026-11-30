import { useEffect, useRef } from "react";
import { drawIcon } from "../core/icons";

/** Мини-превью иконки библиотеки на canvas (итерация 10.1). */
export default function IconPreview({
  iconId,
  size = 22,
  color = "#d7d9e0",
}: {
  iconId: string | undefined;
  size?: number;
  color?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    if (iconId) drawIcon(ctx, iconId, size / 2, size / 2, size / 2 - 1, color);
  }, [iconId, size, color]);

  return <canvas ref={ref} style={{ width: size, height: size, flexShrink: 0 }} />;
}
