/**
 * Растровый рендер для экспорта PNG (итерация 14.1).
 * Порядок тот же, что на холсте мастера: фон → подложка → сетка →
 * области → линии → точки → подписи → маркеры → токены.
 * Работает в offscreen-canvas; не трогает проект и историю.
 */

import type { ExportModel } from "../core/exportArea";
import type { Rect } from "../core/types";
import type { Primitive, Vec2 } from "../core/types";
import { hexMetrics, hexCenter, hexCorners } from "../core/grid";
import { drawIcon } from "../core/icons";
import { getStateById } from "../core/tokens";
import { getCachedImage } from "./imageCache";
import { drawTokenBadge, drawTokenFigure, drawTokenLabel } from "./tokenRender";

const EXPORT_BG = "#16171c";
const KIND_ORDER: Primitive["kind"][] = ["area", "line", "point", "label"];

export interface ExportRenderResult {
  dataUrl: string;
  width: number;
  height: number;
}

function drawGrid(ctx: CanvasRenderingContext2D, bounds: Rect, toS: (p: Vec2) => Vec2, grid: ExportModel["grid"]) {
  if (!grid?.enabled) return;
  ctx.save();
  ctx.strokeStyle = grid.color;
  ctx.globalAlpha = grid.opacity;
  ctx.lineWidth = 1;
  if (grid.type === "square") {
    for (let gx = Math.floor(bounds.x / grid.size) * grid.size; gx <= bounds.x + bounds.width; gx += grid.size) {
      const a = toS({ x: gx, y: bounds.y });
      const b = toS({ x: gx, y: bounds.y + bounds.height });
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (let gy = Math.floor(bounds.y / grid.size) * grid.size; gy <= bounds.y + bounds.height; gy += grid.size) {
      const a = toS({ x: bounds.x, y: gy });
      const b = toS({ x: bounds.x + bounds.width, y: gy });
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  } else {
    const { colW, rowH, radius } = hexMetrics(grid);
    const minCol = Math.floor(bounds.x / colW) - 1;
    const maxCol = Math.ceil((bounds.x + bounds.width) / colW) + 1;
    const minRow = Math.floor(bounds.y / rowH) - 1;
    const maxRow = Math.ceil((bounds.y + bounds.height) / rowH) + 1;
    for (let col = minCol; col <= maxCol; col += 1) {
      for (let row = minRow; row <= maxRow; row += 1) {
        const corners = hexCorners(hexCenter(grid, col, row), radius).map(toS);
        ctx.beginPath();
        ctx.moveTo(corners[0].x, corners[0].y);
        for (let i = 1; i < corners.length; i += 1) ctx.lineTo(corners[i].x, corners[i].y);
        ctx.closePath();
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/** Рендер модели в data URL PNG. */
export function renderExportPng(
  model: ExportModel,
  bounds: Rect,
  widthPx: number,
  heightPx: number,
): ExportRenderResult | null {
  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const k = Math.min(widthPx / bounds.width, heightPx / bounds.height);
  const toS = (p: Vec2): Vec2 => ({
    x: (p.x - bounds.x) * k,
    y: (p.y - bounds.y) * k,
  });

  ctx.fillStyle = EXPORT_BG;
  ctx.fillRect(0, 0, widthPx, heightPx);

  if (model.underlay) {
    const img = getCachedImage(model.underlay.dataUrl, () => undefined);
    if (img) {
      const a = toS({ x: model.underlay.x, y: model.underlay.y });
      const hWorld = (model.underlay.worldWidth * model.underlay.naturalHeight) / Math.max(1, model.underlay.naturalWidth);
      ctx.save();
      ctx.globalAlpha = model.underlay.opacity;
      ctx.drawImage(img, a.x, a.y, model.underlay.worldWidth * k, hWorld * k);
      ctx.restore();
    }
  }

  drawGrid(ctx, bounds, toS, model.grid);

  const legendType = (id: string) => model.legend.find((t) => t.id === id);
  const stateById = (id: string) => getStateById(model.tokenStates, id);

  for (const kind of KIND_ORDER) {
    for (const p of model.primitives) {
      if (p.kind !== kind) continue;
      const type = legendType(p.typeId);
      if (!type) continue;
      ctx.save();
      ctx.globalAlpha = type.opacity;
      ctx.strokeStyle = type.color;
      ctx.fillStyle = type.color;
      ctx.lineWidth = Math.max(1, type.strokeWidth);
      ctx.setLineDash(type.strokeStyle === "dashed" ? [10, 6] : []);
      if (p.kind === "area" && p.points.length >= 3) {
        ctx.beginPath();
        const s0 = toS(p.points[0]);
        ctx.moveTo(s0.x, s0.y);
        for (let i = 1; i < p.points.length; i += 1) {
          const s = toS(p.points[i]);
          ctx.lineTo(s.x, s.y);
        }
        ctx.closePath();
        ctx.globalAlpha = type.opacity * 0.35;
        ctx.fill();
        ctx.globalAlpha = type.opacity;
        ctx.stroke();
      } else if (p.kind === "line" && p.points.length >= 2) {
        ctx.beginPath();
        const s0 = toS(p.points[0]);
        ctx.moveTo(s0.x, s0.y);
        for (let i = 1; i < p.points.length; i += 1) {
          const s = toS(p.points[i]);
          ctx.lineTo(s.x, s.y);
        }
        ctx.stroke();
      } else if (p.kind === "point") {
        const c = toS({ x: p.x, y: p.y });
        if (type.iconId) {
          drawIcon(ctx, type.iconId, c.x, c.y, 10, type.color);
        } else {
          ctx.beginPath();
          ctx.arc(c.x, c.y, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (p.kind === "label") {
        const c = toS({ x: p.x, y: p.y });
        ctx.font = `${p.fontSize}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(p.text, c.x, c.y);
      }
      ctx.restore();
    }
  }

  for (const e of model.markers) {
    const s = toS({ x: e.x, y: e.y });
    ctx.beginPath();
    ctx.arc(s.x, s.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = "#4f8cff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#0d0e12";
    ctx.stroke();
    if (e.iconId) drawIcon(ctx, e.iconId, s.x, s.y, 5, "#ffffff");
    if (e.labelShow !== false) {
      ctx.font = `${e.labelSize ?? 12}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillStyle = "#d7d9e0";
      ctx.fillText(e.label, s.x, e.labelPos === "below" ? s.y + 18 : s.y - 10);
    }
  }

  const cell = model.grid?.size ?? 40;
  for (const t of model.tokens) {
    const s = toS({ x: t.x, y: t.y });
    const radiusPx = Math.max(4, (t.sizeCells * cell) / 2 * k);
    const state = stateById(t.stateId);
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, radiusPx, radiusPx * 0.38, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(13, 14, 18, 0.55)";
    ctx.fill();
    ctx.strokeStyle = t.spec.palette.trim;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    drawTokenFigure(ctx, {
      x: s.x,
      y: s.y,
      radiusPx,
      spec: t.spec,
      state,
      ownRotation: t.rotation,
      grayscale: state?.grayscale === true,
      getImage: (url) => getCachedImage(url, () => undefined),
    });
    ctx.restore();
    drawTokenBadge(ctx, s.x, s.y, radiusPx, Math.max(1, Math.round(t.count ?? 1)));
    drawTokenLabel(ctx, s.x, s.y, radiusPx, t.name, {
      show: t.labelShow !== false,
      pos: t.labelPos === "below" ? "below" : "above",
      size: t.labelSize ?? 11,
      color: "#d7d9e0",
    });
  }

  return { dataUrl: canvas.toDataURL("image/png"), width: widthPx, height: heightPx };
}
