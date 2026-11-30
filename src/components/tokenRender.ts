import { renderTokenCommands, tokenCommands, tokenRotationDeg, type TokenEntity, type TokenStateDef } from "../core/tokens";

/**
 * Отрисовка токена на canvas (мастер и окно игрока).
 * Точка (x, y) — центр основания токена в экранных пикселях.
 * Импортированные образы (итерация 13.3) рисуются картинкой вместо
 * процедурных команд; поворот и обесцвечивание состояния применяются
 * к обоим видам одинаково.
 */

export function drawTokenFigure(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    radiusPx: number;
    spec: TokenEntity["spec"];
    state: TokenStateDef | undefined;
    ownRotation: number;
    grayscale: boolean;
    getImage: (dataUrl: string) => HTMLImageElement | null;
  },
): void {
  const { x, y, radiusPx, spec, state, ownRotation } = opts;
  const rotationDeg = tokenRotationDeg(state, ownRotation);
  const imageUrl = spec.image?.dataUrl;
  if (imageUrl) {
    const img = opts.getImage(imageUrl);
    if (!img) return; // ещё грузится — перерисовка по onLoad
    const size = radiusPx * 2;
    ctx.save();
    ctx.translate(x, y - radiusPx * 0.55);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    if (opts.grayscale) ctx.filter = "grayscale(1)";
    ctx.drawImage(img, -size / 2, -size / 2, size, size);
    ctx.restore();
    return;
  }
  renderTokenCommands(ctx, tokenCommands(spec, state), {
    x,
    y,
    sizePx: radiusPx * 2,
    rotationDeg,
    grayscale: opts.grayscale,
  });
}

/** Бейдж стека (итерация 13.1): count > 1 — круг с числом. */
export function drawTokenBadge(ctx: CanvasRenderingContext2D, x: number, y: number, radiusPx: number, count: number): void {
  if (count <= 1) return;
  const bx = x + radiusPx * 0.78;
  const by = y - radiusPx * 0.9;
  const r = Math.max(9, Math.min(16, radiusPx * 0.42));
  ctx.save();
  ctx.beginPath();
  ctx.arc(bx, by, r, 0, Math.PI * 2);
  ctx.fillStyle = "#16171c";
  ctx.fill();
  ctx.strokeStyle = "#7fc46b";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.font = `700 ${Math.max(10, r)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#7fc46b";
  ctx.fillText(String(count), bx, by + 0.5);
  ctx.restore();
}

/** Подпись токена/маркера (итерация 13.2): над или под основанием. */
export function drawTokenLabel(
  ctx: CanvasRenderingContextD2Dish,
  x: number,
  y: number,
  radiusPx: number,
  text: string,
  opts: { show: boolean; pos: "above" | "below"; size: number; color: string },
): void {
  if (!opts.show || !text) return;
  const ly = opts.pos === "below" ? y + radiusPx * 0.55 + opts.size : y - radiusPx - 8;
  ctx.save();
  ctx.font = `${opts.size}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.fillStyle = opts.color;
  ctx.fillText(text, x, ly);
  ctx.restore();
}

/** Минимальный контракт контекста для подписи (Canvas 2D). */
type CanvasRenderingContextD2Dish = Pick<CanvasRenderingContext2D, "save" | "restore" | "font" | "textAlign" | "fillStyle" | "fillText">;
