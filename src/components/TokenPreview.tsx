import { useEffect, useRef } from "react";
import { renderTokenCommands, tokenCommands, type TokenSpec } from "../core/tokens";
import { getCachedImage } from "./imageCache";
import { drawTokenFigure } from "./tokenRender";

/** Мини-превью токена (процедурный образ или импортированная картинка). */
export default function TokenPreview({ spec, size = 34 }: { spec: TokenSpec; size?: number }) {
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
    ctx.beginPath();
    ctx.ellipse(size / 2, size * 0.74, size * 0.34, size * 0.13, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(13, 14, 18, 0.6)";
    ctx.fill();
    ctx.strokeStyle = spec.palette.trim;
    ctx.lineWidth = 1;
    ctx.stroke();
    if (spec.image) {
      const img = getCachedImage(spec.image.dataUrl, () => {
        // Перерисовка при готовности картинки.
        const c2 = ref.current;
        if (!c2) return;
        const g = c2.getContext("2d");
        if (!g) return;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, size, size);
        g.beginPath();
        g.ellipse(size / 2, size * 0.74, size * 0.34, size * 0.13, 0, 0, Math.PI * 2);
        g.fillStyle = "rgba(13, 14, 18, 0.6)";
        g.fill();
        g.strokeStyle = spec.palette.trim;
        g.stroke();
        drawTokenFigure(g, {
          x: size / 2,
          y: size * 0.74,
          radiusPx: size * 0.33,
          spec,
          state: undefined,
          ownRotation: 0,
          grayscale: false,
          getImage: (url) => getCachedImage(url, () => undefined),
        });
      });
      if (img) {
        drawTokenFigure(ctx, {
          x: size / 2,
          y: size * 0.74,
          radiusPx: size * 0.33,
          spec,
          state: undefined,
          ownRotation: 0,
          grayscale: false,
          getImage: (url) => getCachedImage(url, () => undefined),
        });
      }
      return;
    }
    renderTokenCommands(ctx, tokenCommands(spec, undefined), {
      x: size / 2,
      y: size * 0.74,
      sizePx: size * 0.66,
      rotationDeg: 0,
      grayscale: false,
    });
  }, [spec, size]);

  return <canvas ref={ref} style={{ width: size, height: size, flexShrink: 0 }} />;
}
